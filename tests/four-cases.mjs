// The four hold-or-release cases, over HTTP, against whichever sites were last built
// (this computer or the live links). Usage: node tests/four-cases.mjs
import { demoDates } from "../kit/server/calendar.mjs";
import { SUPPLIERS } from "../dist/planner/config.js";
import { readFile } from "node:fs/promises";
import { Mover, newKey } from "../rain-date/public/mover.js";

const manifestOrigin = JSON.parse(await readFile(new URL("../dist/venue.wrangler.json", import.meta.url))).vars.PLANNER_ORIGIN;
const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
let failed = 0;

function client(s, demo) {
  const post = async (op, body, origin = manifestOrigin) => (await fetch(`${s.origin}/api/${op}`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ demo, ...body }) })).json();
  return {
    dates: async () => (await fetch(`${s.origin}/api/dates?demo=${demo}`)).json(),
    hold: a => post("hold", { date: a.date, key: a.key }, s.origin),
    extend: key => post("extend", { key }), release: key => post("release", { key }), status: key => post("status", { key }), take: date => post("take", { date }),
  };
}
const never = () => new Promise(() => {});

async function run(name, suppliers, change) {
  const demo = `${day}-case${newKey().slice(0, 10)}`;
  const date = demoDates(demo).saturdays[1];
  const real = Object.fromEntries(suppliers.map(s => [s.id, client(s, demo)]));
  const clients = Object.fromEntries(suppliers.map(s => [s.id, { ...real[s.id] }]));
  const last = suppliers.at(-1).id;
  const seen = [];
  const options = { windowMs: 4000, onChange: a => { const line = a.entries.map(e => `${e.id}=${e.state}`).join(" "); if (seen.at(-1) !== line) seen.push(line); } };
  change?.({ clients, real, last, date, options });
  const mover = new Mover(clients, options);
  const quotes = {};
  for (const s of suppliers) quotes[s.id] = (await mover.ask(s.id, [date]))[date].feeCents;
  const attempt = await mover.holdAll(date, quotes);
  // A separate read, straight from each supplier, after Rain Date has finished.
  const holding = [];
  for (const e of attempt.entries) if ((await real[e.id].status(e.key)).status === "held") holding.push(e.id);
  const wantAll = name === "all hold";
  const ok = wantAll ? attempt.phase === "held" && holding.length === suppliers.length : attempt.phase === "released" && holding.length === 0;
  if (!ok) failed += 1;
  console.log(`\n${ok ? "PASS" : "FAIL"}  ${suppliers.length} suppliers: ${name} (${date})`);
  for (const line of seen) console.log(`      ${line}`);
  console.log(`      result: ${attempt.phase}${attempt.reason ? `, because ${attempt.failedId}: ${attempt.reason}` : ""}`);
  console.log(`      suppliers still holding, asked directly: ${holding.length ? holding.join(", ") : "none"}`);
  if (wantAll) await mover.releaseAll(attempt);
}

console.log(`Suppliers: ${SUPPLIERS.map(s => s.origin).join("  ")}`);
const two = SUPPLIERS.filter(s => ["venue", "photographer"].includes(s.id));
for (const group of [two, SUPPLIERS]) {
  await run("all hold", group);
  await run("one refuses", group, ({ clients, last }) => { clients[last].hold = async () => ({ ok: false, reason: "We can't take this one." }); });
  await run("one times out after secretly holding", group, ({ clients, real, last }) => { clients[last].hold = async a => { await real[last].hold(a); return never(); }; });
  await run("one loses the date midway", group, ({ real, last, date, options }) => { options.beforeHold = async e => { if (e.id === last) console.log(`\n      another couple books ${last}: ${JSON.stringify(await real[last].take(date))}`); }; });
}
console.log(`\n${failed ? `${failed} FAILED` : "All 8 passed"}`);
process.exitCode = failed ? 1 : 0;
