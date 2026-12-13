// 把 build.mjs 算好的数据渲染成一个静态 HTML 页面（手机优先，支持深色模式）
const REPO = "https://github.com/Changhai996/GoldSignal";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const sgn = (x) => (x >= 0 ? "+" : "") + pct(x);
const r1 = (x) => Math.round(x * 10) / 10;
const ymd = (t) => new Date(t).toISOString().slice(0, 10);
const ym = (t) => new Date(t).toISOString().slice(0, 7);

function fmtBJ(iso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

// 按偏离长期均值的标准差数给估值定性（与扩展弹窗一致）
function valuation(z) {
  if (z <= -2) return ["很低", "low"];
  if (z <= -1) return ["偏低", "low"];
  if (z < 1) return ["合理", "fair"];
  if (z < 2) return ["偏高", "high"];
  return ["很高", "high"];
}

function ring(position) {
  const p = Math.max(0, Math.min(1, position || 0)), r = 34, c = 2 * Math.PI * r;
  const arc = p > 0 ? `<circle cx="44" cy="44" r="${r}" fill="none" stroke="#1FB141" stroke-width="13"
    stroke-linecap="${p < 1 ? "round" : "butt"}" stroke-dasharray="${(p * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 44 44)"/>` : "";
  return `<svg class="ring" viewBox="0 0 88 88" aria-hidden="true">
    <circle cx="44" cy="44" r="42" fill="#F7C948"/>
    <circle cx="44" cy="44" r="${r}" fill="none" stroke="rgba(120,84,0,.35)" stroke-width="13"/>${arc}</svg>`;
}

// 单系列折线图：时间横轴、一根纵轴，可选面积底色、水平参考线、末端标注；拖动/悬停显示读数
function lineChart({ pts, w = 340, h = 190, yMin, yMax, yTicks, yFmt, xTicks, refs = [], endLabel, area, tip, label, right = 40 }) {
  const m = { l: 38, r: right, t: 14, b: 26 };
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const X = (t) => m.l + ((t - t0) / (t1 - t0)) * (w - m.l - m.r);
  const Y = (v) => m.t + ((yMax - v) / (yMax - yMin)) * (h - m.t - m.b);
  const xy = pts.map((p) => [r1(X(p.t)), r1(Y(p.v))]);
  const line = "M" + xy.map((q) => q.join(",")).join("L");
  const base = r1(Y(yMin));
  const parts = [];
  for (const v of yTicks) {
    const y = r1(Y(v));
    parts.push(`<line class="${v === yMin ? "base" : "grid"}" x1="${m.l}" x2="${w - m.r}" y1="${y}" y2="${y}"/>`,
      `<text class="tick" x="${m.l - 6}" y="${y + 3.5}" text-anchor="end">${esc(yFmt(v))}</text>`);
  }
  for (const { t, text } of xTicks) {
    const x = r1(X(t));
    const anchor = x < m.l + 18 ? "start" : x > w - m.r - 18 ? "end" : "middle";
    parts.push(`<text class="tick" x="${x}" y="${h - 8}" text-anchor="${anchor}">${esc(text)}</text>`);
  }
  const labels = [];
  for (const ref of refs) {
    const y = r1(Y(ref.v)), x0 = r1(X(Math.max(t0, ref.from ?? t0)));
    parts.push(`<line class="ref" x1="${x0}" x2="${w - m.r}" y1="${y}" y2="${y}"/>`);
    labels.push({ y0: y, y, text: ref.text, cls: "reflabel" });
  }
  if (area) parts.push(`<path class="area" d="${line}L${xy[xy.length - 1][0]},${base}L${xy[0][0]},${base}Z"/>`);
  parts.push(`<path class="line" d="${line}"/>`);
  const [ex, ey] = xy[xy.length - 1];
  labels.push({ y0: ey, y: ey, text: endLabel, cls: "endlabel" });
  // 右侧标签按纵坐标排序后至少间隔 12px，被挪开的用细引线连回原位置
  labels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 12);
  const over = labels.length ? labels[labels.length - 1].y - (h - m.b) : 0;
  if (over > 0) for (const lb of labels) lb.y -= over;
  const lx = w - m.r + 9;
  for (const lb of labels) {
    if (Math.abs(lb.y - lb.y0) > 1) parts.push(`<line class="leader" x1="${w - m.r + 2}" y1="${lb.y0}" x2="${lx - 2}" y2="${r1(lb.y)}"/>`);
    parts.push(`<text class="${lb.cls}" x="${lx}" y="${r1(lb.y + 3.5)}">${esc(lb.text)}</text>`);
  }
  parts.push(`<circle class="enddot" cx="${ex}" cy="${ey}" r="4"/>`,
    `<line class="hair" x1="0" x2="0" y1="${m.t}" y2="${base}" style="display:none"/>`,
    `<circle class="hdot" r="4" style="display:none"/>`);
  const hover = { w, pts: pts.map((p, i) => [...xy[i], tip(p)]) };
  return `<figure class="chart" data-chart="${esc(JSON.stringify(hover))}">
  <svg viewBox="0 0 ${w} ${h}" role="img" tabindex="0" aria-label="${esc(label)}">${parts.join("")}</svg>
  <div class="tip" hidden><b></b><span></span></div></figure>`;
}

// 在 t0 到 t1 之间，取月份能被 step 整除的每个月初作为刻度
function monthTicks(t0, t1, step, fmt) {
  const out = [], d = new Date(t0);
  d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0);
  for (d.setUTCMonth(d.getUTCMonth() + 1); d.getTime() <= t1; d.setUTCMonth(d.getUTCMonth() + 1)) {
    if (d.getUTCMonth() % step === 0) out.push({ t: d.getTime(), text: fmt(d) });
  }
  return out;
}

function positionSection(history) {
  const pts = history.map((h) => ({ t: h.t, v: h.position, ...h }));
  const chart = lineChart({
    pts, yMin: 0, yMax: 1, yTicks: [0, 0.5, 1], yFmt: (v) => pct(v, 0), area: true,
    xTicks: monthTicks(pts[0].t, pts[pts.length - 1].t, 3, (d) => d.getUTCMonth() === 0 ? `${d.getUTCFullYear()}年` : `${d.getUTCMonth() + 1}月`),
    endLabel: pct(pts[pts.length - 1].v, 0),
    tip: (p) => [pct(p.v, 0), `${p.date} · 动量 ${p.momentum} · 美联储 ${p.fed}`],
    label: `近一年黄金规则仓位走势，最新 ${pct(pts[pts.length - 1].v, 0)}`,
  });

  // 数据表：每月最后一个交易日，以及信号（动量/美联储得分）发生变化的日子
  const monthly = [];
  for (let i = 0; i < history.length; i++) {
    if (i === history.length - 1 || ym(history[i + 1].t) !== ym(history[i].t)) monthly.push(history[i]);
  }
  const changes = history.filter((h, i) => i === 0 || h.momentum !== history[i - 1].momentum || h.fed !== history[i - 1].fed);
  const row = (h) => `<tr><td>${h.date}</td><td>${h.momentum}</td><td>${h.fed}</td><td>${h.volCoef.toFixed(2)}</td><td>${pct(h.position, 0)}</td></tr>`;
  const head = `<tr><th>日期</th><th>动量</th><th>美联储</th><th>波动系数</th><th>仓位</th></tr>`;
  return `<section class="card">
  <h2>近一年仓位走势</h2>
  <p class="note">按规则逐日回算（基准波动 15%），每天只用当天及以前的数据。手指在图上左右拖动可以看每天的数值。</p>
  ${chart}
  <details><summary>信号变化记录（${changes.length} 次）</summary>
    <table>${head}${changes.slice().reverse().map(row).join("")}</table></details>
  <details><summary>每月末数据</summary>
    <table>${head}${monthly.slice().reverse().map(row).join("")}</table></details>
</section>`;
}

function ndxSection(latest, peSeries) {
  const n = latest.ndx;
  if (!n) {
    return `<section class="card"><h2>纳斯达克 100 估值</h2>
  <p class="note">暂不可用：${esc(latest.ndxError || "未获取到数据")}。不影响黄金仓位计算。</p></section>`;
  }
  const rows = n.periods.map((p) => {
    const [text, cls] = valuation(p.z);
    const pc = p.pctile != null ? ` · ${p.years} 年分位 ${Math.round(p.pctile * 100)}%` : "";
    return `<div class="row"><span>${p.years} 年平均 PE</span><b>${p.avg.toFixed(2)}</b></div>
    <div class="detail">当前偏离 ${p.z >= 0 ? "+" : ""}${p.z.toFixed(2)}σ · <span class="pill ${cls}">${text}</span>${pc}</div>`;
  }).join("");

  let chart = "", table = "";
  if (peSeries.length > 24) {
    const vals = peSeries.map((p) => p.v).concat(n.periods.map((p) => p.avg), n.pe);
    const yMin = Math.floor(Math.min(...vals) / 10) * 10, yMax = Math.ceil(Math.max(...vals) / 10) * 10;
    const yTicks = [];
    for (let v = yMin; v <= yMax; v += 10) yTicks.push(v);
    const last = peSeries[peSeries.length - 1].t;
    const refs = n.periods.map((p) => ({
      v: p.avg, text: `${p.years}年均 ${p.avg.toFixed(1)}`,
      from: Date.UTC(new Date(last).getUTCFullYear() - p.years, new Date(last).getUTCMonth(), 1),
    }));
    chart = lineChart({
      pts: peSeries, h: 200, yMin, yMax, yTicks, yFmt: (v) => String(v), refs, right: 66,
      xTicks: monthTicks(peSeries[0].t, last, 12, (d) => String(d.getUTCFullYear()))
        .filter((x) => new Date(x.t).getUTCFullYear() % 5 === 0),
      endLabel: n.pe.toFixed(1),
      tip: (p) => [p.v.toFixed(2), `${ym(p.t)} 月度 PE`],
      label: `纳斯达克 100 近 20 年月度 PE，当前 ${n.pe.toFixed(1)}`,
    });
    table = `<details><summary>月度 PE 数据</summary><table><tr><th>月份</th><th>PE</th></tr>${
      peSeries.slice().reverse().map((p) => `<tr><td>${ym(p.t)}</td><td>${p.v.toFixed(2)}</td></tr>`).join("")}</table></details>`;
  }
  return `<section class="card">
  <h2>纳斯达克 100 估值 <small>仅参考，不影响仓位</small></h2>
  <div class="row big"><span>当前 PE</span><b>${n.pe.toFixed(2)}</b></div>
  <div class="detail">数据日期 ${esc(n.date)}</div>
  ${rows}
  ${chart}
  <p class="note">灰色横线是近 10 年、近 20 年的平均 PE（剔除首尾各 10% 异常值），各自从统计区间的起点画起。</p>
  ${table}
</section>`;
}

const SCRIPT = `
document.querySelectorAll("figure.chart").forEach(function (fig) {
  var d = JSON.parse(fig.dataset.chart), svg = fig.querySelector("svg"), tip = fig.querySelector(".tip");
  var hair = svg.querySelector(".hair"), dot = svg.querySelector(".hdot"), cur = d.pts.length - 1;
  function show(i) {
    cur = Math.max(0, Math.min(d.pts.length - 1, i));
    var p = d.pts[cur];
    hair.setAttribute("x1", p[0]); hair.setAttribute("x2", p[0]); hair.style.display = "";
    dot.setAttribute("cx", p[0]); dot.setAttribute("cy", p[1]); dot.style.display = "";
    tip.querySelector("b").textContent = p[2][0];
    tip.querySelector("span").textContent = p[2][1];
    tip.hidden = false;
    var k = svg.getBoundingClientRect().width / d.w;
    var left = p[0] * k - tip.offsetWidth / 2;
    tip.style.left = Math.max(0, Math.min(left, fig.clientWidth - tip.offsetWidth)) + "px";
  }
  function hide() { hair.style.display = dot.style.display = "none"; tip.hidden = true; }
  function at(e) {
    var r = svg.getBoundingClientRect(), x = (e.clientX - r.left) * d.w / r.width, best = 0, bd = Infinity;
    for (var i = 0; i < d.pts.length; i++) { var dx = Math.abs(d.pts[i][0] - x); if (dx < bd) { bd = dx; best = i; } }
    show(best);
  }
  svg.addEventListener("pointermove", at);
  svg.addEventListener("pointerdown", at);
  svg.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hide(); });
  svg.addEventListener("focus", function () { show(cur); });
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", function (e) {
    if (e.key === "ArrowLeft") { show(cur - 1); e.preventDefault(); }
    if (e.key === "ArrowRight") { show(cur + 1); e.preventDefault(); }
  });
});`;

const CSS = `
:root { color-scheme: light; --page:#f9f9f9; --surface:#fff; --ink:#191919; --ink2:#666; --grid:#e7e7e7; --base:#c2c2c2;
  --series:#257de0; --border:rgba(11,11,11,.10); --good:#006c10; --bad:#c0302f; --goodbg:#e3f5e5; --badbg:#fde8e8; --fairbg:#efefef; }
@media (prefers-color-scheme: dark) {
  :root { color-scheme: dark; --page:#0b0b0b; --surface:#191919; --ink:#efefef; --ink2:#9c9c9c; --grid:#303030; --base:#474747;
    --series:#338ced; --border:rgba(255,255,255,.10); --good:#53c556; --bad:#eb6263; --goodbg:#16301a; --badbg:#3a1a1a; --fairbg:#2a2a2a; }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, "PingFang SC", sans-serif;
  -webkit-text-size-adjust: 100%; }
main { max-width: 560px; margin: 0 auto; padding: max(14px, env(safe-area-inset-top)) 14px 32px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 16px; margin-bottom: 12px; }
h1 { font-size: 13px; font-weight: 600; color: var(--ink2); margin: 0 0 8px; }
h2 { font-size: 15px; margin: 0 0 8px; }
h2 small { font-weight: 400; color: var(--ink2); font-size: 12px; margin-left: 4px; }
.hero { display: flex; gap: 16px; align-items: center; }
.ring { width: 88px; height: 88px; flex: none; }
.pos { font-size: 52px; font-weight: 700; line-height: 1; }
.price { font-weight: 600; margin-top: 6px; }
.sub, .detail, .note { color: var(--ink2); font-size: 12.5px; }
.note { margin: 4px 0 8px; }
.meta { margin-top: 10px; }
.tiers { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.tile { border: 1px solid var(--border); border-radius: 12px; padding: 8px 10px; }
.tile .k { color: var(--ink2); font-size: 12px; }
.tile .v { font-size: 22px; font-weight: 600; }
.tile.on { outline: 2px solid var(--series); outline-offset: -1px; }
.row { display: flex; justify-content: space-between; align-items: baseline; margin-top: 8px; }
.row.big b { font-size: 22px; }
.pill { display: inline-block; padding: 0 7px; border-radius: 999px; font-size: 12px; background: var(--fairbg); color: var(--ink); }
.pill.low, .pill.yes { background: var(--goodbg); color: var(--good); }
.pill.high, .pill.no { background: var(--badbg); color: var(--bad); }
figure.chart { position: relative; margin: 8px 0 4px; }
figure.chart svg { display: block; width: 100%; height: auto; touch-action: pan-y; outline: none; }
figure.chart svg:focus-visible { outline: 2px solid var(--series); border-radius: 6px; }
.grid { stroke: var(--grid); stroke-width: 1; }
.base { stroke: var(--base); stroke-width: 1; }
.ref { stroke: var(--ink2); stroke-width: 1; opacity: .7; }
.tick { fill: var(--ink2); font-size: 10.5px; font-variant-numeric: tabular-nums; }
.reflabel, .endlabel { font-size: 10.5px; paint-order: stroke; stroke: var(--surface); stroke-width: 3px; stroke-linejoin: round; }
.reflabel { fill: var(--ink2); }
.endlabel { fill: var(--ink); font-weight: 600; }
.line { fill: none; stroke: var(--series); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.area { fill: var(--series); opacity: .1; }
.enddot, .hdot { fill: var(--series); stroke: var(--surface); stroke-width: 2; }
.hair { stroke: var(--ink2); stroke-width: 1; }
.leader { stroke: var(--ink2); stroke-width: 1; opacity: .6; }
.tip { position: absolute; top: -6px; pointer-events: none; background: var(--surface); border: 1px solid var(--border);
  border-radius: 8px; padding: 3px 8px; box-shadow: 0 4px 14px rgba(0,0,0,.12); white-space: nowrap; font-size: 12px; }
.tip b { margin-right: 6px; font-size: 14px; }
.tip span { color: var(--ink2); }
details { margin-top: 8px; font-size: 13px; }
summary { cursor: pointer; color: var(--series); }
table { width: 100%; border-collapse: collapse; margin-top: 6px; font-variant-numeric: tabular-nums; }
th, td { text-align: right; padding: 3px 4px; border-bottom: 1px solid var(--grid); }
th:first-child, td:first-child { text-align: left; }
th { color: var(--ink2); font-weight: 500; }
footer { color: var(--ink2); font-size: 12px; padding: 4px 4px 0; }
footer p { margin: 6px 0; }
a { color: var(--series); }
`;

export function renderPage({ generatedAt, latest: L, tiers, history, peSeries }) {
  const p = Math.round(L.position * 100);
  const score = (v) => `<span class="pill ${v >= 1 ? "yes" : v <= 0 ? "no" : ""}">${v >= 1 ? "✓ " : v <= 0 ? "✗ " : ""}${v} 分</span>`;
  const price = L.cnyG
    ? `<div class="price">金价 ¥${L.cnyG.toFixed(2)} / 克</div><div class="sub">$${L.usdOz.toFixed(1)}/oz · 汇率 ${L.usdCny.toFixed(4)}</div>`
    : `<div class="price">金价暂不可用</div><div class="sub">${esc(L.priceError || "")}</div>`;
  const desc = `黄金规则仓位 ${p}% · 纳斯达克 100 PE ${L.ndx ? L.ndx.pe.toFixed(1) : "—"}（${L.date}）`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Gold Signal · 黄金规则仓位</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:title" content="Gold Signal · 黄金规则仓位">
<meta property="og:description" content="${esc(desc)}">
<meta name="theme-color" content="#f9f9f9" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0b0b0b" media="(prefers-color-scheme: dark)">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="黄金仓位">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" href="icon-32.png">
<style>${CSS}</style>
</head>
<body>
<main>
<section class="card">
  <h1>黄金规则仓位（占黄金配置额度）</h1>
  <div class="hero">
    ${ring(L.position)}
    <div><div class="pos">${p}%</div>${price}</div>
  </div>
  <div class="sub meta">数据日期 ${L.date} · 更新于 ${fmtBJ(generatedAt)}（北京时间）</div>
</section>

<section class="card">
  <h2>不同基准波动下的仓位</h2>
  <div class="tiers">${tiers.map((t) => `<div class="tile${t.targetVol === 0.15 ? " on" : ""}">
    <div class="k">基准 ${pct(t.targetVol, 0)}</div><div class="v">${pct(t.position, 0)}</div></div>`).join("")}</div>
  <p class="note">蓝框是默认的 15%（Safari 扩展默认值）。基准波动越高，允许的仓位越大。</p>
</section>

<section class="card">
  <h2>信号</h2>
  <div class="row"><span>动量（6M + 12M vs 国债）</span>${score(L.momentum)}</div>
  <div class="detail">6M ${sgn(L.r6)} vs ${sgn(L.b6)} · 12M ${sgn(L.r12)} vs ${sgn(L.b12)}</div>
  <div class="row"><span>美联储（2Y &lt; FF 上限）</span>${score(L.fed)}</div>
  <div class="detail">2Y ${pct(L.y2, 2)} vs FF 上限 ${pct(L.ff, 2)}</div>
  <div class="row"><span>波动率系数</span><b>${L.volCoef.toFixed(2)}</b></div>
  <div class="detail">年化波动 ${pct(L.vol)} · 基准 ${pct(L.targetVol, 0)}</div>
  <p class="note">仓位 = (动量 + 美联储) ÷ 2 × 波动率系数。动量：金价近 6 个月、12 个月涨幅分别跑赢同期国债各得 0.5 分；美联储：2 年期美债收益率低于联邦基金利率上限记 1 分；波动率系数 = min(1, 基准波动 ÷ 近 63 个交易日年化波动)。</p>
</section>

${positionSection(history)}

${ndxSection(L, peSeries)}

<footer>
  <p>每个交易日北京时间早上自动更新。iPhone 上可以点 Safari 的分享按钮 →「添加到主屏幕」，像 App 一样打开。</p>
  <p>想在 Mac 的 Safari 工具栏常驻显示？安装 <a href="${REPO}">Gold Signal Safari 扩展</a>（免费开源）。</p>
  <p>数据来源：Yahoo Finance（GLD、GC=F、CNY=X）、FRED（DGS2/DGS1/DTB6/DFEDTARU）、worldperatio.com（纳指 PE，基于 QQQ 估算）。金价按 COMEX 期货 × 汇率 ÷ 31.1035 换算，非上金所报价。</p>
  <p>规则计算结果，仅供参考，不构成投资建议。</p>
</footer>
</main>
<script>${SCRIPT}</script>
</body>
</html>`;
}
