// One supplier's holds. Plain rules on plain data, with no network and no clock of its own.
//
// The caller invents a secret release key before it asks for a hold. So it can always
// release, even when the answer to its request was lost. Releasing a key the book has never
// seen marks it as closed, so a hold request that arrives late is refused.
export const SHORT_HOLD_MS = 15 * 60_000;
export const LONG_HOLD_MS = 48 * 3_600_000;
const MAX_KEYS = 200;
const KEY = /^[a-f0-9]{32,64}$/;

export const emptyBook = () => ({ taken: [], holds: {} });
export const validKey = key => typeof key === "string" && KEY.test(key);

export class HoldBook {
  /**
   * :param state: Data from emptyBook(), changed in place.
   * :param dates: Every date the supplier offers, as {date, free, feeCents}.
   */
  constructor(state, dates) {
    this.state = state;
    this.dates = dates;
  }

  live(key, now) {
    const hold = this.state.holds[key];
    return hold && hold.status === "held" && hold.expiresAt > now ? hold : null;
  }

  isFree(date, now) {
    const day = this.dates.find(d => d.date === date);
    return Boolean(day?.free) && !this.state.taken.includes(date)
      && !Object.keys(this.state.holds).some(k => this.live(k, now)?.date === date);
  }

  list(now) {
    return this.dates.map(d => ({ date: d.date, free: this.isFree(d.date, now), feeCents: d.feeCents }));
  }

  hold(key, date, now) {
    if (!validKey(key)) return { ok: false, reason: "The request has no valid release key." };
    const known = this.state.holds[key];
    if (known) {
      if (this.live(key, now) && known.date === date) return this.receipt(known);
      return { ok: false, reason: "This hold request was already closed." };
    }
    if (Object.keys(this.state.holds).length >= MAX_KEYS) return { ok: false, reason: "This sample calendar is full. Start a new demo." };
    if (!this.isFree(date, now)) return { ok: false, reason: "This date is no longer free." };
    const fee = this.dates.find(d => d.date === date).feeCents;
    const hold = { status: "held", date, feeCents: fee, expiresAt: now + SHORT_HOLD_MS, reference: key.slice(-6).toUpperCase() };
    this.state.holds[key] = hold;
    return this.receipt(hold);
  }

  /** Lengthen a live hold to 48 hours. Asking twice never lengthens it further. */
  extend(key, now) {
    const hold = this.live(key, now);
    if (!hold) return { ok: false, reason: "There is no live hold to extend." };
    if (!hold.extended) {
      hold.extended = true;
      hold.expiresAt = now + LONG_HOLD_MS;
    }
    return this.receipt(hold);
  }

  release(key) {
    if (!validKey(key)) return { ok: false, reason: "The request has no valid release key." };
    const hold = this.state.holds[key];
    if (hold) hold.status = "released";
    else if (Object.keys(this.state.holds).length < MAX_KEYS) this.state.holds[key] = { status: "released" };
    else return { ok: false, reason: "This sample calendar is full. Start a new demo." };
    return { ok: true, status: "released" };
  }

  status(key, now) {
    const hold = this.live(key, now);
    return hold ? this.receipt(hold) : { ok: true, status: "none" };
  }

  /** Demo only: another customer books the date, unless someone holds it. */
  take(date, now) {
    if (!this.isFree(date, now)) return { ok: false, reason: "This date is not free to take." };
    this.state.taken.push(date);
    return { ok: true, status: "taken", date };
  }

  receipt(hold) {
    return { ok: true, status: "held", date: hold.date, feeCents: hold.feeCents, expiresAt: hold.expiresAt, reference: hold.reference };
  }
}
