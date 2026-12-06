import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, extname } from "node:path";
const root = fileURLToPath(new URL("../out/", import.meta.url));
const port = Number(process.env.PORT || 3100);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
};
await stat(resolve(root, "index.html"));
const server = createServer(async (req, res) => {
  if (!["GET", "HEAD"].includes(req.method)) {
    res.writeHead(405);
    res.end();
    return;
  }
  try {
    const pathname = decodeURIComponent(
      new URL(req.url, "http://localhost").pathname,
    );
    let file = resolve(root, "." + pathname);
    if (file !== root.slice(0, -1) && !file.startsWith(root))
      throw new Error("Invalid path");
    if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type": types[extname(file)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    let status = 404;
    let body;
    try {
      body = await readFile(resolve(root, "404.html"));
    } catch {
      // Next replaces out/ during an export. Keep the preview alive throughout it.
      status = 503;
      body =
        "<!doctype html><html lang='en'><title>Rebuilding Open Artifact</title><h1>The website is rebuilding.</h1><p>Refresh in a moment.</p></html>";
    }
    res.writeHead(status, {
      "Content-Type": "text/html; charset=utf-8",
      ...(status === 503 ? { "Retry-After": "1" } : {}),
    });
    res.end(req.method === "HEAD" ? undefined : body);
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log(
    `Open Artifact website: http://localhost:${port}/ (static export)`,
  ),
);
