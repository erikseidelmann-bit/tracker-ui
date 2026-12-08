import {
  state, localDateStr, formatShortDate, getCatalog, getCatalogMap,
  getMergedDay, markConfigPending
} from "./state.js";

const CUSTOM_STORAGE_KEY = "chart_lab_custom_v1";

function loadSavedCustom() {
  try {
    const raw = JSON.parse(localStorage.getItem(CUSTOM_STORAGE_KEY) || "null");
    if (raw && typeof raw === "object") return raw;
  } catch (_) {}
  return { keyA: "hrv", keyB: "sleep_hours", keyC: "", tagKey: "", smooth: "raw", lag: 0, range: 30 };
}

function saveCustomState(obj) {
  try {
    localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(obj));
  } catch (_) {}
}

let clCustom = loadSavedCustom();
let clKeyA = clCustom.keyA || "hrv";
let clKeyB = clCustom.keyB || "";
let clKeyC = clCustom.keyC || "";
let clTagKey = clCustom.tagKey || "";
let clRange = [14, 30, 90, 0].includes(Number(clCustom.range)) ? Number(clCustom.range) : 30;
let clSmooth = ["raw", "avg_7", "ema_14"].includes(clCustom.smooth) ? clCustom.smooth : "raw";
let clLag = Number.isFinite(Number(clCustom.lag)) ? Math.max(-2, Math.min(3, Number(clCustom.lag))) : 0;
let clPresetId = "";
let clUserTouched = false;
let clScrubIdx = null;
let clLastRender = null;

function syncToCustomMode() {
  clUserTouched = true;
  clPresetId = "custom";
  clCustom = {
    keyA: clKeyA,
    keyB: clKeyB,
    keyC: clKeyC,
    tagKey: clTagKey,
    smooth: clSmooth,
    lag: clLag,
    range: clRange,
  };
  saveCustomState(clCustom);
}

function getAiGoalPresets(catMap) {
  const raw = state.insightsData && state.insightsData.goal_chart_presets && Array.isArray(state.insightsData.goal_chart_presets.presets)
    ? state.insightsData.goal_chart_presets.presets
    : [];
  return raw
    .filter((p) => p && p.keyA && catMap[p.keyA])
    .map((p, idx) => ({
      id: p.id || `ai_goal_${idx + 1}`,
      name: p.name || `Goal ${idx + 1}`,
      goal: p.goal || "",
      reason: p.reason || "",
      aiGoal: true,
      keyA: p.keyA,
      keyB: p.keyB && catMap[p.keyB] ? p.keyB : "",
      keyC: p.keyC && catMap[p.keyC] ? p.keyC : "",
      tagKey: p.tagKey && catMap[p.tagKey] ? p.tagKey : "",
      smooth: ["raw", "avg_7", "ema_14"].includes(p.smooth) ? p.smooth : "raw",
      lag: Number.isFinite(Number(p.lag)) ? Math.max(-2, Math.min(3, Number(p.lag))) : 0,
      range: [14, 30, 90, 0].includes(Number(p.range)) ? Number(p.range) : 30,
    }));
}

function getAllPresets(catMap) {
  const aiPresets = getAiGoalPresets(catMap);
  const saved = Array.isArray(state.chartPresets) ? state.chartPresets : [];
  return [...aiPresets, ...saved];
}

function applyPresetObj(p, catMap) {
  if (!p) return;
  clPresetId = p.id || "custom";
  if (p.keyA && catMap[p.keyA]) clKeyA = p.keyA;
  clKeyB = p.keyB && catMap[p.keyB] ? p.keyB : "";
  clKeyC = p.keyC && catMap[p.keyC] ? p.keyC : "";
  clTagKey = p.tagKey && catMap[p.tagKey] ? p.tagKey : "";
  clSmooth = ["raw", "avg_7", "ema_14"].includes(p.smooth) ? p.smooth : "raw";
  clLag = Number.isFinite(Number(p.lag)) ? Math.max(-2, Math.min(3, Number(p.lag))) : 0;
  clRange = [14, 30, 90, 0].includes(Number(p.range)) ? Number(p.range) : 30;
  clScrubIdx = null;
}

function ensureInit(catalog, catMap) {
  const allPresets = getAllPresets(catMap);
  if (!clUserTouched) {
    if (allPresets.length && !allPresets.some((p) => p.id === clPresetId)) {
      applyPresetObj(allPresets[0], catMap);
    } else if (!clPresetId) {
      clPresetId = "custom";
    }
  }
  if (catalog.length && !catMap[clKeyA]) {
    clKeyA = (catMap.hrv && "hrv") || catalog[0].key;
  }
  if (clKeyB && !catMap[clKeyB]) clKeyB = "";
  if (clKeyC && !catMap[clKeyC]) clKeyC = "";
  if (clTagKey && !catMap[clTagKey]) clTagKey = "";
}

export function openInChartLab(keyA, keyB, transform = "lag_0") {
  const catMap = getCatalogMap();
  if (keyA && catMap[keyA]) clKeyA = keyA;
  clKeyB = keyB && catMap[keyB] ? keyB : "";
  clKeyC = "";
  clTagKey = "";
  clRange = 90;
  if (String(transform).startsWith("roll_")) {
    clSmooth = Number(String(transform).split("_")[1]) >= 14 ? "ema_14" : "avg_7";
    clLag = 0;
  } else if (String(transform).startsWith("lag_")) {
    clSmooth = "raw";
    clLag = Math.max(-2, Math.min(3, Number(String(transform).split("_")[1]) || 0));
  } else {
    clSmooth = "raw";
    clLag = 0;
  }
  clScrubIdx = null;
  syncToCustomMode();
}

function getDateList(rangeDays) {
  const today = localDateStr(0);
  const daysArr = (state.dashboardData && state.dashboardData.days) || [];
  let totalSpan = rangeDays > 0 ? rangeDays : 90;
  if (rangeDays === 0 && daysArr.length) {
    const first = daysArr[0].date;
    const [fy, fm, fd] = first.split("-").map(Number);
    const [ty, tm, td] = today.split("-").map(Number);
    const diff = Math.round((new Date(ty, tm - 1, td) - new Date(fy, fm - 1, fd)) / 86400000) + 1;
    totalSpan = Math.max(14, Math.min(365, diff));
  }
  const pad = 21;
  const count = totalSpan + pad;
  const [y, m, d] = today.split("-").map(Number);
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(y, m - 1, d - i);
    const ds = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    out.push({ date: ds, data: getMergedDay(ds) });
  }
  return { full: out, viewLen: totalSpan };
}

function smoothSeries(raw, mode) {
  if (mode === "raw") return raw.slice();
  if (mode === "avg_7") {
    return raw.map((_, i) => {
      const vals = [];
      for (let j = Math.max(0, i - 6); j <= i; j++) {
        if (raw[j] !== null) vals.push(raw[j]);
      }
      return vals.length >= 2 ? vals.reduce((a, b) => a + b, 0) / vals.length : raw[i];
    });
  }
  const out = [];
  let ema = null, lastIdx = -999;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    if (v !== null) {
      if (ema === null) {
        ema = v;
      } else {
        const dt = Math.max(1, i - lastIdx);
        const alpha = 1 - Math.exp(-dt / 7.5);
        ema = ema + alpha * (v - ema);
      }
      lastIdx = i;
      out.push(ema);
    } else if (ema !== null && (i - lastIdx) <= 5) {
      out.push(ema);
    } else {
      out.push(null);
    }
  }
  return out;
}

function shiftSeries(arr, lag) {
  if (!lag) return arr.slice();
  return arr.map((_, i) => {
    const src = i - lag;
    return src >= 0 && src < arr.length ? arr[src] : null;
  });
}

function computePearson(a, b) {
  const xs = [], ys = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== null && b[i] !== null && Number.isFinite(a[i]) && Number.isFinite(b[i])) {
      xs.push(a[i]); ys.push(b[i]);
    }
  }
  const n = xs.length;
  if (n < 5) return null;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const vx = xs[i] - mx, vy = ys[i] - my;
    num += vx * vy; dx += vx * vx; dy += vy * vy;
  }
  if (dx <= 1e-12 || dy <= 1e-12) return null;
  return { r: num / Math.sqrt(dx * dy), n };
}

function fmtShortNum(val, unit = "") {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  const abs = Math.abs(val);
  let s;
  if (abs >= 10000) s = `${(val / 1000).toFixed(1)}k`;
  else if (abs >= 100) s = String(Math.round(val));
  else if (Number.isInteger(val)) s = String(val);
  else s = String(Math.round(val * 10) / 10);
  return unit ? `${s}${unit === "%" || unit === "°C" || unit === "h" || unit === "m" || unit === "g" || unit === "L" ? unit : " " + unit}` : s;
}

function buildGroupedOptions(catalog, selectedKey, includeNoneLabel = "") {
  const groups = [
    ["derived", "★ Derived & Goal Metrics"],
    ["activity", "🏃 Activity"],
    ["sleep", "🌙 Sleep"],
    ["food_drink", "🥗 Food & Drink"],
    ["vitals", "❤️ Recovery & Vitals"],
    ["mind_env", "☀️ Mood & Env"],
    ["habits", "🏷️ Habits & Tags"],
  ];
  let html = includeNoneLabel ? `<option value="" ${!selectedKey ? "selected" : ""}>${includeNoneLabel}</option>` : "";
  groups.forEach(([gk, glbl]) => {
    const items = catalog.filter((c) => gk === "derived" ? Boolean(c.is_derived) : (!c.is_derived && c.category === gk));
    if (!items.length) return;
    html += `<optgroup label="${glbl}">` + items.map((c) =>
      `<option value="${c.key}" ${c.key === selectedKey ? "selected" : ""}>${c.label}${c.unit ? ` (${c.unit})` : ""}</option>`
    ).join("") + `</optgroup>`;
  });
  return html;
}

function buildSeriesPaths(vals, xOf, yFn, color, dashedDefault = false) {
  const pts = [];
  vals.forEach((v, i) => { if (v !== null && Number.isFinite(v)) pts.push({ i, v, x: xOf(i), y: yFn(v) }); });
  if (!pts.length) return "";
  let svg = "";
  for (let k = 1; k < pts.length; k++) {
    const prev = pts[k - 1], cur = pts[k];
    const gap = cur.i - prev.i;
    if (gap <= 14) {
      const dash = (dashedDefault || gap > 1) ? ` stroke-dasharray="${gap > 1 ? "3,3" : "5,3"}"` : "";
      const op = gap > 1 ? "0.65" : "0.95";
      svg += `<line x1="${prev.x.toFixed(1)}" y1="${prev.y.toFixed(1)}" x2="${cur.x.toFixed(1)}" y2="${cur.y.toFixed(1)}" stroke="${color}" stroke-width="${dashedDefault ? "1.5" : "2"}" stroke-opacity="${op}"${dash} />`;
    }
  }
  if (pts.length <= 28 || clSmooth === "raw") {
    const r = pts.length <= 18 ? 3.1 : (pts.length <= 35 ? 2.1 : 1.5);
    svg += pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="${color}" />`).join("");
  }
  return svg;
}

function buildReadoutHtml(idx) {
  if (!clLastRender) return "";
  const { dates, viewA, viewB, viewC, tagArr, itemA, itemB, itemC, itemTag } = clLastRender;
  const i = Math.max(0, Math.min(dates.length - 1, idx));
  const parts = [];
  if (itemA) parts.push(`<span class="cl-rd-item"><i style="background:#38bdf8;"></i>${itemA.label}: <b>${fmtShortNum(viewA[i], itemA.unit)}</b></span>`);
  if (itemB) parts.push(`<span class="cl-rd-item"><i style="background:#22c55e;"></i>${itemB.label}: <b>${fmtShortNum(viewB[i], itemB.unit)}</b></span>`);
  if (itemC) parts.push(`<span class="cl-rd-item"><i style="background:#f59e0b;"></i>${itemC.label}: <b>${fmtShortNum(viewC[i], itemC.unit)}</b></span>`);
  if (itemTag) parts.push(`<span class="cl-rd-item"><i style="background:#f472b6;"></i>${itemTag.label}: <b>${tagArr[i] ? "Yes" : "No"}</b></span>`);
  return `<div class="cl-rd-date">${formatShortDate(dates[i])}</div><div class="cl-rd-vals">${parts.join("")}</div>`;
}

export function renderChartLabCard() {
  const catalog = getCatalog();
  if (!catalog.length) {
    return `<div class="w2-card"><div class="empty-hint">Sync with GitHub to load metrics into Chart Lab.</div></div>`;
  }
  const catMap = getCatalogMap();
  ensureInit(catalog, catMap);

  const itemA = catMap[clKeyA] || null;
  const itemB = clKeyB ? catMap[clKeyB] : null;
  const itemC = clKeyC ? catMap[clKeyC] : null;
  const itemTag = clTagKey ? catMap[clTagKey] : null;

  const { full, viewLen } = getDateList(clRange);
  const extract = (key) => full.map((w) => {
    if (!key) return null;
    const raw = w.data.v[key];
    return (raw === undefined || raw === null || raw === "") ? null : Number(raw);
  });

  const rawA = extract(clKeyA);
  const rawB = extract(clKeyB);
  const rawC = extract(clKeyC);
  const rawTag = extract(clTagKey);

  const smA = shiftSeries(smoothSeries(rawA, clSmooth), clLag);
  const smB = smoothSeries(rawB, clSmooth);
  const smC = smoothSeries(rawC, clSmooth);

  const viewSeq = full.slice(-viewLen);
  const dates = viewSeq.map((w) => w.date);
  const viewA = smA.slice(-viewLen);
  const viewB = smB.slice(-viewLen);
  const viewC = smC.slice(-viewLen);
  const tagArr = rawTag.slice(-viewLen).map((v) => v !== null && v >= 1);

  const corr = itemB ? computePearson(viewA, viewB) : null;
  const numA = viewA.filter((v) => v !== null);
  const numB = viewB.filter((v) => v !== null);
  const numC = viewC.filter((v) => v !== null);

  let tagSplitTxt = "";
  if (itemTag && itemA) {
    const onVals = [], offVals = [];
    viewA.forEach((v, i) => { if (v !== null) (tagArr[i] ? onVals : offVals).push(v); });
    if (onVals.length >= 1 && offVals.length >= 1) {
      const mOn = onVals.reduce((a, b) => a + b, 0) / onVals.length;
      const mOff = offVals.reduce((a, b) => a + b, 0) / offVals.length;
      tagSplitTxt = `🏷️ <b>${itemTag.label}</b> days: ${itemA.label} avg <b>${fmtShortNum(mOn, itemA.unit)}</b> (n=${onVals.length}) vs <b>${fmtShortNum(mOff, itemA.unit)}</b> (n=${offVals.length})`;
    }
  }

  const W = 360, H = 176, padL = 38, padR = itemB ? 38 : 14, padT = 14, padB = 22;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const xOf = (i) => padL + (dates.length > 1 ? (i / (dates.length - 1)) * plotW : plotW / 2);

  const makeScale = (nums) => {
    if (!nums.length) return null;
    let mn = Math.min(...nums), mx = Math.max(...nums);
    const span = mx - mn;
    const pad = span > 1e-6 ? span * 0.14 : Math.max(Math.abs(mx) * 0.15, 1);
    mn -= pad; mx += pad;
    return { mn, mx, mid: (mn + mx) / 2, y: (v) => padT + (1 - (v - mn) / (mx - mn)) * plotH };
  };

  const scA = makeScale(numA);
  const scB = makeScale(numB);
  const scC = makeScale(numC);

  const activeIdx = clScrubIdx !== null ? Math.max(0, Math.min(dates.length - 1, clScrubIdx)) : dates.length - 1;
  clLastRender = { dates, viewA, viewB, viewC, tagArr, itemA, itemB, itemC, itemTag, xOf, padL, plotW, W };

  let chartSvg = `<div class="empty-hint" style="padding:28px 0; text-align:center;">No logged data for ${itemA ? itemA.label : "selected metric"} in this window yet.</div>`;
  if (scA || scB || scC) {
    let grid = `
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(148,163,184,0.16)" stroke-width="0.8" />
      <line x1="${padL}" y1="${padT + plotH / 2}" x2="${W - padR}" y2="${padT + plotH / 2}" stroke="rgba(148,163,184,0.12)" stroke-width="0.8" stroke-dasharray="3,3" />
      <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(148,163,184,0.28)" stroke-width="0.9" />
    `;
    if (scA && scA.mn < 0 && scA.mx > 0) {
      const zy = scA.y(0).toFixed(1);
      grid += `<line x1="${padL}" y1="${zy}" x2="${W - padR}" y2="${zy}" stroke="rgba(56,189,248,0.45)" stroke-width="1" stroke-dasharray="4,3" />`;
    } else if (scB && scB.mn < 0 && scB.mx > 0) {
      const zy = scB.y(0).toFixed(1);
      grid += `<line x1="${padL}" y1="${zy}" x2="${W - padR}" y2="${zy}" stroke="rgba(34,197,94,0.45)" stroke-width="1" stroke-dasharray="4,3" />`;
    }

    const tagTicks = itemTag ? tagArr.map((on, i) => on
      ? `<line x1="${xOf(i).toFixed(1)}" y1="${padT}" x2="${xOf(i).toFixed(1)}" y2="${padT + plotH}" stroke="rgba(244,114,182,0.48)" stroke-width="1.2" stroke-dasharray="2,2" />
         <circle cx="${xOf(i).toFixed(1)}" cy="${(padT + 3).toFixed(1)}" r="2.6" fill="#f472b6" />`
      : ""
    ).join("") : "";

    const axisA = scA ? `
      <text x="${padL - 5}" y="${padT + 4}" text-anchor="end" fill="#38bdf8" font-size="8.5">${fmtShortNum(scA.mx)}</text>
      <text x="${padL - 5}" y="${padT + plotH / 2 + 3}" text-anchor="end" fill="#38bdf8" font-size="8" opacity="0.7">${fmtShortNum(scA.mid)}</text>
      <text x="${padL - 5}" y="${padT + plotH + 2}" text-anchor="end" fill="#38bdf8" font-size="8.5">${fmtShortNum(scA.mn)}</text>
    ` : "";

    const axisB = scB ? `
      <text x="${W - padR + 5}" y="${padT + 4}" text-anchor="start" fill="#22c55e" font-size="8.5">${fmtShortNum(scB.mx)}</text>
      <text x="${W - padR + 5}" y="${padT + plotH / 2 + 3}" text-anchor="start" fill="#22c55e" font-size="8" opacity="0.7">${fmtShortNum(scB.mid)}</text>
      <text x="${W - padR + 5}" y="${padT + plotH + 2}" text-anchor="start" fill="#22c55e" font-size="8.5">${fmtShortNum(scB.mn)}</text>
    ` : "";

    const midDate = dates[Math.floor(dates.length / 2)];
    const curX = xOf(activeIdx).toFixed(1);

    chartSvg = `
      <svg class="line-svg cl-svg" id="clSvg" viewBox="0 0 ${W} ${H}">
        ${grid}
        ${tagTicks}
        ${scC ? buildSeriesPaths(viewC, xOf, scC.y, "#f59e0b", true) : ""}
        ${scB ? buildSeriesPaths(viewB, xOf, scB.y, "#22c55e", false) : ""}
        ${scA ? buildSeriesPaths(viewA, xOf, scA.y, "#38bdf8", false) : ""}
        <line id="clCursorLine" x1="${curX}" y1="${padT}" x2="${curX}" y2="${padT + plotH}" stroke="rgba(248,250,252,0.45)" stroke-width="1" />
        ${axisA}
        ${axisB}
        <text x="${padL}" y="${H - 5}" text-anchor="start" fill="#94a3b8" font-size="8.5">${formatShortDate(dates[0])}</text>
        <text x="${(padL + plotW / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle" fill="#94a3b8" font-size="8.5">${formatShortDate(midDate)}</text>
        <text x="${W - padR}" y="${H - 5}" text-anchor="end" fill="#94a3b8" font-size="8.5">${formatShortDate(dates[dates.length - 1])}</text>
      </svg>
    `;
  }

  const aiPresets = getAiGoalPresets(catMap);
  const savedPresets = Array.isArray(state.chartPresets) ? state.chartPresets : [];
  const allPresets = [...aiPresets, ...savedPresets];
  const activePreset = allPresets.find((p) => p.id === clPresetId) || null;

  const aiPillsHtml = aiPresets.map((p) => `
    <div class="cl-preset-wrap">
      <button class="cl-preset-btn cl-preset-ai ${clPresetId === p.id ? "active" : ""}" data-cl-preset="${p.id}" title="Auto-generated from your Log tab Goals">✨ ${p.name}</button>
    </div>
  `).join("");

  const customPillHtml = `
    <div class="cl-preset-wrap">
      <button class="cl-preset-btn cl-preset-custom ${clPresetId === "custom" ? "active" : ""}" id="clCustomPillBtn" title="Freeform scratchpad — pick any metrics below">🎛️ Custom</button>
    </div>
  `;

  const savedPillsHtml = savedPresets.map((p) => `
    <div class="cl-preset-wrap">
      <button class="cl-preset-btn ${clPresetId === p.id ? "active" : ""}" data-cl-preset="${p.id}" title="Saved custom preset">${p.name}</button>
      <button class="cl-preset-del" data-cl-del-preset="${p.id}" title="Delete preset">×</button>
    </div>
  `).join("");

  let contextNote = "";
  if (clPresetId === "custom") {
    contextNote = `<div class="cl-goal-note muted">🎛️ <b>Custom View</b> — pick any combination of metrics, tags, smoothing, or lag below. Your Custom setup is remembered automatically, or tap <b>+ Save View</b> to pin it as a named pill.</div>`;
  } else if (activePreset && activePreset.aiGoal && (activePreset.goal || activePreset.reason)) {
    contextNote = `<div class="cl-goal-note">🎯 <b>${activePreset.goal || activePreset.name}</b>${activePreset.reason ? ` — ${activePreset.reason}` : ""}</div>`;
  } else if (!aiPresets.length) {
    contextNote = `<div class="cl-goal-note muted">Set plain-text <b>Goals</b> on the Log tab and sync to auto-generate AI Goal Views here, or use <b>🎛️ Custom</b> to plot anything.</div>`;
  }

  const tagOptions = `<option value="" ${!clTagKey ? "selected" : ""}>Tag overlay: None</option>` +
    catalog.filter((c) => c.is_binary || c.category === "habits").map((c) =>
      `<option value="${c.key}" ${c.key === clTagKey ? "selected" : ""}>🏷️ ${c.label}</option>`
    ).join("");

  const lagOptions = [[-2, "Lag -2d"], [-1, "Lag -1d"], [0, "Lag 0d"], [1, "A leads +1d"], [2, "A leads +2d"], [3, "A leads +3d"]]
    .map(([v, l]) => `<option value="${v}" ${v === clLag ? "selected" : ""}>${l}</option>`).join("");

  const rPill = corr
    ? `<span class="streak-pill ${Math.abs(corr.r) >= 0.3 && corr.n >= 7 ? "period" : ""}">r = ${corr.r >= 0 ? "+" : ""}${corr.r.toFixed(2)} (n=${corr.n})</span>`
    : `<span class="streak-pill">${itemB ? "r = — (need 5d)" : "Single series"}</span>`;

  return `
    <div class="w2-card" id="chartLabCard">
      <div class="w2-head">
        <div>
          <div class="w2-title">📈 Chart Lab</div>
          <div class="w2-sub">Dynamic AI Goal Views + custom 3-metric overlays</div>
        </div>
        ${rPill}
      </div>

      <div class="cl-presets-row">
        ${aiPillsHtml}
        ${customPillHtml}
        ${savedPillsHtml}
        <button class="cl-preset-btn cl-save-preset" id="clSavePresetBtn">+ Save View</button>
      </div>
      ${contextNote}

      <div class="cl-pickers">
        <label class="cl-pick-box cl-a">
          <span>Series A (Left)</span>
          <select class="layout-select" id="clSelA">${buildGroupedOptions(catalog, clKeyA)}</select>
        </label>
        <label class="cl-pick-box cl-b">
          <span>Series B (Right)</span>
          <select class="layout-select" id="clSelB">${buildGroupedOptions(catalog, clKeyB, "None")}</select>
        </label>
        <label class="cl-pick-box cl-c">
          <span>Series C (Overlay)</span>
          <select class="layout-select" id="clSelC">${buildGroupedOptions(catalog, clKeyC, "None")}</select>
        </label>
        <label class="cl-pick-box cl-tag">
          <span>Event Markers</span>
          <select class="layout-select" id="clSelTag">${tagOptions}</select>
        </label>
      </div>

      <div class="cl-ctrl-bar">
        <div class="range-toggle">
          ${[[14, "14D"], [30, "30D"], [90, "90D"], [0, "All"]].map(([v, l]) =>
            `<button class="range-btn ${clRange === v ? "active" : ""}" data-cl-range="${v}">${l}</button>`
          ).join("")}
        </div>
        <div class="range-toggle">
          ${[["raw", "Raw"], ["avg_7", "7D"], ["ema_14", "14D EMA"]].map(([v, l]) =>
            `<button class="range-btn ${clSmooth === v ? "active" : ""}" data-cl-smooth="${v}">${l}</button>`
          ).join("")}
        </div>
        <select class="layout-select cl-lag-sel" id="clLagSel" title="Shift Series A relative to Series B">${lagOptions}</select>
      </div>

      <div class="cl-chart-wrap">${chartSvg}</div>

      <div class="cl-scrub-wrap">
        <input type="range" id="clScrubSlider" min="0" max="${Math.max(0, dates.length - 1)}" value="${activeIdx}" />
        <div class="cl-readout" id="clReadout">${buildReadoutHtml(activeIdx)}</div>
      </div>

      ${tagSplitTxt ? `<div class="cl-tag-split">${tagSplitTxt}</div>` : ""}
    </div>
  `;
}

export function bindChartLabHandlers(container, rerender) {
  const catMap = getCatalogMap();
  const selA = container.querySelector("#clSelA");
  const selB = container.querySelector("#clSelB");
  const selC = container.querySelector("#clSelC");
  const selTag = container.querySelector("#clSelTag");
  const selLag = container.querySelector("#clLagSel");

  if (selA) selA.onchange = (e) => { clKeyA = e.target.value; clScrubIdx = null; syncToCustomMode(); rerender(); };
  if (selB) selB.onchange = (e) => { clKeyB = e.target.value; clScrubIdx = null; syncToCustomMode(); rerender(); };
  if (selC) selC.onchange = (e) => { clKeyC = e.target.value; clScrubIdx = null; syncToCustomMode(); rerender(); };
  if (selTag) selTag.onchange = (e) => { clTagKey = e.target.value; syncToCustomMode(); rerender(); };
  if (selLag) selLag.onchange = (e) => { clLag = Number(e.target.value); syncToCustomMode(); rerender(); };

  container.querySelectorAll("[data-cl-range]").forEach((b) => {
    b.onclick = () => { clRange = Number(b.dataset.clRange); clScrubIdx = null; syncToCustomMode(); rerender(); };
  });
  container.querySelectorAll("[data-cl-smooth]").forEach((b) => {
    b.onclick = () => { clSmooth = b.dataset.clSmooth; syncToCustomMode(); rerender(); };
  });

  const customBtn = container.querySelector("#clCustomPillBtn");
  if (customBtn) {
    customBtn.onclick = () => {
      clUserTouched = true;
      applyPresetObj({ ...clCustom, id: "custom" }, catMap);
      rerender();
    };
  }

  const presets = getAllPresets(catMap);
  container.querySelectorAll("[data-cl-preset]").forEach((b) => {
    b.onclick = () => {
      const found = presets.find((p) => p.id === b.dataset.clPreset);
      if (found) { clUserTouched = true; applyPresetObj(found, catMap); rerender(); }
    };
  });

  container.querySelectorAll("[data-cl-del-preset]").forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const id = b.dataset.clDelPreset;
      state.chartPresets = (state.chartPresets || []).filter((p) => p.id !== id);
      if (clPresetId === id) clPresetId = "custom";
      markConfigPending();
      rerender();
    };
  });

  const saveBtn = container.querySelector("#clSavePresetBtn");
  if (saveBtn) {
    saveBtn.onclick = () => {
      const name = window.prompt("Name this Chart Lab preset (e.g. Cut Progress, Sleep vs Mood):");
      if (!name || !name.trim()) return;
      const id = `cp_${Date.now()}`;
      if (!Array.isArray(state.chartPresets)) state.chartPresets = [];
      state.chartPresets.push({
        id, name: name.trim().slice(0, 36),
        keyA: clKeyA, keyB: clKeyB, keyC: clKeyC, tagKey: clTagKey,
        smooth: clSmooth, lag: clLag, range: clRange,
      });
      clUserTouched = true;
      clPresetId = id;
      markConfigPending();
      rerender();
    };
  }

  const slider = container.querySelector("#clScrubSlider");
  const updateScrub = (idx) => {
    clScrubIdx = idx;
    if (slider) slider.value = String(idx);
    const rd = container.querySelector("#clReadout");
    if (rd) rd.innerHTML = buildReadoutHtml(idx);
    const cur = container.querySelector("#clCursorLine");
    if (cur && clLastRender) {
      const x = clLastRender.xOf(idx).toFixed(1);
      cur.setAttribute("x1", x);
      cur.setAttribute("x2", x);
    }
  };
  if (slider) {
    slider.oninput = (e) => updateScrub(Number(e.target.value));
  }
  const svg = container.querySelector("#clSvg");
  if (svg && clLastRender) {
    svg.onclick = (e) => {
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const svgX = ((e.clientX - rect.left) / rect.width) * clLastRender.W;
      const frac = Math.max(0, Math.min(1, (svgX - clLastRender.padL) / Math.max(1, clLastRender.plotW)));
      const idx = Math.round(frac * Math.max(0, clLastRender.dates.length - 1));
      updateScrub(idx);
    };
  }
}
