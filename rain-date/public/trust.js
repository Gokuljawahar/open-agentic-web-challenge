// Everything a supplier's site sends is checked here before Rain Date uses it.
// Only known fields survive. Suppliers can't add dates, change limits or slip in markup.
const MAX_FEE_CENTS = 10_000_000;
const plain = v => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const own = (value, name) => (Object.hasOwn(value, name) ? value[name] : undefined);
const validFee = v => Number.isSafeInteger(v) && v >= 0 && v <= MAX_FEE_CENTS;

/** Plain, short, single-line text with control and invisible characters removed. */
export function cleanText(value, max = 140) {
  if (typeof value !== "string") return "";
  return value.normalize("NFKC").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/**
 * Read a supplier's dates.
 *
 * :param raw: The supplier's answer.
 * :param asked: The dates the couple allows. Any other date is dropped.
 * :return: {date: {free, feeCents}} with every asked date the supplier answered properly.
 * :raises Error: When the answer is not usable, which counts as no answer.
 */
export function readDates(raw, asked) {
  if (!plain(raw) || own(raw, "ok") !== true || !Array.isArray(own(raw, "dates")) || raw.dates.length > 60) throw new Error("The answer could not be read.");
  const found = {};
  for (const item of raw.dates) {
    if (!plain(item)) throw new Error("The answer could not be read.");
    const date = own(item, "date");
    if (typeof date !== "string" || !asked.includes(date)) continue;
    if (Object.hasOwn(found, date)) throw new Error("The answer gives one date twice.");
    if (typeof own(item, "free") !== "boolean" || !validFee(own(item, "feeCents"))) throw new Error("The answer has a date or fee that makes no sense.");
    found[date] = { free: item.free, feeCents: item.feeCents };
  }
  return found;
}

/**
 * Read a supplier's word that a date is held.
 *
 * :param raw: The supplier's answer.
 * :param expected: {date, feeCents, now, maxHoldMs} from the couple's choice.
 * :return: {held: true, expiresAt, reference} or {held: false, reason}.
 */
export function readHold(raw, expected) {
  const no = reason => ({ held: false, reason });
  if (!plain(raw) || typeof own(raw, "ok") !== "boolean") return no("The answer could not be read.");
  if (!raw.ok) return no(cleanText(own(raw, "reason")) || "The supplier said no.");
  if (own(raw, "status") !== "held") return no("The supplier did not confirm a hold.");
  if (own(raw, "date") !== expected.date) return no("The supplier held a different date.");
  if (own(raw, "feeCents") !== expected.feeCents) return no("The supplier changed its moving fee.");
  const expiresAt = own(raw, "expiresAt");
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= expected.now || expiresAt > expected.now + expected.maxHoldMs) return no("The hold has no sensible end time.");
  return { held: true, expiresAt, reference: cleanText(own(raw, "reference"), 12).replace(/[^A-Za-z0-9-]/g, "") };
}
