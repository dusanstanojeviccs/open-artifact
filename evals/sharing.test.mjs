import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { templateShowcase } from "../website/examples/template-showcase.mjs";
import AxeBuilder from "@axe-core/playwright";

test("sharing, public links and export", { timeout: 180000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "oa-sharing-"));
  const socket = createServer();
  await new Promise((r) => socket.listen(0, "127.0.0.1", r));
  const port = socket.address().port;
  await new Promise((r) => socket.close(r));
  const origin = `http://127.0.0.1:${port}`,
    token = randomBytes(32).toString("hex"),
    password = randomBytes(20).toString("hex");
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
  let browser,
    log = "";
  server.stdout.on("data", (x) => (log += x));
  server.stderr.on("data", (x) => (log += x));
  t.after(async () => {
    await browser?.close();
    if (server.exitCode === null) {
      const exited = new Promise((r) => server.once("exit", r));
      server.kill("SIGTERM");
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(origin + "/healthz")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(50);
  }
  assert.ok(ready, log);
  async function req(
    path,
    { method = "GET", body, owner = true, cookie, headers = {} } = {},
  ) {
    return fetch(origin + path, {
      method,
      headers: {
        ...(owner ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(cookie ? { Cookie: cookie, Origin: origin } : {}),
        ...(cookie?.startsWith("oa_link_")
          ? { "X-Artifact-Link": cookie.slice(8, cookie.indexOf("=")) }
          : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  async function ok(path, options) {
    const r = await req(path, options),
      d = await r.json();
    assert.equal(r.status, 200, JSON.stringify(d));
    return d;
  }
  const tool = (name, args) =>
    ok(`/api/tools/${name}`, { method: "POST", body: args });
  const artifact = await tool("create_artifact", {
    title: "Form & Field — design review",
    source: `import {useArtifact} from '@artifact/sdk'; export default function App(){const {state,actor,can_edit,action}=useArtifact();return <main style={{padding:40}}><h1>Design review</h1><p>{actor.name}</p><p>Saved: {state.count}</p><button disabled={!can_edit} onClick={()=>action('save',{})}>Save choice</button></main>}`,
    initial_state: { count: 0 },
    actions: {
      save: {
        source: "state.count++; state.by=actor.name; return state;",
        input_schema: { type: "object", additionalProperties: false },
      },
    },
  });
  const id = artifact.artifact_id;
  const other = await tool("create_artifact", {
    title: "Separate artifact",
    source: "export default ()=>null",
    initial_state: { private: "Never export this" },
  });
  const image =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6FjIAAAAASUVORK5CYII=";
  await tool("upload_asset", {
    artifact_id: id,
    expected_version: 1,
    name: "sample.png",
    mime: "image/png",
    data_base64: image,
  });
  let share, guestCookie, publicLink, publicCookie;
  const redeem = async (s) => {
    const r = await req(`/api/shares/${s.share_id}/redeem`, {
      method: "POST",
      body: { code: s.code },
      owner: false,
    });
    assert.equal(r.status, 200);
    return r.headers.get("set-cookie").split(";")[0];
  };
  const save = (cookie) =>
    req(`/api/artifacts/${id}/actions`, {
      method: "POST",
      owner: false,
      cookie,
      body: {
        action: "save",
        input: {},
        expected_revision: 0,
        expected_version: 2,
        request_id: randomUUID(),
      },
    });
  await t.test(
    "batch creation is atomic; permissions and replacement codes affect active sessions",
    async () => {
      assert.equal(
        (
          await req(`/api/artifacts/${id}/shares`, {
            method: "POST",
            body: { names: ["Valid", "x".repeat(81)], can_edit: false },
          })
        ).status,
        400,
      );
      assert.deepEqual((await ok(`/api/artifacts/${id}/shares`)).shares, []);
      const result = await ok(`/api/artifacts/${id}/shares`, {
        method: "POST",
        body: { names: ["Alex", "Maya"], can_edit: true },
      });
      [share] = result.shares;
      assert.notEqual(share.code, result.shares[1].code);
      const invitationCode = (s) =>
        new URLSearchParams(
          new URL(s.invitation_url, origin).hash.slice(1),
        ).get("code");
      const stored = (await ok(`/api/artifacts/${id}/shares`)).shares;
      assert.equal(
        stored.find((s) => s.share_id === share.share_id).invitation_url,
        share.invitation_url,
      );
      assert.notEqual(result.shares[1].invitation_url, share.invitation_url);
      guestCookie = await redeem(share);
      assert.equal(
        (
          await ok(`/api/artifacts/${id}`, {
            owner: false,
            cookie: guestCookie,
          })
        ).can_edit,
        true,
      );
      const unopened = (await ok(`/api/artifacts/${id}/shares`)).shares.find(
        (s) => s.share_id === share.share_id,
      );
      assert.equal(unopened.open_count, 0);
      assert.equal(unopened.last_opened_at, null);
      const asGuest = { owner: false, cookie: guestCookie };
      assert.equal(
        (await req(`/api/artifacts/${id}/shares`, asGuest)).status,
        401,
      );
      assert.equal(
        (
          await req(`/api/artifacts/${other.artifact_id}/opens`, {
            ...asGuest,
            method: "POST",
          })
        ).status,
        401,
      );
      await ok(`/api/shares/${share.share_id}`, {
        method: "PATCH",
        body: { can_edit: false },
      });
      assert.equal((await save(guestCookie)).status, 403);
      assert.equal(
        (
          await ok(`/api/artifacts/${id}`, {
            owner: false,
            cookie: guestCookie,
          })
        ).can_edit,
        false,
      );
      const rotated = await ok(`/api/shares/${share.share_id}/rotate`, {
        method: "POST",
        body: {},
      });
      assert.notEqual(rotated.code, share.code);
      assert.notEqual(rotated.invitation_url, share.invitation_url);
      assert.equal(
        (
          await req(`/api/shares/${share.share_id}/redeem`, {
            method: "POST",
            owner: false,
            body: { code: invitationCode(share) },
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await req(`/api/artifacts/${id}`, {
            owner: false,
            cookie: guestCookie,
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await req(`/api/shares/${share.share_id}/redeem`, {
            method: "POST",
            owner: false,
            body: { code: share.code },
          })
        ).status,
        401,
      );
      guestCookie = await redeem(rotated);
      const listing = await ok(`/api/artifacts/${id}/shares`);
      assert.ok(!JSON.stringify(listing).includes(rotated.code));
      assert.ok(!JSON.stringify(listing).includes("code_hash"));
      assert.equal(
        (
          await req(`/api/shares/${share.share_id}`, {
            method: "PATCH",
            body: { can_edit: "yes" },
          })
        ).status,
        422,
      );
    },
  );
  await t.test(
    "public links are opt-in, view-only by default, isolated and revocable",
    async () => {
      publicLink = await ok(`/api/artifacts/${id}/sharing`, {
        method: "PATCH",
        body: { mode: "public" },
      });
      assert.equal(publicLink.can_edit, false);
      assert.match(
        publicLink.url,
        /^\/p\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      const linkId = publicLink.url.split("/").at(-1);
      const opened = await req(`/api/public/${linkId}/open`, {
        method: "POST",
        body: { name: "Robin" },
        owner: false,
      });
      assert.equal(opened.status, 200);
      publicCookie = opened.headers.get("set-cookie").split(";")[0];
      const state = await ok(`/api/artifacts/${id}`, {
        owner: false,
        cookie: publicCookie,
      });
      assert.equal(state.actor.name, "Robin");
      assert.equal(state.can_edit, false);
      for (const field of ["source", "components", "actions"])
        assert.ok(!(field in state.spec));
      assert.equal((await save(publicCookie)).status, 403);
      assert.equal(
        (
          await req(`/api/artifacts/${other.artifact_id}`, {
            owner: false,
            cookie: publicCookie,
          })
        ).status,
        401,
      );
      const editable = await ok(`/api/artifacts/${id}/sharing`, {
        method: "PATCH",
        body: { mode: "public", can_edit: true },
      });
      assert.equal(editable.url, publicLink.url);
      assert.equal((await save(publicCookie)).status, 200);
      await ok(`/api/artifacts/${id}/sharing`, {
        method: "PATCH",
        body: { mode: "invited" },
      });
      assert.equal(
        (
          await req(`/api/artifacts/${id}`, {
            owner: false,
            cookie: publicCookie,
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await req(`/api/public/${linkId}/open`, {
            method: "POST",
            owner: false,
            body: { name: "Robin" },
          })
        ).status,
        404,
      );
      assert.equal(
        (
          await req(`/api/artifacts/${id}`, {
            owner: false,
            cookie: guestCookie,
          })
        ).status,
        200,
      );
      const replacement = await ok(`/api/artifacts/${id}/sharing`, {
        method: "PATCH",
        body: { mode: "public" },
      });
      assert.notEqual(replacement.url, publicLink.url);
      assert.equal(
        (
          await req(`/api/artifacts/${id}`, {
            owner: false,
            cookie: publicCookie,
          })
        ).status,
        401,
      );
      publicLink = replacement;
    },
  );
  await t.test(
    "only owners manage access or export; exports contain this version and assets without credentials",
    async () => {
      const publicOpened = await req(
        `/api/public/${publicLink.url.split("/").at(-1)}/open`,
        { method: "POST", body: { name: "Lee" }, owner: false },
      );
      assert.equal(publicOpened.status, 200);
      const currentPublicCookie = publicOpened.headers
        .get("set-cookie")
        .split(";")[0];
      const endpoints = [
        [`/api/artifacts/${id}/shares`, "GET"],
        [
          `/api/artifacts/${id}/shares`,
          "POST",
          { names: ["Intruder"], can_edit: true },
        ],
        [`/api/artifacts/${id}/shares`, "DELETE"],
        [`/api/artifacts/${id}/sharing`, "PATCH", { mode: "public" }],
        [`/api/shares/${share.share_id}`, "PATCH", { can_edit: true }],
        [`/api/shares/${share.share_id}/rotate`, "POST", {}],
        [`/api/artifacts/${id}/export`, "GET"],
      ];
      for (const [path, method, body] of endpoints) {
        assert.equal(
          (await req(path, { method, body, owner: false })).status,
          401,
          path,
        );
        assert.equal(
          (await req(path, { method, body, owner: false, cookie: guestCookie }))
            .status,
          401,
          path,
        );
        assert.equal(
          (
            await req(path, {
              method,
              body,
              headers: { Origin: "https://attacker.example" },
            })
          ).status,
          403,
          path,
        );
        assert.equal(
          (
            await req(path, {
              method,
              body,
              owner: false,
              cookie: currentPublicCookie,
            })
          ).status,
          401,
          path,
        );
      }
      const r = await req(
          `/api/artifacts/${id}/export?format=source&version=2`,
        ),
        exported = await r.json();
      assert.match(r.headers.get("content-disposition"), /^attachment;/);
      assert.equal(r.headers.get("cache-control"), "no-store");
      assert.equal(exported.version, 2);
      assert.equal(exported.state.count, 1);
      assert.equal(exported.state.by, "Robin");
      assert.equal(exported.assets[0].data_base64, image);
      assert.ok(exported.spec.source);
      assert.ok(exported.spec.components);
      assert.ok(exported.spec.actions.save);
      const serialized = JSON.stringify(exported);
      for (const secret of [
        token,
        password,
        share.code,
        "Never export this",
        other.artifact_id,
      ])
        assert.ok(!serialized.includes(secret));
      const old = await ok(`/api/artifacts/${id}/export?version=1`);
      assert.equal(old.assets.length, 0);
      assert.equal(old.state.count, 1);
      const state = await ok(`/api/artifacts/${id}/export?format=state`);
      assert.equal(state.state.count, 1);
      assert.ok(!state.spec);
      assert.ok(!state.assets);
      assert.equal(
        (await req(`/api/artifacts/${id}/export?format=zip`)).status,
        400,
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
    viewport: { width: 1280, height: 960 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  assert.ok(
    (
      await context.request.post(origin + "/api/login", {
        data: { username: "Dusan", password },
        headers: { Origin: origin },
      })
    ).ok(),
  );
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await mkdir("evals/results", { recursive: true });
  await t.test(
    "element comments persist, follow their target and respect shared access",
    async () => {
      const sample = templateShowcase.find((s) => s.template === "document");
      const { artifact_id } = await tool("create_artifact_from_template", {
        template_id: sample.template,
        title: sample.title,
        data: sample.data,
      });
      const path = `/api/artifacts/${artifact_id}/comments`;
      const list = () => ok(path + "?version=1");
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`${origin}/a/${artifact_id}`);
      const ui = page.frameLocator("iframe");
      const target = ui.getByRole("heading", { name: "Make a request" });
      await expect(target).toBeVisible();
      await page.getByRole("button", { name: "Add a comment" }).click();
      await ui.getByRole("button", { name: "Edit MDX", exact: true }).click();
      await expect(
        page.getByRole("textbox", { name: "Your comment" }),
      ).toBeFocused();
      await expect(ui.getByLabel("MDX source")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Add a comment" }).click();
      await target.hover({ position: { x: 80, y: 12 } });
      await expect(page.locator(".comment-highlight")).toBeVisible();
      await page.screenshot({ path: "evals/results/comments-select.png" });
      await target.click({ position: { x: 80, y: 12 } });
      const input = page.getByRole("textbox", { name: "Your comment" });
      await input.fill("Could we show the response alongside this request?");
      await page.screenshot({ path: "evals/results/comments-compose.png" });
      await page.getByRole("button", { name: "Post comment" }).click();
      const card = page.getByRole("region", {
        name: "Element comment",
        exact: true,
      });
      await expect(card).toContainText("Could we show the response");
      await page.reload();
      await page.getByRole("button", { name: "Show all comments" }).click();
      const panel = page.getByRole("region", { name: "All comments" });
      await panel
        .getByRole("button", { name: /Could we show the response/ })
        .click();
      await expect(card).toBeVisible();
      const pin = page.getByRole("button", {
        name: "Comment by Dusan on Make a request",
      });
      await expect(pin).toBeVisible();
      await page.screenshot({ path: "evals/results/comments-saved.png" });
      const {
        comments: [saved],
      } = await list();
      assert.equal(saved.author, "Dusan");
      const payload = {
        id: saved.id,
        body: saved.body,
        anchor: saved.anchor,
        version: 1,
      };
      assert.equal(
        (await ok(path, { method: "POST", body: payload })).comments.length,
        1,
      );
      const invite = await tool("create_share", {
        artifact_id,
        name: "Reader",
        can_edit: false,
      });
      const credential = { owner: false, cookie: await redeem(invite) };
      assert.equal(
        (await ok(path + "?version=1", credential)).comments[0].id,
        saved.id,
      );
      assert.equal(
        (await req(path, { ...credential, method: "POST", body: payload }))
          .status,
        403,
      );
      assert.equal(
        (
          await req(
            `/api/artifacts/${other.artifact_id}/comments?version=1`,
            credential,
          )
        ).status,
        401,
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(pin).toBeVisible();
      await page
        .getByRole("button", { name: "Close comment", exact: true })
        .click();
      await page.screenshot({ path: "evals/results/comments-mobile.png" });
      await ok(`/api/shares/${invite.share_id}`, {
        method: "PATCH",
        body: { can_edit: true },
      });
      const posted = await ok(path, {
        ...credential,
        method: "POST",
        body: {
          ...payload,
          id: randomUUID(),
          body: "Added a response example.",
        },
      });
      assert.equal(posted.comments[1].author, "Reader");
      assert.deepEqual((await ok(path + "?version=2")).comments, []);
      assert.equal(
        (
          await req(path, {
            method: "POST",
            body: { ...payload, id: randomUUID(), version: 2 },
          })
        ).status,
        409,
      );
      await page.setViewportSize({ width: 1280, height: 960 });
    },
  );
  await t.test(
    "two invitation tabs keep their own identity and permissions",
    async () => {
      const isolated = await tool("create_artifact", {
        title: "Identity check",
        source:
          "import {useArtifact} from '@artifact/sdk'; export default function App(){const {state,actor,can_edit,action}=useArtifact();return <main><p>{actor.name}</p><p>{state.by}</p><button disabled={!can_edit} onClick={()=>action('save',{})}>Save</button></main>}",
        actions: {
          save: {
            source: "state.by=actor.name; return state;",
            input_schema: { type: "object" },
          },
        },
      });
      const visitor = await browser.newContext();
      try {
        const tabs = [];
        for (const [name, can_edit] of [
          ["Editor", true],
          ["Reader", false],
        ]) {
          const invite = await tool("create_share", {
            artifact_id: isolated.artifact_id,
            name,
            can_edit,
          });
          const tab = await visitor.newPage();
          await tab.goto(origin + invite.url);
          await tab.getByLabel("Access code").fill(invite.code);
          await tab.getByRole("button", { name: /Open artifact/ }).click();
          const frame = tab.frameLocator('iframe[title="Identity check"]');
          await expect(frame.getByText(name, { exact: true })).toBeVisible();
          tabs.push(frame);
        }
        await expect(
          tabs[1].getByRole("button", { name: "Save" }),
        ).toBeDisabled();
        await tabs[0].getByRole("button", { name: "Save" }).click();
        await expect(tabs[0].getByText("Editor", { exact: true })).toHaveCount(
          2,
        );
        assert.equal(
          (await tool("get_artifact", { artifact_id: isolated.artifact_id }))
            .state.by,
          "Editor",
        );
        const editorTab = visitor.pages()[0];
        await editorTab.reload();
        await expect
          .poll(async () => {
            const { shares } = await ok(
              `/api/artifacts/${isolated.artifact_id}/shares`,
            );
            return Object.fromEntries(
              shares.map((s) => [s.name, s.open_count]),
            );
          })
          .toEqual({ Editor: 2, Reader: 1 });
        await page.goto(`${origin}/a/${isolated.artifact_id}`);
        await page.getByRole("button", { name: "Share", exact: true }).click();
        await expect(page.getByRole("menuitem")).toHaveCount(2);
        await page
          .getByRole("menuitem", { name: "View Activity", exact: true })
          .click();
        const editorActivity = page
          .getByRole("listitem")
          .filter({ hasText: "Editor" });
        await expect(editorActivity).toContainText("2 opens");
        await expect(editorActivity).toContainText("Last opened");
      } finally {
        await visitor.close();
      }
    },
  );
  await t.test(
    "share sheet supports invitations, permissions, clipboard, export and responsive accessible layouts",
    async () => {
      await ok(`/api/artifacts/${id}/sharing`, {
        method: "PATCH",
        body: { mode: "private" },
      });
      await page.goto(`${origin}/a/${id}`);
      await page.getByRole("button", { name: "Share", exact: true }).click();
      await page
        .getByRole("menuitem", { name: "Share Link", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const more = () =>
        dialog.getByRole("button", { name: "More artifact options" }).click();
      const back = () =>
        dialog.getByRole("button", { name: "Back", exact: true }).click();
      await expect(
        dialog.getByRole("heading", { name: /^Share / }),
      ).toBeFocused();
      await more();
      await page
        .getByRole("menuitem", { name: "Copy owner-only link" })
        .click();
      assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        `${origin}/a/${id}`,
      );
      for (const width of [375, 768, 1280, 1920])
        for (const theme of ["light", "dark"]) {
          await page.setViewportSize({ width, height: 960 });
          await page.evaluate(
            (theme) =>
              document.documentElement.classList.toggle(
                "dark",
                theme === "dark",
              ),
            theme,
          );
          await page.evaluate(() =>
            Promise.all(
              document.getAnimations().map((a) => a.finished.catch(() => {})),
            ),
          );
          await expect
            .poll(() =>
              dialog
                .boundingBox()
                .then((b) => b.x >= 0 && b.x + b.width <= width + 1),
            )
            .toBe(true);
          const box = await dialog.boundingBox();
          if (width > 700) {
            assert.ok(Math.abs(box.x + box.width / 2 - width / 2) <= 1);
            assert.ok(Math.abs(box.y + box.height / 2 - 480) <= 1);
          } else {
            assert.ok(Math.abs(box.y + box.height - 960) <= 1);
          }
          assert.deepEqual(
            (
              await new AxeBuilder({ page })
                .include('[role="dialog"]')
                .analyze()
            ).violations,
            [],
          );
          await page.screenshot({
            path: `evals/results/share-${width}-${theme}.png`,
          });
        }
      await page.setViewportSize({ width: 375, height: 812 });
      await page.evaluate(
        () => (document.documentElement.style.fontSize = "30px"),
      );
      await expect(dialog).toHaveClass(/guided-drawer/);
      const scaled = await dialog.boundingBox();
      assert.ok(scaled.x >= 0 && scaled.x + scaled.width <= 376);
      await expect(
        dialog.getByRole("button", { name: "Close sharing" }),
      ).toBeInViewport();
      await page.evaluate(() => (document.documentElement.style.fontSize = ""));
      await page.setViewportSize({ width: 1280, height: 960 });
      await dialog.getByRole("button", { name: /^Specific person/ }).click();
      await dialog.getByLabel("Name", { exact: true }).fill("Alex, Maya");
      await dialog
        .getByRole("button", { name: "Create a private link", exact: true })
        .click();
      await expect(
        dialog.getByRole("region", { name: "New invitation" }),
      ).toBeVisible();
      await dialog
        .getByRole("button", { name: "Copy invitation", exact: true })
        .click();
      await expect(
        dialog.getByRole("button", { name: "Copied", exact: true }),
      ).toBeVisible();
      const inviteUrl = await page.evaluate(() =>
        navigator.clipboard.readText(),
      );
      assert.match(inviteUrl, /\/s\/[a-f0-9-]+#code=[a-f0-9]{64}$/);
      const fresh = await browser.newContext();
      const guest = await fresh.newPage();
      await guest.goto(inviteUrl);
      await expect(guest.locator(".viewer iframe")).toBeVisible();
      assert.equal(new URL(guest.url()).hash, "");
      await fresh.close();
      await expect(
        dialog.getByRole("button", { name: "Copy invitation", exact: true }),
      ).toBeVisible();
      await dialog.getByLabel("Recipient", { exact: true }).click();
      await page.getByRole("option", { name: "Maya", exact: true }).click();
      await expect(dialog.getByLabel("Link", { exact: true })).not.toHaveValue(
        inviteUrl,
      );
      await dialog.getByRole("button", { name: "Done", exact: true }).click();
      await dialog.getByLabel("Permission for Alex", { exact: true }).click();
      await page
        .getByRole("option", { name: "Can interact", exact: true })
        .click();
      await expect(
        dialog.getByLabel("Permission for Alex", { exact: true }),
      ).toHaveText("Can interact");
      await dialog
        .getByRole("button", { name: "Access options for Alex" })
        .click();
      await page
        .getByRole("menuitem", { name: "Copy invitation", exact: true })
        .click();
      await expect(
        page.getByRole("menuitem", { name: "Copied", exact: true }),
      ).toBeVisible();
      assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        inviteUrl,
      );
      await page
        .getByRole("menuitem", { name: "New access code", exact: true })
        .click();
      await dialog
        .getByRole("button", { name: "Replace code", exact: true })
        .click();
      await expect(dialog.getByText("For Alex", { exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: "Done", exact: true }).click();
      await back();
      await more();
      await page.getByRole("menuitem", { name: "Export", exact: true }).click();
      const downloading = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Download JSON" }).click();
      const download = await downloading,
        exported = JSON.parse(await readFile(await download.path(), "utf8"));
      assert.equal(exported.artifact_id, id);
      assert.equal(exported.assets[0].data_base64, image);
      await dialog.getByRole("radio", { name: /Saved data/ }).check();
      const stateDownloading = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Download JSON" }).click();
      const stateDownload = await stateDownloading,
        state = JSON.parse(await readFile(await stateDownload.path(), "utf8"));
      assert.ok(!state.spec);
      await back();
      await page.evaluate(() => {
        window.savedWriteText = navigator.clipboard.writeText;
        navigator.clipboard.writeText = async () => {
          throw Error("Clipboard blocked");
        };
      });
      await more();
      await page
        .getByRole("menuitem", { name: "Copy owner-only link", exact: true })
        .click();
      await expect(dialog.getByLabel("Select and copy this text")).toHaveValue(
        `${origin}/a/${id}`,
      );
      await page.evaluate(() => {
        navigator.clipboard.writeText = window.savedWriteText;
        delete window.savedWriteText;
      });
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await expect(
        page.getByRole("button", { name: "Share", exact: true }),
      ).toBeFocused();
    },
  );
  await t.test(
    "public visitor opens without a code, can set a name, and loses access when restricted",
    async () => {
      const sharingPath = `/api/artifacts/${id}/sharing`;
      const settings = await (
        await context.request.get(origin + `/api/artifacts/${id}/shares`)
      ).json();
      const unrelated = await (
        await context.request.get(
          origin + `/api/artifacts/${other.artifact_id}/shares`,
        )
      ).json();
      for (const headers of [
        {},
        { "x-sharing-csrf": unrelated.sharing_csrf },
        {
          "x-sharing-csrf": settings.sharing_csrf,
          Origin: "https://foreign.example",
        },
        {
          "x-sharing-csrf": settings.sharing_csrf,
          "Sec-Fetch-Site": "cross-site",
        },
      ]) {
        const response = await context.request.patch(origin + sharingPath, {
          headers,
          data: { mode: "public" },
        });
        assert.equal(response.status(), 403);
      }
      // Forward the UI's real request as a preview proxy that omits Origin.
      await page.route("**" + sharingPath, async (route) => {
        const headers = { ...route.request().headers() };
        delete headers.origin;
        delete headers["x-sharing-csrf"];
        const response = await context.request.patch(origin + sharingPath, {
          headers,
          data: route.request().postDataJSON(),
        });
        await route.fulfill({ response });
      });
      await page.goto(`${origin}/a/${id}`);
      await page.getByRole("button", { name: "Share", exact: true }).click();
      await page
        .getByRole("menuitem", { name: "Share Link", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await dialog
        .getByRole("button", { name: /^Anyone with the link/ })
        .click();
      await expect(dialog.getByText("Only you", { exact: true })).toHaveCount(
        0,
      );
      const toggle = dialog.getByRole("checkbox", {
        name: "Make the artifact public",
      });
      await expect(toggle).not.toBeChecked();
      await expect(
        dialog.getByRole("button", { name: "Copy public link" }),
      ).toHaveCount(0);
      await dialog
        .getByText("Make the artifact public", { exact: true })
        .click({ position: { x: 12, y: 22 } });
      await expect(toggle).toBeChecked();
      await expect(
        dialog.getByRole("button", { name: "Copy public link" }),
      ).toBeVisible();
      for (const [width, height] of [
        [375, 640],
        [390, 667],
        [320, 568],
      ]) {
        await page.setViewportSize({ width, height });
        const scroll = dialog.locator(".share-scroll");
        await expect
          .poll(() =>
            scroll.evaluate((el) => el.scrollHeight - el.clientHeight),
          )
          .toBeLessThanOrEqual(1);
        await expect(
          dialog.getByRole("button", { name: "Copy public link" }),
        ).toBeInViewport({ ratio: 1 });
        await page.screenshot({
          path: `evals/results/share-public-${width}.png`,
        });
      }
      await page.setViewportSize({ width: 1280, height: 960 });
      await dialog
        .getByRole("button", { name: "Copy public link", exact: true })
        .click();
      await expect(
        dialog.getByRole("button", { name: "Copied", exact: true }),
      ).toBeVisible();
      const publicUrl = await page.evaluate(() =>
        navigator.clipboard.readText(),
      );
      const visitorContext = await browser.newContext(),
        visitor = await visitorContext.newPage();
      await visitor.goto(publicUrl);
      const frame = visitor.frameLocator(
        'iframe[title="Form & Field — design review"]',
      );
      await expect(
        frame.getByRole("heading", { name: "Design review" }),
      ).toBeVisible();
      await expect(
        frame.getByRole("button", { name: "Save choice" }),
      ).toBeDisabled();
      assert.equal(
        await visitor
          .getByRole("button", { name: "Share", exact: true })
          .count(),
        0,
      );
      await visitor
        .getByRole("button", { name: "Guest · View only", exact: true })
        .click();
      await visitor.getByLabel("Your name", { exact: true }).fill("Sam");
      await visitor.getByRole("button", { name: "Save", exact: true }).click();
      await expect(frame.getByText("Sam", { exact: true })).toBeVisible();
      await dialog.getByLabel("Public link permission").click();
      await page
        .getByRole("option", { name: "Can interact", exact: true })
        .click();
      await expect(
        frame.getByRole("button", { name: "Save choice" }),
      ).toBeEnabled({ timeout: 10000 });
      await frame.getByRole("button", { name: "Save choice" }).click();
      await expect(frame.getByText("Saved: 2", { exact: true })).toBeVisible();
      await dialog.getByLabel("Public link permission").click();
      await page.getByRole("option", { name: "Can view", exact: true }).click();
      await expect(
        frame.getByRole("button", { name: "Save choice" }),
      ).toBeDisabled({ timeout: 10000 });
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await expect(
        dialog.getByRole("button", { name: "Copy public link" }),
      ).toHaveCount(0);
      await expect(
        visitor.getByText("Access revoked", { exact: true }),
      ).toBeVisible({ timeout: 10000 });
      await visitor.reload();
      await expect(
        visitor.getByRole("heading", { name: "This link is unavailable" }),
      ).toBeVisible();
      assert.equal(
        (await ok(`/api/artifacts/${id}/shares`)).public_opens.open_count,
        1,
      );
      await visitorContext.close();
      await dialog.getByRole("button", { name: "Back", exact: true }).click();
      await dialog.getByRole("button", { name: /^People with access/ }).click();
      await dialog
        .getByRole("button", { name: "Remove everyone’s access" })
        .click();
      await dialog
        .getByRole("button", { name: "Remove access", exact: true })
        .click();
      await expect(dialog.getByLabel("Permission for Alex")).toHaveCount(0);
      assert.equal(
        (await ok(`/api/artifacts/${id}/shares`)).shares.filter(
          (s) => !s.revoked,
        ).length,
        0,
      );
      await dialog.getByRole("button", { name: "Back", exact: true }).click();
      await dialog
        .getByRole("button", { name: "More artifact options" })
        .click();
      await page.getByRole("menuitem", { name: "Rename artifact" }).click();
      await dialog
        .getByLabel("Artifact name", { exact: true })
        .fill("Design review — final");
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(
        page.getByRole("heading", {
          name: "Design review — final",
          exact: true,
        }),
      ).toBeVisible();
      assert.deepEqual(errors, []);
    },
  );
  await t.test(
    "failed access loads can be retried without presenting an empty people list",
    async () => {
      await page.route(`**/api/artifacts/${id}/shares`, (r) =>
        r.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "Sharing is temporarily unavailable" }),
        }),
      );
      await page.getByRole("button", { name: "Share", exact: true }).click();
      await page
        .getByRole("menuitem", { name: "Share Link", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByText("Sharing is temporarily unavailable", { exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: /^Specific person/ }),
      ).toBeDisabled();
      await page.unroute(`**/api/artifacts/${id}/shares`);
      await dialog
        .getByRole("button", { name: "Try again", exact: true })
        .click();
      await expect(
        dialog.getByRole("button", { name: /^Specific person/ }),
      ).toBeEnabled();
      await dialog.getByRole("button", { name: "Close sharing" }).click();
    },
  );
  await t.test(
    "public traffic is rate limited separately from owner login",
    async () => {
      let response;
      for (let i = 0; i < 121; i++)
        response = await req(`/api/public/${randomUUID()}/open`, {
          method: "POST",
          owner: false,
          body: { name: "Guest" },
        });
      assert.equal(response.status, 429);
      assert.equal(
        (
          await req("/api/login", {
            method: "POST",
            owner: false,
            body: { username: "Dusan", password },
          })
        ).status,
        200,
      );
    },
  );
});
