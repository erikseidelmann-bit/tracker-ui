import {
  state, appView, OVERVIEW_CATEGORIES, localDateStr, formatDisplayDate, formatShortDate,
  getCatalog, getCatalogMap, getHeroMetrics, getOrderedCategories, isMetricOnMain,
  isDateProtected, toggleProtectedDate, getMergedDay, getBaselineStats,
  getEffectiveGoalObj, evaluateItemForDay, computeStreakForMetric,
  shiftCurrentDate, setCurrentDate, markConfigPending, formatRelativeTime, forceAIRefresh, getDynamicGoalSpec, getDefaultGoalMode, computeTargetTripStatus, getTargetEventsList, getUpcomingTravelList
} from "./state.js";
import { getBuiltinTarget, getBiometricBandMode } from "./targets.js";
import {
  renderReadinessCard, renderVitalsModules, renderSleepModules,
  renderActivityTopModules, renderActivityBottomModules
} from "./modules.js";
import { renderNutritionTopModules } from "./nutrition.js";

let drillCategory = null;
let chartRange = 7;          // 1 | 7 | 30 | 90
let drillViewMode = "chart"; // "chart" | "heatmap"
let excludeToday = true;
let briefExpanded = false;
let balanceExpanded = false;
const CUMULATIVE_TODAY_KEYS = new Set(["steps", "active_kcal", "intensity_mins", "floors", "water_l", "calories_in", "protein_g", "fiber_g", "distance_km"]);

function isCalmTodayPacing(item, selDate, ev) {
  if (!item || !ev || selDate !== localDateStr(0)) return false;
  if (new Date().getHours() >= 16) return false;
  if (!CUMULATIVE_TODAY_KEYS.has(item.key)) return false;
  if (ev.dir === "lte") return false;
  return ev.tier === "red" || ev.tier === "yellow";
}

function renderTargetTripStrip() {
  const events = getTargetEventsList().filter((e) => e.daysOut >= -1);
  const trip = events[0] || null;
  const moreCount = Math.max(0, events.length - 1);
  const soonTravel = getUpcomingTravelList().find((t) => t.state === "in_progress" || (t.state === "upcoming" && t.daysUntilStart <= 3));
  if (!trip && !soonTravel) return "";
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const parts = [];
  if (trip) {
    const badge = trip.daysOut === 0 ? "Event Day" : (trip.daysOut > 0 ? `T-${trip.daysOut}d` : "Post-Event");
    const moreTxt = moreCount > 0 ? ` (+${moreCount} more)` : "";
    parts.push(`<span class="trip-strip-main">🏔️ <b>${esc(trip.name)}</b> · ${badge} · ${formatShortDate(trip.date)}${moreTxt}</span>`);
  }
  if (soonTravel) {
    const trTxt = soonTravel.state === "in_progress" ? "In progress" : `in ${soonTravel.daysUntilStart}d`;
    parts.push(`<span class="travel-chip">✈️ ${esc(soonTravel.label)} · ${trTxt}</span>`);
  }
  return `
    <div class="trip-strip" id="ovTripStrip" title="Open AI Fitness Coach">
      ${parts.join("")}
      <span class="drift-strip-chev">›</span>
    </div>
  `;
}

function renderLifeBalanceCard() {
  const lb = state.insightsData && state.insightsData.life_balance;
  if (!lb || !Array.isArray(lb.pillars) || !lb.pillars.length) return "";
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const tiles = lb.pillars.map((p) => {
    const sc = p.score;
    const tier = sc === null || sc === undefined ? "info" : (sc >= 75 ? "green" : (sc >= 55 ? "yellow" : "red"));
    const dCls = p.delta > 0 ? "up" : (p.delta < 0 ? "down" : "flat");
    const dTxt = p.delta === null || p.delta === undefined ? "—" : (p.delta === 0 ? "flat" : `${p.delta > 0 ? "+" : ""}${p.delta}`);
    return `
      <div class="balance-tile tier-${tier}">
        <div class="balance-ico">${p.icon || "•"}</div>
        <div class="balance-score">${sc ?? "—"}</div>
        <div class="balance-lbl">${esc(p.label)}</div>
        <div class="balance-delta ${dCls}">${dTxt}</div>
      </div>
    `;
  }).join("");

  let drawerHtml = "";
  if (balanceExpanded) {
    const diags = lb.pillars.map((p) => `
      <div class="balance-diag-row">
        <span>${p.icon || "•"} <b>${esc(p.label)}</b></span>
        <span class="balance-diag-note">${esc(p.note || "")}</span>
      </div>
    `).join("");
    const fItems = (lb.forming || []).length
      ? lb.forming.map((it) => `<div class="balance-habit-item"><span>${esc(it.label)}</span><span class="balance-delta up">${esc(it.delta_text)}</span></div>`).join("")
      : `<div class="source-sub">Steady week</div>`;
    const sItems = (lb.slipping || []).length
      ? lb.slipping.map((it) => `<div class="balance-habit-item"><span>${esc(it.label)}</span><span class="balance-delta down">${esc(it.delta_text)}</span></div>`).join("")
      : `<div class="source-sub">Nothing slipping ✓</div>`;
    let recompHtml = "";
    if (lb.recomp && lb.recomp.latest_weight !== undefined) {
      const rc = lb.recomp;
      const d14 = rc.delta_14d !== null && rc.delta_14d !== undefined ? `${rc.delta_14d > 0 ? "+" : ""}${rc.delta_14d} ${rc.unit} (14D)` : "";
      const tdee = rc.implied_tdee ? `Est. TDEE: <b>${rc.implied_tdee} kcal</b>` : (rc.weigh_ins_30d < 3 ? "Log weight 2–3x/wk for TDEE" : "Needs 6+ food logs for TDEE");
      recompHtml = `
        <div class="balance-recomp-strip">
          <span>⚖️ <b>${rc.latest_weight} ${rc.unit}</b> (trend ${rc.trend_weight} ${rc.unit})${d14 ? ` · ${d14}` : ""}</span>
          <span>${tdee}</span>
        </div>
      `;
    }
    drawerHtml = `
      <div class="balance-drawer" id="balanceDrawerBody">
        <div class="balance-diag-list">${diags}</div>
        <div class="balance-habits-grid">
          <div class="balance-habit-col">
            <div class="balance-habit-hdr up">↑ Forming (14D)</div>
            ${fItems}
          </div>
          <div class="balance-habit-col">
            <div class="balance-habit-hdr down">↓ Slipping (14D)</div>
            ${sItems}
          </div>
        </div>
        ${recompHtml}
      </div>
    `;
  }

  return `
    <div class="balance-card" id="lifeBalanceCard">
      <div class="balance-head">
        <span class="balance-title">⚖️ 5-Pillar Weekly Balance</span>
        <span class="balance-sub">${esc(lb.window_label || "Last 7D vs Prior 7D")} ${balanceExpanded ? "▴" : "▾"}</span>
      </div>
      <div class="balance-grid">${tiles}</div>
      ${drawerHtml}
    </div>
  `;
}
let vitalsOverlayMetric = "hrv";
let activityLoadMode = "auto";
let nutrSortMode = "default"; // "default" | "lowest"
let drillQuery = "";
let expandedKeys = new Set();
let expandAllExtra = false;

let modalCat = "all";
let modalQuery = "";
let draftGoals = {};
let draftMain = {};
let draftHero = [];
let draftOrder = [];

function fmtVal(val, unit = "", isBinary = false) {
  if (val === null || val === undefined || val === "") return isBinary ? "No" : "—";
  if (isBinary) return Number(val) >= 1 ? "Yes" : "No";
  const n = Number(val);
  if (isNaN(n)) return String(val);
  if (unit === "" && Math.abs(n) >= 1000) return Math.round(n).toLocaleString();
  const s = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  if (unit === "/10") return `${s}/10`;
  if (unit === "%" || unit === "°C") return `${s}${unit}`;
  return `${s}${unit ? " " + unit : ""}`;
}

function fmtCompact(val, unit = "") {
  if (val === null || val === undefined || val === "") return "—";
  const n = Number(val);
  if (isNaN(n)) return String(val);
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1)}k`;
  const s = Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
  return `${s}${["h", "L", "m", "%", "g"].includes(unit) ? unit : ""}`;
}

function binaryBadgeHtml(val, large = false, ev = null) {
  const cls = large ? "bin-badge-lg" : "bin-badge";
  const isOn = Number(val) >= 1;
  if (ev && ev.hit !== null && ev.hit !== undefined) {
    if (ev.hit) return `<span class="${cls} yes" title="Goal hit">✓</span>`;
    const missCls = ev.tier === "red" ? "bad" : "no";
    return `<span class="${cls} ${missCls}" title="Goal missed">✕</span>`;
  }
  return isOn
    ? `<span class="${cls} neutral-on" title="Logged">●</span>`
    : `<span class="${cls} neutral-off" title="Not logged">–</span>`;
}

function ringSvg(pct, tier, mini = false) {
  const r = mini ? 13 : 26;
  const cx = mini ? 17 : 32;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.max(0, Math.min(1, pct)));
  const cls = mini ? "mini-ring" : "ring";
  const goldOutline = tier === "gold"
    ? `<circle class="${mini ? "mini-ring-outline-gold" : "ring-outline-gold"}" cx="${cx}" cy="${cx}" r="${r}"
         stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>`
    : "";
  return `
    <svg class="${cls}-svg" viewBox="0 0 ${cx * 2} ${cx * 2}">
      <circle class="${cls}-bg" cx="${cx}" cy="${cx}" r="${r}"></circle>
      ${goldOutline}
      <circle class="${cls}-fg ring-fg tier-${tier}" cx="${cx}" cy="${cx}" r="${r}"
        stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>
    </svg>
  `;
}

function getDateWindow(endDateStr, count) {
  const [y, m, d] = endDateStr.split("-").map(Number);
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(y, m - 1, d - i);
    const sy = dt.getFullYear();
    const sm = String(dt.getMonth() + 1).padStart(2, "0");
    const sd = String(dt.getDate()).padStart(2, "0");
    out.push({
      date: `${sy}-${sm}-${sd}`,
      weekday: dt.toLocaleDateString("en-US", { weekday: "narrow" }),
      dowMon: (dt.getDay() + 6) % 7,
      dayNum: dt.getDate(),
      monthShort: dt.toLocaleDateString("en-US", { month: "short" })
    });
  }
  return out;
}

function deltaPillHtml(item, val, endDateStr, base = null) {
  if (val === null || val === undefined || item.is_binary) return "";
  const b = base || getBaselineStats(item.key, endDateStr, 30);
  if (!b) return "";
  const diff = Number(val) - b.mean;
  const absDiff = Math.abs(diff);
  const threshold = Math.max(b.std * 0.4, Math.abs(b.mean) * 0.02, 0.05);
  if (absDiff < threshold) return `<span class="delta-pill">≈ 30D</span>`;

  const sign = diff > 0 ? "+" : "";
  const formatted = Math.abs(diff) >= 100
    ? `${sign}${Math.round(diff)}`
    : `${sign}${Math.round(diff * 10) / 10}`;

  const lowerIsBetter = item.default_dir === "lte" || ["rhr", "stress_avg", "sleep_avg_hr"].includes(item.key);
  let cls = "";
  if (["hrv", "sleep_score", "sleep_hours", "body_battery_max", "rhr", "stress_avg", "mood", "energy"].includes(item.key)) {
    const improved = lowerIsBetter ? diff < 0 : diff > 0;
    if (improved) cls = "delta-good";
    else cls = absDiff > b.std * 1.2 ? "delta-bad" : "delta-warn";
  }
  return `<span class="delta-pill ${cls}" title="30-day avg: ${fmtVal(b.mean, item.unit)}">${formatted} vs 30D</span>`;
}

function renderDateHeader() {
  const cur = appView.currentDate > localDateStr(0) ? localDateStr(0) : appView.currentDate;
  return `
    <div class="date-bar">
      <button class="icon-btn" id="ovPrevDay">◀</button>
      <div class="date-display-wrap">
        <span class="date-label">${formatDisplayDate(cur)}</span>
      </div>
      <button class="today-btn" id="ovTodayBtn">Today</button>
      <button class="icon-btn" id="ovNextDay" ${cur >= localDateStr(0) ? "disabled" : ""}>▶</button>
    </div>
  `;
}

function bindDateHeader() {
  const prev = document.getElementById("ovPrevDay");
  const next = document.getElementById("ovNextDay");
  const today = document.getElementById("ovTodayBtn");
  if (prev) prev.onclick = () => shiftCurrentDate(-1);
  if (next) next.onclick = () => { if (appView.currentDate < localDateStr(0)) shiftCurrentDate(1); };
  if (today) today.onclick = () => setCurrentDate(localDateStr(0));
}

let goalBreakdownExpanded = false;

function computeDailyGoalScore(catalog, day) {
  let hit = 0, total = 0;
  const items = [];
  catalog.forEach((item) => {
    const gObj = getEffectiveGoalObj(item, day);
    if (gObj.value === null || gObj.inPill === false) return;
    if (day.v[item.key] === undefined || day.v[item.key] === null) return;
    const ev = evaluateItemForDay(item, day, null);
    if (ev.hit !== null) {
      total++;
      if (ev.hit) hit++;
      items.push({
        key: item.key,
        label: item.label,
        unit: item.unit || "",
        is_binary: Boolean(item.is_binary),
        val: day.v[item.key],
        target: ev.target,
        labelRange: ev.labelRange || "",
        dir: ev.dir,
        hit: Boolean(ev.hit),
        tier: ev.tier || (ev.hit ? "green" : "red"),
        category: item.category,
      });
    }
  });
  items.sort((a, b) => Number(a.hit) - Number(b.hit));
  return { hit, total, items };
}

function renderGoalBreakdownDrawer(dailyScore) {
  if (!goalBreakdownExpanded || !dailyScore.items || !dailyScore.items.length) return "";
  const rows = dailyScore.items.map((it) => {
    const valTxt = it.is_binary
      ? (Number(it.val) >= 1 ? "Done" : "Not done")
      : (it.labelRange
          ? `${fmtCompact(it.val, it.unit)} / ${it.labelRange}${it.unit === "kcal" ? " kcal" : (it.unit ? " " + it.unit : "")}`
          : `${fmtCompact(it.val, it.unit)} ${it.dir === "lte" ? "≤" : "/"} ${fmtCompact(it.target, it.unit)}`);
    return `
      <div class="goal-bk-row" data-drill="${it.category}">
        <span class="goal-bk-left">
          <span class="health-dot tier-${it.tier}"></span>
          <span class="goal-bk-name">${it.label}</span>
        </span>
        <span class="goal-bk-val ${it.hit ? "hit" : "miss"}">${valTxt}</span>
      </div>
    `;
  }).join("");
  return `
    <div class="goal-bk-card">
      <div class="goal-bk-head">
        <span>Daily Goals Breakdown (${dailyScore.hit}/${dailyScore.total})</span>
        <button class="mini-btn" id="closeGoalBreakdownBtn">✕</button>
      </div>
      <div class="goal-bk-list">${rows}</div>
    </div>
  `;
}

function renderEnergyAndMacrosCompact(day) {
  const calIn = day.v.calories_in, calOut = day.v.total_kcal;
  let html = "";
  if (calIn !== undefined && calOut !== undefined) {
    const net = Math.round(calIn - calOut);
    html += `
      <div class="energy-balance-row">
        <span>In: <b>${Math.round(calIn).toLocaleString()}</b> kcal</span>
        <span>Burn: <b>${Math.round(calOut).toLocaleString()}</b> kcal</span>
        <span class="energy-net">Net: ${net > 0 ? "+" : ""}${net.toLocaleString()} kcal</span>
      </div>
    `;
  }
  const p = day.v.protein_g || 0, c = day.v.carbs_g || 0, f = day.v.fat_g || 0;
  const pK = p * 4, cK = c * 4, fK = f * 9, totK = pK + cK + fK;
  if (totK > 0) {
    const pPct = Math.round((pK / totK) * 100);
    const cPct = Math.round((cK / totK) * 100);
    const fPct = Math.max(0, 100 - pPct - cPct);
    html += `
      <div class="stages-bar">
        <div class="macro-p" style="width:${pPct}%"></div>
        <div class="macro-c" style="width:${cPct}%"></div>
        <div class="macro-f" style="width:${fPct}%"></div>
      </div>
      <div class="stages-legend">
        <span><i class="legend-dot macro-p"></i>Protein ${Math.round(p)}g (${pPct}%)</span>
        <span><i class="legend-dot macro-c"></i>Carbs ${Math.round(c)}g (${cPct}%)</span>
        <span><i class="legend-dot macro-f"></i>Fat ${Math.round(f)}g (${fPct}%)</span>
      </div>
    `;
  }
  return html;
}

function renderSleepStagesCompact(day) {
  if (!day.v.sleep_hours || day.v.sleep_hours <= 0) return "";
  const deep = day.v.deep_hours || 0, rem = day.v.rem_hours || 0,
        light = day.v.light_hours || 0, awake = day.v.awake_hours || 0;
  const tot = deep + rem + light + awake;
  if (tot <= 0) return "";
  const eff = day.v.sleep_efficiency !== undefined ? ` · ${day.v.sleep_efficiency}% eff.` : "";
  return `
    <div class="stages-bar">
      <div class="stage-deep" style="width:${(deep / tot * 100).toFixed(1)}%"></div>
      <div class="stage-rem" style="width:${(rem / tot * 100).toFixed(1)}%"></div>
      <div class="stage-light" style="width:${(light / tot * 100).toFixed(1)}%"></div>
      <div class="stage-awake" style="width:${(awake / tot * 100).toFixed(1)}%"></div>
    </div>
    <div class="stages-legend">
      <span><i class="legend-dot stage-deep"></i>Deep ${deep}h</span>
      <span><i class="legend-dot stage-rem"></i>REM ${rem}h</span>
      <span><i class="legend-dot stage-light"></i>Light ${light}h</span>
      <span><i class="legend-dot stage-awake"></i>Awake ${awake}h${eff}</span>
    </div>
  `;
}

let coachRefreshBusy = false;
let coachRefreshMsg = "";

document.addEventListener("click", async (e) => {
  const btn = e.target && e.target.closest ? e.target.closest("#refreshCoachBtn") : null;
  if (!btn || coachRefreshBusy) return;
  coachRefreshBusy = true;
  coachRefreshMsg = "Refreshing AI Coach…";
  renderOverviewTab();
  try {
    const res = await forceAIRefresh("coach", (msg) => {
      coachRefreshMsg = msg;
      const stEl = document.getElementById("coachRefreshStatus");
      if (stEl) { stEl.textContent = msg; stEl.classList.remove("hidden"); }
    });
    coachRefreshMsg = res.ok ? `✓ ${res.msg}` : `⚠ ${res.msg}`;
  } catch (err) {
    coachRefreshMsg = `⚠ Refresh failed: ${err.message || err}`;
  } finally {
    coachRefreshBusy = false;
    renderOverviewTab();
  }
});

function renderDailyNudgeCard(selDate) {
  const ins = state.insightsData || {};
  const nudge = ins.daily_nudge;
  if (!nudge || !nudge.message) return "";
  const todayStr = localDateStr(0);
  if (selDate !== todayStr && selDate !== nudge.as_of_date) return "";
  const isAI = nudge.source === "ai";
  const meta = ins.ai_meta || {};
  const ts = nudge.generated_at || meta.last_ai_at || ins.generated_at;
  const model = isAI ? (nudge.model || meta.model || "") : "";
  const tierCls = isAI
    ? (nudge.model_tier_ok === false ? "ai-tier-sub" : (nudge.model_tier_ok === true ? "ai-tier-ok" : ""))
    : "";
  const metaTxt = ts
    ? `Updated ${formatRelativeTime(ts)}${model ? ` · ${model}` : ""}`
    : (model ? model : "");
  return `
    <div class="nudge-card">
      <div class="nudge-head">
        <div class="nudge-title"><span>${nudge.icon || "✨"}</span><span>${nudge.focus_tag || "Today's Focus"}</span></div>
        <div style="display:flex; align-items:center; gap:6px;">
          <button class="mini-btn ai-refresh-btn" id="refreshCoachBtn" ${coachRefreshBusy ? "disabled" : ""} title="Refresh only Overview AI Coach">${coachRefreshBusy ? "…" : "↻"}</button>
          <span class="nudge-badge ${isAI ? "ai" : ""}">${isAI ? "✨ AI Coach" : "⚡ Daily Focus"}</span>
        </div>
      </div>
      <div class="nudge-msg">${nudge.message}</div>
      ${coachRefreshMsg ? `<div class="nudge-status" id="coachRefreshStatus">${coachRefreshMsg}</div>` : `<div class="nudge-status hidden" id="coachRefreshStatus"></div>`}
      ${metaTxt ? `<div class="nudge-meta ${tierCls}">${metaTxt}</div>` : ""}
    </div>
  `;
}


function renderYesterdayRecapCard(selDate) {
  const ins = state.insightsData || {};
  const rec = ins.yesterday_recap;
  if (!rec || ((!rec.did_well || !rec.did_well.length) && (!rec.didnt_do_well || !rec.didnt_do_well.length))) return "";
  const todayStr = localDateStr(0);
  if (selDate !== todayStr && selDate !== rec.as_of_date && selDate !== rec.recap_date) return "";
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const isAI = rec.source === "ai";
  const ts = rec.generated_at || ins.generated_at;
  const model = isAI ? (rec.model || "") : "";
  const tierCls = isAI
    ? (rec.model_tier_ok === false ? "ai-tier-sub" : (rec.model_tier_ok === true ? "ai-tier-ok" : ""))
    : "";
  const metaTxt = ts
    ? `Updated ${formatRelativeTime(ts)}${model ? ` · ${model}` : ""}`
    : model;
  const wellItems = (rec.did_well || []).map((b) => `<li>${esc(b)}</li>`).join("");
  const missItems = (rec.didnt_do_well || []).map((b) => `<li>${esc(b)}</li>`).join("");
  const dateLbl = rec.recap_date ? formatShortDate(rec.recap_date) : "Yesterday";
  return `
    <div class="nudge-card yday-card">
      <div class="nudge-head">
        <div class="nudge-title"><span>🗓️</span><span>Yesterday Recap · ${esc(dateLbl)}</span></div>
        <span class="nudge-badge ${isAI ? "ai" : ""}">${isAI ? "✨ Recap" : "📊 Recap"}</span>
      </div>
      ${rec.headline ? `<div class="yday-headline">${esc(rec.headline)}</div>` : ""}
      <div class="yday-cols">
        ${wellItems ? `<div class="yday-col well"><div class="yday-col-hdr">✓ Did Well</div><ul>${wellItems}</ul></div>` : ""}
        ${missItems ? `<div class="yday-col miss"><div class="yday-col-hdr">✕ Didn't Do Well</div><ul>${missItems}</ul></div>` : ""}
      </div>
      ${rec.takeaway ? `<div class="yday-takeaway">${esc(rec.takeaway)}</div>` : ""}
      ${metaTxt ? `<div class="nudge-meta ${tierCls}">${metaTxt}</div>` : ""}
    </div>
  `;
}

function ovShiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function renderPhysioDriftStrip(selDate) {
  // Subtle 1-line strip shown ONLY when 3+ overnight vitals drift negatively across the last 3 days
  const checks = [
    { key: "hrv", label: "HRV", dir: "gte", unit: "ms", pctMode: true, minAbs: 2.5 },
    { key: "rhr", label: "RHR", dir: "lte", unit: "bpm", pctMode: false, minAbs: 1.5 },
    { key: "sleep_avg_stress", label: "Sleep Stress", dir: "lte", unit: "", pctMode: true, minAbs: 2.0 },
    { key: "sleep_avg_resp", label: "Resp", dir: "lte", unit: "rpm", pctMode: false, minAbs: 0.4 },
    { key: "sleep_avg_spo2", label: "SpO2", dir: "gte", unit: "%", pctMode: false, minAbs: 0.6 },
  ];
  const recentDates = [ovShiftDateStr(selDate, -2), ovShiftDateStr(selDate, -1), selDate];
  const recentDays = recentDates.map((d) => getMergedDay(d));
  const drifted = [];

  for (const c of checks) {
    const base = getBaselineStats(c.key, selDate, 30);
    if (!base || base.mean === null || base.mean === undefined || base.n < 7) continue;
    const vals = recentDays.map((d) => d && d.v ? d.v[c.key] : null).filter((x) => x !== null && x !== undefined).map(Number);
    if (vals.length < 2) continue;
    const mean3 = vals.reduce((a, b) => a + b, 0) / vals.length;
    const diff = mean3 - base.mean;
    const sd = base.std && base.std > 0.01 ? base.std : Math.max(Math.abs(base.mean) * 0.06, 0.5);
    const badDiff = c.dir === "gte" ? -diff : diff;
    const z = badDiff / sd;
    if (z >= 0.65 && badDiff >= c.minAbs) {
      let tagTxt;
      if (c.pctMode && Math.abs(base.mean) > 0.1) {
        const pct = Math.round((diff / base.mean) * 100);
        tagTxt = `${c.label} ${pct >= 0 ? "+" : ""}${pct}%`;
      } else {
        const rd = Math.round(diff * 10) / 10;
        tagTxt = `${c.label} ${rd >= 0 ? "+" : ""}${rd}${c.unit ? " " + c.unit : ""}`;
      }
      drifted.push(tagTxt);
    }
  }

  if (drifted.length < 3) return "";
  return `
    <div class="drift-strip" data-drill="vitals" title="3-day rolling average vs. your 30-day baseline — tap to open Recovery & Vitals">
      <span class="drift-strip-ico">📉</span>
      <span class="drift-strip-txt"><b>3-Day Vital Drift:</b> ${drifted.join(" · ")}</span>
      <span class="drift-strip-chev">›</span>
    </div>
  `;
}

function renderSummaryView(container, day, selDate) {
  const catalog = getCatalog();
  const catMap = getCatalogMap();
  const protInfo = isDateProtected(selDate);
  const dailyScore = computeDailyGoalScore(catalog, day);

  let scoreCls = "tier-info";
  if (dailyScore.total > 0) {
    const pct = dailyScore.hit / dailyScore.total;
    if (pct >= 1.0) scoreCls = "tier-gold";
    else if (pct >= 0.7) scoreCls = "tier-green";
    else if (pct >= 0.45) scoreCls = "tier-yellow";
    else scoreCls = "tier-red";
  }

  const heroHtml = getHeroMetrics().map((key) => {
    const item = catMap[key];
    if (!item) return "";
    const val = day.v[key];
    const base = getBiometricBandMode(item) ? getBaselineStats(item.key, selDate, 30) : null;
    const evRaw = evaluateItemForDay(item, day, base);
    const calm = isCalmTodayPacing(item, selDate, evRaw);
    const ev = calm ? { ...evRaw, tier: "info" } : evRaw;
    const subTarget = calm
      ? "In progress"
      : (item.is_binary
        ? (Number(val) >= 1 ? "Done" : "Not logged")
        : (ev.labelRange ? `${ev.labelRange}${item.unit === "kcal" ? "" : item.unit}` : (ev.target !== undefined ? `${ev.dir === "lte" ? "≤" : "/"} ${fmtCompact(ev.target, item.unit)}` : "")));
    const visual = item.is_binary
      ? `<div class="ring-wrap">${binaryBadgeHtml(val, true, ev)}</div>`
      : `<div class="ring-wrap">${ringSvg(ev.pct, ev.tier, false)}<div class="ring-center">${fmtCompact(val, item.unit)}</div></div>`;
    return `
      <div class="ring-tile ${ev.tier === "gold" ? "gold-glow" : ""}" data-drill="${item.category}">
        ${ev.tier === "gold" ? `<span class="gold-star" title="Crushed it">✦</span>` : ""}
        ${visual}
        <div class="ring-label">${item.label.replace("Time ", "").replace(" Mins", "")}</div>
        <div class="ring-sub">${subTarget}</div>
      </div>
    `;
  }).join("");

  const cardsHtml = getOrderedCategories().map((cat) => {
    const allItems = catalog.filter((c) => c.category === cat.key);
    if (!allItems.length) return "";
    let mainItems = allItems.filter((c) => isMetricOnMain(c));
    if (!mainItems.length) mainItems = allItems.slice(0, 4);

    const cells = mainItems.map((item) => {
      const val = day.v[item.key];
      const needBase = Boolean(getBiometricBandMode(item)) || item.chart === "line";
      const base = needBase ? getBaselineStats(item.key, selDate, 30) : null;
      const evRaw = evaluateItemForDay(item, day, base);
      const calm = isCalmTodayPacing(item, selDate, evRaw);
      const ev = calm ? { ...evRaw, tier: "info" } : evRaw;
      const showRing = !item.is_binary && ev.tier !== "info" && ev.tier !== "none";

      let subHtml = "";
      if (calm) {
        subHtml = `<div class="stat-goal">In progress</div>`;
      } else if (item.is_binary) {
        subHtml = "";
      } else if (ev.target !== undefined) {
        subHtml = `<div class="stat-goal">${ev.labelRange ? `${ev.labelRange}${item.unit === "kcal" ? " kcal" : (item.unit ? " " + item.unit : "")}` : `${ev.dir === "lte" ? "≤" : "≥"} ${fmtCompact(ev.target, item.unit)}`}</div>`;
      } else if (item.is_scale) {
        subHtml = `<div class="stat-goal">${val >= 9 ? "Crushed ✦" : (val >= 7 ? "Good" : (val >= 5 ? "Okay" : (val ? "Low" : "—")))}</div>`;
      } else if (needBase) {
        const dp = deltaPillHtml(item, val, selDate, base);
        subHtml = dp ? `<div class="stat-goal">${dp}</div>` : (item.key === "hrv" && day.meta.hrv_status ? `<div class="stat-goal">${day.meta.hrv_status}</div>` : "");
      } else if (item.key === "temp_max_c" && day.meta.city) {
        subHtml = `<div class="stat-goal">${day.meta.city}</div>`;
      }

      const rightVisual = item.is_binary
        ? binaryBadgeHtml(val, false)
        : (showRing ? ringSvg(ev.pct, ev.tier, true) : "");

      return `
        <div class="stat-cell ${ev.tier === "gold" ? "gold-glow" : ""}">
          ${ev.tier === "gold" ? `<span class="gold-star" style="top:3px;right:5px;font-size:9px;">✦</span>` : ""}
          <div class="stat-info">
            <div class="stat-lbl" title="${item.label}">${item.label}</div>
            <div class="stat-val">${fmtVal(val, item.unit, item.is_binary)}</div>
            ${subHtml}
          </div>
          ${rightVisual}
        </div>
      `;
    }).join("");

    let extraHtml = "";
    if (cat.key === "activity" && day.activities.length > 0) {
      extraHtml = `<div class="workout-pill-row">${day.activities.map((a) => {
        const bits = [a.name];
        if (a.duration_min) bits.push(`${Math.round(a.duration_min)}m`);
        if (a.distance_km) bits.push(`${a.distance_km}km`);
        return `<span class="workout-chip">🏅 ${bits.join(" · ")}</span>`;
      }).join("")}</div>`;
    } else if (cat.key === "sleep") {
      extraHtml = renderSleepStagesCompact(day);
    } else if (cat.key === "food_drink") {
      extraHtml = renderEnergyAndMacrosCompact(day);
    }

    return `
      <div class="dash-card" data-drill="${cat.key}">
        <div class="dash-card-head">
          <div class="dash-card-title"><span>${cat.icon}</span><span>${cat.title}</span></div>
          <span class="dash-card-chev">${allItems.length} metrics ›</span>
        </div>
        <div class="stat-grid">${cells}</div>
        ${extraHtml}
      </div>
    `;
  }).join("");

  const scorePillHtml = dailyScore.total > 0
    ? `<button class="ov-score-pill ov-score-btn ${goalBreakdownExpanded ? "active" : ""}" id="toggleGoalBreakdownBtn" title="Tap to view goal status"><span class="health-dot ${scoreCls}"></span>${dailyScore.hit}/${dailyScore.total} goals <span class="ov-pill-caret">${goalBreakdownExpanded ? "▴" : "▾"}</span></button>`
    : "";

  const protBtnLabel = protInfo.protected
    ? (protInfo.manual ? "🛡️ Protected" : `🛡️ ${protInfo.reason}`)
    : "🛡️ Rest Mode";

  container.innerHTML = `
    ${renderDateHeader()}
    <div class="ov-toolbar">
      <div class="ov-toolbar-left">
        ${scorePillHtml}
        <button class="organize-btn ${protInfo.protected ? "active" : ""}" id="toggleProtectBtn"
          title="${protInfo.protected && !protInfo.manual ? "Auto-protected by tag (tap to also save manually)" : "Protect streaks on rest, sick, or travel days"}">
          ${protBtnLabel}
        </button>
      </div>
      <button class="organize-btn" id="openGoalsBtn">🎯 Goals & Layout</button>
    </div>
    ${renderGoalBreakdownDrawer(dailyScore)}
    ${renderDailyNudgeCard(selDate)}
    ${renderYesterdayRecapCard(selDate)}
    ${renderPhysioDriftStrip(selDate)}
    ${renderTargetTripStrip()}
    ${renderReadinessCard(day, selDate, protInfo, briefExpanded)}
    ${renderLifeBalanceCard()}
    ${heroHtml ? `<div class="hero-rings hero-cnt-${getHeroMetrics().length}">${heroHtml}</div>` : ""}
    <div class="tier-legend">
      <span><i class="tier-swatch swatch-red"></i>Short</span>
      <span><i class="tier-swatch swatch-yellow"></i>Close</span>
      <span><i class="tier-swatch swatch-green"></i>Hit</span>
      <span><i class="tier-swatch swatch-gold"></i>Crushed ✦</span>
    </div>
    ${cardsHtml}
  `;

  bindDateHeader();
  document.getElementById("openGoalsBtn").onclick = () => openGoalsModal("all", "");
  const goalBtn = document.getElementById("toggleGoalBreakdownBtn");
  if (goalBtn) goalBtn.onclick = () => { goalBreakdownExpanded = !goalBreakdownExpanded; renderOverviewTab(); };
  const closeGoalBtn = document.getElementById("closeGoalBreakdownBtn");
  if (closeGoalBtn) closeGoalBtn.onclick = () => { goalBreakdownExpanded = false; renderOverviewTab(); };
  document.getElementById("toggleProtectBtn").onclick = () => toggleProtectedDate(selDate);
  const briefEl = document.getElementById("readinessBriefCard");
  if (briefEl) briefEl.onclick = () => { briefExpanded = !briefExpanded; renderOverviewTab(); };
  const tripStripEl = document.getElementById("ovTripStrip");
  if (tripStripEl) tripStripEl.onclick = () => {
    const coachNav = document.querySelector('[data-tab="coach"]');
    if (coachNav) coachNav.click();
  };
  const balEl = document.getElementById("lifeBalanceCard");
  if (balEl) balEl.onclick = (e) => {
    if (e.target && e.target.closest && e.target.closest("#balanceDrawerBody")) return;
    balanceExpanded = !balanceExpanded;
    renderOverviewTab();
  };

  container.querySelectorAll("[data-drill]").forEach((el) => {
    el.onclick = () => {
      drillCategory = el.dataset.drill;
      drillQuery = "";
      drillViewMode = "chart";
      expandedKeys = new Set();
      expandAllExtra = false;
      renderOverviewTab();
      window.scrollTo(0, 0);
    };
  });
}

/* --- Chart Renderers --- */
function renderLineChartSvg(item, windowDays, selDate, gObj, baseStats) {
  const W = 340, H = 112, padL = 34, padR = 8, padT = 10, padB = 20;
  const plotW = W - padL - padR, plotH = H - padT - padB;

  const vals = windowDays.map((w) => {
    const v = w.data.v[item.key];
    return v === null || v === undefined ? null : Number(v);
  });
  const numeric = vals.filter((x) => x !== null);
  if (!numeric.length) return `<div class="empty-hint" style="padding:12px 0;">No data in this range.</div>`;

  let minV = Math.min(...numeric);
  let maxV = Math.max(...numeric);
  const refTarget = gObj.value ?? (getBuiltinTarget(item)?.value ?? null);
  if (refTarget !== null && refTarget >= minV * 0.85 && refTarget <= maxV * 1.15) {
    minV = Math.min(minV, refTarget);
    maxV = Math.max(maxV, refTarget);
  }
  const span = maxV - minV;
  const pad = span > 0 ? span * 0.14 : Math.max(Math.abs(minV) * 0.05, 1);
  minV -= pad;
  maxV += pad;

  const xOf = (i) => padL + (windowDays.length > 1 ? (i / (windowDays.length - 1)) * plotW : plotW / 2);
  const yOf = (v) => padT + (1 - (v - minV) / (maxV - minV)) * plotH;

  const rollPts = [];
  for (let i = 0; i < vals.length; i++) {
    const slice = [];
    for (let j = Math.max(0, i - 6); j <= i; j++) {
      if (vals[j] !== null) slice.push(vals[j]);
    }
    if (slice.length >= 2) {
      const m = slice.reduce((a, b) => a + b, 0) / slice.length;
      rollPts.push(`${xOf(i).toFixed(1)},${yOf(m).toFixed(1)}`);
    }
  }

  const rawPaths = [];
  let seg = [];
  vals.forEach((v, i) => {
    if (v !== null) seg.push(`${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`);
    else if (seg.length) { rawPaths.push(seg); seg = []; }
  });
  if (seg.length) rawPaths.push(seg);

  let bandRect = "";
  if (baseStats) {
    const yTop = Math.max(padT, Math.min(padT + plotH, yOf(baseStats.high)));
    const yBot = Math.max(padT, Math.min(padT + plotH, yOf(baseStats.low)));
    if (yBot > yTop) {
      bandRect = `<rect x="${padL}" y="${yTop.toFixed(1)}" width="${plotW}" height="${(yBot - yTop).toFixed(1)}" fill="rgba(56,189,248,0.10)" />`;
    }
  }

  let goalLine = "";
  if (refTarget !== null && refTarget >= minV && refTarget <= maxV) {
    const gy = yOf(refTarget).toFixed(1);
    goalLine = `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="rgba(248,250,252,0.45)" stroke-dasharray="3 3" stroke-width="1" />`;
  }

  const tierColors = { red: "#ef4444", yellow: "#f97316", green: "#22c55e", gold: "#22c55e", info: "#38bdf8" };
  const dots = vals.map((v, i) => {
    if (v === null) return "";
    const w = windowDays[i];
    if (windowDays.length >= 90 && w.date !== selDate && i % 3 !== 0) return "";
    const ev = evaluateItemForDay(item, w.data, baseStats);
    const r = w.date === selDate ? 4.2 : (windowDays.length <= 7 ? 3.5 : 2.5);
    const stroke = ev.tier === "gold" ? "#facc15" : (w.date === selDate ? "#fff" : "none");
    const sw = ev.tier === "gold" ? 1.5 : (w.date === selDate ? 1.2 : 0);
    return `<circle class="clickable" data-jump-date="${w.date}" cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="${r}" fill="${tierColors[ev.tier] || "#38bdf8"}" stroke="${stroke}" stroke-width="${sw}">
      <title>${w.date}: ${fmtVal(v, item.unit)} (tap to jump)</title>
    </circle>`;
  }).join("");

  const midV = (minV + maxV) / 2;
  const xTicks = [0, Math.floor((windowDays.length - 1) / 2), windowDays.length - 1];
  const xTickLabels = xTicks.map((idx) => {
    const w = windowDays[idx];
    const anchor = idx === 0 ? "start" : (idx === windowDays.length - 1 ? "end" : "middle");
    return `<text x="${xOf(idx).toFixed(1)}" y="${H - 4}" text-anchor="${anchor}" fill="#94a3b8" font-size="9">${formatShortDate(w.date)}</text>`;
  }).join("");

  return `
    <div class="line-chart-wrap">
      <svg class="line-svg" viewBox="0 0 ${W} ${H}">
        ${bandRect}
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(51,65,85,0.5)" stroke-width="0.8" />
        <line x1="${padL}" y1="${(padT + plotH / 2).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH / 2).toFixed(1)}" stroke="rgba(51,65,85,0.4)" stroke-width="0.8" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(51,65,85,0.5)" stroke-width="0.8" />
        ${goalLine}
        <text x="${padL - 4}" y="${padT + 4}" text-anchor="end" fill="#94a3b8" font-size="9">${fmtCompact(maxV, "")}</text>
        <text x="${padL - 4}" y="${(padT + plotH / 2 + 3).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="9">${fmtCompact(midV, "")}</text>
        <text x="${padL - 4}" y="${padT + plotH + 2}" text-anchor="end" fill="#94a3b8" font-size="9">${fmtCompact(minV, "")}</text>
        ${rawPaths.map((pts) => `<polyline fill="none" stroke="rgba(56,189,248,0.85)" stroke-width="1.6" points="${pts.join(" ")}" />`).join("")}
        ${rollPts.length >= 2 ? `<polyline fill="none" stroke="#fef08a" stroke-width="1.8" stroke-dasharray="4 3" points="${rollPts.join(" ")}" />` : ""}
        ${dots}
        ${xTickLabels}
      </svg>
      <div class="line-legend">
        <span>— Daily · <span style="color:#fef08a;">-- 7D Avg</span>${baseStats ? " · Shaded: 30D norm" : ""}</span>
        <span>Range: ${fmtVal(Math.min(...numeric), item.unit)} – ${fmtVal(Math.max(...numeric), item.unit)}</span>
      </div>
    </div>
  `;
}

function renderSeparatedBars(slots, maxVal, refTarget, refDir, item, dense = false, showFloats = false, footerNote = "") {
  const hasLine = refTarget !== null && refTarget !== undefined && refTarget > 0;
  const goalLineHtml = hasLine
    ? `<div class="goal-line" style="bottom:${Math.min(96, (refTarget / maxVal) * 100).toFixed(1)}%">
         <span class="goal-line-tag">${refDir === "lte" ? "≤" : "≥"} ${fmtCompact(refTarget, item.unit)}</span>
       </div>`
    : "";

  const barsHtml = slots.map((s) => {
    const hPct = s.val !== null ? Math.max(4, Math.min(100, (s.val / maxVal) * 100)) : 3;
    const floatLbl = showFloats && s.floatText ? `<span class="bar-val-float">${s.floatText}</span>` : "";
    const dimCls = s.isDimmed ? "is-dimmed" : "";
    const tickHtml = s.dayTarget != null && s.dayTarget > 0
      ? `<div class="bar-day-goal-tick" style="bottom:${Math.min(96, (s.dayTarget / maxVal) * 100).toFixed(1)}%"></div>`
      : "";
    return `
      <div class="bar-slot clickable" data-jump-date="${s.jumpDate}" title="${s.title}">
        ${tickHtml}
        <div class="bar-fill tier-${s.tier} ${dimCls}" style="height:${hPct.toFixed(1)}%">${floatLbl}</div>
      </div>
    `;
  }).join("");

  const axisHtml = slots.map((s) => `
    <div class="bar-day ${s.isSel ? "is-sel" : ""}">${s.axisLabel}</div>
  `).join("");

  return `
    <div class="bar-chart-outer">
      <div class="bar-plot-area ${dense ? "dense" : ""}">
        ${goalLineHtml}
        ${barsHtml}
      </div>
      <div class="bar-axis-row ${dense ? "dense" : ""}">
        ${axisHtml}
      </div>
      ${footerNote ? `<div class="line-legend"><span>${footerNote}</span></div>` : ""}
    </div>
  `;
}

function renderWeekly90DBars(item, windowDays, selDate, refTarget, refDir, baseStats) {
  const weeks = [];
  for (let i = windowDays.length; i > 0; i -= 7) {
    const slice = windowDays.slice(Math.max(0, i - 7), i);
    const vals = slice.map((w) => w.data.v[item.key]).filter((v) => v !== null && v !== undefined).map(Number);
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    const dynGs = item.dyn_key ? slice.map((w) => w.data.meta && w.data.meta[item.dyn_key]).filter((g) => g && g > 0).map(Number) : [];
    const avgDynG = dynGs.length ? Math.round((dynGs.reduce((a, b) => a + b, 0) / dynGs.length) * 100) / 100 : null;
    weeks.unshift({
      start: slice[0].date,
      end: slice[slice.length - 1].date,
      avg,
      avgDynG,
      n: vals.length,
      isSel: slice.some((w) => w.date === selDate),
      refDay: slice[slice.length - 1].data
    });
  }

  const numeric = weeks.map((w) => w.avg).filter((x) => x !== null);
  const maxVal = Math.max(
    ...numeric,
    refTarget !== null && refTarget > 0 ? refTarget * 1.25 : 0,
    item.is_scale ? 10 : (item.is_binary ? 1 : 0.01)
  );

  const slots = weeks.map((wk, idx) => {
    const wkMeta = (item.dyn_key && wk.avgDynG) ? { ...wk.refDay.meta, [item.dyn_key]: wk.avgDynG } : wk.refDay.meta;
    const fakeDay = { date: wk.end, v: { [item.key]: wk.avg }, meta: wkMeta };
    const ev = wk.avg !== null ? evaluateItemForDay(item, fakeDay, baseStats) : { tier: "none" };
    return {
      val: wk.avg,
      tier: ev.tier,
      isSel: wk.isSel,
      isDimmed: false,
      jumpDate: wk.end,
      floatText: "",
      axisLabel: idx % 3 === 0 || idx === weeks.length - 1 ? formatShortDate(wk.end).replace(" ", "") : "",
      title: wk.avg !== null
        ? `${wk.start} to ${wk.end}: ${item.is_binary ? `${Math.round(wk.avg * 100)}%` : fmtVal(wk.avg, item.unit)}/day (${wk.n}d)`
        : `${wk.start} to ${wk.end}: No data`
    };
  });

  return renderSeparatedBars(slots, maxVal, refTarget, refDir, item, false, false, "Weekly daily averages (13 weeks) · Tap any bar to jump");
}

function renderHeatmapCalendar(item, selDate, rangeDays, baseStats) {
  const daysCount = rangeDays <= 7 ? 7 : (rangeDays <= 30 ? 30 : 90);
  const windowDays = getDateWindow(selDate, daysCount).map((w) => ({ ...w, data: getMergedDay(w.date) }));
  const isWeek = daysCount === 7;
  const isDense = daysCount === 90;

  const weekdayHeaders = isWeek
    ? windowDays.map((w) => `<span>${w.weekday}</span>`).join("")
    : `<span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>`;

  const blanks = isWeek ? "" : Array(windowDays[0].dowMon).fill(`<div class="hm-cell empty"></div>`).join("");

  const cells = windowDays.map((w) => {
    const val = w.data.v[item.key];
    const ev = evaluateItemForDay(item, w.data, baseStats);
    const cornerDate = w.dayNum === 1 ? `${w.monthShort.slice(0, 3)} 1` : String(w.dayNum);
    const centerVal = val !== null && val !== undefined
      ? (item.is_binary ? (val >= 1 ? "✓" : "✕") : fmtCompact(val, ""))
      : "—";
    const cellTier = item.is_binary && val === 0 ? "yellow" : ev.tier;
    return `
      <div class="hm-cell clickable tier-${cellTier} ${w.date === selDate ? "is-sel" : ""}" data-jump-date="${w.date}" title="${w.date}: ${fmtVal(val, item.unit, item.is_binary)} (tap to jump)">
        <span class="hm-date">${cornerDate}</span>
        <span class="hm-val">${centerVal}</span>
      </div>
    `;
  }).join("");

  const gridCls = isWeek ? "week-strip" : (isDense ? "dense" : "");
  return `
    <div class="hm-weekdays">${weekdayHeaders}</div>
    <div class="heatmap-grid ${gridCls}">${blanks}${cells}</div>
    <div class="line-legend">
      <span>${formatShortDate(windowDays[0].date)} – ${formatShortDate(selDate)} · Tap any day to jump</span>
      <span>${daysCount} days</span>
    </div>
  `;
}

function buildStreakBadgesHtml(item, selDate, rangeDays) {
  const selDay = getMergedDay(selDate);
  const gObj = getEffectiveGoalObj(item, selDay);
  const builtin = getBuiltinTarget(item);
  if (gObj.value === null && !item.is_scale && !builtin && !item.is_binary) return "";

  const streak = computeStreakForMetric(item, selDate, rangeDays);
  const periodPill = rangeDays > 1
    ? `<span class="streak-pill period" title="Longest streak within selected ${rangeDays}D timeframe">📅 ${rangeDays}D: ${streak.periodBest}d</span>`
    : "";
  return `
    <div class="streak-badges">
      <span class="streak-pill ${streak.current > 0 ? "hot" : ""}" title="Current active streak">🔥 Now: ${streak.current}d</span>
      ${periodPill}
      <span class="streak-pill best" title="True all-time longest streak">🏆 Best: ${streak.allTimeBest}d</span>
    </div>
  `;
}

function buildMetricVisual(item, windowDays, calcDays, selDate, rangeDays, omittingToday) {
  const selDay = windowDays[windowDays.length - 1].data;
  const selVal = selDay.v[item.key];
  const gObj = getEffectiveGoalObj(item, selDay);
  const builtin = getBuiltinTarget(item);
  const refTarget = gObj.value ?? (builtin ? builtin.value : null);
  const refDir = gObj.value !== null ? gObj.dir : (builtin ? builtin.dir : item.default_dir || "gte");
  const refSource = gObj.value !== null ? gObj.source : (builtin ? builtin.source : "");
  const baseStats = getBaselineStats(item.key, selDate, 30);
  const selEval = evaluateItemForDay(item, selDay, baseStats);

  const calcVals = calcDays
    .map((w) => w.data.v[item.key])
    .filter((v) => v !== null && v !== undefined)
    .map(Number);
  const avg = calcVals.length ? calcVals.reduce((a, b) => a + b, 0) / calcVals.length : null;

  // Evaluate range-average health too (used for #25 RDA bars on 7D/30D/90D)
  const fakeAvgDay = { date: selDate, v: { [item.key]: avg }, meta: selDay.meta };
  const avgEval = avg !== null ? evaluateItemForDay(item, fakeAvgDay, baseStats) : { tier: "none", pct: 0, ratio: 0 };

  const todayStr = localDateStr(0);
  let visualHtml = "";
  if (drillViewMode === "heatmap" && rangeDays > 1) {
    visualHtml = renderHeatmapCalendar(item, selDate, rangeDays, baseStats);
  } else if (item.chart === "line") {
    visualHtml = renderLineChartSvg(item, windowDays, selDate, gObj, baseStats);
  } else if (rangeDays === 90) {
    visualHtml = renderWeekly90DBars(item, windowDays, selDate, refTarget, refDir, baseStats);
  } else {
    const plotVals = windowDays.map((w) => {
      const val = w.data.v[item.key];
      return val === null || val === undefined ? null : Number(val);
    });
    const numericPlot = plotVals.filter((x) => x !== null);
    const dayTargets = item.dyn_key ? windowDays.map((w) => getEffectiveGoalObj(item, w.data).value).filter((x) => x !== null && x > 0) : [];
    const maxVal = Math.max(
      ...numericPlot,
      ...dayTargets.map((t) => t * 1.1),
      refTarget !== null && refTarget > 0 ? refTarget * 1.25 : 0,
      item.is_scale ? 10 : (item.is_binary ? 1 : 0.01)
    );
    const slots = windowDays.map((w, i) => {
      const v = plotVals[i];
      const dayG = getEffectiveGoalObj(item, w.data);
      const dayTarget = dayG.value ?? (builtin ? builtin.value : null);
      const showDayTick = Boolean(item.dyn_key && dayTarget !== null && refTarget !== null && Math.abs(dayTarget - refTarget) > 0.01);
      const ev = evaluateItemForDay(item, w.data, baseStats);
      const isDim = omittingToday && w.date === todayStr;
      const gNote = dayTarget !== null ? ` (${dayG.source || refSource || "Goal"}: ${fmtVal(dayTarget, item.unit)})` : "";
      return {
        val: v,
        tier: item.is_binary && v === 0 ? "yellow" : ev.tier,
        isSel: w.date === selDate,
        isDimmed: isDim,
        jumpDate: w.date,
        dayTarget: showDayTick ? dayTarget : null,
        floatText: v !== null ? (item.is_binary ? (v >= 1 ? "✓" : "✕") : fmtCompact(v, "")) : "",
        axisLabel: windowDays.length <= 7 ? w.weekday : (i % 5 === 0 || i === windowDays.length - 1 ? String(w.dayNum) : ""),
        title: `${w.date}: ${fmtVal(v, item.unit, item.is_binary)}${gNote}${isDim ? " · excl. from avg" : ""} · Tap to jump`
      };
    });
    visualHtml = renderSeparatedBars(slots, maxVal, refTarget, refDir, item, windowDays.length >= 30, windowDays.length <= 7);
  }

  const avgText = avg !== null
    ? (item.is_binary ? `${Math.round(avg * 100)}% of days` : `Avg: ${fmtVal(avg, item.unit)}`)
    : "No data in range";

  // Period-over-Period delta vs. immediately preceding rangeDays block (7D / 30D / 90D)
  let popDeltaHtml = "";
  if (avg !== null && rangeDays >= 7 && calcDays.length) {
    const prevEnd = ovShiftDateStr(calcDays[0].date, -1);
    const prevDays = getDateWindow(prevEnd, rangeDays).map((w) => getMergedDay(w.date));
    const prevVals = prevDays
      .map((d) => d && d.v ? d.v[item.key] : null)
      .filter((v) => v !== null && v !== undefined)
      .map(Number);
    const minReq = Math.max(2, Math.ceil(rangeDays * 0.35));
    if (calcVals.length >= minReq && prevVals.length >= minReq) {
      const prevAvg = prevVals.reduce((a, b) => a + b, 0) / prevVals.length;
      const diff = avg - prevAvg;
      let label = "";
      let isMeaningful = false;
      if (item.is_binary) {
        const pts = Math.round(diff * 100);
        if (Math.abs(pts) >= 5) {
          label = `${pts > 0 ? "+" : ""}${pts} pts`;
          isMeaningful = true;
        }
      } else if (item.is_scale || Math.abs(prevAvg) < 0.25) {
        const rd = Math.round(diff * 10) / 10;
        if (Math.abs(rd) >= 0.2) {
          label = `${rd > 0 ? "+" : ""}${rd}`;
          isMeaningful = true;
        }
      } else {
        const pct = Math.round((diff / Math.abs(prevAvg)) * 100);
        if (Math.abs(pct) >= 3 && Math.abs(pct) <= 400) {
          label = `${pct > 0 ? "+" : ""}${pct}%`;
          isMeaningful = true;
        }
      }
      if (isMeaningful) {
        const neutralKeys = new Set(["temp_max_c", "temp_min_c", "temp_mean_c", "daylight_hours", "precip_mm", "rain_mm", "calories_in", "carbs_g", "fat_g", "manual_weight", "weight", "weight_trend"]);
        let cls = "flat";
        if (!neutralKeys.has(item.key)) {
          const good = refDir === "lte" ? diff < 0 : diff > 0;
          cls = good ? "up" : "down";
        }
        popDeltaHtml = ` <span class="pop-delta ${cls}" title="Change vs. prior ${rangeDays}D avg (${fmtVal(prevAvg, item.unit, item.is_binary)})">(${label} vs prior ${rangeDays}D)</span>`;
      }
    }
  }
  const targetText = refTarget !== null
    ? ` · ${refSource ? refSource + " " : ""}${refDir === "lte" ? "≤" : "≥"} ${fmtVal(refTarget, item.unit)}`
    : (selEval.source === "30D Norm" ? " · vs 30D Norm" : "");

  return {
    selVal,
    avgVal: avg,
    refTarget,
    refDir,
    refSource,
    avgText,
    popDeltaHtml,
    targetText,
    selEval,
    avgEval,
    deltaHtml: deltaPillHtml(item, selVal, selDate, baseStats),
    streaksHtml: buildStreakBadgesHtml(item, selDate, rangeDays),
    selValText: fmtVal(selVal, item.unit, item.is_binary),
    visualHtml
  };
}

function renderOneDCardHtml(item, selDay, selDate) {
  const val = selDay.v[item.key];
  const baseStats = getBaselineStats(item.key, selDate, 30);
  const ev = evaluateItemForDay(item, selDay, baseStats);
  const gObj = getEffectiveGoalObj(item, selDay);
  const builtin = getBuiltinTarget(item);

  let targetLine = "Daily value";
  if (item.is_binary) targetLine = Number(val) >= 1 ? "Logged today" : "Not logged";
  else if (ev.target !== undefined) targetLine = `${ev.source ? ev.source + " " : ""}${ev.dir === "lte" ? "≤" : "≥"} ${fmtVal(ev.target, item.unit)}`;
  else if (item.is_scale) targetLine = "Scale 1–10";
  else if (ev.source === "30D Norm") targetLine = "vs 30D Norm";

  const delta = deltaPillHtml(item, val, selDate, baseStats);
  const showStreak = gObj.value !== null || item.is_scale || Boolean(builtin) || item.is_binary;
  const streak = showStreak ? computeStreakForMetric(item, selDate, 1) : null;

  const visual = item.is_binary
    ? `<div class="ring-wrap">${binaryBadgeHtml(val, true)}</div>`
    : `<div class="ring-wrap">${ringSvg(ev.pct, ev.tier, false)}<div class="ring-center">${fmtCompact(val, item.unit)}</div></div>`;

  return `
    <div class="one-d-card ${ev.tier === "gold" ? "gold-glow" : ""}">
      ${ev.tier === "gold" ? `<span class="gold-star">✦</span>` : ""}
      ${visual}
      <div class="one-d-title">${item.label}</div>
      <div class="one-d-meta">${targetLine}${delta ? ` ${delta}` : ""}</div>
      <div class="one-d-foot">
        ${streak ? `<span class="streak-pill ${streak.current > 0 ? "hot" : ""}">🔥 ${streak.current}d</span><span class="streak-pill best">🏆 ${streak.allTimeBest}d</span>` : ""}
        <button class="mini-btn" data-edit-metric="${item.key}">🎯</button>
      </div>
    </div>
  `;
}

function renderDrillDownView(container, catKey, selDate) {
  const cat = OVERVIEW_CATEGORIES.find((c) => c.key === catKey) || OVERVIEW_CATEGORIES[0];
  const allItems = getCatalog().filter((c) => c.category === catKey);
  const todayStr = localDateStr(0);
  const omittingToday = chartRange > 1 && excludeToday && selDate === todayStr;
  const protInfo = isDateProtected(selDate);

  const windowDays = getDateWindow(selDate, chartRange).map((w) => ({ ...w, data: getMergedDay(w.date) }));
  const calcDays = omittingToday
    ? getDateWindow(localDateStr(-1), chartRange).map((w) => ({ ...w, data: getMergedDay(w.date) }))
    : windowDays;
  const selDay = windowDays[windowDays.length - 1].data;

  const fallback7Days = chartRange === 1
    ? getDateWindow(selDate, 7).map((w) => ({ ...w, data: getMergedDay(w.date) }))
    : windowDays;
  const fallback7Calc = chartRange === 1 ? fallback7Days : calcDays;

  const featured = [];
  const baseOthers = [];
  allItems.forEach((item) => {
    const gObj = getEffectiveGoalObj(item, selDay);
    if (isMetricOnMain(item) || gObj.value !== null || allItems.length <= 8) featured.push(item);
    else baseOthers.push(item);
  });

  const q = drillQuery.trim().toLowerCase();
  let listItems = q
    ? allItems.filter((c) => c.label.toLowerCase().includes(q) || c.key.toLowerCase().includes(q))
    : [...baseOthers];

  // Domain Modules (Wave 2 + Wave 3)
  let topExtras = "";
  let bottomExtras = "";
  if (catKey === "activity") {
    topExtras = renderActivityTopModules(windowDays, calcDays, selDate, chartRange);
    bottomExtras = renderActivityBottomModules(selDate, chartRange, activityLoadMode);
  } else if (catKey === "sleep") {
    topExtras = renderSleepModules(windowDays, calcDays, selDate, chartRange);
  } else if (catKey === "vitals") {
    topExtras = renderVitalsModules(windowDays, calcDays, selDate, chartRange, protInfo, vitalsOverlayMetric);
  } else if (catKey === "food_drink") {
    topExtras = renderNutritionTopModules(windowDays, calcDays, selDate, chartRange);
  }

  let featuredHtml = "";
  if (chartRange === 1) {
    featuredHtml = featured.length
      ? `<div class="one-d-grid">${featured.map((item) => renderOneDCardHtml(item, selDay, selDate)).join("")}</div>`
      : "";
  } else {
    featuredHtml = featured.map((item) => {
      const b = buildMetricVisual(item, windowDays, calcDays, selDate, chartRange, omittingToday);
      return `
        <div class="chart-card">
          <div class="chart-top">
            <div>
              <div class="chart-title">${item.label}${b.deltaHtml}</div>
              <div class="chart-meta">Selected: ${b.selValText} · ${b.avgText}${b.popDeltaHtml || ""}${b.targetText}</div>
            </div>
            <button class="mini-btn" data-edit-metric="${item.key}" title="Edit goal or Main pin">🎯</button>
          </div>
          ${b.streaksHtml}
          ${b.visualHtml}
        </div>
      `;
    }).join("");
  }

  const showLowerSection = baseOthers.length > 0 || allItems.length > 6;
  let othersHtml = "";
  if (showLowerSection) {
    const builtRows = listItems.map((item) => {
      const effRange = chartRange === 1 ? 7 : chartRange;
      const b = buildMetricVisual(item, fallback7Days, fallback7Calc, selDate, effRange, omittingToday);
      const activeVal = chartRange === 1 ? b.selVal : b.avgVal;
      const activeEval = chartRange === 1 ? b.selEval : (catKey === "food_drink" ? b.avgEval : b.selEval);
      const pctOfTarget = (b.refTarget !== null && b.refTarget > 0 && activeVal !== null && activeVal !== undefined)
        ? Math.round((Number(activeVal) / b.refTarget) * 100)
        : null;
      return { item, b, activeVal, activeEval, pctOfTarget };
    });

    // Optional "Lowest %" sort for Food & Drink (#25 gap finder)
    if (catKey === "food_drink" && nutrSortMode === "lowest") {
      builtRows.sort((a, b) => {
        const scoreOf = (r) => {
          if (r.pctOfTarget === null) return 9999;
          // For upper limits (lte), high % over 100 is bad -> flip so over-limit floats to top
          if (r.b.refDir === "lte") return r.pctOfTarget > 100 ? (100 - r.pctOfTarget) : 500 + r.pctOfTarget;
          return r.pctOfTarget;
        };
        return scoreOf(a) - scoreOf(b);
      });
    }

    const rows = builtRows.map(({ item, b, activeVal, activeEval, pctOfTarget }) => {
      const isOpen = expandAllExtra || expandedKeys.has(item.key);
      const rowTier = item.is_binary ? (Number(b.selVal) >= 1 ? "green" : "yellow") : activeEval.tier;
      const subText = chartRange === 1
        ? `${b.targetText ? b.targetText.replace(/^ · /, "") : (item.is_binary ? "Habit" : "Daily value")}${b.deltaHtml ? ` ${b.deltaHtml}` : ""}`
        : `${chartRange}D ${b.avgText}${b.popDeltaHtml || ""}${b.targetText}`;
      const statusBadge = item.is_binary
        ? binaryBadgeHtml(b.selVal, false)
        : `<span class="health-dot tier-${rowTier}" title="${activeEval.source || "Status"}: ${rowTier}"></span>`;

      // #25 Horizontal Micronutrient RDA / Limit Progress Bar inside Food & Drink rows
      let rdaBarHtml = "";
      if (catKey === "food_drink" && b.refTarget !== null && b.refTarget > 0 && pctOfTarget !== null) {
        const barW = Math.min(100, Math.max(2, pctOfTarget));
        const pctLbl = b.refDir === "lte"
          ? `${pctOfTarget}% of limit${pctOfTarget > 100 ? " ⚠️" : ""}`
          : `${pctOfTarget}% ${b.refSource || "RDA"}`;
        rdaBarHtml = `
          <div class="rda-bar-wrap">
            <div class="rda-track">
              <div class="rda-fill tier-${rowTier}" style="width:${barW}%"></div>
            </div>
            <span class="rda-pct tier-txt-${rowTier === "gold" ? "green" : rowTier}">${pctLbl}</span>
          </div>
        `;
      }

      const displayVal = (catKey === "food_drink" && chartRange > 1 && b.avgVal !== null)
        ? fmtVal(b.avgVal, item.unit, item.is_binary)
        : b.selValText;

      return `
        <div class="all-row tier-${rowTier}">
          <div class="all-row-head" data-toggle-key="${item.key}">
            <div class="all-row-left" style="flex:1;">
              <div class="all-row-title">${item.label}</div>
              <div class="all-row-sub">${subText}</div>
              ${rdaBarHtml}
            </div>
            <div class="all-row-right">
              <span class="all-row-val">${displayVal}</span>
              ${statusBadge}
              <span style="color:var(--muted); font-size:12px;">${isOpen ? "▴" : "▾"}</span>
            </div>
          </div>
          ${isOpen ? `
            <div class="all-row-body">
              <div style="display:flex; justify-content:space-between; align-items:center; padding-top:8px; margin-bottom:4px; gap:6px; flex-wrap:wrap;">
                <span>${b.deltaHtml}</span>
                <button class="mini-btn" data-edit-metric="${item.key}">🎯 Set Goal / Pin to Main</button>
              </div>
              ${b.streaksHtml}
              ${b.visualHtml}
            </div>
          ` : ""}
        </div>
      `;
    }).join("");

    const secHeading = q
      ? `Matches in ${cat.title} (${listItems.length})`
      : (catKey === "food_drink" ? `Micronutrient RDA Grid (${baseOthers.length})` : `All Other ${cat.title} (${baseOthers.length})`);

    const sortBtnHtml = catKey === "food_drink" && listItems.length > 0
      ? `<button class="organize-btn ${nutrSortMode === "lowest" ? "active" : ""}" id="toggleNutrSortBtn" title="Sort by lowest % RDA to spot gaps">${nutrSortMode === "lowest" ? "↓ Lowest %" : "A–Z"}</button>`
      : "";

    othersHtml = `
      <input type="text" class="search-input" id="drillSearchInput" style="margin-top:14px; margin-bottom:6px;"
        placeholder="Search all ${allItems.length} ${cat.title.toLowerCase()} metrics..."
        value="${drillQuery.replace(/"/g, "&quot;")}" />
      <div class="section-header" style="margin-top:10px;">
        <h2>${secHeading}</h2>
        <div class="section-actions">
          ${sortBtnHtml}
          ${listItems.length ? `<button class="organize-btn" id="toggleExpandAllBtn">${expandAllExtra ? "Collapse All" : "Expand All"}</button>` : ""}
        </div>
      </div>
      ${rows || `<div class="empty-hint" style="text-align:center; padding:14px;">No metrics match "${drillQuery}".</div>`}
    `;
  }

  const exclBtnHtml = chartRange > 1 && selDate === todayStr
    ? `<div class="excl-bar">
         <span class="source-sub">${excludeToday ? "Averages use completed days (excluding in-progress today)." : "Averages include in-progress today."}</span>
         <button class="mini-btn ${excludeToday ? "active-chip" : ""}" id="toggleExclTodayBtn">${excludeToday ? "✓ Excl. Today" : "+ Excl. Today"}</button>
       </div>`
    : "";

  container.innerHTML = `
    <div class="drill-head">
      <button class="back-btn" id="drillBackBtn">← Overview</button>
      <div class="drill-controls">
        <button class="organize-btn ${drillViewMode === "heatmap" && chartRange > 1 ? "active" : ""}" id="toggleHeatmapBtn" title="Toggle calendar view">🗓️</button>
        <div class="range-toggle">
          <button class="range-btn ${chartRange === 1 ? "active" : ""}" data-range="1">1D</button>
          <button class="range-btn ${chartRange === 7 ? "active" : ""}" data-range="7">7D</button>
          <button class="range-btn ${chartRange === 30 ? "active" : ""}" data-range="30">30D</button>
          <button class="range-btn ${chartRange === 90 ? "active" : ""}" data-range="90">90D</button>
        </div>
      </div>
    </div>
    ${renderDateHeader()}
    ${exclBtnHtml}
    ${topExtras}
    ${featuredHtml}
    ${bottomExtras}
    ${othersHtml}
  `;

  bindDateHeader();
  document.getElementById("drillBackBtn").onclick = () => { drillCategory = null; renderOverviewTab(); };
  document.getElementById("toggleHeatmapBtn").onclick = () => {
    if (chartRange === 1) { chartRange = 30; drillViewMode = "heatmap"; }
    else drillViewMode = drillViewMode === "heatmap" ? "chart" : "heatmap";
    renderOverviewTab();
  };
  container.querySelectorAll("[data-range]").forEach((btn) => {
    btn.onclick = () => {
      chartRange = Number(btn.dataset.range);
      if (chartRange === 1) drillViewMode = "chart";
      activityLoadMode = "auto";
      renderOverviewTab();
    };
  });

  container.querySelectorAll("[data-overlay-metric]").forEach((btn) => {
    btn.onclick = () => { vitalsOverlayMetric = btn.dataset.overlayMetric; renderOverviewTab(); };
  });
  container.querySelectorAll("[data-load-mode]").forEach((btn) => {
    btn.onclick = () => { activityLoadMode = btn.dataset.loadMode; renderOverviewTab(); };
  });

  const sortBtn = document.getElementById("toggleNutrSortBtn");
  if (sortBtn) {
    sortBtn.onclick = () => { nutrSortMode = nutrSortMode === "lowest" ? "default" : "lowest"; renderOverviewTab(); };
  }

  const exclBtn = document.getElementById("toggleExclTodayBtn");
  if (exclBtn) exclBtn.onclick = () => { excludeToday = !excludeToday; renderOverviewTab(); };

  container.querySelectorAll("[data-jump-date]").forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      const targetDate = el.dataset.jumpDate;
      if (targetDate && targetDate !== selDate) setCurrentDate(targetDate);
    };
  });

  const searchEl = document.getElementById("drillSearchInput");
  if (searchEl) {
    searchEl.oninput = (e) => {
      drillQuery = e.target.value;
      renderOverviewTab();
      const ref = document.getElementById("drillSearchInput");
      if (ref) { ref.focus(); ref.setSelectionRange(ref.value.length, ref.value.length); }
    };
  }

  const expBtn = document.getElementById("toggleExpandAllBtn");
  if (expBtn) {
    expBtn.onclick = () => { expandAllExtra = !expandAllExtra; if (!expandAllExtra) expandedKeys.clear(); renderOverviewTab(); };
  }

  container.querySelectorAll("[data-toggle-key]").forEach((row) => {
    row.onclick = () => {
      const k = row.dataset.toggleKey;
      if (expandAllExtra) { expandAllExtra = false; expandedKeys = new Set(listItems.map((o) => o.key)); expandedKeys.delete(k); }
      else if (expandedKeys.has(k)) expandedKeys.delete(k);
      else expandedKeys.add(k);
      renderOverviewTab();
    };
  });

  container.querySelectorAll("[data-edit-metric]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const item = getCatalogMap()[btn.dataset.editMetric];
      openGoalsModal(catKey, item ? item.label : "");
    };
  });
}

/* --- Goals & Layout Settings Modal --- */
function renderGoalsModalList() {
  const tabsEl = document.getElementById("goalsCatTabs");
  const listEl = document.getElementById("goalsFormList");
  const searchEl = document.getElementById("goalsSearch");
  const allTabs = [
    { key: "layout", title: "⚙ Layout" },
    { key: "all", title: "All" },
    ...OVERVIEW_CATEGORIES
  ];

  tabsEl.innerHTML = allTabs.map((c) => `
    <button class="pill-tab ${modalCat === c.key ? "active" : ""}" data-mcat="${c.key}">${c.title}</button>
  `).join("");
  tabsEl.querySelectorAll("[data-mcat]").forEach((b) => {
    b.onclick = () => { modalCat = b.dataset.mcat; renderGoalsModalList(); };
  });

  searchEl.classList.toggle("hidden", modalCat === "layout");
  listEl.innerHTML = "";

  if (modalCat === "layout") {
    const catalog = getCatalog();
    const heroSec = document.createElement("div");
    heroSec.innerHTML = `
      <div class="cat-header" style="margin:4px 0 8px;">
        <div class="cat-title">Top Rings (Under Readiness & Vitals · ${draftHero.length}/6)</div>
        ${draftHero.length < 6 ? `<button class="mini-btn" id="addHeroSlotBtn">+ Add Ring</button>` : ""}
      </div>
    `;

    if (!draftHero.length) {
      heroSec.innerHTML += `<div class="empty-hint" style="margin-bottom:8px;">No Top Rings pinned — tap <b>+ Add Ring</b> or toggle <b>Top</b> on any metric.</div>`;
    } else {
      draftHero.forEach((heroKey, slot) => {
        const row = document.createElement("div");
        row.className = "goal-row";
        const opts = catalog.map((c) => `<option value="${c.key}" ${heroKey === c.key ? "selected" : ""}>${c.label}</option>`).join("");
        row.innerHTML = `
          <div class="source-name" style="min-width:52px;">Ring ${slot + 1}</div>
          <div class="cat-controls" style="flex:1; justify-content:flex-end;">
            <select class="layout-select" data-hero-slot="${slot}" style="max-width:165px;">${opts}</select>
            <button class="mini-btn" data-hup="${slot}" ${slot === 0 ? "disabled" : ""}>↑</button>
            <button class="mini-btn" data-hdn="${slot}" ${slot === draftHero.length - 1 ? "disabled" : ""}>↓</button>
            <button class="mini-btn danger" data-hdel="${slot}" title="Remove ring">✕</button>
          </div>
        `;
        row.querySelector("select").onchange = (e) => { draftHero[slot] = e.target.value; };
        row.querySelector("[data-hup]").onclick = () => {
          [draftHero[slot - 1], draftHero[slot]] = [draftHero[slot], draftHero[slot - 1]];
          renderGoalsModalList();
        };
        row.querySelector("[data-hdn]").onclick = () => {
          [draftHero[slot], draftHero[slot + 1]] = [draftHero[slot + 1], draftHero[slot]];
          renderGoalsModalList();
        };
        row.querySelector("[data-hdel]").onclick = () => {
          draftHero.splice(slot, 1);
          renderGoalsModalList();
        };
        heroSec.appendChild(row);
      });
    }

    const addHeroBtn = heroSec.querySelector("#addHeroSlotBtn");
    if (addHeroBtn) {
      addHeroBtn.onclick = () => {
        const nextItem = catalog.find((c) => !draftHero.includes(c.key)) || catalog[0];
        if (nextItem && draftHero.length < 6) {
          draftHero.push(nextItem.key);
          renderGoalsModalList();
        }
      };
    }
    listEl.appendChild(heroSec);

    const catMap = {};
    OVERVIEW_CATEGORIES.forEach((c) => { catMap[c.key] = c; });
    const orderSec = document.createElement("div");
    orderSec.innerHTML = `<div class="cat-title" style="margin:14px 0 8px;">Overview Section Order</div>`;
    draftOrder.forEach((ck, idx) => {
      const cat = catMap[ck];
      if (!cat) return;
      const row = document.createElement("div");
      row.className = "goal-row";
      row.innerHTML = `
        <div class="source-name">${cat.icon} ${cat.title}</div>
        <div class="cat-controls">
          <button class="mini-btn" data-up="${idx}" ${idx === 0 ? "disabled" : ""}>↑</button>
          <button class="mini-btn" data-dn="${idx}" ${idx === draftOrder.length - 1 ? "disabled" : ""}>↓</button>
        </div>
      `;
      row.querySelector("[data-up]").onclick = () => {
        [draftOrder[idx - 1], draftOrder[idx]] = [draftOrder[idx], draftOrder[idx - 1]];
        renderGoalsModalList();
      };
      row.querySelector("[data-dn]").onclick = () => {
        [draftOrder[idx], draftOrder[idx + 1]] = [draftOrder[idx + 1], draftOrder[idx]];
        renderGoalsModalList();
      };
      orderSec.appendChild(row);
    });
    listEl.appendChild(orderSec);
    return;
  }

  const q = modalQuery.trim().toLowerCase();
  const items = getCatalog().filter((item) => {
    if (modalCat !== "all" && item.category !== modalCat) return false;
    if (q && !item.label.toLowerCase().includes(q) && !item.key.toLowerCase().includes(q)) return false;
    return true;
  });

  if (!items.length) {
    listEl.innerHTML = `<div class="empty-hint" style="padding:14px 0;">No matching metrics.</div>`;
    return;
  }

  items.forEach((item) => {
    const dynSpec = getDynamicGoalSpec(item);
    const builtin = getBuiltinTarget(item);
    const g = draftGoals[item.key] || { mode: getDefaultGoalMode(item), value: "", dir: item.default_dir || (builtin ? builtin.dir : "gte"), offset: "-350", inPill: true };
    const pinnedMain = Boolean(draftMain[item.key]);
    const heroIdx = draftHero.indexOf(item.key);
    const pinnedTop = heroIdx >= 0;
    const pillEnabled = g.mode !== "off";
    const pinnedPill = pillEnabled && g.inPill !== false;

    let detailHtml = "";
    if (g.mode === "auto" && dynSpec) {
      if (dynSpec.kind === "burn_offset") {
        detailHtml = `
          <div class="goal-auto-bar">
            <span>Auto: Burn</span>
            <input type="number" step="50" class="goal-offset-input" value="${g.offset}" title="Negative = weight-loss deficit, 0 = maintenance, positive = surplus" />
            <span>kcal</span>
          </div>
        `;
      } else {
        detailHtml = `<div class="goal-mode-hint auto">⚡ ${dynSpec.desc}</div>`;
      }
    } else if (g.mode === "manual") {
      const ph = item.default_goal ?? builtin?.value ?? "Target";
      detailHtml = `
        <div class="goal-manual-bar">
          <button class="dir-btn ${g.dir}" title="Toggle goal direction (≥ or ≤)">${g.dir === "lte" ? "≤" : "≥"}</button>
          <input type="number" step="any" min="0" class="goal-val-input" value="${g.value}" placeholder="${ph}" />
          ${item.is_binary ? `<span class="source-sub">${g.dir === "lte" ? "(0 = avoid)" : "(1 = do daily)"}</span>` : (item.unit ? `<span class="source-sub">${item.unit}</span>` : "")}
        </div>
      `;
    } else {
      let offNote = item.is_binary ? "Neutral tag — logged without pass/fail grading" : "Off — no daily goal";
      if (builtin) offNote += ` · ${builtin.source} (${builtin.dir === "lte" ? "≤" : "≥"}${builtin.value}${item.unit}) in drill-down`;
      else if (getBiometricBandMode(item)) offNote += " · 30D Norm in drill-down";
      else if (item.is_scale) offNote += " · 1–10 scale colors";
      detailHtml = `<div class="goal-mode-hint">${offNote}</div>`;
    }

    const row = document.createElement("div");
    row.className = "goal-row goal-row-v2";
    row.innerHTML = `
      <div class="goal-row-top">
        <div class="source-name goal-metric-lbl" title="${item.label}">${item.label}</div>
        <div class="goal-mode-seg">
          ${dynSpec ? `<button class="gm-btn ${g.mode === "auto" ? "active" : ""}" data-gm="auto">Auto</button>` : `<span class="gm-spacer" aria-hidden="true"></span>`}
          <button class="gm-btn ${g.mode === "manual" ? "active" : ""}" data-gm="manual">Manual</button>
          <button class="gm-btn ${g.mode === "off" ? "active" : ""}" data-gm="off">Off</button>
        </div>
      </div>
      <div class="goal-row-bot">
        <div class="goal-place-group">
          <button class="place-btn main-t ${pinnedMain ? "active" : ""}" title="Show on its Overview category card">Main</button>
          <button class="place-btn pill-t ${pinnedPill ? "active" : ""}" ${pillEnabled ? "" : "disabled"} title="${pillEnabled ? "Include in top X/Y goals pill" : "Set goal to Auto or Manual to include in Goals pill"}">Pill</button>
          <button class="place-btn top-t ${pinnedTop ? "active" : ""}" title="Pin to Top Rings under Readiness & Vitals">${pinnedTop ? `Top #${heroIdx + 1}` : "Top"}</button>
        </div>
        <div class="goal-detail-slot">${detailHtml}</div>
      </div>
    `;

    const mainBtn = row.querySelector(".main-t");
    mainBtn.onclick = () => {
      draftMain[item.key] = !draftMain[item.key];
      mainBtn.classList.toggle("active", draftMain[item.key]);
    };

    const pillBtn = row.querySelector(".pill-t");
    if (pillBtn && pillEnabled) {
      pillBtn.onclick = () => {
        const cur = draftGoals[item.key] || { ...g };
        cur.inPill = cur.inPill === false ? true : false;
        draftGoals[item.key] = cur;
        pillBtn.classList.toggle("active", cur.inPill !== false);
      };
    }

    const topBtn = row.querySelector(".top-t");
    topBtn.onclick = () => {
      const idx = draftHero.indexOf(item.key);
      if (idx >= 0) {
        draftHero.splice(idx, 1);
      } else {
        if (draftHero.length >= 6) {
          alert("Maximum 6 Top Rings under Readiness & Vitals. Unpin an active Top ring first (or edit in ⚙ Layout).");
          return;
        }
        draftHero.push(item.key);
      }
      renderGoalsModalList();
    };

    row.querySelectorAll("[data-gm]").forEach((btn) => {
      btn.onclick = () => {
        const nextMode = btn.dataset.gm;
        const cur = draftGoals[item.key] || { ...g };
        cur.mode = nextMode;
        if (nextMode === "manual" && cur.value === "") {
          if (item.is_binary) cur.value = cur.dir === "lte" ? "0" : "1";
          else if ((item.default_goal ?? builtin?.value) !== undefined && (item.default_goal ?? builtin?.value) !== null) {
            cur.value = String(item.default_goal ?? builtin.value);
          }
        }
        draftGoals[item.key] = cur;
        renderGoalsModalList();
      };
    });

    const dirBtn = row.querySelector(".dir-btn");
    if (dirBtn) {
      dirBtn.onclick = () => {
        const cur = draftGoals[item.key] || { ...g };
        cur.dir = cur.dir === "gte" ? "lte" : "gte";
        if (item.is_binary && (cur.value === "" || cur.value === "0" || cur.value === "1")) {
          cur.value = cur.dir === "lte" ? "0" : "1";
          draftGoals[item.key] = cur;
          renderGoalsModalList();
          return;
        }
        draftGoals[item.key] = cur;
        dirBtn.textContent = cur.dir === "lte" ? "≤" : "≥";
        dirBtn.className = `dir-btn ${cur.dir}`;
      };
    }

    const valInp = row.querySelector(".goal-val-input");
    if (valInp) {
      valInp.oninput = () => {
        const cur = draftGoals[item.key] || { ...g };
        cur.value = valInp.value;
        draftGoals[item.key] = cur;
      };
    }

    const offInp = row.querySelector(".goal-offset-input");
    if (offInp) {
      offInp.oninput = () => {
        const cur = draftGoals[item.key] || { ...g };
        cur.offset = offInp.value;
        draftGoals[item.key] = cur;
      };
    }

    listEl.appendChild(row);
  });
}

function openGoalsModal(initialCat = "all", initialQuery = "") {
  modalCat = initialCat;
  modalQuery = initialQuery;
  draftGoals = {};
  draftMain = {};
  draftHero = [...getHeroMetrics()];
  draftOrder = getOrderedCategories().map((c) => c.key);

  getCatalog().forEach((item) => {
    draftMain[item.key] = isMetricOnMain(item);
    const raw = state.goals ? state.goals[item.key] : undefined;
    const builtin = getBuiltinTarget(item);
    const dynSpec = getDynamicGoalSpec(item);
    const defDir = item.default_dir || (builtin ? builtin.dir : "gte");
    const defMode = getDefaultGoalMode(item);
    const defOffset = String(item.default_offset ?? dynSpec?.defaultOffset ?? -350);
    const inPill = !(raw && typeof raw === "object" && raw.inPill === false);

    if (typeof raw === "number") {
      draftGoals[item.key] = { mode: "manual", value: String(raw), dir: defDir, offset: defOffset, inPill: true };
    } else if (raw && typeof raw === "object") {
      const hasVal = raw.value !== null && raw.value !== undefined && raw.value !== "";
      const m = (raw.mode === "auto" || raw.mode === "manual" || raw.mode === "off")
        ? raw.mode
        : (hasVal ? "manual" : defMode);
      draftGoals[item.key] = {
        mode: (m === "auto" && !dynSpec) ? (hasVal ? "manual" : "off") : m,
        value: hasVal ? String(raw.value) : (m === "manual" && item.default_goal != null ? String(item.default_goal) : ""),
        dir: raw.dir === "lte" || raw.dir === "gte" ? raw.dir : defDir,
        offset: raw.offset !== undefined && raw.offset !== null ? String(raw.offset) : defOffset,
        inPill
      };
    } else {
      draftGoals[item.key] = {
        mode: defMode,
        value: defMode === "manual" && item.default_goal != null ? String(item.default_goal) : "",
        dir: defDir,
        offset: defOffset,
        inPill: true
      };
    }
  });

  const searchEl = document.getElementById("goalsSearch");
  searchEl.value = modalQuery;
  renderGoalsModalList();
  document.getElementById("goalsModal").classList.add("open");
}

export function initOverviewTab() {
  const modal = document.getElementById("goalsModal");
  document.getElementById("goalsSearch").oninput = (e) => {
    modalQuery = e.target.value;
    renderGoalsModalList();
  };
  document.getElementById("closeGoals").onclick = () => modal.classList.remove("open");
  document.getElementById("saveGoals").onclick = () => {
    const nextGoals = {};
    const nextMain = {};

    getCatalog().forEach((item) => {
      const g = draftGoals[item.key];
      const builtin = getBuiltinTarget(item);
      const dynSpec = getDynamicGoalSpec(item);
      const defDir = item.default_dir || (builtin ? builtin.dir : "gte");
      const defMode = getDefaultGoalMode(item);
      const defOffset = item.default_offset ?? dynSpec?.defaultOffset ?? -350;
      const excludePill = g && g.inPill === false;

      if (g) {
        if (g.mode === "off") {
          if (defMode !== "off") nextGoals[item.key] = { mode: "off" };
        } else if (g.mode === "auto" && dynSpec) {
          if (dynSpec.kind === "burn_offset") {
            const parsedOff = Number(g.offset);
            const cleanOff = isNaN(parsedOff) ? defOffset : Math.max(-1200, Math.min(1200, Math.round(parsedOff)));
            if (defMode !== "auto" || cleanOff !== defOffset || excludePill) {
              nextGoals[item.key] = { mode: "auto", offset: cleanOff, ...(excludePill ? { inPill: false } : {}) };
            }
          } else if (defMode !== "auto" || excludePill) {
            nextGoals[item.key] = { mode: "auto", ...(excludePill ? { inPill: false } : {}) };
          }
        } else if (g.mode === "manual") {
          const trimmed = String(g.value).trim();
          const parsed = trimmed === "" ? null : Number(trimmed);
          if (parsed !== null && !isNaN(parsed) && parsed >= 0) {
            const isSameAsDefault = (defMode === "manual" && item.default_goal != null && Number(item.default_goal) === parsed && g.dir === defDir);
            if (!isSameAsDefault || excludePill) {
              nextGoals[item.key] = { mode: "manual", value: parsed, dir: g.dir, ...(excludePill ? { inPill: false } : {}) };
            }
          }
        }
      }
      if (draftMain[item.key] !== Boolean(item.default_main)) {
        nextMain[item.key] = Boolean(draftMain[item.key]);
      }
    });

    state.goals = nextGoals;
    state.mainMetrics = nextMain;
    state.heroMetrics = [...draftHero];
    state.categoryOrder = [...draftOrder];
    modal.classList.remove("open");
    markConfigPending();
  };
}

export function renderOverviewTab() {
  const container = document.getElementById("view-overview");
  if (!state.dashboardData || !Array.isArray(state.dashboardData.days) || !state.dashboardData.days.length) {
    container.innerHTML = `
      <div class="sources-card" style="text-align:center; padding:24px 16px;">
        <div style="font-size:28px; margin-bottom:8px;">📊</div>
        <div class="source-name" style="margin-bottom:6px;">No dashboard data cached yet</div>
        <div class="source-sub">Tap Sync on the Log tab to pull your latest dashboard_data.json from GitHub.</div>
      </div>
    `;
    return;
  }

  if (state.dashboardData.schema_version !== 2) {
    container.innerHTML = `
      <div class="sources-card" style="text-align:center; padding:24px 16px;">
        <div style="font-size:28px; margin-bottom:8px;">🔄</div>
        <div class="source-name" style="margin-bottom:6px;">Dashboard schema upgraded</div>
        <div class="source-sub">Tap <b>Sync with GitHub</b> on the Log tab to load the full metric catalog.</div>
      </div>
    `;
    return;
  }

  const selDate = appView.currentDate > localDateStr(0) ? localDateStr(0) : appView.currentDate;
  if (drillCategory) {
    renderDrillDownView(container, drillCategory, selDate);
  } else {
    renderSummaryView(container, getMergedDay(selDate), selDate);
  }
}