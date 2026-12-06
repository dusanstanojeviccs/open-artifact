import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes, createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

test(
  "MCP browser authorization, PKCE, refresh and revocation without an API token",
  { timeout: 90000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "oa-oauth-"));
    const socket = createServer();
    await new Promise((r) => socket.listen(0, "127.0.0.1", r));
    const port = socket.address().port;
    await new Promise((r) => socket.close(r));
    const origin = `http://127.0.0.1:${port}`;
    let password = randomBytes(20).toString("hex"),
      logs = "",
      server,
      browser,
      client;
    const config = join(dir, "config.json");
    async function boot() {
      await writeFile(
        config,
        JSON.stringify({
          username: "Owner",
          password,
          port,
          public_url: origin,
          data_dir: join(dir, "data"),
        }),
      );
      const env = { ...process.env };
      for (const key of [
        "ARTIFACT_USERNAME",
        "ARTIFACT_PASSWORD",
        "ARTIFACT_API_TOKEN",
        "ARTIFACT_CONFIG",
        "PUBLIC_URL",
        "PORT",
        "HOST",
        "ALLOW_OUTSIDE_REQUESTS",
        "DATA_DIR",
        "RAILWAY_PUBLIC_DOMAIN",
      ])
        delete env[key];
      server = spawn(
        resolve("target/debug/open-artifact"),
        ["--config", config],
        { env, stdio: ["ignore", "pipe", "pipe"] },
      );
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
        const done = new Promise((r) => server.once("exit", r));
        server.kill("SIGTERM");
        await done;
      }
    }
    t.after(async () => {
      await client?.close();
      await browser?.close();
      await stop();
      await rm(dir, { recursive: true, force: true });
    });
    await boot();
    const json = (path, body, headers = {}) =>
      fetch(origin + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
    const form = (body) =>
      fetch(origin + "/oauth/token", {
        method: "POST",
        body: new URLSearchParams(body),
      });
    const initialize = (token) =>
      json(
        "/mcp",
        {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "eval", version: "1" },
          },
        },
        token === undefined ? {} : { Authorization: `Bearer ${token}` },
      );
    async function mcp(token) {
      try {
        return await initialize(token);
      } catch (error) {
        // Restart checks can hit a pooled socket from the previous process.
        // Only retry this read-only probe, and only for a connection reset.
        if (error.cause?.code !== "ECONNRESET") throw error;
        return initialize(token);
      }
    }
    let cookie, provider, authorizationURL, tokens, information, verifier, code;
    await t.test(
      "unauthenticated requests advertise discovery; empty bearer never signs in",
      async () => {
        for (const value of [undefined, "", "bad-token"]) {
          const res = await mcp(value);
          assert.equal(res.status, 401);
          assert.match(
            res.headers.get("www-authenticate"),
            /oauth-protected-resource\/mcp/,
          );
        }
        const resource = await (
          await fetch(origin + "/.well-known/oauth-protected-resource/mcp")
        ).json();
        assert.equal(resource.resource, origin + "/mcp");
        assert.deepEqual(resource.authorization_servers, [origin]);
        const metadata = await fetch(
          origin + "/.well-known/oauth-authorization-server",
          { headers: { Origin: "https://client.example" } },
        );
        assert.equal(metadata.headers.get("access-control-allow-origin"), "*");
        assert.deepEqual(
          (await metadata.json()).code_challenge_methods_supported,
          ["S256"],
        );
        const res = await json("/api/login", { username: "Owner", password });
        assert.equal(res.status, 200);
        cookie = res.headers.get("set-cookie").split(";")[0];
      },
    );
    await t.test(
      "rejects unsafe registration and requires owner login for consent",
      async () => {
        for (const redirect of [
          "javascript:alert(1)",
          "http://remote.example/callback",
          "https://example.com/#fragment",
          "https://user:pass@example.com/cb",
          "https://example.com\\evil",
        ]) {
          assert.equal(
            (await json("/oauth/register", { redirect_uris: [redirect] }))
              .status,
            400,
          );
        }
        assert.equal(
          (await fetch(origin + "/api/oauth/connections")).status,
          401,
        );
      },
    );
    await t.test(
      "official SDK discovers, registers, opens browser consent and exchanges a one-time code",
      async () => {
        provider = {
          get redirectUrl() {
            return origin + "/oauth/complete";
          },
          get clientMetadata() {
            return {
              client_name: "Test AI",
              redirect_uris: [origin + "/oauth/complete"],
              grant_types: ["authorization_code", "refresh_token"],
              response_types: ["code"],
              token_endpoint_auth_method: "none",
            };
          },
          clientInformation: () => information,
          saveClientInformation: (value) => (information = value),
          tokens: () => tokens,
          saveTokens: (value) => (tokens = value),
          codeVerifier: () => verifier,
          saveCodeVerifier: (value) => (verifier = value),
          redirectToAuthorization: (value) => (authorizationURL = value),
          state: () => "test-state",
        };
        assert.equal(
          await auth(provider, { serverUrl: origin + "/mcp" }),
          "REDIRECT",
        );
        assert.equal(
          authorizationURL.searchParams.get("code_challenge_method"),
          "S256",
        );
        browser = await chromium.launch({
          headless: true,
          ...(existsSync("/usr/bin/chromium")
            ? { executablePath: "/usr/bin/chromium" }
            : {}),
        });
        const context = await browser.newContext({
          viewport: { width: 390, height: 844 },
        });
        const page = await context.newPage();
        await page.goto(authorizationURL.href);
        await page.getByLabel("Username").fill("Owner");
        await page.getByLabel("Password", { exact: true }).fill(password);
        await page
          .getByRole("button", { name: "Sign in →", exact: true })
          .click();
        await expect(
          page.getByRole("heading", { name: "Connect your AI" }),
        ).toBeVisible();
        await expect(page.getByText("Test AI", { exact: true })).toBeVisible();
        assert.equal(
          (await page.locator("body").textContent()).includes(password),
          false,
        );
        await mkdir("evals/results", { recursive: true });
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          true,
          "consent fits a phone screen",
        );
        await page.screenshot({
          path: "evals/results/oauth-consent-mobile.png",
          fullPage: true,
        });
        assert.deepEqual(
          (await new AxeBuilder({ page }).analyze()).violations,
          [],
        );
        await page
          .getByRole("button", { name: "Connect", exact: true })
          .click();
        await expect(page.getByLabel("Connection code")).toBeVisible();
        code = await page.getByLabel("Connection code").inputValue();
        assert.equal(new URL(page.url()).search, "");
        // Wrong verifier, redirect, resource or client cannot steal the code.
        const exchange = {
          grant_type: "authorization_code",
          client_id: information.client_id,
          code,
          redirect_uri: provider.redirectUrl,
          code_verifier: verifier,
          resource: origin + "/mcp",
        };
        for (const wrong of [
          { code_verifier: "x".repeat(43) },
          { redirect_uri: origin + "/other" },
          { resource: origin + "/other" },
          { client_id: "unknown" },
        ])
          assert.equal((await form({ ...exchange, ...wrong })).status, 400);
        assert.equal(
          await auth(provider, {
            serverUrl: origin + "/mcp",
            authorizationCode: code,
          }),
          "AUTHORIZED",
        );
        assert.equal((await form(exchange)).status, 400, "code is single use");
        assert.ok(tokens.access_token && tokens.refresh_token);
        client = new Client({ name: "OAuth eval", version: "1" });
        await client.connect(
          new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
            authProvider: provider,
          }),
        );
        const result = await client.callTool({
          name: "create_artifact",
          arguments: {
            title: "Authorized artifact",
            source: "export default function App(){return <h1>Connected</h1>}",
            initial_state: { connected: true },
          },
        });
        assert.equal(result.isError, false);
        await page.goto(origin + "/connections");
        await expect(page.getByLabel("MCP server URL")).toHaveValue(origin + "/mcp");
        await expect(page.getByRole("link", { name: "Setup instructions by client" }))
          .toHaveAttribute("href", "https://openartifact.sh/docs/connect/");
        await expect(page.getByText("Test AI", { exact: true })).toBeVisible();
        await page.close();
      },
    );
    await t.test(
      "consent validates redirect, resource, PKCE, origin and browser session",
      async () => {
        const request = Object.fromEntries(authorizationURL.searchParams);
        for (const wrong of [
          { redirect_uri: "https://evil.example/cb" },
          { resource: "https://evil.example/mcp" },
          { code_challenge_method: "plain" },
          { scope: "admin" },
        ]) {
          assert.equal(
            (
              await json(
                "/api/oauth/authorize",
                { ...request, ...wrong, allow: true },
                { Cookie: cookie, Origin: origin },
              )
            ).status,
            400,
          );
        }
        assert.equal(
          (
            await json(
              "/api/oauth/authorize",
              { ...request, allow: true },
              { Cookie: cookie },
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await json(
              "/api/oauth/authorize",
              { ...request, allow: true },
              { Cookie: cookie, Origin: "https://evil.example" },
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await json(
              "/api/oauth/authorize",
              { ...request, allow: true },
              { Authorization: `Bearer ${tokens.access_token}` },
            )
          ).status,
          401,
        );
        const denied = await (
          await json(
            "/api/oauth/authorize",
            { ...request, allow: false },
            { Cookie: cookie, Origin: origin },
          )
        ).json();
        assert.equal(
          new URL(denied.redirect_uri).searchParams.get("error"),
          "access_denied",
        );
      },
    );
    async function freshGrant() {
      const request = Object.fromEntries(authorizationURL.searchParams);
      const decision = await (
        await json(
          "/api/oauth/authorize",
          { ...request, allow: true },
          { Cookie: cookie, Origin: origin },
        )
      ).json();
      const newCode = new URL(decision.redirect_uri).searchParams.get("code");
      return (
        await form({
          grant_type: "authorization_code",
          client_id: information.client_id,
          code: newCode,
          redirect_uri: provider.redirectUrl,
          code_verifier: verifier,
        })
      ).json();
    }
    await t.test(
      "refresh rotates tokens atomically; reuse revokes the grant",
      async () => {
        const refresh = {
          grant_type: "refresh_token",
          client_id: information.client_id,
          refresh_token: tokens.refresh_token,
          resource: origin + "/mcp",
        };
        assert.equal(
          (await form({ ...refresh, client_id: "other-client" })).status,
          400,
        );
        const renewedResponse = await form(refresh);
        assert.equal(renewedResponse.status, 200);
        const renewed = await renewedResponse.json();
        assert.notEqual(renewed.refresh_token, tokens.refresh_token);
        assert.equal((await mcp(tokens.access_token)).status, 401);
        assert.equal((await mcp(renewed.access_token)).status, 200);
        assert.equal((await form(refresh)).status, 400);
        assert.equal(
          (await mcp(renewed.access_token)).status,
          401,
          "replay revokes the whole token family",
        );
      },
    );
    await t.test(
      "terminal adapter uses private cached login; owner can disconnect it",
      async () => {
        const grant = await freshGrant();
        const old = process.env.OPEN_ARTIFACT_CLIENT_CONFIG_DIR;
        process.env.OPEN_ARTIFACT_CLIENT_CONFIG_DIR = join(dir, "client-login");
        try {
          const { saveCredentials, accessToken } =
            await import("../scripts/mcp-auth.mjs");
          await saveCredentials(origin, {
            client_id: information.client_id,
            ...grant,
            expires_at: 0,
          });
          // A stopped adapter from the previous login left its legacy lock behind.
          await mkdir(
            join(
              process.env.OPEN_ARTIFACT_CLIENT_CONFIG_DIR,
              createHash("sha256").update(origin).digest("hex") + ".json.lock",
            ),
          );
          const access = await accessToken(origin);
          assert.equal((await mcp(access)).status, 200);
          const adapter = spawn(
            process.execPath,
            ["scripts/mcp-stdio.mjs", origin],
            {
              env: { ...process.env, ARTIFACT_API_TOKEN: "" },
              stdio: ["pipe", "pipe", "pipe"],
            },
          );
          let out = "";
          adapter.stdout.on("data", (d) => (out += d));
          adapter.stdin.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: 7,
              method: "initialize",
              params: {
                protocolVersion: "2025-11-25",
                capabilities: {},
                clientInfo: { name: "terminal", version: "1" },
              },
            }) + "\n",
          );
          await new Promise((r) => adapter.on("exit", r));
          assert.equal(JSON.parse(out).result.serverInfo.name, "open-artifact");
          const list = await (
            await fetch(origin + "/api/oauth/connections", {
              headers: { Cookie: cookie },
            })
          ).json();
          const disconnected = await fetch(
            origin + "/api/oauth/connections/" + list[0].id,
            { method: "DELETE", headers: { Cookie: cookie, Origin: origin } },
          );
          assert.equal(disconnected.status, 200);
          assert.equal((await mcp(access)).status, 401);
        } finally {
          if (old === undefined)
            delete process.env.OPEN_ARTIFACT_CLIENT_CONFIG_DIR;
          else process.env.OPEN_ARTIFACT_CLIENT_CONFIG_DIR = old;
        }
      },
    );
    await t.test(
      "expired codes and tokens are rejected, and token revocation is client-bound",
      async () => {
        let grant = await freshGrant();
        const db = new DatabaseSync(join(dir, "data/catalog.sqlite"));
        const digest = (value) =>
          createHash("sha256").update(value).digest("hex");
        try {
          const row = db
            .prepare(
              "SELECT access_hash,refresh_hash FROM oauth_grants WHERE access_hash=?",
            )
            .get(digest(grant.access_token));
          assert.equal(row.refresh_hash, digest(grant.refresh_token));
          db.prepare(
            "UPDATE oauth_grants SET access_expires=0 WHERE access_hash=?",
          ).run(row.access_hash);
          assert.equal((await mcp(grant.access_token)).status, 401);
          const refreshed = await form({
            grant_type: "refresh_token",
            client_id: information.client_id,
            refresh_token: grant.refresh_token,
          });
          assert.equal(refreshed.status, 200);
          grant = await refreshed.json();
          db.prepare(
            "UPDATE oauth_grants SET expires=0 WHERE access_hash=?",
          ).run(digest(grant.access_token));
          assert.equal(
            (
              await form({
                grant_type: "refresh_token",
                client_id: information.client_id,
                refresh_token: grant.refresh_token,
              })
            ).status,
            400,
          );
          const request = Object.fromEntries(authorizationURL.searchParams);
          const decision = await (
            await json(
              "/api/oauth/authorize",
              { ...request, allow: true },
              { Cookie: cookie, Origin: origin },
            )
          ).json();
          const staleCode = new URL(decision.redirect_uri).searchParams.get(
            "code",
          );
          db.prepare(
            "UPDATE oauth_grants SET code_expires=0 WHERE code_hash=?",
          ).run(digest(staleCode));
          assert.equal(
            (
              await form({
                grant_type: "authorization_code",
                client_id: information.client_id,
                code: staleCode,
                redirect_uri: provider.redirectUrl,
                code_verifier: verifier,
              })
            ).status,
            400,
          );
        } finally {
          db.close();
        }
        grant = await freshGrant();
        const revoke = (client_id) =>
          fetch(origin + "/oauth/revoke", {
            method: "POST",
            body: new URLSearchParams({
              client_id,
              token: grant.refresh_token,
            }),
          });
        assert.equal((await revoke("wrong-client")).status, 200);
        assert.equal((await mcp(grant.access_token)).status, 200);
        assert.equal((await revoke(information.client_id)).status, 200);
        assert.equal((await mcp(grant.access_token)).status, 401);
      },
    );
    await t.test(
      "tokens survive restart and are revoked when admin credentials change",
      async () => {
        const grant = await freshGrant();
        await stop();
        await boot();
        assert.equal((await mcp(grant.access_token)).status, 200);
        await stop();
        password = randomBytes(20).toString("hex");
        await boot();
        assert.equal((await mcp(grant.access_token)).status, 401);
        assert.equal(
          (await fetch(origin + "/api/me", { headers: { Cookie: cookie } }))
            .status,
          401,
        );
        assert.ok(
          !logs.includes(code) &&
            !logs.includes(grant.access_token) &&
            !logs.includes(password),
        );
      },
    );
  },
);

test("an interrupted refresh cannot overwrite a newer login, including during legacy migration", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "oa-login-race-"));
  const old = process.env.OPEN_ARTIFACT_CLIENT_CONFIG_DIR;
  const token = process.env.ARTIFACT_API_TOKEN;
  process.env.OPEN_ARTIFACT_CLIENT_CONFIG_DIR = dir;
  delete process.env.ARTIFACT_API_TOKEN;
  t.after(async () => {
    if (old === undefined) delete process.env.OPEN_ARTIFACT_CLIENT_CONFIG_DIR;
    else process.env.OPEN_ARTIFACT_CLIENT_CONFIG_DIR = old;
    if (token !== undefined) process.env.ARTIFACT_API_TOKEN = token;
    await rm(dir, { recursive: true, force: true });
  });
  const origin = "http://localhost:3000";
  const { accessToken, saveCredentials, readCredentials } =
    await import("../scripts/mcp-auth.mjs");
  const started = Promise.withResolvers(),
    resume = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", async () => {
    started.resolve();
    await resume.promise;
    return Response.json({
      access_token: "old-rotated",
      refresh_token: "rotated",
      expires_in: 3600,
    });
  });
  const legacy = join(
    dir,
    createHash("sha256").update(origin).digest("hex") + ".json",
  );
  await writeFile(
    legacy,
    JSON.stringify({ client_id: "old", refresh_token: "first", expires_at: 0 }),
    { mode: 0o600 },
  );
  const refreshing = accessToken(origin);
  await started.promise;
  try {
    await saveCredentials(origin, {
      client_id: "new",
      access_token: "new-access",
      expires_at: Date.now() + 3600000,
    });
  } finally {
    resume.resolve();
  }
  assert.equal(await refreshing, "new-access");
  assert.equal((await readCredentials(origin)).client_id, "new");
  assert.equal(existsSync(legacy), false);
});
