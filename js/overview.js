import {
  state, appView, DEFAULT_GOALS, localDateStr, formatDisplayDate,
  getMergedDay, getEffectiveGoal, evaluateGoal, computeStreakForMetric,
  shiftCurrentDate, setCurrentDate, markConfigPending
} from "./state.js";

let drillCategory = null; // null | "activity" | "sleep" | "food_drink" | "vitals" | "mind_env"
let chartRange = 7;       // 7 | 30

const CATEGORY_META = {
  activity: {
    title: "Activity", icon: "🏃",
    metrics: [
      { key: "steps", label: "Steps", unit: "", goalKey: "steps" },
      { key: "intensity_mins", label: "Active Mins", unit: "m", goalKey: "intensity_mins" },
      { key: "floors", label: "Floors", unit: "", goalKey: "floors" },
      { key: "active_kcal", label: "Active Burn", unit: "kcal", goalKey: "active_kcal" },
      { key: "distance_km", label: "Distance", unit: "km" }
    ]
  },
  sleep: {
    title: "Sleep", icon: "🌙",
    metrics: [
      { key: "sleep_hours", label: "Time Asleep", unit: "h", goalKey: "sleep_hours" },
      { key: "in_bed_hours", label: "Time in Bed", unit: "h", goalKey: "in_bed_hours" },
      { key: "sleep_score", label: "Sleep Score", unit: "", goalKey: "sleep_score" },
      { key: "deep_hours", label: "Deep Sleep", unit: "h" },
      { key: "rem_hours", label: "REM Sleep", unit: "h" }
    ]
  },
  food_drink: {
    title: "Food & Drink", icon: "🥗",
    metrics: [
      { key: "water_l", label: "Water", unit: "L", goalKey: "water_l" },
      { key: "calories_in", label: "Calories In", unit: "kcal", goalKey: "calories_in" },
      { key: "protein_g", label: "Protein", unit: "g", goalKey: "protein_g" },
      { key: "fiber_g", label: "Fiber", unit: "g", goalKey: "fiber_g" },
      { key: "coffees", label: "Coffees", unit: "", goalKey: "coffees" },
      { key: "alcohol", label: "Alcohol", unit: "", goalKey: "alcohol" }
    ]
  },
  vitals: {
    title: "Recovery & Vitals", icon: "❤️",
    metrics: [
      { key: "body_battery_max", label: "Peak Battery", unit: "", goalKey: "body_battery_max" },
      { key: "stress_avg", label: "Avg Stress", unit: "", goalKey: "stress_avg" },
      { key: "rhr", label: "Resting HR", unit: "bpm" },
      { key: "hrv", label: "HRV (Last Night)", unit: "ms" }
    ]
  },
  mind_env: {
    title: "Mood & Environment", icon: "☀️",
    metrics: [
      { key: "mood", label: "Mood", unit: "/10" },
      { key: "energy", label: "Energy", unit: "/10" },
      { key: "sunshine_hours", label: "Sunshine", unit: "h" },
      { key: "temp_max_c", label: "High Temp", unit: "°C" }
    ]
  }
};

function fmtVal(val, unit = "") {
  if (val === null || val === undefined || val === "") return "—";
  const n = Number(val);
  if (isNaN(n)) return String(val);
  if (unit === "" && n >= 1000) return n.toLocaleString();
  const s = Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
  return unit === "/10" ? `${s}/10` : `${s}${unit ? " " + unit : ""}`;
}

function fmtCompact(val, unit = "") {
  if (val === null || val === undefined || val === "") return "—";
  const n = Number(val);
  if (isNaN(n)) return String(val);
  if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  const s = Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
  return `${s}${unit === "h" || unit === "L" || unit === "m" ? unit : ""}`;
}

function ringSvg(pct, tier, mini = false) {
  const r = mini ? 13 : 26;
  const cx = mini ? 17 : 32;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.max(0, Math.min(1, pct)));
  const cls = mini ? "mini-ring" : "ring";
  return `
    <svg class="${cls}-svg" viewBox="0 0 ${cx * 2} ${cx * 2}">
      <circle class="${cls}-bg" cx="${cx}" cy="${cx}" r="${r}"></circle>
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
      dayNum: dt.getDate()
    });
  }
  return out;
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

function renderSummaryView(container, day) {
  const heroDefs = [
    { key: "steps", cat: "activity", label: "Steps", unit: "" },
    { key: "sleep_hours", cat: "sleep", label: "Sleep", unit: "h" },
    { key: "intensity_mins", cat: "activity", label: "Active", unit: "m" },
    { key: "water_l", cat: "food_drink", label: "Water", unit: "L" }
  ];

  const heroHtml = heroDefs.map((h) => {
    const val = day[h.cat] ? day[h.cat][h.key] : null;
    const goal = getEffectiveGoal(h.key, day);
    const ev = evaluateGoal(val, goal, DEFAULT_GOALS[h.key].mode, h.key);
    return `
      <div class="ring-tile" data-drill="${h.cat}">
        <div class="ring-wrap">
          ${ringSvg(ev.pct, ev.tier, false)}
          <div class="ring-center">${fmtCompact(val, h.unit)}</div>
        </div>
        <div class="ring-label">${h.label}</div>
        <div class="ring-sub">/ ${fmtCompact(goal, h.unit)}</div>
      </div>
    `;
  }).join("");

  const cardsHtml = Object.entries(CATEGORY_META).map(([catKey, meta]) => {
    const sec = day[catKey] || {};
    const cells = meta.metrics.slice(0, 4).map((m) => {
      const val = sec[m.key];
      let ringHtml = "";
      let goalSub = "";
      if (m.goalKey && DEFAULT_GOALS[m.goalKey]) {
        const g = getEffectiveGoal(m.goalKey, day);
        const def = DEFAULT_GOALS[m.goalKey];
        const ev = evaluateGoal(val, g, def.mode, m.goalKey);
        ringHtml = ringSvg(ev.pct, ev.tier, true);
        goalSub = `<div class="stat-goal">${def.mode === "limit" ? "≤" : "Goal:"} ${fmtCompact(g, m.unit)}</div>`;
      } else if (m.key === "hrv" && sec.hrv_status) {
        goalSub = `<div class="stat-goal">${sec.hrv_status}</div>`;
      } else if (m.key === "temp_max_c" && sec.city) {
        goalSub = `<div class="stat-goal">${sec.city}</div>`;
      }
      return `
        <div class="stat-cell">
          <div class="stat-info">
            <div class="stat-lbl">${m.label}</div>
            <div class="stat-val">${fmtVal(val, m.unit)}</div>
            ${goalSub}
          </div>
          ${ringHtml}
        </div>
      `;
    }).join("");

    let extraHtml = "";
    if (catKey === "sleep" && sec.sleep_hours > 0) {
      const deep = sec.deep_hours || 0, rem = sec.rem_hours || 0,
            light = sec.light_hours || 0, awake = sec.awake_hours || 0;
      const tot = deep + rem + light + awake;
      if (tot > 0) {
        extraHtml = `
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
            <span><i class="legend-dot stage-awake"></i>Awake ${awake}h</span>
          </div>
        `;
      }
    }

    return `
      <div class="dash-card" data-drill="${catKey}">
        <div class="dash-card-head">
          <div class="dash-card-title"><span>${meta.icon}</span><span>${meta.title}</span></div>
          <span class="dash-card-chev">Trends ›</span>
        </div>
        <div class="stat-grid">${cells}</div>
        ${extraHtml}
      </div>
    `;
  }).join("");

  container.innerHTML = `
    ${renderDateHeader()}
    <div class="ov-toolbar">
      <h2>Daily Overview</h2>
      <button class="organize-btn" id="openGoalsBtn">🎯 Goals</button>
    </div>
    <div class="hero-rings">${heroHtml}</div>
    <div class="tier-legend">
      <span><i class="tier-swatch swatch-red"></i>Short</span>
      <span><i class="tier-swatch swatch-yellow"></i>Close</span>
      <span><i class="tier-swatch swatch-green"></i>Hit</span>
      <span><i class="tier-swatch swatch-rainbow"></i>Crushed</span>
    </div>
    ${cardsHtml}
  `;

  bindDateHeader();
  document.getElementById("openGoalsBtn").onclick = openGoalsModal;
  container.querySelectorAll("[data-drill]").forEach((el) => {
    el.onclick = () => { drillCategory = el.dataset.drill; renderOverviewTab(); window.scrollTo(0, 0); };
  });
}

function renderDrillDownView(container, catKey, selDate) {
  const meta = CATEGORY_META[catKey];
  const windowDates = getDateWindow(selDate, chartRange);
  const windowDays = windowDates.map((w) => ({ ...w, data: getMergedDay(w.date) }));

  const chartsHtml = meta.metrics.map((m) => {
    const hasGoal = Boolean(m.goalKey && DEFAULT_GOALS[m.goalKey]);
    const def = hasGoal ? DEFAULT_GOALS[m.goalKey] : null;
    const streak = hasGoal ? computeStreakForMetric(m.goalKey) : null;
    const selDay = windowDays[windowDays.length - 1].data;
    const selVal = selDay[catKey] ? selDay[catKey][m.key] : null;
    const refGoal = hasGoal ? getEffectiveGoal(m.goalKey, selDay) : null;

    const vals = windowDays.map((w) => {
      const v = w.data[catKey] ? w.data[catKey][m.key] : null;
      return v === null || v === undefined ? null : Number(v);
    });
    const maxVal = Math.max(
      ...vals.filter((v) => v !== null),
      refGoal ? refGoal * 1.25 : 0,
      m.unit === "/10" ? 10 : 1
    );

    const goalLineHtml = refGoal
      ? `<div class="goal-line" style="bottom:${Math.min(94, (refGoal / maxVal) * 100).toFixed(1)}%">
           <span class="goal-line-tag">${def.mode === "limit" ? "≤" : "Goal"} ${fmtCompact(refGoal, m.unit)}</span>
         </div>`
      : "";

    const barsHtml = windowDays.map((w, i) => {
      const v = vals[i];
      const dayGoal = hasGoal ? getEffectiveGoal(m.goalKey, w.data) : null;
      const tier = hasGoal
        ? evaluateGoal(v, dayGoal, def.mode, m.goalKey).tier
        : (v !== null ? "green" : "none");
      const hPct = v !== null ? Math.max(4, Math.min(100, (v / maxVal) * 100)) : 3;
      const valLbl = chartRange === 7 && v !== null ? fmtCompact(v, "") : "";
      const dayLbl = chartRange === 7 ? w.weekday : (i % 5 === 0 || i === windowDays.length - 1 ? w.dayNum : "");
      return `
        <div class="bar-col" title="${w.date}: ${fmtVal(v, m.unit)}">
          ${chartRange === 7 ? `<div class="bar-val">${valLbl}</div>` : ""}
          <div class="bar-track">
            <div class="bar-fill tier-${tier}" style="height:${hPct.toFixed(1)}%"></div>
          </div>
          <div class="bar-day ${w.date === selDate ? "is-sel" : ""}">${dayLbl}</div>
        </div>
      `;
    }).join("");

    const streakHtml = streak
      ? `<div class="streak-badges">
           <span class="streak-pill ${streak.current > 0 ? "hot" : ""}">🔥 ${streak.current}d</span>
           <span class="streak-pill">🏆 ${streak.best}d</span>
         </div>`
      : "";

    return `
      <div class="chart-card">
        <div class="chart-top">
          <div>
            <div class="chart-title">${m.label}</div>
            <div class="chart-meta">Selected: ${fmtVal(selVal, m.unit)}${refGoal ? ` · ${def.mode === "limit" ? "Limit" : "Goal"} ${fmtVal(refGoal, m.unit)}` : ""}</div>
          </div>
          ${streakHtml}
        </div>
        <div class="bar-chart ${chartRange === 30 ? "dense" : ""}">
          ${goalLineHtml}
          ${barsHtml}
        </div>
      </div>
    `;
  }).join("");

  container.innerHTML = `
    <div class="drill-head">
      <button class="back-btn" id="drillBackBtn">← Overview</button>
      <div class="dash-card-title"><span>${meta.icon}</span><span>${meta.title}</span></div>
      <div class="range-toggle">
        <button class="range-btn ${chartRange === 7 ? "active" : ""}" data-range="7">7D</button>
        <button class="range-btn ${chartRange === 30 ? "active" : ""}" data-range="30">30D</button>
      </div>
    </div>
    ${renderDateHeader()}
    ${chartsHtml}
  `;

  bindDateHeader();
  document.getElementById("drillBackBtn").onclick = () => { drillCategory = null; renderOverviewTab(); };
  container.querySelectorAll("[data-range]").forEach((btn) => {
    btn.onclick = () => { chartRange = Number(btn.dataset.range); renderOverviewTab(); };
  });
}

function openGoalsModal() {
  const modal = document.getElementById("goalsModal");
  const list = document.getElementById("goalsFormList");
  list.innerHTML = "";

  Object.entries(DEFAULT_GOALS).forEach(([key, def]) => {
    const custom = state.goals && state.goals[key];
    const row = document.createElement("div");
    row.className = "goal-row";
    const note = def.dynKey ? `Auto (${def.goal}${def.unit})` : `${def.goal}${def.unit}`;
    row.innerHTML = `
      <div>
        <div class="source-name">${def.label} ${def.mode === "limit" ? "(Max)" : ""}</div>
        <div class="source-sub">Default: ${note}</div>
      </div>
      <input type="number" step="any" min="0" data-goal-key="${key}"
        value="${custom !== undefined && custom !== null ? custom : ""}" placeholder="${def.goal}" />
    `;
    list.appendChild(row);
  });
  modal.classList.add("open");
}

export function initOverviewTab() {
  const modal = document.getElementById("goalsModal");
  document.getElementById("closeGoals").onclick = () => modal.classList.remove("open");
  document.getElementById("saveGoals").onclick = () => {
    const next = {};
    document.querySelectorAll("[data-goal-key]").forEach((inp) => {
      const v = Number(inp.value);
      if (inp.value.trim() !== "" && !isNaN(v) && v > 0) next[inp.dataset.goalKey] = v;
    });
    state.goals = next;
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

  const selDate = appView.currentDate > localDateStr(0) ? localDateStr(0) : appView.currentDate;
  if (drillCategory && CATEGORY_META[drillCategory]) {
    renderDrillDownView(container, drillCategory, selDate);
  } else {
    renderSummaryView(container, getMergedDay(selDate));
  }
}