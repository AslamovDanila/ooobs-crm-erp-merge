import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildResult } from "./lib/aggregate.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const SNAPSHOT = join(__dirname, "public", "result.json");

async function payload() {
  try {
    return await buildResult();
  } catch (error) {
    // Keep the endpoint alive if the upstream demo API is temporarily down.
    console.error("upstream failed, serving snapshot:", error.message);
    return JSON.parse(await readFile(SNAPSHOT, "utf8"));
  }
}

const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;

  if (path === "/" || path === "/health") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, result: "/result" }));
    return;
  }

  if (path === "/result" || path === "/api/result") {
    try {
      const body = JSON.stringify(await payload(), null, 2);
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
      });
      res.end(body);
    } catch (error) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: error.message }));
    }
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: "not_found" }));
});

server.listen(PORT, () => {
  console.log(`listening on http://localhost:${PORT}/result`);
});
