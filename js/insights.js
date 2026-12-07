import {
  state, appView, localDateStr, formatShortDate, formatRelativeTime,
  getCatalog, getCatalogMap, getMergedDay, setCurrentDate,
  dismissInsight, restoreInsight, isInsightDismissed, evaluateItemForDay, getBaselineStats
} from "./state.js";

let recapRange = "7d";          // "7d" | "30d"
let corrTab = "active";         // "active" | "dismissed"
let corrFilter = "all";         // "all" | "consistency" | "lagged" | "same_day"
let dowMetric = "steps";

// #29 Dual-Metric Overlay Sandbox state
let sbKeyA = "alcohol";
let sbKeyB = "hrv";
let sbRange = 90;               // 30 | 90
let sbTransform = "lag_1";      // "lag_0" | "lag_1" | "lag_2" | "lag_3" | "roll_7" | "roll_14" | "roll_21"

// #31 90-Day Contribution Pixel Grid state
let pixelMetric = "goal_score";

function shiftDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function getSeries(endDateStr, count) {
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const ds = shiftDate(endDateStr, -i);
    const [y, m, d] = ds.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    out.push({ date: ds, dowMon: (dt.getDay() + 6) % 7, dayNum: d, data: getMergedDay(ds) });
  }
  return out;
}

function fmtVal(val, unit = "") {
  if (val === null || val === undefined || isNaN(Number(val))) return "—";
  const n = Number(val);
  if (unit === "" && Math.abs(n) >= 1000) return Math.round(n).toLocaleString();
  const s = Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
  if (["h", "m", "%", "°C", "/10", "L", "g"].includes(unit)) return `${s}${unit}`;
  return `${s}${unit ? " " + unit : ""}`;
}

function computeSpearmanJS(xs, ys) {
  const pairs = [];
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
    if (xs[i] !== null && ys[i] !== null && !isNaN(xs[i]) && !isNaN(ys[i])) {
      pairs.push([Number(xs[i]), Number(ys[i])]);
    }
  }
  const n = pairs.length;
  if (n < 6) return null;
  const rank = (arr) => {
    const sorted = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const res = new Array(arr.length);
    for (let i = 0; i < sorted.length;) {
      let j = i;
      while (j + 1 < sorted.length && sorted[j + 1].v === sorted[i].v) j++;
      const avgR = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) res[sorted[k].i] = avgR;
      i = j + 1;
    }
    return res;
  };
  const rx = rank(pairs.map((p) => p[0]));
  const ry = rank(pairs.map((p) => p[1]));
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = rx[i] - mx, b = ry[i] - my;
    num += a * b; dx += a * a; dy += b * b;
  }
  if (dx <= 1e-9 || dy <= 1e-9) return null;
  return { r: num / Math.sqrt(dx * dy), n };
}

/* --- Section 1: Weekly / Monthly Recap (#40 + #33) --- */
function renderRecapCard(ins) {
  const rec = ins.recaps && ins.recaps[recapRange];
  if (!rec) return "";

  const wo = rec.workouts || {};
  const hrs = Math.floor((wo.total_mins || 0) / 60);
  const mins = (wo.total_mins || 0) % 60;
  const durTxt = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  const citiesTxt = rec.cities && rec.cities.length ? rec.cities.join(", ") : "—";

  const hitDelta = (rec.goal_hit_pct !== null && rec.prior_goal_hit_pct !== null)
    ? rec.goal_hit_pct - rec.prior_goal_hit_pct
    : null;

  const statTiles = (rec.stats || []).slice(0, 6).map((s) => {
    let deltaHtml = `<span class="ins-delta">—</span>`;
    if (s.pct_change !== null) {
      const cls = s.favorable === true ? "delta-good" : (s.favorable === false ? "delta-warn" : "");
      deltaHtml = `<span class="delta-pill ${cls}" style="margin:0;">${s.pct_change > 0 ? "+" : ""}${s.pct_change}%</span>`;
    }
    return `
      <div class="ins-stat-tile">
        <div class="density-k">${s.label}</div>
        <div class="ins-stat-v">${fmtVal(s.current, s.unit)}</div>
        <div>${deltaHtml}</div>
      </div>
    `;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">📋 ${recapRange === "7d" ? "Weekly" : "Monthly"} Recap</div>
          <div class="w2-sub">${formatShortDate(rec.start_date)} – ${formatShortDate(rec.end_date)} vs. prior ${recapRange.toUpperCase()}</div>
        </div>
        <div class="range-toggle">
          <button class="range-btn ${recapRange === "7d" ? "active" : ""}" data-recap-range="7d">7D</button>
          <button class="range-btn ${recapRange === "30d" ? "active" : ""}" data-recap-range="30d">30D</button>
        </div>
      </div>
      <div class="ins-recap-bar">
        <span>🎯 Goals: <b>${rec.goal_hit_pct ?? "—"}%</b>${hitDelta !== null ? ` (${hitDelta >= 0 ? "+" : ""}${hitDelta}%)` : ""}</span>
        <span>🏅 <b>${wo.count || 0}</b> workouts (${durTxt}${wo.total_km ? ` · ${wo.total_km}km` : ""})</span>
      </div>
      <div class="ins-stat-grid">${statTiles}</div>
      ${rec.biggest_win ? `<div class="ins-callout win">🏆 <b>Win:</b> ${rec.biggest_win}</div>` : ""}
      ${rec.biggest_drop ? `<div class="ins-callout drop">📉 <b>Dip:</b> ${rec.biggest_drop}</div>` : ""}
      <div class="line-legend" style="margin-top:8px;">
        <span>📍 Cities: ${citiesTxt}</span>
        <span>Updated ${formatRelativeTime(ins.generated_at)}</span>
      </div>
    </div>
  `;
}

/* --- Section 2: Weekly Briefing (AI or Statistical) --- */
function renderBriefingCard(ins) {
  const b = ins.briefing;
  if (!b) return "";
  const isAI = b.source === "ai";
  const points = (b.focus_points || []).map((p) => `<li>${p}</li>`).join("");
  return `
    <div class="brief-card" style="margin-bottom:12px;">
      <div class="brief-head">
        <span class="brief-title">${b.headline || "Weekly Briefing"}</span>
        <span class="brief-badge ${isAI ? "push" : "steady"}">${isAI ? "✨ AI Briefing" : "📊 Data Summary"}</span>
      </div>
      <div style="font-size:13px; color:var(--text); line-height:1.45;">${b.summary}</div>
      ${points ? `<ul class="ins-focus-list">${points}</ul>` : ""}
    </div>
  `;
}

/* --- Section 3: Proactive Watchlist --- */
function renderWatchlistCard(ins) {
  const allFlags = ins.watchlist || [];
  const active = allFlags.filter((w) => !isInsightDismissed(w.id));
  if (!active.length) return "";

  const rows = active.map((w) => {
    const ico = w.severity === "high" ? "🔴" : (w.severity === "med" ? "🟠" : "🔵");
    return `
      <div class="ins-watch-row sev-${w.severity}">
        <div style="flex:1; min-width:0;">
          <div class="source-name">${ico} ${w.title}</div>
          <div class="source-sub" style="line-height:1.35;">${w.detail}</div>
        </div>
        <button class="mini-btn" data-dismiss-id="${w.id}" data-dismiss-title="${w.title.replace(/"/g, "&quot;")}" data-dismiss-detail="${w.detail.replace(/"/g, "&quot;")}" title="Ignore this alert">✕</button>
      </div>
    `;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🚩 Watchlist & Trend Shifts</div>
          <div class="w2-sub">Nutrient gaps, context splits, and 14D baseline drift</div>
        </div>
        <span class="streak-pill">${active.length}</span>
      </div>
      <div class="ins-watch-list">${rows}</div>
    </div>
  `;
}

/* --- Section 4: Deep & Delayed Correlations (with Active | Ignored / False Triage) --- */
function renderCorrelationsSection(ins) {
  const allCorrs = ins.correlations || [];
  const activeCorrs = allCorrs.filter((c) => !isInsightDismissed(c.id));
  const dismissedList = Array.isArray(state.dismissedInsights) ? state.dismissedInsights : [];

  const filtered = activeCorrs.filter((c) => {
    if (corrFilter === "consistency") return Boolean(c.is_consistency);
    if (corrFilter === "lagged") return !c.is_consistency && c.window_type !== "same_day";
    if (corrFilter === "same_day") return c.window_type === "same_day";
    return true;
  });

  const filterBar = corrTab === "active"
    ? `<div class="pill-tabs" style="margin-bottom:10px; min-height:34px;">
         <button class="pill-tab ${corrFilter === "all" ? "active" : ""}" data-cfilt="all">All (${activeCorrs.length})</button>
         <button class="pill-tab ${corrFilter === "consistency" ? "active" : ""}" data-cfilt="consistency">🧠 Consistency 7–21D</button>
         <button class="pill-tab ${corrFilter === "lagged" ? "active" : ""}" data-cfilt="lagged">⏱️ Delayed 1–3D</button>
         <button class="pill-tab ${corrFilter === "same_day" ? "active" : ""}" data-cfilt="same_day">⚡ Same-Day</button>
       </div>`
    : "";

  let cardsHtml = "";
  if (corrTab === "active") {
    if (!filtered.length) {
      cardsHtml = `<div class="empty-hint" style="padding:12px 0; text-align:center;">No active correlations in this filter yet. As more tag and nutrition days accumulate, deeper 14–21D patterns will surface here.</div>`;
    } else {
      cardsHtml = filtered.map((c) => {
        const winCls = c.is_consistency ? "cons" : (c.window_type === "same_day" ? "same" : "lag");
        const winIco = c.is_consistency ? "🧠" : (c.window_type === "same_day" ? "⚡" : "⏱️");
        const confCls = c.confidence === "High" ? "hot" : (c.confidence === "Moderate" ? "period" : "");
        const homeTag = c.home_check === "holds"
          ? `<span class="ins-tag ok">Holds at home ✓</span>`
          : (c.home_check === "travel_confounded" ? `<span class="ins-tag warn">Travel-linked ⚠️</span>` : "");
        const consOnlyTag = c.is_consistency_only
          ? `<span class="ins-tag cons">Only appears with consistency</span>`
          : "";
        const tfMap = c.is_consistency ? `roll_${c.roll_days || 14}` : `lag_${c.lag_days || 0}`;

        return `
          <div class="ins-corr-card">
            <div class="ins-corr-badges">
              <span class="ins-tag ${winCls}">${winIco} ${c.window_label}</span>
              <span class="streak-pill ${confCls}">${c.confidence}</span>
              ${homeTag}
              ${consOnlyTag}
            </div>
            <div class="ins-corr-head">${c.headline}</div>
            <div class="ins-corr-detail">${c.detail}</div>
            <div class="ins-corr-foot">
              <span class="source-sub">n=${c.n} · r=${c.r > 0 ? "+" : ""}${c.r} · p=${c.p_value}</span>
              <div class="cat-controls">
                <button class="mini-btn" data-plot-a="${c.predictor_key}" data-plot-b="${c.outcome_key}" data-plot-tf="${tfMap}" title="Inspect in Dual-Metric Sandbox">🔎 Plot</button>
                <button class="mini-btn danger" data-dismiss-id="${c.id}" data-dismiss-title="${c.headline.replace(/"/g, "&quot;")}" data-dismiss-detail="${c.window_label} · ${c.detail.replace(/"/g, "&quot;")}" title="Mark as false correlation and hide">✕ False</button>
              </div>
            </div>
          </div>
        `;
      }).join("");
    }
  } else {
    if (!dismissedList.length) {
      cardsHtml = `<div class="empty-hint" style="padding:12px 0; text-align:center;">No ignored or false correlations yet. Tap <b>✕ False</b> on any pattern to move it here.</div>`;
    } else {
      cardsHtml = dismissedList.map((d) => {
        const id = typeof d === "string" ? d : d.id;
        const title = (typeof d === "object" && d.title) ? d.title : id;
        const detail = (typeof d === "object" && d.detail) ? d.detail : "";
        return `
          <div class="ins-corr-card dismissed">
            <div class="ins-corr-head" style="font-size:13px;">${title}</div>
            ${detail ? `<div class="ins-corr-detail">${detail}</div>` : ""}
            <div class="ins-corr-foot">
              <span class="source-sub">Marked false / ignored</span>
              <button class="mini-btn" data-restore-id="${id}">↺ Restore</button>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🔗 Deep & Delayed Correlations</div>
          <div class="w2-sub">Same-day, 1–3D lags, and 7–21D consistency effects</div>
        </div>
        <div class="range-toggle">
          <button class="range-btn ${corrTab === "active" ? "active" : ""}" data-ctab="active">Active</button>
          <button class="range-btn ${corrTab === "dismissed" ? "active" : ""}" data-ctab="dismissed">False (${dismissedList.length})</button>
        </div>
      </div>
      ${filterBar}
      ${cardsHtml}
    </div>
  `;
}

/* --- Section 5: Home vs. Traveling Breakdown --- */
function renderHomeVsTravelCard(ins) {
  const ht = ins.home_vs_travel;
  if (!ht || !ht.metrics || !ht.metrics.length) return "";

  const rows = ht.metrics.map((m) => {
    const sign = m.diff > 0 ? "+" : "";
    const cls = Math.abs(m.diff) < 0.05 ? "" : (m.favorable ? "delta-good" : "delta-warn");
    return `
      <div class="ht-row">
        <span class="ht-lbl">${m.label}</span>
        <span class="ht-val">${fmtVal(m.home_avg, m.unit)}</span>
        <span class="ht-val">${fmtVal(m.travel_avg, m.unit)}</span>
        <span class="ht-diff"><span class="delta-pill ${cls}" style="margin:0;">${sign}${fmtVal(m.diff, m.unit)}</span></span>
      </div>
    `;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">✈️ Home vs. Traveling</div>
          <div class="w2-sub">${ht.home_city || "Home"} (${ht.home_days}d) vs. On the road (${ht.travel_days}d)</div>
        </div>
      </div>
      <div class="ht-row ht-head">
        <span class="ht-lbl">Metric</span>
        <span class="ht-val">Home</span>
        <span class="ht-val">Travel</span>
        <span class="ht-diff">Diff</span>
      </div>
      ${rows}
    </div>
  `;
}

/* --- Section 6: Day-of-Week Rhythms (#32) --- */
function renderDayOfWeekCard(ins) {
  const dow = ins.day_of_week;
  if (!dow || !Object.keys(dow).length) return "";
  const keys = Object.keys(dow);
  if (!dow[dowMetric]) dowMetric = keys[0];
  const cur = dow[dowMetric];
  const vals = cur.days;
  const nums = vals.filter((x) => x !== null && x !== undefined);
  if (!nums.length) return "";

  const maxV = Math.max(...nums, 0.01);
  const minV = Math.min(...nums);
  const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const hiIdx = vals.indexOf(maxV);
  const loIdx = vals.indexOf(minV);

  const opts = keys.map((k) => `<option value="${k}" ${k === dowMetric ? "selected" : ""}>${dow[k].label}</option>`).join("");
  const bars = vals.map((v, i) => {
    const h = v !== null ? Math.max(8, (v / maxV) * 100) : 4;
    const tier = i === hiIdx ? "green" : (i === loIdx ? "yellow" : "info");
    return `
      <div class="bar-slot" title="${labels[i]}: ${fmtVal(v, cur.unit)}">
        <div class="bar-fill tier-${v !== null ? tier : "none"}" style="height:${h.toFixed(1)}%">
          ${v !== null ? `<span class="bar-val-float">${fmtVal(v, "")}</span>` : ""}
        </div>
      </div>
    `;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">📆 Day-of-Week Rhythm</div>
          <div class="w2-sub">Peak: <b>${labels[hiIdx]}</b> (${fmtVal(maxV, cur.unit)}) · Low: <b>${labels[loIdx]}</b> (${fmtVal(minV, cur.unit)})</div>
        </div>
        <select class="layout-select" id="dowMetricSelect" style="width:auto;">${opts}</select>
      </div>
      <div class="bar-plot-area" style="height:92px;">${bars}</div>
      <div class="bar-axis-row">${labels.map((l) => `<div class="bar-day">${l}</div>`).join("")}</div>
    </div>
  `;
}

/* --- Section 7: Dual-Metric Overlay Sandbox (#29, Client-Side Live) --- */
function renderSandboxCard() {
  const catalog = getCatalog();
  if (!catalog.length) return "";
  const catMap = getCatalogMap();
  if (!catMap[sbKeyA]) sbKeyA = catalog[0].key;
  if (!catMap[sbKeyB]) sbKeyB = (catalog[1] || catalog[0]).key;

  const itemA = catMap[sbKeyA];
  const itemB = catMap[sbKeyB];

  // Fetch extra 21 days prior so rolling averages have full warm-up
  const endDate = localDateStr(0);
  const fullSeq = getSeries(endDate, sbRange + 25);
  const rawA = fullSeq.map((w) => {
    const v = w.data.v[sbKeyA];
    return v === undefined || v === null ? null : Number(v);
  });
  const rawB = fullSeq.map((w) => {
    const v = w.data.v[sbKeyB];
    return v === undefined || v === null ? null : Number(v);
  });

  // Transform A (lag or rolling consistency window)
  const transA = fullSeq.map((_, i) => {
    if (sbTransform.startsWith("lag_")) {
      const lag = Number(sbTransform.split("_")[1]);
      return i - lag >= 0 ? rawA[i - lag] : null;
    }
    const win = Number(sbTransform.split("_")[1]);
    const slice = [];
    for (let j = Math.max(0, i - win + 1); j <= i; j++) {
      if (rawA[j] !== null) slice.push(rawA[j]);
    }
    return slice.length >= Math.ceil(win * 0.5)
      ? slice.reduce((a, b) => a + b, 0) / slice.length
      : null;
  });

  const viewSeq = fullSeq.slice(-sbRange);
  const viewA = transA.slice(-sbRange);
  const viewB = rawB.slice(-sbRange);

  const sp = computeSpearmanJS(viewA, viewB);
  const numA = viewA.filter((x) => x !== null);
  const numB = viewB.filter((x) => x !== null);

  const W = 340, H = 128, padL = 32, padR = 32, padT = 12, padB = 20;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const xOf = (i) => padL + (viewSeq.length > 1 ? (i / (viewSeq.length - 1)) * plotW : plotW / 2);

  let chartSvg = `<div class="empty-hint" style="padding:18px 0; text-align:center;">Not enough overlapping data for these two metrics in ${sbRange}D.</div>`;
  if (numA.length >= 2 && numB.length >= 2) {
    let minA = Math.min(...numA), maxA = Math.max(...numA);
    let minB = Math.min(...numB), maxB = Math.max(...numB);
    const padA = Math.max((maxA - minA) * 0.12, 0.5);
    const padB = Math.max((maxB - minB) * 0.12, 0.5);
    minA -= padA; maxA += padA; minB -= padB; maxB += padB;
    const yA = (v) => padT + (1 - (v - minA) / (maxA - minA)) * plotH;
    const yB = (v) => padT + (1 - (v - minB) / (maxB - minB)) * plotH;

    const toPaths = (arr, yFn) => {
      const segs = []; let cur = [];
      arr.forEach((v, i) => {
        if (v !== null) cur.push(`${xOf(i).toFixed(1)},${yFn(v).toFixed(1)}`);
        else if (cur.length) { segs.push(cur); cur = []; }
      });
      if (cur.length) segs.push(cur);
      return segs;
    };

    const pathsA = toPaths(viewA, yA);
    const pathsB = toPaths(viewB, yB);
    chartSvg = `
      <svg class="line-svg" viewBox="0 0 ${W} ${H}">
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(51,65,85,0.45)" stroke-width="0.8" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(51,65,85,0.55)" stroke-width="0.8" />
        <text x="${padL - 4}" y="${padT + 4}" text-anchor="end" fill="#38bdf8" font-size="8.5">${fmtVal(maxA, "")}</text>
        <text x="${padL - 4}" y="${padT + plotH + 2}" text-anchor="end" fill="#38bdf8" font-size="8.5">${fmtVal(minA, "")}</text>
        <text x="${W - padR + 4}" y="${padT + 4}" text-anchor="start" fill="#22c55e" font-size="8.5">${fmtVal(maxB, "")}</text>
        <text x="${W - padR + 4}" y="${padT + plotH + 2}" text-anchor="start" fill="#22c55e" font-size="8.5">${fmtVal(minB, "")}</text>
        ${pathsA.map((p) => `<polyline fill="none" stroke="#38bdf8" stroke-width="1.8" points="${p.join(" ")}" />`).join("")}
        ${pathsB.map((p) => `<polyline fill="none" stroke="#22c55e" stroke-width="1.8" points="${p.join(" ")}" />`).join("")}
        <text x="${padL}" y="${H - 4}" text-anchor="start" fill="#94a3b8" font-size="9">${formatShortDate(viewSeq[0].date)}</text>
        <text x="${W - padR}" y="${H - 4}" text-anchor="end" fill="#94a3b8" font-size="9">${formatShortDate(viewSeq[viewSeq.length - 1].date)}</text>
      </svg>
    `;
  }

  const optsOf = (sel) => catalog.map((c) => `<option value="${c.key}" ${c.key === sel ? "selected" : ""}>${c.label}</option>`).join("");
  const tfOpts = [
    ["lag_0", "Same-day (0d)"],
    ["lag_1", "Lag +1 day"],
    ["lag_2", "Lag +2 days"],
    ["lag_3", "Lag +3 days"],
    ["roll_7", "7D consistency avg"],
    ["roll_14", "14D consistency avg"],
    ["roll_21", "21D consistency avg"]
  ].map(([v, l]) => `<option value="${v}" ${v === sbTransform ? "selected" : ""}>${l}</option>`).join("");

  const corrBadge = sp
    ? `<span class="streak-pill ${Math.abs(sp.r) >= 0.3 ? "period" : ""}">r = ${sp.r >= 0 ? "+" : ""}${sp.r.toFixed(2)} (n=${sp.n})</span>`
    : `<span class="streak-pill">r = —</span>`;

  return `
    <div class="w2-card" id="sandboxCard">
      <div class="w2-head">
        <div>
          <div class="w2-title">🔬 Dual-Metric Sandbox</div>
          <div class="w2-sub">Compare any two metrics with lags or 7–21D rolling windows</div>
        </div>
        ${corrBadge}
      </div>
      <div class="sb-controls">
        <select class="layout-select sb-sel-a" id="sbSelectA">${optsOf(sbKeyA)}</select>
        <select class="layout-select sb-sel-b" id="sbSelectB">${optsOf(sbKeyB)}</select>
      </div>
      <div class="sb-controls" style="margin-top:6px;">
        <select class="layout-select" id="sbTransformSel" style="flex:1; max-width:none;">${tfOpts}</select>
        <div class="range-toggle">
          <button class="range-btn ${sbRange === 30 ? "active" : ""}" data-sb-range="30">30D</button>
          <button class="range-btn ${sbRange === 90 ? "active" : ""}" data-sb-range="90">90D</button>
        </div>
      </div>
      <div style="margin-top:8px;">${chartSvg}</div>
      <div class="line-legend">
        <span><span style="color:#38bdf8;">—</span> ${itemA.label} (left) · <span style="color:#22c55e;">—</span> ${itemB.label} (right)</span>
      </div>
    </div>
  `;
}

/* --- Section 8: 90-Day Contribution Pixel Grid (#31) --- */
function renderPixelGridCard() {
  const catalog = getCatalog();
  const catMap = getCatalogMap();
  const seq = getSeries(localDateStr(0), 91); // 13 clean weeks
  const leadBlanks = seq[0].dowMon;
  const blanks = Array(leadBlanks).fill(`<div class="px-cell empty"></div>`).join("");

  const coreGoalKeys = ["steps", "sleep_hours", "sleep_score", "intensity_mins", "water_l", "protein_g"];
  const item = pixelMetric !== "goal_score" ? catMap[pixelMetric] : null;
  const baseStats = item ? getBaselineStats(item.key, localDateStr(0), 30) : null;

  const cells = seq.map((w) => {
    let tier = "none", tip = w.date;
    if (pixelMetric === "goal_score") {
      let hit = 0, tot = 0;
      coreGoalKeys.forEach((k) => {
        const it = catMap[k];
        if (!it || w.data.v[k] === undefined || w.data.v[k] === null) return;
        const ev = evaluateItemForDay(it, w.data, null);
        if (ev.hit !== null) { tot++; if (ev.hit) hit++; }
      });
      if (tot > 0) {
        const pct = hit / tot;
        tier = pct >= 1 ? "gold" : (pct >= 0.7 ? "green" : (pct >= 0.45 ? "yellow" : "red"));
        tip = `${w.date}: ${hit}/${tot} core goals (${Math.round(pct * 100)}%)`;
      } else {
        tip = `${w.date}: No data`;
      }
    } else if (item) {
      const val = w.data.v[item.key];
      const ev = evaluateItemForDay(item, w.data, baseStats);
      tier = item.is_binary && val === 0 ? "none" : ev.tier;
      tip = `${w.date}: ${val !== undefined ? fmtVal(val, item.unit) : "No data"}`;
    }
    return `<div class="px-cell clickable tier-${tier}" data-px-jump="${w.date}" title="${tip} · Tap to view day"></div>`;
  }).join("");

  const quickChoices = [
    ["goal_score", "Daily Goal Score"],
    ["mood", "Mood"],
    ["energy", "Energy"],
    ["sleep_score", "Sleep Score"],
    ["steps", "Steps"],
    ["hrv", "HRV"],
    ...catalog.filter((c) => c.is_binary).slice(0, 12).map((c) => [c.key, `Tag: ${c.label}`])
  ];
  const opts = quickChoices
    .filter(([k]) => k === "goal_score" || catMap[k])
    .map(([k, l]) => `<option value="${k}" ${k === pixelMetric ? "selected" : ""}>${l}</option>`)
    .join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🟩 90-Day Pixel Mosaic</div>
          <div class="w2-sub">Tap any square to inspect that day in Overview</div>
        </div>
        <select class="layout-select" id="pixelMetricSel" style="width:auto;">${opts}</select>
      </div>
      <div class="px-wrap">
        <div class="px-days"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div>
        <div class="px-grid">${blanks}${cells}</div>
      </div>
      <div class="line-legend" style="margin-top:8px;">
        <span>${formatShortDate(seq[0].date)} – ${formatShortDate(seq[seq.length - 1].date)}</span>
        <span>91 days</span>
      </div>
    </div>
  `;
}

export function renderInsightsTab() {
  const container = document.getElementById("view-insights");
  const ins = state.insightsData;
  const hasInsights = ins && ins.schema_version === 1;

  const topHtml = hasInsights
    ? [
        renderRecapCard(ins),
        renderBriefingCard(ins),
        renderWatchlistCard(ins),
        renderCorrelationsSection(ins),
        renderHomeVsTravelCard(ins),
        renderDayOfWeekCard(ins)
      ].filter(Boolean).join("")
    : `
      <div class="w2-card" style="text-align:center; padding:22px 14px;">
        <div style="font-size:28px; margin-bottom:8px;">✨</div>
        <div class="source-name" style="margin-bottom:6px;">No insights generated yet</div>
        <div class="source-sub" style="line-height:1.45;">
          Run <code>python3 analyze.py</code> in <b>personal_tracker</b> and tap <b>Sync with GitHub</b> on the Log tab to populate Recaps, Watchlist Alerts, and Deep 7–21D Correlations.
        </div>
      </div>
    `;

  const clientTools = (state.dashboardData && state.dashboardData.days && state.dashboardData.days.length)
    ? renderSandboxCard() + renderPixelGridCard()
    : "";

  container.innerHTML = topHtml + clientTools;

  // Bind all interactive controls
  container.querySelectorAll("[data-recap-range]").forEach((b) => {
    b.onclick = () => { recapRange = b.dataset.recapRange; renderInsightsTab(); };
  });
  container.querySelectorAll("[data-ctab]").forEach((b) => {
    b.onclick = () => { corrTab = b.dataset.ctab; renderInsightsTab(); };
  });
  container.querySelectorAll("[data-cfilt]").forEach((b) => {
    b.onclick = () => { corrFilter = b.dataset.cfilt; renderInsightsTab(); };
  });

  container.querySelectorAll("[data-dismiss-id]").forEach((b) => {
    b.onclick = () => {
      dismissInsight(b.dataset.dismissId, b.dataset.dismissTitle || "", b.dataset.dismissDetail || "");
    };
  });
  container.querySelectorAll("[data-restore-id]").forEach((b) => {
    b.onclick = () => restoreInsight(b.dataset.restoreId);
  });

  container.querySelectorAll("[data-plot-a]").forEach((b) => {
    b.onclick = () => {
      sbKeyA = b.dataset.plotA;
      sbKeyB = b.dataset.plotB;
      sbTransform = b.dataset.plotTf || "lag_0";
      sbRange = 90;
      renderInsightsTab();
      const sb = document.getElementById("sandboxCard");
      if (sb) sb.scrollIntoView({ behavior: "smooth" });
    };
  });

  const dowSel = document.getElementById("dowMetricSelect");
  if (dowSel) dowSel.onchange = (e) => { dowMetric = e.target.value; renderInsightsTab(); };

  const selA = document.getElementById("sbSelectA");
  if (selA) selA.onchange = (e) => { sbKeyA = e.target.value; renderInsightsTab(); };
  const selB = document.getElementById("sbSelectB");
  if (selB) selB.onchange = (e) => { sbKeyB = e.target.value; renderInsightsTab(); };
  const selTf = document.getElementById("sbTransformSel");
  if (selTf) selTf.onchange = (e) => { sbTransform = e.target.value; renderInsightsTab(); };
  container.querySelectorAll("[data-sb-range]").forEach((b) => {
    b.onclick = () => { sbRange = Number(b.dataset.sbRange); renderInsightsTab(); };
  });

  const pxSel = document.getElementById("pixelMetricSel");
  if (pxSel) pxSel.onchange = (e) => { pixelMetric = e.target.value; renderInsightsTab(); };
  container.querySelectorAll("[data-px-jump]").forEach((el) => {
    el.onclick = () => {
      appView.activeTab = "overview";
      setCurrentDate(el.dataset.pxJump);
    };
  });
}