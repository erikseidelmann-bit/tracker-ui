// Built-in adult RDA / AI / Upper Limit targets & biometric grading rules.
// Priority: 1) User Custom / Garmin Dynamic Goal -> 2) Scale / Clinical RDA -> 3) Personal 30D Normal Band -> 4) Neutral Info

export const AUTO_PROTECT_TAGS = [
  "traveling_work", "traveling_personal", "transit_day", "sick", "rest_day"
];

// Curated clinical / sleep / nutrition targets when no custom goal is set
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

// Personal 30-day normal-band grading for metrics without fixed numeric targets
// "gte" = higher than norm is better, "lte" = lower is better, "band" = inside +-1 SD is optimal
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
  // Food & Drink (macros / food water without fixed goals)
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

// Cronometer micronutrient, electrolyte, lipid & essential amino acid RDA / AI / Upper Limits
const NUTRITION_RDAS = [
  // Minerals & Electrolytes
  { match: "iron", value: 8, dir: "gte" },
  { match: "calcium", value: 1000, dir: "gte" },
  { match: "magnesium", value: 420, dir: "gte" },
  { match: "potassium", value: 3400, dir: "gte" },
  { match: "sodium", value: 2300, dir: "lte" },
  { match: "zinc", value: 11, dir: "gte" },
  { match: "copper", value: 0.9, dir: "gte" },
  { match: "manganese", value: 2.3, dir: "gte" },
  { match: "phosphorus", value: 700, dir: "gte" },
  { match: "selenium", value: 55, dir: "gte" },
  { match: "iodine", value: 150, dir: "gte" },
  { match: "chromium", value: 35, dir: "gte" },
  { match: "molybdenum", value: 45, dir: "gte" },
  // Vitamins
  { match: "vitamin a", value: 900, iuValue: 3000, dir: "gte" },
  { match: "vitamin c", value: 90, dir: "gte" },
  { match: "vitamin d", value: 15, iuValue: 600, dir: "gte" },
  { match: "vitamin e", value: 15, dir: "gte" },
  { match: "vitamin k", value: 120, dir: "gte" },
  { match: "b1", alt: "thiamin", value: 1.2, dir: "gte" },
  { match: "b2", alt: "riboflavin", value: 1.3, dir: "gte" },
  { match: "b3", alt: "niacin", value: 16, dir: "gte" },
  { match: "b5", alt: "pantothenic", value: 5, dir: "gte" },
  { match: "b6", alt: "pyridoxine", value: 1.3, dir: "gte" },
  { match: "b12", alt: "cobalamin", value: 2.4, dir: "gte" },
  { match: "biotin", value: 30, dir: "gte" },
  { match: "folate", alt: "folic", value: 400, dir: "gte" },
  { match: "choline", value: 550, dir: "gte" },
  // Lipids, Sugars & Limits
  { match: "omega-3", alt: "omega 3", value: 1.6, dir: "gte" },
  { match: "omega-6", alt: "omega 6", value: 17, dir: "gte" },
  { match: "monounsaturated", value: 20, dir: "gte" },
  { match: "polyunsaturated", value: 15, dir: "gte" },
  { match: "saturated", value: 22, dir: "lte" },
  { match: "trans", value: 0, dir: "lte" },
  { match: "added sugar", value: 36, dir: "lte" },
  { match: "sugars", alt: "sugar", value: 50, dir: "lte" },
  { match: "cholesterol", value: 300, dir: "lte" },
  { match: "caffeine", value: 400, dir: "lte" },
  { match: "alcohol", value: 28, dir: "lte" },
  // Essential Amino Acids (g)
  { match: "histidine", value: 1.0, dir: "gte" },
  { match: "isoleucine", value: 1.5, dir: "gte" },
  { match: "leucine", value: 3.2, dir: "gte" },
  { match: "lysine", value: 2.8, dir: "gte" },
  { match: "methionine", value: 1.1, dir: "gte" },
  { match: "cystine", value: 0.7, dir: "gte" },
  { match: "phenylalanine", value: 1.6, dir: "gte" },
  { match: "tyrosine", value: 1.4, dir: "gte" },
  { match: "threonine", value: 1.5, dir: "gte" },
  { match: "tryptophan", value: 0.4, dir: "gte" },
  { match: "valine", value: 2.0, dir: "gte" }
];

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

  // Catch auto-discovered Garmin vitals/sleep columns
  if (k.includes("stress")) {
    if (k.includes("rest")) return "gte";
    if (k.includes("high") || k.includes("med") || k.includes("low")) return "lte";
    return "band";
  }
  if (k.includes("respiration") || k.includes("resp")) return "band";
  if (k.includes("hrv")) return "gte";
  if (k.includes("bodybattery")) return k.includes("drain") ? "lte" : "gte";
  if (k.includes("heartrate")) return "band";

  // Catch remaining Cronometer macro / food-water / carotenoid columns against 30D norm
  if (item.category === "food_drink" && item.key.startsWith("nutr_")) {
    if (lbl.includes("water") || lbl.includes("carotene") || lbl.includes("lycopene") || lbl.includes("lutein")) return "gte";
    return "band";
  }

  return null;
}

export function evaluateByNumericTarget(val, goalVal, dir = "gte", metricKey = "", isScale = false) {
  const v = Number(val);
  const g = Number(goalVal);

  if (dir === "lte") {
    if (g <= 0) {
      return v <= 0
        ? { tier: "gold", pct: 1, ratio: 0, hit: true }
        : { tier: "red", pct: 0.35, ratio: 2, hit: false };
    }
    const ratio = v / g;
    const isCrushed = metricKey === "stress_avg" ? ratio <= 0.7 : (v === 0 || ratio <= 0.5);
    if (isCrushed) return { tier: "gold", pct: 1, ratio, hit: true };
    if (v <= g) return { tier: "green", pct: 1, ratio, hit: true };
    if (v <= g * 1.5) return { tier: "yellow", pct: 0.72, ratio, hit: false };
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
  if (ratio >= 1.25) return { tier: "gold", pct: 1, ratio, hit: true };
  if (ratio >= 1.0) return { tier: "green", pct: 1, ratio, hit: true };
  if (ratio >= 0.6) return { tier: "yellow", pct, ratio, hit: false };
  return { tier: "red", pct, ratio, hit: false };
}

export function evaluateMetricHealth(item, val, goalObj, baseStats = null) {
  if (val === null || val === undefined || val === "" || isNaN(Number(val))) {
    return { tier: "none", pct: 0, ratio: 0, hit: null, source: "" };
  }
  const v = Number(val);

  // 1. Binary tags
  if (item.is_binary) {
    return v >= 1
      ? { tier: "green", pct: 1, ratio: 1, hit: true, source: "Habit" }
      : { tier: "none", pct: 0, ratio: 0, hit: false, source: "Habit" };
  }

  // 2. Explicit Goal (User custom, Garmin dynamic, or curated default goal)
  if (goalObj && goalObj.value !== null && goalObj.value !== undefined && !isNaN(Number(goalObj.value))) {
    const res = evaluateByNumericTarget(v, goalObj.value, goalObj.dir, item.key, item.is_scale);
    return { ...res, source: goalObj.source || "Goal", target: goalObj.value, dir: goalObj.dir };
  }

  // 3. Subjective 1–10 Scale (9-10 gold, 7-8 green, 5-6 orange, 1-4 red)
  if (item.is_scale) {
    const pct = Math.max(0.08, Math.min(1, v / 10));
    if (v >= 9) return { tier: "gold", pct, ratio: v / 10, hit: true, source: "Scale" };
    if (v >= 7) return { tier: "green", pct, ratio: v / 10, hit: true, source: "Scale" };
    if (v >= 5) return { tier: "yellow", pct, ratio: v / 10, hit: false, source: "Scale" };
    return { tier: "red", pct, ratio: v / 10, hit: false, source: "Scale" };
  }

  // 4. Built-in Clinical / RDA Target
  const builtin = getBuiltinTarget(item);
  if (builtin) {
    const res = evaluateByNumericTarget(v, builtin.value, builtin.dir, item.key, false);
    return { ...res, source: builtin.source, target: builtin.value, dir: builtin.dir };
  }

  // 5. Personal 30-Day Normal Band
  const bandMode = getBiometricBandMode(item);
  if (bandMode && baseStats && baseStats.n >= 3) {
    const sd = Math.max(baseStats.std, Math.abs(baseStats.mean) * 0.04, 0.5);
    const z = (v - baseStats.mean) / sd;
    if (bandMode === "band") {
      const az = Math.abs(z);
      if (az <= 1.0) return { tier: "green", pct: 1, ratio: 1, hit: true, source: "30D Norm" };
      if (az <= 1.75) return { tier: "yellow", pct: 0.72, ratio: 0.72, hit: false, source: "30D Norm" };
      return { tier: "red", pct: 0.35, ratio: 0.35, hit: false, source: "30D Norm" };
    }
    const favorableZ = bandMode === "gte" ? z : -z;
    if (favorableZ >= 0.85) return { tier: "gold", pct: 1, ratio: 1.25, hit: true, source: "30D Norm" };
    if (favorableZ >= -0.75) return { tier: "green", pct: 0.9, ratio: 1, hit: true, source: "30D Norm" };
    if (favorableZ >= -1.5) return { tier: "yellow", pct: 0.65, ratio: 0.65, hit: false, source: "30D Norm" };
    return { tier: "red", pct: 0.35, ratio: 0.35, hit: false, source: "30D Norm" };
  }

  // 6. Pure contextual metrics (weather: temp, rain, wind, pressure, daylight)
  return { tier: "info", pct: 1, ratio: 1, hit: null, source: "" };
}