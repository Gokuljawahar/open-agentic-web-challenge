// Drives the built sites in Microsoft Edge. Needs `node tools/dev.mjs` running and
// playwright-core. Usage: node tests/browser/story.mjs [folder for screenshots]
// Set RAIN_DATE_SUBDOMAIN to test the live sites instead.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const shots = process.argv[2];
const subdomain = process.env.RAIN_DATE_SUBDOMAIN;
const IDS = { 8800: "rain-date", 8801: "rain-date-venue", 8802: "rain-date-caterer", 8803: "rain-date-band", 8804: "rain-date-photographer" };
const site = port => (subdomain ? `https://${IDS[port]}.${subdomain}.workers.dev` : `http://localhost:${port}`);
const browser = await chromium.launch({ channel: "msedge" });

async function open(viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  ctx.on("page", w => w.on("pageerror", e => errors.push(e.message)));
  page.on("pageerror", e => errors.push(e.message));
  const phase = want => page.waitForFunction(w => document.querySelector("#hold").dataset.phase === w, want);
  const shot = name => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
  await page.goto(`${site(8800)}/`);
  const ask = async () => { await page.click("#ask-all"); await page.waitForSelector(".total button:not([disabled])"); };
  const start = async n => { await page.locator(".total button").nth(n).click(); const [w] = await Promise.all([ctx.waitForEvent("page"), page.click("#hold-all")]); w.setDefaultTimeout(15000); return w; };
  const confirm = async (w, port) => { await w.waitForURL(`${site(port)}/**`); await w.click("button:has-text('Hold this date')"); };
  return { ctx, page, errors, phase, shot, ask, start, confirm, outcome: () => page.innerText("#outcome") };
}

const scenarios = {
  async "lost date, release, then all four hold"() {
    const t = await open();
    await t.shot("start");
    await t.ask();
    let w = await t.start(0);
    for (const port of [8801, 8802, 8803]) { await t.confirm(w, port); if (port === 8801 && shots) await w.screenshot({ path: `${shots}/window.png` }).catch(() => {}); }
    await t.phase("released");
    assert.match(await t.outcome(), /Every hold is released[\s\S]*Juniper Frame/);
    await t.shot("released");
    await t.page.waitForSelector(".total button:not([disabled])");
    w = await t.start(0);
    for (const port of [8801, 8802, 8803, 8804]) await t.confirm(w, port);
    await t.phase("held");
    assert.match(await t.outcome(), /All four are holding[\s\S]*\$845/);
    await t.shot("held");
    await t.page.reload();
    await t.phase("held");
    await t.page.click("#release-all");
    await t.phase("released");
    return t;
  },
  async "window closed halfway"() {
    const t = await open(); await t.ask();
    const w = await t.start(0);
    await t.confirm(w, 8801); await w.waitForURL(`${site(8802)}/**`); await w.close();
    await t.phase("released");
    assert.match(await t.outcome(), /window was closed/);
    return t;
  },
  async "page reloaded halfway"() {
    const t = await open(); await t.ask();
    const w = await t.start(0);
    await t.confirm(w, 8801); await w.waitForURL(`${site(8802)}/**`); await t.page.reload();
    await t.phase("released");
    assert.match(await t.outcome(), /page closed before/);
    return t;
  },
  async "a reload, such as after saving an AI key, keeps the dates, limit and pick"() {
    const t = await open(); await t.ask();
    await t.page.fill("#max-cost", "900");
    await t.page.locator(".total button").nth(1).click();
    const before = await t.page.innerText("#dates");
    await t.page.reload();
    assert.equal(await t.page.innerText("#dates"), before);
    assert.equal(await t.page.inputValue("#max-cost"), "900");
    assert.match(await t.page.innerText("#hold-title"), /27 February|\d+ \w+ 20/);
    await t.page.click("#start-again");
    assert.equal(await t.page.inputValue("#max-cost"), "1000");
    assert.equal(await t.page.locator(".total button").count(), 0);
    return t;
  },
  async "couple says no in a window"() {
    const t = await open(); await t.ask();
    const w = await t.start(0);
    await w.click("button:has-text(\"Don't hold\")");
    await t.phase("released");
    return t;
  },
  async "nothing is contacted before asking, and a low limit blocks every date"() {
    const t = await open({ width: 390, height: 800 });
    const outside = [];
    t.page.on("request", r => { if (!r.url().startsWith(site(8800))) outside.push(r.url()); });
    await t.page.reload(); await t.page.waitForTimeout(1200);
    assert.deepEqual(outside, []);
    await t.ask();
    await t.shot("phone");
    assert.equal(await t.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await t.page.fill("#max-cost", "100");
    assert.equal(await t.page.locator("#blockers li").count(), 6);
    return t;
  },
};
const results = await Promise.allSettled(Object.entries(scenarios).map(async ([name, run]) => {
  const t = await run();
  assert.deepEqual(t.errors, [], "page errors");
  return name;
}));
results.forEach((r, i) => console.log(r.status === "fulfilled" ? "PASS" : "FAIL", Object.keys(scenarios)[i], r.reason?.message?.slice(0, 500) || ""));
await browser.close();
process.exitCode = results.every(r => r.status === "fulfilled") ? 0 : 1;
