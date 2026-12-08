// Built-in adult RDA / AI / Upper Limit targets & biometric grading rules.
// Priority: 1) User Custom / Garmin Dynamic Goal -> 2) Scale / Clinical RDA -> 3) Personal 30D Normal Band -> 4) Neutral Info

export const AUTO_PROTECT_TAGS = [
  "sick", "transit_day", "injured", "rest_day"
];

const CLINICAL_TARGETS = {
  sleep_efficiency: { value: 85, dir: "gte", source: "Target" },
  deep_hours: { value: 1.25, dir: "gte", source: "Target" },
  rem_hours: { value: 1.5, dir: "gte", source: "Target" },
  deep_pct: { value: 15, dir: "gte", source: "Target" },
  rem_pct: { value: 20, dir: "gte", source: "Target" },
  awake_hours: { value: 0.75, dir: "lte", source: "Target" },
  sleep_awake_count: { value: 3, dir: "lte", source: "Target" },
  sleep_avg_spo2: { value: 95, dir: "gte", source: "Clinical" },
  sleep_lowest_spo2: { value: 90, dir: "gte", source: "Clinical" }
};

const BIOMETRIC_BAND_DIR = {
  // Activity
  distance_km: "gte",
  moderate_mins: "gte",
  vigorous_mins: "gte",
  floors_descended: "gte",
  total_kcal: "gte",
  resting_kcal: "band",
  // Sleep
  light_hours: "band",
  light_pct: "band",
  sleep_avg_hr: "lte",
  sleep_avg_stress: "lte",
  sleep_avg_resp: "band",
  // Food & Drink
  carbs_g: "band",
  fat_g: "band",
  // Recovery & Vitals
  hrv: "gte",
  hrv_weekly: "gte",
  hrv_high_5m: "gte",
  rhr: "lte",
  hr_min: "band",
  hr_max: "band",
  stress_max: "lte",
  stress_rest_hrs: "gte",
  stress_low_hrs: "lte",
  stress_med_hrs: "lte",
  stress_high_hrs: "lte",
  body_battery_min: "gte",
  body_battery_charged: "gte",
  body_battery_latest: "gte",
  body_battery_drained: "lte"
};

const NUTRITION_RDAS = [
  // Minerals & Electrolytes (calibrated for active adult + mixed home/restaurant DBs)
  { match: "iron", value: 8, dir: "gte" },
  { match: "calcium", value: 1000, dir: "gte" },
  { match: "magnesium", value: 420, dir: "gte" },
  { match: "potassium", value: 2800, dir: "gte" },
  { match: "sodium", value: 3500, dir: "lte" },
  { match: "zinc", value: 11, dir: "gte" },
  { match: "copper", value: 0.9, dir: "gte" },
  { match: "manganese", value: 2.3, dir: "gte" },
  { match: "phosphorus", value: 700, dir: "gte" },
  { match: "selenium", value: 55, dir: "gte" },
  { match: "iodine", value: 150, dir: "gte" },
  { match: "chromium", value: 35, dir: "gte" },
  { match: "molybdenum", value: 45, dir: "gte" },
  // Vitamins (food-reliable targets; Vitamin D left neutral unless custom goal set)
  { match: "vitamin a", value: 900, iuValue: 3000, dir: "gte" },
  { match: "vitamin c", value: 90, dir: "gte" },
  { match: "vitamin e", value: 10, dir: "gte" },
  { match: "vitamin k", value: 120, dir: "gte" },
  { match: "b1", alt: "thiamin", value: 1.2, dir: "gte" },
  { match: "b2", alt: "riboflavin", value: 1.3, dir: "gte" },
  { match: "b3", alt: "niacin", value: 16, dir: "gte" },
  { match: "b5", alt: "pantothenic", value: 5, dir: "gte" },
  { match: "b6", alt: "pyridoxine", value: 1.3, dir: "gte" },
  { match: "b12", alt: "cobalamin", value: 2.4, dir: "gte" },
  { match: "biotin", value: 30, dir: "gte" },
  { match: "folate", alt: "folic", value: 400, dir: "gte" },
  { match: "choline", value: 400, dir: "gte" },
  // Lipids, Added Sugar & Limits (Omega-6 & Total Sugar left neutral)
  { match: "omega-3", alt: "omega 3", value: 1.6, dir: "gte" },
  { match: "monounsaturated", value: 20, dir: "gte" },
  { match: "polyunsaturated", value: 12, dir: "gte" },
  { match: "saturated", value: 28, dir: "lte" },
  { match: "trans", value: 0, dir: "lte" },
  { match: "added sugar", value: 36, dir: "lte" },
  { match: "cholesterol", value: 350, dir: "lte" },
  { match: "caffeine", value: 400, dir: "lte" },
  { match: "alcohol", value: 28, dir: "lte" }
];

const BOUNDED_SCORES = new Set(["sleep_score", "body_battery_max"]);
const SLEEP_DURATIONS = new Set(["sleep_hours", "in_bed_hours"]);

export function getBuiltinTarget(item) {
  if (!item) return null;
  if (CLINICAL_TARGETS[item.key]) return { ...CLINICAL_TARGETS[item.key] };

  const k = (item.key || "").toLowerCase();
  if (k.includes("spo2")) {
    return { value: k.includes("lowest") ? 90 : 95, dir: "gte", source: "Clinical" };
  }

  if (item.category === "food_drink" && item.key.startsWith("nutr_")) {
    const lbl = (item.label || "").toLowerCase();
    const unit = (item.unit || "").toLowerCase();
    for (const r of NUTRITION_RDAS) {
      if (lbl.includes(r.match) || (r.alt && lbl.includes(r.alt))) {
        const val = (unit === "iu" && r.iuValue !== undefined) ? r.iuValue : r.value;
        return { value: val, dir: r.dir, source: r.dir === "lte" ? "Limit" : "RDA" };
      }
    }
  }
  return null;
}

export function getBiometricBandMode(item) {
  if (!item) return null;
  if (BIOMETRIC_BAND_DIR[item.key]) return BIOMETRIC_BAND_DIR[item.key];

  const k = (item.key || "").toLowerCase();
  const lbl = (item.label || "").toLowerCase();

  if (k.includes("stress")) {
    if (k.includes("rest")) return "gte";
    if (k.includes("high") || k.includes("med") || k.includes("low")) return "lte";
    return "band";
  }
  if (k.includes("respiration") || k.includes("resp")) return "band";
  if (k.includes("hrv")) return "gte";
  if (k.includes("bodybattery")) return k.includes("drain") ? "lte" : "gte";
  if (k.includes("heartrate")) return "band";

  if (item.category === "food_drink" && item.key.startsWith("nutr_")) {
    if (lbl.includes("water") || lbl.includes("carotene") || lbl.includes("lycopene") || lbl.includes("lutein")) return "gte";
    return "band";
  }

  return null;
}

export function evaluateByNumericTarget(val, goalVal, dir = "gte", metricKey = "", isScale = false) {
  const v = Number(val);
  const g = Number(goalVal);
  const kl = (metricKey || "").toLowerCase();

  if (dir === "lte") {
    if (g <= 0) {
      return v <= 0
        ? { tier: "gold", pct: 1, ratio: 0, hit: true }
        : { tier: "red", pct: 0.35, ratio: 2, hit: false };
    }
    const ratio = v / g;
    const isCrushed = kl === "stress_avg" ? ratio <= 0.55 : (v === 0 || ratio <= 0.30);
    if (isCrushed) return { tier: "gold", pct: 1, ratio, hit: true };
    if (v <= g) return { tier: "green", pct: 1, ratio, hit: true };
    if (v <= g * 1.75) return { tier: "yellow", pct: 0.72, ratio, hit: false };
    return { tier: "red", pct: 0.35, ratio, hit: false };
  }

  if (g <= 0) return { tier: "green", pct: 1, ratio: 1, hit: true };
  const ratio = v / g;
  const pct = Math.max(0, Math.min(1, ratio));

  if (isScale) {
    if (v >= 9) return { tier: "gold", pct: Math.min(1, v / 10), ratio, hit: true };
    if (v >= g) return { tier: "green", pct: Math.min(1, v / 10), ratio, hit: true };
    if (v >= g * 0.7) return { tier: "yellow", pct: Math.min(1, v / 10), ratio, hit: false };
    return { tier: "red", pct: Math.max(0.08, v / 10), ratio, hit: false };
  }

  // Metric-aware strict Gold thresholds
  let isGold = ratio >= 1.50;
  if (BOUNDED_SCORES.has(kl)) {
    isGold = v >= Math.max(92, g + 12);
  } else if (kl === "sleep_efficiency") {
    isGold = v >= 95;
  } else if (kl.includes("spo2")) {
    isGold = v >= 99;
  } else if (SLEEP_DURATIONS.has(kl)) {
    isGold = ratio >= 1.15;
  }

  if (isGold) return { tier: "gold", pct: 1, ratio, hit: true };
  if (ratio >= 1.0) return { tier: "green", pct: 1, ratio, hit: true };
  if (ratio >= 0.4) return { tier: "yellow", pct, ratio, hit: false };
  return { tier: "red", pct, ratio, hit: false };
}

export function evaluateMetricHealth(item, val, goalObj, baseStats = null) {
  if (val === null || val === undefined || val === "" || isNaN(Number(val))) {
    return { tier: "none", pct: 0, ratio: 0, hit: null, source: "" };
  }
  const v = Number(val);

  // 1. Binary tags: neutral by default; graded only when opted into a Manual goal (>= 1 build, <= 0 avoid)
  if (item.is_binary) {
    const hasGoal = goalObj && goalObj.mode === "manual" && goalObj.value !== null && goalObj.value !== undefined && !isNaN(Number(goalObj.value));
    if (hasGoal) {
      const g = Number(goalObj.value);
      const dir = goalObj.dir || "gte";
      if (dir === "lte") {
        const ok = v <= g;
        return ok
          ? { tier: "green", pct: 1, ratio: 0, hit: true, source: "Goal", target: g, dir: "lte" }
          : { tier: "red", pct: 0.35, ratio: 2, hit: false, source: "Goal", target: g, dir: "lte" };
      }
      const ok = v >= g;
      return ok
        ? { tier: "green", pct: 1, ratio: 1, hit: true, source: "Goal", target: g, dir: "gte" }
        : { tier: "yellow", pct: 0, ratio: 0, hit: false, source: "Goal", target: g, dir: "gte" };
    }
    return v >= 1
      ? { tier: "info", pct: 1, ratio: 1, hit: null, source: "Tag" }
      : { tier: "none", pct: 0, ratio: 0, hit: null, source: "Tag" };
  }

  // 2a. Dynamic Readiness Strain Target Band (Active Burn in Auto mode)
  if (goalObj && goalObj.kind === "strain_band" && goalObj.low !== undefined && goalObj.high !== undefined) {
    const lo = Number(goalObj.low), hi = Number(goalObj.high);
    const mode = goalObj.readinessMode || "Steady";
    const pct = lo > 0 ? Math.max(0, Math.min(1, v / lo)) : 1;
    let tier = "red", hit = false;
    if (v >= lo && v <= hi) {
      hit = true;
      tier = (mode === "Push" && v >= lo + (hi - lo) * 0.72) ? "gold" : "green";
    } else if (v > hi) {
      if (mode === "Push") {
        hit = true;
        tier = v <= hi * 1.35 ? "gold" : "green";
      } else if (mode === "Steady") {
        hit = v <= hi * 1.15;
        tier = hit ? "green" : "yellow";
      } else {
        hit = v <= hi * 1.05;
        tier = hit ? "green" : "yellow";
      }
    } else if (v >= lo * 0.6) {
      tier = "yellow";
    }
    return { tier, pct, ratio: lo > 0 ? v / lo : 1, hit, source: goalObj.source || "Readiness", target: lo, high: hi, dir: "band", labelRange: `${Math.round(lo)}–${Math.round(hi)}` };
  }

  // 2b. Dynamic Calorie Target Pocket (Burn + Offset in Auto mode)
  if (goalObj && goalObj.kind === "cal_deficit" && goalObj.target > 0) {
    const t = Number(goalObj.target);
    const off = Number(goalObj.offset ?? -350);
    const ratio = v / t;
    const pct = Math.max(0, Math.min(1, ratio));
    let tier = "red", hit = false;
    if (off < 0) {
      if (ratio >= 0.93 && ratio <= 1.02) { tier = "gold"; hit = true; }
      else if (ratio >= 0.85 && ratio <= 1.06) { tier = "green"; hit = true; }
      else if ((ratio >= 0.72 && ratio < 0.85) || (ratio > 1.06 && ratio <= 1.18)) { tier = "yellow"; hit = false; }
    } else {
      if (ratio >= 0.95 && ratio <= 1.05) { tier = "gold"; hit = true; }
      else if (ratio >= 0.88 && ratio <= 1.10) { tier = "green"; hit = true; }
      else if ((ratio >= 0.75 && ratio < 0.88) || (ratio > 1.10 && ratio <= 1.22)) { tier = "yellow"; hit = false; }
    }
    return { tier, pct, ratio, hit, source: goalObj.source || "Deficit", target: t, dir: "band", labelRange: `~${Math.round(t).toLocaleString()}` };
  }

  // 2c. Explicit Manual / Garmin Dynamic Goal
  if (goalObj && goalObj.mode !== "off" && goalObj.value !== null && goalObj.value !== undefined && !isNaN(Number(goalObj.value))) {
    const res = evaluateByNumericTarget(v, goalObj.value, goalObj.dir, item.key, item.is_scale);
    return { ...res, source: goalObj.source || "Goal", target: goalObj.value, dir: goalObj.dir };
  }

  // If user explicitly turned off a habit/manual goal (with no RDA/30D norm), render neutral
  if (goalObj && goalObj.explicitOff && !getBuiltinTarget(item) && !getBiometricBandMode(item) && !item.is_scale) {
    return { tier: "info", pct: 1, ratio: 1, hit: null, source: "" };
  }

  if (item.is_scale) {
    const pct = Math.max(0.08, Math.min(1, v / 10));
    if (v >= 9) return { tier: "gold", pct, ratio: v / 10, hit: true, source: "Scale" };
    if (v >= 7) return { tier: "green", pct, ratio: v / 10, hit: true, source: "Scale" };
    if (v >= 4) return { tier: "yellow", pct, ratio: v / 10, hit: false, source: "Scale" };
    return { tier: "red", pct, ratio: v / 10, hit: false, source: "Scale" };
  }

  const builtin = getBuiltinTarget(item);
  if (builtin) {
    const res = evaluateByNumericTarget(v, builtin.value, builtin.dir, item.key, false);
    return { ...res, source: builtin.source, target: builtin.value, dir: builtin.dir };
  }

  // Personal 30-Day Normal Band (Gold requires top ~5% standout day: z >= 1.65)
  const bandMode = getBiometricBandMode(item);
  if (bandMode && baseStats && baseStats.n >= 3) {
    const sd = Math.max(baseStats.std, Math.abs(baseStats.mean) * 0.04, 0.5);
    const z = (v - baseStats.mean) / sd;
    if (bandMode === "band") {
      const az = Math.abs(z);
      if (az <= 1.0) return { tier: "green", pct: 1, ratio: 1, hit: true, source: "30D Norm" };
      if (az <= 2.0) return { tier: "yellow", pct: 0.72, ratio: 0.72, hit: false, source: "30D Norm" };
      return { tier: "red", pct: 0.35, ratio: 0.35, hit: false, source: "30D Norm" };
    }
    const favorableZ = bandMode === "gte" ? z : -z;
    if (favorableZ >= 1.65) return { tier: "gold", pct: 1, ratio: 1.5, hit: true, source: "30D Norm" };
    if (favorableZ >= -0.75) return { tier: "green", pct: 0.9, ratio: 1, hit: true, source: "30D Norm" };
    if (favorableZ >= -1.85) return { tier: "yellow", pct: 0.65, ratio: 0.65, hit: false, source: "30D Norm" };
    return { tier: "red", pct: 0.35, ratio: 0.35, hit: false, source: "30D Norm" };
  }

  return { tier: "info", pct: 1, ratio: 1, hit: null, source: "" };
}