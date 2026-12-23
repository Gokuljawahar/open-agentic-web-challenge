import { SUPPLIER } from "./config.js";
import { readFreeDates } from "./dates.js";
import { longDate, money } from "./format.js";

const list = document.querySelector("#dates");
const demo = new URL(location.href).searchParams.get("demo") || undefined;
try {
  const answer = await readFreeDates({ demo });
  if (!answer.ok) throw new Error(answer.reason);
  list.replaceChildren(...answer.dates.map(d => {
    const row = document.createElement("li");
    const parts = [longDate(d.date), d.free ? "Free" : "Not free", d.free ? (d.feeCents ? `${money(d.feeCents)} to move` : "No fee to move") : ""];
    row.append(...parts.map(text => Object.assign(document.createElement("span"), { textContent: text })));
    row.className = d.free ? "free" : "busy";
    return row;
  }));
} catch {
  list.textContent = `The calendar could not load. Reload the page to try again.`;
}
document.querySelector("#terms").textContent = SUPPLIER.terms;
