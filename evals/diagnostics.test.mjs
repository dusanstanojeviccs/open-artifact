import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test(
  "artifact toolbar and recoverable diagnostics",
  { timeout: 120000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "oa-diagnostics-"));
    const socket = createServer();
    await new Promise((r) => socket.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${socket.address().port}`;
    const port = socket.address().port;
    await new Promise((r) => socket.close(r));
    const token = randomBytes(32).toString("hex"),
      password = randomBytes(20).toString("hex");
    let browser,
      serverLog = "";
    const server = spawn(resolve("target/debug/open-artifact"), [], {
      env: {
        ...process.env,
        PORT: String(port),
        HOST: "127.0.0.1",
        PUBLIC_URL: origin,
        DATA_DIR: dir,
        ARTIFACT_USERNAME: "Dusan",
        ARTIFACT_PASSWORD: password,
        ARTIFACT_API_TOKEN: token,
        ALLOW_OUTSIDE_REQUESTS: "false",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout.on("data", (d) => (serverLog += d));
    server.stderr.on("data", (d) => (serverLog += d));
    t.after(async () => {
      await browser?.close();
      if (server.exitCode === null) {
        const exited = new Promise((r) => server.once("exit", r));
        server.kill("SIGTERM");
        await exited;
      }
      await rm(dir, { recursive: true, force: true });
    });
    let booted = false;
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(origin + "/healthz")).ok) {
          booted = true;
          break;
        }
      } catch {}
      await delay(50);
    }
    assert.ok(booted, serverLog);
    async function tool(name, args) {
      const response = await fetch(origin + "/api/tools/" + name, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
      });
      const result = await response.json();
      assert.equal(response.status, 200, JSON.stringify(result));
      return result;
    }
    const source = `import React,{useState} from 'react'; import {useArtifact} from '@artifact/sdk';
    export default function App(){const {state,action}=useArtifact();const [broken,setBroken]=useState(false);if(broken) throw new Error('Review panel could not render');
      async function save(){console.info('User chose Save');console.log({password:'browser-secret',step:'review'});try{await action('save')}catch(e){console.warn('Save stayed on the page')}}
      return <main style={{padding:32,fontFamily:'system-ui'}}><h1>Project review</h1><p>Saved decisions: {state.count}</p><button onClick={()=>action('good')}>Save a decision</button><button onClick={save}>Fail save</button><button onClick={()=>{console.info('Opening review panel');setBroken(true)}}>Open broken panel</button><button onClick={()=>{console.info('Starting async step');Promise.reject(new Error('Async step failed'))}}>Fail async</button></main>}`;
    const app = await tool("create_artifact", {
      title: "Project review",
      source,
      initial_state: { count: 0 },
      actions: {
        save: {
          source:
            "console.info('Validating decision');console.warn('token=backend-secret');state.count=999;throw new Error('Decision is missing a reviewer');",
          input_schema: { type: "object" },
        },
        good: {
          source: "console.info('Decision saved');state.count++;return state;",
          input_schema: { type: "object" },
        },
      },
    });
    await tool("update_artifact", {
      artifact_id: app.artifact_id,
      expected_version: 1,
      title: "Project review",
    });
    const shared = await tool("create_share", {
      artifact_id: app.artifact_id,
      name: "Casey",
      can_edit: true,
    });
    browser = await chromium.launch({
      headless: true,
      ...(existsSync("/usr/bin/chromium")
        ? { executablePath: "/usr/bin/chromium" }
        : {}),
    });
    const context = await browser.newContext({
      permissions: ["clipboard-read", "clipboard-write"],
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const unexpected = [];
    page.on("pageerror", (e) => {
      if (!/Review panel could not render|Async step failed/.test(e.message))
        unexpected.push(e.message);
    });
    await page.goto(origin);
    await page.getByLabel("Username").fill("Dusan");
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in →" }).click();
    await expect(
      page.getByRole("heading", { name: "Artifacts", exact: true }),
    ).toBeVisible();
    await page.goto(`${origin}/a/${app.artifact_id}`);
    const frame = page.frameLocator("iframe");
    await expect(
      frame.getByRole("heading", { name: "Project review" }),
    ).toBeVisible();
    await mkdir("evals/results", { recursive: true });
    async function openMenu() {
      await page
        .getByRole("button", { name: /^Artifact menu:/, exact: true })
        .click();
    }
    async function copiedReport(p = page) {
      await p
        .getByRole("button", { name: /Copy fix prompt|Copied fix prompt/ })
        .click();
      return p.evaluate(() => navigator.clipboard.readText());
    }
    function parse(prompt) {
      return JSON.parse(prompt.slice(prompt.indexOf("\n{") + 1));
    }

    await t.test(
      "compact toolbar, pinning, history and accessible menus work at all sizes",
      async () => {
        await openMenu();
        await page.getByRole("menuitem", { name: "Pin", exact: true }).click();
        await expect(page.getByRole("menu")).toHaveCount(0);
        await expect
          .poll(
            async () => (await tool("list_artifacts", {})).artifacts[0].pinned,
          )
          .toBe(true);
        await openMenu();
        await expect(
          page.getByRole("menuitem", { name: "Unpin", exact: true }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(
          page.getByRole("button", { name: /^Artifact menu:/, exact: true }),
        ).toBeFocused();
        await openMenu();
        await page.getByRole("menuitem", { name: "Version history" }).click();
        await page
          .getByRole("menuitemradio", { name: "Preview v1", exact: true })
          .click();
        await expect(page).toHaveURL(/__version=1/);
        await expect(
          page.getByText("Actions are disabled.", { exact: false }),
        ).toBeVisible();
        await openMenu();
        await page.getByRole("menuitem", { name: "Version history" }).click();
        await page
          .getByRole("menuitemradio", { name: "Live · v2", exact: true })
          .click();
        await expect(page).not.toHaveURL(/__version/);
        await openMenu();
        await page
          .getByRole("menuitem", { name: "Share", exact: true })
          .click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(
          page.getByRole("button", { name: /^Artifact menu:/ }),
        ).toBeFocused();
        for (const mode of ["dark", "light"]) {
          await page.evaluate((mode) => {
            localStorage.setItem("open-artifact:theme", mode);
            document.documentElement.classList.toggle("dark", mode === "dark");
          }, mode);
          for (const width of [375, 768, 1280, 1920]) {
            await page.setViewportSize({ width, height: 900 });
            await openMenu();
            const box = await page.locator(".viewer-bar").boundingBox();
            assert.ok(box.height <= 64);
            assert.equal(
              await page.evaluate(
                () => document.documentElement.scrollWidth > innerWidth,
              ),
              false,
            );
            const audit = await new AxeBuilder({ page })
              .include(".viewer-bar")
              .include(".artifact-menu")
              .analyze();
            assert.deepEqual(
              audit.violations.map((v) => v.id),
              [],
            );
            await page.screenshot({
              path: `evals/results/toolbar-${mode}-${width}.png`,
            });
            await page.keyboard.press("Escape");
          }
        }
      },
    );
    await t.test(
      "caught action failure copies identity, exact version, exception and intervening logs without credentials",
      async () => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await frame
          .getByRole("button", { name: "Save a decision", exact: true })
          .click();
        await expect(frame.getByText("Saved decisions: 1")).toBeVisible();
        await frame
          .getByRole("button", { name: "Fail save", exact: true })
          .click();
        await expect(
          page.getByRole("heading", { name: "An action failed" }),
        ).toBeVisible();
        const prompt = await copiedReport(),
          report = parse(prompt);
        assert.equal(report.artifact.id, app.artifact_id);
        assert.equal(report.version, 2);
        assert.equal(report.revision, 1);
        assert.equal(report.user.name, "Dusan");
        assert.equal(report.action.name, "save");
        assert.equal(report.action.expected_version, 2);
        assert.match(
          report.exception.message,
          /Decision is missing a reviewer/,
        );
        assert.ok(report.exception.stack.length > 0);
        for (const log of [
          "Decision saved",
          "User chose Save",
          "Validating decision",
          "Save stayed on the page",
        ])
          assert.ok(prompt.includes(log), log);
        for (const secret of [
          token,
          password,
          shared.code,
          "browser-secret",
          "backend-secret",
        ])
          assert.ok(!prompt.includes(secret));
        assert.match(prompt, /\[redacted\]/);
        const saved = await tool("get_artifact", {
          artifact_id: app.artifact_id,
        });
        assert.equal(saved.state.count, 1);
        assert.equal(saved.revision, 1);
        await page.screenshot({ path: "evals/results/action-failure.png" });
        // A forged message from the host or a sibling window must not enter the report.
        await page.getByRole("button", { name: "Dismiss error" }).click();
        await page.evaluate(() =>
          window.postMessage(
            {
              channel: "artifact",
              method: "diagnostic",
              params: {
                kind: "exception",
                message: "forged sibling exception",
                fatal: true,
              },
            },
            "*",
          ),
        );
        await delay(50);
        await expect(
          page.getByRole("button", { name: "Copy fix prompt" }),
        ).toHaveCount(0);
        await frame
          .getByRole("button", { name: "Save a decision", exact: true })
          .click();
        await expect(frame.getByText("Saved decisions: 2")).toBeVisible();
      },
    );
    await t.test(
      "render and asynchronous crashes leave a usable copy button, reload and clipboard fallback",
      async () => {
        await frame
          .getByRole("button", { name: "Open broken panel", exact: true })
          .click();
        await expect(
          page.getByRole("heading", { name: "The artifact couldn’t continue" }),
        ).toBeVisible();
        await expect(page.locator("iframe")).toHaveCount(0);
        const report = parse(await copiedReport());
        assert.match(report.exception.message, /Review panel could not render/);
        assert.ok(
          report.logs.some((l) => l.message.includes("Opening review panel")),
        );
        for (const width of [375, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          const audit = await new AxeBuilder({ page }).analyze();
          assert.deepEqual(
            audit.violations.map((v) => v.id),
            [],
          );
          await page.screenshot({
            path: `evals/results/artifact-crash-${width}.png`,
          });
        }
        await page.evaluate(() =>
          Object.defineProperty(navigator, "clipboard", {
            value: { writeText: () => Promise.reject(Error("Denied")) },
            configurable: true,
          }),
        );
        await page.getByRole("button", { name: /Copied fix prompt/ }).click();
        await expect(
          page.getByRole("textbox", { name: "Fix prompt", exact: true }),
        ).toBeFocused();
        await expect(
          page.getByRole("textbox", { name: "Fix prompt", exact: true }),
        ).toContainText(app.artifact_id);
        await page
          .getByRole("button", { name: "Reload artifact", exact: true })
          .click();
        await expect(
          frame.getByRole("heading", { name: "Project review" }),
        ).toBeVisible();
        await frame
          .getByRole("button", { name: "Fail async", exact: true })
          .click();
        await expect(
          page.getByRole("button", { name: "Copy fix prompt" }),
        ).toBeVisible();
        assert.match(await copiedReport(), /Async step failed/);
        await page.reload();
        await expect(
          page.getByRole("button", { name: "Copy fix prompt" }),
        ).toHaveCount(0);
        assert.deepEqual(unexpected, []);
      },
    );
    await t.test(
      "bundle initialization errors are caught before React mounts",
      async () => {
        const broken = await tool("create_artifact", {
          title: "Broken initialization",
          source:
            "console.info('Starting artifact'); throw new Error('Initialization failed'); export default function App(){return <main>Ready</main>}",
        });
        await page.goto(`${origin}/a/${broken.artifact_id}`);
        await expect(
          page.getByRole("heading", { name: "The artifact couldn’t continue" }),
        ).toBeVisible();
        const report = parse(await copiedReport());
        assert.equal(report.artifact.id, broken.artifact_id);
        assert.equal(report.version, 1);
        assert.match(report.exception.message, /Initialization failed/);
        assert.ok(
          report.logs.some((log) => log.message.includes("Starting artifact")),
        );
        assert.ok(
          !report.logs.some((log) => log.message.includes("Decision saved")),
        );
      },
    );
    await t.test(
      "shared diagnostics use the recipient identity and never include the access code or other artifacts",
      async () => {
        const guestContext = await browser.newContext({
          permissions: ["clipboard-read", "clipboard-write"],
        });
        const guest = await guestContext.newPage();
        await guest.goto(`${origin}/s/${shared.share_id}`);
        await guest.getByLabel("Access code").fill(shared.code);
        await guest.getByRole("button", { name: "Open artifact →" }).click();
        await guest
          .frameLocator("iframe")
          .getByRole("button", { name: "Fail save", exact: true })
          .click();
        const prompt = await copiedReport(guest),
          report = parse(prompt);
        assert.equal(report.user.name, "Casey");
        assert.equal(report.user.role, "editor");
        assert.equal(report.artifact.url, `${origin}/a/${app.artifact_id}`);
        assert.ok(!prompt.includes(shared.code));
        assert.ok(!prompt.includes(`/s/${shared.share_id}`));
        assert.ok(!prompt.includes("Decision saved"));
        await guest
          .getByRole("button", { name: /^Artifact menu:/, exact: true })
          .click();
        await expect(
          guest.getByRole("menuitem", { name: "Pin", exact: true }),
        ).toHaveCount(0);
        await expect(
          guest.getByRole("menuitem", { name: "Share", exact: true }),
        ).toHaveCount(0);
        await guestContext.close();
      },
    );
  },
);
