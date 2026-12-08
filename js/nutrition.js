import {
  state, formatShortDate, getCatalog, getMergedDay, getEffectiveGoalObj
} from "./state.js";
import { getBuiltinTarget } from "./targets.js";

function shiftDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function findLatestNutritionDate(beforeOrOn) {
  const days = (state.dashboardData && Array.isArray(state.dashboardData.days)) ? state.dashboardData.days : [];
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (d.date <= beforeOrOn && d.v && d.v.calories_in !== undefined && d.v.calories_in !== null) {
      return d.date;
    }
  }
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].v && days[i].v.calories_in !== undefined && days[i].v.calories_in !== null) {
      return days[i].date;
    }
  }
  return null;
}

function getLatestWeightLbs(selDate) {
  const catalog = getCatalog();
  const wItem = catalog.find((c) => c.key === "manual_weight" || (c.key.includes("weight") && !c.key.includes("water")));
  if (!wItem) return { lbs: 205, estimated: true, date: null };

  const isKg = (wItem.unit || "").toLowerCase() === "kg";
  for (let i = 0; i <= 90; i++) {
    const ds = shiftDate(selDate, -i);
    const day = getMergedDay(ds);
    const raw = day.v[wItem.key];
    if (raw !== undefined && raw !== null && !isNaN(Number(raw)) && Number(raw) > 20) {
      const val = Number(raw);
      return { lbs: isKg ? val * 2.20462 : val, estimated: false, date: ds };
    }
  }
  return { lbs: 205, estimated: true, date: null };
}

function findNutrItem(catalog, patterns) {
  const nutrItems = catalog.filter((c) => c.category === "food_drink" && (c.key.startsWith("nutr_") || ["protein_g", "fiber_g", "carbs_g", "fat_g", "calories_in"].includes(c.key)));
  for (const pat of patterns) {
    const p = pat.toLowerCase();
    const hit = nutrItems.find((c) => {
      const lbl = (c.label || "").toLowerCase();
      return lbl === p || lbl.startsWith(p + " ") || lbl.includes(p);
    });
    if (hit) return hit;
  }
  return null;
}

function toBaseUnit(val, unit, targetUnit) {
  const u = (unit || "").toLowerCase().trim();
  if (val === null || val === undefined || isNaN(Number(val))) return null;
  const v = Number(val);
  if (targetUnit === "mg") {
    if (u === "g") return v * 1000;
    if (u === "µg" || u === "ug" || u === "mcg") return v / 1000;
    return v;
  }
  if (targetUnit === "g") {
    if (u === "mg") return v / 1000;
    if (u === "µg" || u === "ug" || u === "mcg") return v / 1000000;
    return v;
  }
  return v;
}

function getLoggedNutrDays(calcDays) {
  return calcDays.filter((w) => {
    const v = w.data.v || {};
    return v.calories_in !== undefined && v.calories_in !== null && Number(v.calories_in) > 0;
  });
}

function avgOverDays(days, key) {
  const vals = days.map((w) => w.data.v[key]).filter((v) => v !== undefined && v !== null && !isNaN(Number(v))).map(Number);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

function miniScoreRingSvg(pct, tier) {
  const r = 20, cx = 25, c = 2 * Math.PI * r;
  const offset = c * (1 - Math.max(0, Math.min(1, pct / 100)));
  const goldOutline = tier === "gold"
    ? `<circle class="ring-outline-gold" style="stroke-width:7.5" cx="${cx}" cy="${cx}" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>`
    : "";
  return `
    <svg class="nutr-ring-svg" viewBox="0 0 50 50">
      <circle class="ring-bg" style="stroke-width:5" cx="${cx}" cy="${cx}" r="${r}"></circle>
      ${goldOutline}
      <circle class="ring-fg tier-${tier}" style="stroke-width:${tier === "gold" ? 4.4 : 5}" cx="${cx}" cy="${cx}" r="${r}"
        stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>
    </svg>
  `;
}

/* ============================================================================
   #21 DIVERGING ENERGY BALANCE DELTA CHART + MACRO SPLIT
   ============================================================================ */
function renderEnergyDeltaAndMacros(windowDays, calcDays, selDate, rangeDays) {
  const days = calcDays.map((w) => w.data);
  const matched = days.filter((d) => d.v.calories_in > 0 && d.v.total_kcal > 0);

  let headerBadge = "";
  let balanceBody = "";

  if (rangeDays === 1) {
    const day = days[0];
    const calIn = day.v.calories_in, calOut = day.v.total_kcal;
    if (calIn > 0 && calOut > 0) {
      const net = Math.round(calIn - calOut);
      headerBadge = `<span class="streak-pill ${Math.abs(net) <= 300 ? "hot" : ""}">${net > 0 ? "+" : ""}${net.toLocaleString()} kcal</span>`;
      balanceBody = `
        <div class="energy-balance-row" style="margin-top:0;">
          <span>In: <b>${Math.round(calIn).toLocaleString()}</b> kcal</span>
          <span>Burn: <b>${Math.round(calOut).toLocaleString()}</b> kcal</span>
          <span class="energy-net">Net: ${net > 0 ? "+" : ""}${net.toLocaleString()} kcal</span>
        </div>
      `;
    } else if (calOut > 0) {
      balanceBody = `
        <div class="energy-balance-row" style="margin-top:0;">
          <span>No food logged on ${formatShortDate(selDate)}</span>
          <span class="energy-net">Burn: ${Math.round(calOut).toLocaleString()} kcal</span>
        </div>
      `;
    }
  } else {
    const totIn = matched.reduce((s, d) => s + Number(d.v.calories_in), 0);
    const totOut = matched.reduce((s, d) => s + Number(d.v.total_kcal), 0);
    const totNet = Math.round(totIn - totOut);
    const avgNet = matched.length ? Math.round(totNet / matched.length) : null;

    if (matched.length > 0) {
      headerBadge = `<span class="streak-pill ${Math.abs(avgNet) <= 300 ? "hot" : ""}">${totNet > 0 ? "+" : ""}${totNet.toLocaleString()} net</span>`;
    }

    // Build diverging slots (daily on 7D/30D, weekly avg on 90D)
    const src = rangeDays === 90 ? (() => {
      const wks = [];
      for (let i = windowDays.length; i > 0; i -= 7) {
        const sl = windowDays.slice(Math.max(0, i - 7), i);
        const m = sl.filter((w) => w.data.v.calories_in > 0 && w.data.v.total_kcal > 0);
        const netAvg = m.length
          ? Math.round(m.reduce((s, w) => s + (Number(w.data.v.calories_in) - Number(w.data.v.total_kcal)), 0) / m.length)
          : null;
        wks.unshift({
          date: sl[sl.length - 1].date,
          lbl: formatShortDate(sl[sl.length - 1].date).replace(" ", ""),
          net: netAvg,
          calIn: m.length ? Math.round(m.reduce((s, w) => s + Number(w.data.v.calories_in), 0) / m.length) : null,
          calOut: m.length ? Math.round(m.reduce((s, w) => s + Number(w.data.v.total_kcal), 0) / m.length) : null,
          n: m.length,
          isSel: sl.some((w) => w.date === selDate)
        });
      }
      return wks;
    })() : windowDays.map((w) => {
      const hasBoth = w.data.v.calories_in > 0 && w.data.v.total_kcal > 0;
      return {
        date: w.date,
        lbl: rangeDays <= 7 ? w.weekday : String(w.dayNum),
        net: hasBoth ? Math.round(Number(w.data.v.calories_in) - Number(w.data.v.total_kcal)) : null,
        calIn: hasBoth ? Math.round(Number(w.data.v.calories_in)) : null,
        calOut: hasBoth ? Math.round(Number(w.data.v.total_kcal)) : null,
        n: hasBoth ? 1 : 0,
        isSel: w.date === selDate
      };
    });

    const maxAbs = Math.max(...src.map((c) => c.net !== null ? Math.abs(c.net) : 0), 500);
    const showNums = src.length <= 7;
    const maxPct = showNums ? 74 : 94;

    if (matched.length > 0) {
      const cols = src.map((c, idx) => {
        const showLbl = src.length <= 7 ? true : (src.length <= 13 ? (idx % 3 === 0 || idx === src.length - 1) : (idx % 5 === 0 || idx === src.length - 1));
        const hUp = c.net !== null && c.net > 0 ? Math.max(8, (c.net / maxAbs) * maxPct) : 0;
        const hDn = c.net !== null && c.net < 0 ? Math.max(8, (Math.abs(c.net) / maxAbs) * maxPct) : 0;
        const compactN = c.net !== null ? (Math.abs(c.net) >= 1000 ? `${(c.net / 1000).toFixed(1)}k` : `${c.net > 0 ? "+" : ""}${c.net}`) : "";
        const tip = c.net !== null
          ? `${c.date}: In ${c.calIn.toLocaleString()} − Burn ${c.calOut.toLocaleString()} = ${c.net > 0 ? "+" : ""}${c.net.toLocaleString()} kcal`
          : `${c.date}: No food logged`;
        return { ...c, hUp, hDn, compactN, axisLbl: showLbl ? c.lbl : "", tip };
      });

      balanceBody = `
        <div class="bb-div-chart ${src.length >= 20 ? "dense" : ""}">
          <div class="bb-div-zero"></div>
          ${cols.map((c) => `
            <div class="bb-div-col clickable" data-jump-date="${c.date}" title="${c.tip}">
              <div class="bb-half-up">
                ${showNums && c.net !== null && c.net >= 0 ? `<span class="eb-num-up">${c.compactN}</span>` : ""}
                ${c.hUp > 0 ? `<div class="eb-bar-up" style="height:${c.hUp.toFixed(1)}%"></div>` : ""}
              </div>
              <div class="bb-half-dn">
                ${c.hDn > 0 ? `<div class="eb-bar-dn" style="height:${c.hDn.toFixed(1)}%"></div>` : ""}
                ${c.net === null ? `<span class="eb-unlogged" title="No food logged"></span>` : ""}
                ${showNums && c.net !== null && c.net < 0 ? `<span class="eb-num-dn">${c.compactN}</span>` : ""}
              </div>
            </div>
          `).join("")}
        </div>
        <div class="bar-axis-row ${src.length >= 20 ? "dense" : ""}">
          ${cols.map((c) => `<div class="bar-day ${c.isSel ? "is-sel" : ""}">${c.axisLbl}</div>`).join("")}
        </div>
        <div class="line-legend">
          <span><span style="color:var(--orange);">▲</span> Surplus · <span style="color:var(--accent);">▼</span> Deficit · ${matched.length}d logged</span>
          <span>Avg: ${Math.round(totIn / matched.length).toLocaleString()} in · ${Math.round(totOut / matched.length).toLocaleString()} burn (${avgNet > 0 ? "+" : ""}${avgNet}/d)</span>
        </div>
      `;
    }
  }

  // Macro split bar
  const macroDays = days.filter((d) => (d.v.protein_g || 0) + (d.v.carbs_g || 0) + (d.v.fat_g || 0) > 0);
  let macroHtml = "";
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
      const suffix = rangeDays > 1 ? "/d" : "";
      macroHtml = `
        <div class="stages-bar" style="margin-top:10px;">
          <div class="macro-p" style="width:${pPct}%"></div>
          <div class="macro-c" style="width:${cPct}%"></div>
          <div class="macro-f" style="width:${fPct}%"></div>
        </div>
        <div class="stages-legend">
          <span><i class="legend-dot macro-p"></i>Protein ${Math.round(sumP / macroDays.length)}g${suffix} (${pPct}%)</span>
          <span><i class="legend-dot macro-c"></i>Carbs ${Math.round(sumC / macroDays.length)}g${suffix} (${cPct}%)</span>
          <span><i class="legend-dot macro-f"></i>Fat ${Math.round(sumF / macroDays.length)}g${suffix} (${fPct}%)</span>
        </div>
      `;
    }
  }

  if (!balanceBody && !macroHtml) return "";

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">⚖️ Energy Balance & Macros (${rangeDays}D)</div>
          <div class="w2-sub">${rangeDays === 1 ? "Intake vs. Garmin total burn" : "Daily net surplus/deficit on logged food days"}</div>
        </div>
        ${headerBadge}
      </div>
      ${balanceBody}
      ${macroHtml}
    </div>
  `;
}

/* ============================================================================
   #22 WEEKLY / PERIOD CALORIE & MACRO BANK
   ============================================================================ */
function renderMacroBankCard(calcDays, selDate, rangeDays) {
  const catalog = getCatalog();
  const byKey = {};
  catalog.forEach((c) => { byKey[c.key] = c; });

  let daysPool = [];
  let title = "🏦 Weekly Calorie & Macro Bank";
  let subLabel = "";
  const isWeekly = rangeDays <= 7;

  if (isWeekly) {
    const [y, m, d] = selDate.split("-").map(Number);
    const dowMon = (new Date(y, m - 1, d).getDay() + 6) % 7;
    const monDate = shiftDate(selDate, -dowMon);
    subLabel = `Week of ${formatShortDate(monDate)}`;
    for (let i = 0; i < 7; i++) {
      const ds = shiftDate(monDate, i);
      daysPool.push({ date: ds, data: getMergedDay(ds) });
    }
  } else {
    title = `🏦 ${rangeDays === 30 ? "Monthly" : "Quarterly"} Macro Bank`;
    subLabel = `Last ${rangeDays} days`;
    daysPool = calcDays;
  }

  const logged = getLoggedNutrDays(daysPool);
  if (!logged.length) return "";

  const selDay = getMergedDay(selDate);
  const metrics = [
    { key: "calories_in", label: "Calories", unit: "kcal", def: 2600 },
    { key: "protein_g", label: "Protein", unit: "g", def: 150 },
    { key: "fiber_g", label: "Fiber", unit: "g", def: 28 }
  ];

  const calCfg = state.goals && state.goals.calories_in;
  const calIsManual = (typeof calCfg === "number" && calCfg > 0) || (calCfg && typeof calCfg === "object" && (calCfg.mode === "manual" || (!calCfg.mode && calCfg.value != null)) && Number(calCfg.value) > 0);
  const calIsOff = Boolean(calCfg && typeof calCfg === "object" && calCfg.mode === "off");
  const calOffset = calIsOff ? 0 : (calCfg && typeof calCfg === "object" && calCfg.offset !== undefined && calCfg.offset !== null && !isNaN(Number(calCfg.offset)) ? Number(calCfg.offset) : -350);

  const rows = metrics.map((m) => {
    const item = byKey[m.key];
    const actualSum = logged.reduce((s, w) => s + Number(w.data.v[m.key] || 0), 0);
    let paceTarget, weekTarget;
    let displayLabel = m.label;
    if (m.key === "calories_in" && !calIsManual) {
      paceTarget = logged.reduce((s, w) => {
        const burn = Number(w.data.v.total_kcal || m.def);
        return s + Math.max(1500, burn + calOffset);
      }, 0);
      const avgTarget = paceTarget / Math.max(1, logged.length);
      weekTarget = avgTarget * 7;
      if (calOffset !== 0) displayLabel = `Calories (${calOffset > 0 ? "+" : ""}${calOffset}/d)`;
    } else {
      const dailyTarget = item ? (getEffectiveGoalObj(item, selDay).value || m.def) : m.def;
      paceTarget = dailyTarget * logged.length;
      weekTarget = dailyTarget * 7;
    }
    const paceDiff = Math.round(actualSum - paceTarget);
    const ratio = paceTarget > 0 ? actualSum / paceTarget : 0;

    let tier = "green";
    if (m.key === "calories_in") {
      if (ratio >= 0.9 && ratio <= 1.12) tier = "green";
      else if (ratio >= 0.75 && ratio <= 1.25) tier = "yellow";
      else tier = "red";
    } else {
      if (ratio >= 1.35) tier = "gold";
      else if (ratio >= 0.95) tier = "green";
      else if (ratio >= 0.7) tier = "yellow";
      else tier = "red";
    }

    const barPct = isWeekly
      ? Math.min(100, Math.round((actualSum / weekTarget) * 100))
      : Math.min(100, Math.round(ratio * 100));
    const paceMarkerPct = isWeekly ? Math.min(100, Math.round((logged.length / 7) * 100)) : 100;

    let rightNote = `${paceDiff >= 0 ? "+" : ""}${paceDiff.toLocaleString()} ${m.unit} vs ${logged.length}d pace`;
    if (isWeekly && logged.length < 7) {
      const rem = Math.round(weekTarget - actualSum);
      rightNote = rem >= 0
        ? `${rem.toLocaleString()} ${m.unit} left (${paceDiff >= 0 ? "+" : ""}${paceDiff} pace)`
        : `${Math.abs(rem).toLocaleString()} ${m.unit} over wk`;
    }

    return `
      <div class="bank-row">
        <div class="contrib-top">
          <span><b>${displayLabel}</b> · ${Math.round(actualSum).toLocaleString()} / ${Math.round(isWeekly ? weekTarget : paceTarget).toLocaleString()} ${m.unit}</span>
          <span class="source-sub">${rightNote}</span>
        </div>
        <div class="bank-track">
          ${isWeekly && logged.length < 7 ? `<div class="bank-pace-tick" style="left:${paceMarkerPct}%" title="Target pace for ${logged.length} logged days"></div>` : ""}
          <div class="bank-fill tier-${tier}" style="width:${barPct}%"></div>
        </div>
      </div>
    `;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">${title}</div>
          <div class="w2-sub">${subLabel} · ${logged.length} logged ${logged.length === 1 ? "day" : "days"}${isWeekly ? " (dashed tick = logged-day pace)" : ""}</div>
        </div>
      </div>
      <div class="bank-list">${rows}</div>
    </div>
  `;
}

/* ============================================================================
   #26 DERIVED NUTRITION DENSITY RATIOS (Protein/lb, Fiber/1000kcal)
   ============================================================================ */
function renderDensityRatiosCard(calcDays, selDate) {
  const logged = getLoggedNutrDays(calcDays);
  if (!logged.length) return "";

  const avgCal = avgOverDays(logged, "calories_in");
  const avgPro = avgOverDays(logged, "protein_g");
  const avgFib = avgOverDays(logged, "fiber_g");
  if (!avgCal || avgCal <= 0) return "";

  const wt = getLatestWeightLbs(selDate);
  const proPerLb = avgPro !== null ? avgPro / wt.lbs : null;
  const fibPer1k = avgFib !== null ? (avgFib / avgCal) * 1000 : null;
  const proCalPct = avgPro !== null ? Math.round(((avgPro * 4) / avgCal) * 100) : null;

  const proTier = proPerLb === null ? "info" : (proPerLb >= 1.0 ? "gold" : (proPerLb >= 0.72 ? "green" : (proPerLb >= 0.55 ? "yellow" : "red")));
  const fibTier = fibPer1k === null ? "info" : (fibPer1k >= 18 ? "gold" : (fibPer1k >= 14 ? "green" : (fibPer1k >= 10 ? "yellow" : "red")));
  const pPctTier = proCalPct === null ? "info" : (proCalPct >= 30 ? "gold" : (proCalPct >= 22 ? "green" : (proCalPct >= 15 ? "yellow" : "red")));

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🧪 Meal Quality & Density</div>
          <div class="w2-sub">${wt.estimated ? `Using ${Math.round(wt.lbs)} lb default (log weight to personalize)` : `Using ${Math.round(wt.lbs * 10) / 10} lb (${formatShortDate(wt.date)})`}</div>
        </div>
      </div>
      <div class="density-grid">
        <div class="density-tile">
          <div class="density-k">Protein / lb</div>
          <div class="density-v">${proPerLb !== null ? `${proPerLb.toFixed(2)} g` : "—"}</div>
          <div class="density-s"><span class="health-dot tier-${proTier}"></span>Target ≥ 0.72g</div>
        </div>
        <div class="density-tile">
          <div class="density-k">Fiber / 1k kcal</div>
          <div class="density-v">${fibPer1k !== null ? `${fibPer1k.toFixed(1)} g` : "—"}</div>
          <div class="density-s"><span class="health-dot tier-${fibTier}"></span>Target ≥ 14g</div>
        </div>
        <div class="density-tile">
          <div class="density-k">Protein % kcal</div>
          <div class="density-v">${proCalPct !== null ? `${proCalPct}%` : "—"}</div>
          <div class="density-s"><span class="health-dot tier-${pPctTier}"></span>Target ≥ 22%</div>
        </div>
      </div>
    </div>
  `;
}

/* ============================================================================
   #24 COMPOSITE NUTRITION SCORES (Cronometer-style 6 Rings)
   ============================================================================ */
function scoreNutrItem(item, avgVal, selDay) {
  if (avgVal === null || avgVal === undefined) return null;
  const gObj = getEffectiveGoalObj(item, selDay);
  const builtin = getBuiltinTarget(item);
  const target = gObj.value ?? (builtin ? builtin.value : null);
  const dir = gObj.value !== null ? gObj.dir : (builtin ? builtin.dir : "gte");
  if (target === null || target === undefined) return null;

  if (dir === "lte") {
    if (target <= 0) return avgVal <= 0 ? 100 : 0;
    if (avgVal <= target) return 100;
    return Math.max(0, Math.round(100 - ((avgVal - target) / target) * 100));
  }
  if (target <= 0) return 100;
  return Math.min(100, Math.round((avgVal / target) * 100));
}

function renderCompositeScoresCard(calcDays, selDate) {
  const logged = getLoggedNutrDays(calcDays);
  if (!logged.length) return "";

  const catalog = getCatalog();
  const selDay = getMergedDay(selDate);

  const scoredAll = [];
  catalog.forEach((item) => {
    if (item.category !== "food_drink" || !item.key.startsWith("nutr_")) return;
    const builtin = getBuiltinTarget(item);
    const gObj = getEffectiveGoalObj(item, selDay);
    if (gObj.value === null && !builtin) return;
    const avgV = avgOverDays(logged, item.key);
    const sc = scoreNutrItem(item, avgV, selDay);
    if (sc !== null) {
      scoredAll.push({ item, score: sc, label: item.label, dir: gObj.value !== null ? gObj.dir : builtin.dir });
    }
  });
  if (scoredAll.length < 4) return "";

  const pickByTerms = (terms) => scoredAll.filter((s) => {
    const l = s.label.toLowerCase();
    return terms.some((t) => l.includes(t));
  });

  const groups = [
    { name: "All Targets", items: scoredAll.filter((s) => s.dir === "gte") },
    { name: "Electrolytes", items: pickByTerms(["potassium", "magnesium", "calcium", "sodium"]) },
    { name: "Immune", items: pickByTerms(["vitamin c", "vitamin d", "zinc", "selenium", "vitamin a", "vitamin e"]) },
    { name: "Bone Health", items: pickByTerms(["calcium", "vitamin d", "vitamin k", "magnesium", "phosphorus"]) },
    { name: "Antioxidants", items: pickByTerms(["vitamin c", "vitamin e", "selenium", "vitamin a", "zinc", "copper"]) },
    { name: "B-Vitamins", items: pickByTerms(["b1", "thiamin", "b2", "riboflavin", "b3", "niacin", "b5", "pantothenic", "b6", "pyridoxine", "b12", "cobalamin", "folate", "folic"]) }
  ].filter((g) => g.items.length > 0);

  const tiles = groups.map((g) => {
    const pct = Math.round(g.items.reduce((s, x) => s + x.score, 0) / g.items.length);
    const tier = pct >= 95 ? "gold" : (pct >= 80 ? "green" : (pct >= 55 ? "yellow" : "red"));
    const lowest = [...g.items].sort((a, b) => a.score - b.score)[0];
    const tip = `${g.name} (${g.items.length} nutrients): ${pct}%\nLowest: ${lowest.label} (${lowest.score}%)`;
    return `
      <div class="nutr-score-tile" title="${tip}">
        <div class="nutr-ring-wrap">
          ${miniScoreRingSvg(pct, tier)}
          <div class="nutr-ring-pct">${pct}%</div>
        </div>
        <div class="nutr-ring-lbl">${g.name}</div>
        <div class="nutr-ring-sub">${lowest.score < 85 ? `Low: ${lowest.label.replace("Vitamin ", "Vit ")}` : "Balanced ✓"}</div>
      </div>
    `;
  }).join("");

  const topGaps = scoredAll
    .filter((s) => s.dir === "gte" && s.score < 70)
    .sort((a, b) => a.score - b.score)
    .slice(0, 3);

  const gapLine = topGaps.length
    ? `<div class="line-legend"><span>Lowest RDAs: ${topGaps.map((g) => `<b>${g.label}</b> (${g.score}%)`).join(" · ")}</span></div>`
    : `<div class="line-legend"><span>All tracked micronutrient targets above 70% ✓</span></div>`;

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🧬 Composite Nutrition Scores</div>
          <div class="w2-sub">Capped average % of daily targets (${logged.length}d logged)</div>
        </div>
      </div>
      <div class="nutr-score-grid">${tiles}</div>
      ${gapLine}
    </div>
  `;
}

/* ============================================================================
   #23 NUTRIENT BALANCE RATIO DIALS (Ca:Mg, K:Na, Zn:Cu, Omega-6:Omega-3)
   ============================================================================ */
function renderRatioDialsCard(calcDays) {
  const logged = getLoggedNutrDays(calcDays);
  if (!logged.length) return "";

  const catalog = getCatalog();
  const defs = [
    {
      name: "Calcium : Magnesium",
      a: findNutrItem(catalog, ["calcium"]),
      b: findNutrItem(catalog, ["magnesium"]),
      unit: "mg", optLow: 1.7, optHigh: 2.8, maxScale: 5.0,
      lowHint: "More Calcium", highHint: "More Magnesium"
    },
    {
      name: "Potassium : Sodium",
      a: findNutrItem(catalog, ["potassium"]),
      b: findNutrItem(catalog, ["sodium"]),
      unit: "mg", optLow: 1.0, optHigh: 3.0, maxScale: 5.0,
      lowHint: "More Potassium / less Sodium", highHint: "Add Sodium if training hard"
    },
    {
      name: "Zinc : Copper",
      a: findNutrItem(catalog, ["zinc"]),
      b: findNutrItem(catalog, ["copper"]),
      unit: "mg", optLow: 8.0, optHigh: 15.0, maxScale: 22.0,
      lowHint: "More Zinc", highHint: "More Copper"
    },
    {
      name: "Omega-6 : Omega-3",
      a: findNutrItem(catalog, ["omega-6", "omega 6"]),
      b: findNutrItem(catalog, ["omega-3", "omega 3"]),
      unit: "g", optLow: 1.0, optHigh: 4.0, maxScale: 10.0,
      lowHint: "Balanced (Omega-3 rich)", highHint: "More Omega-3"
    }
  ];

  const rows = [];
  defs.forEach((d) => {
    if (!d.a || !d.b) return;
    const rawA = avgOverDays(logged, d.a.key);
    const rawB = avgOverDays(logged, d.b.key);
    if (rawA === null || rawB === null || rawB <= 0) return;

    const valA = toBaseUnit(rawA, d.a.unit, d.unit);
    const valB = toBaseUnit(rawB, d.b.unit, d.unit);
    if (valA === null || valB === null || valB <= 0) return;

    const ratio = valA / valB;
    const inZone = ratio >= d.optLow && ratio <= d.optHigh;
    const close = !inZone && (ratio >= d.optLow * 0.7 && ratio <= d.optHigh * 1.45);
    const tier = inZone ? "green" : (close ? "yellow" : "red");
    const statusTxt = inZone ? "Optimal" : (ratio < d.optLow ? d.lowHint : d.highHint);

    const zLeft = (d.optLow / d.maxScale) * 100;
    const zWidth = Math.max(8, ((d.optHigh - d.optLow) / d.maxScale) * 100);
    const needleLeft = Math.max(2, Math.min(98, (ratio / d.maxScale) * 100));

    rows.push(`
      <div class="ratio-row">
        <div class="contrib-top">
          <span><b>${d.name}</b> · ${ratio.toFixed(1)} : 1</span>
          <span class="contrib-lbl tier-txt-${tier}">${statusTxt}</span>
        </div>
        <div class="ratio-track">
          <div class="ratio-zone" style="left:${zLeft.toFixed(1)}%; width:${Math.min(100 - zLeft, zWidth).toFixed(1)}%;"></div>
          <div class="ratio-needle tier-${tier}" style="left:${needleLeft.toFixed(1)}%;"></div>
        </div>
        <div class="ratio-sub">
          <span>${Math.round(valA * 10) / 10} ${d.unit} : ${Math.round(valB * 10) / 10} ${d.unit}</span>
          <span>Ideal ${d.optLow}–${d.optHigh}:1</span>
        </div>
      </div>
    `);
  });

  if (!rows.length) return "";

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">⚖️ Nutrient Balance Ratios</div>
          <div class="w2-sub">Mineral & fatty-acid synergy dials (${logged.length}d logged)</div>
        </div>
      </div>
      <div class="ratio-list">${rows.join("")}</div>
    </div>
  `;
}

/* ============================================================================
   PUBLIC ENTRYPOINT FOR FOOD & DRINK DRILL-DOWN
   ============================================================================ */
export function renderNutritionTopModules(windowDays, calcDays, selDate, rangeDays) {
  const logged = getLoggedNutrDays(calcDays);
  if (!logged.length) {
    const lastDate = findLatestNutritionDate(selDate);
    const jumpHtml = lastDate
      ? `<button class="organize-btn" data-jump-date="${lastDate}" style="margin-top:8px;">Jump to latest food log (${formatShortDate(lastDate)})</button>`
      : "";
    return `
      <div class="w2-card" style="text-align:center;">
        <div class="w2-title">🥗 No Cronometer Logs in ${rangeDays}D Window</div>
        <div class="w2-sub" style="margin-top:4px;">Switch to 30D / 90D or jump to your latest logged nutrition day to view Energy Balance, Composite Scores, and Ratio Dials.</div>
        ${jumpHtml}
      </div>
    `;
  }

  return [
    renderEnergyDeltaAndMacros(windowDays, calcDays, selDate, rangeDays),
    renderMacroBankCard(calcDays, selDate, rangeDays),
    renderDensityRatiosCard(calcDays, selDate),
    renderCompositeScoresCard(calcDays, selDate),
    renderRatioDialsCard(calcDays)
  ].filter(Boolean).join("");
}