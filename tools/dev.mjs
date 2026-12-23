// Serves the five built sites on this computer: http://localhost:8800 to 8804.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../kit/server/worker.mjs";
import { loadSuppliers, supplierEnv } from "../tests/local-suppliers.mjs";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const assets = id => ({
  async fetch(request) {
    let name = decodeURIComponent(new URL(request.url).pathname);
    if (name.endsWith("/")) name += "index.html";
    const file = path.join(DIST, id, name);
    if (!file.startsWith(path.join(DIST, id) + path.sep)) return new Response("Not found", { status: 404 });
    try {
      return new Response(await readFile(file), { headers: { "content-type": TYPES[path.extname(file)] || "text/plain", "cache-control": "no-store", ...(/\.json$/.test(file) ? { "access-control-allow-origin": "*" } : {}) } });
    } catch { return new Response("Not found", { status: 404 }); }
  },
});
function serve(port, handle) {
  createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([, v]) => typeof v === "string"));
    const answer = await handle(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  }).listen(port, "localhost");
}
serve(8800, request => assets("planner").fetch(request));
for (const s of await loadSuppliers()) {
  const env = supplierEnv(s, Date.now, assets(s.id));
  serve(s.port, request => worker.fetch(request, env));
}
console.log("Rain Date: http://localhost:8800");
