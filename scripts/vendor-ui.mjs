// Maintainer-only refresh of the pinned, MIT-licensed shadcn registry snapshot.
// This script never runs while building or serving an artifact.
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const root = "https://ui.shadcn.com/r/styles/new-york-v4/";
const names =
  `accordion alert alert-dialog aspect-ratio avatar badge breadcrumb button button-group calendar card carousel chart checkbox collapsible combobox command context-menu dialog direction drawer dropdown-menu empty field form hover-card input input-group input-otp item kbd label menubar native-select navigation-menu pagination popover progress radio-group resizable scroll-area select separator sheet sidebar skeleton slider sonner spinner switch table tabs textarea toggle toggle-group tooltip use-mobile utils`.split(
    " ",
  );
const files = {},
  dependencies = new Set(),
  provenance = [];
for (let offset = 0; offset < names.length; offset += 8) {
  const items = await Promise.all(
    names.slice(offset, offset + 8).map(async (name) => {
      const url = `${root}${name}.json`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      return { url, item: await response.json() };
    }),
  );
  for (const { url, item } of items) {
    for (const dependency of item.dependencies || [])
      dependencies.add(dependency);
    for (const file of item.files || []) {
      let path = file.path
        .replace("registry/new-york-v4/", "")
        .replace(/^ui\//, "components/ui/");
      let source = file.content
        .replaceAll("@/registry/new-york-v4/", "@/")
        .replaceAll('from "cn"', 'from "@/lib/utils"');
      source = source.replaceAll('"@/ui/', '"@/components/ui/');
      // Sandboxed documents cannot persist cookies or localStorage.
      if (path === "lib/utils.ts")
        source =
          'import {clsx, type ClassValue} from "clsx"\nimport {twMerge} from "tailwind-merge"\nexport function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)) }\n';
      if (path.endsWith("/sidebar.tsx"))
        source = source.replace(
          /\s*document\.cookie = [^\n]+/g,
          "\n      // Persistence belongs in artifact state, not browser cookies.",
        );
      if (path.endsWith("/sonner.tsx"))
        source = source
          .replace('import { useTheme } from "next-themes"', "")
          .replace(
            '  const { theme = "system" } = useTheme()',
            '  const theme = "system"',
          );
      files[path] = source;
      provenance.push({
        path,
        url,
        upstream_sha256: createHash("sha256")
          .update(file.content)
          .digest("hex"),
      });
    }
  }
}
for (const [path, source] of Object.entries(files)) {
  await mkdir(`ui/${path.slice(0, path.lastIndexOf("/"))}`, {
    recursive: true,
  });
  await writeFile(`ui/${path}`, source);
}
await writeFile(
  "ui/manifest.json",
  JSON.stringify(
    {
      name: "shadcn/ui",
      style: "new-york-v4",
      snapshot: new Date().toISOString().slice(0, 10),
      files: provenance,
    },
    null,
    2,
  ) + "\n",
);
const license = await fetch(
  "https://raw.githubusercontent.com/shadcn-ui/ui/main/LICENSE.md",
);
if (!license.ok) throw new Error("Missing license");
await writeFile("ui/LICENSE.md", await license.text());
console.log(
  `${Object.keys(files).length} files vendored. Review upstream changes before committing.`,
);
console.log("Registry dependencies:", [...dependencies].sort().join(" "));
