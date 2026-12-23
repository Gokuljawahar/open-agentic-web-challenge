// The window where the couple agrees to a hold, on the supplier's own site.
import { SUPPLIER } from "../config.js";
import { readFreeDates, sendHold } from "../dates.js";
import { longDate, money } from "../format.js";

const element = (tag, text = "", className = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

export class HoldWindow {
  static definition(callerOrigins) {
    return {
      name: "hold_date",
      description: `Hold one date with ${SUPPLIER.name} for 15 minutes. The couple agrees in this site's own window.`,
      effect: "write", availability: "bridge", callerOrigins, confirmsInWindow: true,
      inputSchema: {
        type: "object", additionalProperties: false, required: ["demo", "date", "key", "feeCents"],
        properties: {
          demo: { type: "string", maxLength: 48 }, date: { type: "string", format: "date" },
          key: { type: "string", minLength: 32, maxLength: 64 }, feeCents: { type: "integer", minimum: 0 },
        },
      },
      execute: HoldWindow.start,
    };
  }

  static async start(args, context) {
    document.title = `Hold a date: ${SUPPLIER.name}`;
    const sheet = element("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.append(sheet);
    document.body.className = "hold-window";
    const box = element("main");
    const header = element("header");
    header.append(element("strong", SUPPLIER.name), element("span", `${SUPPLIER.job} · demo business, not real`));
    document.body.append(header, box);
    const answer = await readFreeDates({ demo: args.demo });
    const day = answer.dates?.find(d => d.date === args.date);
    let reason = "";
    if (!day?.free) reason = "This date is no longer free.";
    else if (day.feeCents !== args.feeCents) reason = "Our moving fee for this date has changed.";
    if (reason) {
      box.append(element("h1", "We can't hold this date"), element("p", reason));
      await new Promise(done => setTimeout(done, 1600));
      return { ok: false, reason };
    }
    return new Promise(resolve => HoldWindow.ask(box, args, new URL(context.callerOrigin).host, resolve));
  }

  static ask(box, args, caller, resolve) {
    const facts = element("dl");
    for (const [label, value] of [["Booking", "Your sample wedding"], ["Moving fee", args.feeCents ? `${money(args.feeCents)}, only if you go ahead` : "None"], ["Held for", "15 minutes, then 48 hours once all four suppliers agree"]]) {
      facts.append(element("dt", label), element("dd", value));
    }
    const confirm = element("button", "Hold this date");
    const cancel = element("button", "Don't hold", "quiet");
    const buttons = element("div", "", "buttons");
    buttons.append(confirm, cancel);
    const heading = element("h1", `Hold ${longDate(args.date)}?`);
    heading.tabIndex = -1;
    box.replaceChildren(heading, facts, element("p", `By holding, you let ${caller} lengthen this hold, or release it if another supplier says no.`), buttons);
    heading.focus();
    confirm.addEventListener("click", async () => {
      confirm.disabled = cancel.disabled = true;
      confirm.textContent = "Holding…";
      try {
        const result = await sendHold({ demo: args.demo, date: args.date, key: args.key });
        box.replaceChildren(element("h1", result.ok ? "Date held" : "We can't hold this date"), element("p", result.ok ? "Next supplier…" : result.reason));
        setTimeout(resolve, 700, result);
      } catch {
        // The hold may exist. The planner treats this as a no and releases it.
        resolve({ ok: false, reason: "The supplier's server did not answer." });
      }
    });
    cancel.addEventListener("click", () => resolve({ ok: false, reason: "You chose not to hold this date." }));
  }
}
