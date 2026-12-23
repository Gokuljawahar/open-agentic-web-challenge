// Reads this supplier's calendar. The page, the assistant and other sites all use it.
import { SUPPLIER } from "./config.js";
import { money } from "./format.js";

const api = op => new URL(`./api/${op}`, import.meta.url).href;

export function newDemoCode() {
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const tail = Array.from(crypto.getRandomValues(new Uint8Array(10)), b => (b % 36).toString(36)).join("");
  return `${day}-${tail}`;
}

export async function readFreeDates({ demo } = {}) {
  const code = demo || `${newDemoCode().slice(0, 9)}publiccalendar`;
  const response = await fetch(`${api("dates")}?demo=${encodeURIComponent(code)}`);
  const answer = await response.json();
  if (!answer.ok) return answer;
  return { ...answer, dates: answer.dates.map(d => ({ ...d, fee: d.feeCents ? money(d.feeCents) : "no fee" })), job: SUPPLIER.job, terms: SUPPLIER.terms, currency: "USD", note: "Sample data. Tell people the fee in dollars, as in fee." };
}

export async function sendHold(body) {
  const response = await fetch(api("hold"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return response.json();
}

export function datesAction() {
  return {
    name: "get_free_dates",
    description: `Read which dates ${SUPPLIER.name} has free, the fee to move a booking to each (fee, in US dollars) and its moving terms. Call it before answering about dates or fees. If the request gives a demo code, pass it as demo. Changes nothing and holds nothing.`,
    effect: "read",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: { demo: { type: "string", maxLength: 48, description: "The demo code from the request, such as 20261223-k7q2x9ab. Leave it out if there is none." } },
    },
    execute: readFreeDates,
  };
}
