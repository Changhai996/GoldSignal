// 生成 GitHub Pages 网页（site/）：复用 extension/background.js 的取数与计算逻辑，
// 保证网页和 Safari 扩展的结果一致。用法：node web/build.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { renderPage } from "./page.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "site");
const WPR_NDX = "https://worldperatio.com/index/nasdaq-100/";
// 如实标明来源的 UA：Yahoo 会拦截不带 Cookie 的浏览器 UA，用项目自己的 UA 反而正常
const UA = "GoldSignal/1.0 (+https://github.com/Changhai996/GoldSignal)";
const TIERS = [0.10, 0.15, 0.20];
const msg = (e) => String((e && e.message) || e);

// 统一带上 UA 的 fetch；限流或服务器错误时最多重试 3 次
async function fetchUA(url, opts = {}) {
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { ...opts, headers: { "User-Agent": UA, ...(opts.headers || {}) } });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status} ${url}`);
      return r;
    } catch (e) {
      err = e;
      await new Promise((res) => setTimeout(res, 3000 * (i + 1)));
    }
  }
  throw err;
}

// 在沙箱里加载扩展后台脚本，取出其中的函数（顶层函数声明会挂到沙箱全局对象上）
function loadSignal() {
  const noop = () => {}, ev = { addListener: noop };
  const chrome = {
    runtime: { onInstalled: ev, onStartup: ev, onMessage: ev },
    alarms: { onAlarm: ev, clear: async () => {}, create: noop },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    action: { setBadgeText: noop, setIcon: noop, setTitle: noop },
  };
  const ctx = vm.createContext({ chrome, fetch: fetchUA, console, setTimeout });
  ctx.globalThis = ctx;
  const file = path.join(ROOT, "extension", "background.js");
  vm.runInContext(fs.readFileSync(file, "utf8"), ctx, { filename: file });
  return ctx;
}

// 截取 t 时刻及之前的数据（序列按时间升序）
function upTo(series, t) {
  let lo = 0, hi = series.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (series[mid].t <= t) lo = mid + 1; else hi = mid; }
  return series.slice(0, lo);
}

function parsePeSeries(html) {
  const blk = html.match(/detailPE_data\s*=\s*\[([\s\S]*?)\];/);
  if (!blk) return [];
  return [...blk[1].matchAll(/\[Date\.UTC\((\d+),\s*(\d+),\s*(\d+)\),\s*([\d.]+)\]/g)]
    .map((m) => ({ t: Date.UTC(+m[1], +m[2], +m[3]), v: parseFloat(m[4]) }));
}

async function main() {
  const S = loadSignal();
  const [gold, dgs2, dgs1, dtb6, ffUpper] = await Promise.all([
    S.fetchGold(), S.fetchFred("DGS2"), S.fetchFred("DGS1"), S.fetchFred("DTB6"), S.fetchFred("DFEDTARU"),
  ]);
  const all = { gold, dgs2, dgs1, dtb6, ffUpper };

  // 今天的结果（基准波动 15%，与扩展默认一致）及三档基准波动
  const latest = S.compute(all, { targetVol: 0.15 });
  const tiers = TIERS.map((tv) => ({ targetVol: tv, position: S.compute(all, { targetVol: tv }).position }));
  try { Object.assign(latest, await S.fetchSpotCny()); } catch (e) { latest.priceError = msg(e); }

  // 纳斯达克 100 估值：失败只影响这一栏
  let peSeries = [];
  try {
    const r = await fetchUA(WPR_NDX);
    if (!r.ok) throw new Error(`纳指 PE HTTP ${r.status}`);
    const html = await r.text();
    latest.ndx = S.parseNdxPe(html);
    peSeries = parsePeSeries(html);
  } catch (e) { latest.ndxError = msg(e); }

  // 近一年逐日回算：每个交易日只用当天及以前的数据，套同一个 compute()
  const history = [];
  const from = S.monthsBefore(gold[gold.length - 1].t, 12);
  for (let i = 0; i < gold.length; i++) {
    const t = gold[i].t;
    if (t < from) continue;
    try {
      const r = S.compute({
        gold: gold.slice(0, i + 1), dgs2: upTo(dgs2, t), dgs1: upTo(dgs1, t),
        dtb6: upTo(dtb6, t), ffUpper: upTo(ffUpper, t),
      }, { targetVol: 0.15 });
      history.push({ t, date: r.date, position: r.position, momentum: r.momentum, fed: r.fed, volCoef: r.volCoef });
    } catch { /* 回看期不够长的早期日期跳过 */ }
  }
  if (history.length < 100) throw new Error(`回算结果太少（${history.length} 天）`);

  const data = {
    generatedAt: new Date().toISOString(),
    latest: JSON.parse(JSON.stringify(latest)),
    tiers, history,
    peSeries: peSeries.filter((p) => p.t >= S.monthsBefore(Date.now(), 240)),
  };

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "data.json"), JSON.stringify(data));
  fs.writeFileSync(path.join(OUT, "index.html"), renderPage(data));
  for (const f of ["icon-180.png", "icon-32.png"]) {
    fs.copyFileSync(path.join(ROOT, "web", f), path.join(OUT, f));
  }
  console.log(`site/ 已生成：数据日期 ${latest.date}，仓位 ${(latest.position * 100).toFixed(1)}%，` +
    `回算 ${history.length} 天，纳指 PE ${latest.ndx ? latest.ndx.pe : "不可用（" + latest.ndxError + "）"}`);
}

main().catch((e) => { console.error("生成失败：", e); process.exit(1); });
