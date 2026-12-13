// ===== \u5408\u5e76\u81ea signal.js\uff08\u8ba1\u7b97\u903b\u8f91\uff09=====
// \u9ec4\u91d1\u4e09\u4fe1\u53f7\u62e9\u65f6\uff1a\u4ed3\u4f4d = (\u52a8\u91cf\u5f97\u5206 + \u7f8e\u8054\u50a8\u5f97\u5206) / 2 \u00d7 \u6ce2\u52a8\u7387\u7cfb\u6570
// \u6d4f\u89c8\u5668\u6269\u5c55\u4e0e Node \u6d4b\u8bd5\u5171\u7528\u6b64\u6587\u4ef6\u3002

const YAHOO = (host) =>
  `https://${host}.finance.yahoo.com/v8/finance/chart/GLD?range=2y&interval=1d`;
const FRED = (id) => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`;

// ---------- \u6570\u636e\u83b7\u53d6 ----------
async function fetchGold() {
  let lastErr;
  for (const host of ["query1", "query2"]) {
    try {
      const r = await fetch(YAHOO(host));
      if (!r.ok) throw new Error(`Yahoo HTTP ${r.status}`);
      const j = await r.json();
      const res = j.chart.result[0];
      const ts = res.timestamp;
      const adj = (res.indicators.adjclose && res.indicators.adjclose[0].adjclose) ||
        res.indicators.quote[0].close;
      const out = [];
      for (let i = 0; i < ts.length; i++) {
        if (adj[i] != null) out.push({ t: ts[i] * 1000, v: adj[i] });
      }
      if (out.length < 300) throw new Error("GLD \u6570\u636e\u4e0d\u8db3");
      return out;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function fetchFred(id) {
  const r = await fetch(FRED(id));
  if (!r.ok) throw new Error(`FRED ${id} HTTP ${r.status}`);
  return parseFredCsv(await r.text());
}

function parseFredCsv(text) {
  const out = [];
  const lines = text.trim().split(/\r?\n/).slice(1);
  for (const line of lines) {
    const [d, val] = line.split(",");
    const v = parseFloat(val);
    if (!isNaN(v)) out.push({ t: Date.parse(d + "T00:00:00Z"), v: v / 100 });
  }
  if (!out.length) throw new Error("FRED \u6570\u636e\u4e3a\u7a7a");
  return out;
}

// ---------- \u8ba1\u7b97 ----------
function valueOnOrBefore(series, t) {
  let v = null;
  for (const p of series) { if (p.t <= t) v = p.v; else break; }
  if (v == null) throw new Error("\u5386\u53f2\u6570\u636e\u4e0d\u591f\u957f");
  return v;
}

function monthsBefore(t, m) {
  const d = new Date(t);
  d.setUTCMonth(d.getUTCMonth() - m);
  return d.getTime();
}

function compute({ gold, dgs2, dgs1, dtb6, ffUpper }, opts = {}) {
  const targetVol = opts.targetVol ?? 0.15;
  const volWindow = opts.volWindow ?? 63;

  const last = gold[gold.length - 1];
  const t6 = monthsBefore(last.t, 6), t12 = monthsBefore(last.t, 12);

  // 1) \u52a8\u91cf\uff1a\u533a\u95f4\u6536\u76ca vs \u540c\u671f\u56fd\u503a\u6536\u76ca\uff08\u671f\u521d\u6536\u76ca\u7387 \u00d7 \u6301\u6709\u5e74\u9650\uff09
  const r6 = last.v / valueOnOrBefore(gold, t6) - 1;
  const r12 = last.v / valueOnOrBefore(gold, t12) - 1;
  const b6 = valueOnOrBefore(dtb6, t6) * 0.5;
  const b12 = valueOnOrBefore(dgs1, t12);
  const momentum = ((r6 > b6 ? 1 : 0) + (r12 > b12 ? 1 : 0)) / 2;

  // 2) \u6ce2\u52a8\u7387\u7cfb\u6570\uff1a\u76ee\u6807\u6ce2\u52a8 / \u8fd1 volWindow \u65e5\u5e74\u5316\u5df2\u5b9e\u73b0\u6ce2\u52a8\uff0c\u4e0a\u9650 1
  const rets = [];
  const start = Math.max(1, gold.length - volWindow);
  for (let i = start; i < gold.length; i++) rets.push(Math.log(gold[i].v / gold[i - 1].v));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
  const vol = Math.sqrt(variance) * Math.sqrt(252);
  const volCoef = vol > 0 ? Math.min(1, targetVol / vol) : 0;

  // 3) \u7f8e\u8054\u50a8\uff1a2 \u5e74\u671f\u6536\u76ca\u7387 < \u8054\u90a6\u57fa\u91d1\u76ee\u6807\u5229\u7387\u4e0a\u9650 \u8bb0 1
  const y2 = dgs2[dgs2.length - 1].v;
  const ff = ffUpper[ffUpper.length - 1].v;
  const fed = y2 < ff ? 1 : 0;

  const position = ((momentum + fed) / 2) * volCoef;

  return {
    date: new Date(last.t).toISOString().slice(0, 10),
    computedAt: new Date().toISOString(),
    goldPx: last.v,
    r6, b6, r12, b12, momentum,
    vol, volCoef, targetVol,
    y2, ff, fed,
    position,
  };
}

// ---------- \u4eba\u6c11\u5e01/\u514b\u91d1\u4ef7\uff08\u4ec5\u663e\u793a\u7528\uff0c\u4e0d\u53c2\u4e0e\u4fe1\u53f7\u8ba1\u7b97\uff09 ----------
const OZ_TO_G = 31.1034768;

async function yahooLast(symbol) {
  let lastErr;
  for (const host of ["query1", "query2"]) {
    try {
      const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`;
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Yahoo ${symbol} HTTP ${r.status}`);
      const res = (await r.json()).chart.result[0];
      let v = res.meta && res.meta.regularMarketPrice;
      if (v == null) {
        const c = res.indicators.quote[0].close.filter((x) => x != null);
        v = c[c.length - 1];
      }
      if (!(v > 0)) throw new Error(`${symbol} \u65e0\u62a5\u4ef7`);
      return v;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function fetchSpotCny() {
  const [usdOz, usdCny] = await Promise.all([yahooLast("GC=F"), yahooLast("CNY=X")]);
  return { usdOz, usdCny, cnyG: (usdOz * usdCny) / OZ_TO_G };
}

// ---------- 纳斯达克 100 估值（仅显示，不参与信号计算） ----------
// 来源 worldperatio.com：基于 QQQ 估算的 PE、各周期均值/标准差（剔除首尾各 10% 异常值）、1990 年起的月度序列
const WPR_NDX = "https://worldperatio.com/index/nasdaq-100/";
const PE_PERIODS = [10, 20];
const MONTHS = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6,
  august: 7, september: 8, october: 9, november: 10, december: 11 };

function parseEnDate(s) {
  const m = s.trim().match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  const mon = m && MONTHS[m[2].toLowerCase()];
  if (mon == null) return null;
  return new Date(Date.UTC(+m[3], mon, +m[1])).toISOString().slice(0, 10);
}

function parseNdxPe(html, now = Date.now()) {
  const head = html.match(/is <b>([\d.]+)<\/b>,\s*calculated on <b>([^<]+)<\/b>/);
  if (!head) throw new Error("纳指 PE 页面格式已变");
  const pe = parseFloat(head[1]);

  const series = [];
  const blk = html.match(/detailPE_data\s*=\s*\[([\s\S]*?)\];/);
  if (blk) {
    for (const m of blk[1].matchAll(/\[Date\.UTC\((\d+),\s*(\d+),\s*(\d+)\),\s*([\d.]+)\]/g)) {
      series.push({ t: Date.UTC(+m[1], +m[2], +m[3]), v: parseFloat(m[4]) });
    }
  }

  const periods = PE_PERIODS.map((years) => {
    const from = monthsBefore(now, years * 12);
    const win = series.filter((p) => p.t >= from).map((p) => p.v);
    // 均值/标准差优先用网站表格（已剔除异常值），取不到时用月度序列自算
    const row = html.match(new RegExp(
      `<b>Last ${years}Y</b>\\s*</td>\\s*<td[^>]*>\\s*([\\d.]+)\\s*</td>\\s*<td[^>]*>\\s*([\\d.]+)`));
    let avg, sd;
    if (row) { avg = parseFloat(row[1]); sd = parseFloat(row[2]); }
    else if (win.length > 12) {
      avg = win.reduce((a, b) => a + b, 0) / win.length;
      sd = Math.sqrt(win.reduce((a, b) => a + (b - avg) ** 2, 0) / (win.length - 1));
    } else return null;
    const pctile = win.length > 12 ? win.filter((v) => v <= pe).length / win.length : null;
    return { years, avg, sd, z: sd > 0 ? (pe - avg) / sd : 0, pctile };
  }).filter(Boolean);

  return { pe, date: parseEnDate(head[2]) || head[2].trim(), periods };
}

async function fetchNdxPe() {
  const r = await fetch(WPR_NDX);
  if (!r.ok) throw new Error(`纳指 PE HTTP ${r.status}`);
  return parseNdxPe(await r.text());
}

async function runSignal(opts) {
  const [gold, dgs2, dgs1, dtb6, ffUpper] = await Promise.all([
    fetchGold(), fetchFred("DGS2"), fetchFred("DGS1"), fetchFred("DTB6"), fetchFred("DFEDTARU"),
  ]);
  const res = compute({ gold, dgs2, dgs1, dtb6, ffUpper }, opts);
  const msg = (e) => String(e && e.message || e);
  const [spot, ndx] = await Promise.allSettled([fetchSpotCny(), fetchNdxPe()]);
  if (spot.status === "fulfilled") Object.assign(res, spot.value); else res.priceError = msg(spot.reason);
  if (ndx.status === "fulfilled") res.ndx = ndx.value; else res.ndxError = msg(ndx.reason);
  return res;
}

const GoldSignal = { runSignal, compute, parseFredCsv, fetchSpotCny, parseNdxPe, fetchNdxPe, OZ_TO_G };
if (typeof globalThis !== "undefined") globalThis.GoldSignal = GoldSignal;

// ===== \u540e\u53f0\u903b\u8f91 =====
// \u540e\u53f0\uff1a\u5b9a\u65f6\u5237\u65b0\u4fe1\u53f7\uff0c\u66f4\u65b0\u5de5\u5177\u680f\u89d2\u6807\uff0c\u8bb0\u5f55\u5386\u53f2
const api = globalThis.browser ?? globalThis.chrome;
const ALARM = "gold-signal-refresh";
const DEFAULT_SETTINGS = { targetVol: 0.15, volWindow: 63, refreshHours: 24 };

async function getSettings() {
  const { settings } = await api.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

// \u52a8\u6001\u56fe\u6807\uff1a\u9ec4\u8272\u5706 + \u7eff\u8272\u8fdb\u5ea6\u73af\uff08\u4ed3\u4f4d 0\u2013100%\uff09\uff1b\u51fa\u9519\u65f6\u5916\u73af\u4e3a\u7ea2\u8272
function makeCanvas(s) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(s, s);
  const c = document.createElement("canvas"); c.width = s; c.height = s; return c;
}

function drawIcon(s, position, error) {
  const c = makeCanvas(s), g = c.getContext("2d");
  const ctr = s / 2, w = Math.max(2, s * 0.17), r = s / 2 - w / 2 - s * 0.02;
  g.clearRect(0, 0, s, s);
  // \u9ec4\u8272\u5e95
  g.beginPath(); g.arc(ctr, ctr, s / 2 - s * 0.02, 0, Math.PI * 2);
  g.fillStyle = "#F7C948"; g.fill();
  // \u8fdb\u5ea6\u73af\u8f68\u9053
  g.lineWidth = w; g.lineCap = "butt";
  g.beginPath(); g.arc(ctr, ctr, r, 0, Math.PI * 2);
  g.strokeStyle = error ? "#FF3B30" : "rgba(120, 84, 0, 0.35)"; g.stroke();
  // \u7eff\u8272\u8fdb\u5ea6
  const p = Math.max(0, Math.min(1, position || 0));
  if (!error && p > 0) {
    g.beginPath(); g.lineCap = p < 1 ? "round" : "butt";
    g.arc(ctr, ctr, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
    g.strokeStyle = "#1FB141"; g.stroke();
  }
  return g.getImageData(0, 0, s, s);
}

function setIcon(position, error) {
  try {
    api.action.setBadgeText({ text: "" });
    api.action.setIcon({ imageData: { 16: drawIcon(16, position, error), 32: drawIcon(32, position, error), 64: drawIcon(64, position, error) } });
  } catch (e) { /* \u7ed8\u5236\u5931\u8d25\u65f6\u4fdd\u7559\u9ed8\u8ba4\u56fe\u6807 */ }
}

async function refresh() {
  const settings = await getSettings();
  try {
    const res = await runSignal(settings);
    const { history = [] } = await api.storage.local.get("history");
    const prev = history.length ? history[history.length - 1] : null;
    res.changed = !!prev && Math.abs(prev.position - res.position) > 1e-9;
    res.prevPosition = prev ? prev.position : null;

    // \u540c\u4e00\u4ea4\u6613\u65e5\u53ea\u4fdd\u7559\u6700\u65b0\u4e00\u6761
    const kept = history.filter((h) => h.date !== res.date);
    kept.push(res);
    await api.storage.local.set({ latest: res, history: kept.slice(-120), lastError: null });

    const pct = Math.round(res.position * 100);
    setIcon(res.position, false);
    const price = res.cnyG ? `\u91d1\u4ef7 \u00a5${res.cnyG.toFixed(2)}/g \u00b7 ` : "";
    const ndx = res.ndx ? `\n\u7eb3\u6307100 PE ${res.ndx.pe.toFixed(1)}` +
      res.ndx.periods.map((p) => ` \u00b7 ${p.years}\u5e74\u5747\u503c ${p.avg.toFixed(1)}`).join("") : "";
    api.action.setTitle({
      title: `\u9ec4\u91d1\u5efa\u8bae\u4ed3\u4f4d ${pct}%\uff08${res.date}\uff09\n${price}\u52a8\u91cf ${res.momentum} \u00b7 \u7f8e\u8054\u50a8 ${res.fed} \u00b7 \u6ce2\u52a8\u7cfb\u6570 ${res.volCoef.toFixed(2)}${ndx}`,
    });
    return res;
  } catch (e) {
    await api.storage.local.set({ lastError: String(e && e.message || e), lastErrorAt: new Date().toISOString() });
    const { latest } = await api.storage.local.get("latest");
    setIcon(latest ? latest.position : 0, true);
    throw e;
  }
}

async function schedule() {
  const { refreshHours } = await getSettings();
  await api.alarms.clear(ALARM);
  api.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: refreshHours * 60 });
}

async function restoreIcon() {
  const { latest } = await api.storage.local.get("latest");
  setIcon(latest ? latest.position : 0, false);
}

api.runtime.onInstalled.addListener(async () => { await restoreIcon(); await schedule(); refresh().catch(() => {}); });
api.runtime.onStartup && api.runtime.onStartup.addListener(async () => { await restoreIcon(); await schedule(); refresh().catch(() => {}); });
restoreIcon().catch(() => {});
api.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) refresh().catch(() => {}); });

api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "refresh") {
    refresh().then((r) => sendResponse({ ok: true, result: r }))
      .catch((e) => sendResponse({ ok: false, error: String(e && e.message || e) }));
    return true;
  }
  if (msg && msg.type === "reschedule") {
    schedule().then(() => sendResponse({ ok: true }));
    return true;
  }
});
