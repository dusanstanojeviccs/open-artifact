import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
await mkdir("dist", { recursive: true });
await build({
  entryPoints: ["web/shell.jsx"],
  bundle: true,
  outfile: "dist/shell.js",
  minify: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
await Promise.all(
  ["index.html", "shell.css", "frame.html", "frame.js"].map((name) =>
    copyFile(`web/${name}`, `dist/${name}`),
  ),
);
console.log("Built host UI and sandbox bootstrap.");
