import { ghGet, ghPut, ghDispatchWorkflow, parseCSVLine, lookupLiveCity } from "./api.js";
import { AUTO_PROTECT_TAGS, evaluateMetricHealth, getBuiltinTarget } from "./targets.js";

export const DEFAULT_METRICS = ["mood", "energy_level", "water", "coffees", "alcoholic_drinks"];
export const DEFAULT_METRIC_CONFIG = {
  mood: { type: "scale", min: 1, max: 10, unit: "/10", category: "mind_env", chart: "bar" },
  energy_level: { type: "scale", min: 1, max: 10, unit: "/10", category: "mind_env", chart: "bar" },
  water: { type: "number", step: 0.5, unit: "L", category: "food_drink", chart: "bar" },
  coffees: { type: "number", step: 1, unit: "", category: "food_drink", chart: "bar" },
  alcoholic_drinks: { type: "number", step: 1, unit: "", category: "food_drink", chart: "bar" }
};
export const DEFAULT_TAGS = [
  "basic_exercise", "evening_fibre", "hobby", "homemade_meals", "morning_hydration",
  "socialized", "solo_reset", "stretch", "supplements", "transit_day",
  "traveling_personal", "traveling_work", "weed"
];
export const DEFAULT_CATEGORIES = ["Body", "Mind", "Habits", "Social", "Uncategorized"];
export const OVERVIEW_CATEGORIES = [
  { key: "activity", title: "Activity", icon: "🏃" },
  { key: "sleep", title: "Sleep", icon: "🌙" },
  { key: "food_drink", title: "Food & Drink", icon: "🥗" },
  { key: "vitals", title: "Recovery & Vitals", icon: "❤️" },
  { key: "mind_env", title: "Mood & Environment", icon: "☀️" },
  { key: "habits", title: "Habits & Tags", icon: "🏷️" }
];
export const DEFAULT_HERO_METRICS = ["steps", "sleep_hours", "intensity_mins", "water_l"];
export const LOC_PRIORITY = { manual: 4, pwa_gps: 3, garmin_gps: 2 };
const LINE_HINTS = ["weight", "mass", "fat", "bmi", "rhr", "hrv", "heart_rate", "spo2", "temp", "pressure", "resp"];

export function localDateStr(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function ordinal(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function formatDisplayDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const weekday = dt.toLocaleDateString("en-US", { weekday: "long" });
  const month = dt.toLocaleDateString("en-US", { month: "long" });
  const yearSuffix = y !== new Date().getFullYear() ? `, ${y}` : "";
  return `${weekday} ${month} ${ordinal(d)}${yearSuffix}`;
}

export function formatRelativeTime(isoStr) {
  if (!isoStr) return "Never";
  const dt = new Date(isoStr);
  if (isNaN(dt.getTime())) return "Unknown";
  const mins = Math.floor((Date.now() - dt.getTime()) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function formatShortDate(dateStr) {
  if (!dateStr) return "—";
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function maxAllowedDateStr() { return localDateStr(1); }
export function clampDate(dateStr) {
  const maxD = maxAllowedDateStr();
  if (!dateStr) return localDateStr(0);
  return dateStr > maxD ? maxD : dateStr;
}
export function cleanFloat(val) { return Math.round(val * 10000) / 10000; }

export const state = JSON.parse(localStorage.getItem("tracker_state") || "null") || {
  knownMetrics: [...DEFAULT_METRICS],
  metricConfig: JSON.parse(JSON.stringify(DEFAULT_METRIC_CONFIG)),
  knownTags: [...DEFAULT_TAGS],
  categories: [...DEFAULT_CATEGORIES],
  tagCategories: {},
  tagRoles: {},
  goals: {},
  mainMetrics: {},
  heroMetrics: [...DEFAULT_HERO_METRICS],
  categoryOrder: OVERVIEW_CATEGORIES.map((c) => c.key),
  protectedDates: [],
  dismissedInsights: [],
  personalGoals: [],
  targetTrip: null,
  targetEvents: [],
  upcomingTravel: [],
  archivedTags: [],
  archivedMetrics: [],
  pendingTagRenames: [],
  pendingMetricRenames: [],
  chartPresets: [],
  experiments: [],
  workoutLog: [],
  pendingWorkouts: [],
  metricsByDate: {},
  tagsByDate: {},
  notesByDate: {},
  locationsByDate: {},
  weatherByDate: {},
  dashboardData: null,
  insightsData: null,
  syncStatus: null,
  pendingDates: [],
  pendingNoteDates: [],
  pendingLocationDates: [],
  configPending: false
};

export const config = JSON.parse(localStorage.getItem("tracker_config") || "null") || {
  owner: "erikseidelmann-bit", repo: "personal_tracker", token: ""
};

export const appView = {
  currentDate: clampDate(localDateStr(0)),
  activeTab: "log",
  statusOverride: ""
};

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); }
export function notify() { listeners.forEach((fn) => fn()); }

export function saveState() { localStorage.setItem("tracker_state", JSON.stringify(state)); }
export function saveConfig(next) {
  Object.assign(config, next);
  localStorage.setItem("tracker_config", JSON.stringify(config));
}

function inferCategory(metric) {
  const ml = metric.toLowerCase();
  if (["weight", "mass", "fat", "bp", "hr", "hrv"].some((w) => ml.includes(w))) return "vitals";
  if (["water", "coffee", "alcohol", "calor", "protein", "meal"].some((w) => ml.includes(w))) return "food_drink";
  if (["sleep", "nap", "bed"].some((w) => ml.includes(w))) return "sleep";
  if (["step", "run", "bike", "climb", "ski", "workout"].some((w) => ml.includes(w))) return "activity";
  return "mind_env";
}

export function getMetricConfig(metric) {
  const def = DEFAULT_METRIC_CONFIG[metric] || {};
  const cfg = (state.metricConfig && state.metricConfig[metric]) || {};
  const unit = cfg.unit !== undefined ? String(cfg.unit) : (def.unit || "");
  const category = cfg.category || def.category || inferCategory(metric);
  const chart = cfg.chart || def.chart || "auto";

  if (cfg.type === "scale" || (!cfg.type && def.type === "scale")) {
    return { type: "scale", min: 1, max: 10, unit: unit || "/10", category, chart };
  }
  const s = Number(cfg.step ?? def.step ?? 1);
  return { type: "number", step: s > 0 ? cleanFloat(s) : 1, unit, category, chart };
}

export function normalizeConfig() {
  if (!Array.isArray(state.knownMetrics) || !state.knownMetrics.length) {
    state.knownMetrics = [...DEFAULT_METRICS];
  }
  state.knownMetrics = state.knownMetrics.filter(
    (m, i, arr) => m && m !== "energy" && m !== "overall_mood" && arr.indexOf(m) === i
  );
  if (!state.metricConfig || typeof state.metricConfig !== "object") {
    state.metricConfig = JSON.parse(JSON.stringify(DEFAULT_METRIC_CONFIG));
  }
  state.knownMetrics.forEach((m) => { state.metricConfig[m] = getMetricConfig(m); });

  if (!Array.isArray(state.categories) || !state.categories.length) {
    state.categories = [...DEFAULT_CATEGORIES];
  }
  state.categories = state.categories.filter((c, i, arr) => c && arr.indexOf(c) === i);
  state.categories = state.categories.filter((c) => c !== "Uncategorized");
  state.categories.push("Uncategorized");

  if (!state.tagCategories || typeof state.tagCategories !== "object") state.tagCategories = {};
  if (!state.tagRoles || typeof state.tagRoles !== "object") state.tagRoles = {};
  state.knownTags.forEach((t) => {
    if (!state.categories.includes(state.tagCategories[t])) state.tagCategories[t] = "Uncategorized";
  });

  if (!state.goals || typeof state.goals !== "object") state.goals = {};
  if (!state.mainMetrics || typeof state.mainMetrics !== "object") state.mainMetrics = {};
  if (!Array.isArray(state.heroMetrics)) {
    state.heroMetrics = [...DEFAULT_HERO_METRICS];
  }
  const allCatKeys = OVERVIEW_CATEGORIES.map((c) => c.key);
  if (!Array.isArray(state.categoryOrder)) state.categoryOrder = [...allCatKeys];
  state.categoryOrder = state.categoryOrder.filter((k, i, arr) => allCatKeys.includes(k) && arr.indexOf(k) === i);
  allCatKeys.forEach((k) => { if (!state.categoryOrder.includes(k)) state.categoryOrder.push(k); });

  if (!Array.isArray(state.protectedDates)) state.protectedDates = [];
  if (!Array.isArray(state.dismissedInsights)) state.dismissedInsights = [];
  state.personalGoals = Array.isArray(state.personalGoals) ? state.personalGoals.map((g) => String(g || "").trim()).filter(Boolean).slice(0, 4) : [];
  if (Array.isArray(state.targetEvents)) {
    const seenEv = new Set();
    state.targetEvents = state.targetEvents
      .filter((t) => t && typeof t === "object")
      .map((t, i) => {
        const name = String(t.name || "").trim().slice(0, 60);
        const date = String(t.date || "").trim().slice(0, 10);
        const id = String(t.id || `ev_${date}_${i}`).trim().slice(0, 40);
        const note = String(t.note || "").trim().slice(0, 140);
        return note ? { id, name, date, note } : { id, name, date };
      })
      .filter((t) => {
        if (!t.name || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) return false;
        const k = `${t.name.toLowerCase()}|${t.date}`;
        if (seenEv.has(k)) return false;
        seenEv.add(k);
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 8);
  } else {
    state.targetEvents = [];
  }
  if (!state.targetEvents.length && state.targetTrip && typeof state.targetTrip === "object") {
    const tName = String(state.targetTrip.name || "").trim().slice(0, 60);
    const tDate = String(state.targetTrip.date || "").trim().slice(0, 10);
    if (tName && /^\d{4}-\d{2}-\d{2}$/.test(tDate)) {
      const tNote = String(state.targetTrip.note || "").trim().slice(0, 140);
      state.targetEvents = [tNote ? { id: `ev_${tDate}_0`, name: tName, date: tDate, note: tNote } : { id: `ev_${tDate}_0`, name: tName, date: tDate }];
    }
  }
  state.targetTrip = state.targetEvents[0] || null;
  if (Array.isArray(state.upcomingTravel)) {
    state.upcomingTravel = state.upcomingTravel
      .filter((t) => t && typeof t === "object")
      .map((t, i) => {
        const start_date = String(t.start_date || "").trim().slice(0, 10);
        const end_date = String(t.end_date || "").trim().slice(0, 10);
        const label = String(t.label || "Travel").trim().slice(0, 48) || "Travel";
        const id = String(t.id || `trv_${start_date}_${i}`).trim().slice(0, 40);
        const kind = String(t.kind || "").trim().toLowerCase() === "active" ? "active" : "limited";
        const note = String(t.note || "").trim().slice(0, 140);
        return note ? { id, label, start_date, end_date, kind, note } : { id, label, start_date, end_date, kind };
      })
      .filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.start_date) && /^\d{4}-\d{2}-\d{2}$/.test(t.end_date) && t.end_date >= t.start_date)
      .sort((a, b) => a.start_date.localeCompare(b.start_date))
      .slice(0, 8);
  } else {
    state.upcomingTravel = [];
  }
  if (!Array.isArray(state.chartPresets)) state.chartPresets = [];
  if (!Array.isArray(state.experiments)) state.experiments = [];
  if (!Array.isArray(state.workoutLog)) state.workoutLog = [];
  if (!Array.isArray(state.pendingWorkouts)) state.pendingWorkouts = [];
  if (!state.locationsByDate || typeof state.locationsByDate !== "object") state.locationsByDate = {};
  if (!state.notesByDate || typeof state.notesByDate !== "object") state.notesByDate = {};
  if (!state.weatherByDate || typeof state.weatherByDate !== "object") state.weatherByDate = {};
  if (!Array.isArray(state.pendingDates)) state.pendingDates = [];
  if (!Array.isArray(state.pendingNoteDates)) state.pendingNoteDates = [];
  if (!Array.isArray(state.pendingLocationDates)) state.pendingLocationDates = [];
  state.archivedTags = Array.isArray(state.archivedTags) ? Array.from(new Set(state.archivedTags.map((t) => String(t || '').trim()).filter(Boolean))).sort() : [];
  state.archivedMetrics = Array.isArray(state.archivedMetrics) ? Array.from(new Set(state.archivedMetrics.map((m) => String(m || '').trim()).filter(Boolean))) : [];
  if (!Array.isArray(state.pendingTagRenames)) state.pendingTagRenames = [];
  if (!Array.isArray(state.pendingMetricRenames)) state.pendingMetricRenames = [];
}
normalizeConfig();

export function markPending(date) {
  if (!state.pendingDates.includes(date)) state.pendingDates.push(date);
  saveState();
  notify();
}
export function markLocationPending(date) {
  if (!state.pendingLocationDates.includes(date)) state.pendingLocationDates.push(date);
  saveState();
  notify();
}
export function markConfigPending() {
  state.configPending = true;
  saveState();
  notify();
}

export function setDailyNote(dateStr, text, silent = false) {
  if (!dateStr) return;
  if (!state.notesByDate || typeof state.notesByDate !== "object") state.notesByDate = {};
  if (!Array.isArray(state.pendingNoteDates)) state.pendingNoteDates = [];
  const clean = String(text || "").slice(0, 200);
  if (clean.trim()) state.notesByDate[dateStr] = clean;
  else delete state.notesByDate[dateStr];
  if (!state.pendingNoteDates.includes(dateStr)) state.pendingNoteDates.push(dateStr);
  saveState();
  if (!silent) notify();
}

export function getTargetEventsList(list = state.targetEvents) {
  let src = Array.isArray(list) ? list : [];
  if (!src.length && list === state.targetEvents && state.targetTrip && typeof state.targetTrip === "object") {
    src = [state.targetTrip];
  }
  const todayStr = localDateStr(0);
  const [ty, tm, td] = todayStr.split("-").map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const seen = new Set();
  const out = [];
  src.forEach((trip, i) => {
    if (!trip || typeof trip !== "object") return;
    const name = String(trip.name || "").trim().slice(0, 60);
    const dateStr = String(trip.date || "").trim().slice(0, 10);
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
    const k = `${name.toLowerCase()}|${dateStr}`;
    if (seen.has(k)) return;
    const [ey, em, ed] = dateStr.split("-").map(Number);
    const eventUtc = Date.UTC(ey, em - 1, ed);
    const daysOut = Math.round((eventUtc - todayUtc) / 86400000);
    if (daysOut < -2) return;
    seen.add(k);
    let status = "upcoming";
    let statusLabel = `T-${daysOut}d`;
    if (daysOut < 0) { status = "post_event"; statusLabel = "Post-Event"; }
    else if (daysOut === 0) { status = "event_day"; statusLabel = "Event Day"; }
    out.push({
      id: String(trip.id || `ev_${dateStr}_${i}`),
      name,
      date: dateStr,
      note: String(trip.note || "").trim().slice(0, 140),
      daysOut,
      weeksOut: Math.round((Math.max(0, daysOut) / 7) * 10) / 10,
      status,
      statusLabel,
    });
  });
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

export function computeTargetTripStatus(trip = null) {
  if (trip && typeof trip === "object") {
    return getTargetEventsList([trip])[0] || null;
  }
  return getTargetEventsList()[0] || null;
}

export function getUpcomingTravelList(list = state.upcomingTravel) {
  if (!Array.isArray(list) || !list.length) return [];
  const todayStr = localDateStr(0);
  const [ty, tm, td] = todayStr.split("-").map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const out = [];
  list.forEach((t, i) => {
    if (!t || typeof t !== "object") return;
    const s = String(t.start_date || "").trim().slice(0, 10);
    const e = String(t.end_date || "").trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e) || e < s) return;
    const [sy, sm, sd] = s.split("-").map(Number);
    const [ey, em, ed] = e.split("-").map(Number);
    const sUtc = Date.UTC(sy, sm - 1, sd);
    const eUtc = Date.UTC(ey, em - 1, ed);
    const daysUntilStart = Math.round((sUtc - todayUtc) / 86400000);
    const daysUntilEnd = Math.round((eUtc - todayUtc) / 86400000);
    if (daysUntilEnd < -2) return;
    const stateLbl = daysUntilStart <= 0 && daysUntilEnd >= 0
      ? "in_progress"
      : (daysUntilStart > 0 ? "upcoming" : "just_returned");
    out.push({
      id: String(t.id || `trv_${s}_${i}`),
      label: String(t.label || "Travel").trim().slice(0, 48) || "Travel",
      start_date: s,
      end_date: e,
      kind: String(t.kind || "").trim().toLowerCase() === "active" ? "active" : "limited",
      note: String(t.note || "").trim().slice(0, 140),
      durationDays: Math.round((eUtc - sUtc) / 86400000) + 1,
      daysUntilStart,
      daysUntilEnd,
      state: stateLbl,
    });
  });
  out.sort((a, b) => a.start_date.localeCompare(b.start_date));
  return out;
}

export function hasPendingChanges() {
  const n = Array.isArray(state.pendingDates) ? state.pendingDates.length : 0;
  const noteN = Array.isArray(state.pendingNoteDates) ? state.pendingNoteDates.length : 0;
  const locN = Array.isArray(state.pendingLocationDates) ? state.pendingLocationDates.length : 0;
  const woN = Array.isArray(state.pendingWorkouts) ? state.pendingWorkouts.length : 0;
  return n + noteN + locN + woN + (state.configPending ? 1 : 0);
}

export function shiftCurrentDate(days) {
  const [y, m, d] = appView.currentDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  const sy = dt.getFullYear();
  const sm = String(dt.getMonth() + 1).padStart(2, "0");
  const sd = String(dt.getDate()).padStart(2, "0");
  appView.currentDate = clampDate(`${sy}-${sm}-${sd}`);
  notify();
}

export function setCurrentDate(dateStr) {
  appView.currentDate = clampDate(dateStr);
  notify();
}

export function getHeroMetrics() {
  return Array.isArray(state.heroMetrics)
    ? state.heroMetrics
    : [...DEFAULT_HERO_METRICS];
}

export function getOrderedCategories() {
  const map = {};
  OVERVIEW_CATEGORIES.forEach((c) => { map[c.key] = c; });
  return (state.categoryOrder || OVERVIEW_CATEGORIES.map((c) => c.key))
    .map((k) => map[k])
    .filter(Boolean);
}

/* --- Rest / Travel / Sick Streak Protection (#37) --- */
export function isDateProtected(dateStr) {
  if (Array.isArray(state.protectedDates) && state.protectedDates.includes(dateStr)) {
    return { protected: true, manual: true, reason: "Rest/Travel" };
  }
  const localTags = state.tagsByDate[dateStr] || [];
  for (const t of AUTO_PROTECT_TAGS) {
    if (localTags.includes(t)) {
      return { protected: true, manual: false, reason: t.replace(/_/g, " ") };
    }
  }
  const days = (state.dashboardData && Array.isArray(state.dashboardData.days)) ? state.dashboardData.days : [];
  const raw = days.find((d) => d.date === dateStr);
  if (raw && raw.v) {
    for (const t of AUTO_PROTECT_TAGS) {
      if (raw.v[`tag_${t}`] === 1) {
        return { protected: true, manual: false, reason: t.replace(/_/g, " ") };
      }
    }
  }
  return { protected: false, manual: false, reason: "" };
}


/* --- Dismissed / False Insights Triage --- */
export function isInsightDismissed(id) {
  if (!Array.isArray(state.dismissedInsights)) return false;
  return state.dismissedInsights.some((d) => (typeof d === "string" ? d : d.id) === id);
}

export function dismissInsight(id, title = "", detail = "") {
  if (!id || isInsightDismissed(id)) return;
  if (!Array.isArray(state.dismissedInsights)) state.dismissedInsights = [];
  state.dismissedInsights.unshift({ id, title, detail, at: localDateStr(0) });
  markConfigPending();
}

export function restoreInsight(id) {
  if (!Array.isArray(state.dismissedInsights)) return;
  state.dismissedInsights = state.dismissedInsights.filter((d) => (typeof d === "string" ? d : d.id) !== id);
  markConfigPending();
}

export function toggleProtectedDate(dateStr) {
  if (!Array.isArray(state.protectedDates)) state.protectedDates = [];
  const idx = state.protectedDates.indexOf(dateStr);
  if (idx >= 0) state.protectedDates.splice(idx, 1);
  else state.protectedDates.push(dateStr);
  state.protectedDates.sort();
  markConfigPending();
}

/* --- Dynamic Catalog, Baselines, Goals & Streaks --- */
export function getCatalog() {
  const base = (state.dashboardData && Array.isArray(state.dashboardData.catalog))
    ? state.dashboardData.catalog.map((c) => ({ ...c }))
    : [];
  const byKey = {};
  base.forEach((c) => {
    if (c.unit === "/10" || c.key === "mood" || c.key === "energy") c.is_scale = true;
    byKey[c.key] = c;
  });

  const coreManual = { water: "water_l", coffees: "coffees", alcoholic_drinks: "alcohol", mood: "mood", energy_level: "energy" };
  state.knownMetrics.forEach((m) => {
    const key = coreManual[m] || `manual_${m}`;
    const mcfg = getMetricConfig(m);
    const isScale = mcfg.type === "scale" || mcfg.unit === "/10";
    const autoChart = mcfg.chart === "auto"
      ? (LINE_HINTS.some((h) => m.toLowerCase().includes(h)) ? "line" : "bar")
      : mcfg.chart;

    if (byKey[key]) {
      if (isScale) byKey[key].is_scale = true;
      if (!coreManual[m]) {
        byKey[key].category = mcfg.category;
        if (mcfg.unit) byKey[key].unit = mcfg.unit;
        byKey[key].chart = autoChart;
      }
    } else {
      const entry = {
        key,
        label: m.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        unit: mcfg.unit || (isScale ? "/10" : ""),
        category: mcfg.category,
        chart: autoChart,
        default_main: false,
        default_dir: "gte",
        is_scale: isScale
      };
      base.push(entry);
      byKey[key] = entry;
    }
  });

  state.knownTags.forEach((t) => {
    const key = `tag_${t}`;
    if (!byKey[key]) {
      const entry = {
        key,
        label: t.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        unit: "",
        category: "habits",
        default_main: false,
        default_dir: "gte",
        is_binary: true
      };
      base.push(entry);
      byKey[key] = entry;
    }
  });

  return base;
}

export function getCatalogMap() {
  const map = {};
  getCatalog().forEach((c) => { map[c.key] = c; });
  return map;
}

export function isMetricOnMain(item) {
  if (state.mainMetrics && typeof state.mainMetrics[item.key] === "boolean") {
    return state.mainMetrics[item.key];
  }
  return Boolean(item.default_main);
}

export function getMergedDay(dateStr) {
  const days = (state.dashboardData && Array.isArray(state.dashboardData.days)) ? state.dashboardData.days : [];
  const raw = days.find((d) => d.date === dateStr);
  const v = raw && raw.v ? { ...raw.v } : {};
  const meta = raw && raw.meta ? { ...raw.meta } : {};
  const activities = raw && Array.isArray(raw.activities) ? raw.activities : [];

  const localM = state.metricsByDate[dateStr];
  if (localM) {
    Object.entries(localM).forEach(([m, val]) => {
      if (val === "" || val === null || val === undefined) return;
      if (m === "water") v.water_l = Number(val);
      else if (m === "coffees") v.coffees = Number(val);
      else if (m === "alcoholic_drinks") v.alcohol = Number(val);
      else if (m === "mood") v.mood = Number(val);
      else if (m === "energy_level") v.energy = Number(val);
      else v[`manual_${m}`] = Number(val);
    });
  }

  const localTags = state.tagsByDate[dateStr];
  if (Array.isArray(localTags) && localTags.length > 0) {
    const set = new Set(localTags);
    state.knownTags.forEach((t) => { v[`tag_${t}`] = set.has(t) ? 1 : 0; });
  }

  const wx = state.weatherByDate[dateStr];
  if (wx && wx.city && !meta.city) meta.city = wx.city;

  return { date: dateStr, v, meta, activities };
}

export function getBaselineStats(key, endDateStr, windowDays = 30) {
  const [y, m, d] = endDateStr.split("-").map(Number);
  const vals = [];
  for (let i = 1; i <= windowDays; i++) {
    const dt = new Date(y, m - 1, d - i);
    const ds = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    const day = getMergedDay(ds);
    const val = day.v[key];
    if (val !== null && val !== undefined && !isNaN(Number(val))) vals.push(Number(val));
  }
  if (vals.length < 3) return null;
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
  const std = Math.sqrt(variance);
  return { mean, std, low: mean - std, high: mean + std, n: vals.length };
}

export function getAllTimeRecord(key) {
  return (state.dashboardData && state.dashboardData.all_time && state.dashboardData.all_time[key]) || null;
}

let _strainProvider = null;
export function registerStrainProvider(fn) {
  _strainProvider = fn;
}

export function getDynamicGoalSpec(item) {
  if (!item) return null;
  if (item.key === "active_kcal" || item.dyn_mode === "readiness_strain") {
    return { kind: "readiness_strain", desc: "Auto: Today's Readiness Strain Target", defaultMode: "auto" };
  }
  if (item.key === "calories_in" || item.dyn_mode === "burn_offset") {
    return { kind: "burn_offset", desc: "Auto: Garmin Burn + offset", defaultOffset: -350, defaultMode: "auto" };
  }
  if (item.key === "steps") {
    return { kind: "garmin_dyn", dynKey: "steps_goal", fallback: 10000, desc: "Auto: Garmin Dynamic Steps Goal", defaultMode: "auto" };
  }
  if (item.key === "sleep_hours") {
    return { kind: "garmin_dyn", dynKey: "sleep_hours_goal", fallback: 7.5, desc: "Auto: Garmin Sleep Need (7.5h fallback)", defaultMode: "auto" };
  }
  if (item.key === "floors") {
    return { kind: "garmin_dyn", dynKey: "floors_goal", fallback: 10, desc: "Auto: Garmin Dynamic Floors Goal", defaultMode: "off" };
  }
  if (item.dyn_key) {
    return { kind: "garmin_dyn", dynKey: item.dyn_key, fallback: item.default_goal ?? null, desc: "Auto: Garmin Dynamic Target", defaultMode: item.default_mode || "auto" };
  }
  return null;
}

export function getDefaultGoalMode(item) {
  if (!item) return "off";
  if (item.default_mode === "auto" || item.default_mode === "manual" || item.default_mode === "off") {
    return item.default_mode;
  }
  const dyn = getDynamicGoalSpec(item);
  if (dyn) return dyn.defaultMode;
  if (item.default_goal !== undefined && item.default_goal !== null) return "manual";
  return "off";
}

export function getEffectiveGoalObj(item, dayObj) {
  if (!item) return { value: null, dir: "gte", isCustom: false, mode: "off", source: "" };
  const rawCustom = state.goals ? state.goals[item.key] : undefined;
  const dynSpec = getDynamicGoalSpec(item);

  let mode = null;
  let customVal = null;
  let customDir = null;
  let customOffset = null;
  const inPill = !(rawCustom && typeof rawCustom === "object" && rawCustom.inPill === false);

  if (typeof rawCustom === "number" && !isNaN(rawCustom)) {
    mode = "manual";
    customVal = rawCustom;
  } else if (rawCustom && typeof rawCustom === "object") {
    if (rawCustom.mode === "auto" || rawCustom.mode === "manual" || rawCustom.mode === "off") {
      mode = rawCustom.mode;
    }
    if (rawCustom.value !== null && rawCustom.value !== undefined && rawCustom.value !== "" && !isNaN(Number(rawCustom.value))) {
      customVal = Number(rawCustom.value);
    }
    if (rawCustom.dir === "gte" || rawCustom.dir === "lte") customDir = rawCustom.dir;
    if (rawCustom.offset !== null && rawCustom.offset !== undefined && rawCustom.offset !== "" && !isNaN(Number(rawCustom.offset))) {
      customOffset = Number(rawCustom.offset);
    }
    if (!mode && customVal !== null) mode = "manual";
  }

  if (!mode) mode = getDefaultGoalMode(item);
  if (mode === "auto" && !dynSpec) mode = customVal !== null ? "manual" : "off";

  const dir = customDir || item.default_dir || "gte";

  if (mode === "off") {
    return { value: null, dir, isCustom: rawCustom !== undefined, mode: "off", explicitOff: rawCustom !== undefined, inPill: false, source: "" };
  }

  if (mode === "manual") {
    const val = customVal !== null ? customVal : (item.default_goal !== undefined && item.default_goal !== null ? Number(item.default_goal) : null);
    if (val !== null && (dir === "lte" ? val >= 0 : val > 0)) {
      return { value: val, dir, isCustom: customVal !== null, mode: "manual", inPill, source: "Goal" };
    }
    return { value: null, dir, isCustom: false, mode: "off", source: "" };
  }

  // mode === "auto"
  if (dynSpec.kind === "readiness_strain") {
    const st = _strainProvider ? _strainProvider(dayObj) : null;
    if (st && st.low > 0 && st.high > 0) {
      return {
        value: st.low, low: st.low, high: st.high, readinessMode: st.mode,
        dir: "band", kind: "strain_band", mode: "auto", isCustom: false, inPill,
        source: "Readiness", labelRange: `${Math.round(st.low)}–${Math.round(st.high)}`
      };
    }
    return { value: null, dir: "gte", isCustom: false, mode: "auto", source: "Readiness" };
  }

  if (dynSpec.kind === "burn_offset") {
    const offset = customOffset !== null ? customOffset : (item.default_offset ?? dynSpec.defaultOffset ?? -350);
    const burn = dayObj && dayObj.v ? Number(dayObj.v.total_kcal) : NaN;
    if (!isNaN(burn) && burn > 500) {
      const target = Math.max(1500, Math.round((burn + offset) / 10) * 10);
      const src = offset < 0 ? `Deficit (${offset})` : (offset > 0 ? `Surplus (+${offset})` : "Maint.");
      return {
        value: target, target, offset, dir: "band", kind: "cal_deficit", mode: "auto",
        isCustom: customOffset !== null, inPill, source: src, labelRange: `~${target.toLocaleString()}`
      };
    }
    return { value: null, offset, dir: "lte", kind: "cal_deficit", mode: "auto", isCustom: customOffset !== null, source: "Deficit" };
  }

  if (dynSpec.kind === "garmin_dyn") {
    const dVal = dayObj && dayObj.meta && dayObj.meta[dynSpec.dynKey] > 0 ? Number(dayObj.meta[dynSpec.dynKey]) : null;
    if (dVal !== null) return { value: dVal, dir, isCustom: false, mode: "auto", inPill, source: "Garmin" };
    if (dynSpec.fallback !== null && dynSpec.fallback !== undefined) {
      return { value: Number(dynSpec.fallback), dir, isCustom: false, mode: "auto", inPill, source: "Goal" };
    }
  }
  return { value: null, dir, isCustom: false, mode: "off", source: "" };
}

export function evaluateItemForDay(item, dayObj, baseStats = null) {
  const val = dayObj.v[item.key];
  const gObj = getEffectiveGoalObj(item, dayObj);
  return evaluateMetricHealth(item, val, gObj, baseStats);
}

export function computeStreakForMetric(item, rangeEndDate = null, rangeDays = null) {
  if (!item) return { current: 0, periodBest: 0, allTimeBest: 0 };
  const rawDays = (state.dashboardData && Array.isArray(state.dashboardData.days)) ? state.dashboardData.days : [];
  const dateSet = new Set(rawDays.map((d) => d.date));
  Object.keys(state.metricsByDate).forEach((d) => dateSet.add(d));
  Object.keys(state.tagsByDate).forEach((d) => dateSet.add(d));
  const dates = Array.from(dateSet).sort();

  const hasBuiltin = Boolean(getBuiltinTarget(item));
  const evals = [];
  let localBest = 0, running = 0, prevMs = null;

  dates.forEach((dStr) => {
    const day = getMergedDay(dStr);
    const gObj = getEffectiveGoalObj(item, day);
    const val = day.v[item.key];
    const res = evaluateMetricHealth(item, val, gObj, null);
    const prot = isDateProtected(dStr).protected;

    if (res.hit === null && !prot && !hasBuiltin) return;

    const ms = Date.parse(dStr + "T00:00:00Z");
    evals.push({ dStr, ms, hit: res.hit, prot });

    if (res.hit === true) {
      running = prevMs !== null && Math.round((ms - prevMs) / 86400000) === 1 ? running + 1 : 1;
      if (running > localBest) localBest = running;
      prevMs = ms;
    } else if (prot) {
      // Protected day bridges the streak without breaking or incrementing
      if (prevMs !== null && Math.round((ms - prevMs) / 86400000) === 1) prevMs = ms;
    } else if (res.hit === false) {
      running = 0;
      prevMs = null;
    }
  });

  // Record streak within selected timeframe
  let periodBest = 0;
  if (rangeEndDate && rangeDays && rangeDays > 1) {
    const endMs = Date.parse(rangeEndDate + "T00:00:00Z");
    const startMs = endMs - (rangeDays - 1) * 86400000;
    let pRun = 0, pPrev = null;
    evals.forEach((ev) => {
      if (ev.ms < startMs || ev.ms > endMs) return;
      if (ev.hit === true) {
        pRun = pPrev !== null && Math.round((ev.ms - pPrev) / 86400000) === 1 ? pRun + 1 : 1;
        if (pRun > periodBest) periodBest = pRun;
        pPrev = ev.ms;
      } else if (ev.prot) {
        if (pPrev !== null && Math.round((ev.ms - pPrev) / 86400000) === 1) pPrev = ev.ms;
      } else if (ev.hit === false) {
        pRun = 0;
        pPrev = null;
      }
    });
  }

  // Current active streak (today grace period + protected day bridging)
  const todayStr = localDateStr(0);
  let idx = evals.length - 1;
  while (idx >= 0 && evals[idx].dStr > todayStr) idx--;
  if (idx >= 0 && evals[idx].dStr === todayStr && evals[idx].hit !== true) idx--;

  let current = 0;
  if (idx >= 0) {
    const todayMs = Date.parse(todayStr + "T00:00:00Z");
    if (Math.round((todayMs - evals[idx].ms) / 86400000) <= 1) {
      let expectedMs = evals[idx].ms;
      for (let i = idx; i >= 0; i--) {
        if (evals[i].ms !== expectedMs) break;
        if (evals[i].hit === true) {
          current++;
          expectedMs -= 86400000;
        } else if (evals[i].prot) {
          expectedMs -= 86400000;
        } else {
          break;
        }
      }
    }
  }

  // Merge true all-time cloud record (#41) with local window record
  const cloudRec = getAllTimeRecord(item.key);
  const cloudBest = (cloudRec && typeof cloudRec.best_streak === "number") ? cloudRec.best_streak : 0;
  const allTimeBest = Math.max(localBest, cloudBest);

  return { current, periodBest, allTimeBest };
}

/* --- GPS Capture --- */
export function captureTodayLocation(force = false) {
  if (!("geolocation" in navigator)) {
    if (force) alert("Geolocation is not supported in this browser.");
    return;
  }
  const today = localDateStr(0);
  const existing = state.locationsByDate[today];
  if (!force && existing && existing.source === "pwa_gps" && existing.city) return;

  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = Math.round(pos.coords.latitude * 100) / 100;
      const lon = Math.round(pos.coords.longitude * 100) / 100;
      const changed = !existing || existing.lat !== lat || existing.lon !== lon || existing.source !== "pwa_gps";
      const city = (existing && !changed && existing.city) || await lookupLiveCity(lat, lon);

      state.locationsByDate[today] = { lat, lon, source: "pwa_gps", city };
      if (changed) markLocationPending(today);
      else { saveState(); notify(); }

      if (force) {
        appView.statusOverride = city ? `GPS: ${city}` : `GPS saved (${lat}, ${lon})`;
        notify();
        setTimeout(() => { appView.statusOverride = ""; notify(); }, 3500);
      }
    },
    (err) => { if (force) alert("Could not get GPS location: " + err.message); },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 1800000 }
  );
}

/* --- GitHub Sync --- */
export async function refreshCloudArtifacts() {
  const [wxFile, statusFile, dashFile, insightsFile] = await Promise.all([
    ghGet(config, "weather_daily.csv"),
    ghGet(config, "sync_status.json"),
    ghGet(config, "dashboard_data.json"),
    ghGet(config, "insights_data.json")
  ]);

  if (wxFile.content.trim()) {
    const lines = wxFile.content.trim().split(/\r?\n/);
    const headers = parseCSVLine(lines[0]);
    const iDate = headers.indexOf("date"), iCity = headers.indexOf("city"),
          iMax = headers.indexOf("temp_max_c"), iMin = headers.indexOf("temp_min_c");
    const parsedWx = {};
    if (iDate >= 0) {
      lines.slice(1).forEach((line) => {
        if (!line.trim()) return;
        const cols = parseCSVLine(line);
        const d = (cols[iDate] || "").trim().slice(0, 10);
        if (!d) return;
        parsedWx[d] = {
          city: iCity >= 0 ? (cols[iCity] || "").trim() : "",
          tempMax: iMax >= 0 ? (cols[iMax] || "").trim() : "",
          tempMin: iMin >= 0 ? (cols[iMin] || "").trim() : ""
        };
      });
      state.weatherByDate = parsedWx;
    }
  }
  if (statusFile.content.trim()) {
    try { state.syncStatus = JSON.parse(statusFile.content); } catch (_) {}
  }
  if (dashFile.content.trim()) {
    try { state.dashboardData = JSON.parse(dashFile.content); } catch (_) {}
  }
  if (insightsFile.content.trim()) {
    try { state.insightsData = JSON.parse(insightsFile.content); } catch (_) {}
  }
  saveState();
  notify();
}


const CORE_LOCKED_METRICS = new Set(["mood", "energy_level", "water", "coffees", "alcoholic_drinks"]);

function normalizeSlug(raw) {
  return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function migrateCatalogKey(oldKey, newKey) {
  if (!oldKey || !newKey || oldKey === newKey) return;
  if (state.goals && Object.prototype.hasOwnProperty.call(state.goals, oldKey)) {
    if (!Object.prototype.hasOwnProperty.call(state.goals, newKey)) {
      state.goals[newKey] = state.goals[oldKey];
    }
    delete state.goals[oldKey];
  }
  if (state.mainMetrics && Object.prototype.hasOwnProperty.call(state.mainMetrics, oldKey)) {
    if (!Object.prototype.hasOwnProperty.call(state.mainMetrics, newKey)) {
      state.mainMetrics[newKey] = state.mainMetrics[oldKey];
    }
    delete state.mainMetrics[oldKey];
  }
  if (Array.isArray(state.heroMetrics)) {
    state.heroMetrics = state.heroMetrics.map((k) => (k === oldKey ? newKey : k));
  }
  if (Array.isArray(state.chartPresets)) {
    state.chartPresets.forEach((p) => {
      if (!p || typeof p !== "object") return;
      ["keyA", "keyB", "keyC", "tagKey"].forEach((f) => {
        if (p[f] === oldKey) p[f] = newKey;
      });
    });
  }
}

export function archiveTag(tag) {
  if (!tag) return;
  if (!state.archivedTags.includes(tag)) state.archivedTags.push(tag);
  state.archivedTags.sort();
  markConfigPending();
}

export function unarchiveTag(tag) {
  if (!tag) return;
  state.archivedTags = state.archivedTags.filter((t) => t !== tag);
  if (!state.knownTags.includes(tag)) {
    state.knownTags.push(tag);
    state.knownTags.sort();
  }
  markConfigPending();
}

export function renameTag(oldTag, rawNewName) {
  const newTag = normalizeSlug(rawNewName);
  if (!oldTag || !newTag || newTag === oldTag) return { ok: false, reason: "invalid" };

  Object.keys(state.tagsByDate || {}).forEach((d) => {
    const arr = state.tagsByDate[d];
    if (!Array.isArray(arr) || !arr.includes(oldTag)) return;
    const next = Array.from(new Set(arr.map((t) => (t === oldTag ? newTag : t)))).sort();
    state.tagsByDate[d] = next;
    if (!state.pendingDates.includes(d)) state.pendingDates.push(d);
  });

  state.knownTags = Array.from(new Set(state.knownTags.filter((t) => t !== oldTag).concat(newTag))).sort();
  if (state.tagCategories && Object.prototype.hasOwnProperty.call(state.tagCategories, oldTag)) {
    if (!state.tagCategories[newTag]) state.tagCategories[newTag] = state.tagCategories[oldTag];
    delete state.tagCategories[oldTag];
  }
  state.archivedTags = state.archivedTags.filter((t) => t !== oldTag && t !== newTag);
  migrateCatalogKey(`tag_${oldTag}`, `tag_${newTag}`);

  state.pendingTagRenames.push({ from: oldTag, to: newTag });
  state.configPending = true;
  saveState();
  notify();
  return { ok: true, newTag };
}

export function archiveMetric(metric) {
  if (!metric) return;
  if (!state.archivedMetrics.includes(metric)) state.archivedMetrics.push(metric);
  markConfigPending();
}

export function unarchiveMetric(metric) {
  if (!metric) return;
  state.archivedMetrics = state.archivedMetrics.filter((m) => m !== metric);
  if (!state.knownMetrics.includes(metric)) state.knownMetrics.push(metric);
  markConfigPending();
}

export function renameMetric(oldMetric, rawNewName) {
  if (CORE_LOCKED_METRICS.has(oldMetric)) return { ok: false, reason: "locked" };
  const newMetric = normalizeSlug(rawNewName);
  if (!oldMetric || !newMetric || newMetric === oldMetric) return { ok: false, reason: "invalid" };
  if (CORE_LOCKED_METRICS.has(newMetric)) return { ok: false, reason: "reserved" };

  Object.keys(state.metricsByDate || {}).forEach((d) => {
    const dayObj = state.metricsByDate[d];
    if (!dayObj || !Object.prototype.hasOwnProperty.call(dayObj, oldMetric)) return;
    if (dayObj[newMetric] === undefined || dayObj[newMetric] === null || dayObj[newMetric] === "") {
      dayObj[newMetric] = dayObj[oldMetric];
    }
    delete dayObj[oldMetric];
    if (!state.pendingDates.includes(d)) state.pendingDates.push(d);
  });

  const idx = state.knownMetrics.indexOf(oldMetric);
  if (idx >= 0) {
    if (state.knownMetrics.includes(newMetric)) {
      state.knownMetrics.splice(idx, 1);
    } else {
      state.knownMetrics[idx] = newMetric;
    }
  } else if (!state.knownMetrics.includes(newMetric)) {
    state.knownMetrics.push(newMetric);
  }

  if (state.metricConfig && Object.prototype.hasOwnProperty.call(state.metricConfig, oldMetric)) {
    if (!state.metricConfig[newMetric]) state.metricConfig[newMetric] = { ...state.metricConfig[oldMetric] };
    delete state.metricConfig[oldMetric];
  }
  state.archivedMetrics = state.archivedMetrics.filter((m) => m !== oldMetric && m !== newMetric);
  migrateCatalogKey(oldMetric, newMetric);
  migrateCatalogKey(`manual_${oldMetric}`, `manual_${newMetric}`);

  state.pendingMetricRenames.push({ from: oldMetric, to: newMetric });
  state.configPending = true;
  saveState();
  notify();
  return { ok: true, newMetric };
}

export async function syncWithGitHub(onNeedSettings) {
  if (!config.token) { if (onNeedSettings) onNeedSettings(); return false; }
  if (!navigator.onLine) { appView.statusOverride = "Offline — saved locally"; notify(); return false; }

  appView.statusOverride = "Syncing...";
  notify();

  try {
    const pendingSet = new Set(state.pendingDates);

    // Parallelize initial read-only GitHub fetches for faster sync
    const [remoteTags, remoteMetrics, remoteNotes, remoteLoc, remoteUi, remoteWorkouts] = await Promise.all([
      ghGet(config, "manual_tags.csv"),
      ghGet(config, "manual_metrics.csv"),
      ghGet(config, "manual_notes.csv"),
      ghGet(config, "daily_location.csv"),
      ghGet(config, "ui_config.json"),
      ghGet(config, "workout_log.json"),
    ]);

    const tagRenames = Array.isArray(state.pendingTagRenames) ? state.pendingTagRenames.slice() : [];
    const mergedTags = {};
    if (remoteTags.content.trim()) {
      remoteTags.content.trim().split(/\r?\n/).slice(1).forEach((line) => {
        if (!line.trim()) return;
        const [d, tStr = ""] = parseCSVLine(line);
        const list = tStr.split(",").map((s) => s.trim()).filter(Boolean);
        mergedTags[d] = list;
      });
    }
    pendingSet.forEach((d) => { if (state.tagsByDate[d]) mergedTags[d] = state.tagsByDate[d]; });
    if (tagRenames.length > 0) {
      Object.keys(mergedTags).forEach((d) => {
        let arr = mergedTags[d] || [];
        tagRenames.forEach(({ from, to }) => {
          if (arr.includes(from)) arr = arr.map((t) => (t === from ? to : t));
        });
        mergedTags[d] = Array.from(new Set(arr)).sort();
      });
      const finalTargets = new Set(tagRenames.map((r) => r.to));
      const dropped = new Set(tagRenames.map((r) => r.from).filter((f) => !finalTargets.has(f)));
      state.knownTags = state.knownTags.filter((t) => !dropped.has(t));
    }
    Object.values(mergedTags).forEach((list) => {
      list.forEach((t) => { if (!state.knownTags.includes(t)) state.knownTags.push(t); });
    });
    if (pendingSet.size > 0 || tagRenames.length > 0) {
      const lines = ["date,tags"];
      Object.keys(mergedTags).sort().forEach((d) => {
        if (mergedTags[d].length) lines.push(`${d},"${mergedTags[d].join(", ")}"`);
      });
      await ghPut(config, "manual_tags.csv", lines.join("\n") + "\n", remoteTags.sha, tagRenames.length ? "Rename/update manual_tags.csv from tracker UI" : "Update manual_tags.csv from mobile");
      state.pendingTagRenames = [];
    }
    state.tagsByDate = mergedTags;
    state.knownTags.sort();

    const metricRenames = Array.isArray(state.pendingMetricRenames) ? state.pendingMetricRenames.slice() : [];
    const mergedMetrics = {};
    if (remoteMetrics.content.trim()) {
      remoteMetrics.content.trim().split(/\r?\n/).slice(1).forEach((line) => {
        if (!line.trim()) return;
        const [d, m, v] = parseCSVLine(line);
        if (!d || !m || m === "energy" || m === "overall_mood") return;
        if (!mergedMetrics[d]) mergedMetrics[d] = {};
        mergedMetrics[d][m] = isNaN(Number(v)) ? v : Number(v);
      });
    }
    pendingSet.forEach((d) => { if (state.metricsByDate[d]) mergedMetrics[d] = state.metricsByDate[d]; });
    if (metricRenames.length > 0) {
      Object.keys(mergedMetrics).forEach((d) => {
        const obj = mergedMetrics[d];
        if (!obj) return;
        metricRenames.forEach(({ from, to }) => {
          if (Object.prototype.hasOwnProperty.call(obj, from)) {
            if (obj[to] === undefined || obj[to] === null || obj[to] === "") obj[to] = obj[from];
            delete obj[from];
          }
        });
      });
      const finalTargets = new Set(metricRenames.map((r) => r.to));
      const dropped = new Set(metricRenames.map((r) => r.from).filter((f) => !finalTargets.has(f)));
      state.knownMetrics = state.knownMetrics.filter((m) => !dropped.has(m));
    }
    Object.values(mergedMetrics).forEach((obj) => {
      Object.keys(obj || {}).forEach((m) => { if (!state.knownMetrics.includes(m)) state.knownMetrics.push(m); });
    });
    if (pendingSet.size > 0 || metricRenames.length > 0) {
      const lines = ["date,metric,value"];
      Object.keys(mergedMetrics).sort().forEach((d) => {
        Object.keys(mergedMetrics[d]).sort().forEach((m) => {
          const v = mergedMetrics[d][m];
          if (v !== "" && v !== undefined && v !== null) lines.push(`${d},${m},${v}`);
        });
      });
      await ghPut(config, "manual_metrics.csv", lines.join("\n") + "\n", remoteMetrics.sha, metricRenames.length ? "Rename/update manual_metrics.csv from tracker UI" : "Update manual_metrics.csv from mobile");
      state.pendingMetricRenames = [];
    }
    state.metricsByDate = mergedMetrics;

    // Merge & sync optional 1-line daily notes (manual_notes.csv)
    const pendingNoteSet = new Set(Array.isArray(state.pendingNoteDates) ? state.pendingNoteDates : []);
    const mergedNotes = {};
    if (remoteNotes && remoteNotes.content.trim()) {
      remoteNotes.content.trim().split(/\r?\n/).slice(1).forEach((line) => {
        if (!line.trim()) return;
        const [d, note = ""] = parseCSVLine(line);
        const ds = String(d || "").trim().slice(0, 10);
        const cleanNote = String(note || "").trim();
        if (ds && cleanNote) mergedNotes[ds] = cleanNote;
      });
    }
    pendingNoteSet.forEach((d) => {
      const localNote = state.notesByDate && state.notesByDate[d] ? String(state.notesByDate[d]).trim() : "";
      if (localNote) mergedNotes[d] = localNote;
      else delete mergedNotes[d];
    });
    if (pendingNoteSet.size > 0) {
      const lines = ["date,note"];
      Object.keys(mergedNotes).sort().forEach((d) => {
        lines.push(`${d},${escapeCSVCell(mergedNotes[d])}`);
      });
      await ghPut(config, "manual_notes.csv", lines.join("\n") + "\n", remoteNotes ? remoteNotes.sha : null, "Update manual_notes.csv from tracker UI");
    }
    state.notesByDate = mergedNotes;
    state.pendingNoteDates = [];

    const mergedLocs = {};
    if (remoteLoc.content.trim()) {
      remoteLoc.content.trim().split(/\r?\n/).slice(1).forEach((line) => {
        if (!line.trim()) return;
        const [d, lat, lon, source = "manual"] = parseCSVLine(line);
        if (!d || isNaN(Number(lat)) || isNaN(Number(lon))) return;
        const prev = state.locationsByDate[d];
        mergedLocs[d] = {
          lat: Number(lat), lon: Number(lon), source: source.trim() || "manual",
          city: (prev && prev.lat === Number(lat) && prev.lon === Number(lon) && prev.city) || ""
        };
      });
    }
    let locChanged = false;
    new Set(state.pendingLocationDates).forEach((d) => {
      const localLoc = state.locationsByDate[d];
      if (!localLoc) return;
      const rem = mergedLocs[d];
      const remPrio = rem ? (LOC_PRIORITY[rem.source] || 0) : -1;
      if ((LOC_PRIORITY[localLoc.source] || 0) >= remPrio) {
        mergedLocs[d] = localLoc;
        locChanged = true;
      }
    });
    if (locChanged) {
      const lines = ["date,lat,lon,source"];
      Object.keys(mergedLocs).sort().forEach((d) => {
        const l = mergedLocs[d];
        lines.push(`${d},${l.lat},${l.lon},${l.source}`);
      });
      await ghPut(config, "daily_location.csv", lines.join("\n") + "\n", remoteLoc.sha, "Update daily_location.csv from mobile GPS");
    }
    state.locationsByDate = mergedLocs;
    state.pendingLocationDates = [];

    if (state.configPending) {
      const payload = JSON.stringify({
        categories: state.categories,
        tagCategories: state.tagCategories,
        tagRoles: state.tagRoles || {},
        knownMetrics: state.knownMetrics,
        metricConfig: state.metricConfig,
        goals: state.goals,
        mainMetrics: state.mainMetrics,
        heroMetrics: state.heroMetrics,
        categoryOrder: state.categoryOrder,
        protectedDates: state.protectedDates,
        dismissedInsights: state.dismissedInsights,
        personalGoals: (state.personalGoals || []).map((g) => String(g || "").trim()).filter(Boolean).slice(0, 4),
        targetTrip: (Array.isArray(state.targetEvents) && state.targetEvents[0]) || state.targetTrip || null,
        targetEvents: Array.isArray(state.targetEvents) ? state.targetEvents : [],
        upcomingTravel: Array.isArray(state.upcomingTravel) ? state.upcomingTravel : [],
        chartPresets: Array.isArray(state.chartPresets) ? state.chartPresets.slice(0, 12) : [],
        knownTags: Array.isArray(state.knownTags) ? state.knownTags : [],
        archivedTags: Array.isArray(state.archivedTags) ? state.archivedTags : [],
        archivedMetrics: Array.isArray(state.archivedMetrics) ? state.archivedMetrics : [],
        experiments: state.experiments
      }, null, 2) + "\n";
      await ghPut(config, "ui_config.json", payload, remoteUi.sha, "Update ui_config.json from tracker UI");
      state.configPending = false;
    } else if (remoteUi.content.trim()) {
      try {
        const parsed = JSON.parse(remoteUi.content);
        if (Array.isArray(parsed.categories)) state.categories = parsed.categories;
        if (parsed.tagCategories && typeof parsed.tagCategories === "object") state.tagCategories = parsed.tagCategories;
        if (parsed.tagRoles && typeof parsed.tagRoles === "object") state.tagRoles = parsed.tagRoles;
        if (Array.isArray(parsed.knownMetrics) && parsed.knownMetrics.length) {
          const inDataM = new Set();
          Object.values(state.metricsByDate || {}).forEach((o) => Object.keys(o || {}).forEach((k) => inDataM.add(k)));
          const extras = Array.from(inDataM).filter((m) => !parsed.knownMetrics.includes(m));
          state.knownMetrics = [...parsed.knownMetrics, ...extras];
        }
        if (Array.isArray(parsed.knownTags) && parsed.knownTags.length) {
          const inDataT = new Set();
          Object.values(state.tagsByDate || {}).forEach((arr) => (arr || []).forEach((t) => inDataT.add(t)));
          const extrasT = Array.from(inDataT).filter((t) => !parsed.knownTags.includes(t));
          state.knownTags = Array.from(new Set([...parsed.knownTags, ...extrasT])).sort();
        }
        if (parsed.metricConfig && typeof parsed.metricConfig === "object") {
          state.metricConfig = { ...DEFAULT_METRIC_CONFIG, ...parsed.metricConfig };
        }
        if (parsed.goals && typeof parsed.goals === "object") state.goals = parsed.goals;
        if (parsed.mainMetrics && typeof parsed.mainMetrics === "object") state.mainMetrics = parsed.mainMetrics;
        if (Array.isArray(parsed.heroMetrics)) state.heroMetrics = parsed.heroMetrics.slice(0, 6);
        if (Array.isArray(parsed.categoryOrder) && parsed.categoryOrder.length) state.categoryOrder = parsed.categoryOrder;
        if (Array.isArray(parsed.protectedDates)) state.protectedDates = parsed.protectedDates;
        if (Array.isArray(parsed.experiments)) state.experiments = parsed.experiments;
        if (Array.isArray(parsed.dismissedInsights)) state.dismissedInsights = parsed.dismissedInsights;
        if (Array.isArray(parsed.personalGoals)) state.personalGoals = parsed.personalGoals;
        if (Object.prototype.hasOwnProperty.call(parsed, "targetTrip")) {
          state.targetTrip = (parsed.targetTrip && typeof parsed.targetTrip === "object") ? parsed.targetTrip : null;
        }
        if (Array.isArray(parsed.targetEvents)) {
          state.targetEvents = parsed.targetEvents;
        }
        if (Array.isArray(parsed.upcomingTravel)) {
          state.upcomingTravel = parsed.upcomingTravel;
        }
        if (Array.isArray(parsed.chartPresets)) state.chartPresets = parsed.chartPresets;
        if (Array.isArray(parsed.archivedTags)) state.archivedTags = parsed.archivedTags;
        if (Array.isArray(parsed.archivedMetrics)) state.archivedMetrics = parsed.archivedMetrics;
      } catch (_) {}
    }

    // Merge & sync offline-first AI Coach workout_log.json
    const remoteWlList = (() => {
      if (!remoteWorkouts || !remoteWorkouts.content.trim()) return [];
      try {
        const parsed = JSON.parse(remoteWorkouts.content);
        return Array.isArray(parsed) ? parsed : (Array.isArray(parsed.workouts) ? parsed.workouts : []);
      } catch (_) {
        return [];
      }
    })();
    const wlMap = new Map();
    remoteWlList.forEach((w) => { if (w && w.id) wlMap.set(w.id, w); });
    const pendingWl = Array.isArray(state.pendingWorkouts) ? state.pendingWorkouts : [];
    let wlChanged = false;
    pendingWl.forEach((item) => {
      if (typeof item === "object" && item && item.id) {
        if (item._deleted) {
          if (wlMap.delete(item.id)) wlChanged = true;
        } else {
          wlMap.set(item.id, item);
          wlChanged = true;
        }
      }
    });
    const mergedWl = Array.from(wlMap.values()).sort((a, b) =>
      String(a.date || "").localeCompare(String(b.date || "")) ||
      String(a.created_at || "").localeCompare(String(b.created_at || ""))
    );
    if (wlChanged) {
      await ghPut(
        config,
        "workout_log.json",
        JSON.stringify({ version: 1, workouts: mergedWl }, null, 2) + "\n",
        remoteWorkouts ? remoteWorkouts.sha : null,
        "Update workout_log.json from Coach tab"
      );
    }
    state.workoutLog = mergedWl;
    state.pendingWorkouts = [];

    await refreshCloudArtifacts();

    normalizeConfig();
    state.pendingDates = [];
    saveState();
    appView.statusOverride = "";
    notify();
    return true;
  } catch (err) {
    alert("Sync failed: " + err.message);
    appView.statusOverride = "Sync error";
    notify();
    return false;
  }
}

export async function forceSyncSource(source = "all", onStatus = null) {
  const validSource = ["all", "garmin", "cronometer", "weather"].includes(String(source).toLowerCase())
    ? String(source).toLowerCase()
    : "all";
  const isSingle = validSource !== "all";
  const labelMap = { all: "All sources", garmin: "Garmin", cronometer: "Cronometer", weather: "Weather" };
  const label = labelMap[validSource];
  const emit = (m) => { if (onStatus) onStatus(m); };

  if (!config.token) return { ok: false, msg: "Add your GitHub token in Settings first." };
  if (!navigator.onLine) return { ok: false, msg: "Offline — reconnect to trigger cloud sync." };

  emit(isSingle ? `Triggering ${label} sync (no AI call)…` : "Pushing local changes & triggering Garmin + Weather sync…");
  if (hasPendingChanges() > 0) {
    await syncWithGitHub();
  }
  const prevTs = state.syncStatus ? state.syncStatus.generated_at : null;
  const prevUpdated = isSingle && state.syncStatus && state.syncStatus.sources && state.syncStatus.sources[validSource]
    ? state.syncStatus.sources[validSource].last_updated
    : null;
  const res = await ghDispatchWorkflow(config, "daily_sync.yml", "main", {
    source: validSource,
    refresh_ai: !isSingle,
  });
  if (res.status === 403) {
    return { ok: false, msg: "Permission needed: enable Actions (Read & write) on your GitHub token." };
  }
  if (!res.ok) return { ok: false, msg: `Workflow dispatch failed (${res.status})` };

  emit(`${label} workflow started — waiting for GitHub Actions (~35s)…`);
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 6000));
    await refreshCloudArtifacts();
    const nextTs = state.syncStatus ? state.syncStatus.generated_at : null;
    if (nextTs && nextTs !== prevTs) {
      if (isSingle) {
        const nextUpdated = state.syncStatus && state.syncStatus.sources && state.syncStatus.sources[validSource]
          ? state.syncStatus.sources[validSource].last_updated
          : null;
        if (nextUpdated && nextUpdated !== prevUpdated) {
          return { ok: true, msg: `✓ New ${label} data landed and dashboard updated.` };
        }
        const hint = validSource === "garmin" ? " Open Garmin Connect to sync your watch first." : "";
        return {
          ok: true,
          msg: `${label} checked — no new data yet${prevUpdated ? ` (last new data ${formatRelativeTime(prevUpdated)})` : ""}.${hint}`
        };
      }
      return { ok: true, msg: "All automated sources synced and dashboard updated." };
    }
  }
  return { ok: true, msg: "Workflow is still running on GitHub Actions — tap Sync in a moment to refresh." };
}

export async function forceSyncAllSources(onStatus) {
  return forceSyncSource("all", onStatus);
}
/* --- N-of-1 Self-Experiments (#10) --- */
export function addExperiment(exp) {
  if (!Array.isArray(state.experiments)) state.experiments = [];
  state.experiments.unshift(exp);
  markConfigPending();
}

export function archiveExperiment(id) {
  if (!Array.isArray(state.experiments)) return;
  const item = state.experiments.find((e) => e.id === id);
  if (item) { item.archived = !item.archived; markConfigPending(); }
}

export function deleteExperiment(id) {
  if (!Array.isArray(state.experiments)) return;
  state.experiments = state.experiments.filter((e) => e.id !== id);
  markConfigPending();
}

/* --- AI Fitness Coach Workout Log (offline-first queue -> workout_log.json) --- */
export function logCoachWorkout(entry) {
  if (!entry || !entry.id) return;
  if (!Array.isArray(state.workoutLog)) state.workoutLog = [];
  if (!Array.isArray(state.pendingWorkouts)) state.pendingWorkouts = [];
  state.workoutLog = state.workoutLog.filter((w) => w.id !== entry.id).concat(entry);
  state.pendingWorkouts = state.pendingWorkouts.filter((w) => w.id !== entry.id).concat(entry);
  saveState();
  notify();
}

export function deleteCoachWorkout(id) {
  if (!id) return;
  if (!Array.isArray(state.workoutLog)) state.workoutLog = [];
  if (!Array.isArray(state.pendingWorkouts)) state.pendingWorkouts = [];
  state.workoutLog = state.workoutLog.filter((w) => w.id !== id);
  state.pendingWorkouts = state.pendingWorkouts.filter((w) => w.id !== id).concat({ id, _deleted: true });
  saveState();
  notify();
}


/* --- Cronometer CSV Smart-Merge Uploader (dailysummary.csv) --- */
function parseFullCSV(text) {
  const clean = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], cell = "", inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\r") { continue; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => String(v).trim() !== ""));
}

function escapeCSVCell(val) {
  const s = val === null || val === undefined ? "" : String(val);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function normalizeCSVDate(raw) {
  const s = String(raw || "").trim();
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  return null;
}

export async function uploadCronometerCSV(csvText, overrides = null) {
  const cfg = {
    owner: (overrides?.owner || config.owner || "").trim(),
    repo: (overrides?.repo || config.repo || "").trim(),
    token: (overrides?.token || config.token || "").trim()
  };
  if (!cfg.owner || !cfg.repo || !cfg.token) {
    throw new Error("Enter your GitHub username, repo, and token first.");
  }

  const incomingRows = parseFullCSV(csvText);
  if (incomingRows.length < 2) {
    throw new Error("CSV appears empty. Export Daily Summary from Cronometer.");
  }

  const inHeader = incomingRows[0].map((h) => h.trim());
  const inDateIdx = inHeader.findIndex((h) => h.toLowerCase() === "date");
  if (inDateIdx === -1) {
    throw new Error("No 'Date' column found. Make sure you exported Cronometer's Daily Summary.");
  }

  // Pull existing dailysummary.csv so partial exports never erase older history
  const remote = await ghGet(cfg, "dailysummary.csv");
  const remoteText = remote ? (remote.content ?? remote.text ?? "") : "";
  const remoteSha = remote ? (remote.sha || null) : null;
  const existingRows = remoteText ? parseFullCSV(remoteText) : [];

  const mergedHeaders = [];
  const headerSeen = new Set();
  const addHeader = (h) => {
    const cleanH = h.trim();
    if (!cleanH || headerSeen.has(cleanH)) return;
    headerSeen.add(cleanH);
    mergedHeaders.push(cleanH);
  };

  let dateHeaderName = inHeader[inDateIdx];
  const byDate = new Map();

  if (existingRows.length >= 2) {
    const exHeader = existingRows[0].map((h) => h.trim());
    const exDateIdx = exHeader.findIndex((h) => h.toLowerCase() === "date");
    if (exDateIdx !== -1) {
      dateHeaderName = exHeader[exDateIdx];
      addHeader(dateHeaderName);
      exHeader.forEach((h, i) => { if (i !== exDateIdx) addHeader(h); });
      for (let r = 1; r < existingRows.length; r++) {
        const d = normalizeCSVDate(existingRows[r][exDateIdx]);
        if (!d) continue;
        const rec = { [dateHeaderName]: d };
        exHeader.forEach((h, i) => {
          if (i !== exDateIdx) rec[h] = existingRows[r][i] ?? "";
        });
        byDate.set(d, rec);
      }
    }
  } else {
    addHeader(dateHeaderName);
  }

  inHeader.forEach((h, i) => { if (i !== inDateIdx) addHeader(h); });

  let added = 0, updated = 0;
  for (let r = 1; r < incomingRows.length; r++) {
    const row = incomingRows[r];
    const d = normalizeCSVDate(row[inDateIdx]);
    if (!d) continue;
    const hasData = row.some((val, i) => i !== inDateIdx && String(val ?? "").trim() !== "");
    if (!hasData) continue;

    const existed = byDate.has(d);
    const rec = existed ? { ...byDate.get(d) } : { [dateHeaderName]: d };
    inHeader.forEach((h, i) => {
      if (i !== inDateIdx) rec[h] = row[i] ?? "";
    });
    byDate.set(d, rec);
    if (existed) updated++;
    else added++;
  }

  if (added === 0 && updated === 0) {
    throw new Error("No valid nutrition rows with dates found in this CSV.");
  }

  const sortedDates = Array.from(byDate.keys()).sort();
  const lines = [mergedHeaders.map(escapeCSVCell).join(",")];
  sortedDates.forEach((d) => {
    const rec = byDate.get(d);
    lines.push(mergedHeaders.map((h) => escapeCSVCell(rec[h] ?? "")).join(","));
  });

  await ghPut(
    cfg,
    "dailysummary.csv",
    lines.join("\n") + "\n",
    remoteSha,
    `Import Cronometer dailysummary.csv (+${added} new, ${updated} updated)`
  );

  return {
    added,
    updated,
    total: sortedDates.length,
    latestDate: sortedDates[sortedDates.length - 1]
  };
}


/* --- Manual Force AI Refresh (dispatches rebuild_master.yml with force_ai_refresh) --- */
export async function forceAIRefresh(scope = "all", onStatus = null) {
  if (typeof scope === "function") { onStatus = scope; scope = "all"; }
  const cleanScope = ["coach", "morning", "1d", "7d", "30d", "90d", "all"].includes(String(scope).toLowerCase())
    ? String(scope).toLowerCase()
    : "all";
  const scopeLabel = cleanScope === "coach"
    ? "AI Coach"
    : (cleanScope === "all" ? "all AI sections" : `${cleanScope.toUpperCase()} report`);

  if (!config.token) return { ok: false, msg: "Add your GitHub token in Settings first." };
  if (!navigator.onLine) return { ok: false, msg: "Offline — reconnect to refresh AI insights." };

  const emit = (m) => { if (onStatus) onStatus(m); };
  emit(`Triggering ${scopeLabel} refresh on GitHub Actions…`);
  if (hasPendingChanges() > 0) {
    await syncWithGitHub();
  }
  const prevGen = state.insightsData ? state.insightsData.generated_at : null;
  const res = await ghDispatchWorkflow(config, "rebuild_master.yml", "main", {
    force_ai_refresh: true,
    ai_refresh_scope: cleanScope
  });
  if (res.status === 403) {
    return { ok: false, msg: "Permission needed: enable Actions (Read & write) on your GitHub token." };
  }
  if (!res.ok) return { ok: false, msg: `AI refresh dispatch failed (${res.status})` };

  emit(`Refreshing ${scopeLabel} (~20–40s) — waiting for updated data…`);
  for (let i = 0; i < 18; i++) {
    await new Promise((r) => setTimeout(r, 6000));
    await refreshCloudArtifacts();
    const nextGen = state.insightsData ? state.insightsData.generated_at : null;
    if (nextGen && nextGen !== prevGen) {
      return { ok: true, msg: `Updated ${scopeLabel} synced.` };
    }
  }
  return { ok: true, msg: "Still wrapping up on GitHub Actions — tap Sync in a moment to pull the update." };
}

/* --- Master Data Export (Consolidated CSV + Zero-Dependency ZIP Bundle) --- */
function triggerBrowserDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function buildStoredZipBlob(entries) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (bytes) => {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };

  const enc = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const dataBytes = enc.encode(entry.content);
    const crc = crc32(dataBytes);
    const sz = dataBytes.length;

    const lfh = new ArrayBuffer(30);
    const lv = new DataView(lfh);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, sz, true);
    lv.setUint32(22, sz, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);

    localParts.push(new Uint8Array(lfh), nameBytes, dataBytes);

    const cdh = new ArrayBuffer(46);
    const cv = new DataView(cdh);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, sz, true);
    cv.setUint32(24, sz, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);

    centralParts.push(new Uint8Array(cdh), nameBytes);
    offset += 30 + nameBytes.length + sz;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], { type: "application/zip" });
}

function resolveExportCfg(overrideCfg) {
  const cfg = {
    owner: (overrideCfg && overrideCfg.owner) || config.owner,
    repo: (overrideCfg && overrideCfg.repo) || config.repo,
    token: (overrideCfg && overrideCfg.token) || config.token
  };
  if (!cfg.owner || !cfg.repo || !cfg.token) {
    throw new Error("Enter your GitHub username, repo, and token above first.");
  }
  return cfg;
}

export async function exportMasterCSV(overrideCfg) {
  const cfg = resolveExportCfg(overrideCfg);
  const res = await ghGet(cfg, "master_daily.csv");
  if (!res.content || !res.content.trim()) throw new Error("master_daily.csv not found in repo.");
  const today = localDateStr(0);
  const filename = `personal_tracker_master_${today}.csv`;
  triggerBrowserDownload(new Blob([res.content], { type: "text/csv;charset=utf-8" }), filename);
  const rows = Math.max(0, res.content.trim().split(/\r?\n/).length - 1);
  return { filename, rows };
}

export async function exportFullBackupZip(overrideCfg) {
  const cfg = resolveExportCfg(overrideCfg);
  const paths = [
    "master_daily.csv",
    "garmin_activities.csv",
    "manual_metrics.csv",
    "manual_tags.csv",
    "manual_notes.csv",
    "ui_config.json",
    "workout_log.json",
    "insights_data.json"
  ];
  const fetched = await Promise.all(paths.map(async (p) => {
    try {
      const r = await ghGet(cfg, p);
      return r.content && r.content.trim() ? { name: p, content: r.content } : null;
    } catch (_) {
      return null;
    }
  }));
  const entries = fetched.filter(Boolean);
  if (!entries.length) throw new Error("No data files found to export.");
  const today = localDateStr(0);
  const filename = `personal_tracker_backup_${today}.zip`;
  triggerBrowserDownload(buildStoredZipBlob(entries), filename);
  return { filename, count: entries.length, files: entries.map((e) => e.name) };
}
