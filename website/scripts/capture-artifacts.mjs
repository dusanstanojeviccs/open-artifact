import { spawn } from "node:child_process";
import { mkdtemp, readFile, mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { samples } from "../examples/fixtures.mjs";

// Run after the repository's `cargo build --locked` and `npm run build`.
// Each capture starts a real Rust server, creates the examples over MCP, checks
// their actions and persistence, and screenshots the rendered sandbox frames.
const website = fileURLToPath(new URL("../", import.meta.url));
const root = resolve(website, "..");
const binary = join(root, "target/debug/open-artifact");
if (!existsSync(binary))
  throw new Error("Build the Rust server first: cargo build --locked");
const dir = await mkdtemp(join(tmpdir(), "open-artifact-screens-"));
const socket = createServer();
await new Promise((r) => socket.listen(0, "127.0.0.1", r));
const port = socket.address().port;
await new Promise((r) => socket.close(r));
const origin = `http://127.0.0.1:${port}`,
  token = randomBytes(32).toString("hex"),
  password = randomBytes(20).toString("hex");
let server,
  browser,
  logs = "";
const output = join(website, "public/screenshots");
await mkdir(output, { recursive: true });
let id = 0;
async function rpc(method, params = {}) {
  const response = await fetch(origin + "/mcp", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  if (data.error) throw new Error(JSON.stringify(data.error));
  return data.result;
}
async function call(name, args = {}) {
  const data = await rpc("tools/call", { name, arguments: args });
  if (data.isError) throw new Error(JSON.stringify(data));
  return data.structuredContent || JSON.parse(data.content[0].text);
}

try {
  server = spawn(binary, [], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      PUBLIC_URL: origin,
      DATA_DIR: dir,
      ARTIFACT_USERNAME: "Dusan",
      ARTIFACT_PASSWORD: password,
      ARTIFACT_API_TOKEN: token,
      RUST_LOG: "warn",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (x) => (logs += x));
  server.stderr.on("data", (x) => (logs += x));
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(logs);
    try {
      if ((await fetch(origin + "/healthz")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(100);
  }
  assert.ok(ready, logs);
  await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "open-artifact-website-capture", version: "1.0.0" },
  });
  await call("get_building_skill");
  browser = await chromium.launch({
    ...(existsSync("/usr/bin/chromium")
      ? { executablePath: "/usr/bin/chromium" }
      : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 940 },
    reducedMotion: "reduce",
  });
  const login = await context.request.post(origin + "/api/login", {
    data: { username: "Dusan", password },
    headers: { Origin: origin },
  });
  assert.equal(login.status(), 200);
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (process.argv.includes("--templates")) await captureTemplates(page);
  else await captureGallery(page, errors);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  if (server?.exitCode === null) {
    const exited = new Promise((r) => server.once("exit", r));
    server.kill("SIGTERM");
    await exited;
  }
  await rm(dir, { recursive: true, force: true });
}

async function captureGallery(page, errors) {
  const css = await readFile(join(website, "examples/artifacts.css"), "utf8"),
    manifest = [];
  for (const sample of samples) {
    const created = await call("create_artifact", {
      title: sample.title,
      source: await readFile(
        join(website, `examples/${sample.id}.jsx`),
        "utf8",
      ),
      css,
      initial_state: sample.initial_state,
      actions: sample.actions,
    });
    await page.goto(new URL(created.url, origin).href, {
      waitUntil: "networkidle",
    });
    const frame = page.frameLocator("iframe");
    await expect(frame.locator("main")).toBeVisible();
    if (sample.id === "workspace") {
      await frame
        .getByRole("checkbox", { name: /Refine the wordmark/ })
        .click();
      await expect(
        frame.getByRole("checkbox", { name: /Refine the wordmark/ }),
      ).toBeChecked();
      await page.reload({ waitUntil: "networkidle" });
      await expect(
        frame.getByRole("checkbox", { name: /Refine the wordmark/ }),
      ).toBeChecked();
      const saved = await call("get_artifact", {
        artifact_id: created.artifact_id,
      });
      assert.equal(saved.state.tasks[0].done, true);
      await frame
        .getByRole("button", { name: "Projects", exact: true })
        .click();
      await expect(page).toHaveURL(/page=projects/);
      await page.reload({ waitUntil: "networkidle" });
      await expect(
        frame.getByRole("button", { name: "Projects", exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await frame.getByRole("button", { name: "People", exact: true }).click();
      await page.goBack();
      await expect(
        frame.getByRole("heading", { name: "Projects in motion." }),
      ).toBeVisible();
      await page.goForward();
      await expect(
        frame.getByRole("heading", { name: "Good work, together." }),
      ).toBeVisible();
    } else if (sample.id === "decision") {
      await frame.getByRole("button", { name: /02 Essential/ }).click();
      await frame
        .getByLabel("What should we keep or change?")
        .fill(
          "Keep the quiet layout. Try a warmer accent for the next iteration.",
        );
      await frame
        .getByRole("button", { name: "Save direction", exact: true })
        .click();
      await expect(
        frame.getByRole("button", { name: "Direction saved" }),
      ).toBeVisible();
      await page.reload({ waitUntil: "networkidle" });
      await expect(
        frame.getByRole("button", { name: /02 Essential/ }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        frame.getByLabel("What should we keep or change?"),
      ).toHaveValue(/warmer accent/);
      const saved = await call("get_artifact", {
        artifact_id: created.artifact_id,
      });
      assert.equal(saved.state.choice, "minimal");
      assert.equal(saved.state.by, "Dusan");
    } else {
      await frame
        .getByLabel("Speaker notes", { exact: true })
        .fill(
          "Introduce the idea: a calmer studio. Leave time for the team to respond.",
        );
      await frame
        .getByRole("button", { name: "Save notes", exact: true })
        .click();
      await expect(
        frame.getByRole("button", { name: "Saved", exact: true }),
      ).toBeVisible();
      await frame
        .getByRole("button", { name: "Next slide", exact: true })
        .click();
      await expect(page).toHaveURL(/slide=2/);
      await page.reload({ waitUntil: "networkidle" });
      await expect(
        frame.getByRole("heading", { name: "From noise to focus." }),
      ).toBeVisible();
      await frame.getByRole("button", { name: "Present", exact: true }).click();
      await expect(
        frame.getByRole("navigation", { name: "Slides" }),
      ).toBeHidden();
      await page.keyboard.press("ArrowRight");
      await expect(page).toHaveURL(/slide=3/);
      await page.keyboard.press("Escape");
      await expect(
        frame.getByRole("button", { name: "Present", exact: true }),
      ).toBeFocused();
      const saved = await call("get_artifact", {
        artifact_id: created.artifact_id,
      });
      assert.match(saved.state.notes[0], /team to respond/);
    }
    for (const screen of sample.screens) {
      if (screen.page)
        await frame
          .getByRole("button", {
            name: {
              overview: "Overview",
              projects: "Projects",
              people: "People",
            }[screen.page],
            exact: true,
          })
          .click();
      if (screen.slide)
        await frame
          .getByRole("navigation", { name: "Slides" })
          .getByRole("button")
          .nth(screen.slide - 1)
          .click();
      const images = {};
      for (const [size, width] of [
        ["desktop", 1280],
        ["mobile", 390],
      ]) {
        await page.setViewportSize({ width, height: 925 });
        await expect(frame.locator("main")).toBeVisible();
        const height = await frame
          .locator("main")
          .evaluate((el) => Math.ceil(el.scrollHeight));
        await page.setViewportSize({ width, height: height + 125 });
        const overflow = await frame
          .locator("main")
          .evaluate((el) => el.scrollWidth > el.clientWidth + 1);
        assert.equal(overflow, false, `${screen.id} ${size} overflows`);
        const imagePath = `/screenshots/${screen.id}-${size}.png`;
        await frame.locator("main").screenshot({
          path: join(website, "public", imagePath),
          animations: "disabled",
        });
        const png = await readFile(join(website, "public", imagePath));
        images[size] = {
          src: imagePath,
          width: png.readUInt32BE(16),
          height: png.readUInt32BE(20),
        };
      }
      manifest.push({
        id: screen.id,
        group: screen.group,
        name: screen.name,
        description: screen.description,
        ...images,
      });
    }
    console.log(
      `${sample.title}: MCP creation, actions, reload persistence, navigation, and every screen captured.`,
    );
  }
  assert.deepEqual(errors, []);
  await writeFile(
    join(website, "examples/screenshots.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  console.log(
    `Captured ${manifest.length * 2} screenshots from the actual local artifact runtime.`,
  );
}

async function captureTemplates(page) {
  const { templateShowcase } =
    await import("../examples/template-showcase.mjs");
  const { templates } = await call("list_artifact_templates");
  assert.deepEqual(
    templateShowcase.map((s) => s.template).sort(),
    templates.map((t) => t.id).sort(),
  );
  for (const sample of templateShowcase) {
    const created = await call("create_artifact_from_template", {
      template_id: sample.template,
      title: sample.title,
      data: sample.data,
    });
    for (const [size, width, height] of [
      ["desktop", 1200, 780],
      ["mobile", 390, 780],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto(created.url, { waitUntil: "networkidle" });
      const frame = page.frameLocator("iframe[sandbox]");
      await expect(
        frame.getByText(sample.readyText, { exact: true }).first(),
      ).toBeVisible();
      await page
        .locator("iframe[sandbox]")
        .screenshot({
          path: join(output, sample.id + "-" + size + ".png"),
          animations: "disabled",
        });
    }
  }
}
