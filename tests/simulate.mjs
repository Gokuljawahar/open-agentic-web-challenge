// 200 simulated moves with suppliers that refuse, go silent or lose the date midway.
// Usage: node tests/simulate.mjs [--write rain-date/public/results.json]
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { demoDates } from "../kit/server/calendar.mjs";
import { LONG_HOLD_MS, Mover, SHORT_HOLD_MS, compareDates } from "../rain-date/public/mover.js";
import { ORDER, loadSuppliers, localClient, supplierEnv } from "./local-suppliers.mjs";

const START = Date.parse("2026-12-23T10:00:00Z");
const FAULTS = ["none", "refuses", "silent before holding", "silent after holding", "date lost midway", "extension fails", "extension answer lost", "release fails once", "release never answers", "extended, then never releases", "tab closed, reopened", "tab closed, never reopened"];

function random(seed) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}

async function oneMove(seed, suppliers) {
  const rand = random(seed);
  const fault = FAULTS[seed % FAULTS.length];
  const at = Math.floor(rand() * 4);
  const clock = { now: START };
  const demo = `20261223-sim${String(seed).padStart(6, "0")}`;
  const { saturdays } = demoDates(demo);
  const real = {}, clients = {};
  suppliers.forEach((s, i) => {
    real[s.id] = localClient(s, supplierEnv(s, () => clock.now), demo);
    const c = { ...real[s.id] };
    const lost = async work => { await work; throw new Error("No answer in time."); };
    const stuck = fault === "extended, then never releases";
    // Three lengthen to 48 hours, one can't, and one of the three never answers a release.
    if (stuck && i === 3) c.extend = () => lost();
    if (stuck && i === at % 3) c.release = () => lost();
    const failingRelease = fault.startsWith("release");
    if (i === at) {
      if (fault === "refuses") c.hold = async () => ({ ok: false, reason: "We can't take this one." });
      if (fault === "silent before holding") c.hold = () => lost();
      if (fault === "silent after holding") c.hold = a => lost(real[s.id].hold(a));
      if (fault === "extension fails") c.extend = () => lost();
      if (fault === "extension answer lost") c.extend = k => lost(real[s.id].extend(k));
    }
    // A release only matters after something else went wrong, so the last supplier refuses.
    if (failingRelease && i === 3) c.hold = async () => ({ ok: false, reason: "We can't take this one." });
    if (failingRelease && i === at % 3) {
      let calls = 0;
      c.release = k => (fault === "release fails once" && calls++ > 0 ? real[s.id].release(k) : lost());
    }
    clients[s.id] = c;
  });
  let saved = null, sent = 0;
  const closes = fault.startsWith("tab closed");
  const mover = new Mover(clients, {
    now: () => clock.now, wait: async () => {}, save: a => { saved = structuredClone(a); },
    beforeHold: async entry => {
      clock.now += 20_000;
      if (fault === "date lost midway" && entry.id === ORDER[at]) await real[entry.id].take(saved.date);
      if (closes && sent++ === at + (at === 0 ? 1 : 0)) throw new Error("tab closed");
    },
  });
  const answers = {};
  for (const id of ORDER) answers[id] = await mover.ask(id, saturdays);
  const pick = compareDates(answers, { dates: saturdays, maxCents: null }).find(r => r.works).date;
  let attempt;
  try {
    attempt = await mover.holdAll(pick, Object.fromEntries(ORDER.map(id => [id, answers[id][pick].feeCents])));
  } catch (error) {
    if (error.message !== "tab closed") throw error;
    attempt = fault.endsWith(", reopened") ? await new Mover(clients, { now: () => clock.now, wait: async () => {} }).releaseAll(saved) : saved;
  }
  const holding = async () => {
    const words = await Promise.all(ORDER.map(id => real[id].status(saved.entries.find(e => e.id === id).key)));
    return words.filter(w => w.status === "held").length;
  };
  const partial = n => n > 0 && n < 4;
  const atEnd = await holding();
  const saidHeld = attempt.phase === "held";
  clock.now += SHORT_HOLD_MS + 1000;
  const after15 = await holding();
  clock.now += LONG_HOLD_MS;
  const after48 = await holding();
  return { seed, fault, phase: attempt.phase, atEnd, partialAtEnd: partial(atEnd), partialAfter15: partial(after15), partialAfter48: partial(after48), falseHeld: saidHeld && atEnd !== 4, warned: attempt.phase === "unconfirmed" };
}

export async function simulate(count = 200) {
  const suppliers = await loadSuppliers();
  const runs = await Promise.all(Array.from({ length: count }, (_, i) => oneMove(i + 1, suppliers)));
  const total = test => runs.filter(test).length;
  return {
    moves: count, allHeld: total(r => r.phase === "held"), wronglyShownAsHeld: total(r => r.falseHeld),
    partialWhenItStopped: total(r => r.partialAtEnd), partialAfter15Minutes: total(r => r.partialAfter15), partialAfter48Hours: total(r => r.partialAfter48),
    byFault: Object.fromEntries(FAULTS.map(f => [f, { moves: total(r => r.fault === f), allHeld: total(r => r.fault === f && r.phase === "held"), partialWhenItStopped: total(r => r.fault === f && r.partialAtEnd), partialAfter15Minutes: total(r => r.fault === f && r.partialAfter15), partialAfter48Hours: total(r => r.fault === f && r.partialAfter48) }])),
    runs,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { runs, ...summary } = await simulate();
  console.log(JSON.stringify(summary, null, 1));
  const out = process.argv[process.argv.indexOf("--write") + 1];
  if (process.argv.includes("--write")) await writeFile(out, `${JSON.stringify(summary, null, 1)}\n`);
}
