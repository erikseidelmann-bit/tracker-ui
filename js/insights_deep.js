import {
  state, localDateStr, formatShortDate, getCatalog, getMergedDay,
  addExperiment, archiveExperiment, deleteExperiment
} from "./state.js";

function fmtNum(v, unit = "") {
  if (v === null || v === undefined || isNaN(Number(v))) return "—";
  const n = Number(v);
  if (unit === "" && Math.abs(n) >= 1000) return Math.round(n).toLocaleString();
  const s = Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
  if (["h", "m", "%", "°C", "/10", "L", "g"].includes(unit)) return `${s}${unit}`;
  return `${s}${unit ? " " + unit : ""}`;
}

function fmtClock(h) {
  const norm = ((Number(h) % 24) + 24) % 24;
  const hh = Math.floor(norm);
  const mm = Math.round((norm - hh) * 60);
  const ap = hh >= 12 ? "p" : "a";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm === 60 ? 0 : mm).padStart(2, "0")}${ap}`;
}

export function statusBadgeHtml(st) {
  if (!st || st.state === "ready") return "";
  const cls = st.state === "warming_up" ? "warm" : "early";
  return `<span class="data-warn-pill ${cls}" title="${st.note || ""}">${st.badge || "⚠️ Early Data"}</span>`;
}

function warmingBlockHtml(title, sub, st) {
  const pct = st && st.min > 0 ? Math.min(100, Math.round((st.n / st.min) * 100)) : 0;
  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">${title}</div>
          <div class="w2-sub">${sub}</div>
        </div>
        ${statusBadgeHtml(st)}
      </div>
      <div class="wk-target-bar"><div class="wk-target-fill tier-yellow" style="width:${pct}%"></div></div>
      <div class="line-legend"><span>${st ? st.note : "Collecting baseline data..."}</span><span>${st ? `${st.n}/${st.min} ${st.unit}` : ""}</span></div>
    </div>
  `;
}

/* ============================================================================
   #1 CONFOUNDER-STRIPPING PARTIAL DRIVERS
   ============================================================================ */
export function renderPartialDriversCard(ins, selectedOutcome) {
  const mv = ins.multivariate || {};
  const keys = Object.keys(mv);
  if (!keys.length) return "";
  const ok = mv[selectedOutcome] ? selectedOutcome : keys[0];
  const m = mv[ok];

  const opts = keys.map((k) => `<option value="${k}" ${k === ok ? "selected" : ""}>${mv[k].label}</option>`).join("");
  if (m.data_status && m.data_status.state === "warming_up") {
    return warmingBlockHtml(`🧼 Independent ${m.label} Drivers`, "Multivariate Ridge model controlling for confounders", m.data_status);
  }

  const maxB = Math.max(...(m.drivers || []).map((d) => Math.abs(d.beta_std)), 0.15);
  const rows = (m.drivers || []).map((d) => {
    const w = Math.min(100, Math.round((Math.abs(d.beta_std) / maxB) * 100));
    const cls = d.favorable ? "tier-green" : "tier-yellow";
    return `
      <div class="contrib-row">
        <div class="contrib-top">
          <span><b>${d.label}</b> · ${d.effect_text}</span>
          <span class="source-sub">${d.independent ? "Independent ✓" : "Mild"} · β=${d.beta_std >= 0 ? "+" : ""}${d.beta_std}</span>
        </div>
        <div class="contrib-bar-bg"><div class="contrib-bar-fill ${cls}" style="width:${w}%"></div></div>
      </div>
    `;
  }).join("");

  const confHtml = (m.confounded || []).length
    ? `<div class="ins-conf-box">
         <div class="source-name" style="font-size:11.5px; margin-bottom:4px;">🎭 Confounders Stripped Out</div>
         ${m.confounded.map((c) => `<div class="source-sub">• <b>${c.label}:</b> ${c.note}</div>`).join("")}
       </div>`
    : "";

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🧼 Confounder-Stripped Drivers ${statusBadgeHtml(m.data_status)}</div>
          <div class="w2-sub">Effect of each factor holding all other habits constant · CV R² = ${Math.round((m.cv_r2 || 0) * 100)}%</div>
        </div>
        <select class="layout-select" id="mvOutcomeSel" style="width:auto;">${opts}</select>
      </div>
      <div class="contrib-list" style="margin-top:4px;">${rows || `<div class="empty-hint">No strong independent drivers yet.</div>`}</div>
      ${confHtml}
    </div>
  `;
}

/* ============================================================================
   #3 PAIRWISE SYNERGY & COMPOUNDING DETECTOR
   ============================================================================ */
export function renderSynergiesCard(ins) {
  const syn = ins.synergies;
  if (!syn) return "";
  if (syn.data_status && syn.data_status.state === "warming_up") {
    return warmingBlockHtml("💥 Compounding Synergies", "Tests non-additive 2-factor combinations (e.g. Alcohol × Late Bedtime)", syn.data_status);
  }
  if (!syn.items || !syn.items.length) {
    return `
      <div class="w2-card">
        <div class="w2-head">
          <div>
            <div class="w2-title">💥 Compounding Synergies ${statusBadgeHtml(syn.data_status)}</div>
            <div class="w2-sub">No multiplicative 2-factor interactions have crossed significance yet — habits currently act additively.</div>
          </div>
        </div>
      </div>
    `;
  }

  const cards = syn.items.map((it) => `
    <div class="ins-corr-card">
      <div class="ins-corr-badges">
        <span class="ins-tag cons">A × B Synergy</span>
        ${statusBadgeHtml(it.data_status)}
        <span class="source-sub">n=${it.n_both} combo days</span>
      </div>
      <div class="ins-corr-head">${it.headline}</div>
      <div class="syn-grid">
        <div><span class="density-k">A alone</span><b>${it.a_only_delta >= 0 ? "+" : ""}${it.a_only_delta}</b></div>
        <div><span class="density-k">B alone</span><b>${it.b_only_delta >= 0 ? "+" : ""}${it.b_only_delta}</b></div>
        <div><span class="density-k">Combined</span><b class="${it.favorable ? "tier-txt-green" : "tier-txt-yellow"}">${it.both_delta >= 0 ? "+" : ""}${it.both_delta} ${it.unit}</b></div>
      </div>
    </div>
  `).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">💥 Compounding Synergies ${statusBadgeHtml(syn.data_status)}</div>
          <div class="w2-sub">Where two behaviors multiply beyond the sum of their individual effects</div>
        </div>
      </div>
      ${cards}
    </div>
  `;
}

/* ============================================================================
   #4 PERSONAL CLIFFS & SWEET SPOTS (Dose-Response Binning)
   ============================================================================ */
export function renderDoseResponseCard(ins, activeIdx = 0) {
  const list = ins.dose_response || [];
  if (!list.length) return "";
  const idx = Math.min(activeIdx, list.length - 1);
  const cur = list[idx];

  const tabs = list.map((d, i) => `
    <button class="pill-tab ${i === idx ? "active" : ""}" data-cliff-idx="${i}">${d.predictor_label} → ${d.outcome_label}</button>
  `).join("");

  const isDelta = Boolean(cur.use_delta || String(cur.unit || "").includes("Δ"));
  const vals = cur.buckets.map((b) => b.mean).filter((v) => v !== null);
  const minV = isDelta ? Math.min(...vals, 0) : Math.min(...vals);
  const maxV = isDelta ? Math.max(...vals, 0) : Math.max(...vals);
  const span = Math.max(maxV - minV, 0.1);
  const bestV = cur.higher_better ? Math.max(...vals) : Math.min(...vals);
  const worstV = cur.higher_better ? Math.min(...vals) : Math.max(...vals);
  const fmtSigned = (v) => `${v > 0 ? "+" : ""}${Math.round(v * 10) / 10}`;
  const zeroLineHtml = isDelta
    ? `<div style="position:absolute; left:0; right:0; bottom:${(12 + ((0 - minV) / span) * 80).toFixed(1)}%; border-top:1px dashed rgba(248,250,252,0.35); pointer-events:none;"></div>`
    : "";

  const bars = cur.buckets.map((b) => {
    const has = b.mean !== null;
    const hPct = has ? (isDelta ? (12 + ((b.mean - minV) / span) * 80) : (24 + ((b.mean - minV) / span) * 72)) : 6;
    let tier = "info";
    if (has) {
      if (b.mean === bestV) tier = "green";
      else if (b.mean === worstV) tier = "red";
      else tier = "yellow";
    }
    const lblVal = has ? (isDelta ? fmtSigned(b.mean) : fmtNum(b.mean, "")) : "";
    const tipVal = has ? (isDelta ? `${fmtSigned(b.mean)} ${cur.unit}` : fmtNum(b.mean, cur.unit)) : "No data";
    return `
      <div class="bar-slot" title="${b.label}: ${tipVal} (n=${b.n})">
        <div class="bar-fill tier-${has ? tier : "none"}" style="height:${hPct.toFixed(1)}%">
          ${has ? `<span class="bar-val-float">${lblVal}</span>` : ""}
        </div>
      </div>
    `;
  }).join("");

  const axis = cur.buckets.map((b) => `<div class="bar-day">${b.label}<br/><span style="font-size:8.5px;opacity:0.75;">n=${b.n}</span></div>`).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">⛰️ Personal Cliffs & Sweet Spots ${statusBadgeHtml(cur.data_status)}</div>
          <div class="w2-sub">${cur.insight}</div>
        </div>
        <span class="ins-tag ${cur.insight_type === "Sweet Spot" ? "ok" : "warn"}">${cur.insight_type}</span>
      </div>
      <div class="pill-tabs" style="margin-bottom:10px; min-height:34px;">${tabs}</div>
      <div class="bar-plot-area" style="height:98px; position:relative;">${zeroLineHtml}${bars}</div>
      <div class="bar-axis-row" style="align-items:flex-start;">${axis}</div>
    </div>
  `;
}

/* ============================================================================
   #5 IMPULSE-RESPONSE RECOVERY CURVES (Bounce-Back Half-Life)
   ============================================================================ */
export function renderImpulseResponseCard(ins, activeIdx = 0) {
  const list = ins.impulse_response || [];
  if (!list.length) return "";
  const idx = Math.min(activeIdx, list.length - 1);
  const ev = list[idx];

  const tabs = list.map((e, i) => `
    <button class="pill-tab ${i === idx ? "active" : ""}" data-ir-idx="${i}">${e.icon} ${e.label}</button>
  `).join("");

  if (ev.data_status && ev.data_status.state === "warming_up") {
    return `
      <div class="w2-card">
        <div class="w2-head">
          <div>
            <div class="w2-title">⏱️ Recovery Bounce-Back Curves</div>
            <div class="w2-sub">Event-aligned trajectories from Day -1 to +4</div>
          </div>
          ${statusBadgeHtml(ev.data_status)}
        </div>
        <div class="pill-tabs" style="margin-bottom:10px; min-height:34px;">${tabs}</div>
        <div class="empty-hint">${ev.data_status.note}</div>
      </div>
    `;
  }

  const curvesHtml = (ev.curves || []).map((c) => {
    const pts = c.points || [];
    const nums = pts.map((p) => p.delta).filter((v) => v !== null);
    if (nums.length < 2) return "";
    const maxAbs = Math.max(...nums.map(Math.abs), 1);

    const W = 320, H = 74, padL = 26, padR = 10, padT = 10, padB = 18;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const xOf = (i) => padL + (i / (pts.length - 1)) * plotW;
    const yOf = (v) => padT + (1 - (v + maxAbs) / (2 * maxAbs)) * plotH;
    const zeroY = yOf(0).toFixed(1);

    const poly = pts.map((p, i) => p.delta !== null ? `${xOf(i).toFixed(1)},${yOf(p.delta).toFixed(1)}` : null).filter(Boolean).join(" ");
    const dots = pts.map((p, i) => {
      if (p.delta === null) return "";
      const good = (p.delta >= 0) === c.higher_better;
      const col = Math.abs(p.delta) < maxAbs * 0.2 ? "#94a3b8" : (good ? "#22c55e" : "#f97316");
      return `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(p.delta).toFixed(1)}" r="${p.day === 0 ? 4 : 3}" fill="${col}"><title>Day ${p.day >= 0 ? "+" : ""}${p.day}: ${p.delta >= 0 ? "+" : ""}${p.delta} ${c.unit} (n=${p.n})</title></circle>`;
    }).join("");
    const xLbls = pts.map((p, i) => `<text x="${xOf(i).toFixed(1)}" y="${H - 3}" text-anchor="middle" fill="${p.day === 0 ? "#38bdf8" : "#94a3b8"}" font-size="8.5">${p.day === 0 ? "Event" : (p.day > 0 ? `+${p.day}d` : `${p.day}d`)}</text>`).join("");

    return `
      <div class="ir-curve-box">
        <div class="contrib-top">
          <span><b>${c.outcome_label}</b> · Peak ${c.peak_delta >= 0 ? "+" : ""}${c.peak_delta} ${c.unit} (Day ${c.peak_day >= 0 ? "+" : ""}${c.peak_day})</span>
          <span class="ins-tag lag">${c.bounce_text}</span>
        </div>
        <svg class="line-svg" viewBox="0 0 ${W} ${H}">
          <line x1="${padL}" y1="${zeroY}" x2="${W - padR}" y2="${zeroY}" stroke="rgba(248,250,252,0.35)" stroke-dasharray="3 3" stroke-width="0.9" />
          <text x="${padL - 4}" y="${(Number(zeroY) + 3).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="8">0</text>
          <polyline fill="none" stroke="#38bdf8" stroke-width="1.8" points="${poly}" />
          ${dots}
          ${xLbls}
        </svg>
      </div>
    `;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">⏱️ Recovery Bounce-Back Curves ${statusBadgeHtml(ev.data_status)}</div>
          <div class="w2-sub">Avg shift from pre-event baseline across ${ev.data_status.n} occurrences</div>
        </div>
      </div>
      <div class="pill-tabs" style="margin-bottom:10px; min-height:34px;">${tabs}</div>
      ${curvesHtml}
    </div>
  `;
}

/* ============================================================================
   #6 AUTOMATIC REGIME SHIFTS (Change-Point Detection)
   ============================================================================ */
export function renderRegimeShiftsCard(ins) {
  const rs = ins.regime_shifts;
  if (!rs) return "";
  if (rs.data_status && rs.data_status.state === "warming_up") {
    return warmingBlockHtml("📍 Regime Shifts (Change-Points)", "Auto-detects exact dates when baselines shifted", rs.data_status);
  }
  const rows = (rs.items || []).map((s) => `
    <div class="ins-watch-row ${s.favorable ? "" : "sev-med"} clickable" data-px-jump="${s.date}" title="Tap to inspect ${s.date} in Overview">
      <div>
        <div class="source-name">${s.label}: ${s.before} → ${s.after} <span class="delta-pill ${s.favorable ? "delta-good" : "delta-warn"}">${s.delta_text}</span></div>
        <div class="source-sub">Shifted on <b>${formatShortDate(s.date)}</b>${s.context ? ` · ${s.context}` : ""}</div>
      </div>
      <span style="color:var(--muted); font-size:12px;">›</span>
    </div>
  `).join("");

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">📍 Automatic Regime Shifts ${statusBadgeHtml(rs.data_status)}</div>
          <div class="w2-sub">Exact dates where your long-term baseline stepped up or down</div>
        </div>
      </div>
      <div class="ins-watch-list">${rows || `<div class="empty-hint">No statistically abrupt baseline shifts detected yet.</div>`}</div>
    </div>
  `;
}

/* ============================================================================
   #7 BEST VS. WORST DAY ANATOMY + EXPLAINABLE DRIVER RANKING
   ============================================================================ */
export function renderDayAnatomyCard(ins, activeOutcome = "mood") {
  const anat = ins.day_anatomy || {};
  const keys = Object.keys(anat);
  if (!keys.length) return "";
  const ok = anat[activeOutcome] ? activeOutcome : keys[0];
  const cur = anat[ok];
  const opts = keys.map((k) => `<option value="${k}" ${k === ok ? "selected" : ""}>${anat[k].label}</option>`).join("");

  if (cur.data_status && cur.data_status.state === "warming_up") {
    return warmingBlockHtml(`🧬 Best vs. Worst ${cur.label} Days`, "Compares your top 18% days against your bottom 18%", cur.data_status);
  }

  const rows = (cur.rows || []).map((r) => `
    <div class="ht-row">
      <span class="ht-lbl">${r.label}</span>
      <span class="ht-val" style="color:#86efac;">${r.best_text}</span>
      <span class="ht-val" style="color:#fdba74;">${r.worst_text}</span>
      <span class="ht-diff"><span class="delta-pill" style="margin:0;">${r.diff_text}</span></span>
    </div>
  `).join("");

  const tagsHtml = (cur.tags || []).length
    ? `<div class="vital-strip" style="margin-top:8px; margin-bottom:0;">
         ${cur.tags.map((t) => `<span class="vital-chip ${t.diff_pct > 0 ? "ok" : "warn"}">${t.label}: ${t.best_pct}% best vs ${t.worst_pct}% worst</span>`).join("")}
       </div>`
    : "";

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🧬 Best vs. Worst Day Anatomy ${statusBadgeHtml(cur.data_status)}</div>
          <div class="w2-sub">Top ${cur.group_n} days (${cur.best_avg}) vs. bottom ${cur.group_n} days (${cur.worst_avg})</div>
        </div>
        <select class="layout-select" id="anatOutcomeSel" style="width:auto;">${opts}</select>
      </div>
      <div class="ht-row ht-head">
        <span class="ht-lbl">Metric</span><span class="ht-val">Best</span><span class="ht-val">Worst</span><span class="ht-diff">Gap</span>
      </div>
      ${rows}
      ${tagsHtml}
    </div>
  `;
}

/* ============================================================================
   #8 UNSUPERVISED DAY ARCHETYPES
   ============================================================================ */
export function renderArchetypesCard(ins) {
  const arch = ins.archetypes;
  if (!arch) return "";
  if (arch.data_status && arch.data_status.state === "warming_up") {
    return warmingBlockHtml("🧩 Life Modes (Day Archetypes)", "Clusters your days into recurring physiological modes", arch.data_status);
  }
  const tiles = (arch.clusters || []).map((c) => `
    <div class="arch-tile">
      <div class="arch-top">
        <span class="source-name">${c.icon} ${c.name}</span>
        <span class="streak-pill period">${c.pct}% (${c.days}d)</span>
      </div>
      <div class="arch-stats">
        <span>Steps: <b>${fmtNum(c.steps)}</b></span>
        <span>Sleep: <b>${fmtNum(c.sleep_h, "h")}</b></span>
        <span>Stress: <b>${fmtNum(c.stress)}</b></span>
        <span>HRV: <b>${fmtNum(c.hrv, "ms")}</b></span>
      </div>
    </div>
  `).join("");

  const trans = (arch.transitions || []).length
    ? `<div class="ins-conf-box" style="margin-top:8px;">
         <div class="source-name" style="font-size:11.5px; margin-bottom:4px;">🔥 Consecutive-Day Burnout Signals</div>
         ${arch.transitions.map((t) => `<div class="source-sub">• ${t.text}</div>`).join("")}
       </div>`
    : "";

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🧩 Day Archetypes ${statusBadgeHtml(arch.data_status)}</div>
          <div class="w2-sub">Automatically discovered life modes across your history</div>
        </div>
      </div>
      <div class="arch-grid">${tiles}</div>
      ${trans}
    </div>
  `;
}

/* ============================================================================
   #9 INTERACTIVE "WHAT-IF" TOMORROW FORECASTER
   ============================================================================ */
export function renderForecasterCard(ins, sliderState) {
  const fc = ins.forecaster;
  if (!fc || !fc.features || !fc.features.length || !fc.targets || !Object.keys(fc.targets).length) return "";
  if (fc.data_status && fc.data_status.state === "warming_up") {
    return warmingBlockHtml("🔮 Tomorrow What-If Forecaster", "Simulates tomorrow's Sleep, HRV & Mood from tonight's choices", fc.data_status);
  }

  const targetKeys = Object.keys(fc.targets);
  const activeFeatures = fc.features.filter((f) =>
    targetKeys.some((tk) => {
      const w = fc.targets[tk] && fc.targets[tk].weights && fc.targets[tk].weights[f.key];
      return w !== undefined && Math.abs(Number(w)) > 1e-6;
    })
  );
  const shownFeatures = activeFeatures.length ? activeFeatures : fc.features;
  const inactiveLabels = fc.features
    .filter((f) => !shownFeatures.includes(f))
    .map((f) => f.label);

  shownFeatures.forEach((f) => {
    if (sliderState[f.key] === undefined) sliderState[f.key] = f.default_val;
  });

  const targetLabels = {
    sleep_score: "Sleep Score",
    hrv: "HRV",
    energy: "Energy",
    mood: "Mood",
    readiness: "Readiness"
  };

  const tilesHtml = targetKeys.map((ok) => `
    <div class="density-tile">
      <div class="density-k">${targetLabels[ok] || ok}</div>
      <div class="density-v" id="fcPred_${ok}">—</div>
      <div class="density-s" id="fcDelta_${ok}">—</div>
    </div>
  `).join("");

  const slidersHtml = shownFeatures.map((f) => {
    const val = sliderState[f.key];
    const disp = f.unit === "clock" ? fmtClock(val) : (f.unit === "flag" ? (val >= 1 ? "Yes" : "No") : fmtNum(val, f.unit));
    return `
      <div class="fc-slider-row">
        <div class="contrib-top">
          <span>${f.label}</span>
          <b id="fcVal_${f.key}">${disp}</b>
        </div>
        <input type="range" class="fc-range" data-fc-key="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${val}" />
      </div>
    `;
  }).join("");

  const lockedList = Array.isArray(fc.locked_targets) ? fc.locked_targets : [];
  const lockedNote = lockedList.length
    ? `<div class="source-sub" style="margin-top:6px; font-size:11px; opacity:0.8;">Locked until CV R² ≥ 15%: ${lockedList.map((lt) => `${lt.label} (${Math.round((lt.cv_r2 || 0) * 100)}%)`).join(", ")}</div>`
    : "";

  const inactiveNote = inactiveLabels.length
    ? `<div class="source-sub" style="margin-top:8px; font-size:11px; opacity:0.8;">Waiting for more logged variance to enter model: ${inactiveLabels.join(", ")}</div>`
    : "";

  return `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🔮 Tomorrow What-If Forecaster ${statusBadgeHtml(fc.data_status)}</div>
          <div class="w2-sub">Slide tonight's choices to simulate tomorrow using your Ridge model</div>
        </div>
        <button class="mini-btn" id="fcResetBtn">Reset</button>
      </div>
      <div class="density-grid" id="fcPredictions" style="margin-bottom:10px; grid-template-columns:repeat(${Math.min(3, targetKeys.length)}, 1fr);">
        ${tilesHtml}
      </div>
      ${slidersHtml}
      ${inactiveNote}
      ${lockedNote}
    </div>
  `;
}

export function updateForecasterReadout(ins, sliderState) {
  const fc = ins && ins.forecaster;
  if (!fc || !fc.targets) return;
  const bounds = {
    sleep_score: [35, 100, ""],
    hrv: [15, 140, " ms"],
    energy: [1, 10, "/10"],
    mood: [1, 10, "/10"],
    readiness: [1, 100, ""]
  };

  Object.entries(fc.targets).forEach(([ok, t]) => {
    let pred = Number(t.y_mean);
    Object.entries(t.weights || {}).forEach(([fk, w]) => {
      if (sliderState[fk] !== undefined && t.means && t.means[fk] !== undefined) {
        pred += Number(w) * (Number(sliderState[fk]) - Number(t.means[fk]));
      }
    });
    const [lo, hi, u] = bounds[ok] || [0, 999, ""];
    pred = Math.max(lo, Math.min(hi, pred));
    const delta = pred - Number(t.y_mean);
    const predEl = document.getElementById(`fcPred_${ok}`);
    const delEl = document.getElementById(`fcDelta_${ok}`);
    const isScale = ok === "energy" || ok === "mood";
    if (predEl) predEl.textContent = `${isScale ? pred.toFixed(1) : Math.round(pred)}${u}`;
    if (delEl) {
      const cls = delta >= 0.25 ? "tier-txt-green" : (delta <= -0.25 ? "tier-txt-yellow" : "");
      delEl.innerHTML = `<span class="${cls}">${delta >= 0 ? "+" : ""}${delta.toFixed(1)} vs avg</span>`;
    }
  });
}

/* ============================================================================
   #10 N-OF-1 SELF-EXPERIMENT LAB & #11 PATTERNS WARMING UP
   ============================================================================ */
export function renderExperimentsTab(ins, showNewForm = false) {
  const catalog = getCatalog();
  const serverMap = {};
  (ins && ins.experiments ? ins.experiments : []).forEach((e) => { serverMap[e.id] = e; });

  // Merge local experiments (for instant display before next GitHub Actions run)
  const localExps = Array.isArray(state.experiments) ? state.experiments : [];
  const merged = localExps.map((le) => {
    if (serverMap[le.id]) return { ...serverMap[le.id], archived: Boolean(le.archived) };
    const startMs = Date.parse(le.start_date + "T00:00:00Z");
    const elapsed = Math.max(0, Math.min(le.duration_days, Math.floor((Date.now() - startMs) / 86400000) + 1));
    return {
      ...le, elapsed_days: elapsed, completed: elapsed >= le.duration_days,
      verdict: "Pending Sync", outcomes: [], localOnly: true
    };
  });

  const active = merged.filter((e) => !e.archived);
  const archived = merged.filter((e) => e.archived);

  const metricOpts = [
    `<option value="">— Optional: Link a habit tag or metric —</option>`,
    ...catalog.filter((c) => c.is_binary || c.category === "food_drink" || c.category === "activity").slice(0, 40)
      .map((c) => `<option value="${c.key}">${c.is_binary ? "Tag: " : ""}${c.label}</option>`)
  ].join("");

  const formHtml = showNewForm ? `
    <div class="w2-card" style="border-color:var(--accent);">
      <div class="w2-title" style="margin-bottom:8px;">🧪 New N-of-1 Self-Experiment</div>
      <div class="exp-form">
        <input type="text" id="expNameInp" class="search-input" style="margin:0;" placeholder="e.g., 21-Day Meditation or No Caffeine After 2pm" />
        <input type="text" id="expHypInp" class="search-input" style="margin:0;" placeholder="Hypothesis (e.g., Raises Sleep Score & HRV)" />
        <select id="expMetricSel" class="layout-select" style="max-width:none; width:100%;">${metricOpts}</select>
        <div class="exp-form-row">
          <label>Start <input type="date" id="expStartInp" value="${localDateStr(0)}" /></label>
          <label>Days <input type="number" id="expDurInp" min="7" max="60" value="14" /></label>
          <label>Washout <input type="number" id="expWashInp" min="0" max="7" value="2" /></label>
        </div>
        <div class="exp-targets-row">
          <label><input type="checkbox" class="exp-tgt" value="sleep_score" checked /> Sleep Score</label>
          <label><input type="checkbox" class="exp-tgt" value="hrv" checked /> HRV</label>
          <label><input type="checkbox" class="exp-tgt" value="rhr" /> RHR</label>
          <label><input type="checkbox" class="exp-tgt" value="mood" /> Mood</label>
          <label><input type="checkbox" class="exp-tgt" value="energy" checked /> Energy</label>
        </div>
        <div style="display:flex; gap:8px; justify-content:flex-end;">
          <button class="organize-btn" id="cancelNewExpBtn">Cancel</button>
          <button class="organize-btn active" id="saveNewExpBtn">Save Experiment</button>
        </div>
      </div>
    </div>
  ` : "";

  const renderExpCard = (e) => {
    const pct = Math.min(100, Math.round((e.elapsed_days / Math.max(1, e.duration_days)) * 100));
    const vCls = e.verdict.includes("Keep") ? "ok" : (e.verdict.includes("Drop") ? "warn" : "lag");
    const outRows = (e.outcomes || []).map((o) => `
      <div class="ht-row" style="padding:5px 0;">
        <span class="ht-lbl">${o.label}</span>
        <span class="ht-val">${o.baseline !== null ? fmtNum(o.baseline, o.unit) : "—"}</span>
        <span class="ht-val">${o.active !== null ? fmtNum(o.active, o.unit) : "—"}</span>
        <span class="ht-diff"><span class="delta-pill ${o.significant ? (o.favorable ? "delta-good" : "delta-warn") : ""}" style="margin:0;">${o.delta !== null ? `${o.delta >= 0 ? "+" : ""}${o.delta}` : o.verdict}</span></span>
      </div>
    `).join("");

    return `
      <div class="ins-corr-card">
        <div class="w2-head" style="margin-bottom:6px;">
          <div>
            <div class="source-name">${e.name}</div>
            <div class="source-sub">${formatShortDate(e.start_date)} · ${e.elapsed_days}/${e.duration_days}d${e.adherence_pct !== null && e.adherence_pct !== undefined ? ` · ${e.adherence_pct}% adherence` : ""}</div>
          </div>
          <span class="ins-tag ${vCls}">${e.verdict}</span>
        </div>
        ${e.hypothesis ? `<div class="source-sub" style="margin-bottom:6px;">${e.hypothesis}</div>` : ""}
        <div class="wk-target-bar" style="height:6px; margin-bottom:8px;"><div class="wk-target-fill tier-green" style="width:${pct}%"></div></div>
        ${e.localOnly ? `<div class="source-sub">Sync with GitHub to score baseline vs. active phase automatically.</div>` : (outRows ? `<div class="ht-row ht-head"><span class="ht-lbl">Outcome</span><span class="ht-val">Base</span><span class="ht-val">Active</span><span class="ht-diff">Diff</span></div>${outRows}` : "")}
        <div class="ins-corr-foot">
          <span class="source-sub">${e.washout_days ? `${e.washout_days}d washout` : "No washout"}</span>
          <div class="cat-controls">
            <button class="mini-btn" data-exp-archive="${e.id}">${e.archived ? "Restore" : "Archive"}</button>
            <button class="mini-btn danger" data-exp-delete="${e.id}">Delete</button>
          </div>
        </div>
      </div>
    `;
  };

  const warmItems = (ins && ins.warming_up) ? ins.warming_up : [];
  const warmHtml = `
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🔥 Patterns Warming Up</div>
          <div class="w2-sub">Exact progress toward full statistical power — auto-unlocks as you log</div>
        </div>
      </div>
      ${warmItems.length ? warmItems.map((w) => {
        const pct = Math.min(100, Math.round((w.current / Math.max(1, w.target)) * 100));
        return `
          <div class="contrib-row" style="margin-bottom:9px;">
            <div class="contrib-top">
              <span><b>${w.label}</b></span>
              <span class="source-sub">${w.current} / ${w.target} ${w.unit}</span>
            </div>
            <div class="contrib-bar-bg"><div class="contrib-bar-fill tier-green" style="width:${pct}%; opacity:0.75;"></div></div>
            <div class="source-sub" style="font-size:10px; margin-top:2px;">Unlocks: ${w.unlocks}</div>
          </div>
        `;
      }).join("") : `<div class="empty-hint">All core models have reached full statistical power!</div>`}
    </div>
  `;

  return `
    ${formHtml}
    <div class="w2-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🧪 N-of-1 Self-Experiment Lab</div>
          <div class="w2-sub">Run structured ON vs. Baseline trials with washout windows & Welch t-tests</div>
        </div>
        <button class="organize-btn active" id="toggleNewExpBtn">+ New</button>
      </div>
      ${active.length ? active.map(renderExpCard).join("") : `<div class="empty-hint" style="padding:10px 0;">No active experiments. Tap <b>+ New</b> to test a 14- or 21-day habit, supplement, or bedtime cutoff.</div>`}
      ${archived.length ? `<div class="cat-title" style="margin:12px 0 6px;">Archived (${archived.length})</div>${archived.map(renderExpCard).join("")}` : ""}
    </div>
    ${warmHtml}
  `;
}

export function bindExperimentHandlers(container, rerender, setShowForm) {
  const newBtn = document.getElementById("toggleNewExpBtn");
  if (newBtn) newBtn.onclick = () => { setShowForm(true); rerender(); };
  const cancelBtn = document.getElementById("cancelNewExpBtn");
  if (cancelBtn) cancelBtn.onclick = () => { setShowForm(false); rerender(); };

  const saveBtn = document.getElementById("saveNewExpBtn");
  if (saveBtn) {
    saveBtn.onclick = () => {
      const name = (document.getElementById("expNameInp")?.value || "").trim();
      if (!name) { alert("Enter an experiment name."); return; }
      const targets = Array.from(container.querySelectorAll(".exp-tgt:checked")).map((el) => el.value);
      addExperiment({
        id: `exp_${Date.now()}`,
        name,
        hypothesis: (document.getElementById("expHypInp")?.value || "").trim(),
        metric_key: document.getElementById("expMetricSel")?.value || "",
        start_date: document.getElementById("expStartInp")?.value || localDateStr(0),
        duration_days: Number(document.getElementById("expDurInp")?.value || 14),
        baseline_days: 14,
        washout_days: Number(document.getElementById("expWashInp")?.value || 0),
        target_outcomes: targets.length ? targets : ["sleep_score", "hrv", "energy"],
        archived: false
      });
      setShowForm(false);
    };
  }

  container.querySelectorAll("[data-exp-archive]").forEach((b) => {
    b.onclick = () => archiveExperiment(b.dataset.expArchive);
  });
  container.querySelectorAll("[data-exp-delete]").forEach((b) => {
    b.onclick = () => { if (confirm("Delete this experiment?")) deleteExperiment(b.dataset.expDelete); };
  });
}