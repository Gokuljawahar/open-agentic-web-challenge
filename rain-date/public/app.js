import { demoDates } from "./calendar.mjs";
import { SUPPLIERS } from "./config.js";
import { longDate, money, shortDate } from "./format.js";
import { HoldWindows, supplierClient } from "./hold-windows.js";
import { Mover, compareDates } from "./mover.js";

const SAVED = "rain-date-attempt"; // Unfinished or held dates, kept after the tab closes.
const PAGE = "rain-date-page"; // What this tab shows, kept over a reload, such as after saving an AI key.
const ALREADY_PICKED = "This date was already picked, and nothing is held. Only the couple can hold it, with the \"Hold with all four\" button.";
const $ = selector => document.querySelector(selector);
const el = (tag, text = "", className = "") => Object.assign(document.createElement(tag), { textContent: text, className });
const name = id => SUPPLIERS.find(s => s.id === id).name;

function newDemoCode() {
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `${day}-${Array.from(crypto.getRandomValues(new Uint8Array(10)), b => (b % 36).toString(36)).join("")}`;
}

/** The couple's page. The buttons and the assistant share these methods. */
export class Planner {
  constructor() {
    let saved = null;
    let page = null;
    try { saved = JSON.parse(localStorage.getItem(SAVED)); } catch { /* Start fresh. */ }
    try { page = JSON.parse(sessionStorage.getItem(PAGE)); } catch { /* Start fresh. */ }
    if (!demoDates(saved?.demo) || saved.attempt?.entries?.length !== SUPPLIERS.length) saved = null;
    this.load(saved?.demo || (demoDates(page?.demo) ? page.demo : newDemoCode()));
    this.saved = saved?.attempt || null;
    if (page?.demo === this.demo) this.restore(page);
  }

  load(demo) {
    this.demo = demo;
    Object.assign(this, demoDates(demo));
    this.allowed = new Set(this.saturdays);
    this.maxCents = 100_000;
    this.answers = {};
    this.trouble = {};
    this.picked = null;
    this.attempt = null;
    this.busy = false;
    this.loseDate = true;
    this.windows = new HoldWindows();
    this.clients = Object.fromEntries(SUPPLIERS.map(s => [s.id, supplierClient(s, demo, this.windows)]));
    this.mover = new Mover(this.clients, {
      save: attempt => {
        const over = ["released", "unconfirmed"].includes(attempt.phase);
        try {
          if (over) localStorage.removeItem(SAVED);
          else localStorage.setItem(SAVED, JSON.stringify({ demo, attempt }));
        } catch { /* Holds still lapse by themselves. */ }
      },
      onChange: attempt => { this.attempt = attempt; this.render(); },
      beforeHold: async entry => {
        const last = SUPPLIERS.at(-1);
        if (entry.id !== last.id || !this.loseDate) return;
        this.loseDate = false;
        $("#lose-date").checked = false; // It happens once, so the next date can hold.
        await this.clients[last.id].takeForDemo(this.attempt.date);
      },
    });
  }

  /** Show again what this tab showed before a reload. Suppliers still check every hold. */
  restore(page) {
    this.answers = page.answers;
    this.allowed = new Set(page.allowed);
    this.maxCents = page.maxCents;
    this.loseDate = page.loseDate;
    if (page.picked && this.rows().find(r => r.date === page.picked)?.works) this.picked = page.picked;
    $("#max-cost").value = this.maxCents === null ? "" : this.maxCents / 100;
    $("#lose-date").checked = this.loseDate;
  }

  remember() {
    try {
      sessionStorage.setItem(PAGE, JSON.stringify({ demo: this.demo, answers: this.answers, allowed: [...this.allowed], maxCents: this.maxCents, picked: this.picked, loseDate: $("#lose-date").checked }));
    } catch { /* A reload then starts fresh. */ }
  }

  rows() {
    return compareDates(Object.fromEntries(SUPPLIERS.map(s => [s.id, this.answers[s.id] ?? null])), { dates: this.saturdays.filter(d => this.allowed.has(d)), maxCents: this.maxCents });
  }

  get allAnswered() { return SUPPLIERS.every(s => this.answers[s.id]); }

  async ask(ids) {
    this.busy = true;
    await Promise.all(ids.map(async id => {
      this.trouble[id] = "asking";
      this.render();
      try {
        this.answers[id] = await this.mover.ask(id, this.saturdays);
        this.trouble[id] = null;
      } catch {
        this.answers[id] = null;
        this.trouble[id] = "failed";
      }
      this.render();
    }));
    this.busy = false;
    this.render();
  }

  /** Why a date can't be picked, or an empty string when it can. */
  problem(date) {
    if (this.busy) return "A hold is already in progress.";
    if (this.attempt?.phase === "held") return "A date is already held. Release it first.";
    if (!this.allAnswered) return "Not every supplier has answered yet.";
    if (!this.rows().find(r => r.date === date)?.works) return "That date does not work for every supplier within the couple's limits.";
    return "";
  }

  pick(date) {
    const reason = this.problem(date);
    if (reason) return { ok: false, reason };
    if (this.picked === date) return { ok: true, picked: date, next: ALREADY_PICKED };
    this.picked = date;
    this.attempt = null;
    this.render();
    $("#hold").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    return { ok: true, picked: date, next: "The couple presses \"Hold with all four\" on the page. Nothing is held yet." };
  }

  async hold() {
    if (this.problem(this.picked)) return;
    this.loseDate = $("#lose-date").checked;
    if (!this.windows.open(SUPPLIERS[0])) {
      $("#outcome").replaceChildren(el("p", "Your browser blocked the suppliers' window. Allow pop-ups for this page, then press the button again."));
      return;
    }
    this.busy = true;
    const date = this.picked;
    const attempt = await this.mover.holdAll(date, Object.fromEntries(SUPPLIERS.map(s => [s.id, this.answers[s.id][date].feeCents])));
    this.windows.close();
    window.focus();
    this.busy = false;
    if (attempt.phase !== "held") {
      this.picked = null;
      await this.ask(SUPPLIERS.map(s => s.id));
    }
    this.render();
    $("#outcome").focus();
  }

  async release() {
    this.busy = true;
    await this.mover.releaseAll(this.attempt, null, "You released this date.");
    this.busy = false;
    this.picked = null;
    await this.ask(SUPPLIERS.map(s => s.id));
  }

  /** Finish what a closed tab left behind. The couple allowed this in each hold window. */
  async resume() {
    const attempt = this.saved;
    this.saved = null;
    if (!attempt) return;
    this.busy = true;
    this.attempt = attempt;
    if (attempt.phase === "held") {
      attempt.phase = "checking";
      this.render();
      if (await this.mover.recheck(attempt)) {
        attempt.phase = "held";
        this.busy = false;
        this.mover.changed(attempt);
        return;
      }
      await this.mover.releaseAll(attempt, null, "Not every supplier still holds this date.");
    } else {
      await this.mover.releaseAll(attempt, null, "The page closed before every supplier agreed.");
    }
    this.busy = false;
    this.render();
  }

  async startAgain() {
    if (this.busy) return;
    if (this.attempt?.phase === "held") await this.mover.releaseAll(this.attempt, null, "You started again.");
    localStorage.removeItem(SAVED);
    this.load(newDemoCode());
    $("#lose-date").checked = true;
    $("#max-cost").value = this.maxCents / 100;
    this.render();
  }

  state() {
    return {
      demoCode: this.demo, sampleData: true, weddingDateLost: this.oldDate, datesTheCoupleAllows: [...this.allowed], highestMovingCost: this.maxCents === null ? "no limit" : money(this.maxCents),
      suppliers: SUPPLIERS.map(s => ({ name: s.name, job: s.job, site: s.origin, answered: Boolean(this.answers[s.id]) })),
      dates: this.allAnswered ? this.rows().map(({ totalCents, ...r }) => ({ ...r, totalMovingCost: totalCents === null ? null : money(totalCents), blockers: r.blockers.map(b => `${name(b.id)}: ${b.why}`) })) : "Not known. The couple has not asked every supplier yet with the \"Ask all four\" button.",
      picked: this.picked,
      hold: this.attempt ? { date: this.attempt.date, phase: this.attempt.phase, stoppedBy: this.attempt.failedId ? name(this.attempt.failedId) : null, totalMovingCost: this.attempt.totalCents ? money(this.attempt.totalCents) : null } : null,
    };
  }

  render() {
    this.remember();
    $("#old-date").textContent = longDate(this.oldDate);
    this.renderAsk();
    this.renderDates();
    this.renderHold();
    $("#start-again").disabled = this.busy;
  }

  renderAsk() {
    const words = { asking: "Asking…", failed: "No answer. Counted as not free." };
    $("#requests").replaceChildren(...SUPPLIERS.map(s => {
      const row = el("li");
      const who = el("div");
      const link = Object.assign(el("a", new URL(s.origin).host), { href: `${s.origin}/?demo=${this.demo}`, target: "_blank", rel: "noopener" });
      who.append(el("strong", s.name), el("span", `${s.job} (demo)`), link);
      const status = this.trouble[s.id];
      const button = el("button", this.answers[s.id] ? "Ask again" : "Ask", "quiet");
      button.disabled = this.busy;
      button.setAttribute("aria-label", `${button.textContent} ${s.name}`);
      button.addEventListener("click", () => this.ask([s.id]));
      row.append(who, el("span", words[status] || (this.answers[s.id] ? "Answered" : "Not asked"), "status"), button);
      return row;
    }));
    $("#ask-all").disabled = this.busy;
  }

  renderDates() {
    const rows = this.rows();
    const head = el("tr");
    head.append(el("th", "Supplier"));
    for (const date of this.saturdays) {
      const cell = el("th");
      const label = el("label");
      const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: this.allowed.has(date), disabled: this.busy || this.attempt?.phase === "held" });
      box.addEventListener("change", () => {
        if (box.checked) this.allowed.add(date); else this.allowed.delete(date);
        if (this.picked === date) this.picked = null;
        this.render();
      });
      label.append(box, ` ${shortDate(date)}`);
      cell.append(label);
      head.append(cell);
    }
    const body = SUPPLIERS.map(s => {
      const row = el("tr");
      const title = el("th", s.name);
      title.scope = "row";
      row.append(title);
      for (const date of this.saturdays) {
        const day = this.answers[s.id]?.[date];
        const off = !this.allowed.has(date);
        row.append(el("td", day ? (day.free ? (day.feeCents ? money(day.feeCents) : "No fee") : "Busy") : "–", `${day ? (day.free ? "free" : "busy") : "blank"}${off ? " off" : ""}`));
      }
      return row;
    });
    const foot = el("tr", "", "total");
    foot.append(el("th", "All four"));
    for (const date of this.saturdays) {
      const result = rows.find(r => r.date === date);
      const cell = el("td", "", result ? "" : "off");
      if (!result) cell.textContent = "Not for us";
      else if (!this.allAnswered) cell.textContent = "–";
      else if (result.works) {
        const button = el("button", money(result.totalCents));
        button.setAttribute("aria-label", `Pick ${longDate(date)}, ${money(result.totalCents)} to move`);
        button.setAttribute("aria-pressed", String(this.picked === date));
        button.disabled = Boolean(this.problem(date));
        button.addEventListener("click", () => this.pick(date));
        cell.append(button);
      } else cell.textContent = result.overLimit ? "Over your limit" : "No";
      foot.append(cell);
    }
    $("#dates thead").replaceChildren(head);
    $("#dates tbody").replaceChildren(...body, foot);
    const works = rows.filter(r => r.works).length;
    let message = "Ask the suppliers to fill this in.";
    if (this.allAnswered) message = works ? `${works} ${works === 1 ? "date works" : "dates work"} for all four. Pick one by its total moving cost.` : "No date works for everyone. Here is what blocks each one:";
    $("#verdict").textContent = message;
    $("#blockers").replaceChildren(...(this.allAnswered && !works ? rows.map(r => el("li", `${shortDate(r.date)}: ${r.overLimit ? `${money(r.totalCents)} is over your limit` : r.blockers.map(b => `${name(b.id)} is ${b.why === "not free" ? "busy" : "not answering"}`).join(", ")}`)) : []));
  }

  renderHold() {
    const attempt = this.attempt;
    const date = attempt?.date || this.picked;
    $("#hold").dataset.phase = attempt?.phase || (date ? "ready" : "idle");
    $("#hold-title").textContent = date ? longDate(date) : "Hold it with all four, or none";
    const words = { waiting: "Not asked", asking: "Confirm in their window", held: "Holding", releasing: "Releasing…", released: "Released", unconfirmed: "Release not confirmed" };
    $("#knots").replaceChildren(...SUPPLIERS.map(s => {
      const entry = attempt?.entries.find(e => e.id === s.id);
      let state = entry?.state || "waiting";
      let text = words[state];
      if (attempt?.failedId === s.id) { text = state === "unconfirmed" ? text : "Said no"; state = state === "unconfirmed" ? state : "no"; }
      const item = el("li", "", state);
      item.append(el("strong", s.name), el("span", attempt?.phase === "held" ? `Held · ${entry.reference}` : text));
      return item;
    }));
    const canHold = Boolean(this.picked) && !this.busy && attempt?.phase !== "held";
    $("#hold-all").hidden = !canHold;
    $("#demo-switch").hidden = !canHold;
    $("#release-all").hidden = attempt?.phase !== "held" || this.busy;
    $("#outcome").replaceChildren(...this.outcome(attempt));
  }

  outcome(attempt) {
    if (!attempt) return [el("p", this.picked ? "A window opens on each supplier's own site. You confirm there, four times." : "Pick a date above first.")];
    const why = attempt.failedId ? `${name(attempt.failedId)}: ${attempt.reason}` : attempt.reason;
    if (attempt.phase === "held") {
      const ends = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(attempt.expiresAt);
      return [el("h3", "All four are holding your new date."), el("p", `Moving costs ${money(attempt.totalCents)} in total. The holds end ${ends}, so confirm with each supplier before then.`)];
    }
    if (attempt.phase === "released") return [el("h3", "Every hold is released."), el("p", why), el("p", "Nobody is left booked on the wrong day. Pick another date above.")];
    if (attempt.phase === "unconfirmed") {
      const late = attempt.entries.filter(e => e.state === "unconfirmed");
      const time = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
      return [el("h3", "This date is not held for you."), el("p", why), ...late.map(e => el("p", `${name(e.id)} did not confirm its release. If it is still holding, that ends by itself by ${time.format(e.lapsesAt)}.`))];
    }
    return [el("p", { holding: "Confirm in each supplier's window. If one says no, all are released.", extending: "All four agreed. Lengthening the holds and checking each one again…", checking: "Checking with all four suppliers…", releasing: "Releasing every hold…" }[attempt.phase])];
  }
}

export const App = { page: null };
if (typeof document !== "undefined") {
  App.page = new Planner();
  $("#ask-all").addEventListener("click", () => App.page.ask(SUPPLIERS.map(s => s.id)));
  $("#hold-all").addEventListener("click", () => App.page.hold());
  $("#release-all").addEventListener("click", () => App.page.release());
  $("#start-again").addEventListener("click", () => App.page.startAgain());
  $("#max-cost").addEventListener("input", event => {
    const dollars = event.target.valueAsNumber;
    App.page.maxCents = Number.isFinite(dollars) && dollars >= 0 ? Math.round(dollars * 100) : null;
    App.page.render();
  });
  $("#lose-date").addEventListener("change", () => App.page.remember());
  App.page.render();
  App.page.resume();
  fetch("results.json").then(r => r.json()).then(r => {
    for (const node of document.querySelectorAll("[data-result]")) node.textContent = r[node.dataset.result];
  }).catch(() => { $("#proof-numbers").textContent = "The test results could not load."; });
}
