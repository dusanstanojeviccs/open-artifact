import { templateShowcase } from "../examples/template-showcase.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { readFile, mkdir, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { CLIENTS, clientSetup, skillCommand } from "../lib/clients.mjs";

const website = fileURLToPath(new URL("../", import.meta.url));
const paths = [
  "/",
  "/docs/",
  "/docs/quickstart/",
  "/docs/local/",
  "/docs/configuration/",
  "/docs/presentations/",
  "/docs/templates/",
  "/showcase/",
  "/features/",
  "/docs/railway/",
  "/docs/connect/",
  "/docs/examples/",
  "/docs/using-artifacts/",
  "/docs/how-it-works/",
  "/docs/contributing/",
  "/docs/issues/",
];

test(
  "compiled website: content, interactions, documentation and accessibility",
  { timeout: 180_000 },
  async (t) => {
    const socket = createServer();
    await new Promise((r) => socket.listen(0, "127.0.0.1", r));
    const port = socket.address().port;
    await new Promise((r) => socket.close(r));
    const origin = `http://127.0.0.1:${port}`;
    let log = "";
    const server = spawn(process.execPath, ["scripts/serve.mjs"], {
      cwd: website,
      env: { ...process.env, PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout.on("data", (x) => (log += x));
    server.stderr.on("data", (x) => (log += x));
    let browser;
    try {
      let ready = false;
      for (let i = 0; i < 100; i++) {
        try {
          if ((await fetch(origin)).ok) {
            ready = true;
            break;
          }
        } catch {}
        await delay(100);
      }
      assert.ok(ready, log);
      browser = await chromium.launch({
        headless: true,
        ...(existsSync("/usr/bin/chromium")
          ? { executablePath: "/usr/bin/chromium" }
          : {}),
      });
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        permissions: ["clipboard-read", "clipboard-write"],
      });
      const page = await context.newPage();
      const errors = [],
        remote = [],
        failures = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("request", (r) => {
        if (
          /^https?:/.test(r.url()) &&
          !r.url().startsWith(origin + "/") &&
          r.url() !== origin
        )
          remote.push(r.url());
      });
      page.on("response", (r) => {
        if (r.status() >= 400 && !r.url().includes("page-that-does-not-exist"))
          failures.push(`${r.status()} ${r.url()}`);
      });
      async function visit(path) {
        const r = await page.goto(origin + path, { waitUntil: "networkidle" });
        assert.equal(r.status(), 200, path);
        await page.evaluate(() => document.fonts.ready);
      }
      await mkdir(new URL("../test-results/", import.meta.url), {
        recursive: true,
      });

      await t.test(
        "every guide exports with valid internal links and production metadata",
        async () => {
          const links = new Set();
          const descriptions = new Set();
          for (const path of paths) {
            await visit(path);
            assert.equal(await page.locator("h1").count(), 1, path);
            const showcaseLink = page.getByRole("navigation").getByRole("link", { name: "Showcase", exact: true });
            if (["/", "/showcase/", "/features/"].includes(path)) {
              await expect(showcaseLink).toHaveAttribute("href", "/showcase/");
              await expect(page.locator("#main-nav").getByRole("link", { name: "Features" })).toHaveAttribute("href", "/features/");
            } else {
              await expect(showcaseLink).toHaveCount(0);
            }
            const description = await page.locator('meta[name="description"]').getAttribute("content");
            assert.ok(description?.trim() && !descriptions.has(description), path);
            descriptions.add(description);
            const imageUrl = await page.locator('meta[property="og:image"]').getAttribute("content");
            assert.match(imageUrl, /^https:\/\/openartifact\.sh\/.+\.png$/);
            await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute("content", imageUrl);
            await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute("content", /\S/);
            await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute("href", "/icon.svg");
            await expect(page.locator("img:not([alt])")).toHaveCount(0);
            links.add(origin + new URL(imageUrl).pathname);
            assert.match(await page.title(), /Open Artifact/);
            assert.equal(
              await page.locator("link[rel=canonical]").getAttribute("href"),
              `https://openartifact.sh${path}`,
            );
            const hrefs = await page
              .locator("a[href]")
              .evaluateAll((xs) => xs.map((x) => x.href));
            for (const href of hrefs)
              if (href.startsWith(origin + "/")) links.add(href.split("#")[0]);
          }
          for (const href of links) {
            const r = await fetch(href);
            assert.equal(r.status, 200, href);
          }
          const sitemap = await readFile(
            new URL("../out/sitemap.xml", import.meta.url),
            "utf8",
          );
          const sitemapUrls = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), match => match[1]);
          assert.deepEqual(sitemapUrls.sort(), paths.map(path => `https://openartifact.sh${path}`).sort());
          assert.ok((await fetch(origin + "/social.png")).ok);
          assert.match(
            await (await fetch(origin + "/robots.txt")).text(),
            /https:\/\/openartifact.sh\/sitemap.xml/,
          );
        },
      );

      await t.test("showcase displays one photographed app per template", async () => {
        await visit("/");
        const footer = page.getByRole("contentinfo");
        const footerLinks = () => footer.getByRole("link").evaluateAll(links =>
          links.map(link => [link.getAttribute("aria-label") || link.textContent, link.getAttribute("href")])
        );
        const homeLinks = await footerLinks();
        await visit("/showcase/");
        assert.deepEqual(await footerLinks(), homeLinks);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("Showcase");
        await expect(page.locator("main")).toHaveCSS("border-inline-start-width", "1px");
        assert.equal(new Set(templateShowcase.map(s => s.template)).size, templateShowcase.length);
        for (const sample of templateShowcase) {
          await page.getByRole("tab", {name: sample.category, exact:true}).click();
          await expect(page.locator("blockquote")).toHaveText(sample.prompt);
          const screenshot = page.getByRole("img", {name:sample.alt});
          await expect(screenshot).toHaveAttribute("src", `/screenshots/${sample.id}-desktop.png`);
          await expect.poll(() => screenshot.evaluate(img => img.naturalWidth)).toBe(1200);
        }
        await page.getByRole("tab", { selected: true }).press("Home");
        await expect(page.getByRole("tabpanel", { name: templateShowcase[0].category })).toBeVisible();
        await expect(page.locator("iframe")).toHaveCount(0);
        const viewport = page.viewportSize();
        await page.setViewportSize({width:390,height:844});
        await expect.poll(() => page.locator("picture img").evaluate(img => img.naturalWidth)).toBe(390);
        for (const width of [390, 768, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          const frame = await page.locator("main").boundingBox();
          const strip = await page.locator(".showcase-toolbar").boundingBox();
          const label = await page.locator(".code-tab-label").first().boundingBox();
          const heading = await page.locator("#sample-title").boundingBox();
          const shot = await page.locator("picture img").boundingBox();
          const footerBox = await footer.boundingBox();
          assert.equal(footerBox.x, frame.x);
          assert.equal(footerBox.width, frame.width);
          assert.equal(strip.x, frame.x + 1);
          assert.equal(strip.width, frame.width - 2);
          assert.equal(label.x, heading.x);
          assert.equal(shot.width, Math.min(680, heading.width));
        }
        await footer.getByRole("link", { name: "Back to top" }).click();
        await expect(page).toHaveURL(origin + "/showcase/#main");
        await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
        await page.setViewportSize(viewport);
      });

      await t.test(
        "actual artifact screenshots, brand, model logos and keyboard navigation",
        async () => {
          await visit("/");
          await expect(page.locator(".brand img").first()).toHaveAttribute(
            "src",
            "/brand/openartifact.svg",
          );
          assert.deepEqual(
            await page
              .locator(".model-logos:not([aria-hidden]) li")
              .allTextContents(),
            ["ChatGPT", "DeepSeek", "Kimi", "Qwen", "Grok", "Claude", "Gemini"],
          );
          await expect(
            page.getByRole("heading", { name: "Running the server" }),
          ).toHaveCount(0);
          await expect(page.getByRole("heading", { name: "Host the server" })).toBeVisible();
          await expect(page.getByRole("heading", { name: "Connect an AI client" })).toBeVisible();
          await expect(page.locator(".harness-logos + #start")).toBeAttached();
          await expect(page.getByRole("region", { name: "Open source", exact: true })).toContainText("free forever");
          await expect(page.locator("#open-source + #why")).toBeAttached();
          await expect(page.getByRole("combobox")).toHaveCount(1);
          const picker = page.locator("#connect .code-toolbar").getByRole("combobox");
          await expect(picker).toHaveText("Codex");
          for (const width of [390, 1280]) {
            await page.setViewportSize({ width, height: 800 });
            await picker.click();
            const list = page.getByRole("listbox");
            assert.deepEqual(await list.getByRole("option").allTextContents(), [
              "Codex", "OpenCode", "Antigravity", "ChatGPT web", "Claude Code", "Claude web", "Cursor", "Other",
            ]);
            await expect(list).toBeInViewport({ ratio: 0.99 });
            await page.screenshot({path: `${website}test-results/tool-picker-${width}.png`});
            await page.keyboard.press("Escape");
            await expect(picker).toBeFocused();
          }
          await picker.press("Enter");
          await expect(page.getByRole("option", {name: "Codex", exact: true})).toBeFocused();
          await page.keyboard.press("ArrowDown");
          await expect(page.getByRole("option", {name: "OpenCode", exact: true})).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(page.locator("#connect pre").first()).toContainText("opencode mcp");
          await page.locator("#connect").getByRole("combobox").click();
          await page.getByRole("option", {name: "Antigravity"}).click();
          await expect(picker).toHaveText("Antigravity");
          await expect(page.locator("#connect pre").first()).toContainText("serverUrl");
          await expect(
            page.locator(".details-section, .capture-note, .client-caption"),
          ).toHaveCount(0);
          await expect(page.locator(".why-section")).toContainText(
            "I really missed artifacts after switching to ChatGPT and open-weight models.",
          );
          await expect(page.locator(".why-section")).toContainText(
            "other models and clients",
          );
          await expect(
            page.getByRole("tab", { name: "Launch checklist" }),
          ).toHaveCount(0);
          const samples = JSON.parse(
            await readFile(
              new URL("../examples/screenshots.json", import.meta.url),
              "utf8",
            ),
          );
          await expect(
            page.locator('.artifact-gallery [role="tab"]'),
          ).toHaveCount(0);
          await expect(page.getByText("Projects, tasks, and team capacity in one app.")).toHaveCount(0);
          await expect(page.getByText("View screenshot")).toHaveCount(0);
          assert.equal(samples.length, 7);
          for (const [index, sample] of samples.entries()) {
            const current = page.locator(".coverflow-card.current");
            await expect(current).toHaveAttribute("data-screen", sample.id);
            const picture = current.locator("img");
            await expect(picture).toHaveAttribute("src", sample.desktop.src);
            await expect(picture).toHaveJSProperty(
              "naturalWidth",
              sample.desktop.width,
            );
            const enlarge = current.getByRole("button", { name: `Enlarge: ${sample.name}` });
            await enlarge.click();
            const modal = page.getByRole("dialog");
            await expect(modal).toHaveAccessibleName(sample.name);
            await expect(modal.getByRole("img")).toHaveAttribute("src", sample.desktop.src);
            if (index === 0) {
              await modal.getByRole("button", { name: "Previous example" }).click();
              await expect(modal).toHaveAccessibleName(samples.at(-1).name);
              await page.keyboard.press("ArrowRight");
              await expect(modal).toHaveAccessibleName(sample.name);
              await page.keyboard.press("Escape");
            } else if (index === 1) {
              await page.mouse.click(2, 2);
            } else {
              await modal.getByRole("button", { name: "Close" }).click();
            }
            await expect(modal).toHaveCount(0);
            await expect(enlarge).toBeFocused();
            for (const size of ["desktop", "mobile"]) {
              const png = await readFile(
                new URL(`../public${sample[size].src}`, import.meta.url),
              );
              assert.equal(png.readUInt32BE(16), sample[size].width);
              assert.equal(png.readUInt32BE(20), sample[size].height);
            }
            if (index < samples.length - 1)
              await page
                .getByRole("button", { name: "Next example", exact: true })
                .click();
          }
          await page
            .getByRole("button", { name: "Next example", exact: true })
            .focus();
          await page.keyboard.press("ArrowRight");
          await expect(page.locator(".coverflow-card.current")).toHaveAttribute(
            "data-screen",
            samples[0].id,
          );
          await page.keyboard.press("End");
          await expect(page.locator(".coverflow-card.current")).toHaveAttribute(
            "data-screen",
            samples.at(-1).id,
          );
          await page.keyboard.press("Home");
          await page
            .getByRole("button", { name: "Previous example", exact: true })
            .click();
          await expect(page.locator(".coverflow-card.current")).toHaveAttribute(
            "data-screen",
            samples.at(-1).id,
          );
          await page.setViewportSize({ width: 390, height: 844 });
          await visit("/");
          await page
            .getByRole("button", { name: "Next example", exact: true })
            .click();
          await expect(page.locator(".coverflow-card.current")).toHaveAttribute(
            "data-screen",
            samples[1].id,
          );
          await page.locator(".coverflow-stage").evaluate((el) => {
            const touch = (x) =>
              new Touch({
                identifier: 1,
                target: el,
                clientX: x,
                clientY: 100,
              });
            el.dispatchEvent(
              new TouchEvent("touchstart", {
                bubbles: true,
                touches: [touch(300)],
              }),
            );
            el.dispatchEvent(
              new TouchEvent("touchend", {
                bubbles: true,
                changedTouches: [touch(100)],
              }),
            );
          });
          await expect(page.locator(".coverflow-card.current")).toHaveAttribute(
            "data-screen",
            samples[2].id,
          );
          const linkedImages = await page
            .locator(".brand img, .model-logos img, .harness-logos img, .tool-trigger img")
            .evaluateAll((xs) =>
              xs.map((x) => ({
                loaded: x.complete && x.naturalWidth > 0,
                src: x.getAttribute("src"),
              })),
            );
          assert.ok(
            linkedImages.every((x) => x.loaded),
            JSON.stringify(linkedImages),
          );
          await page.setViewportSize({ width: 1440, height: 1000 });
        },
      );

      await t.test(
        "model carousel loops, pauses with the keyboard and respects reduced motion",
        async () => {
          await visit("/");
          const track = page.locator(".model-track");
          const transform = () =>
            track.evaluate(
              (el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41,
            );
          const start = await transform();
          await delay(150);
          assert.notEqual(
            await transform(),
            start,
            "carousel moves by default",
          );
          await page
            .getByRole("button", { name: "Pause model carousel" })
            .focus();
          await page.keyboard.press("Enter");
          await expect(track).toHaveCSS("animation-play-state", "paused");
          await track.evaluate(async (el) => {
            await Promise.all(
              el.getAnimations().map((animation) => animation.ready),
            );
          });
          const stopped = await transform();
          await delay(150);
          // Chromium's compositor can round a paused matrix by thousandths of
          // a pixel. An unpaused track would move more than four pixels here.
          assert.ok(
            Math.abs((await transform()) - stopped) < 0.1,
            "Paused carousel stays still",
          );
          await page.keyboard.press("Enter");
          await expect(track).toHaveCSS("animation-play-state", "running");
          // Both halves have the same size, so translating half the track
          // returns to the same visual position without a gap or a jump.
          const widths = await page
            .locator(".model-logos")
            // Read layout widths before transforms; animated bounding rects
            // can differ by subpixels due to compositor rounding.
            .evaluateAll((els) => els.map((el) => el.offsetWidth));
          assert.equal(widths[0], widths[1]);
          await page.emulateMedia({ reducedMotion: "reduce" });
          await expect(track).toHaveCSS("animation-name", "none");
          await expect(page.locator(".model-logos[aria-hidden]")).toBeHidden();
          await expect(
            page.getByRole("button", { name: "Pause model carousel" }),
          ).toBeHidden();
          for (const width of [375, 768, 1280, 1920]) {
            await page.setViewportSize({ width, height: 1000 });
            for (const logo of await page
              .locator(".model-logos:not([aria-hidden]) li")
              .all()) {
              const box = await logo.boundingBox();
              assert.ok(
                box.x >= 0 && box.x + box.width <= width,
                "Every model fits without animation",
              );
            }
          }
          await page.emulateMedia({ reducedMotion: "no-preference" });
          await page.setViewportSize({ width: 1440, height: 1000 });
          await page.goto(origin);
        },
      );

      await t.test(
        "quickstart copies the Docker command",
        async () => {
          await visit("/docs/quickstart/");
          await page
            .getByRole("button", { name: "Copy terminal command" })
            .click();
          assert.match(
            await page.evaluate(() => navigator.clipboard.readText()),
            /docker run -d --name open-artifact/,
          );
        },
      );

      await t.test(
        "connection guide includes instructions for each client in both themes",
        async () => {
          await visit("/docs/connect/");
          for (const client of CLIENTS) {
            const setup = clientSetup(client.id);
            const copy = page.getByRole("button", {
              name: `Copy ${setup.label}`,
              exact: true,
            });
            await copy.click();
            assert.equal(await page.evaluate(() => navigator.clipboard.readText()), setup.code);
            const skill = skillCommand(client.id);
            if (skill) {
              const card = page.locator(".client-setup").filter({ has: copy });
              await card.locator("summary").click();
              await card.getByRole("button", {
                name: `Copy ${setup.label.toLowerCase()} skill command`,
                exact: true,
              }).click();
              assert.equal(await page.evaluate(() => navigator.clipboard.readText()), skill);
              await card.locator("summary").click();
            }
          }
          await expect(
            page.locator("h2").filter({ hasText: "The building skill" }),
          ).toBeVisible();
          for (const theme of ["light", "dark"]) {
            await page.evaluate(
              (theme) =>
                localStorage.setItem("open-artifact-docs-theme", theme),
              theme,
            );
            await page.reload({ waitUntil: "networkidle" });
            await page.locator(".client-skill summary").first().click();
            const results = await new AxeBuilder({ page })
              .include(".client-setup")
              .analyze();
            assert.deepEqual(
              results.violations.map((v) => ({
                id: v.id,
                nodes: v.nodes.map((n) => n.target),
              })),
              [],
              `Client instructions in ${theme} docs`,
            );
          }
        },
      );

      await t.test(
        "documentation search, theme and mobile navigation work",
        async () => {
          await visit("/docs/");
          const themePicker = page.getByRole("combobox", { name: /Change theme/ });
          for (const theme of ["Light", "Dark", "System"]) {
            await themePicker.click();
            await page.getByRole("option", { name: theme, exact: true }).click();
            await expect(themePicker).toHaveAccessibleName(`Change theme: ${theme}`);
            await page.reload();
            await themePicker.press("Enter");
            const menu = page.getByRole("listbox");
            const selected = menu.getByRole("option", { name: theme });
            await expect(selected).toBeFocused();
            await expect(selected).toHaveAttribute("data-state", "checked");
            const label = await selected.locator("[id]").first().boundingBox();
            const check = await selected.locator(".docs-theme-check").boundingBox();
            assert.ok(check.x > label.x + label.width);
            await menu.screenshot({path: `${website}test-results/theme-picker-${theme.toLowerCase()}.png`});
            await page.keyboard.press("Escape");
            await expect(themePicker).toBeFocused();
          }
          await page.locator(".doc-search-trigger:visible").click();
          const search = page
            .getByRole("dialog")
            .getByRole("searchbox", { name: "Search the docs" });
          await search.fill("Railway");
          const result = page
            .getByRole("dialog")
            .locator('a[href="/docs/railway/"]');
          await expect(result).toBeVisible();
          const accessibility = await new AxeBuilder({ page })
            .include(".doc-search-dialog[open]")
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
            .analyze();
          assert.deepEqual(
            accessibility.violations.map((v) => ({
              id: v.id,
              nodes: v.nodes.map((n) => n.target),
            })),
            [],
          );
          await page.keyboard.press("Escape");
          await expect(
            page.locator(".doc-search-trigger:visible"),
          ).toBeFocused();
          await page.keyboard.press("Control+k");
          await expect(search).toBeFocused();
          await search.fill("Railway");
          await expect(result).toBeVisible();
          await result.click();
          await expect(page).toHaveURL(/\/docs\/railway\//);
          await page.setViewportSize({ width: 390, height: 844 });
          await visit("/");
          await page.getByRole("button", { name: "Menu" }).click();
          await expect(
            page.getByRole("navigation", { name: "Main navigation" }),
          ).toBeVisible();
          const mainNav = page.getByRole("navigation", { name: "Main navigation" });
          await mainNav.getByRole("link", { name: "Showcase" }).click();
          await expect(page).toHaveURL(origin + "/showcase/");
          await page.getByRole("button", { name: "Menu" }).click();
          await mainNav.getByRole("link", { name: "Features" }).click();
          await expect(page).toHaveURL(origin + "/features/");
          await expect(page.getByRole("heading", { level: 1 })).toHaveText("Apps your team and AI can use together");
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          const featureAudit = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
            .analyze();
          assert.deepEqual(featureAudit.violations.map(v => v.id), []);
          await page.getByRole("button", { name: "Menu" }).click();
          await mainNav.getByRole("link", { name: "Documentation" })
            .click();
          await expect(page).toHaveURL(origin + "/docs/");
        },
      );

      await t.test(
        "responsive pages and screenshot gallery meet automated accessibility checks",
        async () => {
          for (const width of [375, 768, 1280, 1920]) {
            await page.setViewportSize({ width, height: 1000 });
            await visit("/");
            assert.ok(
              await page.evaluate(
                () => document.documentElement.scrollWidth <= innerWidth + 1,
              ),
              `Homepage overflow at ${width}`,
            );
            const [headingSize, bodySize] = {
              375: ["28px", "15px"],
              768: ["28px", "15px"],
              1280: ["44.8px", "19px"],
              1920: ["48px", "19px"],
            }[width];
            for (const section of ["#open-source", "#why"]) {
              const heading = page.locator(section + " h2");
              const body = page.locator(section + " p").first();
              await expect(heading).toHaveCSS("font-size", headingSize);
              await expect(body).toHaveCSS("font-size", bodySize);
            }
            await expect(page.locator("#open-source .text-link")).toHaveCSS("font-size", "12px");
            await page.screenshot({
              path: `${website}test-results/home-${width}.png`,
              fullPage: true,
            });
            if (width === 375)
              await page.getByRole("button", { name: "Menu" }).click();
            const results = await new AxeBuilder({ page })
              .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
              .analyze();
            assert.deepEqual(
              results.violations.map((v) => ({
                id: v.id,
                nodes: v.nodes.map((n) => n.target),
              })),
              [],
              `Home at ${width}`,
            );
            await visit("/docs/quickstart/");
            assert.ok(
              await page.evaluate(
                () => document.documentElement.scrollWidth <= innerWidth + 1,
              ),
              `Docs overflow at ${width}`,
            );
            await page.screenshot({
              path: `${website}test-results/docs-${width}.png`,
              fullPage: true,
            });
          }
          await page.setViewportSize({ width: 1280, height: 1000 });
          const sidebarBox = await page
            .locator(".nextra-sidebar-container")
            .boundingBox();
          assert.ok(
            sidebarBox.width <= 280,
            "Docs navigation must leave room for the article",
          );
          for (const theme of ["light", "dark"]) {
            await page.evaluate((theme) => {
              localStorage.setItem("open-artifact-docs-theme", theme);
            }, theme);
            await page.reload({ waitUntil: "networkidle" });
            const results = await new AxeBuilder({ page })
              .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
              .analyze();
            assert.deepEqual(
              results.violations.map((v) => ({
                id: v.id,
                nodes: v.nodes.map((n) => n.target),
              })),
              [],
              `Docs ${theme}`,
            );
            await page.screenshot({
              path: `${website}test-results/docs-${theme}.png`,
              fullPage: true,
            });
          }
          await visit("/");
          for (let index = 0; index < 7; index++) {
            await page
              .getByRole("button", { name: "Next example", exact: true })
              .click();
            const results = await new AxeBuilder({ page })
              .include(".artifact-gallery")
              .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
              .analyze();
            assert.deepEqual(
              results.violations.map((v) => ({
                id: v.id,
                nodes: v.nodes.map((n) => n.target),
              })),
              [],
              `Example ${index}`,
            );
          }
          await page.emulateMedia({ reducedMotion: "reduce" });
          assert.equal(
            await page
              .locator(".coverflow-card.current")
              .evaluate((el) => getComputedStyle(el).transitionDuration),
            "0s",
          );
          assert.equal(
            await page.evaluate(
              () => getComputedStyle(document.documentElement).scrollBehavior,
            ),
            "auto",
          );
        },
      );

      await t.test(
        "preview survives a missing export during a rebuild",
        async () => {
          const original = new URL("../out/404.html", import.meta.url);
          const held = new URL("../out/404.html.eval-backup", import.meta.url);
          await rename(original, held);
          try {
            const response = await fetch(origin + "/page-that-does-not-exist/");
            assert.equal(response.status, 503);
            assert.match(await response.text(), /rebuilding/);
            assert.equal((await fetch(origin)).status, 200);
          } finally {
            await rename(held, original);
          }
          assert.equal(
            (await fetch(origin + "/page-that-does-not-exist/")).status,
            404,
          );
        },
      );

      await t.test(
        "missing pages return a real 404 and the site makes no external requests",
        async () => {
          const r = await page.goto(origin + "/page-that-does-not-exist/");
          assert.equal(r.status(), 404);
          await expect(
            page.getByRole("link", { name: "Back to Open Artifact" }),
          ).toBeVisible();
          assert.deepEqual(errors, []);
          assert.deepEqual(remote, []);
          assert.deepEqual(failures, []);
        },
      );
    } finally {
      await browser?.close();
      if (server.exitCode === null) {
        server.kill("SIGTERM");
        await new Promise((r) => server.once("exit", r));
      }
    }
  },
);
