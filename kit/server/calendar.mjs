// Sample calendars. A demo code such as "20261223-k7q2x9ab" gives each visitor a private
// copy, and its date part makes every supplier work from the same "today".
const DAY = 86_400_000;
const CODE = /^(\d{4})(\d{2})(\d{2})-[a-z0-9]{8,32}$/;

export const isoDay = ms => new Date(ms).toISOString().slice(0, 10);

/** Midnight UTC of the code's day, or null when the code is not valid. */
export function demoDay(code) {
  const match = typeof code === "string" ? CODE.exec(code) : null;
  if (!match) return null;
  const text = `${match[1]}-${match[2]}-${match[3]}`;
  const ms = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(ms) && isoDay(ms) === text ? ms : null;
}

/** The wedding day that can't go ahead, and six Saturdays at least five weeks away. */
export function demoDates(code) {
  const start = demoDay(code);
  if (start === null) return null;
  const from = start + 35 * DAY;
  const first = from + ((6 - new Date(from).getUTCDay() + 7) % 7) * DAY;
  return {
    oldDate: isoDay(start + 9 * DAY),
    saturdays: Array.from({ length: 6 }, (_, i) => isoDay(first + i * 7 * DAY)),
  };
}
