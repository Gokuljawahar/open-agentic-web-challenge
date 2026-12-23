const day = (iso, options) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(new Date(`${iso}T00:00:00Z`));
export const longDate = iso => day(iso, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const shortDate = iso => day(iso, { day: "numeric", month: "short" });
export const money = cents => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
