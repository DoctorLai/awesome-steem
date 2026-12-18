// Builds the site for http://localhost:PORT/ and serves _site/ there, for
// previewing changes: npm start (PORT defaults to 8000).
import { createReadStream, existsSync, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { ROOT, main as build } from "./build.mjs";

const TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".xml": "application/xml; charset=utf-8",
};

function isFile(path) {
  return existsSync(path) && statSync(path).isFile();
}

/**
 * Returns an HTTP server, not yet listening, that serves the files in siteDir
 * the way GitHub Pages does: directories serve index.html, a directory URL
 * without a trailing slash redirects, and missing files get 404.html.
 */
export function createPreviewServer(siteDir) {
  const site = resolve(siteDir);
  return createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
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
    const found = isFile(file);
    const served = found ? file : join(site, "404.html");
    if (!isFile(served)) {
      response.writeHead(404).end("Not found\n");
      return;
    }
    response.writeHead(found ? 200 : 404, {
      "Content-Type": TYPES[extname(served)] ?? "application/octet-stream",
    });
    createReadStream(served).pipe(response);
  });
}

function main() {
  const port = Number(process.env.PORT) || 8000;
  const site = join(ROOT, "_site");
  const status = build([
    "--out",
    site,
    "--base-url",
    `http://localhost:${port}/`,
  ]);
  if (status !== 0) {
    return status;
  }
  const server = createPreviewServer(site);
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
  return 0;
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}
