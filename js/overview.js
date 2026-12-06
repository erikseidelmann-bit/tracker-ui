import {
  state, appView, localDateStr, formatDisplayDate, getCatalog, getCatalogMap,
  isMetricOnMain, getMergedDay, getEffectiveGoalObj, evaluateGoal,
  computeStreakForMetric, shiftCurrentDate, setCurrentDate, markConfigPending
} from "./state.js";

let drillCategory = null;
let chartRange = 7;
let drillQuery = "";
let expandedKeys = new Set();
let expandAllExtra = false;

// Draft state while Goals & Display modal is open
let modalCat = "all";
let modalQuery = "";
let draftGoals = {};
let draftMain = {};

const CATEGORIES = [
  { key: "activity", title: "Activity", icon: "🏃" },
  { key: "sleep", title: "Sleep", icon: "🌙" },
  { key: "food_drink", title: "Food & Drink", icon: "🥗" },
  { key: "vitals", title: "Recovery & Vitals", icon: "❤️" },
  { key: "mind_env", title: "Mood & Environment", icon: "☀️" },
  { key: "habits", title: "Habits & Tags", icon: "🏷️" }
];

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
  const catalog = getCatalog();
  const catMap = getCatalogMap();

  const heroKeys = ["steps", "sleep_hours", "intensity_mins", "water_l"];
  const heroHtml = heroKeys.map((key) => {
    const item = catMap[key];
    if (!item) return "";
    const val = day.v[key];
    const gObj = getEffectiveGoalObj(item, day);
    const ev = evaluateGoal(val, gObj.value, gObj.dir, key);
    return `
      <div class="ring-tile ${ev.tier === "gold" ? "gold-glow" : ""}" data-drill="${item.category}">
        <div class="ring-wrap">
          ${ringSvg(ev.pct, ev.tier, false)}
          <div class="ring-center">${fmtCompact(val, item.unit)}</div>
        </div>
        <div class="ring-label">${item.label.replace("Time ", "").replace(" Mins", "")}</div>
        <div class="ring-sub">${gObj.value !== null ? `${gObj.dir === "lte" ? "≤" : "/"} ${fmtCompact(gObj.value, item.unit)}` : ""}</div>
      </div>
    `;
  }).join("");

  const cardsHtml = CATEGORIES.map((cat) => {
    const allItems = catalog.filter((c) => c.category === cat.key);
    if (!allItems.length) return "";
    let mainItems = allItems.filter((c) => isMetricOnMain(c));
    if (!mainItems.length) mainItems = allItems.slice(0, 4);

    const cells = mainItems.map((item) => {
      const val = day.v[item.key];
      const gObj = getEffectiveGoalObj(item, day);
      const hasGoal = gObj.value !== null;
      const ev = hasGoal ? evaluateGoal(val, gObj.value, gObj.dir, item.key) : null;

      let goalSub = "";
      if (hasGoal) {
        goalSub = `<div class="stat-goal">${gObj.dir === "lte" ? "≤" : "≥"} ${fmtCompact(gObj.value, item.unit)}</div>`;
      } else if (item.key === "hrv" && day.meta.hrv_status) {
        goalSub = `<div class="stat-goal">${day.meta.hrv_status}</div>`;
      } else if (item.key === "temp_max_c" && day.meta.city) {
        goalSub = `<div class="stat-goal">${day.meta.city}</div>`;
      }

      return `
        <div class="stat-cell ${ev && ev.tier === "gold" ? "gold-glow" : ""}">
          <div class="stat-info">
            <div class="stat-lbl" title="${item.label}">${item.label}</div>
            <div class="stat-val">${fmtVal(val, item.unit, item.is_binary)}</div>
            ${goalSub}
          </div>
          ${ev ? ringSvg(ev.pct, ev.tier, true) : ""}
        </div>
      `;
    }).join("");

    let extraHtml = "";
    if (cat.key === "sleep" && day.v.sleep_hours > 0) {
      const deep = day.v.deep_hours || 0, rem = day.v.rem_hours || 0,
            light = day.v.light_hours || 0, awake = day.v.awake_hours || 0;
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

  container.innerHTML = `
    ${renderDateHeader()}
    <div class="ov-toolbar">
      <h2>Daily Overview</h2>
      <button class="organize-btn" id="openGoalsBtn">🎯 Goals & Display</button>
    </div>
    <div class="hero-rings">${heroHtml}</div>
    <div class="tier-legend">
      <span><i class="tier-swatch swatch-red"></i>Short</span>
      <span><i class="tier-swatch swatch-yellow"></i>Close</span>
      <span><i class="tier-swatch swatch-green"></i>Hit</span>
      <span><i class="tier-swatch swatch-gold"></i>Crushed</span>
    </div>
    ${cardsHtml}
  `;

  bindDateHeader();
  document.getElementById("openGoalsBtn").onclick = () => openGoalsModal("all", "");
  container.querySelectorAll("[data-drill]").forEach((el) => {
    el.onclick = () => {
      drillCategory = el.dataset.drill;
      drillQuery = "";
      expandedKeys = new Set();
      expandAllExtra = false;
      renderOverviewTab();
      window.scrollTo(0, 0);
    };
  });
}

function buildBarChartHtml(item, windowDays, selDate) {
  const selDay = windowDays[windowDays.length - 1].data;
  const selVal = selDay.v[item.key];
  const gObj = getEffectiveGoalObj(item, selDay);
  const hasGoal = gObj.value !== null;
  const streak = hasGoal ? computeStreakForMetric(item) : null;

  const vals = windowDays.map((w) => {
    const val = w.data.v[item.key];
    return val === null || val === undefined ? null : Number(val);
  });
  const numericVals = vals.filter((x) => x !== null);
  const avg = numericVals.length ? numericVals.reduce((a, b) => a + b, 0) / numericVals.length : null;
  const maxVal = Math.max(
    ...numericVals,
    hasGoal && gObj.value > 0 ? gObj.value * 1.25 : 0,
    item.unit === "/10" ? 10 : (item.is_binary ? 1 : 0.01)
  );

  const goalLineHtml = hasGoal && gObj.value > 0
    ? `<div class="goal-line" style="bottom:${Math.min(94, (gObj.value / maxVal) * 100).toFixed(1)}%">
         <span class="goal-line-tag">${gObj.dir === "lte" ? "≤" : "≥"} ${fmtCompact(gObj.value, item.unit)}</span>
       </div>`
    : "";

  const barsHtml = windowDays.map((w, i) => {
    const v = vals[i];
    const dayG = getEffectiveGoalObj(item, w.data);
    const tier = dayG.value !== null
      ? evaluateGoal(v, dayG.value, dayG.dir, item.key).tier
      : (v !== null ? "info" : "none");
    const hPct = v !== null ? Math.max(4, Math.min(100, (v / maxVal) * 100)) : 3;
    const valLbl = chartRange === 7 && v !== null ? (item.is_binary ? (v >= 1 ? "✓" : "·") : fmtCompact(v, "")) : "";
    const dayLbl = chartRange === 7 ? w.weekday : (i % 5 === 0 || i === windowDays.length - 1 ? w.dayNum : "");
    return `
      <div class="bar-col" title="${w.date}: ${fmtVal(v, item.unit, item.is_binary)}">
        ${chartRange === 7 ? `<div class="bar-val">${valLbl}</div>` : ""}
        <div class="bar-track">
          <div class="bar-fill tier-${tier}" style="height:${hPct.toFixed(1)}%"></div>
        </div>
        <div class="bar-day ${w.date === selDate ? "is-sel" : ""}">${dayLbl}</div>
      </div>
    `;
  }).join("");

  const avgText = avg !== null
    ? (item.is_binary ? `${Math.round(avg * 100)}% of days` : `Avg: ${fmtVal(avg, item.unit)}`)
    : "No data in range";
  const goalText = hasGoal ? ` · ${gObj.dir === "lte" ? "≤" : "≥"} ${fmtVal(gObj.value, item.unit)}` : "";

  const streakHtml = streak
    ? `<div class="streak-badges">
         <span class="streak-pill ${streak.current > 0 ? "hot" : ""}">🔥 ${streak.current}d</span>
         <span class="streak-pill">🏆 ${streak.best}d</span>
       </div>`
    : `<button class="mini-btn" data-edit-metric="${item.key}">+ Goal / Pin</button>`;

  return {
    avgText,
    goalText,
    streakHtml,
    selValText: fmtVal(selVal, item.unit, item.is_binary),
    chartHtml: `
      <div class="bar-chart ${chartRange === 30 ? "dense" : ""}">
        ${goalLineHtml}
        ${barsHtml}
      </div>
    `
  };
}

function renderDrillDownView(container, catKey, selDate) {
  const cat = CATEGORIES.find((c) => c.key === catKey) || CATEGORIES[0];
  const allItems = getCatalog().filter((c) => c.category === catKey);
  const windowDays = getDateWindow(selDate, chartRange).map((w) => ({ ...w, data: getMergedDay(w.date) }));
  const selDay = windowDays[windowDays.length - 1].data;

  const q = drillQuery.trim().toLowerCase();
  const filtered = q ? allItems.filter((c) => c.label.toLowerCase().includes(q) || c.key.toLowerCase().includes(q)) : allItems;

  const featured = [];
  const others = [];
  filtered.forEach((item) => {
    const gObj = getEffectiveGoalObj(item, selDay);
    if (q || isMetricOnMain(item) || gObj.value !== null || filtered.length <= 8) {
      featured.push(item);
    } else {
      others.push(item);
    }
  });

  const featuredHtml = featured.map((item) => {
    const b = buildBarChartHtml(item, windowDays, selDate);
    return `
      <div class="chart-card">
        <div class="chart-top">
          <div>
            <div class="chart-title">${item.label}</div>
            <div class="chart-meta">Selected: ${b.selValText} · ${b.avgText}${b.goalText}</div>
          </div>
          ${b.streakHtml}
        </div>
        ${b.chartHtml}
      </div>
    `;
  }).join("");

  let othersHtml = "";
  if (others.length > 0) {
    const rows = others.map((item) => {
      const isOpen = expandAllExtra || expandedKeys.has(item.key);
      const b = buildBarChartHtml(item, windowDays, selDate);
      return `
        <div class="all-row">
          <div class="all-row-head" data-toggle-key="${item.key}">
            <div class="all-row-left">
              <div class="all-row-title">${item.label}</div>
              <div class="all-row-sub">${chartRange}D ${b.avgText}</div>
            </div>
            <div class="all-row-right">
              <span class="all-row-val">${b.selValText}</span>
              <span style="color:var(--muted); font-size:12px;">${isOpen ? "▴" : "▾"}</span>
            </div>
          </div>
          ${isOpen ? `
            <div class="all-row-body">
              <div style="display:flex; justify-content:flex-end; padding-top:8px;">
                <button class="mini-btn" data-edit-metric="${item.key}">🎯 Set Goal / Pin to Main</button>
              </div>
              ${b.chartHtml}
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

  container.innerHTML = `
    <div class="drill-head">
      <button class="back-btn" id="drillBackBtn">← Overview</button>
      <div class="dash-card-title"><span>${cat.icon}</span><span>${cat.title}</span></div>
      <div class="range-toggle">
        <button class="range-btn ${chartRange === 7 ? "active" : ""}" data-range="7">7D</button>
        <button class="range-btn ${chartRange === 30 ? "active" : ""}" data-range="30">30D</button>
      </div>
    </div>
    ${renderDateHeader()}
    ${allItems.length > 6 ? `<input type="text" class="search-input" id="drillSearchInput" placeholder="Search all ${allItems.length} ${cat.title.toLowerCase()} metrics..." value="${drillQuery.replace(/"/g, "&quot;")}" />` : ""}
    ${featuredHtml || (!othersHtml ? `<div class="empty-hint" style="text-align:center; padding:18px;">No metrics match "${drillQuery}".</div>` : "")}
    ${othersHtml}
  `;

  bindDateHeader();
  document.getElementById("drillBackBtn").onclick = () => { drillCategory = null; renderOverviewTab(); };
  container.querySelectorAll("[data-range]").forEach((btn) => {
    btn.onclick = () => { chartRange = Number(btn.dataset.range); renderOverviewTab(); };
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

/* --- Goals & Display Settings Modal --- */
function renderGoalsModalList() {
  const tabsEl = document.getElementById("goalsCatTabs");
  const listEl = document.getElementById("goalsFormList");
  const allCats = [{ key: "all", title: "All" }, ...CATEGORIES];

  tabsEl.innerHTML = allCats.map((c) => `
    <button class="pill-tab ${modalCat === c.key ? "active" : ""}" data-mcat="${c.key}">${c.title}</button>
  `).join("");
  tabsEl.querySelectorAll("[data-mcat]").forEach((b) => {
    b.onclick = () => { modalCat = b.dataset.mcat; renderGoalsModalList(); };
  });

  const q = modalQuery.trim().toLowerCase();
  const items = getCatalog().filter((item) => {
    if (modalCat !== "all" && item.category !== modalCat) return false;
    if (q && !item.label.toLowerCase().includes(q) && !item.key.toLowerCase().includes(q)) return false;
    return true;
  });

  listEl.innerHTML = "";
  if (!items.length) {
    listEl.innerHTML = `<div class="empty-hint" style="padding:14px 0;">No matching metrics.</div>`;
    return;
  }

  items.forEach((item) => {
    const g = draftGoals[item.key] || { value: "", dir: item.default_dir || "gte" };
    const pinned = Boolean(draftMain[item.key]);
    const defHint = item.default_goal !== undefined && item.default_goal !== null
      ? `Default: ${item.default_dir === "lte" ? "≤" : "≥"} ${item.default_goal}${item.unit}`
      : (item.unit ? `Unit: ${item.unit}` : "No default goal");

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
        <input type="number" step="any" min="0" class="goal-val-input" value="${g.value}" placeholder="${item.default_goal ?? "—"}" />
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

  getCatalog().forEach((item) => {
    draftMain[item.key] = isMetricOnMain(item);
    const raw = state.goals ? state.goals[item.key] : undefined;
    if (typeof raw === "number") {
      draftGoals[item.key] = { value: String(raw), dir: item.default_dir || "gte" };
    } else if (raw && typeof raw === "object") {
      draftGoals[item.key] = {
        value: raw.value !== null && raw.value !== undefined ? String(raw.value) : "",
        dir: raw.dir === "lte" || raw.dir === "gte" ? raw.dir : (item.default_dir || "gte")
      };
    } else {
      draftGoals[item.key] = { value: "", dir: item.default_dir || "gte" };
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
      if (g) {
        const trimmed = String(g.value).trim();
        const parsed = trimmed === "" ? null : Number(trimmed);
        const dirChanged = g.dir !== (item.default_dir || "gte");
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

  // Handle older cached v1 dashboard_data.json until user taps Sync once
  if (state.dashboardData.schema_version !== 2) {
    container.innerHTML = `
      <div class="sources-card" style="text-align:center; padding:24px 16px;">
        <div style="font-size:28px; margin-bottom:8px;">🔄</div>
        <div class="source-name" style="margin-bottom:6px;">Dashboard schema upgraded</div>
        <div class="source-sub">Tap <b>Sync with GitHub</b> on the Log tab to load the full metric catalog (all nutrition, vitals, sleep & habit fields).</div>
      </div>
    `;
    return;
  }

  const selDate = appView.currentDate > localDateStr(0) ? localDateStr(0) : appView.currentDate;
  if (drillCategory) {
    renderDrillDownView(container, drillCategory, selDate);
  } else {
    renderSummaryView(container, getMergedDay(selDate));
  }
}