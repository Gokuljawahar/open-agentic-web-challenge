// What this supplier shares with other sites: one read for everyone, and one hold that
// opens in this supplier's own window. hold_date is left out of the manifest's agentTools
// on purpose, so no AI agent can start a hold. Only the planner's own code can.
import { PLANNER_ORIGIN } from "../config.js";
import { datesAction } from "../dates.js";
import { HoldWindow } from "./hold-window.js";

export function registerActions(actions) {
  actions.register({ ...datesAction(), availability: "bridge", callerOrigins: ["*"] });
  actions.register(HoldWindow.definition([PLANNER_ORIGIN]));
}
