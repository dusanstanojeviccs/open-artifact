import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const command = (process.env.DOCKER_COMMAND || "docker").split(" ");
const execDocker = (args, input) =>
  execFileSync(command[0], [...command.slice(1), ...args], {
    encoding: "utf8",
    input,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    maxBuffer: 32 * 1024 * 1024,
    timeout: 60_000,
  }).trim();
const docker = (...args) => execDocker(args);
const name = `open-artifact-eval-${randomUUID()}`;
const volume = `${name}-data`;
const temp = await mkdtemp(join(tmpdir(), "artifact-container-"));
await writeFile(
  join(temp, "env"),
  `ARTIFACT_USERNAME=ContainerOwner\nARTIFACT_PASSWORD=${randomBytes(20).toString("hex")}\n`,
  { mode: 0o600 },
);

// With no network interface except loopback, use docker exec for HTTP requests.
// No published port, host proxy, registry, DNS or external network is available.
let cookie;
const httpClient = `
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  const {path, body, cookie} = JSON.parse(text);
  const payload = path === '/api/login' ? {username: process.env.ARTIFACT_USERNAME, password: process.env.ARTIFACT_PASSWORD} : body;
  const response = await fetch('http://127.0.0.1:3000' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {'Content-Type': 'application/json', ...(cookie ? {Cookie: cookie, Origin: 'http://localhost:3000'} : {})},
    body: body === undefined ? undefined : JSON.stringify(payload),
    signal: AbortSignal.timeout(25_000),
  });
  console.log(JSON.stringify({status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], base64: Buffer.from(await response.arrayBuffer()).toString('base64')}));
`;
function rawRequest(path, body) {
  const result = JSON.parse(
    execDocker(
      [
        "exec",
        "-i",
        "--user",
        "node",
        name,
        "node",
        "--input-type=module",
        "-e",
        httpClient,
      ],
      JSON.stringify({ path, body, cookie }),
    ),
  );
  if (result.cookie) cookie = result.cookie;
  return { status: result.status, bytes: Buffer.from(result.base64, "base64") };
}
function request(path, body, expectedStatus = 200) {
  const result = rawRequest(path, body);
  const data = JSON.parse(result.bytes.toString());
  assert.equal(result.status, expectedStatus, JSON.stringify(data));
  return data;
}
function call(tool, args = {}, expectedStatus = 200) {
  return request(`/api/tools/${tool}`, args, expectedStatus);
}
async function boot() {
  docker(
    "run",
    "--pull=never",
    "-d",
    "--network=none",
    "--name",
    name,
    "--env-file",
    join(temp, "env"),
    "-v",
    `${volume}:/data`,
    process.env.ARTIFACT_EVAL_IMAGE || "open-artifact:eval",
  );
  assert.equal(
    docker("inspect", "--format", "{{.HostConfig.NetworkMode}}", name),
    "none",
  );
  for (let i = 0; i < 100; i++) {
    try {
      if (rawRequest("/healthz").status === 200) {
        request("/api/login", {});
        return;
      }
    } catch {}
    await delay(100);
  }
  throw new Error(`Container did not start: ${docker("logs", name)}`);
}

try {
  await boot();
  const status = docker("exec", name, "cat", "/proc/1/status");
  assert.match(status, /Uid:\s+1000\s+1000/);
  docker(
    "exec",
    "--user",
    "node",
    name,
    "node",
    "--input-type=module",
    "-e",
    `
    import assert from 'node:assert/strict';
    import {readFileSync, existsSync, accessSync, constants} from 'node:fs';
    const read = path => JSON.parse(readFileSync(path, 'utf8'));
    const manifest = read('/app/package.json');
    const lock = read('/app/package-lock.json');
    for (const [name, version] of Object.entries(manifest.dependencies)) {
      assert.equal(read('/app/node_modules/' + name + '/package.json').version, version, name);
      assert.equal(lock.packages['node_modules/' + name].version, version, name);
    }
    for (const manager of ['npm', 'npx', 'yarn', 'yarnpkg', 'corepack', 'pnpm', 'pnpx']) {
      assert.equal(existsSync('/usr/local/bin/' + manager), false, manager);
    }
    assert.equal(existsSync('/app/scripts/vendor-ui.mjs'), false);
    assert.throws(() => accessSync('/app/node_modules', constants.W_OK));
  `,
  );

  // The MDX parser must ship with the image and compile without registry access.
  const documentTemplate = call("get_artifact_template", {
    template_id: "document",
  });
  const document = call("create_artifact_from_template", {
    template_id: "document",
    title: "Offline handbook",
    data: documentTemplate.example,
  });
  assert.equal(
    call("get_artifact", { artifact_id: document.artifact_id }).spec.template
      .id,
    "document",
  );

  // Keep all exports reachable so esbuild must resolve the entire component graph.
  const catalog = call("list_components");
  assert.equal(catalog.files.length, 58);
  const imports = catalog.files
    .map((path, i) => `import * as C${i} from ${JSON.stringify("@/" + path)};`)
    .join("\n");
  const source = `${imports}
    import {useArtifact} from '@artifact/sdk';
    import {Button} from '@/components/ui/button';
    const modules = [${catalog.files.map((_, i) => `C${i}`).join(",")}];
    export default function App() {
      const {state,action} = useArtifact();
      return <main className="p-7"><Button onClick={() => action("increment",{by:1})}>{state.count}</Button><p>{modules.map(m => Object.keys(m).length).join(',')}</p></main>;
    }`;
  const artifact = call("create_artifact", {
    title: "Offline container catalog",
    source,
    initial_state: { count: 0 },
    actions: {
      increment: {
        source: "state.count += input.by; return state;",
        input_schema: {
          type: "object",
          properties: { by: { type: "integer" } },
          required: ["by"],
          additionalProperties: false,
        },
      },
    },
  });
  const review = call("test_artifact_ui", {
    artifact_id: artifact.artifact_id,
    steps: [
      { op: "click", role: "button", name: "0" },
      { op: "visible", role: "button", name: "1" },
      { op: "reload" },
      { op: "visible", role: "button", name: "1" },
    ],
  });
  assert.equal(review.passed, true, JSON.stringify(review.reports));
  assert.ok(review.image.data.length > 1000);
  const artifactPath = `/api/artifacts/${artifact.artifact_id}`;
  const bundle = rawRequest(`${artifactPath}/bundle`);
  assert.equal(bundle.status, 200);
  assert.match(bundle.bytes.toString(), /\.p-7\s*\{/); // Real Tailwind output, not just className text.
  const payload = {
    action: "increment",
    input: { by: 3 },
    expected_version: 1,
    expected_revision: 0,
    request_id: randomUUID(),
  };
  const result = request(`${artifactPath}/actions`, payload);
  assert.equal(result.state.count, 3);

  const component = call("get_component", {
    artifact_id: artifact.artifact_id,
    path: "components/ui/button.tsx",
  });
  const changedSource = component.source.replace(
    'data-slot="button"',
    'data-slot="button" data-offline-edit="yes"',
  );
  assert.notEqual(changedSource, component.source);
  const updated = call("update_components", {
    artifact_id: artifact.artifact_id,
    expected_version: 1,
    components: { "components/ui/button.tsx": changedSource },
  });
  assert.equal(updated.version, 2);
  assert.match(
    rawRequest(`${artifactPath}/bundle`).bytes.toString(),
    /data-offline-edit/,
  );
  for (const dependency of ["not-installed-package", "https://esm.sh/react"]) {
    call(
      "update_artifact",
      {
        artifact_id: artifact.artifact_id,
        expected_version: 2,
        source: `import UI from ${JSON.stringify(dependency)}; export default function App(){return <UI/>}`,
      },
      400,
    );
  }

  const asset = call("upload_asset", {
    artifact_id: artifact.artifact_id,
    expected_version: 2,
    name: "pixel.png",
    mime: "image/png",
    data_base64:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  });
  docker("stop", name);
  docker("rm", name);
  await boot();
  const persisted = request(artifactPath);
  assert.equal(persisted.state.count, 3);
  assert.equal(persisted.revision, 1);
  assert.equal(persisted.version, 3);
  assert.equal(persisted.spec.assets[0].id, asset.asset.id);
  assert.match(
    rawRequest(`${artifactPath}/bundle`).bytes.toString(),
    /data-offline-edit/,
  );
  assert.equal(
    call("get_component", {
      artifact_id: artifact.artifact_id,
      path: component.path,
    }).source,
    changedSource,
  );
  const bytes = rawRequest(`${artifactPath}/assets/${asset.asset.id}`);
  assert.equal(bytes.status, 200);
  assert.ok(bytes.bytes.length > 0);
  assert.deepEqual(request(`${artifactPath}/actions`, payload), result);
  console.log(
    "PASS: network-disabled image ships all locked dependencies, builds the full shadcn/Tailwind catalog, edits components without downloads, rejects remote/missing imports, runs actions, and preserves bundles/state/assets across container replacement.",
  );
} finally {
  try {
    docker("rm", "-f", name);
  } catch {}
  try {
    docker("volume", "rm", volume);
  } catch {}
  await rm(temp, { recursive: true, force: true });
}
