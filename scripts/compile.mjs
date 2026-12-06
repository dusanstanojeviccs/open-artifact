import { build, transform } from "esbuild";
import { init, parse } from "es-module-lexer";
import { compile as compileTailwind } from "tailwindcss";
import { Scanner } from "@tailwindcss/oxide";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import path from "node:path";
const require = createRequire(import.meta.url);
const appDir = fileURLToPath(new URL("../", import.meta.url));
const packages = new Set(
  JSON.parse(
    await readFile(new URL("../ui/packages.json", import.meta.url), "utf8"),
  ),
);
const text = await new Promise((resolve) => {
  let text = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => (text += chunk));
  process.stdin.on("end", () => resolve(text));
});

try {
  const { source, components = {} } = JSON.parse(text);
  const files = new Map([["App.tsx", source], ...Object.entries(components)]);
  const modules = new Map();
  const local = (specifier, importer) => {
    let target;
    if (specifier.startsWith("@/")) target = specifier.slice(2);
    else if (specifier.startsWith("./") || specifier.startsWith("../"))
      target = path.posix.join(path.posix.dirname(importer), specifier);
    else return null;
    if (
      target.includes("\\") ||
      target.startsWith("/") ||
      target.split("/").includes("..") ||
      !/^(components|hooks|lib)\//.test(target)
    )
      throw new Error(`Import escapes the artifact: ${specifier}`);
    for (const candidate of [
      target,
      ...[".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts"].map(
        (ext) => target + ext,
      ),
    ])
      if (files.has(candidate)) return candidate;
    throw new Error(`Component not found: ${specifier}`);
  };
  function resolveImport(specifier, importer) {
    if (specifier === "@artifact/sdk")
      return { path: path.join(appDir, "web/sdk.jsx") };
    const target = local(specifier, importer);
    if (target) return { path: target, namespace: "artifact" };
    if (packages.has(specifier))
      return { path: specifier, namespace: "package" };
    throw new Error(
      `Unsupported import ${specifier}. Use the artifact's component files or a bundled package.`,
    );
  }
  await init;
  // Validate every file, including currently unused components, before publishing a version.
  for (const [name, content] of files) {
    if (typeof content !== "string")
      throw new Error(`Expected source text in ${name}`);
    const output = await transform(content, {
      loader: "tsx",
      jsx: "automatic",
      format: "esm",
      target: "es2020",
      sourcefile: name,
      logLevel: "silent",
    });
    const [imports] = parse(output.code);
    for (const entry of imports) {
      if (entry.type !== "static")
        throw new Error(`Only static imports are supported (${name}).`);
      resolveImport(entry.specifier, name);
    }
    modules.set(name, output.code);
  }
  // No untrusted CSS is passed to the Tailwind compiler or import/config loaders.
  // Only literal source text is scanned; the scanner has no filesystem glob sources.
  const [base, animations, theme] = await Promise.all([
    readFile(require.resolve("tailwindcss/index.css"), "utf8"),
    readFile(
      path.join(appDir, "node_modules/tw-animate-css/dist/tw-animate.css"),
      "utf8",
    ),
    readFile(path.join(appDir, "ui/theme.css"), "utf8"),
  ]);
  const tailwind = await compileTailwind(`${base}\n${animations}\n${theme}`);
  const scanner = new Scanner({ sources: [] });
  const candidates = scanner.scanFiles(
    [...files.values()].map((content) => ({ content, extension: "tsx" })),
  );
  if (candidates.length > 30_000)
    throw new Error("Too many Tailwind utility candidates");
  const css = tailwind.build(candidates);
  const entry = `import App from 'artifact:source'; import {mount} from 'artifact:runtime';
    const style=document.createElement('style');style.textContent=${JSON.stringify(css)};document.head.prepend(style);mount(App);`;
  const result = await build({
    stdin: { contents: entry, resolveDir: appDir, sourcefile: "entry.jsx" },
    bundle: true,
    write: false,
    format: "iife",
    target: "es2020",
    jsx: "automatic",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
    plugins: [
      {
        name: "artifact-import-boundary",
        setup(b) {
          b.onResolve({ filter: /.*/ }, async (args) => {
            // The entire editable graph stays virtual. Never fall through to the filesystem resolver.
            if (args.namespace === "artifact") {
              const resolved = resolveImport(args.path, args.importer);
              if (resolved.namespace === "package")
                return b.resolve(args.path, {
                  resolveDir: appDir,
                  kind: "import-statement",
                  namespace: "file",
                });
              return resolved;
            }
            if (args.path === "artifact:source")
              return { path: "App.tsx", namespace: "artifact" };
            if (args.path === "artifact:runtime")
              return { path: path.join(appDir, "web/sdk.jsx") };
          });
          b.onLoad({ filter: /.*/, namespace: "artifact" }, (args) => ({
            contents: modules.get(args.path),
            loader: "js",
          }));
        },
      },
    ],
  });
  process.stdout.write(result.outputFiles[0].text);
} catch (error) {
  process.stderr.write(
    (error.errors || [{ text: error.message }])
      .map(
        (e) =>
          `${e.location ? `${e.location.file}:${e.location.line}: ` : ""}${e.text}`,
      )
      .join("\n"),
  );
  process.exitCode = 1;
}
