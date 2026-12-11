// Builds the site for http://localhost:PORT/ and serves _site/ there, for
// previewing changes: npm start (PORT defaults to 8000).
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";

import { ROOT, main as build } from "./build.mjs";

const port = Number(process.env.PORT) || 8000;
const site = join(ROOT, "_site");
const TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const status = build([
  "--out",
  site,
  "--base-url",
  `http://localhost:${port}/`,
]);
if (status !== 0) {
  process.exit(status);
}

const server = createServer((request, response) => {
  const url = new URL(request.url, `http://localhost:${port}`);
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400).end("Bad request\n");
    return;
  }
  let file = resolve(site, `.${pathname}`);
  if (file !== site && !file.startsWith(site + sep)) {
    response.writeHead(403).end("Forbidden\n");
    return;
  }
  if (existsSync(file) && statSync(file).isDirectory()) {
    // Relative links on the pages need the trailing slash, as on GitHub Pages.
    if (!url.pathname.endsWith("/")) {
      response.writeHead(301, { Location: `${url.pathname}/` }).end();
      return;
    }
    file = join(file, "index.html");
  }
  const found = existsSync(file) && statSync(file).isFile();
  const served = found ? file : join(site, "404.html");
  response.writeHead(found ? 200 : 404, {
    "Content-Type": TYPES[extname(served)] ?? "application/octet-stream",
  });
  createReadStream(served).pipe(response);
});

server.on("error", (error) => {
  console.error(
    error.code === "EADDRINUSE"
      ? `error: port ${port} is in use; set PORT to use another, such as PORT=8001 npm start`
      : `error: ${error.message}`,
  );
  process.exit(1);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Serving _site/ at http://localhost:${port}/ (Ctrl+C to stop)`);
});
