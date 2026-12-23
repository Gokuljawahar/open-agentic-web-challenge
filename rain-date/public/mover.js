// The all-or-none hold. Plain code: no model, no page, and a clock and clients passed in.
import { cleanText, readDates, readHold } from "./trust.js";

export const SHORT_HOLD_MS = 15 * 60_000;
export const LONG_HOLD_MS = 48 * 3_600_000;
const CLOCK_SLACK_MS = 5 * 60_000;
const RELEASE_TRIES = 3;

/**
 * Compare every supplier's dates with what the couple allows.
 *
 * :param answers: {supplierId: dates from readDates(), or null when it did not answer}.
 * :param limits: {dates, maxCents} chosen by the couple.
 * :return: One row per date: {date, works, totalCents, blockers, overLimit}.
 */
export function compareDates(answers, limits) {
  return limits.dates.map(date => {
    const blockers = [];
    let totalCents = 0;
    for (const [id, dates] of Object.entries(answers)) {
      const day = dates && Object.hasOwn(dates, date) ? dates[date] : null;
      if (!day) blockers.push({ id, why: "no answer" });
      else if (!day.free) blockers.push({ id, why: "not free" });
      else totalCents += day.feeCents;
    }
    const overLimit = !blockers.length && limits.maxCents !== null && totalCents > limits.maxCents;
    return { date, works: !blockers.length && !overLimit, totalCents: blockers.length ? null : totalCents, blockers, overLimit };
  });
}

export function newKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
}

export class Mover {
  /**
   * :param clients: {id: {dates(), hold(), extend(), release(), status()}}, in hold order.
   * :param options: now, wait, timeouts, save (stores an unfinished attempt) and onChange.
   */
  constructor(clients, options = {}) {
    this.clients = clients;
    this.now = options.now || Date.now;
    this.wait = options.wait || (ms => new Promise(done => setTimeout(done, ms)));
    this.callMs = options.callMs ?? 12_000;
    this.windowMs = options.windowMs ?? 180_000;
    this.save = options.save || (() => {});
    this.onChange = options.onChange || (() => {});
    this.beforeHold = options.beforeHold || (async () => {});
  }

  async within(ms, work) {
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("No answer in time.")), ms); });
    try {
      return await Promise.race([Promise.resolve().then(work), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  async ask(id, dates) {
    return readDates(await this.within(this.callMs, () => this.clients[id].dates()), dates);
  }

  changed(attempt) {
    this.save(attempt);
    this.onChange(attempt);
  }

  /**
   * Hold a date with every supplier, or release them all.
   *
   * :param date: The date the couple picked.
   * :param quotes: {supplierId: feeCents} the couple saw.
   * :return: The attempt. Its phase is "held" only when every supplier confirmed twice.
   */
  async holdAll(date, quotes) {
    const attempt = {
      date, phase: "holding", reason: null,
      entries: Object.keys(this.clients).map(id => ({ id, key: newKey(), feeCents: quotes[id], state: "waiting", expiresAt: null, reference: "" })),
    };
    // Saved before the first request, so a closed tab can still release on the next visit.
    this.changed(attempt);
    for (const entry of attempt.entries) {
      await this.beforeHold(entry, attempt);
      entry.state = "asking";
      this.changed(attempt);
      const problem = await this.confirm(entry, attempt, SHORT_HOLD_MS, this.windowMs, () => this.clients[entry.id].hold({ date, key: entry.key, feeCents: entry.feeCents }));
      if (problem) return this.releaseAll(attempt, entry.id, problem);
      entry.state = "held";
      this.changed(attempt);
    }
    attempt.phase = "extending";
    this.changed(attempt);
    for (const [step, name] of [["extend", "extend"], ["check", "status"]]) {
      const problems = await Promise.all(attempt.entries.map(async entry => {
        entry.longSent = true;
        return this.confirm(entry, attempt, LONG_HOLD_MS, this.callMs, () => this.clients[entry.id][name](entry.key), step === "check");
      }));
      const bad = problems.findIndex(Boolean);
      if (bad >= 0) return this.releaseAll(attempt, attempt.entries[bad].id, problems[bad]);
    }
    attempt.phase = "held";
    attempt.totalCents = attempt.entries.reduce((sum, e) => sum + e.feeCents, 0);
    attempt.expiresAt = Math.min(...attempt.entries.map(e => e.expiresAt));
    this.changed(attempt);
    return attempt;
  }

  /** Ask one supplier for its word. Returns what is wrong, or null when it holds. */
  async confirm(entry, attempt, maxHoldMs, timeout, work, mustBeLong = false) {
    let raw;
    try {
      raw = await this.within(timeout, work);
    } catch (error) {
      return cleanText(error?.message) || "No answer.";
    }
    const now = this.now();
    const word = readHold(raw, { date: attempt.date, feeCents: entry.feeCents, now, maxHoldMs: maxHoldMs + CLOCK_SLACK_MS });
    if (!word.held) return word.reason;
    if (mustBeLong && word.expiresAt < now + LONG_HOLD_MS / 2) return "The supplier did not lengthen its hold.";
    entry.expiresAt = word.expiresAt;
    entry.reference = word.reference;
    return null;
  }

  /** Ask every supplier again whether a finished attempt is still held. */
  async recheck(attempt) {
    const problems = await Promise.all(attempt.entries.map(e => this.confirm(e, attempt, LONG_HOLD_MS, this.callMs, () => this.clients[e.id].status(e.key))));
    return problems.every(p => p === null);
  }

  /** Release every supplier that was asked, including one whose answer was lost. */
  async releaseAll(attempt, failedId = null, reason = null) {
    attempt.phase = "releasing";
    attempt.failedId = failedId;
    attempt.reason = reason;
    this.changed(attempt);
    await Promise.all(attempt.entries.filter(e => !["waiting", "released"].includes(e.state)).map(async entry => {
      entry.state = "releasing";
      for (let i = 0; i < RELEASE_TRIES && entry.state !== "released"; i += 1) {
        try {
          if (i) await this.wait(400 * 2 ** i);
          // Repeating is safe: releasing the same key twice changes nothing.
          const answer = await this.within(this.callMs, () => this.clients[entry.id].release(entry.key));
          if (answer?.ok === true && answer.status === "released") entry.state = "released";
        } catch { /* Try again, then say it is not confirmed. */ }
      }
      if (entry.state !== "released") {
        entry.state = "unconfirmed";
        // The latest moment this supplier could still be holding the date.
        entry.lapsesAt = this.now() + (entry.longSent ? LONG_HOLD_MS : SHORT_HOLD_MS);
      }
      this.changed(attempt);
    }));
    attempt.phase = attempt.entries.some(e => e.state === "unconfirmed") ? "unconfirmed" : "released";
    this.changed(attempt);
    return attempt;
  }
}
