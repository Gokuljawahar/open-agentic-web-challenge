import { datesAction } from "./dates.js";
export function registerActions(actions) { actions.register(datesAction()); }
