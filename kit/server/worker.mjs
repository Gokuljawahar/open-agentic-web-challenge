// A supplier's whole server: its public files and one small calendar API.
// Cloudflare runs one Calendar object per demo code, so requests for it never overlap.
import { demoDates, demoDay } from "./calendar.mjs";
import { emptyBook, HoldBook } from "./hold-book.mjs";

const KEEP_MS = 7 * 86_400_000;
const MAX_BODY = 2_000;
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
});

export class Calendar {
  constructor(state, env) {
    this.storage = state.storage;
    this.supplier = JSON.parse(env.SUPPLIER);
    this.now = env.NOW || Date.now;
    state.blockConcurrencyWhile(async () => { this.data = (await this.storage.get("book")) || emptyBook(); });
  }

  async fetch(request) {
    const { op, demo, key, date } = await request.json();
    const { saturdays } = demoDates(demo);
    const dates = saturdays.map((day, i) => ({ date: day, free: this.supplier.free[i], feeCents: this.supplier.feesCents[i] }));
    const book = new HoldBook(this.data, dates);
    const now = this.now();
    if (op === "dates") return json({ ok: true, supplier: this.supplier.name, dates: book.list(now) });
    if (op === "status") return json(book.status(key, now));
    // The change is made before the first await, so two requests can't both win a date.
    const result = { hold: () => book.hold(key, date, now), extend: () => book.extend(key, now), release: () => book.release(key), take: () => book.take(date, now) }[op]();
    await this.storage.put("book", this.data);
    await this.storage.setAlarm?.(now + KEEP_MS);
    return json(result);
  }

  async alarm() {
    this.data = emptyBook();
    await this.storage.deleteAll();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const op = url.pathname.slice(5);
    const origin = request.headers.get("origin");
    // A hold may only come from this supplier's own window. The planner may do the rest,
    // and only with the secret key it made for that hold.
    const allowed = op === "hold" ? [url.origin] : [url.origin, env.PLANNER_ORIGIN];
    const cors = origin && allowed.includes(origin) ? { "access-control-allow-origin": origin, vary: "origin" } : { vary: "origin" };
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type" } });
    }
    const wanted = op === "dates" ? "GET" : "POST";
    if (!["dates", "hold", "extend", "release", "status", "take"].includes(op)) return json({ ok: false, reason: "Not found." }, 404, cors);
    if (request.method !== wanted) return json({ ok: false, reason: `Use ${wanted}.` }, 405, cors);
    if (op !== "dates" && !allowed.includes(origin)) return json({ ok: false, reason: "This site may not make that request." }, 403, cors);
    let body;
    try {
      const text = op === "dates" ? "{}" : await request.text();
      if (text.length > MAX_BODY) throw new Error("too long");
      body = op === "dates" ? { demo: url.searchParams.get("demo") } : JSON.parse(text);
    } catch {
      return json({ ok: false, reason: "The request could not be read." }, 400, cors);
    }
    if (demoDay(body?.demo) === null) return json({ ok: false, reason: "The demo code is not valid." }, 400, cors);
    const calendar = env.CALENDAR.get(env.CALENDAR.idFromName(body.demo));
    const answer = await calendar.fetch("https://calendar/", {
      method: "POST",
      body: JSON.stringify({ op, demo: body.demo, key: String(body.key ?? ""), date: String(body.date ?? "") }),
    });
    return json(await answer.json(), 200, cors);
  },
};
