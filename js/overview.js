import {
  state, appView, OVERVIEW_CATEGORIES, localDateStr, formatDisplayDate, formatShortDate,
  getCatalog, getCatalogMap, getHeroMetrics, getOrderedCategories, isMetricOnMain,
  isDateProtected, toggleProtectedDate, getMergedDay, getBaselineStats,
  getEffectiveGoalObj, evaluateItemForDay, computeStreakForMetric,
  shiftCurrentDate, setCurrentDate, markConfigPending
} from "./state.js";
import { getBuiltinTarget, getBiometricBandMode } from "./targets.js";

let drillCategory = null;
let chartRange = 7;          // 1 | 7 | 30 | 90
let drillViewMode = "chart"; // "chart" | "heatmap"
let excludeToday = true;     // #28 exclude in-progress today from multi-day averages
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
  if (val === null || val === undefined || val === "") return "—";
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

function computeDailyGoalScore(catalog, day) {
  let hit = 0, total = 0;
  catalog.forEach((item) => {
    const gObj = getEffectiveGoalObj(item, day);
    if (gObj.value === null) return;
    if (day.v[item.key] === undefined || day.v[item.key] === null) return;
    const ev = evaluateItemForDay(item, day, null);
    if (ev.hit !== null) {
      total++;
      if (ev.hit) hit++;
    }
  });
  return { hit, total };
}

function renderMorningBrief(day, selDate, protInfo) {
  const sleepScore = day.v.sleep_score;
  const hrv = day.v.hrv;
  const rhr = day.v.rhr;
  const bb = day.v.body_battery_max;
  if (sleepScore === undefined && hrv === undefined && rhr === undefined && bb === undefined) return "";

  const hrvBase = getBaselineStats("hrv", selDate, 30);
  const rhrBase = getBaselineStats("rhr", selDate, 30);
  const sleepBase = getBaselineStats("sleep_score", selDate, 30);

  const prev3 = getDateWindow(selDate, 4).slice(0, 3).map((w) => getMergedDay(w.date));
  const recentMins = prev3.reduce((acc, d) => acc + (d.v.intensity_mins || 0), 0);

  let score = 0;
  const notes = [];
  if (sleepScore !== undefined) {
    if (sleepScore >= 80) score += 2;
    else if (sleepScore >= 65) score += 1;
    else { score -= 1; notes.push(`sleep score ${sleepScore}`); }
  }
  if (hrv !== undefined && hrvBase) {
    if (hrv >= hrvBase.mean - hrvBase.std * 0.5) score += 1;
    else { score -= 1; notes.push(`HRV below 30D avg (${Math.round(hrvBase.mean)} ms)`); }
  }
  if (rhr !== undefined && rhrBase) {
    if (rhr <= rhrBase.mean + rhrBase.std * 0.5) score += 1;
    else { score -= 1; notes.push(`RHR elevated (+${Math.round(rhr - rhrBase.mean)} bpm)`); }
  }
  if (bb !== undefined) {
    if (bb >= 75) score += 1;
    else if (bb < 55) { score -= 1; notes.push(`peak battery ${bb}`); }
  }

  let badgeText = "Steady Day", badgeCls = "steady";
  if (protInfo.protected) { badgeText = `🛡️ ${protInfo.reason}`; badgeCls = "recover"; }
  else if (score >= 4) { badgeText = "Push Day"; badgeCls = "push"; }
  else if (score <= 0) { badgeText = "Recovery Focus"; badgeCls = "recover"; }

  const fmtDiff = (val, base, unit) => {
    if (val === undefined || !base) return "30D: —";
    const diff = Math.round(val - base.mean);
    return `${diff > 0 ? "+" : ""}${diff}${unit} vs avg`;
  };

  const summaryLine = protInfo.protected
    ? `Streak protection active (${protInfo.reason}) — prioritize rest & recovery · 3D load: ${recentMins}m.`
    : (notes.length
        ? `Watch: ${notes.join(" · ")} · 3D active load: ${recentMins}m.`
        : `Overnight metrics look solid · 3D active load: ${recentMins}m.`);

  return `
    <div class="brief-card">
      <div class="brief-head">
        <span class="brief-title">Morning Brief</span>
        <span class="brief-badge ${badgeCls}">${badgeText}</span>
      </div>
      <div class="brief-grid">
        <div class="brief-stat">
          <div class="brief-k">Sleep</div>
          <div class="brief-v">${sleepScore ?? "—"}</div>
          <div class="brief-d">${fmtDiff(sleepScore, sleepBase, "")}</div>
        </div>
        <div class="brief-stat">
          <div class="brief-k">HRV</div>
          <div class="brief-v">${hrv !== undefined ? `${hrv}ms` : "—"}</div>
          <div class="brief-d">${fmtDiff(hrv, hrvBase, "")}</div>
        </div>
        <div class="brief-stat">
          <div class="brief-k">RHR</div>
          <div class="brief-v">${rhr !== undefined ? `${rhr}` : "—"}</div>
          <div class="brief-d">${fmtDiff(rhr, rhrBase, "")}</div>
        </div>
        <div class="brief-stat">
          <div class="brief-k">Battery</div>
          <div class="brief-v">${bb ?? "—"}</div>
          <div class="brief-d">${day.v.sleep_hours ? `${day.v.sleep_hours}h slept` : "Peak"}</div>
        </div>
      </div>
      <div class="brief-note">${summaryLine}</div>
    </div>
  `;
}

function renderEnergyAndMacrosRange(calcDays, rangeDays) {
  const days = calcDays.map((w) => w.data);
  const nutrDays = days.filter((d) => d.v.calories_in !== undefined && d.v.calories_in !== null);
  const matchedDays = nutrDays.filter((d) => d.v.total_kcal !== undefined && d.v.total_kcal !== null);

  let html = "";
  if (rangeDays === 1) {
    const day = days[0];
    const calIn = day.v.calories_in, calOut = day.v.total_kcal;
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
  } else if (matchedDays.length > 0) {
    const totIn = matchedDays.reduce((s, d) => s + Number(d.v.calories_in), 0);
    const totOut = matchedDays.reduce((s, d) => s + Number(d.v.total_kcal), 0);
    const totNet = Math.round(totIn - totOut);
    const n = matchedDays.length;
    const avgNet = Math.round(totNet / n);
    html += `
      <div class="energy-balance-row">
        <span>In (${n}d): <b>${Math.round(totIn).toLocaleString()}</b></span>
        <span>Burn: <b>${Math.round(totOut).toLocaleString()}</b></span>
        <span class="energy-net">Net: ${totNet > 0 ? "+" : ""}${totNet.toLocaleString()} kcal</span>
      </div>
      <div class="energy-sub-row">
        Daily avg (${n} logged ${n === 1 ? "day" : "days"}): ${Math.round(totIn / n).toLocaleString()} in · ${Math.round(totOut / n).toLocaleString()} burn · ${avgNet > 0 ? "+" : ""}${avgNet.toLocaleString()} net
      </div>
    `;
  } else if (days.some((d) => d.v.total_kcal !== undefined)) {
    const burnDays = days.filter((d) => d.v.total_kcal !== undefined);
    const totBurn = burnDays.reduce((s, d) => s + Number(d.v.total_kcal), 0);
    html += `
      <div class="energy-balance-row">
        <span>No food logged in range</span>
        <span class="energy-net">Burn (${burnDays.length}d): ${Math.round(totBurn).toLocaleString()} kcal</span>
      </div>
    `;
  }

  const macroDays = days.filter((d) => (d.v.protein_g || 0) + (d.v.carbs_g || 0) + (d.v.fat_g || 0) > 0);
  if (macroDays.length > 0) {
    const sumP = macroDays.reduce((s, d) => s + (d.v.protein_g || 0), 0);
    const sumC = macroDays.reduce((s, d) => s + (d.v.carbs_g || 0), 0);
    const sumF = macroDays.reduce((s, d) => s + (d.v.fat_g || 0), 0);
    const pK = sumP * 4, cK = sumC * 4, fK = sumF * 9;
    const totK = pK + cK + fK;
    if (totK > 0) {
      const pPct = Math.round((pK / totK) * 100);
      const cPct = Math.round((cK / totK) * 100);
      const fPct = Math.max(0, 100 - pPct - cPct);
      const avgP = Math.round(sumP / macroDays.length);
      const avgC = Math.round(sumC / macroDays.length);
      const avgF = Math.round(sumF / macroDays.length);
      const suffix = rangeDays > 1 ? "/d" : "";
      html += `
        <div class="stages-bar">
          <div class="macro-p" style="width:${pPct}%"></div>
          <div class="macro-c" style="width:${cPct}%"></div>
          <div class="macro-f" style="width:${fPct}%"></div>
        </div>
        <div class="stages-legend">
          <span><i class="legend-dot macro-p"></i>Protein ${avgP}g${suffix} (${pPct}%)</span>
          <span><i class="legend-dot macro-c"></i>Carbs ${avgC}g${suffix} (${cPct}%)</span>
          <span><i class="legend-dot macro-f"></i>Fat ${avgF}g${suffix} (${fPct}%)</span>
        </div>
      `;
    }
  }
  return html;
}

function renderSleepStagesRange(calcDays) {
  const sleepDays = calcDays.map((w) => w.data).filter((d) => d.v.sleep_hours > 0);
  if (!sleepDays.length) return "";
  const n = sleepDays.length;
  const deep = sleepDays.reduce((s, d) => s + (d.v.deep_hours || 0), 0) / n;
  const rem = sleepDays.reduce((s, d) => s + (d.v.rem_hours || 0), 0) / n;
  const light = sleepDays.reduce((s, d) => s + (d.v.light_hours || 0), 0) / n;
  const awake = sleepDays.reduce((s, d) => s + (d.v.awake_hours || 0), 0) / n;
  const tot = deep + rem + light + awake;
  if (tot <= 0) return "";

  const r1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
  return `
    <div class="stages-bar">
      <div class="stage-deep" style="width:${(deep / tot * 100).toFixed(1)}%"></div>
      <div class="stage-rem" style="width:${(rem / tot * 100).toFixed(1)}%"></div>
      <div class="stage-light" style="width:${(light / tot * 100).toFixed(1)}%"></div>
      <div class="stage-awake" style="width:${(awake / tot * 100).toFixed(1)}%"></div>
    </div>
    <div class="stages-legend">
      <span><i class="legend-dot stage-deep"></i>Deep ${r1(deep)}h (${Math.round(deep / tot * 100)}%)</span>
      <span><i class="legend-dot stage-rem"></i>REM ${r1(rem)}h (${Math.round(rem / tot * 100)}%)</span>
      <span><i class="legend-dot stage-light"></i>Light ${r1(light)}h (${Math.round(light / tot * 100)}%)</span>
      <span><i class="legend-dot stage-awake"></i>Awake ${r1(awake)}h</span>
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
    if (pct >= 0.9) scoreCls = "tier-gold";
    else if (pct >= 0.7) scoreCls = "tier-green";
    else if (pct >= 0.45) scoreCls = "tier-yellow";
    else scoreCls = "tier-red";
  }

  const heroHtml = getHeroMetrics().map((key) => {
    const item = catMap[key];
    if (!item) return "";
    const val = day.v[key];
    const base = getBiometricBandMode(item) ? getBaselineStats(item.key, selDate, 30) : null;
    const ev = evaluateItemForDay(item, day, base);
    const subTarget = ev.target !== undefined ? `${ev.dir === "lte" ? "≤" : "/"} ${fmtCompact(ev.target, item.unit)}` : "";
    return `
      <div class="ring-tile ${ev.tier === "gold" ? "gold-glow" : ""}" data-drill="${item.category}">
        ${ev.tier === "gold" ? `<span class="gold-star" title="Crushed it">✦</span>` : ""}
        <div class="ring-wrap">
          ${ringSvg(ev.pct, ev.tier, false)}
          <div class="ring-center">${item.is_binary ? (val >= 1 ? "✓" : "—") : fmtCompact(val, item.unit)}</div>
        </div>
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
      const ev = evaluateItemForDay(item, day, base);
      const showRing = ev.tier !== "info" && ev.tier !== "none";

      let subHtml = "";
      if (ev.target !== undefined) {
        subHtml = `<div class="stat-goal">${ev.dir === "lte" ? "≤" : "≥"} ${fmtCompact(ev.target, item.unit)}</div>`;
      } else if (item.is_scale) {
        subHtml = `<div class="stat-goal">${val >= 9 ? "Crushed ✦" : (val >= 7 ? "Good" : (val >= 5 ? "Okay" : (val ? "Low" : "—")))}</div>`;
      } else if (needBase) {
        const dp = deltaPillHtml(item, val, selDate, base);
        subHtml = dp ? `<div class="stat-goal">${dp}</div>` : (item.key === "hrv" && day.meta.hrv_status ? `<div class="stat-goal">${day.meta.hrv_status}</div>` : "");
      } else if (item.key === "temp_max_c" && day.meta.city) {
        subHtml = `<div class="stat-goal">${day.meta.city}</div>`;
      }

      return `
        <div class="stat-cell ${ev.tier === "gold" ? "gold-glow" : ""}">
          ${ev.tier === "gold" ? `<span class="gold-star" style="top:3px;right:5px;font-size:9px;">✦</span>` : ""}
          <div class="stat-info">
            <div class="stat-lbl" title="${item.label}">${item.label}</div>
            <div class="stat-val">${fmtVal(val, item.unit, item.is_binary)}</div>
            ${subHtml}
          </div>
          ${showRing ? ringSvg(ev.pct, ev.tier, true) : ""}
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
      extraHtml = renderSleepStagesRange([{ date: selDate, data: day }]);
    } else if (cat.key === "food_drink") {
      extraHtml = renderEnergyAndMacrosRange([{ date: selDate, data: day }], 1);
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
    ? `<span class="ov-score-pill" title="Active goals hit on this day"><span class="health-dot ${scoreCls}"></span>${dailyScore.hit}/${dailyScore.total} goals</span>`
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
    ${renderMorningBrief(day, selDate, protInfo)}
    <div class="hero-rings">${heroHtml}</div>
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
  document.getElementById("toggleProtectBtn").onclick = () => toggleProtectedDate(selDate);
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

/* --- Chart Renderers (with #38 Tap-to-Jump) --- */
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
    return `
      <div class="bar-slot clickable" data-jump-date="${s.jumpDate}" title="${s.title}">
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
    weeks.unshift({
      start: slice[0].date,
      end: slice[slice.length - 1].date,
      avg,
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
    const fakeDay = { date: wk.end, v: { [item.key]: wk.avg }, meta: wk.refDay.meta };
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
      ? (item.is_binary ? (val >= 1 ? "✓" : "·") : fmtCompact(val, ""))
      : "—";
    return `
      <div class="hm-cell clickable tier-${ev.tier} ${w.date === selDate ? "is-sel" : ""}" data-jump-date="${w.date}" title="${w.date}: ${fmtVal(val, item.unit, item.is_binary)} (tap to jump)">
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
  if (gObj.value === null && !item.is_scale && !builtin) return "";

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
    const maxVal = Math.max(
      ...numericPlot,
      refTarget !== null && refTarget > 0 ? refTarget * 1.25 : 0,
      item.is_scale ? 10 : (item.is_binary ? 1 : 0.01)
    );
    const slots = windowDays.map((w, i) => {
      const v = plotVals[i];
      const ev = evaluateItemForDay(item, w.data, baseStats);
      const isDim = omittingToday && w.date === todayStr;
      return {
        val: v,
        tier: ev.tier,
        isSel: w.date === selDate,
        isDimmed: isDim,
        jumpDate: w.date,
        floatText: v !== null ? (item.is_binary ? (v >= 1 ? "✓" : "·") : fmtCompact(v, "")) : "",
        axisLabel: windowDays.length <= 7 ? w.weekday : (i % 5 === 0 || i === windowDays.length - 1 ? String(w.dayNum) : ""),
        title: `${w.date}: ${fmtVal(v, item.unit, item.is_binary)}${isDim ? " (in progress, excluded from avg)" : ""} · Tap to jump`
      };
    });
    visualHtml = renderSeparatedBars(slots, maxVal, refTarget, refDir, item, windowDays.length >= 30, windowDays.length <= 7);
  }

  const avgText = avg !== null
    ? (item.is_binary ? `${Math.round(avg * 100)}% of days` : `Avg: ${fmtVal(avg, item.unit)}`)
    : "No data in range";
  const targetText = refTarget !== null
    ? ` · ${refSource ? refSource + " " : ""}${refDir === "lte" ? "≤" : "≥"} ${fmtVal(refTarget, item.unit)}`
    : (selEval.source === "30D Norm" ? " · vs 30D Norm" : "");

  return {
    avgText,
    targetText,
    selEval,
    deltaHtml: deltaPillHtml(item, selVal, selDate, baseStats),
    streaksHtml: buildStreakBadgesHtml(item, selDate, rangeDays),
    selValText: fmtVal(selVal, item.unit, item.is_binary),
    visualHtml
  };
}

function renderWorkoutsDrillCard(calcDays, selDate, rangeDays) {
  const list = [];
  for (let i = calcDays.length - 1; i >= 0; i--) {
    const w = calcDays[i];
    (w.data.activities || []).forEach((a) => list.push({ ...a, date: w.date }));
  }

  if (!list.length) {
    if (rangeDays === 1) {
      return `
        <div class="workout-card">
          <div class="cat-title">Workouts on ${formatShortDate(selDate)}</div>
          <div class="empty-hint" style="margin-top:4px;">No workouts recorded on this day.</div>
        </div>
      `;
    }
    return "";
  }

  const totMins = Math.round(list.reduce((s, a) => s + (a.duration_min || 0), 0));
  const totKm = Math.round(list.reduce((s, a) => s + (a.distance_km || 0), 0) * 10) / 10;
  const hrs = Math.floor(totMins / 60);
  const minsRem = totMins % 60;
  const durStr = hrs > 0 ? `${hrs}h ${minsRem}m` : `${totMins}m`;
  const heading = rangeDays === 1 ? `Workouts · ${formatShortDate(selDate)}` : `Workouts (${rangeDays}D)`;
  const totalsStr = `${list.length} total${totMins > 0 ? ` · ${durStr}` : ""}${totKm > 0 ? ` · ${totKm} km` : ""}`;

  const visible = list.slice(0, 6);
  const rows = visible.map((a) => {
    const rightBits = [];
    if (a.duration_min) rightBits.push(`${Math.round(a.duration_min)} min`);
    if (a.distance_km) rightBits.push(`${a.distance_km} km`);
    const subBits = [formatShortDate(a.date)];
    if (a.elev_m) subBits.push(`↗ ${a.elev_m}m`);
    if (a.calories) subBits.push(`${a.calories} kcal`);
    if (a.avg_hr) subBits.push(`${a.avg_hr} bpm`);
    return `
      <div class="workout-item clickable" data-jump-date="${a.date}">
        <div>
          <div class="workout-name">🏅 ${a.name}</div>
          <div class="workout-sub">${subBits.join(" · ")}</div>
        </div>
        <div class="workout-stats">${rightBits.join(" · ") || "Logged"}</div>
      </div>
    `;
  }).join("");

  const moreNote = list.length > visible.length
    ? `<div class="empty-hint" style="margin-top:8px;">Showing latest ${visible.length} of ${list.length} workouts.</div>`
    : "";

  return `
    <div class="workout-card">
      <div class="workout-head">
        <div class="cat-title">${heading}</div>
        <div class="workout-totals">${totalsStr}</div>
      </div>
      ${rows}
      ${moreNote}
    </div>
  `;
}

function renderOneDCardHtml(item, selDay, selDate) {
  const val = selDay.v[item.key];
  const baseStats = getBaselineStats(item.key, selDate, 30);
  const ev = evaluateItemForDay(item, selDay, baseStats);
  const gObj = getEffectiveGoalObj(item, selDay);
  const builtin = getBuiltinTarget(item);

  let targetLine = "Daily value";
  if (ev.target !== undefined) targetLine = `${ev.source ? ev.source + " " : ""}${ev.dir === "lte" ? "≤" : "≥"} ${fmtVal(ev.target, item.unit)}`;
  else if (item.is_scale) targetLine = "Scale 1–10";
  else if (ev.source === "30D Norm") targetLine = "vs 30D Norm";

  const delta = deltaPillHtml(item, val, selDate, baseStats);
  const showStreak = gObj.value !== null || item.is_scale || Boolean(builtin);
  const streak = showStreak ? computeStreakForMetric(item, selDate, 1) : null;

  return `
    <div class="one-d-card ${ev.tier === "gold" ? "gold-glow" : ""}">
      ${ev.tier === "gold" ? `<span class="gold-star">✦</span>` : ""}
      <div class="ring-wrap">
        ${ringSvg(ev.pct, ev.tier, false)}
        <div class="ring-center">${item.is_binary ? (val >= 1 ? "✓" : "—") : fmtCompact(val, item.unit)}</div>
      </div>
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

  const windowDays = getDateWindow(selDate, chartRange).map((w) => ({ ...w, data: getMergedDay(w.date) }));
  const calcDays = omittingToday
    ? getDateWindow(localDateStr(-1), chartRange).map((w) => ({ ...w, data: getMergedDay(w.date) }))
    : windowDays;
  const selDay = windowDays[windowDays.length - 1].data;

  const fallback7Days = chartRange === 1
    ? getDateWindow(selDate, 7).map((w) => ({ ...w, data: getMergedDay(w.date) }))
    : windowDays;
  const fallback7Calc = chartRange === 1 ? fallback7Days : calcDays;

  const q = drillQuery.trim().toLowerCase();
  const filtered = q ? allItems.filter((c) => c.label.toLowerCase().includes(q) || c.key.toLowerCase().includes(q)) : allItems;

  const featured = [];
  const others = [];
  filtered.forEach((item) => {
    const gObj = getEffectiveGoalObj(item, selDay);
    if (q || isMetricOnMain(item) || gObj.value !== null || filtered.length <= 8) featured.push(item);
    else others.push(item);
  });

  const rangeSuffix = omittingToday ? `${chartRange}D · excl. today` : `${chartRange}D`;
  let topExtras = "";
  if (catKey === "activity") {
    topExtras = renderWorkoutsDrillCard(calcDays, selDate, chartRange);
  } else if (catKey === "food_drink") {
    const em = renderEnergyAndMacrosRange(calcDays, chartRange);
    if (em) topExtras = `<div class="workout-card"><div class="cat-title">Energy Balance & Macros (${rangeSuffix})</div>${em}</div>`;
  } else if (catKey === "sleep") {
    const ss = renderSleepStagesRange(calcDays);
    if (ss) topExtras = `<div class="workout-card"><div class="cat-title">Sleep Stages (${chartRange === 1 ? formatShortDate(selDate) : `${rangeSuffix} Avg`})</div>${ss}</div>`;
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
              <div class="chart-meta">Selected: ${b.selValText} · ${b.avgText}${b.targetText}</div>
            </div>
            <button class="mini-btn" data-edit-metric="${item.key}" title="Edit goal or Main pin">🎯</button>
          </div>
          ${b.streaksHtml}
          ${b.visualHtml}
        </div>
      `;
    }).join("");
  }

  let othersHtml = "";
  if (others.length > 0) {
    const rows = others.map((item) => {
      const isOpen = expandAllExtra || expandedKeys.has(item.key);
      const effRange = chartRange === 1 ? 7 : chartRange;
      const b = buildMetricVisual(item, fallback7Days, fallback7Calc, selDate, effRange, omittingToday);
      const tier = b.selEval.tier;
      const subText = chartRange === 1
        ? `${b.targetText ? b.targetText.replace(/^ · /, "") : "Daily value"}${b.deltaHtml ? ` ${b.deltaHtml}` : ""}`
        : `${chartRange}D ${b.avgText}${b.targetText}`;
      return `
        <div class="all-row tier-${tier}">
          <div class="all-row-head" data-toggle-key="${item.key}">
            <div class="all-row-left">
              <div class="all-row-title">${item.label}</div>
              <div class="all-row-sub">${subText}</div>
            </div>
            <div class="all-row-right">
              <span class="all-row-val">${b.selValText}</span>
              <span class="health-dot tier-${tier}" title="${b.selEval.source || "Status"}: ${tier}"></span>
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

    othersHtml = `
      <div class="section-header">
        <h2>All Other ${cat.title} (${others.length})</h2>
        <button class="organize-btn" id="toggleExpandAllBtn">${expandAllExtra ? "Collapse All" : "Expand All"}</button>
      </div>
      ${rows}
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
    ${allItems.length > 6 ? `<input type="text" class="search-input" id="drillSearchInput" placeholder="Search all ${allItems.length} ${cat.title.toLowerCase()} metrics..." value="${drillQuery.replace(/"/g, "&quot;")}" />` : ""}
    ${featuredHtml || (!othersHtml ? `<div class="empty-hint" style="text-align:center; padding:18px;">No metrics match "${drillQuery}".</div>` : "")}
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
      renderOverviewTab();
    };
  });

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
      if (expandAllExtra) { expandAllExtra = false; expandedKeys = new Set(others.map((o) => o.key)); expandedKeys.delete(k); }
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

/* --- Goals & Layout Settings Modal (#39) --- */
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
    heroSec.innerHTML = `<div class="cat-title" style="margin:4px 0 8px;">Top 4 Hero Rings</div>`;
    for (let slot = 0; slot < 4; slot++) {
      const row = document.createElement("div");
      row.className = "goal-row";
      const opts = catalog.map((c) => `<option value="${c.key}" ${draftHero[slot] === c.key ? "selected" : ""}>${c.label}</option>`).join("");
      row.innerHTML = `
        <div class="source-name">Ring ${slot + 1}</div>
        <select class="layout-select" data-hero-slot="${slot}">${opts}</select>
      `;
      row.querySelector("select").onchange = (e) => { draftHero[slot] = e.target.value; };
      heroSec.appendChild(row);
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
    const g = draftGoals[item.key] || { value: "", dir: item.default_dir || "gte" };
    const pinned = Boolean(draftMain[item.key]);
    const builtin = getBuiltinTarget(item);
    let defHint = item.unit ? `Unit: ${item.unit}` : "No default goal";
    if (item.default_goal !== undefined && item.default_goal !== null) {
      defHint = `Default: ${item.default_dir === "lte" ? "≤" : "≥"} ${item.default_goal}${item.unit}`;
    } else if (builtin) {
      defHint = `${builtin.source}: ${builtin.dir === "lte" ? "≤" : "≥"} ${builtin.value}${item.unit}`;
    } else if (item.is_scale) {
      defHint = "Scale 1–10 (9–10 crushed)";
    } else if (getBiometricBandMode(item)) {
      defHint = "Auto-graded vs 30D Norm";
    }

    const row = document.createElement("div");
    row.className = "goal-row";
    row.innerHTML = `
      <div class="goal-info">
        <div class="source-name">${item.label}</div>
        <div class="source-sub">${defHint}</div>
      </div>
      <div class="goal-ctrls">
        <button class="pin-btn ${pinned ? "active" : ""}" title="Show on main Overview card">Main</button>
        <button class="dir-btn ${g.dir}" title="Toggle goal direction (≥ or ≤)">${g.dir === "lte" ? "≤" : "≥"}</button>
        <input type="number" step="any" min="0" class="goal-val-input" value="${g.value}" placeholder="${item.default_goal ?? builtin?.value ?? "—"}" />
      </div>
    `;

    const pinBtn = row.querySelector(".pin-btn");
    pinBtn.onclick = () => {
      draftMain[item.key] = !draftMain[item.key];
      pinBtn.classList.toggle("active", draftMain[item.key]);
    };

    const dirBtn = row.querySelector(".dir-btn");
    dirBtn.onclick = () => {
      const nextDir = (draftGoals[item.key]?.dir || item.default_dir || "gte") === "gte" ? "lte" : "gte";
      draftGoals[item.key] = { value: draftGoals[item.key]?.value ?? "", dir: nextDir };
      dirBtn.textContent = nextDir === "lte" ? "≤" : "≥";
      dirBtn.className = `dir-btn ${nextDir}`;
    };

    const valInp = row.querySelector(".goal-val-input");
    valInp.oninput = () => {
      draftGoals[item.key] = { value: valInp.value, dir: draftGoals[item.key]?.dir || item.default_dir || "gte" };
    };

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
    const defDir = item.default_dir || (builtin ? builtin.dir : "gte");
    if (typeof raw === "number") {
      draftGoals[item.key] = { value: String(raw), dir: defDir };
    } else if (raw && typeof raw === "object") {
      draftGoals[item.key] = {
        value: raw.value !== null && raw.value !== undefined ? String(raw.value) : "",
        dir: raw.dir === "lte" || raw.dir === "gte" ? raw.dir : defDir
      };
    } else {
      draftGoals[item.key] = { value: "", dir: defDir };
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
      const defDir = item.default_dir || (builtin ? builtin.dir : "gte");
      if (g) {
        const trimmed = String(g.value).trim();
        const parsed = trimmed === "" ? null : Number(trimmed);
        const dirChanged = g.dir !== defDir;
        if ((parsed !== null && !isNaN(parsed) && parsed >= 0) || dirChanged) {
          nextGoals[item.key] = { value: parsed !== null && !isNaN(parsed) ? parsed : null, dir: g.dir };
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