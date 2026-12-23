// Runs the suppliers' real server code in Node, with memory instead of Cloudflare storage.
import { readFile } from "node:fs/promises";
import worker, { Calendar } from "../kit/server/worker.mjs";

export const ORDER = ["venue", "caterer", "band", "photographer"];
export const PLANNER = "http://localhost:8800";

export async function loadSuppliers() {
  return Promise.all(ORDER.map(async id => JSON.parse(await readFile(new URL(`../suppliers/${id}.json`, import.meta.url)))));
}

export function supplierEnv(supplier, now = Date.now, assets = null, planner = PLANNER) {
  const calendars = new Map();
  const env = { SUPPLIER: JSON.stringify(supplier), PLANNER_ORIGIN: planner, NOW: now, ASSETS: assets };
  env.CALENDAR = {
    idFromName: name => name,
    get(name) {
      if (!calendars.has(name)) {
        const data = new Map();
        let ready = Promise.resolve();
        const state = {
          blockConcurrencyWhile(work) { ready = work(); return ready; },
          storage: { get: async k => structuredClone(data.get(k)), put: async (k, v) => { data.set(k, structuredClone(v)); }, deleteAll: async () => data.clear() },
        };
        const calendar = new Calendar(state, env);
        calendars.set(name, { fetch: async (url, init) => { await ready; return calendar.fetch(new Request(url, init)); } });
      }
      return calendars.get(name);
    },
  };
  return env;
}

export function localClient(supplier, env, demo) {
  const base = `http://localhost:${supplier.port}`;
  const post = async (op, body, origin = PLANNER) => (await worker.fetch(new Request(`${base}/api/${op}`, { method: "POST", headers: { origin }, body: JSON.stringify({ demo, ...body }) }), env)).json();
  return {
    dates: async () => (await worker.fetch(new Request(`${base}/api/dates?demo=${demo}`, { headers: { origin: PLANNER } }), env)).json(),
    hold: ({ date, key }) => post("hold", { date, key }, base),
    extend: key => post("extend", { key }),
    release: key => post("release", { key }),
    status: key => post("status", { key }),
    take: date => post("take", { date }),
    post,
  };
}
