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
          for (const path of paths) {
            await visit(path);
            assert.equal(await page.locator("h1").count(), 1, path);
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
          for (const path of paths)
            assert.ok(
              sitemap.includes(
                `https://openartifact.sh${path === "/" ? "" : path.replace(/\/$/, "")}`,
              ),
              path,
            );
          assert.ok((await fetch(origin + "/social.png")).ok);
          assert.match(
            await (await fetch(origin + "/robots.txt")).text(),
            /https:\/\/openartifact.sh\/sitemap.xml/,
          );
        },
      );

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
            ["Claude", "ChatGPT", "DeepSeek", "Kimi", "Qwen", "Gemini"],
          );
          await expect(
            page.locator(".model-section + .setup-section"),
          ).toHaveCount(1);
          await expect(
            page.locator(".details-section, .capture-note, .client-caption"),
          ).toHaveCount(0);
          await expect(page.locator(".why-section")).toContainText(
            "I like artifacts in Claude Code",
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
            await expect(current.getByRole("link")).toHaveAttribute(
              "href",
              sample.desktop.src,
            );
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
            .locator(".brand img, .model-logos img")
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
        "setup tabs copy complete commands and describe browser sign-in",
        async () => {
          await expect(page.getByText("Step 1", { exact: true })).toBeVisible();
          await expect(page.getByText("Step 2", { exact: true })).toBeVisible();
          await page
            .getByRole("button", { name: "Copy docker command" })
            .click();
          const copied = await page.evaluate(() =>
            navigator.clipboard.readText(),
          );
          assert.match(copied, /docker run -d --name open-artifact/);
          assert.match(copied, /open-artifact-data:\/data/);
          assert.match(copied, /ARTIFACT_USERNAME=admin/);
          assert.match(copied, /ARTIFACT_PASSWORD=/);
          assert.doesNotMatch(
            copied,
            /--env-file|ALLOW_OUTSIDE_REQUESTS|HOST=|DATA_DIR=|API_TOKEN/,
          );
          await expect(
            page.locator(".install-detail").getByRole("status"),
          ).toContainText("Copied to clipboard");
          await page.getByRole("tab", { name: "Local", exact: true }).click();
          await page
            .getByRole("button", { name: "Copy local command" })
            .click();
          const local = await page.evaluate(() =>
            navigator.clipboard.readText(),
          );
          assert.match(
            local,
            /curl -fsSL https:\/\/install\.openartifact\.sh\/install\.sh \| bash/,
          );
          assert.equal(await page.getByRole("tab", { name: "Windows", exact: true }).count(), 0);
          await page.getByText("Using PowerShell?", { exact: true }).click();
          await page.getByRole("button", { name: "Copy powershell command" }).click();
          assert.match(await page.evaluate(() => navigator.clipboard.readText()), /Invoke-RestMethod 'https:\/\/install\.openartifact\.sh\/install\.sh'/);
          await expect(
            page.getByRole("link", { name: "Setup instructions" }),
          ).toHaveAttribute("href", "/docs/local/");
          await page.getByRole("tab", { name: "Local", exact: true }).focus();
          await page.keyboard.press("ArrowRight");
          await expect(
            page.getByRole("tab", { name: "Railway", exact: true }),
          ).toBeFocused();
          await expect(
            page.getByRole("tab", { name: "Railway", exact: true }),
          ).toHaveAttribute("aria-selected", "true");
          await page
            .getByRole("button", { name: "Copy railway command" })
            .click();
          const railway = await page.evaluate(() =>
            navigator.clipboard.readText(),
          );
          for (const command of [
            "railway login",
            "railway init",
            "railway environment production",
            "ARTIFACT_USERNAME=",
            "ARTIFACT_PASSWORD=",
            "railway volume add",
            "railway domain --port 3000",
            "railway up --detach",
          ])
            assert.ok(railway.includes(command));
          assert.doesNotMatch(
            await page.locator("#start").textContent(),
            /YOUR_API_TOKEN|Skill setup for older clients|The building skill comes/,
          );
          await page.getByRole("link", { name: "Setup instructions" }).click();
          await expect(page).toHaveURL(origin + "/docs/railway/");
          await visit("/docs/quickstart/");
          await page
            .getByRole("button", { name: "Copy terminal command" })
            .click();
          assert.equal(
            await page.evaluate(() => navigator.clipboard.readText()),
            copied,
          );
        },
      );

      await t.test(
        "client tabs copy the matching setup and complete skill, including hosted URLs",
        async () => {
          await visit("/");
          const connect = page.locator(".connect-detail");
          await expect(
            page.locator(".install-detail > p, .connect-detail > p"),
          ).toHaveCount(0);
          await expect(page.locator("#connect .setup-copy")).toContainText(
            "Add the MCP URL to your AI client.",
          );
          await expect(page.locator(".harness-logos li")).toHaveCount(CLIENTS.length - 1);
          const logoRows = await page
            .locator(".harness-logos li")
            .evaluateAll((els) =>
              els.map((el) => el.getBoundingClientRect().y),
            );
          assert.ok(
            logoRows.every((y) => y === logoRows[0]),
            "Desktop client logos occupy one row",
          );
          for (const client of CLIENTS) {
            const setup = clientSetup(client.id);
            await connect
              .getByRole("tab", { name: client.label, exact: true })
              .click();
            await expect(
              connect
                .getByRole("tab", { name: client.label, exact: true })
                .locator("img"),
            ).toHaveAttribute("src", client.icon);
            await expect(connect.getByRole("tabpanel")).toHaveAttribute(
              "aria-labelledby",
              `connect-tab-${client.id}`,
            );
            await connect
              .getByRole("button", { name: `Copy ${setup.label}`, exact: true })
              .click();
            assert.equal(
              await page.evaluate(() => navigator.clipboard.readText()),
              setup.code,
            );
            if (skillCommand(client.id)) {
              const card = await connect
                .locator(".client-setup > .code-card")
                .boundingBox();
              const skill = await connect
                .locator(".client-skill")
                .boundingBox();
              const summary = await connect.locator("summary").boundingBox();
              assert.ok(
                Math.abs(skill.x - card.x - 1) < 1 &&
                  Math.abs(skill.width - card.width + 2) < 1,
                "Skill divider spans the whole terminal",
              );
              assert.ok(
                Math.abs(
                  card.y + card.height - summary.y - summary.height - 1,
                ) < 1,
                "No empty footer below the skill row",
              );
              await connect.locator("summary").click();
              await connect
                .getByRole("button", {
                  name: `Copy ${setup.label.toLowerCase()} skill command`,
                  exact: true,
                })
                .click();
              assert.equal(
                await page.evaluate(() => navigator.clipboard.readText()),
                skillCommand(client.id),
              );
            }
          }
          await connect
            .getByRole("tab", { name: "Other", exact: true })
            .focus();
          await page.keyboard.press("ArrowRight");
          await expect(
            connect.getByRole("tab", { name: "Claude Code", exact: true }),
          ).toBeFocused();
          await expect(
            page.getByRole("tab", { name: "Docker", exact: true }),
          ).toHaveAttribute("aria-selected", "true");
          await page.getByRole("tab", { name: "Railway", exact: true }).click();
          await expect(connect.getByRole("tabpanel")).toContainText(
            "https://your-server.up.railway.app/mcp",
          );
          for (const width of [1440, 768, 390, 320]) {
            await page.setViewportSize({ width, height: 1000 });
            for (const client of CLIENTS) {
              await connect
                .getByRole("tab", { name: client.label, exact: true })
                .click();
              if (skillCommand(client.id))
                await connect.locator("summary").click();
              assert.ok(
                await page.evaluate(
                  () => document.documentElement.scrollWidth <= innerWidth,
                ),
                `${client.id} fits ${width}px`,
              );
            }
            if (width <= 600) {
              const tabBar = await connect.getByRole("tablist").boundingBox();
              for (const tab of await connect.getByRole("tab").all()) {
                const bounds = await tab.boundingBox();
                assert.ok(
                  bounds.x >= tabBar.x - 1 &&
                    bounds.x + bounds.width <= tabBar.x + tabBar.width + 1,
                  "Every client icon fits in the mobile tab bar",
                );
              }
            }
            await connect.screenshot({
              path: `${website}test-results/clients-${width}.png`,
            });
          }
          await page.setViewportSize({ width: 1440, height: 1000 });
          await visit("/docs/connect/");
          for (const client of CLIENTS)
            await expect(
              page.getByRole("button", {
                name: `Copy ${clientSetup(client.id).label}`,
                exact: true,
              }),
            ).toBeVisible();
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
          await page
            .getByRole("navigation", { name: "Main navigation" })
            .getByRole("link", { name: "Documentation" })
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
