import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { request as httpRequest } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test(
  "library, built-in presentations, configured limits and local-only boundary",
  { timeout: 120000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "oa-features-"));
    const socket = createServer();
    await new Promise((r) => socket.listen(0, "127.0.0.1", r));
    const port = socket.address().port;
    await new Promise((r) => socket.close(r));
    const origin = `http://127.0.0.1:${port}`,
      token = randomBytes(32).toString("hex"),
      password = randomBytes(20).toString("hex");
    const env = {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      PUBLIC_URL: origin,
      DATA_DIR: dir,
      ARTIFACT_USERNAME: "Owner",
      ARTIFACT_PASSWORD: password,
      ARTIFACT_API_TOKEN: token,
      ALLOW_OUTSIDE_REQUESTS: "false",
      MAX_ARTIFACT_BYTES: "8388608",
      MAX_ASSET_BYTES: "1024",
    };
    let server,
      browser,
      logs = "";
    async function boot() {
      server = spawn(resolve("target/debug/open-artifact"), [], {
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      server.stderr.on("data", (d) => (logs += d));
      server.stdout.on("data", (d) => (logs += d));
      for (let i = 0; i < 100; i++) {
        if (server.exitCode !== null) throw Error(logs);
        try {
          if ((await fetch(origin + "/healthz")).ok) return;
        } catch {}
        await delay(50);
      }
      throw Error(logs);
    }
    async function stop() {
      if (server?.exitCode === null) {
        const exited = new Promise((r) => server.once("exit", r));
        server.kill("SIGTERM");
        await exited;
      }
    }
    t.after(async () => {
      await browser?.close();
      await stop();
      await rm(dir, { recursive: true, force: true });
    });
    async function request(path, body, headers = {}) {
      return fetch(origin + path, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    }
    async function call(name, args = {}) {
      const r = await request("/api/tools/" + name, args),
        data = await r.json();
      assert.equal(r.status, 200, JSON.stringify(data));
      return data;
    }
    await boot();
    let deck, app, shared;
    const slides = [
      {
        layout: "cover",
        title: "Project review",
        body: "Work from this week",
        notes: "Shared speaker note",
      },
      {
        layout: "columns",
        title: "What changed",
        columns: [
          { title: "Shipped", body: "Library search" },
          { title: "Next", body: "Try it together" },
        ],
      },
      {
        title: "Next steps",
        bullets: ["Review the work", "Share your feedback"],
      },
    ];
    await t.test(
      "local-only mode rejects remote Host and forwarded requests before authentication",
      async () => {
        const rawStatus = await new Promise((resolve, reject) => {
          const r = httpRequest(
            origin + "/healthz",
            { headers: { Host: "attacker.example" } },
            (res) => {
              res.resume();
              resolve(res.statusCode);
            },
          );
          r.on("error", reject);
          r.end();
        });
        assert.equal(rawStatus, 403);
        assert.equal(
          (
            await request("/healthz", null, {
              "X-Forwarded-For": "203.0.113.1",
            })
          ).status,
          403,
        );
        assert.equal(
          (await request("/healthz", null, { Forwarded: "for=203.0.113.1" }))
            .status,
          403,
        );
        assert.equal(
          (await request("/healthz", null, { Host: `localhost:${port}` }))
            .status,
          200,
        );
      },
    );
    await t.test(
      "presentation type accepts slides and rejects executable overrides or foreign images",
      async () => {
        const types = await call("list_artifact_types");
        assert.match(JSON.stringify(types), /presentation/);
        deck = await call("create_artifact", {
          kind: "presentation",
          title: "Weekly review",
          slides,
        });
        app = await call("create_artifact", {
          title: "Tasks",
          source: "export default function App(){return <h1>Tasks</h1>}",
        });
        for (const args of [
          { slides: [] },
          { slides: [{ title: "Bad", layout: "unknown" }] },
          { slides: [{ title: "Bad", layout: "image" }] },
          { slides: [{ title: "x", unexpected: "y" }] },
          { slides, source: "export default ()=>null" },
          {
            slides,
            actions: { x: { source: "return state", input_schema: {} } },
          },
          { slides, css: "body{}" },
          { slides, components: { "lib/a.js": "export const x=1" } },
        ]) {
          const r = await request("/api/tools/create_artifact", {
            title: "Invalid",
            kind: "presentation",
            ...args,
          });
          assert.equal(r.status, 400, await r.text());
        }
        for (const args of [
          { source: "export default ()=>null" },
          { components: { "lib/a.js": "export const x=1" } },
          {
            slides: [{ title: "Foreign image", image_asset_id: randomUUID() }],
          },
        ])
          assert.equal(
            (
              await request("/api/tools/update_artifact", {
                artifact_id: deck.artifact_id,
                expected_version: 1,
                ...args,
              })
            ).status,
            400,
          );
        assert.equal(
          (
            await request("/api/tools/register_action", {
              artifact_id: deck.artifact_id,
              expected_version: 1,
              name: "bad",
              source: "return state;",
              input_schema: {},
            })
          ).status,
          400,
        );
        const saved = await call("get_artifact", {
          artifact_id: deck.artifact_id,
        });
        assert.equal(saved.version, 1);
        assert.deepEqual(saved.spec.actions, {});
        assert.deepEqual(saved.component_files, []);
      },
    );
    await t.test(
      "asset limit is exact; successful images work only in their artifact",
      async () => {
        // 1025 is the base64 rounding boundary, so decoded size must also be checked.
        for (const size of [1025, 2000])
          assert.equal(
            (
              await request("/api/tools/upload_asset", {
                artifact_id: deck.artifact_id,
                expected_version: 1,
                name: "large.png",
                mime: "image/png",
                data_base64: Buffer.alloc(size).toString("base64"),
              })
            ).status,
            413,
          );
        const png =
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=";
        const asset = await call("upload_asset", {
          artifact_id: deck.artifact_id,
          expected_version: 1,
          name: "sample.png",
          mime: "image/png",
          data_base64: png,
        });
        await call("update_artifact", {
          artifact_id: deck.artifact_id,
          expected_version: 2,
          slides: [
            ...slides,
            {
              layout: "image",
              title: "Sample image",
              image_asset_id: asset.asset.id,
              image_alt: "Sample pixel",
            },
          ],
        });
        assert.equal(
          (
            await request(
              `/api/artifacts/${app.artifact_id}/assets/${asset.asset.id}`,
            )
          ).status,
          404,
        );
        shared = await call("create_share", {
          artifact_id: deck.artifact_id,
          name: "Casey",
          can_edit: false,
        });
        const r = await fetch(
          `${origin}/api/shares/${shared.share_id}/redeem`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", Origin: origin },
            body: JSON.stringify({ code: shared.code }),
          },
        );
        assert.equal(r.status, 200);
        const cookie = r.headers.get("set-cookie").split(";")[0];
        assert.equal(
          (
            await fetch(origin + "/api/tools/pin_artifact", {
              method: "POST",
              headers: {
                Cookie: cookie,
                Origin: origin,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                artifact_id: deck.artifact_id,
                pinned: true,
              }),
            })
          ).status,
          401,
        );
      },
    );
    browser = await chromium.launch({
      headless: true,
      ...(existsSync("/usr/bin/chromium")
        ? { executablePath: "/usr/bin/chromium" }
        : {}),
    });
    const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
      }),
      page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await mkdir("evals/results", { recursive: true });
    await page.goto(origin);
    await page.getByLabel("Username", { exact: true }).fill("Owner");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in →" }).click();
    await t.test(
      "library search and pins survive reload and server restart",
      async () => {
        await expect(
          page.getByRole("heading", { name: "Artifacts", exact: true }),
        ).toBeVisible();
        await page
          .getByLabel("Search artifacts", { exact: true })
          .fill("weekLY");
        await expect(page.locator(".artifact-card")).toHaveCount(1);
        await page
          .getByRole("button", {
            name: "Options for Weekly review",
            exact: true,
          })
          .click();
        await page.getByRole("menuitem", { name: "Pin", exact: true }).click();
        const pinnedReview = page
          .getByRole("region", { name: "Pinned", exact: true })
          .getByRole("link", { name: "Weekly review" });
        await expect(pinnedReview).toBeVisible();
        await stop();
        await boot();
        await page.reload();
        await expect(
          page.getByLabel("Search artifacts", { exact: true }),
        ).toHaveValue("weekLY");
        await expect(pinnedReview).toBeVisible();
        await page.getByLabel("Search artifacts", { exact: true }).fill("");
        await page.getByLabel("Pinned only").check();
        await expect(page.locator(".artifact-card")).toHaveCount(1);
        await page.getByLabel("Pinned only").uncheck();
        await page.screenshot({
          path: "evals/results/library.png",
          fullPage: true,
        });
        const a = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        assert.deepEqual(
          a.violations.map((v) => ({
            id: v.id,
            nodes: v.nodes.map((n) => n.target),
          })),
          [],
        );
      },
    );
    await t.test(
      "artifact menu manages an independent library copy",
      async () => {
        const choose = async (title, action) => {
          await page
            .getByRole("button", { name: "Options for " + title, exact: true })
            .click();
          await page
            .getByRole("menuitem", { name: action, exact: true })
            .click();
        };
        const options = page.getByRole("button", {
          name: "Options for Tasks",
          exact: true,
        });
        for (const [device, viewport] of [
          ["mobile", { width: 375, height: 812 }],
          ["desktop", { width: 1440, height: 1000 }],
        ]) {
          await page.setViewportSize(viewport);
          await options.click();
          const menu = page.getByRole("menu");
          await expect(menu.getByRole("menuitem")).toHaveText([
            "Pin",
            "Rename",
            "Duplicate",
            "Copy link",
            "Share Link",
            "View Activity",
            "Delete",
          ]);
          await page.screenshot({
            path: `evals/results/library-menu-${device}.png`,
            animations: "disabled",
          });
          await page.keyboard.press("Escape");
          await expect(options).toBeFocused();
        }
        await context.grantPermissions(["clipboard-read", "clipboard-write"], {
          origin,
        });
        await choose("Tasks", "Copy link");
        await expect(page.getByText("Owner link copied")).toBeVisible();
        assert.equal(
          await page.evaluate(() => navigator.clipboard.readText()),
          origin + "/a/" + app.artifact_id,
        );
        await choose("Tasks", "Duplicate");
        await choose("Tasks (copy)", "Rename");
        await page
          .getByLabel("Artifact name", { exact: true })
          .fill("My tasks");
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await choose("My tasks", "View Activity");
        await expect(
          page.getByRole("heading", { name: "Viewer activity" }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await choose("My tasks", "Share Link");
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.keyboard.press("Escape");
        await choose("My tasks", "Delete");
        await page.getByRole("button", { name: "Cancel" }).click();
        const deletedToast = page
          .locator("[data-sonner-toast]")
          .filter({ hasText: "Successfully deleted the artifact" });
        await expect(deletedToast).toHaveCount(0);
        await choose("My tasks", "Delete");
        await page.getByRole("button", { name: "Delete", exact: true }).click();
        await expect(deletedToast).toHaveText(
          "Successfully deleted the artifact",
        );
        await expect(deletedToast).toBeInViewport();
        await page.screenshot({
          path: "evals/results/library-delete-toast.png",
          animations: "disabled",
        });
        await expect(
          page.getByRole("link", { name: "My tasks", exact: true }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("link", { name: "Tasks", exact: true }),
        ).toBeVisible();
      },
    );
    await t.test(
      "library uses shadcn, real previews and keyboard pinning in both themes",
      async () => {
        await expect(
          page.getByRole("heading", { name: "Pinned", exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "Recents", exact: true }),
        ).toBeVisible();
        await expect(
          page.locator('.artifact-card[data-slot="card"]'),
        ).toHaveCount(2);
        await expect(page.locator("#artifact-search")).toHaveAttribute(
          "data-slot",
          "input",
        );
        const options = page.getByRole("button", { name: "Options for Tasks" });
        await options.focus();
        for (const label of ["Pin", "Unpin"]) {
          await page.keyboard.press("Enter");
          const item = page.getByRole("menuitem", { name: label, exact: true });
          await expect(item).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(options).toBeFocused();
        }
        for (const theme of ["dark", "light"]) {
          if (theme === "light")
            await page
              .getByRole("button", { name: "Switch to light theme" })
              .click();
          for (const width of [375, 768, 1280, 1920]) {
            await page.setViewportSize({ width, height: 1000 });
            await expect(
              page.locator(".artifact-preview iframe").first(),
            ).toHaveAttribute("sandbox", "allow-scripts");
            assert.ok(
              await page.evaluate(
                () => document.documentElement.scrollWidth <= innerWidth,
              ),
            );
            const audit = await new AxeBuilder({ page })
              .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
              .analyze();
            assert.deepEqual(
              audit.violations.map((v) => ({
                id: v.id,
                nodes: v.nodes.map((n) => n.target),
              })),
              [],
              `${theme} ${width}`,
            );
          }
        }
        await page.reload();
        await expect(
          page.getByRole("button", { name: "Switch to dark theme" }),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Switch to dark theme" })
          .click();
        await page.setViewportSize({ width: 1440, height: 1000 });
      },
    );
    await t.test(
      "preview bridge blocks writes and foreign assets and keeps navigation inside the preview",
      async () => {
        const old = await call("get_artifact", {
          artifact_id: deck.artifact_id,
        });
        const ownedAsset = old.spec.assets[0].id;
        await page.goto(origin);
        const appIframe = page.locator(
          `a[href="/a/${app.artifact_id}"] iframe`,
        );
        await expect(appIframe).toHaveClass("is-ready");
        const handle = await appIframe.elementHandle();
        const sandbox = await handle.contentFrame();
        await sandbox.locator("h1").waitFor();
        await sandbox.evaluate(() => {
          window.__previewAnswers = {};
          addEventListener("message", (e) => {
            if (e.source === parent && e.data?.channel === "artifact-host")
              window.__previewAnswers[e.data.id] = e.data;
          });
        });
        const requests = [];
        const record = (r) => requests.push(r.url());
        page.on("request", record);
        await sandbox.evaluate((foreign) => {
          parent.postMessage(
            {
              channel: "artifact",
              id: 800,
              method: "action",
              params: { action: "save", input: {} },
            },
            "*",
          );
          parent.postMessage(
            {
              channel: "artifact",
              id: 801,
              method: "asset",
              params: { id: foreign },
            },
            "*",
          );
          parent.postMessage(
            {
              channel: "artifact",
              id: 802,
              method: "navigate",
              params: { key: "tab", value: "preview-only" },
            },
            "*",
          );
          parent.postMessage(
            { channel: "artifact", id: 803, method: "refresh" },
            "*",
          );
          parent.postMessage(
            {
              channel: "artifact",
              id: 804,
              method: "create_share",
              params: { name: "Unauthorized" },
            },
            "*",
          );
        }, ownedAsset);
        await expect
          .poll(() =>
            sandbox.evaluate(() => Object.keys(window.__previewAnswers).length),
          )
          .toBe(5);
        const answers = await sandbox.evaluate(() => window.__previewAnswers);
        assert.match(answers[800].error, /Open the artifact/);
        assert.match(answers[801].error, /Image unavailable/);
        assert.match(answers[804].error, /Open the artifact/);
        assert.equal(answers[802].result.tab, "preview-only");
        assert.equal(answers[803].result.can_edit, false);
        assert.equal(new URL(page.url()).search, "");
        assert.ok(
          !requests.some(
            (url) =>
              url.includes("/actions") ||
              url.includes("/assets/") ||
              url.includes("create_share"),
          ),
        );
        assert.equal(
          await sandbox.evaluate(() => {
            try {
              return Boolean(parent.document);
            } catch {
              return false;
            }
          }),
          false,
        );
        // Its own images remain readable in the presentation preview.
        const deckIframe = page.locator(
          `a[href="/a/${deck.artifact_id}"] iframe`,
        );
        const deckFrame = await (
          await deckIframe.elementHandle()
        ).contentFrame();
        await deckFrame.locator("h1").waitFor();
        await deckFrame.evaluate((id) => {
          addEventListener("message", (e) => {
            if (e.source === parent && e.data?.id === 805)
              window.__imageReply = e.data;
          });
          parent.postMessage(
            { channel: "artifact", id: 805, method: "asset", params: { id } },
            "*",
          );
        }, ownedAsset);
        await expect
          .poll(() =>
            deckFrame.evaluate(
              () => window.__imageReply?.result?.bytes.byteLength || 0,
            ),
          )
          .toBeGreaterThan(0);
        page.off("request", record);
        assert.equal(
          (await call("get_artifact", { artifact_id: deck.artifact_id }))
            .revision,
          old.revision,
        );
        // Filtering disposes of frames rather than leaving hidden apps running.
        await page
          .getByLabel("Search artifacts", { exact: true })
          .fill("no matching title");
        await expect(page.locator(".artifact-preview iframe")).toHaveCount(0);
        await expect(
          page.getByRole("heading", { name: "No matching artifacts" }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Clear filters" }).click();
        await expect(page.locator(".artifact-card")).toHaveCount(2);
      },
    );
    await t.test(
      "library distinguishes a load error from an empty collection",
      async () => {
        await page.route("**/api/artifacts", (route) =>
          route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "Temporarily unavailable" }),
          }),
        );
        await page.goto(origin);
        await expect(page.getByRole("alert")).toContainText(
          "Temporarily unavailable",
        );
        await expect(
          page.getByRole("heading", { name: "No artifacts yet" }),
        ).toHaveCount(0);
        await page.unroute("**/api/artifacts");
        await page.getByRole("button", { name: "Try again" }).click();
        await expect(page.locator(".artifact-card")).toHaveCount(2);
        await page.route("**/api/artifacts", (route) =>
          route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ artifacts: [] }),
          }),
        );
        await page.goto(origin);
        await expect(
          page.getByRole("heading", { name: "No artifacts yet" }),
        ).toBeVisible();
        await expect(page.locator(".artifact-preview iframe")).toHaveCount(0);
        await page.unroute("**/api/artifacts");
      },
    );
    await t.test(
      "presentation controls, query routing, notes and history work",
      async () => {
        await page.goto(`${origin}/a/${deck.artifact_id}?keep=yes`);
        const frame = page.frameLocator("iframe");
        await expect(
          frame.getByRole("heading", { name: "Project review", exact: true }),
        ).toBeVisible();
        await frame
          .getByRole("button", { name: "Next slide", exact: true })
          .click();
        await expect(
          frame.getByRole("heading", { name: "What changed", exact: true }),
        ).toBeVisible();
        assert.equal(new URL(page.url()).searchParams.get("keep"), "yes");
        assert.equal(new URL(page.url()).searchParams.get("slide"), "2");
        await page.reload();
        await expect(
          frame.getByRole("heading", { name: "What changed", exact: true }),
        ).toBeVisible();
        await frame.locator("h1").click();
        await page.keyboard.press("End");
        await expect(
          frame.getByRole("heading", { name: "Sample image", exact: true }),
        ).toBeVisible();
        await expect(frame.getByAltText("Sample pixel")).toHaveJSProperty(
          "naturalWidth",
          1,
        );
        await expect(
          frame.getByRole("button", { name: "Next slide", exact: true }),
        ).toBeDisabled();
        await page.keyboard.press("Home");
        await expect(
          frame.getByRole("heading", { name: "Project review", exact: true }),
        ).toBeVisible();
        await frame.getByRole("button", { name: "Notes", exact: true }).click();
        await expect(
          frame.getByText("Shared speaker note", { exact: true }),
        ).toBeVisible();
        await frame
          .getByRole("button", { name: "All slides", exact: true })
          .click();
        await page.keyboard.press("Escape");
        await expect(
          frame.getByRole("button", { name: "All slides", exact: true }),
        ).toBeFocused();
        await expect(
          frame.getByRole("heading", { name: "Project review", exact: true }),
        ).toBeVisible();
        await frame
          .getByRole("button", { name: "All slides", exact: true })
          .click();
        await frame.getByRole("button", { name: /03 Next steps/ }).click();
        await expect(
          frame.getByRole("heading", { name: "Next steps", exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: /fullscreen/i }),
        ).toHaveCount(0);
        await page.getByRole("button", { name: /^Artifact menu:/ }).click();
        await expect(
          page.getByRole("menuitem", { name: "Version history" }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await page.goBack();
        await expect(
          frame.getByRole("heading", { name: "Project review", exact: true }),
        ).toBeVisible();
        await page.goto(`${origin}/a/${deck.artifact_id}?__version=1&slide=4`);
        await expect(
          frame.getByRole("heading", { name: "Project review", exact: true }),
        ).toBeVisible();
        await expect(frame.locator("[role=status]")).toContainText("1 / 3");
        await page.goto(`${origin}/a/${deck.artifact_id}?slide=2`);
        await expect(
          frame.getByRole("heading", { name: "What changed", exact: true }),
        ).toBeVisible();
        await page.screenshot({
          path: "evals/results/presentation.png",
          fullPage: true,
        });
        for (const width of [375, 768]) {
          await page.setViewportSize({ width, height: 844 });
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
          );
          assert.ok(
            await frame
              .locator("html")
              .evaluate((el) => el.scrollWidth <= innerWidth + 1),
          );
          await page.screenshot({
            path: `evals/results/presentation-${width}.png`,
            fullPage: true,
          });
          await frame
            .getByRole("button", { name: "Previous slide", exact: true })
            .click();
          await expect(
            frame.getByRole("heading", { name: "Project review", exact: true }),
          ).toBeVisible();
          await frame
            .getByRole("button", { name: "Next slide", exact: true })
            .click();
          await expect(
            frame.getByRole("heading", { name: "What changed", exact: true }),
          ).toBeVisible();
        }
        assert.deepEqual(errors, []);
      },
    );
    await t.test(
      "shared viewer sees recipient name and has presentation controls without authoring access",
      async () => {
        const guest = await browser.newPage();
        await guest.goto(`${origin}/s/${shared.share_id}`);
        await guest.getByLabel("Access code").fill(shared.code);
        await guest.getByRole("button", { name: "Open artifact →" }).click();
        await expect(guest.locator(".identity")).toContainText("Casey");
        await expect(
          guest.getByRole("button", { name: /fullscreen/i }),
        ).toHaveCount(0);
        await guest
          .frameLocator("iframe")
          .getByRole("button", { name: "Next slide", exact: true })
          .click();
        await expect(
          guest
            .frameLocator("iframe")
            .getByRole("heading", { name: "What changed", exact: true }),
        ).toBeVisible();
        await expect(
          guest.getByRole("button", { name: "Share", exact: true }),
        ).toHaveCount(0);
        await guest.close();
      },
    );
  },
);
