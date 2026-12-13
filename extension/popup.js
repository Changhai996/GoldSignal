const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const sgn = (x) => (x >= 0 ? "+" : "") + pct(x);

function fmtLocal(iso) {
  const d = new Date(iso), z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
}

function drawRing(position, error) {
  const c = $("ring"), g = c.getContext("2d"), s = c.width;
  const ctr = s / 2, w = s * 0.17, r = s / 2 - w / 2 - s * 0.02;
  g.clearRect(0, 0, s, s);
  g.beginPath(); g.arc(ctr, ctr, s / 2 - s * 0.02, 0, Math.PI * 2); g.fillStyle = "#F7C948"; g.fill();
  g.lineWidth = w; g.beginPath(); g.arc(ctr, ctr, r, 0, Math.PI * 2);
  g.strokeStyle = error ? "#FF3B30" : "rgba(120, 84, 0, 0.35)"; g.stroke();
  const p = Math.max(0, Math.min(1, position || 0));
  if (!error && p > 0) {
    g.beginPath(); g.lineCap = p < 1 ? "round" : "butt";
    g.arc(ctr, ctr, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
    g.strokeStyle = "#1FB141"; g.stroke();
  }
}

function scoreClass(v) { return v >= 1 ? "on" : v <= 0 ? "off" : "mid"; }

// 按偏离长期均值的标准差数给估值定性：低估绿色、高估红色
function valuation(z) {
  if (z <= -2) return ["很低", "on"];
  if (z <= -1) return ["偏低", "on"];
  if (z < 1) return ["合理", ""];
  if (z < 2) return ["偏高", "off"];
  return ["很高", "off"];
}

function renderNdx(latest) {
  const n = latest.ndx;
  if (!n) {
    $("ndxPe").textContent = "—";
    $("ndxD").textContent = latest.ndxError ? `暂不可用：${latest.ndxError}` : "点击“立即刷新”获取";
    $("ndxPeriods").innerHTML = "";
    return;
  }
  $("ndxPe").textContent = n.pe.toFixed(2);
  $("ndxPe").className = "score";
  $("ndxD").textContent = `数据日期 ${n.date}`;
  $("ndxPeriods").innerHTML = n.periods.map((p) => {
    const [label, cls] = valuation(p.z);
    const z = `${p.z >= 0 ? "+" : ""}${p.z.toFixed(2)}σ`;
    const pc = p.pctile != null ? ` · ${p.years} 年分位 ${Math.round(p.pctile * 100)}%` : "";
    return `<div class="row"><span>${p.years} 年平均 PE</span><span class="score">${p.avg.toFixed(2)}</span></div>` +
      `<div class="detail">当前偏离 ${z} · <span class="${cls}">${label}</span>${pc}</div>`;
  }).join("");
}

function render({ latest, history = [], lastError, lastErrorAt, settings }) {
  $("tv").value = String((settings && settings.targetVol) || 0.15).replace(/^0\.1$/, "0.10").replace(/^0\.2$/, "0.20");
  $("freq").value = String((settings && settings.refreshHours) || 24);
  $("err").textContent = lastError ? `\u4e0a\u6b21\u5237\u65b0\u5931\u8d25\uff1a${lastError}\uff08${lastErrorAt ? fmtLocal(lastErrorAt) : ""}\uff09` : "";
  if (!latest) { $("date").textContent = "\u5c1a\u65e0\u6570\u636e\uff0c\u70b9\u51fb\u201c\u7acb\u5373\u5237\u65b0\u201d"; return; }

  const p = Math.round(latest.position * 100);
  $("pos").textContent = `${p}%`;
  $("pos").className = "big" + (p === 0 ? " zero" : "");
  drawRing(latest.position, !!lastError);
  if (latest.cnyG) {
    $("price").textContent = `\u91d1\u4ef7 \u00a5${latest.cnyG.toFixed(2)} /\u514b`;
    $("priceD").textContent = `$${latest.usdOz.toFixed(1)}/oz \u00b7 \u6c47\u7387 ${latest.usdCny.toFixed(4)}`;
  } else {
    $("price").textContent = "\u91d1\u4ef7\u6682\u4e0d\u53ef\u7528";
    $("priceD").textContent = latest.priceError || "";
  }
  $("date").textContent = `\u6570\u636e\u65e5\u671f ${latest.date} \u00b7 \u66f4\u65b0\u4e8e ${fmtLocal(latest.computedAt)}`;
  $("change").textContent = latest.changed
    ? `\u4ed3\u4f4d\u53d8\u5316\uff1a${Math.round(latest.prevPosition * 100)}% \u2192 ${p}%` : "";

  $("mom").textContent = latest.momentum; $("mom").className = "score " + scoreClass(latest.momentum);
  $("momD").textContent = `6M ${sgn(latest.r6)} vs ${sgn(latest.b6)} \u00b7 12M ${sgn(latest.r12)} vs ${sgn(latest.b12)}`;
  $("fed").textContent = latest.fed; $("fed").className = "score " + scoreClass(latest.fed);
  $("fedD").textContent = `2Y ${pct(latest.y2, 2)} vs FF \u4e0a\u9650 ${pct(latest.ff, 2)}`;
  $("vol").textContent = latest.volCoef.toFixed(2);
  $("volD").textContent = `\u5e74\u5316\u6ce2\u52a8 ${pct(latest.vol)} \u00b7 \u57fa\u51c6 ${pct(latest.targetVol, 0)}`;

  renderNdx(latest);

  const rows = history.slice().reverse().slice(0, 30).map((h) => {
    const m = h.changed ? " \u2691" : "";
    const px = h.cnyG ? `\u00a5${h.cnyG.toFixed(0)}/g` : "";
    return `<tr><td>${h.date}${m}</td><td class="detail">${px}</td><td>${Math.round(h.position * 100)}%</td></tr>`;
  });
  $("hist").innerHTML = rows.join("");
}

async function load() {
  render(await api.storage.local.get(["latest", "history", "lastError", "lastErrorAt", "settings"]));
}

async function saveSettings() {
  const { settings = {} } = await api.storage.local.get("settings");
  settings.targetVol = parseFloat($("tv").value);
  settings.refreshHours = parseInt($("freq").value, 10);
  await api.storage.local.set({ settings });
  await api.runtime.sendMessage({ type: "reschedule" });
}

$("refresh").addEventListener("click", async () => {
  $("refresh").disabled = true; $("refresh").textContent = "\u5237\u65b0\u4e2d\u2026";
  await api.runtime.sendMessage({ type: "refresh" });
  $("refresh").disabled = false; $("refresh").textContent = "\u7acb\u5373\u5237\u65b0";
  load();
});
$("tv").addEventListener("change", async () => { await saveSettings(); $("refresh").click(); });
$("freq").addEventListener("change", saveSettings);

load();
