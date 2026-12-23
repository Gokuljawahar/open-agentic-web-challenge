import { App } from "./app.js";
import { longDate, money } from "./format.js";
export const GREETING = "I can explain which dates work and what blocks the others, or ask one of your suppliers a question.";
export const DIALOGS = {
  pick_date: { title: "Pick this date?", sentence: "Nothing is held yet. You start the holds yourself on the page.", confirm: "Pick this date", decline: "Not this one" },
};
export function reviewDetails(action, args) {
  const reason = App.page.problem(args.date);
  if (reason) return { refusal: reason };
  if (App.page.picked === args.date) return { refusal: "This date is already picked, and nothing is held. Only the couple can hold it, with the \"Hold with all four\" button on the page." };
  return { "New date": longDate(args.date), "Cost to move": money(App.page.rows().find(r => r.date === args.date).totalCents) };
}
