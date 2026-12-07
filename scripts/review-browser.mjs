// The parent supplies only server-created test URLs. Each case gets fresh browser storage.
import { chromium, firefox } from "playwright-core";
import { existsSync } from "node:fs";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { flows, reference } = JSON.parse(Buffer.concat(chunks));
const clean = (value) =>
  String(value)
    .replace(/#[a-f0-9]{64}/gi, "#[private]")
    .slice(0, 1000);

async function runCase(browser, flow) {
  const { name, steps, viewport } = flow;
  const url = new URL(flow.url);
  const api = "/api/artifacts/" + url.pathname.split("/").pop();
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    acceptDownloads: false,
  });
  const result = {
    name,
    viewport,
    completed: 0,
    passed: false,
    errors: [],
    browser_notes: [],
    accessibility: "",
  };
  try {
    await context.route("**/*", (route) => {
      const req = route.request(),
        target = new URL(req.url()),
        path = target.pathname;
      const liveUrl = new URL(api + "/live", url);
      liveUrl.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const allowed =
        (req.method() === "GET" && target.href === liveUrl.href) ||
        (target.origin === url.origin &&
          ((req.method() === "GET" &&
            ([
              url.pathname,
              "/frame",
              "/static/shell.js",
              "/static/shell.css",
              "/static/icon.svg",
              api,
              api + "/bundle",
            ].includes(path) ||
              path.startsWith(api + "/assets/"))) ||
            (req.method() === "POST" && path === api + "/actions")));
      return allowed ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(3500);
    page.setDefaultNavigationTimeout(7000);
    const record = (value) => {
      const message = clean(value);
      // Browser diagnostics for the blocked WebRTC directive and Playwright's
      // empty screenshot-sync stylesheet ("body {}") can arrive on either event.
      if (
        message ===
          "Unrecognized Content-Security-Policy directive 'webrtc'." ||
        (message.includes("style-src") &&
          message.includes(
            "sha256-YjaKGiklmzC6wjXA513HAMmzus8VE61XCOT+SmwNZWA=",
          ))
      ) {
        if (!result.browser_notes.includes(message))
          result.browser_notes.push(message);
      } else if (
        result.errors.length < 10 &&
        !result.errors.includes(message)
      ) {
        result.errors.push(message);
      }
    };
    page.on("pageerror", (e) => record(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") record(m.text());
    });
    const frame = page.frameLocator("iframe[sandbox]");
    async function ready() {
      // Set the artifact's CSS viewport to the dimensions of the reference.
      await page
        .locator(".viewer")
        .evaluate((viewer) => viewer.classList.add("review-capture"));
      await frame.locator("#root > *").first().waitFor({ state: "attached" });
    }
    try {
      await page.goto(flow.url);
      await ready();
      result.rendered_viewport = await frame.locator("body").evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }));
      for (const step of steps) {
        if (step.op === "reload") {
          await page.reload();
          await ready();
        } else {
          const target = frame.getByRole(step.role, {
            name: step.name,
            exact: true,
          });
          switch (step.op) {
            case "click":
              await target.click();
              break;
            case "fill":
              await target.fill(step.value);
              break;
            case "press":
              await target.press(step.value);
              break;
            case "visible":
              await target.waitFor({ state: "visible" });
              break;
            case "text":
              await target
                .filter({ hasText: step.value })
                .waitFor({ state: "visible" });
              break;
            default:
              throw Error("Unknown browser step");
          }
        }
        result.completed++;
      }
      await frame.locator("body").evaluate(async (body) => {
        await document.fonts.ready;
        const images = Array.from(body.querySelectorAll("img")).filter(
          (img) => img.getBoundingClientRect().width && img.loading !== "lazy",
        );
        const end = Date.now() + 2000;
        while (
          images.some((img) => !img.complete || !img.naturalWidth) &&
          Date.now() < end
        )
          await new Promise((r) => setTimeout(r, 50));
        if (images.some((img) => !img.complete || !img.naturalWidth))
          throw Error("A visible image did not load");
      });
    } catch (e) {
      record(e.message);
    }
    const issue = await page.locator(".issue-message").allTextContents();
    issue.forEach(record);
    if (await page.locator("iframe[sandbox]").count()) {
      try {
        result.accessibility = (
          await frame.locator("body").ariaSnapshot({ timeout: 1500 })
        ).slice(0, 12000);
      } catch (e) {
        record(e.message);
      }
    }
    const jpeg = await page.screenshot({
      type: "jpeg",
      quality: 80,
      caret: "initial",
      timeout: 3500,
    });
    result.passed = result.completed === steps.length && !result.errors.length;
    return { result, jpeg };
  } finally {
    await context.close();
  }
}

async function sheet(browser, panels) {
  if (panels.length === 1) return panels[0].data;
  const page = await browser.newPage();
  try {
    // Compose decoded pixels on a blank page. Labels are drawn as text.
    return await page.evaluate(
      async (panels) => {
        const images = await Promise.all(
          panels.map(async (p) => {
            const img = new Image();
            img.src = p.src;
            await img.decode();
            return img;
          }),
        );
        const maxWidth = Math.max(...images.map((i) => i.width));
        const scale = Math.min(1, 3600 / (panels.length * maxWidth));
        const width = Math.ceil(maxWidth * scale),
          height = Math.ceil(Math.max(...images.map((i) => i.height)) * scale);
        const canvas = document.createElement("canvas");
        canvas.width = width * panels.length;
        canvas.height = height + 40;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#edeef0";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.font = "16px sans-serif";
        images.forEach((img, i) => {
          const x = i * width;
          ctx.fillStyle = "#15171a";
          ctx.fillText(panels[i].name, x + 8, 26, width - 16);
          ctx.drawImage(img, x, 40, img.width * scale, img.height * scale);
        });
        return canvas.toDataURL("image/jpeg", 0.83).split(",")[1];
      },
      panels.map((p) => ({
        name: p.name,
        src: "data:" + p.mime + ";base64," + p.data,
      })),
    );
  } finally {
    await page.close();
  }
}
let browser;
try {
  const path =
    process.env.ARTIFACT_CHROMIUM ||
    [
      ...[
        process.env.ProgramFiles,
        process.env["ProgramFiles(x86)"],
        process.env.LOCALAPPDATA,
      ]
        .filter(Boolean)
        .flatMap((dir) => [
          dir + "/Google/Chrome/Application/chrome.exe",
          dir + "/Microsoft/Edge/Application/msedge.exe",
        ]),
      "/usr/bin/chromium",
      "/usr/bin/google-chrome",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ].find(existsSync);
  try {
    browser = process.env.ARTIFACT_FIREFOX
      ? await firefox.launch({
          channel: "moz-firefox",
          executablePath: process.env.ARTIFACT_FIREFOX,
          firefoxUserPrefs: { "security.sandbox.content.level": 6 },
          timeout: 10000,
        })
      : await chromium.launch({
          executablePath: path,
          chromiumSandbox: true,
          timeout: 7000,
        });
  } catch {
    throw Error(
      "The sandboxed browser could not launch. Check the browser installation and host permissions, or use open_artifact_test with a local browser.",
    );
  }
  const reports = [],
    panels = [];
  if (reference)
    panels.push({
      name: "Reference · " + reference.name,
      mime: "image/png",
      data: reference.image.data,
    });
  for (const flow of flows) {
    const { result, jpeg } = await runCase(browser, flow);
    reports.push(result);
    panels.push({
      name: flow.name,
      mime: "image/jpeg",
      data: jpeg.toString("base64"),
    });
  }
  const data = await sheet(browser, panels);
  process.stdout.write(
    JSON.stringify({
      passed: reports.every((r) => r.passed),
      reports,
      image: { type: "image", mimeType: "image/jpeg", data },
    }),
  );
} catch (e) {
  process.stdout.write(JSON.stringify({ error: clean(e.message) }));
} finally {
  await browser?.close();
}
