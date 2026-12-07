import { build } from "esbuild";
import { compile } from "tailwindcss";
import { Scanner } from "@tailwindcss/oxide";
import { createRequire } from "node:module";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const require = createRequire(import.meta.url);
await mkdir("dist", { recursive: true });
await build({entryPoints:["web/telemetry.js"], outfile:"dist/telemetry.js",bundle:true,minify:true,sourcemap:"external"});
const result = await build({
  sourcemap:"external",
  entryPoints: ["web/shell.jsx"],
  bundle: true,
  outfile: "dist/shell.js",
  minify: true,
  jsx: "automatic",
  metafile: true,
  alias: { "@": resolve("ui") },
  plugins: [{
    name: "sonner-external-styles",
    setup(builder) {
      // The host CSP requires the Sonner stylesheet to ship in shell.css.
      builder.onLoad({ filter: /[/\\]sonner[/\\]dist[/\\]index\.mjs$/ }, async ({ path }) => ({
        contents: (await readFile(path, "utf8")).replace(/^__insertCSS\(/m, "/* @__PURE__ */ __insertCSS("),
        loader: "js",
      }));
    },
  }],
  define: { "process.env.NODE_ENV": '"production"' },
});
// Compile the host's actual shadcn components from the same local packages used
// by artifacts. Only scan modules in this bundle, without filesystem globbing.
const sources = await Promise.all(
  Object.keys(result.metafile.inputs)
    .filter((name) => /^(web|ui)\//.test(name))
    .map(async (name) => ({
      content: await readFile(name, "utf8"),
      extension: "tsx",
    })),
);
const scanner = new Scanner({ sources: [] });
const [base, theme, animations, toastStyles, shell] = await Promise.all([
  readFile(require.resolve("tailwindcss/index.css"), "utf8"),
  readFile("ui/theme.css", "utf8"),
  readFile("node_modules/tw-animate-css/dist/tw-animate.css", "utf8"),
  readFile(require.resolve("sonner/dist/styles.css"), "utf8"),
  readFile("web/shell.css", "utf8"),
]);
const tailwind = await compile(`${base}\n${theme}\n${animations}`);
await writeFile(
  "dist/shell.css",
  tailwind.build(scanner.scanFiles(sources)) + "\n" + toastStyles + "\n" + shell,
);
await Promise.all(
  ["index.html", "frame.html", "frame.js", "openartifact.svg", "icon.svg"].map((name) =>
    copyFile(`web/${name}`, `dist/${name}`),
  ),
);
console.log("Built host UI with local shadcn/Tailwind and sandbox bootstrap.");
