import { ghGet, ghPut, ghDispatchWorkflow, parseCSVLine, lookupLiveCity } from "./api.js";

export const DEFAULT_METRICS = ["mood", "energy_level", "water", "coffees", "alcoholic_drinks"];
export const DEFAULT_METRIC_CONFIG = {
  mood: { type: "scale", min: 1, max: 10 },
  energy_level: { type: "scale", min: 1, max: 10 },
  water: { type: "number", step: 0.5 },
  coffees: { type: "number", step: 1 },
  alcoholic_drinks: { type: "number", step: 1 }
};
export const DEFAULT_TAGS = [
  "basic_exercise", "evening_fibre", "hobby", "homemade_meals", "morning_hydration",
  "socialized", "solo_reset", "stretch", "supplements", "transit_day",
  "traveling_personal", "traveling_work", "weed"
];
export const DEFAULT_CATEGORIES = ["Body", "Mind", "Habits", "Social", "Uncategorized"];
export const LOC_PRIORITY = { manual: 4, pwa_gps: 3, garmin_gps: 2 };

export const DEFAULT_GOALS = {
  steps: { label: "Steps", unit: "", goal: 10000, mode: "target", category: "activity", dynKey: "steps_goal" },
  intensity_mins: { label: "Active Mins", unit: "m", goal: 30, mode: "target", category: "activity" },
  floors: { label: "Floors", unit: "", goal: 10, mode: "target", category: "activity", dynKey: "floors_goal" },
  active_kcal: { label: "Active Burn", unit: "kcal", goal: 600, mode: "target", category: "activity" },
  sleep_hours: { label: "Time Asleep", unit: "h", goal: 7.5, mode: "target", category: "sleep", dynKey: "sleep_hours_goal" },
  in_bed_hours: { label: "Time in Bed", unit: "h", goal: 8.0, mode: "target", category: "sleep" },
  sleep_score: { label: "Sleep Score", unit: "", goal: 80, mode: "target", category: "sleep" },
  water_l: { label: "Water", unit: "L", goal: 2.5, mode: "target", category: "food_drink" },
  calories_in: { label: "Calories In", unit: "kcal", goal: 2600, mode: "target", category: "food_drink" },
  protein_g: { label: "Protein", unit: "g", goal: 150, mode: "target", category: "food_drink" },
  fiber_g: { label: "Fiber", unit: "g", goal: 30, mode: "target", category: "food_drink" },
  coffees: { label: "Coffees", unit: "", goal: 3, mode: "limit", category: "food_drink" },
  alcohol: { label: "Alcohol", unit: "", goal: 2, mode: "limit", category: "food_drink" },
  body_battery_max: { label: "Peak Battery", unit: "", goal: 80, mode: "target", category: "vitals" },
  stress_avg: { label: "Avg Stress", unit: "", goal: 35, mode: "limit", category: "vitals" }
};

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
  goals: {},
  metricsByDate: {},
  tagsByDate: {},
  locationsByDate: {},
  weatherByDate: {},
  dashboardData: null,
  insightsData: null,
  syncStatus: null,
  pendingDates: [],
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

export function getMetricConfig(metric) {
  const cfg = state.metricConfig && state.metricConfig[metric];
  if (cfg && cfg.type === "scale") return { type: "scale", min: 1, max: 10 };
  if (cfg && cfg.type === "number") {
    const s = Number(cfg.step);
    return { type: "number", step: s > 0 ? cleanFloat(s) : 1 };
  }
  if (DEFAULT_METRIC_CONFIG[metric]) return { ...DEFAULT_METRIC_CONFIG[metric] };
  return { type: "number", step: 1 };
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
  state.knownTags.forEach((t) => {
    if (!state.categories.includes(state.tagCategories[t])) state.tagCategories[t] = "Uncategorized";
  });

  if (!state.goals || typeof state.goals !== "object") state.goals = {};
  if (!state.locationsByDate || typeof state.locationsByDate !== "object") state.locationsByDate = {};
  if (!state.weatherByDate || typeof state.weatherByDate !== "object") state.weatherByDate = {};
  if (!Array.isArray(state.pendingDates)) state.pendingDates = [];
  if (!Array.isArray(state.pendingLocationDates)) state.pendingLocationDates = [];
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

/* --- Goal & Streak Evaluators (Client-Side, Live with Local Edits) --- */
export function getMergedDay(dateStr) {
  const days = (state.dashboardData && state.dashboardData.days) || [];
  const base = days.find((d) => d.date === dateStr) || {
    date: dateStr, activity: {}, sleep: {}, food_drink: {}, vitals: {}, mind_env: {}
  };
  const copy = {
    date: dateStr,
    activity: { ...(base.activity || {}) },
    sleep: { ...(base.sleep || {}) },
    food_drink: { ...(base.food_drink || {}) },
    vitals: { ...(base.vitals || {}) },
    mind_env: { ...(base.mind_env || {}) }
  };
  // Blend local Log entries so rings update instantly (even offline)
  const localM = state.metricsByDate[dateStr];
  if (localM) {
    if (localM.water !== undefined) copy.food_drink.water_l = localM.water;
    if (localM.coffees !== undefined) copy.food_drink.coffees = localM.coffees;
    if (localM.alcoholic_drinks !== undefined) copy.food_drink.alcohol = localM.alcoholic_drinks;
    if (localM.mood !== undefined) copy.mind_env.mood = localM.mood;
    if (localM.energy_level !== undefined) copy.mind_env.energy = localM.energy_level;
  }
  const wx = state.weatherByDate[dateStr];
  if (wx && wx.city && !copy.mind_env.city) copy.mind_env.city = wx.city;
  return copy;
}

export function getEffectiveGoal(key, dayObj) {
  const def = DEFAULT_GOALS[key];
  if (!def) return null;
  const custom = state.goals && state.goals[key];
  if (custom !== undefined && custom !== null && Number(custom) > 0) return Number(custom);
  if (def.dynKey && dayObj && dayObj[def.category] && dayObj[def.category][def.dynKey] > 0) {
    return Number(dayObj[def.category][def.dynKey]);
  }
  return def.goal;
}

export function evaluateGoal(val, goal, mode = "target", metricKey = "") {
  if (val === null || val === undefined || val === "" || isNaN(Number(val))) {
    return { tier: "none", pct: 0, ratio: 0, hit: null };
  }
  const v = Number(val);
  if (!goal || goal <= 0) return { tier: "green", pct: 1, ratio: 1, hit: true };

  if (mode === "limit") {
    const ratio = v / goal;
    const isOptimal = metricKey === "stress_avg" ? ratio <= 0.7 : v === 0;
    if (isOptimal) return { tier: "rainbow", pct: 1, ratio, hit: true };
    if (v <= goal) return { tier: "green", pct: 1, ratio, hit: true };
    if (v <= goal * 1.5) return { tier: "yellow", pct: 0.72, ratio, hit: false };
    return { tier: "red", pct: 0.38, ratio, hit: false };
  }

  const ratio = v / goal;
  const pct = Math.max(0, Math.min(1, ratio));
  if (ratio >= 1.25) return { tier: "rainbow", pct: 1, ratio, hit: true };
  if (ratio >= 1.0) return { tier: "green", pct: 1, ratio, hit: true };
  if (ratio >= 0.6) return { tier: "yellow", pct, ratio, hit: false };
  return { tier: "red", pct, ratio, hit: false };
}

export function computeStreakForMetric(key) {
  const def = DEFAULT_GOALS[key];
  if (!def) return { current: 0, best: 0 };
  const rawDays = (state.dashboardData && state.dashboardData.days) || [];
  const dateSet = new Set(rawDays.map((d) => d.date));
  Object.keys(state.metricsByDate).forEach((d) => dateSet.add(d));
  const dates = Array.from(dateSet).sort();

  const evals = [];
  let best = 0, running = 0, prevMs = null;

  dates.forEach((dStr) => {
    const day = getMergedDay(dStr);
    const val = day[def.category] ? day[def.category][key] : null;
    const goal = getEffectiveGoal(key, day);
    const res = evaluateGoal(val, goal, def.mode, key);
    if (res.hit === null) return;

    const ms = Date.parse(dStr + "T00:00:00Z");
    evals.push({ dStr, ms, hit: res.hit });
    if (res.hit) {
      running = prevMs !== null && Math.round((ms - prevMs) / 86400000) === 1 ? running + 1 : 1;
      if (running > best) best = running;
      prevMs = ms;
    } else {
      running = 0;
      prevMs = null;
    }
  });

  // Current streak: allow an in-progress today grace period so morning/midday doesn't reset yesterday's streak
  const todayStr = localDateStr(0);
  let idx = evals.length - 1;
  if (idx >= 0 && evals[idx].dStr === todayStr && !evals[idx].hit) idx--;

  let current = 0;
  if (idx >= 0) {
    const todayMs = Date.parse(todayStr + "T00:00:00Z");
    if (Math.round((todayMs - evals[idx].ms) / 86400000) <= 1 && evals[idx].hit) {
      let expectedMs = evals[idx].ms;
      for (let i = idx; i >= 0; i--) {
        if (evals[i].ms === expectedMs && evals[i].hit) {
          current++;
          expectedMs -= 86400000;
        } else {
          break;
        }
      }
    }
  }
  return { current, best };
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

export async function syncWithGitHub(onNeedSettings) {
  if (!config.token) { if (onNeedSettings) onNeedSettings(); return false; }
  if (!navigator.onLine) { appView.statusOverride = "Offline — saved locally"; notify(); return false; }

  appView.statusOverride = "Syncing...";
  notify();

  try {
    const pendingSet = new Set(state.pendingDates);

    // 1. manual_tags.csv
    const remoteTags = await ghGet(config, "manual_tags.csv");
    const mergedTags = {};
    if (remoteTags.content.trim()) {
      remoteTags.content.trim().split(/\r?\n/).slice(1).forEach((line) => {
        if (!line.trim()) return;
        const [d, tStr = ""] = parseCSVLine(line);
        const list = tStr.split(",").map((s) => s.trim()).filter(Boolean);
        mergedTags[d] = list;
        list.forEach((t) => { if (!state.knownTags.includes(t)) state.knownTags.push(t); });
      });
    }
    pendingSet.forEach((d) => { if (state.tagsByDate[d]) mergedTags[d] = state.tagsByDate[d]; });
    if (pendingSet.size > 0) {
      const lines = ["date,tags"];
      Object.keys(mergedTags).sort().forEach((d) => {
        if (mergedTags[d].length) lines.push(`${d},"${mergedTags[d].join(", ")}"`);
      });
      await ghPut(config, "manual_tags.csv", lines.join("\n") + "\n", remoteTags.sha, "Update manual_tags.csv from mobile");
    }
    state.tagsByDate = mergedTags;
    state.knownTags.sort();

    // 2. manual_metrics.csv
    const remoteMetrics = await ghGet(config, "manual_metrics.csv");
    const mergedMetrics = {};
    if (remoteMetrics.content.trim()) {
      remoteMetrics.content.trim().split(/\r?\n/).slice(1).forEach((line) => {
        if (!line.trim()) return;
        const [d, m, v] = parseCSVLine(line);
        if (!d || !m || m === "energy" || m === "overall_mood") return;
        if (!mergedMetrics[d]) mergedMetrics[d] = {};
        mergedMetrics[d][m] = isNaN(Number(v)) ? v : Number(v);
        if (!state.knownMetrics.includes(m)) state.knownMetrics.push(m);
      });
    }
    pendingSet.forEach((d) => { if (state.metricsByDate[d]) mergedMetrics[d] = state.metricsByDate[d]; });
    if (pendingSet.size > 0) {
      const lines = ["date,metric,value"];
      Object.keys(mergedMetrics).sort().forEach((d) => {
        Object.keys(mergedMetrics[d]).sort().forEach((m) => {
          const v = mergedMetrics[d][m];
          if (v !== "" && v !== undefined && v !== null) lines.push(`${d},${m},${v}`);
        });
      });
      await ghPut(config, "manual_metrics.csv", lines.join("\n") + "\n", remoteMetrics.sha, "Update manual_metrics.csv from mobile");
    }
    state.metricsByDate = mergedMetrics;

    // 3. daily_location.csv
    const remoteLoc = await ghGet(config, "daily_location.csv");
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

    // 4. ui_config.json (categories, metrics, goals)
    const remoteUi = await ghGet(config, "ui_config.json");
    if (state.configPending) {
      const payload = JSON.stringify({
        categories: state.categories,
        tagCategories: state.tagCategories,
        knownMetrics: state.knownMetrics,
        metricConfig: state.metricConfig,
        goals: state.goals
      }, null, 2) + "\n";
      await ghPut(config, "ui_config.json", payload, remoteUi.sha, "Update ui_config.json from tracker UI");
      state.configPending = false;
    } else if (remoteUi.content.trim()) {
      try {
        const parsed = JSON.parse(remoteUi.content);
        if (Array.isArray(parsed.categories)) state.categories = parsed.categories;
        if (parsed.tagCategories && typeof parsed.tagCategories === "object") state.tagCategories = parsed.tagCategories;
        if (Array.isArray(parsed.knownMetrics) && parsed.knownMetrics.length) {
          const extras = state.knownMetrics.filter((m) => !parsed.knownMetrics.includes(m));
          state.knownMetrics = [...parsed.knownMetrics, ...extras];
        }
        if (parsed.metricConfig && typeof parsed.metricConfig === "object") {
          state.metricConfig = { ...DEFAULT_METRIC_CONFIG, ...parsed.metricConfig };
        }
        if (parsed.goals && typeof parsed.goals === "object") state.goals = parsed.goals;
      } catch (_) {}
    }

    // 5. Pull weather, sync status, dashboard_data.json, insights_data.json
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

export async function forceSyncAllSources(onStatus) {
  if (!config.token) return { ok: false, msg: "Add your GitHub token in Settings first." };
  if (!navigator.onLine) return { ok: false, msg: "Offline — reconnect to trigger cloud sync." };

  onStatus("Pushing local changes & triggering Garmin + Weather sync…");
  if (state.pendingDates.length || state.pendingLocationDates.length || state.configPending) {
    await syncWithGitHub();
  }
  const prevTs = state.syncStatus ? state.syncStatus.generated_at : null;
  const res = await ghDispatchWorkflow(config, "daily_sync.yml", "main");
  if (res.status === 403) {
    return { ok: false, msg: "Permission needed: enable Actions (Read & write) on your GitHub token." };
  }
  if (!res.ok) return { ok: false, msg: `Workflow dispatch failed (${res.status})` };

  onStatus("Garmin & Weather workflow started — waiting for GitHub Actions (~45s)…");
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 8000));
    await refreshCloudArtifacts();
    const nextTs = state.syncStatus ? state.syncStatus.generated_at : null;
    if (nextTs && nextTs !== prevTs) {
      return { ok: true, msg: "All automated sources synced and dashboard updated." };
    }
  }
  return { ok: true, msg: "Workflow is still running on GitHub Actions — tap Sync in a moment to refresh." };
}