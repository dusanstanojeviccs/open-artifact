import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

function run(name, responses) {
  const module = fileURLToPath(
    new URL(`../scripts/cloudflare-${name}.mjs`, import.meta.url),
  );
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    const responses = ${JSON.stringify(responses)}, calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push({path:new URL(url).pathname,method:options.method || 'GET',body:options.body && JSON.parse(options.body)});
      const next = responses.shift();
      if (!next) throw Error('Unexpected request');
      return {ok:next.status < 400,status:next.status,json:async()=>({success:next.status < 400,result:next.result,errors:[{code:10000}]})};
    };
    console.log = () => {};
    let error;
    try { await import(${JSON.stringify(module)}); } catch (e) { error=e.message; }
    process.stdout.write(JSON.stringify({calls,error}));
  `,
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        CLOUDFLARE_API_TOKEN: "test-token",
        CLOUDFLARE_ACCOUNT_ID: "test-account",
      },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
test("Cloudflare project setup creates only a missing project", () => {
  const existing = run("project", [{ status: 200 }]);
  assert.equal(existing.error, undefined);
  assert.equal(existing.calls.length, 1);
  const created = run("project", [{ status: 404 }, { status: 200 }]);
  assert.equal(created.error, undefined);
  assert.deepEqual(created.calls[1].body, {
    name: "open-artifact-website",
    production_branch: "main",
  });
  const denied = run("project", [{ status: 403 }]);
  assert.match(denied.error, /permissions/);
  assert.equal(denied.calls.length, 1);
});
test("Cloudflare domain setup preserves existing DNS and requires an active zone", () => {
  const pending = run("domain", [
    {
      status: 200,
      result: [
        {
          name: "openartifact.sh",
          status: "pending",
          name_servers: ["ns.example"],
        },
      ],
    },
  ]);
  assert.match(pending.error, /nameservers/);
  assert.equal(pending.calls.length, 1);
  const wrongAccount = run("domain", [
    {
      status: 200,
      result: [
        {
          name: "openartifact.sh",
          status: "active",
          account: { id: "different-account" },
        },
      ],
    },
  ]);
  assert.match(wrongAccount.error, /different account/);
  assert.equal(wrongAccount.calls.length, 1);
  const active = {
    status: 200,
    result: [{ id: "zone-id", name: "openartifact.sh", status: "active" }],
  };
  const foreign = run("domain", [
    active,
    { status: 200, result: [{ name: "openartifact.sh" }] },
    { status: 200, result: [{ type: "A", content: "192.0.2.1" }] },
  ]);
  assert.match(foreign.error, /points elsewhere/);
  assert.ok(foreign.calls.every((c) => c.method === "GET"));
  const configured = run("domain", [
    active,
    { status: 200, result: [{ name: "openartifact.sh" }] },
    {
      status: 200,
      result: [{ type: "CNAME", content: "open-artifact-website.pages.dev" }],
    },
  ]);
  assert.equal(configured.error, undefined);
  assert.ok(configured.calls.every((c) => c.method === "GET"));
  const added = run("domain", [
    active,
    { status: 200, result: [] },
    { status: 200, result: {} },
    { status: 200, result: [] },
    { status: 200, result: {} },
  ]);
  assert.equal(added.error, undefined);
  assert.deepEqual(added.calls.at(-1).body, {
    type: "CNAME",
    name: "openartifact.sh",
    content: "open-artifact-website.pages.dev",
    proxied: true,
    ttl: 1,
  });
});
