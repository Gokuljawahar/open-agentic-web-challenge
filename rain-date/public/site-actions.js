// What the assistant may do here: read the page, and propose a date the couple confirms.
// It can't change the couple's limits, start a hold or release one.
import { App } from "./app.js";

export function registerActions(actions) {
  actions.register({
    name: "get_move_state",
    description: "Read the wedding move on this page: the lost date, the demo code, the dates and highest cost the couple allows, which suppliers answered, which dates work for all four with the total moving cost, what blocks the others, and whether a date is held. Costs are US dollars. Call it before answering about dates, costs or holds, and again in each turn.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => App.page.state(),
  });
  actions.register({
    name: "pick_date",
    description: "Pick one date that works for all four, only when the couple asks to pick or choose one. Never call it for a request to hold, book or reserve. In the same turn, first call website_get_move_state. The browser asks the couple to confirm. This holds nothing: the couple then presses \"Hold with all four\". Returns ok false with a reason if the date does not work.",
    effect: "irreversible",
    inputSchema: { type: "object", additionalProperties: false, required: ["date"], properties: { date: { type: "string", format: "date", description: "A date from website_get_move_state that works, as YYYY-MM-DD." } } },
    execute: ({ date }) => App.page.pick(date),
  });
}
