import {
  formatShortDate, getMergedDay, getBaselineStats, getEffectiveGoalObj, getCatalogMap, registerStrainProvider, isDateProtected
} from "./state.js";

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
    out.push({
      date: ds,
      dowMon: (dt.getDay() + 6) % 7,
      dayNum: d,
      weekday: dt.toLocaleDateString("en-US", { weekday: "narrow" }),
      data: getMergedDay(ds)
    });
  }
  return out;
}

function fmtClock(h) {
  if (h === null || h === undefined || isNaN(h)) return "—";
  const norm = ((h % 24) + 24) % 24;
  let hh = Math.floor(norm);
  const mm = Math.round((norm - hh) * 60);
  if (mm === 60) hh = (hh + 1) % 24;
  const ap = hh >= 12 ? "p" : "a";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  const mStr = mm === 60 ? "00" : String(mm).padStart(2, "0");
  return `${h12}:${mStr}${ap}`;
}

function fmtClockShort(h) {
  const norm = ((Math.round(h) % 24) + 24) % 24;
  const ap = norm >= 12 ? "p" : "a";
  const h12 = norm % 12 === 0 ? 12 : norm % 12;
  return `${h12}${ap}`;
}

function computeDailyLoad(day) {
  const mins = Number(day.v.intensity_mins || 0);
  const actK = Number(day.v.active_kcal || 0);
  if (day.v.intensity_mins === undefined && day.v.active_kcal === undefined) return null;
  return Math.round((mins * 1.5 + actK * 0.08) * 10) / 10;
}

/* ============================================================================
   READINESS, VITALS CHECKLIST (#1), SYMPTOM RADAR (#2), STRAIN (#3), BARS (#4)
   ============================================================================ */
function computeSleepBank(endDateStr, daysCount = 7) {
  const seq = getSeries(endDateStr, daysCount);
  const catMap = getCatalogMap();
  const sleepItem = catMap.sleep_hours;
  let diffSum = 0, used = 0;
  seq.forEach((w) => {
    const slept = w.data.v.sleep_hours;
    if (slept === undefined || slept === null || slept <= 0) return;
    const gObj = sleepItem ? getEffectiveGoalObj(sleepItem, w.data) : { value: 7.5 };
    const need = w.data.meta.sleep_hours_goal || gObj.value || 7.5;
    diffSum += Number(slept) - Number(need);
    used++;
  });
  return { bankHrs: Math.round(diffSum * 10) / 10, daysUsed: used };
}

export function evaluateReadinessModel(day, selDate, protInfo) {
  const hrv = day.v.hrv;
  const rhr = day.v.rhr;
  const sleepH = day.v.sleep_hours;
  const sleepScore = day.v.sleep_score;
  const resp = day.v.sleep_avg_resp;
  const spo2 = day.v.sleep_avg_spo2;
  const stress = day.v.stress_avg;
  const sleepStress = day.v.sleep_avg_stress;

  const hrvBase = getBaselineStats("hrv", selDate, 30);
  const rhrBase = getBaselineStats("rhr", selDate, 30);
  const sleepBase = getBaselineStats("sleep_hours", selDate, 30);
  const respBase = getBaselineStats("sleep_avg_resp", selDate, 30);
  const stressBase = getBaselineStats("sleep_avg_stress", selDate, 30);
  const actKBase = getBaselineStats("active_kcal", selDate, 30);

  const vitals = [];
  const evalZ = (val, base, dir) => {
    if (val === undefined || val === null) return { status: "none", z: 0, note: "No data" };
    if (!base) return { status: "ok", z: 0, note: "Building baseline" };
    const sd = Math.max(base.std, Math.abs(base.mean) * 0.04, 0.5);
    const z = (Number(val) - base.mean) / sd;
    const diff = Number(val) - base.mean;
    const dStr = `${diff >= 0 ? "+" : ""}${Math.abs(diff) >= 10 ? Math.round(diff) : (Math.round(diff * 10) / 10)}`;
    if (dir === "band") {
      const az = Math.abs(z);
      return {
        status: az <= 1.2 ? "ok" : (az <= 1.9 ? "warn" : "bad"),
        z: -az,
        note: `${dStr} vs 30D (${Math.round(base.mean * 10) / 10})`
      };
    }
    const fav = dir === "gte" ? z : -z;
    return {
      status: fav >= -0.8 ? "ok" : (fav >= -1.6 ? "warn" : "bad"),
      z: fav,
      note: `${dStr} vs 30D (${Math.round(base.mean * 10) / 10})`
    };
  };

  const vHrv = evalZ(hrv, hrvBase, "gte");
  vitals.push({ key: "hrv", label: "HRV", valStr: hrv !== undefined ? `${hrv} ms` : "—", ...vHrv });

  const vRhr = evalZ(rhr, rhrBase, "lte");
  vitals.push({ key: "rhr", label: "Resting HR", valStr: rhr !== undefined ? `${rhr} bpm` : "—", ...vRhr });

  const needH = day.meta.sleep_hours_goal || 7.5;
  let vSlp = { status: "none", z: 0, note: "No data" };
  if (sleepH !== undefined && sleepH !== null) {
    const ratio = sleepH / needH;
    vSlp = {
      status: ratio >= 0.9 ? "ok" : (ratio >= 0.78 ? "warn" : "bad"),
      z: (ratio - 1) * 4,
      note: `Need ${needH}h${sleepBase ? ` · 30D ${Math.round(sleepBase.mean * 10) / 10}h` : ""}`
    };
  }
  vitals.push({ key: "sleep_hours", label: "Sleep", valStr: sleepH !== undefined ? `${sleepH}h` : "—", ...vSlp });

  const vResp = evalZ(resp, respBase, "band");
  vitals.push({ key: "sleep_avg_resp", label: "Respiration", valStr: resp !== undefined ? `${resp} brpm` : "—", ...vResp });

  let vSpo2 = { status: "none", z: 0, note: "No data" };
  if (spo2 !== undefined && spo2 !== null) {
    vSpo2 = {
      status: spo2 >= 95 ? "ok" : (spo2 >= 93 ? "warn" : "bad"),
      z: (spo2 - 95) * 0.8,
      note: spo2 >= 95 ? "Normal (≥95%)" : "Below 95% norm"
    };
  }
  vitals.push({ key: "sleep_avg_spo2", label: "SpO2", valStr: spo2 !== undefined ? `${spo2}%` : "—", ...vSpo2 });

  const rank = { bad: 0, warn: 1, ok: 2, none: 3 };
  const sortedVitals = [...vitals].sort((a, b) => rank[a.status] - rank[b.status]);

  // #2: Symptom / Strain Radar
  const radarFlags = [];
  let severeFlags = 0;
  if (vHrv.status === "warn" || vHrv.status === "bad") { radarFlags.push("HRV down"); if (vHrv.status === "bad") severeFlags++; }
  if (vRhr.status === "warn" || vRhr.status === "bad") { radarFlags.push("RHR up"); if (vRhr.status === "bad") severeFlags++; }
  if (vResp.status === "warn" || vResp.status === "bad") { radarFlags.push("Respiration shift"); if (vResp.status === "bad") severeFlags++; }
  if (vSpo2.status === "warn" || vSpo2.status === "bad") { radarFlags.push("SpO2 dip"); if (vSpo2.status === "bad") severeFlags++; }
  const vSlpStress = evalZ(sleepStress, stressBase, "lte");
  if (vSlpStress.status === "warn" || vSlpStress.status === "bad") {
    radarFlags.push("Sleep stress up");
    if (vSlpStress.status === "bad") severeFlags++;
  }

  let radar = null;
  if (radarFlags.length >= 3 || (radarFlags.length >= 2 && severeFlags >= 2)) {
    radar = { level: "major", title: "Major Signs of Strain", detail: radarFlags.join(" · ") };
  } else if (radarFlags.length >= 2) {
    radar = { level: "minor", title: "Minor Signs of Strain", detail: radarFlags.join(" · ") };
  }

  // #4: Contributor Breakdown Bars
  const bank7 = computeSleepBank(selDate, 7);
  const prev3 = getSeries(shiftDate(selDate, -1), 3);
  const recentMins = prev3.reduce((s, w) => s + Number(w.data.v.intensity_mins || 0), 0);
  const prev14Load = getSeries(shiftDate(selDate, -1), 14).map((w) => computeDailyLoad(w.data)).filter((x) => x !== null);
  const avgLoad14 = prev14Load.length ? prev14Load.reduce((a, b) => a + b, 0) / prev14Load.length : 80;
  const load3 = prev3.map((w) => computeDailyLoad(w.data)).filter((x) => x !== null);
  const avgLoad3 = load3.length ? load3.reduce((a, b) => a + b, 0) / load3.length : avgLoad14;
  const loadRatio = avgLoad14 > 0 ? avgLoad3 / avgLoad14 : 1;

  const rate = (pct) => {
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    if (p >= 82) return { pct: p, label: "Optimal", tier: "green" };
    if (p >= 65) return { pct: p, label: "Good", tier: "green" };
    if (p >= 45) return { pct: p, label: "Fair", tier: "yellow" };
    return { pct: p, label: "Pay Attention", tier: "red" };
  };

  const contributors = [];
  if (sleepScore !== undefined) {
    contributors.push({ name: "Sleep Score", val: `${sleepScore}`, ...rate(sleepScore) });
  }
  if (bank7.daysUsed >= 2) {
    const bankPct = 78 + bank7.bankHrs * 9;
    contributors.push({ name: "7D Sleep Bank", val: `${bank7.bankHrs >= 0 ? "+" : ""}${bank7.bankHrs}h`, ...rate(bankPct) });
  }
  if (hrv !== undefined) {
    const hrvPct = hrvBase ? 75 + vHrv.z * 20 : 75;
    contributors.push({ name: "HRV Balance", val: `${hrv} ms`, ...rate(hrvPct) });
  }
  if (rhr !== undefined) {
    const rhrPct = rhrBase ? 78 + vRhr.z * 18 : 78;
    contributors.push({ name: "Resting HR", val: `${rhr} bpm`, ...rate(rhrPct) });
  }
  if (load3.length > 0) {
    const loadPct = loadRatio <= 1.15 ? 88 : (loadRatio <= 1.45 ? 65 : 38);
    contributors.push({ name: "Recent Load (3D)", val: `${recentMins}m`, ...rate(loadPct) });
  }
  if (stress !== undefined) {
    const stPct = 100 - Math.max(0, stress - 18) * 1.8;
    contributors.push({ name: "Daytime Stress", val: `${stress}`, ...rate(stPct) });
  }

  const readinessScore = contributors.length
    ? Math.round(contributors.reduce((s, c) => s + c.pct, 0) / contributors.length)
    : null;

  let badgeText = "Steady Day", badgeCls = "steady", mode = "steady";
  if (protInfo && protInfo.protected) {
    badgeText = `🛡️ ${protInfo.reason}`; badgeCls = "recover"; mode = "recover";
  } else if (radar && radar.level === "major") {
    badgeText = "Recovery Focus"; badgeCls = "recover"; mode = "recover";
  } else if (readinessScore !== null && readinessScore >= 78 && !radar) {
    badgeText = "Push Day"; badgeCls = "push"; mode = "push";
  } else if (readinessScore !== null && readinessScore < 58) {
    badgeText = "Recovery Focus"; badgeCls = "recover"; mode = "recover";
  }

  // #3: Recovery vs. Strain Target Band
  const baseBurn = Math.max(300, Math.round(actKBase ? actKBase.mean : 600));
  const mults = mode === "push" ? [1.0, 1.45] : (mode === "recover" ? [0.35, 0.75] : [0.75, 1.15]);
  const targetLow = Math.round((baseBurn * mults[0]) / 25) * 25;
  const targetHigh = Math.round((baseBurn * mults[1]) / 25) * 25;
  const curBurn = Number(day.v.active_kcal || 0);
  const scaleMax = Math.max(targetHigh * 1.35, curBurn * 1.12, 800);
  let strainState = "Building toward zone";
  if (curBurn > targetHigh) strainState = "Above recovery band";
  else if (curBurn >= targetLow) strainState = "In sweet spot";

  return {
    readinessScore, badgeText, badgeCls, mode, recentMins, bank7,
    sortedVitals, radar, contributors,
    strain: { curBurn, targetLow, targetHigh, scaleMax, strainState }
  };
}

function renderContributorsHtml(contributors) {
  if (!contributors.length) return "";
  return `
    <div class="contrib-list">
      ${contributors.map((c) => `
        <div class="contrib-row">
          <div class="contrib-top">
            <span><b>${c.name}</b> · ${c.val}</span>
            <span class="contrib-lbl tier-txt-${c.tier}">${c.label}</span>
          </div>
          <div class="contrib-bar-bg">
            <div class="contrib-bar-fill tier-${c.tier}" style="width:${c.pct}%"></div>
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

export function renderReadinessCard(day, selDate, protInfo, expanded = false) {
  if (day.v.sleep_score === undefined && day.v.hrv === undefined && day.v.rhr === undefined && day.v.body_battery_max === undefined) {
    return "";
  }
  const m = evaluateReadinessModel(day, selDate, protInfo);
  const s = m.strain;
  const zoneL = Math.min(92, (s.targetLow / s.scaleMax) * 100);
  const zoneW = Math.max(8, Math.min(100 - zoneL, ((s.targetHigh - s.targetLow) / s.scaleMax) * 100));
  const markL = Math.min(98, (s.curBurn / s.scaleMax) * 100);

  const radarHtml = m.radar
    ? `<div class="radar-banner ${m.radar.level}">
         <span>${m.radar.level === "major" ? "🚨" : "⚠️"} <b>${m.radar.title}:</b> ${m.radar.detail}</span>
       </div>`
    : "";

  // Build status chips including 7D Sleep Debt / Bank
  const chips = [...m.sortedVitals];
  if (m.bank7 && m.bank7.daysUsed >= 1) {
    const bh = m.bank7.bankHrs;
    const status = bh >= -0.5 ? "ok" : (bh >= -3.0 ? "warn" : "bad");
    const lbl = bh >= 0 ? "Sleep Bank" : "Sleep Debt";
    const valStr = `${bh >= 0 ? "+" : ""}${bh}h`;
    chips.push({
      key: "sleep_debt",
      label: lbl,
      valStr,
      status,
      note: `7D cumulative vs Garmin sleep need (${m.bank7.daysUsed} nights)`
    });
    const rank = { bad: 0, warn: 1, ok: 2, none: 3 };
    chips.sort((a, b) => rank[a.status] - rank[b.status]);
  }

  const vitalChipsHtml = chips.map((v) => {
    const ico = v.status === "ok" ? "✓" : (v.status === "none" ? "·" : "!");
    return `<span class="vital-chip ${v.status}" title="${v.label}: ${v.valStr} (${v.note})">${ico} ${v.label.replace("Resting ", "")} ${v.valStr.replace(" brpm", "").replace(" bpm", "")}</span>`;
  }).join("");

  return `
    <div class="brief-card clickable" id="readinessBriefCard">
      <div class="brief-head">
        <div>
          <span class="brief-title">Readiness & Vitals</span>
          ${m.readinessScore !== null ? `<span class="brief-score">${m.readinessScore}/100</span>` : ""}
        </div>
        <span class="brief-badge ${m.badgeCls}">${m.badgeText}</span>
      </div>
      ${radarHtml}
      <div class="vital-strip">${vitalChipsHtml}</div>
      <div class="strain-box">
        <div class="strain-head">
          <span>Strain Target: <b>${s.targetLow}–${s.targetHigh}</b> active kcal</span>
          <span class="strain-status">${s.curBurn} kcal · ${s.strainState}</span>
        </div>
        <div class="strain-track">
          <div class="strain-zone" style="left:${zoneL.toFixed(1)}%; width:${zoneW.toFixed(1)}%;"></div>
          <div class="strain-marker" style="left:${markL.toFixed(1)}%;"></div>
        </div>
      </div>
      ${expanded ? renderContributorsHtml(m.contributors) : ""}
      <div class="brief-expand-hint">${expanded ? "▴ Hide contributor breakdown" : "▾ Tap for contributor breakdown"}</div>
    </div>
  `;
}

/* ============================================================================
   VITALS DRILL-DOWN MODULES (#1, #4, #5, #6, #7, #20)
   ============================================================================ */
function renderFullHealthMonitor(day, selDate, protInfo) {
  const m = evaluateReadinessModel(day, selDate, protInfo);
  const rows = m.sortedVitals.map((v) => {
    const tag = v.status === "ok" ? "In Range" : (v.status === "warn" ? "Watch" : (v.status === "bad" ? "Out of Range" : "No Data"));
    return `
      <div class="vital-list-row">
        <div>
          <div class="source-name">${v.label}</div>
          <div class="source-sub">${v.note}</div>
        </div>
        <div class="all-row-right">
          <span class="all-row-val">${v.valStr}</span>
          <span class="vital-status-tag ${v.status}">${tag}</span>
        </div>
      </div>
    `;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🩺 Health Monitor & Contributors</div>
          <div class="w2-sub">Overnight biometrics vs. your 30-day normal band</div>
        </div>
        <span class="brief-badge ${m.badgeCls}">${m.readinessScore ?? "—"}/100</span>
      </div>
      ${m.radar ? `<div class="radar-banner ${m.radar.level}" style="margin-bottom:8px;"><span>${m.radar.level === "major" ? "🚨" : "⚠️"} <b>${m.radar.title}:</b> ${m.radar.detail}</span></div>` : ""}
      ${rows}
      <div style="margin-top:10px; padding-top:10px; border-top:1px solid rgba(51,65,85,0.6);">
        <div class="cat-title" style="margin-bottom:6px;">Readiness Contributors</div>
        ${renderContributorsHtml(m.contributors)}
      </div>
    </div>
  `;
}

function renderStressBalanceCard(calcDays, selDate, rangeDays) {
  const valid = calcDays.filter((w) => (w.data.v.stress_rest_hrs || 0) + (w.data.v.stress_low_hrs || 0) + (w.data.v.stress_med_hrs || 0) + (w.data.v.stress_high_hrs || 0) > 0);
  if (!valid.length) return "";

  const avg = (k) => valid.reduce((s, w) => s + Number(w.data.v[k] || 0), 0) / valid.length;
  const rH = avg("stress_rest_hrs"), lH = avg("stress_low_hrs"), mH = avg("stress_med_hrs"), hH = avg("stress_high_hrs");
  const tot = rH + lH + mH + hH;
  const restPct = tot > 0 ? Math.round((rH / tot) * 100) : 0;

  let barsHtml = "";
  if (rangeDays > 1 && valid.length >= 2) {
    const items = rangeDays === 90 ? (() => {
      const wks = [];
      for (let i = calcDays.length; i > 0; i -= 7) {
        const sl = calcDays.slice(Math.max(0, i - 7), i);
        const av = (k) => sl.reduce((s, w) => s + Number(w.data.v[k] || 0), 0) / sl.length;
        wks.unshift({ date: sl[sl.length - 1].date, lbl: formatShortDate(sl[sl.length - 1].date).replace(" ", ""), r: av("stress_rest_hrs"), l: av("stress_low_hrs"), m: av("stress_med_hrs"), h: av("stress_high_hrs") });
      }
      return wks;
    })() : calcDays.map((w) => ({
      date: w.date,
      lbl: rangeDays <= 7 ? w.weekday : String(w.dayNum),
      r: Number(w.data.v.stress_rest_hrs || 0),
      l: Number(w.data.v.stress_low_hrs || 0),
      m: Number(w.data.v.stress_med_hrs || 0),
      h: Number(w.data.v.stress_high_hrs || 0)
    }));

    const cols = items.map((it, idx) => {
      const t = it.r + it.l + it.m + it.h;
      const pR = t > 0 ? (it.r / t) * 100 : 0;
      const pL = t > 0 ? (it.l / t) * 100 : 0;
      const pM = t > 0 ? (it.m / t) * 100 : 0;
      const pH = t > 0 ? (it.h / t) * 100 : 0;
      const showLbl = items.length <= 13 ? (items.length <= 7 || idx % 3 === 0 || idx === items.length - 1) : (idx % 5 === 0 || idx === items.length - 1);
      return {
        date: it.date,
        lbl: showLbl ? it.lbl : "",
        title: `${it.date}: Rest ${it.r.toFixed(1)}h · Low ${it.l.toFixed(1)}h · Med ${it.m.toFixed(1)}h · High ${it.h.toFixed(1)}h`,
        pR, pL, pM, pH, empty: t <= 0
      };
    });

    barsHtml = `
      <div class="stacked-bar-plot ${items.length >= 20 ? "dense" : ""}">
        ${cols.map((c) => `
          <div class="stacked-col clickable" data-jump-date="${c.date}" title="${c.title}">
            ${c.empty ? `<div class="st-seg st-empty" style="height:100%"></div>` : `
              <div class="st-seg st-high" style="height:${c.pH.toFixed(1)}%"></div>
              <div class="st-seg st-med" style="height:${c.pM.toFixed(1)}%"></div>
              <div class="st-seg st-low" style="height:${c.pL.toFixed(1)}%"></div>
              <div class="st-seg st-rest" style="height:${c.pR.toFixed(1)}%"></div>
            `}
          </div>
        `).join("")}
      </div>
      <div class="bar-axis-row ${items.length >= 20 ? "dense" : ""}">
        ${cols.map((c) => `<div class="bar-day ${c.date === selDate ? "is-sel" : ""}">${c.lbl}</div>`).join("")}
      </div>
    `;
  }

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">⚖️ Stress vs. Restorative (${rangeDays}D)</div>
          <div class="w2-sub">Daily avg time in restorative vs. stress zones</div>
        </div>
        <span class="streak-pill ${restPct >= 55 ? "hot" : ""}">${restPct}% Rest</span>
      </div>
      <div class="stages-bar">
        <div class="st-rest" style="width:${(rH / tot * 100).toFixed(1)}%"></div>
        <div class="st-low" style="width:${(lH / tot * 100).toFixed(1)}%"></div>
        <div class="st-med" style="width:${(mH / tot * 100).toFixed(1)}%"></div>
        <div class="st-high" style="width:${(hH / tot * 100).toFixed(1)}%"></div>
      </div>
      <div class="stages-legend">
        <span><i class="legend-dot st-rest"></i>Rest ${rH.toFixed(1)}h</span>
        <span><i class="legend-dot st-low"></i>Low ${lH.toFixed(1)}h</span>
        <span><i class="legend-dot st-med"></i>Med ${mH.toFixed(1)}h</span>
        <span><i class="legend-dot st-high"></i>High ${hH.toFixed(1)}h</span>
      </div>
      ${barsHtml}
    </div>
  `;
}

/* Redesigned #6: Intuitive Charge (+Green Up) vs Drain (-Orange Down) */
function renderBodyBatteryCard(windowDays, calcDays, selDate, rangeDays) {
  const valid = calcDays.filter((w) => w.data.v.body_battery_charged !== undefined || w.data.v.body_battery_drained !== undefined || w.data.v.body_battery_max !== undefined);
  if (!valid.length) return "";

  const avgChg = Math.round(valid.reduce((s, w) => s + Number(w.data.v.body_battery_charged || 0), 0) / valid.length);
  const avgDrn = Math.round(valid.reduce((s, w) => s + Number(w.data.v.body_battery_drained || 0), 0) / valid.length);
  const avgPeak = Math.round(valid.reduce((s, w) => s + Number(w.data.v.body_battery_max || 0), 0) / valid.length);
  const avgNet = avgChg - avgDrn;
  const selDay = windowDays[windowDays.length - 1].data;

  let bodyHtml = "";
  let badgeText = `${avgNet >= 0 ? "+" : ""}${avgNet}/d net`;
  let badgeHot = avgNet >= 0;

  if (rangeDays === 1) {
    const chg = Number(selDay.v.body_battery_charged || 0);
    const drn = Number(selDay.v.body_battery_drained || 0);
    const hi = selDay.v.body_battery_max ?? "—";
    const lo = selDay.v.body_battery_min ?? "—";
    const net = chg - drn;
    const scale = Math.max(chg, drn, 100);
    badgeText = `Net ${net >= 0 ? "+" : ""}${net}`;
    badgeHot = net >= 0;

    bodyHtml = `
      <div class="bb-1d-bars">
        <div class="bb-1d-row">
          <span class="bb-1d-lbl">⚡ Charged</span>
          <div class="bb-1d-bar-track">
            <div class="bb-1d-bar-fill chg" style="width:${Math.min(100, (chg / scale) * 100).toFixed(1)}%"></div>
          </div>
          <span class="bb-1d-val chg">+${chg}</span>
        </div>
        <div class="bb-1d-row">
          <span class="bb-1d-lbl">🔻 Drained</span>
          <div class="bb-1d-bar-track">
            <div class="bb-1d-bar-fill drn" style="width:${Math.min(100, (drn / scale) * 100).toFixed(1)}%"></div>
          </div>
          <span class="bb-1d-val drn">-${drn}</span>
        </div>
      </div>
      <div class="line-legend">
        <span>Peak: <b>${hi}</b> · Low: <b>${lo}</b></span>
        <span>${net >= 0 ? "Recharged more than drained" : "Drained more than recharged"}</span>
      </div>
    `;
  } else {
    const src = rangeDays === 90 ? (() => {
      const wks = [];
      for (let i = windowDays.length; i > 0; i -= 7) {
        const sl = windowDays.slice(Math.max(0, i - 7), i);
        const chgs = sl.map((w) => w.data.v.body_battery_charged).filter((v) => v !== undefined && v !== null).map(Number);
        const drns = sl.map((w) => w.data.v.body_battery_drained).filter((v) => v !== undefined && v !== null).map(Number);
        wks.unshift({
          date: sl[sl.length - 1].date,
          lbl: formatShortDate(sl[sl.length - 1].date).replace(" ", ""),
          chg: chgs.length ? Math.round(chgs.reduce((a, b) => a + b, 0) / chgs.length) : null,
          drn: drns.length ? Math.round(drns.reduce((a, b) => a + b, 0) / drns.length) : null,
          isSel: sl.some((w) => w.date === selDate)
        });
      }
      return wks;
    })() : windowDays.map((w) => ({
      date: w.date,
      lbl: rangeDays <= 7 ? w.weekday : String(w.dayNum),
      chg: w.data.v.body_battery_charged !== undefined ? Number(w.data.v.body_battery_charged) : null,
      drn: w.data.v.body_battery_drained !== undefined ? Number(w.data.v.body_battery_drained) : null,
      isSel: w.date === selDate
    }));

    const maxV = Math.max(
      ...src.map((c) => Math.max(c.chg || 0, c.drn || 0)),
      70
    );
    const showNums = src.length <= 7;
    const maxPct = showNums ? 74 : 94;

    const cols = src.map((c, idx) => {
      const hUp = c.chg !== null && c.chg > 0 ? Math.max(6, (c.chg / maxV) * maxPct) : 0;
      const hDn = c.drn !== null && c.drn > 0 ? Math.max(6, (c.drn / maxV) * maxPct) : 0;
      const showLbl = src.length <= 7 ? true : (src.length <= 13 ? (idx % 3 === 0 || idx === src.length - 1) : (idx % 5 === 0 || idx === src.length - 1));
      const net = (c.chg || 0) - (c.drn || 0);
      return {
        ...c,
        hUp, hDn,
        axisLbl: showLbl ? c.lbl : "",
        title: c.chg !== null || c.drn !== null
          ? `${c.date}: Charged +${c.chg ?? 0} · Drained -${c.drn ?? 0} (Net ${net >= 0 ? "+" : ""}${net})`
          : `${c.date}: No data`
      };
    });

    bodyHtml = `
      <div class="bb-div-chart ${src.length >= 20 ? "dense" : ""}">
        <div class="bb-div-zero"></div>
        ${cols.map((c) => `
          <div class="bb-div-col clickable" data-jump-date="${c.date}" title="${c.title}">
            <div class="bb-half-up">
              ${showNums && c.chg !== null ? `<span class="bb-num-up">+${c.chg}</span>` : ""}
              ${c.hUp > 0 ? `<div class="bb-bar-up" style="height:${c.hUp.toFixed(1)}%"></div>` : ""}
            </div>
            <div class="bb-half-dn">
              ${c.hDn > 0 ? `<div class="bb-bar-dn" style="height:${c.hDn.toFixed(1)}%"></div>` : ""}
              ${showNums && c.drn !== null ? `<span class="bb-num-dn">-${c.drn}</span>` : ""}
            </div>
          </div>
        `).join("")}
      </div>
      <div class="bar-axis-row ${src.length >= 20 ? "dense" : ""}">
        ${cols.map((c) => `<div class="bar-day ${c.isSel ? "is-sel" : ""}">${c.axisLbl}</div>`).join("")}
      </div>
      <div class="line-legend">
        <span><span style="color:var(--green);">▲</span> Charged (+${avgChg}/d) · <span style="color:var(--orange);">▼</span> Drained (-${avgDrn}/d)</span>
        <span>Avg Peak: ${avgPeak}</span>
      </div>
    `;
  }

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🔋 Body Battery Charge vs. Drain</div>
          <div class="w2-sub">${rangeDays === 1 ? "Overnight recharge vs. daytime drain" : (rangeDays === 90 ? "Weekly avg recharge vs. drain" : `Daily recharge vs. drain (${rangeDays}D)`)}</div>
        </div>
        <span class="streak-pill ${badgeHot ? "hot" : ""}">${badgeText}</span>
      </div>
      ${bodyHtml}
    </div>
  `;
}

function renderTrainingVitalsOverlay(windowDays, selDate, rangeDays, overlayMetric = "hrv") {
  const srcDays = rangeDays === 1 ? getSeries(selDate, 7) : windowDays;
  const isRhr = overlayMetric === "rhr";
  const key = isRhr ? "rhr" : "hrv";
  const unit = isRhr ? "bpm" : "ms";

  const toggleHtml = `
    <div class="range-toggle">
      <button class="range-btn ${!isRhr ? "active" : ""}" data-overlay-metric="hrv">HRV</button>
      <button class="range-btn ${isRhr ? "active" : ""}" data-overlay-metric="rhr">RHR</button>
    </div>
  `;

  const loads = srcDays.map((w) => computeDailyLoad(w.data));
  const vitals = srcDays.map((w) => {
    const v = w.data.v[key];
    return v === null || v === undefined ? null : Number(v);
  });
  const numV = vitals.filter((x) => x !== null);
  const numL = loads.filter((x) => x !== null);

  if (numV.length < 2) {
    return `
      <div class="w2-card">
        <div class="w2-head">
          <div>
            <div class="w2-title">📈 Training Load vs. ${isRhr ? "Resting HR" : "HRV"}</div>
            <div class="w2-sub">Not enough ${isRhr ? "Resting HR" : "HRV"} readings in this window (need at least 2 days).</div>
          </div>
          ${toggleHtml}
        </div>
      </div>
    `;
  }

  const W = 340, H = 122, padL = 32, padR = 8, padT = 12, padB = 22;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const maxL = Math.max(...numL, 120);
  let minV = Math.min(...numV), maxV = Math.max(...numV);
  const span = maxV - minV;
  const pad = span > 0 ? span * 0.16 : 3;
  minV -= pad; maxV += pad;

  const n = srcDays.length;
  const stepX = plotW / Math.max(1, n);
  const xOf = (i) => padL + stepX * (i + 0.5);
  const yV = (v) => padT + (1 - (v - minV) / (maxV - minV)) * plotH;

  const barW = Math.max(2, Math.min(14, stepX * 0.65));
  const bars = loads.map((l, i) => {
    if (l === null || l <= 0) return "";
    const h = Math.max(2, (l / maxL) * plotH * 0.85);
    const x = xOf(i) - barW / 2;
    const y = padT + plotH - h;
    return `<rect class="clickable" data-jump-date="${srcDays[i].date}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="rgba(56,189,248,0.28)"><title>${srcDays[i].date}: Load ${Math.round(l)}</title></rect>`;
  }).join("");

  const segs = [];
  let cur = [];
  vitals.forEach((v, i) => {
    if (v !== null) cur.push(`${xOf(i).toFixed(1)},${yV(v).toFixed(1)}`);
    else if (cur.length) { segs.push(cur); cur = []; }
  });
  if (cur.length) segs.push(cur);

  const lineColor = isRhr ? "#f97316" : "#22c55e";
  const dots = vitals.map((v, i) => {
    if (v === null) return "";
    if (n >= 60 && srcDays[i].date !== selDate && i % 3 !== 0) return "";
    const isSel = srcDays[i].date === selDate;
    return `<circle class="clickable" data-jump-date="${srcDays[i].date}" cx="${xOf(i).toFixed(1)}" cy="${yV(v).toFixed(1)}" r="${isSel ? 3.8 : 2.3}" fill="${lineColor}" ${isSel ? 'stroke="#fff" stroke-width="1.2"' : ""}><title>${srcDays[i].date}: ${v} ${unit}</title></circle>`;
  }).join("");

  const xTicks = [0, Math.floor((n - 1) / 2), n - 1].map((idx) => {
    const anchor = idx === 0 ? "start" : (idx === n - 1 ? "end" : "middle");
    return `<text x="${xOf(idx).toFixed(1)}" y="${H - 4}" text-anchor="${anchor}" fill="#94a3b8" font-size="9">${formatShortDate(srcDays[idx].date)}</text>`;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">📈 Training Load vs. ${isRhr ? "Resting HR" : "HRV"}</div>
          <div class="w2-sub">${rangeDays === 1 ? "Last 7 days · " : ""}Daily exertion bars behind overnight recovery</div>
        </div>
        ${toggleHtml}
      </div>
      <svg class="line-svg" viewBox="0 0 ${W} ${H}">
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(51,65,85,0.45)" stroke-width="0.8" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(51,65,85,0.55)" stroke-width="0.8" />
        <text x="${padL - 4}" y="${padT + 4}" text-anchor="end" fill="#94a3b8" font-size="9">${Math.round(maxV)}</text>
        <text x="${padL - 4}" y="${padT + plotH + 2}" text-anchor="end" fill="#94a3b8" font-size="9">${Math.round(minV)}</text>
        ${bars}
        ${segs.map((pts) => `<polyline fill="none" stroke="${lineColor}" stroke-width="2" points="${pts.join(" ")}" />`).join("")}
        ${dots}
        ${xTicks}
      </svg>
      <div class="line-legend">
        <span><span style="color:#38bdf8;">▮</span> Exercise Load · <span style="color:${lineColor};">—</span> ${isRhr ? "Resting HR" : "HRV"} (${unit})</span>
        <span>Tap any day to jump</span>
      </div>
    </div>
  `;
}

function renderTrendWeightCard(selDate, rangeDays) {
  const catMap = getCatalogMap();
  const weightItem = catMap.manual_weight || Object.values(catMap).find((c) => c.key.includes("weight"));
  if (!weightItem) return "";

  const win = Math.max(rangeDays, 14);
  const seq = getSeries(selDate, Math.max(win, 30));
  const rawPts = [];
  seq.forEach((w, idx) => {
    const val = w.data.v[weightItem.key];
    if (val !== null && val !== undefined && !isNaN(Number(val))) {
      rawPts.push({ idx, date: w.date, val: Number(val) });
    }
  });
  if (rawPts.length < 2) return "";

  let ema = rawPts[0].val;
  let prevIdx = rawPts[0].idx;
  const trendMap = {};
  rawPts.forEach((p, i) => {
    if (i > 0) {
      const dt = Math.max(1, p.idx - prevIdx);
      const alpha = 1 - Math.exp(-dt / 7);
      ema = ema + alpha * (p.val - ema);
      prevIdx = p.idx;
    }
    trendMap[p.date] = Math.round(ema * 100) / 100;
  });

  const viewSeq = seq.slice(-win);
  const viewRaw = viewSeq.map((w) => {
    const v = w.data.v[weightItem.key];
    return v !== undefined && v !== null ? Number(v) : null;
  });
  const viewTrend = viewSeq.map((w) => trendMap[w.date] ?? null);
  const allNums = [...viewRaw, ...viewTrend].filter((x) => x !== null);
  if (allNums.length < 2) return "";

  const latestTrend = trendMap[rawPts[rawPts.length - 1].date];
  const latestRaw = rawPts[rawPts.length - 1].val;
  const weekAgoPt = [...rawPts].reverse().find((p) => (rawPts[rawPts.length - 1].idx - p.idx) >= 5);
  const weeklyRate = weekAgoPt
    ? ((latestTrend - trendMap[weekAgoPt.date]) / ((rawPts[rawPts.length - 1].idx - weekAgoPt.idx) / 7))
    : null;

  const W = 340, H = 114, padL = 36, padR = 8, padT = 10, padB = 20;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  let minV = Math.min(...allNums), maxV = Math.max(...allNums);
  const pad = Math.max((maxV - minV) * 0.18, 0.5);
  minV -= pad; maxV += pad;
  const xOf = (i) => padL + (viewSeq.length > 1 ? (i / (viewSeq.length - 1)) * plotW : plotW / 2);
  const yOf = (v) => padT + (1 - (v - minV) / (maxV - minV)) * plotH;

  const trendPts = viewTrend.map((v, i) => v !== null ? `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}` : null).filter(Boolean);
  const rawDots = viewRaw.map((v, i) => v !== null
    ? `<circle class="clickable" data-jump-date="${viewSeq[i].date}" cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="2.8" fill="rgba(148,163,184,0.65)"><title>${viewSeq[i].date}: Scale ${v} ${weightItem.unit}</title></circle>`
    : "").join("");

  const u = weightItem.unit ? ` ${weightItem.unit}` : "";
  const rateText = weeklyRate !== null ? `${weeklyRate >= 0 ? "+" : ""}${weeklyRate.toFixed(2)}${u}/wk` : "Building trend";

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">⚖️ Trend Weight vs. Scale Weight</div>
          <div class="w2-sub">Trend: <b>${latestTrend.toFixed(1)}${u}</b> · Scale: ${latestRaw.toFixed(1)}${u}</div>
        </div>
        <span class="streak-pill period">${rateText}</span>
      </div>
      <svg class="line-svg" viewBox="0 0 ${W} ${H}">
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(51,65,85,0.45)" stroke-width="0.8" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(51,65,85,0.5)" stroke-width="0.8" />
        <text x="${padL - 4}" y="${padT + 4}" text-anchor="end" fill="#94a3b8" font-size="9">${maxV.toFixed(1)}</text>
        <text x="${padL - 4}" y="${padT + plotH + 2}" text-anchor="end" fill="#94a3b8" font-size="9">${minV.toFixed(1)}</text>
        ${rawDots}
        <polyline fill="none" stroke="#38bdf8" stroke-width="2.2" points="${trendPts.join(" ")}" />
        <text x="${padL}" y="${H - 4}" text-anchor="start" fill="#94a3b8" font-size="9">${formatShortDate(viewSeq[0].date)}</text>
        <text x="${W - padR}" y="${H - 4}" text-anchor="end" fill="#94a3b8" font-size="9">${formatShortDate(viewSeq[viewSeq.length - 1].date)}</text>
      </svg>
      <div class="line-legend">
        <span><span style="color:#94a3b8;">●</span> Scale weigh-ins · <span style="color:#38bdf8;">—</span> Smoothed Trend Weight</span>
      </div>
    </div>
  `;
}

export function renderVitalsModules(windowDays, calcDays, selDate, rangeDays, protInfo, overlayMetric = "hrv") {
  const selDay = windowDays[windowDays.length - 1].data;
  return [
    renderFullHealthMonitor(selDay, selDate, protInfo),
    renderTrendWeightCard(selDate, rangeDays),
    renderTrainingVitalsOverlay(windowDays, selDate, rangeDays, overlayMetric),
    renderBodyBatteryCard(windowDays, calcDays, selDate, rangeDays),
    renderStressBalanceCard(calcDays, selDate, rangeDays)
  ].filter(Boolean).join("");
}

/* ============================================================================
   SLEEP DRILL-DOWN MODULES (#16, #17, #18, #19)
   ============================================================================ */
function renderSleepDebtCard(selDate, rangeDays) {
  const win = rangeDays >= 30 ? 14 : 7;
  const b7 = computeSleepBank(selDate, 7);
  const b14 = computeSleepBank(selDate, 14);
  const active = win === 14 ? b14 : b7;
  if (!active.daysUsed) return "";

  const v = active.bankHrs;
  const tier = v >= 1.0 ? "gold" : (v >= -0.5 ? "green" : (v >= -3.0 ? "yellow" : "red"));
  const badge = v >= 0 ? `+${v}h banked` : `${v}h debt`;

  const zeroPct = 66.7;
  const clamped = Math.max(-8, Math.min(4, v));
  const leftPct = clamped < 0 ? zeroPct + (clamped / 8) * zeroPct : zeroPct;
  const widthPct = clamped < 0 ? (Math.abs(clamped) / 8) * zeroPct : (clamped / 4) * (100 - zeroPct);

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">💤 Sleep Debt / Bank (${win}D)</div>
          <div class="w2-sub">Cumulative vs. Garmin daily sleep need</div>
        </div>
        <span class="streak-pill ${v >= 0 ? "hot" : ""}">${badge}</span>
      </div>
      <div class="debt-track">
        <div class="debt-zero" style="left:${zeroPct}%"></div>
        <div class="debt-fill tier-${tier}" style="left:${leftPct.toFixed(1)}%; width:${Math.max(2, widthPct).toFixed(1)}%;"></div>
      </div>
      <div class="debt-labels">
        <span>-8h debt</span>
        <span>0h balanced</span>
        <span>+4h banked</span>
      </div>
      <div class="line-legend">
        <span>7D: <b>${b7.bankHrs >= 0 ? "+" : ""}${b7.bankHrs}h</b> (${b7.daysUsed}d) · 14D: <b>${b14.bankHrs >= 0 ? "+" : ""}${b14.bankHrs}h</b> (${b14.daysUsed}d)</span>
      </div>
    </div>
  `;
}

function renderSleepConsistencyCard(windowDays, selDate, rangeDays) {
  // Show last 7 nights on 1D/7D, last 30 nights on 30D/90D
  const src = rangeDays <= 7
    ? getSeries(selDate, 7)
    : (rangeDays === 90 ? windowDays.slice(-30) : windowDays);

  const nights = src.map((w) => {
    const bh = w.data.meta.bedtime_hour;
    const wh = w.data.meta.wake_hour;
    if (bh === undefined || wh === undefined) {
      return { date: w.date, lbl: src.length <= 7 ? w.weekday : String(w.dayNum), has: false };
    }
    const bedN = bh < 14 ? bh + 24 : bh;
    let wakeN = wh < 16 ? wh + 24 : wh;
    if (wakeN <= bedN) wakeN += 24;
    return { date: w.date, lbl: src.length <= 7 ? w.weekday : String(w.dayNum), has: true, bedN, wakeN, bh, wh };
  });

  const valid = nights.filter((n) => n.has);
  if (valid.length < 2) {
    return `
      <div class="w2-card">
        <div class="w2-head">
          <div>
            <div class="w2-title">🕒 Bedtime & Wake Consistency</div>
            <div class="w2-sub">Tap <b>Sync with GitHub</b> on the Log tab to pull bedtime & wake timestamps from your latest dashboard_data.json.</div>
          </div>
        </div>
      </div>
    `;
  }

  const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const sd = (arr) => {
    const m = mean(arr);
    return Math.sqrt(arr.reduce((s, x) => s + (x - m) ** 2, 0) / arr.length);
  };

  const avgBed = mean(valid.map((n) => n.bedN));
  const avgWake = mean(valid.map((n) => n.wakeN));
  const sdMins = ((sd(valid.map((n) => n.bedN)) + sd(valid.map((n) => n.wakeN))) / 2) * 60;
  const consistency = Math.max(0, Math.min(100, Math.round(100 - sdMins * 0.6)));
  const cTier = consistency >= 80 ? "hot" : "";

  const W = 340, H = 132, padL = 34, padR = 8, padT = 10, padB = 20;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const minH = Math.floor(Math.min(...valid.map((n) => n.bedN), 22) - 0.5);
  const maxH = Math.ceil(Math.max(...valid.map((n) => n.wakeN), 32) + 0.5);
  const yOf = (h) => padT + ((h - minH) / Math.max(1, maxH - minH)) * plotH;
  const stepX = plotW / Math.max(1, nights.length);
  const barW = Math.max(3, Math.min(16, stepX * 0.62));

  const ticks = [];
  for (let h = Math.ceil(minH / 2) * 2; h <= maxH; h += 2) {
    ticks.push(`<line x1="${padL}" y1="${yOf(h).toFixed(1)}" x2="${W - padR}" y2="${yOf(h).toFixed(1)}" stroke="rgba(51,65,85,0.4)" stroke-width="0.7" />
      <text x="${padL - 4}" y="${(yOf(h) + 3).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="8.5">${fmtClockShort(h)}</text>`);
  }

  const bars = nights.map((n, i) => {
    if (!n.has) return "";
    const x = padL + stepX * (i + 0.5) - barW / 2;
    const y1 = yOf(n.bedN), y2 = yOf(n.wakeN);
    const isSel = n.date === selDate;
    const dev = Math.abs(n.bedN - avgBed) + Math.abs(n.wakeN - avgWake);
    const fill = dev <= 1.2 ? "#22c55e" : (dev <= 2.4 ? "#38bdf8" : "#f97316");
    return `<rect class="clickable" data-jump-date="${n.date}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(4, y2 - y1).toFixed(1)}" rx="3" fill="${fill}" ${isSel ? 'stroke="#fff" stroke-width="1.3"' : ""}>
      <title>${n.date}: ${fmtClock(n.bh)} → ${fmtClock(n.wh)}</title>
    </rect>`;
  }).join("");

  const xLabels = nights.map((n, i) => {
    if (nights.length > 7 && i % 5 !== 0 && i !== nights.length - 1) return "";
    const x = padL + stepX * (i + 0.5);
    return `<text x="${x.toFixed(1)}" y="${H - 4}" text-anchor="middle" fill="${n.date === selDate ? "#38bdf8" : "#94a3b8"}" font-size="8.5">${n.lbl}</text>`;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🕒 Bedtime & Wake Consistency</div>
          <div class="w2-sub">Avg ${fmtClock(avgBed)} → ${fmtClock(avgWake)} (±${Math.round(sdMins)}m)</div>
        </div>
        <span class="streak-pill ${cTier}">${consistency}%</span>
      </div>
      <svg class="line-svg" viewBox="0 0 ${W} ${H}">
        ${ticks.join("")}
        <line x1="${padL}" y1="${yOf(avgBed).toFixed(1)}" x2="${W - padR}" y2="${yOf(avgBed).toFixed(1)}" stroke="rgba(250,204,21,0.45)" stroke-dasharray="3 3" stroke-width="1" />
        <line x1="${padL}" y1="${yOf(avgWake).toFixed(1)}" x2="${W - padR}" y2="${yOf(avgWake).toFixed(1)}" stroke="rgba(250,204,21,0.45)" stroke-dasharray="3 3" stroke-width="1" />
        ${bars}
        ${xLabels}
      </svg>
      <div class="line-legend">
        <span><span style="color:#22c55e;">▮</span> Consistent · <span style="color:#f97316;">▮</span> Shifted · <span style="color:#facc15;">--</span> Avg window</span>
        <span>${nights.length} nights</span>
      </div>
    </div>
  `;
}

function renderSleepStagesAndEfficiency(calcDays, selDate, rangeDays) {
  const sleepDays = calcDays.map((w) => w.data).filter((d) => d.v.sleep_hours > 0);
  if (!sleepDays.length) return "";
  const n = sleepDays.length;
  const deep = sleepDays.reduce((s, d) => s + (d.v.deep_hours || 0), 0) / n;
  const rem = sleepDays.reduce((s, d) => s + (d.v.rem_hours || 0), 0) / n;
  const light = sleepDays.reduce((s, d) => s + (d.v.light_hours || 0), 0) / n;
  const awake = sleepDays.reduce((s, d) => s + (d.v.awake_hours || 0), 0) / n;
  const asleepTot = deep + rem + light;
  const bedTot = asleepTot + awake;
  if (bedTot <= 0) return "";

  const effVals = sleepDays.map((d) => d.v.sleep_efficiency).filter((x) => x !== undefined && x !== null);
  const eff = effVals.length
    ? Math.round((effVals.reduce((a, b) => a + b, 0) / effVals.length) * 10) / 10
    : Math.round((asleepTot / bedTot) * 1000) / 10;

  const awakeCounts = sleepDays.map((d) => d.v.sleep_awake_count).filter((x) => x !== undefined && x !== null);
  const avgAwakeCnt = awakeCounts.length
    ? Math.round((awakeCounts.reduce((a, b) => a + b, 0) / awakeCounts.length) * 10) / 10
    : null;

  const deepP = asleepTot > 0 ? Math.round((deep / asleepTot) * 100) : 0;
  const remP = asleepTot > 0 ? Math.round((rem / asleepTot) * 100) : 0;
  const lightP = asleepTot > 0 ? Math.max(0, 100 - deepP - remP) : 0;

  const stageTargetRow = (label, hrs, pct, optLow, optHigh, colorCls) => {
    const inZone = pct >= optLow && pct <= optHigh;
    const status = inZone ? "Optimal" : (pct < optLow ? "Low" : "High");
    return `
      <div class="stage-target-row">
        <div class="contrib-top">
          <span><i class="legend-dot ${colorCls}"></i><b>${label}</b> ${hrs.toFixed(1)}h (${pct}%)</span>
          <span class="source-sub">${status} · Ideal ${optLow}–${optHigh}%</span>
        </div>
        <div class="stage-t-track">
          <div class="stage-t-opt" style="left:${optLow}%; width:${optHigh - optLow}%;"></div>
          <div class="stage-t-fill ${colorCls}" style="width:${Math.min(100, pct)}%;"></div>
        </div>
      </div>
    `;
  };

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🌙 Sleep Architecture & Efficiency</div>
          <div class="w2-sub">${rangeDays === 1 ? formatShortDate(selDate) : `${rangeDays}D avg`} · Awake ${awake.toFixed(1)}h${avgAwakeCnt !== null ? ` · ${avgAwakeCnt} awakenings` : ""}</div>
        </div>
        <span class="streak-pill ${eff >= 88 ? "hot" : ""}">${eff}% Eff.</span>
      </div>
      <div class="stages-bar">
        <div class="stage-deep" style="width:${(deep / bedTot * 100).toFixed(1)}%"></div>
        <div class="stage-rem" style="width:${(rem / bedTot * 100).toFixed(1)}%"></div>
        <div class="stage-light" style="width:${(light / bedTot * 100).toFixed(1)}%"></div>
        <div class="stage-awake" style="width:${(awake / bedTot * 100).toFixed(1)}%"></div>
      </div>
      <div class="stage-targets-grid">
        ${stageTargetRow("Deep", deep, deepP, 15, 25, "stage-deep")}
        ${stageTargetRow("REM", rem, remP, 20, 25, "stage-rem")}
        ${stageTargetRow("Light", light, lightP, 45, 55, "stage-light")}
      </div>
    </div>
  `;
}

export function renderSleepModules(windowDays, calcDays, selDate, rangeDays) {
  return [
    renderSleepDebtCard(selDate, rangeDays),
    renderSleepConsistencyCard(windowDays, selDate, rangeDays),
    renderSleepStagesAndEfficiency(calcDays, selDate, rangeDays)
  ].filter(Boolean).join("");
}

/* ============================================================================
   ACTIVITY DRILL-DOWN MODULES (#11 Weekly/Monthly/Quarterly, #10 Bubbles, #8/#9 Bottom)
   ============================================================================ */
function renderIntensityTargetBar(selDate, rangeDays) {
  const catMap = getCatalogMap();
  const intItem = catMap.intensity_mins;
  const dailyG = intItem ? (getEffectiveGoalObj(intItem, getMergedDay(selDate)).value || 30) : 30;
  const weeklyTarget = Math.max(150, Math.round(dailyG * 5));

  let title = "⚡ Weekly Intensity Minutes";
  let periodSub = "";
  let target = weeklyTarget;
  let daysToSum = [];

  if (rangeDays <= 7) {
    const [y, m, d] = selDate.split("-").map(Number);
    const dowMon = (new Date(y, m - 1, d).getDay() + 6) % 7;
    const monDate = shiftDate(selDate, -dowMon);
    periodSub = `Week of ${formatShortDate(monDate)}`;
    for (let i = 0; i < 7; i++) daysToSum.push(getMergedDay(shiftDate(monDate, i)));
  } else if (rangeDays === 30) {
    title = "⚡ Monthly Intensity Minutes";
    periodSub = `Last 30 days`;
    target = Math.round((weeklyTarget * (30 / 7)) / 10) * 10;
    daysToSum = getSeries(selDate, 30).map((w) => w.data);
  } else {
    title = "⚡ Quarterly Intensity Minutes";
    periodSub = `Last 90 days`;
    target = Math.round((weeklyTarget * (90 / 7)) / 10) * 10;
    daysToSum = getSeries(selDate, 90).map((w) => w.data);
  }

  let modSum = 0, vigSum = 0, totSum = 0;
  daysToSum.forEach((day) => {
    modSum += Number(day.v.moderate_mins || 0);
    vigSum += Number(day.v.vigorous_mins || 0);
    totSum += Number(day.v.intensity_mins || 0);
  });

  const pct = Math.min(100, Math.round((totSum / Math.max(1, target)) * 100));
  const tier = totSum >= target * 1.5 ? "gold" : (totSum >= target ? "green" : (totSum >= target * 0.6 ? "yellow" : "red"));
  const periodWord = rangeDays <= 7 ? "weekly" : (rangeDays === 30 ? "monthly" : "quarterly");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">${title}</div>
          <div class="w2-sub">${periodSub} · ${modSum}m mod + ${vigSum}m vig (×2)</div>
        </div>
        <span class="streak-pill ${totSum >= target ? "hot" : ""}">${totSum.toLocaleString()} / ${target.toLocaleString()}m</span>
      </div>
      <div class="wk-target-bar">
        <div class="wk-target-fill tier-${tier}" style="width:${pct}%;"></div>
      </div>
      <div class="line-legend">
        <span>${pct}% of ${periodWord} target${totSum >= target ? " ✓" : ` · ${(target - totSum).toLocaleString()}m to go`}</span>
        <span>Gold at ${Math.round(target * 1.5).toLocaleString()}m</span>
      </div>
    </div>
  `;
}

function renderActivityPathOrPMC(selDate, rangeDays, loadMode = "auto") {
  const showPMC = loadMode === "pmc" || (loadMode === "auto" && rangeDays === 90);
  const histDays = getSeries(selDate, 120);
  const rawLoads = histDays.map((w) => computeDailyLoad(w.data));
  const validLoads = rawLoads.filter((x) => x !== null);
  if (validLoads.length < 7) return "";

  const seed = validLoads.slice(0, 7).reduce((a, b) => a + b, 0) / Math.min(7, validLoads.length);
  let ctl42 = seed, atl7 = seed, chr28 = seed, path10 = seed;
  const series = histDays.map((w, i) => {
    const l = rawLoads[i] !== null ? rawLoads[i] : 0;
    ctl42 += (l - ctl42) / 42;
    atl7 += (l - atl7) / 7;
    chr28 += (l - chr28) / 28;
    path10 += (l - path10) / 10;
    return {
      date: w.date, load: l,
      ctl: ctl42, atl: atl7, tsb: ctl42 - atl7,
      chr: chr28, path: path10,
      bandLow: Math.max(12, chr28 * 0.78),
      bandHigh: Math.max(30, chr28 * 1.25)
    };
  });

  const viewLen = showPMC ? Math.min(90, series.length) : Math.min(rangeDays === 1 ? 14 : (rangeDays === 7 ? 14 : 30), series.length);
  const view = series.slice(-viewLen);
  const cur = view[view.length - 1];

  const toggleHtml = `
    <div class="range-toggle">
      <button class="range-btn ${!showPMC ? "active" : ""}" data-load-mode="path">Path</button>
      <button class="range-btn ${showPMC ? "active" : ""}" data-load-mode="pmc">PMC</button>
    </div>
  `;

  const W = 340, H = 122, padL = 30, padR = 10, padT = 12, padB = 20;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const xOf = (i) => padL + (view.length > 1 ? (i / (view.length - 1)) * plotW : plotW / 2);

  if (!showPMC) {
    const ratio = cur.chr > 0 ? cur.path / cur.chr : 1;
    let status = "Maintaining", badgeCls = "steady";
    if (ratio < 0.78) { status = "Detraining / Rest"; badgeCls = "recover"; }
    else if (ratio <= 1.05) { status = "Maintaining"; badgeCls = "steady"; }
    else if (ratio <= 1.25) { status = "Building (Sweet Spot)"; badgeCls = "push"; }
    else { status = "Overreaching"; badgeCls = "recover"; }

    const allY = view.flatMap((p) => [p.bandLow, p.bandHigh, p.path]);
    const minY = Math.max(0, Math.min(...allY) * 0.82);
    const maxY = Math.max(...allY) * 1.12 + 5;
    const yOf = (v) => padT + (1 - (v - minY) / Math.max(1, maxY - minY)) * plotH;

    const topPts = view.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.bandHigh).toFixed(1)}`);
    const botPts = [...view].reverse().map((p, ri) => `${xOf(view.length - 1 - ri).toFixed(1)},${yOf(p.bandLow).toFixed(1)}`);
    const polyPts = [...topPts, ...botPts].join(" ");
    const pathPts = view.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.path).toFixed(1)}`).join(" ");
    const dotColor = ratio > 1.25 ? "#f97316" : (ratio < 0.78 ? "#38bdf8" : "#22c55e");

    return `
      <div class="w2-card">
        <div class="w2-head">
          <div>
            <div class="w2-title">🛤️ Activity Path</div>
            <div class="w2-sub"><span class="brief-badge ${badgeCls}" style="font-size:10px;padding:2px 7px;">${status}</span></div>
          </div>
          ${toggleHtml}
        </div>
        <svg class="line-svg" viewBox="0 0 ${W} ${H}">
          <polygon points="${polyPts}" fill="rgba(34,197,94,0.18)" stroke="rgba(34,197,94,0.35)" stroke-width="0.8" />
          <polyline fill="none" stroke="#f8fafc" stroke-width="2.2" points="${pathPts}" />
          <circle cx="${xOf(view.length - 1).toFixed(1)}" cy="${yOf(cur.path).toFixed(1)}" r="4.5" fill="${dotColor}" stroke="#fff" stroke-width="1.5" />
          <text x="${padL}" y="${H - 4}" text-anchor="start" fill="#94a3b8" font-size="9">${formatShortDate(view[0].date)}</text>
          <text x="${W - padR}" y="${H - 4}" text-anchor="end" fill="#94a3b8" font-size="9">${formatShortDate(cur.date)}</text>
        </svg>
        <div class="line-legend">
          <span><span style="color:#22c55e;">■</span> Safe fitness ribbon · <span style="color:#f8fafc;">—</span> Your 10D path</span>
          <span>Load index: ${Math.round(cur.path)} (norm ${Math.round(cur.chr)})</span>
        </div>
      </div>
    `;
  }

  const form = Math.round(cur.tsb);
  let formLabel = "Optimal";
  if (form > 15) formLabel = "Fresh / Peaking";
  else if (form < -25) formLabel = "High Fatigue";
  else if (form < -10) formLabel = "Productive Load";

  const allY = view.flatMap((p) => [p.ctl, p.atl, p.tsb]);
  const minY = Math.min(...allY, -10) - 5;
  const maxY = Math.max(...allY, 40) + 5;
  const yOf = (v) => padT + (1 - (v - minY) / Math.max(1, maxY - minY)) * plotH;

  const ctlPts = view.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.ctl).toFixed(1)}`).join(" ");
  const atlPts = view.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.atl).toFixed(1)}`).join(" ");
  const tsbPts = view.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.tsb).toFixed(1)}`).join(" ");
  const zeroY = yOf(0).toFixed(1);

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">📉 Fitness, Fatigue & Form (PMC)</div>
          <div class="w2-sub">Fitness ${Math.round(cur.ctl)} · Fatigue ${Math.round(cur.atl)} · Form ${form >= 0 ? "+" : ""}${form} (${formLabel})</div>
        </div>
        ${toggleHtml}
      </div>
      <svg class="line-svg" viewBox="0 0 ${W} ${H}">
        <line x1="${padL}" y1="${zeroY}" x2="${W - padR}" y2="${zeroY}" stroke="rgba(148,163,184,0.35)" stroke-dasharray="3 3" stroke-width="0.9" />
        <text x="${padL - 4}" y="${padT + 4}" text-anchor="end" fill="#94a3b8" font-size="9">${Math.round(maxY)}</text>
        <text x="${padL - 4}" y="${(Number(zeroY) + 3).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="9">0</text>
        <text x="${padL - 4}" y="${padT + plotH + 2}" text-anchor="end" fill="#94a3b8" font-size="9">${Math.round(minY)}</text>
        <polyline fill="none" stroke="#38bdf8" stroke-width="2" points="${ctlPts}" />
        <polyline fill="none" stroke="#f97316" stroke-width="1.6" points="${atlPts}" />
        <polyline fill="none" stroke="#22c55e" stroke-width="1.5" stroke-dasharray="3 2" points="${tsbPts}" />
        <text x="${padL}" y="${H - 4}" text-anchor="start" fill="#94a3b8" font-size="9">${formatShortDate(view[0].date)}</text>
        <text x="${W - padR}" y="${H - 4}" text-anchor="end" fill="#94a3b8" font-size="9">${formatShortDate(cur.date)}</text>
      </svg>
      <div class="line-legend">
        <span><span style="color:#38bdf8;">—</span> Fitness (42D) · <span style="color:#f97316;">—</span> Fatigue (7D) · <span style="color:#22c55e;">--</span> Form</span>
      </div>
    </div>
  `;
}

function classifySport(act) {
  const txt = `${act.name || ""} ${act.type || ""}`.toLowerCase();
  if (/snowboard/.test(txt)) return { label: "Snowboard", emoji: "🏂" };
  if (/ski|snow|tour/.test(txt)) return { label: "Ski", emoji: "⛷️" };
  if (/climb|boulder/.test(txt)) return { label: "Climb", emoji: "🧗" };
  if (/bike|bik|cycl|mtb/.test(txt)) return { label: "Bike", emoji: "🚵" };
  if (/run|jog|trail/.test(txt)) return { label: "Run", emoji: "🏃" };
  if (/hike|walk|trek/.test(txt)) return { label: "Hike", emoji: "🥾" };
  if (/pickle|tennis|squash|racquet|ping/.test(txt)) return { label: "Racket", emoji: "🏓" };
  if (/kayak|paddle|canoe|row|sup/.test(txt)) return { label: "Paddle", emoji: "🛶" };
  if (/swim/.test(txt)) return { label: "Swim", emoji: "🏊" };
  if (/stretch|yoga|mobility|pilates/.test(txt)) return { label: "Mobility", emoji: "🧘" };
  if (/strength|weight|gym|core|hiit|cardio/.test(txt)) return { label: "Strength", emoji: "🏋️" };
  return { label: "Workout", emoji: "🏅" };
}

function renderBubbleTrainingLog(selDate, rangeDays) {
  if (rangeDays === 1) {
    const day = getMergedDay(selDate);
    const list = day.activities || [];
    if (!list.length) {
      return `<div class="w2-card"><div class="w2-title">🏅 Workouts · ${formatShortDate(selDate)}</div><div class="empty-hint" style="margin-top:4px;">No workouts recorded on this day.</div></div>`;
    }
    return `
      <div class="w2-card">
        <div class="w2-title" style="margin-bottom:6px;">🏅 Workouts · ${formatShortDate(selDate)}</div>
        ${list.map((a) => {
          const sp = classifySport(a);
          const rightBits = [];
          if (a.duration_min) rightBits.push(`${Math.round(a.duration_min)} min`);
          if (a.distance_km) rightBits.push(`${a.distance_km} km`);
          const subBits = [sp.label];
          if (a.elev_m) subBits.push(`↗ ${a.elev_m}m`);
          if (a.calories) subBits.push(`${a.calories} kcal`);
          if (a.avg_hr) subBits.push(`${a.avg_hr} bpm`);
          return `
            <div class="workout-item">
              <div>
                <div class="workout-name">${sp.emoji} ${a.name}</div>
                <div class="workout-sub">${subBits.join(" · ")}</div>
              </div>
              <div class="workout-stats">${rightBits.join(" · ") || "Logged"}</div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  const numWeeks = rangeDays <= 7 ? 2 : (rangeDays <= 30 ? 5 : 8);
  const [y, m, d] = selDate.split("-").map(Number);
  const dowMon = (new Date(y, m - 1, d).getDay() + 6) % 7;
  const thisMon = shiftDate(selDate, -dowMon);

  const usedSports = new Map();
  const weekRows = [];

  for (let w = 0; w < numWeeks; w++) {
    const wkMon = shiftDate(thisMon, -w * 7);
    let wkMins = 0, wkCount = 0;
    const cells = [];

    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
      const ds = shiftDate(wkMon, dayIdx);
      const day = getMergedDay(ds);
      const acts = day.activities || [];
      const dayMins = acts.reduce((acc, a) => acc + Number(a.duration_min || 30), 0);
      wkMins += dayMins;
      wkCount += acts.length;

      if (acts.length > 0) {
        const primary = [...acts].sort((a, b) => (b.duration_min || 0) - (a.duration_min || 0))[0];
        const sp = classifySport(primary);
        usedSports.set(sp.label, sp.emoji);
        const fontPx = Math.max(15, Math.min(22, Math.round(13 + Math.sqrt(dayMins) * 0.9)));
        const tip = `${ds}: ${acts.map((a) => `${a.name}${a.duration_min ? ` (${Math.round(a.duration_min)}m)` : ""}`).join(", ")}`;
        const multiHtml = acts.length > 1 ? `<span class="activity-multi-badge">+${acts.length - 1}</span>` : "";
        cells.push(`
          <div class="bubble-cell clickable ${ds === selDate ? "is-sel" : ""}" data-jump-date="${ds}" title="${tip}">
            <span class="activity-emoji" style="font-size:${fontPx}px;">${sp.emoji}</span>
            ${multiHtml}
          </div>
        `);
      } else {
        cells.push(`<div class="bubble-cell clickable ${ds === selDate ? "is-sel" : ""}" data-jump-date="${ds}" title="${ds}: Rest / no workout"><span class="bubble-empty"></span></div>`);
      }
    }

    const hrs = Math.floor(wkMins / 60);
    const rem = Math.round(wkMins % 60);
    const totStr = wkMins > 0 ? (hrs > 0 ? `${hrs}h${rem > 0 ? ` ${rem}m` : ""}` : `${rem}m`) : "—";
    weekRows.push(`
      <div class="bubble-row">
        <div class="bubble-wk-lbl">${formatShortDate(wkMon).replace(" ", "")}</div>
        ${cells.join("")}
        <div class="bubble-wk-tot" title="${wkCount} workouts">${totStr}</div>
      </div>
    `);
  }

  const legend = Array.from(usedSports.entries())
    .map(([lbl, emo]) => `<span>${emo} ${lbl}</span>`)
    .join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🗓️ Weekly Training Log</div>
          <div class="w2-sub">Icon size = duration · Tap any day to jump</div>
        </div>
        <span class="source-sub">${numWeeks}w</span>
      </div>
      <div class="bubble-row bubble-head">
        <div class="bubble-wk-lbl">Wk</div>
        <span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>
        <div class="bubble-wk-tot">Total</div>
      </div>
      ${weekRows.join("")}
      ${legend ? `<div class="stages-legend" style="margin-top:8px;">${legend}</div>` : `<div class="empty-hint" style="margin-top:6px;">No Garmin workouts logged in this window.</div>`}
    </div>
  `;
}

export function renderActivityTopModules(windowDays, calcDays, selDate, rangeDays) {
  return [
    renderIntensityTargetBar(selDate, rangeDays),
    renderBubbleTrainingLog(selDate, rangeDays)
  ].filter(Boolean).join("");
}

export function renderActivityBottomModules(selDate, rangeDays, loadMode = "auto") {
  return renderActivityPathOrPMC(selDate, rangeDays, loadMode);
}

export function renderActivityModules(windowDays, calcDays, selDate, rangeDays, loadMode = "auto") {
  return renderActivityTopModules(windowDays, calcDays, selDate, rangeDays) + renderActivityBottomModules(selDate, rangeDays, loadMode);
}
let _inStrainProvider = false;
registerStrainProvider((dayObj) => {
  if (_inStrainProvider || !dayObj || !dayObj.date) return null;
  _inStrainProvider = true;
  try {
    const prot = isDateProtected(dayObj.date);
    const m = evaluateReadinessModel(dayObj, dayObj.date, prot);
    if (m && m.strain && m.strain.targetLow > 0 && m.strain.targetHigh > 0) {
      return { low: m.strain.targetLow, high: m.strain.targetHigh, mode: m.mode, score: m.readinessScore };
    }
    return null;
  } finally {
    _inStrainProvider = false;
  }
});
