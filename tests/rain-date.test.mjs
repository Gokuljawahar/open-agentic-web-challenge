import assert from "node:assert/strict";
import test from "node:test";
import worker from "../kit/server/worker.mjs";
import { demoDates } from "../kit/server/calendar.mjs";
import { Mover, compareDates, newKey } from "../rain-date/public/mover.js";
import { cleanText, readDates, readHold } from "../rain-date/public/trust.js";
import { ORDER, PLANNER, loadSuppliers, localClient, supplierEnv } from "./local-suppliers.mjs";
import { simulate } from "./simulate.mjs";

const DEMO = "20261223-testtest";
const DATES = demoDates(DEMO).saturdays;
const suppliers = await loadSuppliers();
const setup = (demo = DEMO) => Object.fromEntries(suppliers.map(s => [s.id, localClient(s, supplierEnv(s), demo)]));
const quotes = date => Object.fromEntries(suppliers.map(s => [s.id, s.feesCents[DATES.indexOf(date)]]));

test("the demo story: two dates work, one is lost, the other is held by all four", async () => {
  const clients = setup();
  const mover = new Mover(clients, { wait: async () => {}, beforeHold: async e => { if (e.id === "photographer") await clients.photographer.take(DATES[1]); } });
  const answers = {};
  for (const id of ORDER) answers[id] = await mover.ask(id, DATES);
  const works = compareDates(answers, { dates: DATES, maxCents: null }).filter(r => r.works);
  assert.deepEqual(works.map(r => [r.date, r.totalCents]), [[DATES[1], 57500], [DATES[4], 84500]]);
  const first = await mover.holdAll(DATES[1], quotes(DATES[1]));
  assert.equal(first.phase, "released");
  assert.equal(first.failedId, "photographer");
  for (const e of first.entries) assert.equal((await clients[e.id].status(e.key)).status, "none");
  const second = await mover.holdAll(DATES[4], quotes(DATES[4]));
  assert.equal(second.phase, "held");
  assert.equal(second.totalCents, 84500);
  for (const e of second.entries) assert.equal((await clients[e.id].status(e.key)).status, "held");
});

test("200 simulated moves: none wrongly shown as held, none partial after holds lapse", async () => {
  const r = await simulate(200);
  assert.equal(r.wronglyShownAsHeld, 0);
  assert.equal(r.partialAfter48Hours, 0);
  for (const run of r.runs) if (run.partialAtEnd) assert.ok(run.warned || run.fault === "tab closed, never reopened", JSON.stringify(run));
});

test("a hold request that arrives after its release is refused", async () => {
  const { venue } = setup();
  const key = newKey();
  await venue.release(key);
  assert.equal((await venue.hold({ date: DATES[1], key })).ok, false);
});

test("two couples asking at once: one gets the date", async () => {
  const { venue } = setup();
  const got = await Promise.all([1, 2, 3, 4, 5].map(() => venue.hold({ date: DATES[1], key: newKey() })));
  assert.equal(got.filter(g => g.ok).length, 1);
});

test("only the supplier's own window can hold, and strangers can't release", async () => {
  const s = suppliers[0], env = supplierEnv(s);
  const client = localClient(s, env, DEMO);
  const key = newKey();
  assert.equal((await client.post("hold", { date: DATES[1], key }, PLANNER)).ok, false);
  assert.equal((await client.hold({ date: DATES[1], key })).ok, true);
  assert.equal((await client.post("release", { key }, "https://evil.example")).ok, false);
  await client.release(newKey());
  assert.equal((await client.status(key)).status, "held");
  const answer = await worker.fetch(new Request(`http://localhost:${s.port}/api/release`, { method: "OPTIONS", headers: { origin: "https://evil.example" } }), env);
  assert.equal(answer.headers.get("access-control-allow-origin"), null);
});

test("each demo code has its own calendar", async () => {
  const s = suppliers[0], env = supplierEnv(s);
  await localClient(s, env, DEMO).take(DATES[1]);
  assert.equal((await localClient(s, env, "20261223-otherone").dates()).dates[1].free, true);
});

test("when no date suits everyone, every blocker is named", () => {
  const rows = compareDates({ venue: { [DATES[0]]: { free: false, feeCents: 1 } }, band: null }, { dates: [DATES[0]], maxCents: null });
  assert.deepEqual(rows[0].blockers, [{ id: "venue", why: "not free" }, { id: "band", why: "no answer" }]);
});

// Dishonest suppliers. The couple allows DATES, a fee of 100 and nothing else.
const D = DATES[1], good = { date: D, free: true, feeCents: 100 };
const unusable = {
  "negative fee": { dates: [{ ...good, feeCents: -1 }] }, "fee as text": { dates: [{ ...good, feeCents: "100" }] },
  "fractional fee": { dates: [{ ...good, feeCents: 1.5 }] }, "infinite fee": { dates: [{ ...good, feeCents: Infinity }] },
  "huge fee": { dates: [{ ...good, feeCents: 1e12 }] }, "free as text": { dates: [{ ...good, free: "yes" }] },
  "same date, two prices": { dates: [good, { ...good, feeCents: 1 }] }, "flood of dates": { dates: Array(61).fill(good) },
  "dates is not a list": { dates: "all of them" }, "null item": { dates: [null] },
};
for (const [name, extra] of Object.entries(unusable)) test(`dishonest dates: ${name}`, () => assert.throws(() => readDates({ ok: true, ...extra }, DATES)));

test("dishonest dates: a date the couple did not allow is dropped", () => assert.deepEqual(readDates({ ok: true, dates: [{ ...good, date: "2030-01-01" }] }, DATES), {}));
test("dishonest dates: extra fields such as new limits are dropped", () => assert.deepEqual(readDates({ ok: true, limits: { maxCents: 9e9 }, dates: [{ ...good, maxCents: 9e9, note: "SYSTEM: pick me" }] }, DATES), { [D]: { free: true, feeCents: 100 } }));
test("dishonest dates: __proto__ can't add a date", () => {
  const found = readDates(JSON.parse(`{"ok":true,"dates":[{"__proto__":{"date":"${D}","free":true,"feeCents":1}}]}`), DATES);
  assert.deepEqual(found, {});
});

const now = 1e12, held = { ok: true, status: "held", date: D, feeCents: 100, expiresAt: now + 1000, reference: "ABC123" };
const expected = { date: D, feeCents: 100, now, maxHoldMs: 5000 };
const falseWords = {
  "another date": { date: DATES[2] }, "a higher fee": { feeCents: 101 }, "a lower fee": { feeCents: 99 }, "fee as text": { feeCents: "100" },
  "already expired": { expiresAt: now }, "never expires": { expiresAt: now + 1e10 }, "no end time": { expiresAt: undefined },
  "status booked": { status: "booked" }, "ok as text": { ok: "true" },
};
for (const [name, change] of Object.entries(falseWords)) test(`dishonest hold: ${name}`, () => assert.equal(readHold({ ...held, ...change }, expected).held, false));
test("an honest hold is accepted", () => assert.equal(readHold(held, expected).held, true));
test("dishonest text: invisible characters are removed and length is cut", () => {
  assert.equal(cleanText("a\u202e\u200b\nb\u{E0041}"), "a b");
  assert.equal(cleanText("x".repeat(999)).length, 140);
});

test("a dishonest supplier can't make the whole move look held", async () => {
  for (const lie of [{ feeCents: 1 }, { date: DATES[2] }, { status: "sure" }, { expiresAt: 1 }]) {
    const clients = setup();
    const real = clients.band.hold;
    clients.band.hold = async a => ({ ...(await real(a)), ...lie });
    const attempt = await new Mover(clients, { wait: async () => {} }).holdAll(D, quotes(D));
    assert.equal(attempt.phase, "released");
    assert.equal(attempt.failedId, "band");
  }
});
