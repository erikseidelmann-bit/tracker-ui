import { openAskDataDrawer, initAskData } from "./chat.js";
import { renderChartLabCard, bindChartLabHandlers, openInChartLab } from "./chart_lab.js";
import {
  state, appView, localDateStr, formatShortDate, formatRelativeTime,
  getCatalog, getCatalogMap, getMergedDay, setCurrentDate,
  dismissInsight, restoreInsight, isInsightDismissed, evaluateItemForDay, getBaselineStats, forceAIRefresh
} from "./state.js";
import {
  renderPartialDriversCard, renderSynergiesCard, renderDoseResponseCard,
  renderImpulseResponseCard, renderRegimeShiftsCard, renderDayAnatomyCard,
  renderArchetypesCard, renderForecasterCard, updateForecasterReadout,
  renderExperimentsTab, bindExperimentHandlers
} from "./insights_deep.js";

initAskData();
let activeSubTab = "overview";  // "overview" | "deep" | "ml" | "experiments"
let briefRange = "7d";          // "1d" | "7d" | "30d" | "90d"
let corrTab = "active";
let corrFilter = "all";
let dowMetric = "steps";
let mvOutcome = "hrv";
let cliffIdx = 0;
let irIdx = 0;
let anatOutcome = "mood";
let showNewExpForm = false;
let fcSliders = {};

// #29 Sandbox & #31 Pixel Grid state
let sbKeyA = "alcohol";
let sbKeyB = "hrv";
let sbRange = 90;
let sbTransform = "lag_1";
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

function fmtClock(h) {
  const norm = ((Number(h) % 24) + 24) % 24;
  const hh = Math.floor(norm);
  const mm = Math.round((norm - hh) * 60);
  const ap = hh >= 12 ? "p" : "a";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm === 60 ? 0 : mm).padStart(2, "0")}${ap}`;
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
  const rx = rank(pairs.map((p) => p[0])), ry = rank(pairs.map((p) => p[1]));
  const mx = rx.reduce((a, b) => a + b, 0) / n, my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = rx[i] - mx, b = ry[i] - my;
    num += a * b; dx += a * a; dy += b * b;
  }
  if (dx <= 1e-9 || dy <= 1e-9) return null;
  return { r: num / Math.sqrt(dx * dy), n };
}

/* --- Unified Brief Header (1D | 7D | 30D | 90D) --- */
let aiRefreshBusy = false;
let aiRefreshMsg = "";

function renderBriefRangeBar(ins) {
  const labelMap = { "1d": "Daily Check-In", "7d": "Weekly Report", "30d": "Monthly Deep Dive", "90d": "Quarterly Executive Dive" };
  const rep = (ins.reports && ins.reports[briefRange]) || null;
  const aiMeta = ins.ai_meta || {};
  const ts = (rep && rep.generated_at) || aiMeta.last_ai_at || ins.generated_at;
  const model = (rep && rep.source === "ai" && rep.model) || aiMeta.model || "";
  const tierCls = (rep && rep.source === "ai")
    ? (rep.model_tier_ok === false ? "ai-tier-sub" : (rep.model_tier_ok === true ? "ai-tier-ok" : ""))
    : "";
  const sub = model
    ? `Updated ${formatRelativeTime(ts)} · ${model}`
    : `Updated ${formatRelativeTime(ts)}`;
  const btnLbl = aiRefreshBusy ? "Refreshing…" : `↻ Refresh ${briefRange.toUpperCase()}`;
  return `
    <div class="brief-range-bar">
      <div style="min-width:0;">
        <div class="w2-title" style="font-size:13.5px;">${labelMap[briefRange]}</div>
        <div class="source-sub ${tierCls}">${sub}</div>
      </div>
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
        <button class="mini-btn ai-refresh-btn" id="forceAiRefreshBtn" ${aiRefreshBusy ? "disabled" : ""} title="Regenerate ${briefRange.toUpperCase()} report">${btnLbl}</button>
        <div class="range-toggle">
          <button class="range-btn ${briefRange === "1d" ? "active" : ""}" data-brief-range="1d">1D</button>
          <button class="range-btn ${briefRange === "7d" ? "active" : ""}" data-brief-range="7d">7D</button>
          <button class="range-btn ${briefRange === "30d" ? "active" : ""}" data-brief-range="30d">30D</button>
          <button class="range-btn ${briefRange === "90d" ? "active" : ""}" data-brief-range="90d">90D</button>
        </div>
      </div>
    </div>
    ${aiRefreshMsg ? `<div class="ai-refresh-status" id="forceAiStatus">${aiRefreshMsg}</div>` : `<div class="ai-refresh-status hidden" id="forceAiStatus"></div>`}
  `;
}

function renderSmartTipsCard(ins) {
  const block = ins && ins.smart_tips;
  const tips = (block && Array.isArray(block.tips) ? block.tips : []).filter((t) => t && t.title && !isInsightDismissed(t.id));
  if (!tips.length) return "";
  const escAttr = (v) => String(v || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const rows = tips.map((t) => {
    const aType = t.action_type || "open_log";
    const aTarget = t.action_target || "";
    const aLabel = t.action_label || (aType === "add_metric" ? "Add Metric →" : (aType === "add_tag" ? "Add Tag →" : (aType === "ask_data" ? "Ask Data →" : "Open Log →")));
    const askPrompt = `Tell me more about this tracking suggestion based on my recent data: ${t.title}. (${t.reason})`;
    return `
      <div class="smart-tip-item">
        <div class="smart-tip-body">
          <div class="smart-tip-title">${t.title}</div>
          <div class="smart-tip-reason">${t.reason}</div>
          <div class="smart-tip-actions">
            <button type="button" class="mini-btn smart-tip-cta" data-tip-action="${escAttr(aType)}" data-tip-target="${escAttr(aTarget)}" data-tip-ask="${escAttr(askPrompt)}">${aLabel}</button>
            ${aType !== "ask_data" ? `<button type="button" class="mini-btn" data-tip-discuss="${escAttr(askPrompt)}">💬 Discuss</button>` : ""}
          </div>
        </div>
        <button class="dismiss-x" data-dismiss-id="${t.id}" data-dismiss-title="${escAttr(t.title)}" data-dismiss-detail="Smart tracking tip" title="Dismiss tip">×</button>
      </div>
    `;
  }).join("");
  return `
    <div class="smart-tips-card">
      <div class="smart-tips-head">
        <span>💡 Worth Tracking?</span>
        <span class="nudge-badge ai">✨ AI Tip</span>
      </div>
      ${rows}
    </div>
  `;
}

/* --- Tiered AI / Verified Health Report Card (1D / 7D / 30D / 90D) --- */
function renderHealthReportCard(ins) {
  const rep = (ins.reports && ins.reports[briefRange]) || null;
  if (!rep) {
    // Fallback to legacy v2 briefing if user hasn't synced v3 yet
    const b = ins.briefing;
    if (!b) return "";
    const points = (b.focus_points || []).map((p) => `<li>${p}</li>`).join("");
    return `
      <div class="brief-card" style="margin-bottom:12px;">
        <div class="brief-head">
          <span class="brief-title">${b.headline || "Weekly Briefing"}</span>
          <span class="brief-badge steady">📊 Data Summary</span>
        </div>
        <div style="font-size:13px; color:var(--text); line-height:1.45;">${b.summary}</div>
        ${points ? `<ul class="ins-focus-list">${points}</ul>` : ""}
      </div>
    `;
  }

  const isAI = rep.source === "ai";
  const badgeTxt = isAI ? `✨ AI · ${briefRange.toUpperCase()}` : `📊 Data Summary · ${briefRange.toUpperCase()}`;

  const urgentHtml = (rep.urgent_alerts && rep.urgent_alerts.length)
    ? `<div class="ai-urgent-box">
         <div class="ai-urgent-head">🚨 Needs Attention Now</div>
         ${rep.urgent_alerts.map((u) => `<div class="ai-urgent-item"><b>${u.title}:</b> ${u.detail}</div>`).join("")}
       </div>`
    : "";

  const summaryParas = String(rep.executive_summary || "")
    .split(/\n+/)
    .filter((p) => p.trim())
    .map((p) => `<p class="ai-summary-p">${p.trim()}</p>`)
    .join("");

  const secsHtml = (rep.sections || []).map((s) => `
    <div class="ai-report-sec">
      <div class="ai-sec-title"><span>${s.icon || "•"}</span><span>${s.title}</span></div>
      ${s.body ? `<div class="ai-sec-body">${s.body}</div>` : ""}
      ${(s.bullets && s.bullets.length) ? `<ul class="ins-focus-list">${s.bullets.map((b) => `<li>${b}</li>`).join("")}</ul>` : ""}
    </div>
  `).join("");

  const aiHint = !isAI
    ? `<div class="line-legend" style="margin-top:10px;"><span>Add <code>GEMINI_API_KEY</code> to GitHub Actions secrets to unlock AI deep-dive narratives.</span></div>`
    : `<div class="line-legend ${rep.model_tier_ok === false ? "ai-tier-sub" : (rep.model_tier_ok === true ? "ai-tier-ok" : "")}" style="margin-top:10px;"><span>Grounded in your stats · ${rep.model || "Gemini"}</span><span>${formatRelativeTime(rep.generated_at)}</span></div>`;

  return `
    <div class="brief-card ai-report-card" style="margin-bottom:12px;">
      <div class="brief-head">
        <span class="brief-title">${rep.headline}</span>
        <span class="brief-badge ${isAI ? "push" : "steady"}">${badgeTxt}</span>
      </div>
      ${urgentHtml}
      <div class="ai-summary-wrap">${summaryParas}</div>
      ${secsHtml}
      ${aiHint}
    </div>
  `;
}

/* --- 7-Day Weather & Vitals Exercise Planner (Rendered on 1D Brief) --- */
function renderExercisePlannerCard(ins) {
  const pl = ins.exercise_planner;
  if (!pl || !pl.days || !pl.days.length) return "";

  const isAI = pl.source === "ai";
  const rd = pl.readiness || {};

  const rows = pl.days.map((d) => {
    const rainTxt = d.precip_mm >= 0.5 || d.precip_prob >= 25
      ? `${d.precip_prob}% (${d.precip_mm}mm)`
      : `${d.sunshine_h}h sun`;
    return `
      <div class="wx-plan-row tier-${d.tier}">
        <div class="wx-plan-top">
          <div class="wx-plan-day">
            <span class="wx-plan-emo">${d.icon}</span>
            <div style="min-width:0;">
              <div class="source-name">${d.day_label} <span class="source-sub" style="font-weight:500;">${formatShortDate(d.date)}</span></div>
              <div class="source-sub wx-cond-line">
                <span>${Math.round(d.temp_min_c)}–${Math.round(d.temp_max_c)}°C · ${d.condition}</span>
                <span class="wx-plan-tag tier-${d.tier} wx-inline-tag">${d.tag}</span>
                <span>· ${rainTxt}</span>
              </div>
            </div>
          </div>
        </div>
        <div class="wx-plan-rec">${d.recommendation}</div>
      </div>
    `;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🌤️ 7-Day Weather & Exercise Planner</div>
          <div class="w2-sub">${pl.city} · Readiness ${rd.readiness_score ?? "—"}/100 · Form ${rd.pmc_form >= 0 ? "+" : ""}${rd.pmc_form ?? "—"}</div>
        </div>
        <span class="brief-badge ${isAI ? "push" : "steady"}">${isAI ? "✨ AI Plan" : "Forecast"}</span>
      </div>
      <div class="wx-plan-summary">${pl.summary}</div>
      <div class="wx-plan-list">${rows}</div>
    </div>
  `;
}

/* --- Recap Stats Card (1D / 7D / 30D / 90D) --- */
function renderRecapCard(ins) {
  const rec = ins.recaps && ins.recaps[briefRange];
  if (!rec) return "";
  const wo = rec.workouts || {};
  const hrs = Math.floor((wo.total_mins || 0) / 60), mins = (wo.total_mins || 0) % 60;
  const durTxt = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  const hitDelta = (rec.goal_hit_pct !== null && rec.prior_goal_hit_pct !== null) ? rec.goal_hit_pct - rec.prior_goal_hit_pct : null;

  const statTiles = (rec.stats || []).slice(0, 6).map((s) => {
    const deltaHtml = s.pct_change !== null
      ? `<span class="delta-pill ${s.favorable === true ? "delta-good" : (s.favorable === false ? "delta-warn" : "")}" style="margin:0;">${s.pct_change > 0 ? "+" : ""}${s.pct_change}%</span>`
      : `<span class="ins-delta">—</span>`;
    return `<div class="ins-stat-tile"><div class="density-k">${s.label}</div><div class="ins-stat-v">${fmtVal(s.current, s.unit)}</div><div>${deltaHtml}</div></div>`;
  }).join("");

  const titleMap = { "1d": "Daily Snapshot", "7d": "Weekly Recap", "30d": "Monthly Recap", "90d": "Quarterly Recap" };
  const dateSub = rec.start_date === rec.end_date
    ? `${formatShortDate(rec.end_date)} ${rec.compare_label || "vs. 30D avg"}`
    : `${formatShortDate(rec.start_date)} – ${formatShortDate(rec.end_date)} ${rec.compare_label || ""}`;

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">📋 ${titleMap[briefRange]}</div>
          <div class="w2-sub">${dateSub}</div>
        </div>
        <span class="streak-pill">${rec.goal_hit_pct ?? "—"}% goals</span>
      </div>
      <div class="ins-recap-bar">
        <span>🎯 Goals: <b>${rec.goal_hit_pct ?? "—"}%</b>${hitDelta !== null ? ` (${hitDelta >= 0 ? "+" : ""}${hitDelta}%)` : ""}</span>
        <span>🏅 <b>${wo.count || 0}</b> workout${wo.count === 1 ? "" : "s"} (${durTxt}${wo.total_km ? ` · ${wo.total_km}km` : ""})</span>
      </div>
      <div class="ins-stat-grid">${statTiles}</div>
      ${rec.biggest_win ? `<div class="ins-callout win">🏆 <b>Win:</b> ${rec.biggest_win}</div>` : ""}
      ${rec.biggest_drop ? `<div class="ins-callout drop">📉 <b>Dip:</b> ${rec.biggest_drop}</div>` : ""}
      <div class="line-legend" style="margin-top:8px;">
        <span>📍 Cities: ${rec.cities && rec.cities.length ? rec.cities.join(", ") : "—"}</span>
      </div>
    </div>
  `;
}

function renderWatchlistCard(ins) {
  const active = (ins.watchlist || []).filter((w) => !isInsightDismissed(w.id));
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

function renderCorrelationsSection(ins) {
  const activeCorrs = (ins.correlations || []).filter((c) => !isInsightDismissed(c.id));
  const dismissedList = Array.isArray(state.dismissedInsights) ? state.dismissedInsights : [];
  const filtered = activeCorrs.filter((c) => {
    if (corrFilter === "streak") return Boolean(c.is_streak_lag || c.window_type === "streak_lag");
    if (corrFilter === "consistency") return Boolean(c.is_consistency);
    if (corrFilter === "lagged") return !c.is_consistency && !c.is_streak_lag && c.window_type !== "same_day";
    if (corrFilter === "same_day") return c.window_type === "same_day";
    return true;
  });

  const streakCnt = activeCorrs.filter((c) => c.is_streak_lag || c.window_type === "streak_lag").length;
  const filterBar = corrTab === "active"
    ? `<div class="pill-tabs" style="margin-bottom:10px; min-height:34px;">
         <button class="pill-tab ${corrFilter === "all" ? "active" : ""}" data-cfilt="all">All (${activeCorrs.length})</button>
         ${streakCnt ? `<button class="pill-tab ${corrFilter === "streak" ? "active" : ""}" data-cfilt="streak">🔥 Multi-Day (${streakCnt})</button>` : ""}
         <button class="pill-tab ${corrFilter === "consistency" ? "active" : ""}" data-cfilt="consistency">🧠 7–21D</button>
         <button class="pill-tab ${corrFilter === "lagged" ? "active" : ""}" data-cfilt="lagged">⏱️ 1–3D Lag</button>
         <button class="pill-tab ${corrFilter === "same_day" ? "active" : ""}" data-cfilt="same_day">⚡ Same-Day</button>
       </div>`
    : "";

  let cardsHtml = "";
  if (corrTab === "active") {
    cardsHtml = filtered.length ? filtered.map((c) => {
      const isStreak = Boolean(c.is_streak_lag || c.window_type === "streak_lag");
      const winCls = isStreak ? "streak" : (c.is_consistency ? "cons" : (c.window_type === "same_day" ? "same" : "lag"));
      const winIco = isStreak ? "🔥" : (c.is_consistency ? "🧠" : (c.window_type === "same_day" ? "⚡" : "⏱️"));
      const confCls = c.confidence === "High" ? "hot" : (c.confidence === "Moderate" ? "period" : "");
      const homeTag = c.home_check === "holds" ? `<span class="ins-tag ok">Holds at home ✓</span>` : (c.home_check === "travel_confounded" ? `<span class="ins-tag warn">Travel-linked ⚠️</span>` : "");
      const gr = c.granger;
      const grTag = gr && gr.tag === "driver"
        ? `<span class="ins-tag ok" title="X yesterday predicts Y today stronger than reverse">${gr.label}</span>`
        : (gr && gr.tag === "reverse" ? `<span class="ins-tag warn" title="Y yesterday predicts X today stronger (possible reverse causality)">${gr.label}</span>`
          : (gr && gr.tag === "bidirectional" ? `<span class="ins-tag lag">${gr.label}</span>` : ""));
      const tfMap = c.is_consistency ? `roll_${c.roll_days || 14}` : `lag_${c.lag_days || 0}`;

      return `
        <div class="ins-corr-card">
          <div class="ins-corr-badges">
            <span class="ins-tag ${winCls}">${winIco} ${c.window_label}</span>
            <span class="streak-pill ${confCls}">${c.confidence}</span>
            ${grTag}
            ${homeTag}
            ${c.is_consistency_only ? `<span class="ins-tag cons">Consistency-only</span>` : ""}
          </div>
          <div class="ins-corr-head">${c.headline}</div>
          <div class="ins-corr-detail">${c.detail}</div>
          <div class="ins-corr-foot">
            <span class="source-sub">n=${c.n} · r=${c.r > 0 ? "+" : ""}${c.r} · p=${c.p_value}</span>
            <div class="cat-controls">
              <button class="mini-btn" data-plot-a="${c.predictor_key}" data-plot-b="${c.outcome_key}" data-plot-tf="${tfMap}">🔎 Plot</button>
              <button class="mini-btn danger" data-dismiss-id="${c.id}" data-dismiss-title="${c.headline.replace(/"/g, "&quot;")}" data-dismiss-detail="${c.window_label} · ${c.detail.replace(/"/g, "&quot;")}">✕ False</button>
            </div>
          </div>
        </div>
      `;
    }).join("") : `<div class="empty-hint" style="padding:12px 0; text-align:center;">No active correlations in this filter yet.</div>`;
  } else {
    cardsHtml = dismissedList.length ? dismissedList.map((d) => {
      const id = typeof d === "string" ? d : d.id;
      return `
        <div class="ins-corr-card dismissed">
          <div class="ins-corr-head" style="font-size:13px;">${(typeof d === "object" && d.title) || id}</div>
          ${typeof d === "object" && d.detail ? `<div class="ins-corr-detail">${d.detail}</div>` : ""}
          <div class="ins-corr-foot">
            <span class="source-sub">Marked false / ignored</span>
            <button class="mini-btn" data-restore-id="${id}">↺ Restore</button>
          </div>
        </div>
      `;
    }).join("") : `<div class="empty-hint" style="padding:12px 0; text-align:center;">No ignored or false correlations yet.</div>`;
  }

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🔗 Deep & Delayed Correlations</div>
          <div class="w2-sub">Same-day, 1–3D lags, 7–21D consistency & Granger direction</div>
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

function renderHomeVsTravelCard(ins) {
  const ht = ins.home_vs_travel;
  if (!ht || !ht.metrics || !ht.metrics.length) return "";
  const rows = ht.metrics.map((m) => `
    <div class="ht-row">
      <span class="ht-lbl">${m.label}</span>
      <span class="ht-val">${fmtVal(m.home_avg, m.unit)}</span>
      <span class="ht-val">${fmtVal(m.travel_avg, m.unit)}</span>
      <span class="ht-diff"><span class="delta-pill ${Math.abs(m.diff) < 0.05 ? "" : (m.favorable ? "delta-good" : "delta-warn")}" style="margin:0;">${m.diff > 0 ? "+" : ""}${fmtVal(m.diff, m.unit)}</span></span>
    </div>
  `).join("");
  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">✈️ Home vs. Traveling</div>
          <div class="w2-sub">${ht.home_city || "Home"} (${ht.home_days}d) vs. On the road (${ht.travel_days}d)</div>
        </div>
      </div>
      <div class="ht-row ht-head"><span class="ht-lbl">Metric</span><span class="ht-val">Home</span><span class="ht-val">Travel</span><span class="ht-diff">Diff</span></div>
      ${rows}
    </div>
  `;
}

function renderDayOfWeekCard(ins) {
  const dow = ins.day_of_week;
  if (!dow || !Object.keys(dow).length) return "";
  const keys = Object.keys(dow);
  if (!dow[dowMetric]) dowMetric = keys[0];
  const cur = dow[dowMetric];
  const vals = cur.days;
  const nums = vals.filter((x) => x !== null && x !== undefined);
  if (!nums.length) return "";
  const maxV = Math.max(...nums, 0.01), minV = Math.min(...nums);
  const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const hiIdx = vals.indexOf(maxV), loIdx = vals.indexOf(minV);
  const opts = keys.map((k) => `<option value="${k}" ${k === dowMetric ? "selected" : ""}>${dow[k].label}</option>`).join("");
  const bars = vals.map((v, i) => `
    <div class="bar-slot" title="${labels[i]}: ${fmtVal(v, cur.unit)}">
      <div class="bar-fill tier-${v !== null ? (i === hiIdx ? "green" : (i === loIdx ? "yellow" : "info")) : "none"}" style="height:${(v !== null ? Math.max(8, (v / maxV) * 100) : 4).toFixed(1)}%">
        ${v !== null ? `<span class="bar-val-float">${fmtVal(v, "")}</span>` : ""}
      </div>
    </div>
  `).join("");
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

function renderSandboxCard() {
  const catalog = getCatalog();
  if (!catalog.length) return "";
  const catMap = getCatalogMap();
  if (!catMap[sbKeyA]) sbKeyA = catalog[0].key;
  if (!catMap[sbKeyB]) sbKeyB = (catalog[1] || catalog[0]).key;
  const itemA = catMap[sbKeyA], itemB = catMap[sbKeyB];

  const fullSeq = getSeries(localDateStr(0), sbRange + 25);
  const rawA = fullSeq.map((w) => (w.data.v[sbKeyA] === undefined || w.data.v[sbKeyA] === null) ? null : Number(w.data.v[sbKeyA]));
  const rawB = fullSeq.map((w) => (w.data.v[sbKeyB] === undefined || w.data.v[sbKeyB] === null) ? null : Number(w.data.v[sbKeyB]));
  const transA = fullSeq.map((_, i) => {
    if (sbTransform.startsWith("lag_")) {
      const lag = Number(sbTransform.split("_")[1]);
      return i - lag >= 0 ? rawA[i - lag] : null;
    }
    const win = Number(sbTransform.split("_")[1]);
    const sl = [];
    for (let j = Math.max(0, i - win + 1); j <= i; j++) if (rawA[j] !== null) sl.push(rawA[j]);
    return sl.length >= Math.ceil(win * 0.5) ? sl.reduce((a, b) => a + b, 0) / sl.length : null;
  });

  const viewSeq = fullSeq.slice(-sbRange), viewA = transA.slice(-sbRange), viewB = rawB.slice(-sbRange);
  const sp = computeSpearmanJS(viewA, viewB);
  const numA = viewA.filter((x) => x !== null), numB = viewB.filter((x) => x !== null);
  const W = 340, H = 128, padL = 32, padR = 32, padT = 12, padB = 20;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const xOf = (i) => padL + (viewSeq.length > 1 ? (i / (viewSeq.length - 1)) * plotW : plotW / 2);

  let chartSvg = `<div class="empty-hint" style="padding:18px 0; text-align:center;">Not enough overlapping data in ${sbRange}D.</div>`;
  if (numA.length >= 2 && numB.length >= 2) {
    let minA = Math.min(...numA), maxA = Math.max(...numA), minB = Math.min(...numB), maxB = Math.max(...numB);
    const padA = Math.max((maxA - minA) * 0.12, 0.5), padB = Math.max((maxB - minB) * 0.12, 0.5);
    minA -= padA; maxA += padA; minB -= padB; maxB += padB;
    const yA = (v) => padT + (1 - (v - minA) / (maxA - minA)) * plotH;
    const yB = (v) => padT + (1 - (v - minB) / (maxB - minB)) * plotH;
    const toPaths = (arr, yFn) => {
      const segs = []; let cur = [];
      arr.forEach((v, i) => { if (v !== null) cur.push(`${xOf(i).toFixed(1)},${yFn(v).toFixed(1)}`); else if (cur.length) { segs.push(cur); cur = []; } });
      if (cur.length) segs.push(cur);
      return segs;
    };
    chartSvg = `
      <svg class="line-svg" viewBox="0 0 ${W} ${H}">
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(51,65,85,0.45)" stroke-width="0.8" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(51,65,85,0.55)" stroke-width="0.8" />
        <text x="${padL - 4}" y="${padT + 4}" text-anchor="end" fill="#38bdf8" font-size="8.5">${fmtVal(maxA, "")}</text>
        <text x="${padL - 4}" y="${padT + plotH + 2}" text-anchor="end" fill="#38bdf8" font-size="8.5">${fmtVal(minA, "")}</text>
        <text x="${W - padR + 4}" y="${padT + 4}" text-anchor="start" fill="#22c55e" font-size="8.5">${fmtVal(maxB, "")}</text>
        <text x="${W - padR + 4}" y="${padT + plotH + 2}" text-anchor="start" fill="#22c55e" font-size="8.5">${fmtVal(minB, "")}</text>
        ${toPaths(viewA, yA).map((p) => `<polyline fill="none" stroke="#38bdf8" stroke-width="1.8" points="${p.join(" ")}" />`).join("")}
        ${toPaths(viewB, yB).map((p) => `<polyline fill="none" stroke="#22c55e" stroke-width="1.8" points="${p.join(" ")}" />`).join("")}
        <text x="${padL}" y="${H - 4}" text-anchor="start" fill="#94a3b8" font-size="9">${formatShortDate(viewSeq[0].date)}</text>
        <text x="${W - padR}" y="${H - 4}" text-anchor="end" fill="#94a3b8" font-size="9">${formatShortDate(viewSeq[viewSeq.length - 1].date)}</text>
      </svg>
    `;
  }

  const optsOf = (sel) => catalog.map((c) => `<option value="${c.key}" ${c.key === sel ? "selected" : ""}>${c.label}</option>`).join("");
  const tfOpts = [
    ["lag_0", "Same-day (0d)"], ["lag_1", "Lag +1 day"], ["lag_2", "Lag +2 days"], ["lag_3", "Lag +3 days"],
    ["roll_7", "7D consistency avg"], ["roll_14", "14D consistency avg"], ["roll_21", "21D consistency avg"]
  ].map(([v, l]) => `<option value="${v}" ${v === sbTransform ? "selected" : ""}>${l}</option>`).join("");

  return `
    <div class="w2-card" id="sandboxCard">
      <div class="w2-head">
        <div>
          <div class="w2-title">🔬 Dual-Metric Sandbox</div>
          <div class="w2-sub">Compare any two metrics with lags or 7–21D rolling windows</div>
        </div>
        <span class="streak-pill ${sp && Math.abs(sp.r) >= 0.3 ? "period" : ""}">${sp ? `r = ${sp.r >= 0 ? "+" : ""}${sp.r.toFixed(2)} (n=${sp.n})` : "r = —"}</span>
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
      <div class="line-legend"><span><span style="color:#38bdf8;">—</span> ${itemA.label} · <span style="color:#22c55e;">—</span> ${itemB.label}</span></div>
    </div>
  `;
}

function renderPixelGridCard() {
  const catalog = getCatalog(), catMap = getCatalogMap();
  const seq = getSeries(localDateStr(0), 91);
  const blanks = Array(seq[0].dowMon).fill(`<div class="px-cell empty"></div>`).join("");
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
        tip = `${w.date}: ${hit}/${tot} core goals`;
      }
    } else if (item) {
      const val = w.data.v[item.key];
      const ev = evaluateItemForDay(item, w.data, baseStats);
      tier = item.is_binary && val === 0 ? "none" : ev.tier;
      tip = `${w.date}: ${val !== undefined ? fmtVal(val, item.unit) : "No data"}`;
    }
    return `<div class="px-cell clickable tier-${tier}" data-px-jump="${w.date}" title="${tip} · Tap to view"></div>`;
  }).join("");

  const quickChoices = [
    ["goal_score", "Daily Goal Score"], ["mood", "Mood"], ["energy", "Energy"],
    ["sleep_score", "Sleep Score"], ["steps", "Steps"], ["hrv", "HRV"],
    ...catalog.filter((c) => c.is_binary).slice(0, 12).map((c) => [c.key, `Tag: ${c.label}`])
  ];
  const opts = quickChoices.filter(([k]) => k === "goal_score" || catMap[k])
    .map(([k, l]) => `<option value="${k}" ${k === pixelMetric ? "selected" : ""}>${l}</option>`).join("");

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
      <div class="line-legend" style="margin-top:8px;"><span>${formatShortDate(seq[0].date)} – ${formatShortDate(seq[seq.length - 1].date)}</span><span>91 days</span></div>
    </div>
  `;
}

export function renderInsightsTab() {
  const container = document.getElementById("view-insights");
  const ins = state.insightsData;
  const hasV2 = ins && ins.schema_version >= 2;
  const hasAny = ins && ins.schema_version >= 1;

  const subNav = `
    <div class="ins-subnav">
      <button class="ins-sub-btn ${activeSubTab === "overview" ? "active" : ""}" data-ins-tab="overview">Brief</button>
      <button class="ins-sub-btn ${activeSubTab === "deep" ? "active" : ""}" data-ins-tab="deep">Deep</button>
      <button class="ins-sub-btn ${activeSubTab === "charts" ? "active" : ""}" data-ins-tab="charts">Chart Lab</button>
      <button class="ins-sub-btn ${activeSubTab === "ml" ? "active" : ""}" data-ins-tab="ml">ML</button>
      <button class="ins-sub-btn ${activeSubTab === "experiments" ? "active" : ""}" data-ins-tab="experiments">Lab</button>
      <button type="button" class="mini-btn ask-data-btn" id="openAskDataBtn">💬 Ask</button>
    </div>
  `;

  const syncPrompt = `
    <div class="w2-card" style="text-align:center; padding:20px 14px;">
      <div style="font-size:26px; margin-bottom:6px;">🔄</div>
      <div class="source-name" style="margin-bottom:4px;">${hasAny ? "Updated analytics ready" : "No insights cached yet"}</div>
      <div class="source-sub">Run <code>python3 analyze.py</code> in <b>personal_tracker</b> and tap <b>Sync with GitHub</b> on the Log tab to pull the latest reports.</div>
    </div>
  `;

  let bodyHtml = "";
  if (activeSubTab === "overview") {
    bodyHtml = hasAny
      ? [
          renderBriefRangeBar(ins),
          renderHealthReportCard(ins),
          renderSmartTipsCard(ins),
          briefRange === "1d" ? renderExercisePlannerCard(ins) : "",
          renderRecapCard(ins),
          renderWatchlistCard(ins),
          briefRange !== "1d" ? renderHomeVsTravelCard(ins) : "",
          briefRange !== "1d" ? renderDayOfWeekCard(ins) : ""
        ].filter(Boolean).join("")
      : syncPrompt;
  } else if (activeSubTab === "deep") {
    bodyHtml = hasV2
      ? [
          renderPartialDriversCard(ins, mvOutcome),
          renderCorrelationsSection(ins),
          renderSynergiesCard(ins),
          renderDoseResponseCard(ins, cliffIdx),
          renderImpulseResponseCard(ins, irIdx),
          renderRegimeShiftsCard(ins)
        ].filter(Boolean).join("")
      : (hasAny ? syncPrompt + renderCorrelationsSection(ins) : syncPrompt);
  } else if (activeSubTab === "charts") {
    const hasDash = state.dashboardData && state.dashboardData.days && state.dashboardData.days.length;
    bodyHtml = hasDash ? renderChartLabCard() : syncPrompt;
  } else if (activeSubTab === "ml") {
    const hasDash = state.dashboardData && state.dashboardData.days && state.dashboardData.days.length;
    bodyHtml = [
      hasV2 ? renderForecasterCard(ins, fcSliders) : syncPrompt,
      hasV2 ? renderDayAnatomyCard(ins, anatOutcome) : "",
      hasV2 ? renderArchetypesCard(ins) : "",
      
      hasDash ? renderPixelGridCard() : ""
    ].filter(Boolean).join("");
  } else if (activeSubTab === "experiments") {
    bodyHtml = renderExperimentsTab(ins, showNewExpForm);
  }

  container.innerHTML = subNav + bodyHtml;

  container.querySelectorAll("[data-ins-tab]").forEach((b) => {
    b.onclick = () => { activeSubTab = b.dataset.insTab; renderInsightsTab(); window.scrollTo(0, 0); };
  });
  container.querySelectorAll("[data-brief-range]").forEach((b) => {
    b.onclick = () => { briefRange = b.dataset.briefRange; renderInsightsTab(); };
  });
  const aiRefBtn = document.getElementById("forceAiRefreshBtn");
  if (aiRefBtn) {
    aiRefBtn.onclick = async () => {
      if (aiRefreshBusy) return;
      aiRefreshBusy = true;
      const targetScope = briefRange;
      aiRefreshMsg = `Starting ${targetScope.toUpperCase()} refresh…`;
      renderInsightsTab();
      try {
        const res = await forceAIRefresh(targetScope, (msg) => {
          aiRefreshMsg = msg;
          const stEl = document.getElementById("forceAiStatus");
          if (stEl) { stEl.textContent = msg; stEl.classList.remove("hidden"); }
        });
        aiRefreshMsg = res.ok ? `✓ ${res.msg}` : `⚠ ${res.msg}`;
      } catch (err) {
        aiRefreshMsg = `⚠ Refresh failed: ${err.message || err}`;
      } finally {
        aiRefreshBusy = false;
        renderInsightsTab();
      }
    };
  }
  container.querySelectorAll("[data-ctab]").forEach((b) => {
    b.onclick = () => { corrTab = b.dataset.ctab; renderInsightsTab(); };
  });
  container.querySelectorAll("[data-cfilt]").forEach((b) => {
    b.onclick = () => { corrFilter = b.dataset.cfilt; renderInsightsTab(); };
  });
  container.querySelectorAll("[data-dismiss-id]").forEach((b) => {
    b.onclick = () => dismissInsight(b.dataset.dismissId, b.dataset.dismissTitle || "", b.dataset.dismissDetail || "");
  });
  container.querySelectorAll("[data-restore-id]").forEach((b) => {
    b.onclick = () => restoreInsight(b.dataset.restoreId);
  });
  container.querySelectorAll("[data-plot-a]").forEach((b) => {
    b.onclick = () => {
      openInChartLab(b.dataset.plotA, b.dataset.plotB, b.dataset.plotTf || "lag_0");
      activeSubTab = "charts";
      renderInsightsTab();
      window.scrollTo(0, 0);
    };
  });

  const mvSel = document.getElementById("mvOutcomeSel");
  if (mvSel) mvSel.onchange = (e) => { mvOutcome = e.target.value; renderInsightsTab(); };
  container.querySelectorAll("[data-cliff-idx]").forEach((b) => {
    b.onclick = () => { cliffIdx = Number(b.dataset.cliffIdx); renderInsightsTab(); };
  });
  container.querySelectorAll("[data-ir-idx]").forEach((b) => {
    b.onclick = () => { irIdx = Number(b.dataset.irIdx); renderInsightsTab(); };
  });
  const anatSel = document.getElementById("anatOutcomeSel");
  if (anatSel) anatSel.onchange = (e) => { anatOutcome = e.target.value; renderInsightsTab(); };

  if (hasV2 && activeSubTab === "ml") {
    updateForecasterReadout(ins, fcSliders);
    container.querySelectorAll("[data-fc-key]").forEach((inp) => {
      inp.oninput = () => {
        const k = inp.dataset.fcKey;
        const val = Number(inp.value);
        fcSliders[k] = val;
        const f = (ins.forecaster.features || []).find((x) => x.key === k);
        const lblEl = document.getElementById(`fcVal_${k}`);
        if (lblEl && f) {
          lblEl.textContent = f.unit === "clock" ? fmtClock(val) : (f.unit === "flag" ? (val >= 1 ? "Yes" : "No") : fmtVal(val, f.unit));
        }
        updateForecasterReadout(ins, fcSliders);
      };
    });
    const resetBtn = document.getElementById("fcResetBtn");
    if (resetBtn) resetBtn.onclick = () => { fcSliders = {}; renderInsightsTab(); };
  }

  if (activeSubTab === "charts") { bindChartLabHandlers(container, renderInsightsTab); }
  if (activeSubTab === "experiments") {
    bindExperimentHandlers(container, renderInsightsTab, (v) => { showNewExpForm = v; });
  }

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
    el.onclick = () => { appView.activeTab = "overview"; setCurrentDate(el.dataset.pxJump); };
  });
}
if (!window.__askDataDelegated) {
  window.__askDataDelegated = true;
  document.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    if (t.closest("#openAskDataBtn")) {
      openAskDataDrawer();
      return;
    }
    const discussBtn = t.closest("[data-tip-discuss]");
    if (discussBtn) {
      openAskDataDrawer(discussBtn.dataset.tipDiscuss || "");
      return;
    }
    const ctaBtn = t.closest("[data-tip-action]");
    if (ctaBtn) {
      const act = ctaBtn.dataset.tipAction || "open_log";
      const target = ctaBtn.dataset.tipTarget || "";
      if (act === "ask_data") {
        openAskDataDrawer(ctaBtn.dataset.tipAsk || "");
        return;
      }
      setCurrentDate(localDateStr(0));
      const logNav = document.querySelector('[data-tab="log"], .nav-btn[data-view="log"], #navLog');
      if (logNav) logNav.click();
      setTimeout(() => {
        if (act === "add_metric") {
          const b = document.getElementById("toggleAddMetricBtn") || document.getElementById("addMetricToggle");
          if (b && !b.classList.contains("active")) b.click();
          const inp = document.getElementById("newMetricInput");
          if (inp && target) { inp.value = target; inp.dispatchEvent(new Event("input")); inp.focus(); }
        } else if (act === "add_tag") {
          const b = document.getElementById("toggleAddTagBtn") || document.getElementById("addTagToggle");
          if (b && !b.classList.contains("active")) b.click();
          const inp = document.getElementById("newTagInput");
          if (inp && target) { inp.value = target; inp.focus(); }
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
      }, 90);
    }
  });
}
