/* Minimal static server with HTTP Range support.
   Range is essential: the browser requests byte ranges of the video
   when seeking, which is exactly what scroll-scrubbing does.

   Usage:  node serve.mjs            (defaults to port 4288)
           PORT=5000 node serve.mjs  */

import http from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2]) || Number(process.env.PORT) || 4288;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

const server = http.createServer((req, res) => {
  try {
    let urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (urlPath === "/") urlPath = "/index.html";

    // Prevent path traversal
    const filePath = normalize(join(ROOT, urlPath));
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403).end("Forbidden");
      return;
    }

    const stat = statSync(filePath);
    const type = MIME[extname(filePath).toLowerCase()] || "application/octet-stream";
    const total = stat.size;
    const range = req.headers.range;

    // Long-cache immutable media (the 10 MB video, posters); always
    // revalidate markup/logic so edits ship instantly.
    const isMedia = /\.(mp4|webm|jpg|jpeg|png|svg|ico|woff2?)$/i.test(filePath);
    const cache = isMedia ? "public, max-age=86400" : "no-cache";

    // Serve byte ranges (video seeking)
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? parseInt(m[1], 10) : 0;
      let end = m && m[2] ? parseInt(m[2], 10) : total - 1;
      if (isNaN(start) || start < 0) start = 0;
      if (isNaN(end) || end >= total) end = total - 1;
      if (start > end) { res.writeHead(416, { "Content-Range": `bytes */${total}` }).end(); return; }

      res.writeHead(206, {
        "Content-Type": type,
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        "Cache-Control": cache,
      });
      createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": total,
      "Accept-Ranges": "bytes",
      "Cache-Control": cache,
    });
    createReadStream(filePath).pipe(res);
  } catch (err) {
    res.writeHead(err.code === "ENOENT" ? 404 : 500).end(
      err.code === "ENOENT" ? "Not found" : "Server error"
    );
  }
});

server.listen(PORT, () => {
  console.log(`\n  RITUAL running →  http://localhost:${PORT}\n`);
});
