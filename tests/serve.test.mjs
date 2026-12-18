// Tests for the preview server in website/serve.mjs (npm start).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, test } from "vitest";

import { createPreviewServer } from "../website/serve.mjs";

const servers = [];
const dirs = [];

/** Serves a temporary directory with the given files; returns its base URL. */
async function serve(files) {
  const dir = mkdtempSync(join(tmpdir(), "awesome-steem-serve-"));
  dirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  const server = createPreviewServer(dir);
  servers.push(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

async function get(base, path) {
  const response = await fetch(base + path, { redirect: "manual" });
  return {
    status: response.status,
    type: response.headers.get("content-type"),
    location: response.headers.get("location"),
    body: await response.text(),
  };
}

let site;

beforeAll(async () => {
  site = await serve({
    "index.html": "<h1>home</h1>",
    "rpc_nodes/index.html": "<h1>nodes</h1>",
    "404.html": "<h1>missing</h1>",
    "search.json": "{}",
    "sitemap.xml": "<urlset/>",
    "data.bin": "x",
  });
});

afterAll(async () => {
  await Promise.all(
    servers.map((server) => new Promise((resolve) => server.close(resolve))),
  );
  for (const dir of dirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("preview server", () => {
  test("serves index.html for directories", async () => {
    const home = await get(site, "/");
    assert.equal(home.status, 200);
    assert.equal(home.type, "text/html; charset=utf-8");
    assert.equal(home.body, "<h1>home</h1>");
    assert.equal((await get(site, "/rpc_nodes/")).body, "<h1>nodes</h1>");
  });

  test("redirects a directory URL without a trailing slash", async () => {
    const response = await get(site, "/rpc_nodes");
    assert.equal(response.status, 301);
    assert.equal(response.location, "/rpc_nodes/");
  });

  test("sets the content type from the file extension", async () => {
    assert.equal(
      (await get(site, "/search.json")).type,
      "application/json; charset=utf-8",
    );
    assert.equal(
      (await get(site, "/sitemap.xml")).type,
      "application/xml; charset=utf-8",
    );
    assert.equal(
      (await get(site, "/data.bin")).type,
      "application/octet-stream",
    );
  });

  test("serves 404.html for a missing file", async () => {
    const response = await get(site, "/nope/");
    assert.equal(response.status, 404);
    assert.equal(response.body, "<h1>missing</h1>");
  });

  test("rejects paths outside the site and malformed escapes", async () => {
    assert.equal((await get(site, "/..%2f..%2fetc%2fpasswd")).status, 403);
    assert.equal((await get(site, "/%E0%A4%A")).status, 400);
  });

  test("answers a plain 404 when the site has no 404.html", async () => {
    const bare = await serve({ "index.html": "home" });
    const response = await get(bare, "/nope");
    assert.equal(response.status, 404);
    assert.equal(response.body, "Not found\n");
  });
});
