import {
  state, localDateStr, formatShortDate, getMergedDay, isDateProtected,
  logCoachWorkout, deleteCoachWorkout, computeTargetTripStatus, getTargetEventsList, getUpcomingTravelList,
} from "./state.js";
import { evaluateReadinessModel } from "./modules.js";
import { getGeminiApiKey, setGeminiApiKey, callGeminiDirect } from "./gemini_client.js";
import { shiftDateStr, escapeHtml, escapeAttr } from "./utils.js";

const TIME_OPTIONS = ["20m", "30m", "45m", "60m", "90m+"];
const SETTING_OPTIONS = [
  "Indoor Bodyweight",
  "Full Gym",
  "Home Equipment",
  "Outdoor Cardio",
  "Trail / Touring",
  "Mobility",
];
const EFFORT_OPTIONS = ["Match Readiness", "Push", "Easy"];
const HOME_EQUIPMENT_LIST = [
  "bodyweight exercises & stretches",
  "dumbbell set",
  "resistance band",
  "hangboard",
];
const HOME_EQUIPMENT_CONSTRAINTS = [
  "No jumping or plyometric impact exercises for any indoor/living-room home-equipment movements (no jumping jacks, jump squats, jump lunges, box jumps, or burpees with jumps). Controlled squats, lunges, split squats, and step-ups are fine.",
];
const SETTINGS_STORAGE_KEY = "coach_selected_settings";
const DEFAULT_SETTINGS = ["Home Equipment", "Outdoor Cardio", "Mobility"];

function loadSavedSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        const valid = arr.filter((s) => SETTING_OPTIONS.includes(s));
        if (valid.length) return new Set(valid);
      }
    }
  } catch (_) {}
  return new Set(DEFAULT_SETTINGS);
}

function saveSelectedSettings(set) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch (_) {}
}

const COACH_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    focus: { type: "STRING" },
    duration_min: { type: "INTEGER" },
    estimated_rpe: { type: "NUMBER" },
    muscle_groups: { type: "ARRAY", items: { type: "STRING" } },
    rationale: { type: "STRING" },
    warmup: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { name: { type: "STRING" }, detail: { type: "STRING" } },
        required: ["name", "detail"],
      },
    },
    main_sets: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          prescription: { type: "STRING" },
          rpe_or_zone: { type: "STRING" },
          notes: { type: "STRING" },
        },
        required: ["name", "prescription", "rpe_or_zone"],
      },
    },
    cooldown: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { name: { type: "STRING" }, detail: { type: "STRING" } },
        required: ["name", "detail"],
      },
    },
  },
  required: ["title", "focus", "duration_min", "estimated_rpe", "muscle_groups", "rationale", "warmup", "main_sets", "cooldown"],
};

let selTime = "45m";
let selSettings = loadSavedSettings();
let selEffort = "Match Readiness";
let constraintsText = "";
let currentPlan = null;
let currentModel = "";
let draftRpe = 7;
let draftNotes = "";
let coachBusy = false;
let coachStatus = "";
let coachErr = "";
let coachSuccess = "";
let showHistory = true;

function parseDurationMins(lbl) {
  if (lbl === "90m+") return 90;
  const n = parseInt(lbl, 10);
  return Number.isFinite(n) ? n : 45;
}

function buildCoachContext() {
  const today = localDateStr(0);
  const day = getMergedDay(today);
  const prot = isDateProtected(today);
  const rd = evaluateReadinessModel(day, today, prot);
  const ins = state.insightsData || {};
  const planner = ins.exercise_planner || null;

  const garmin21 = [];
  for (let i = 20; i >= 0; i--) {
    const ds = shiftDateStr(today, -i);
    const dObj = getMergedDay(ds);
    if (dObj && Array.isArray(dObj.activities) && dObj.activities.length) {
      dObj.activities.forEach((a) => {
        garmin21.push({
          date: ds,
          name: a.name,
          type: a.type,
          mins: a.duration_min ? Math.round(a.duration_min) : undefined,
          km: a.distance_km || undefined,
          elev_m: a.elev_m || undefined,
          avg_hr: a.avg_hr || undefined,
        });
      });
    }
  }

  const cutoff21 = shiftDateStr(today, -20);
  const coachWorkouts21 = (Array.isArray(state.workoutLog) ? state.workoutLog : [])
    .filter((w) => w && w.date >= cutoff21)
    .slice(-14)
    .map((w) => ({
      date: w.date,
      title: w.title,
      duration_min: w.duration_min,
      setting: w.setting,
      effort: w.effort,
      rpe: w.rpe,
      muscle_groups: w.muscle_groups || [],
      exercises: (w.main_sets || w.exercises || []).slice(0, 6).map((ex) => `${ex.name} (${ex.prescription || ""})`),
    }));

  return {
    today_date: today,
    user_request: {
      time_budget: selTime,
      available_settings: Array.from(selSettings),
      home_equipment_inventory: selSettings.has("Home Equipment")
        ? HOME_EQUIPMENT_LIST
        : undefined,
      home_equipment_constraints: selSettings.has("Home Equipment")
        ? HOME_EQUIPMENT_CONSTRAINTS
        : undefined,
      bodyweight_only_note: (selSettings.has("Indoor Bodyweight") && !selSettings.has("Home Equipment"))
        ? "Zero equipment — must be doable anywhere (e.g., hotel room or park) with no dumbbells, bands, or hangboard."
        : undefined,
      effort_preference: selEffort,
      constraints_and_focus: constraintsText.trim() || "None specified",
    },
    live_readiness: {
      score: rd.readinessScore,
      mode: rd.mode,
      sleep_bank_7d_h: rd.bank7 ? rd.bank7.bankHrs : null,
      recent_3d_active_mins: rd.recentMins,
      hrv: day.v.hrv ?? null,
      rhr: day.v.rhr ?? null,
      sleep_hours: day.v.sleep_hours ?? null,
      sleep_score: day.v.sleep_score ?? null,
      pmc_form: planner && planner.readiness ? planner.readiness.pmc_form : null,
    },
    core_verdict: ins.core_verdict || null,
    ai_dossier: ins.ai_dossier || null,
    personal_goals: Array.isArray(state.personalGoals) ? state.personalGoals.filter(Boolean).slice(0, 4) : [],
    target_trip: getTargetEventsList()[0] || null,
    target_events: getTargetEventsList(),
    upcoming_travel: getUpcomingTravelList(),
    weather_planner_7d: planner ? {
      city: planner.city,
      summary: planner.summary,
      days: (planner.days || []).slice(0, 7).map((d) => ({
        date: d.date,
        day: d.day_label,
        condition: d.condition,
        temp_max_c: d.temp_max_c,
        precip_prob: d.precip_prob,
        tag: d.tag,
        tier: d.tier,
      })),
    } : null,
    garmin_activities_21d: garmin21.slice(-18),
    coach_logged_workouts_21d: coachWorkouts21,
  };
}

async function generateWorkout() {
  if (coachBusy) return;
  if (!getGeminiApiKey()) {
    coachErr = "Add your Gemini API key below (or in Settings) first.";
    renderCoachTab();
    return;
  }
  coachBusy = true;
  coachErr = "";
  coachSuccess = "";
  coachStatus = "Analyzing readiness, weather & recent training…";
  renderCoachTab();

  try {
    const ctx = buildCoachContext();
    const sysInst =
      "You are an elite strength, conditioning, and outdoor-athlete fitness coach writing ONE practical, time-boxed workout for TODAY. " +
      "Respect the user's time budget, effort preference, and any injury/joint constraints strictly. " +
      "`available_settings` lists ALL environments and modalities the user currently has access to — choose the single best option OR blend them into one cohesive routine (e.g., outdoor cardio + mobility, or hangboard + dumbbell strength + stretches) based on readiness, weather, recent training fatigue, and time budget. " +
      "When `home_equipment_inventory` is provided, ONLY prescribe home exercises that use that gear (bodyweight exercises & stretches, dumbbell set, resistance band, hangboard) — do not assume barbells, machines, pull-up bars, or kettlebells unless Full Gym is selected. " +
      "When `home_equipment_constraints` is provided (Home Equipment selected), strictly follow the LIVING-ROOM NO-JUMPING RULE for all indoor home-equipment movements (no jumping jacks, jump squats, jump lunges, box jumps, or jump burpees; controlled squats, lunges, split squats, and step-ups are fine). " +
      "When `bodyweight_only_note` is provided (Indoor Bodyweight without Home Equipment), prescribe strictly ZERO-EQUIPMENT exercises doable anywhere (park, hotel room) — do NOT assume dumbbells, resistance bands, hangboard, or gym gear. " +
      "When `home_equipment_constraints` is NOT provided (or for outdoor/gym portions when multiple settings are toggled), jumping/plyometric exercises are allowed where appropriate. " +
      "Look closely at `weather_planner_7d` — if tomorrow or the next day is a prime outdoor/push/ski-touring window, avoid thrashing legs today. " +
      "Look at BOTH `garmin_activities_21d` and `coach_logged_workouts_21d` (for muscular fatigue Garmin HR misses). " +
      "Use `core_verdict`, `ai_dossier`, and `personal_goals` to tailor exercise selection. " +
      "If `target_events` is present, respect each event's `note` (e.g. baseline/priority) and decide yourself whether to build or taper (and how aggressively) based on the athlete's live readiness, HRV, 7D sleep bank, PMC Form, recent 21d load, and `daysOut`, balancing nearer vs. later events — there is no fixed preset taper. " +
      "If `upcoming_travel` is present, check each trip's `kind` and `note`: `kind='active'` means HIGH daily physical volume (e.g. ski trip) with travel food/jet lag — build durability beforehand and prioritize fueling/recovery during; `kind='limited'` means greatly reduced healthy food & exercise access — bank higher-value sessions before departure and keep travel-window workouts low-friction and realistic. " +
      "Keep tone candid, upbeat, grounded, and data-backed. Write a crisp 2-sentence `rationale` tying the workout directly to vitals, recent training balance, weather, and goals. " +
      "Include realistic Warm-up (5–10m), Main Sets (with exact sets × reps or duration + RPE/HR zone), and Cooldown matching the time budget.";

    const res = await callGeminiDirect({
      systemInstruction: sysInst,
      contents: [{
        role: "user",
        parts: [{
          text: `<athlete_coach_context>\n${JSON.stringify(ctx)}\n</athlete_coach_context>\n\nBuild today's structured workout as JSON matching the schema.`,
        }],
      }],
      mode: "deep",
      responseMimeType: "application/json",
      responseSchema: COACH_SCHEMA,
      maxOutputTokens: 3072,
      temperature: 0.35,
      onStatus: (msg) => {
        coachStatus = msg;
        const stEl = document.getElementById("coachGenStatus");
        if (stEl) { stEl.textContent = msg; stEl.classList.remove("hidden"); }
      },
    });

    const parsed = JSON.parse(res.text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim());
    if (!parsed || !parsed.title || !Array.isArray(parsed.main_sets)) {
      throw new Error("Unexpected workout format returned.");
    }
    currentPlan = parsed;
    currentModel = res.model;
    draftRpe = Math.max(1, Math.min(10, Math.round(Number(parsed.estimated_rpe || 7))));
    draftNotes = "";
  } catch (err) {
    coachErr = err.message || String(err);
  } finally {
    coachBusy = false;
    coachStatus = "";
    renderCoachTab();
  }
}

function renderPlanCard() {
  if (!currentPlan) return "";
  const p = currentPlan;
  const muscleChips = (p.muscle_groups || []).map((m) => `<span class="coach-muscle-pill">${escapeHtml(m)}</span>`).join("");

  const renderSimplePhase = (title, ico, arr) => {
    if (!Array.isArray(arr) || !arr.length) return "";
    return `
      <div class="coach-phase">
        <div class="coach-phase-title">${ico} ${title}</div>
        ${arr.map((it) => `
          <div class="coach-ex-row">
            <span class="coach-ex-name">${escapeHtml(it.name)}</span>
            <span class="coach-ex-detail">${escapeHtml(it.detail)}</span>
          </div>
        `).join("")}
      </div>
    `;
  };

  const mainHtml = (p.main_sets || []).length ? `
    <div class="coach-phase main">
      <div class="coach-phase-title">🔥 Main Sets</div>
      ${p.main_sets.map((it) => `
        <div class="coach-main-row">
          <div class="coach-main-top">
            <span class="coach-ex-name">${escapeHtml(it.name)}</span>
            <span class="coach-rx-pill">${escapeHtml(it.prescription)}</span>
          </div>
          <div class="coach-main-sub">
            <span class="coach-rpe-tag">${escapeHtml(it.rpe_or_zone)}</span>
            ${it.notes ? `<span>${escapeHtml(it.notes)}</span>` : ""}
          </div>
        </div>
      `).join("")}
    </div>
  ` : "";

  return `
    <div class="w2-card coach-plan-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">${escapeHtml(p.title)}</div>
          <div class="w2-sub">${escapeHtml(p.focus)} · ~${p.duration_min || parseDurationMins(selTime)} min · Est. RPE ${p.estimated_rpe ?? draftRpe}/10</div>
        </div>
        <span class="brief-badge push">${escapeHtml(selEffort)}</span>
      </div>
      ${muscleChips ? `<div class="coach-muscle-row">${muscleChips}</div>` : ""}
      <div class="coach-rationale">${escapeHtml(p.rationale)}</div>
      ${renderSimplePhase("Warm-Up", "🟢", p.warmup)}
      ${mainHtml}
      ${renderSimplePhase("Cooldown", "🧊", p.cooldown)}
      <div class="coach-log-box">
        <div class="coach-log-row">
          <label class="coach-rpe-label">Actual RPE: <b id="coachRpeVal">${draftRpe}</b>/10
            <input type="range" id="coachRpeSlider" min="1" max="10" step="0.5" value="${draftRpe}" />
          </label>
        </div>
        <input type="text" id="coachNotesInp" class="search-input" style="margin:6px 0 8px;" maxlength="140"
          placeholder="Optional note (e.g. felt strong, scaled squat depth)" value="${escapeAttr(draftNotes)}" />
        <div class="coach-log-actions">
          <button type="button" class="organize-btn" id="coachRegenBtn" ${coachBusy ? "disabled" : ""}>↻ Regenerate</button>
          <button type="button" class="sync-btn coach-log-btn" id="coachLogWorkoutBtn">✓ Log This Workout</button>
        </div>
      </div>
      ${currentModel ? `<div class="line-legend" style="margin-top:8px;"><span>Generated by ${escapeHtml(currentModel)}</span><span>Saves offline-first → workout_log.json</span></div>` : ""}
    </div>
  `;
}

function renderHistoryCard() {
  const list = Array.isArray(state.workoutLog) ? [...state.workoutLog].reverse().slice(0, 10) : [];
  if (!list.length) {
    return `
      <div class="w2-card">
        <div class="w2-title">📒 Logged Coach Workouts</div>
        <div class="empty-hint" style="margin-top:6px;">No AI Coach workouts logged yet. Generate a workout above and tap <b>✓ Log This Workout</b> so tomorrow's AI tracks strength/muscular fatigue.</div>
      </div>
    `;
  }
  const pendingIds = new Set(
    (state.pendingWorkouts || []).filter((w) => w && !w._deleted).map((w) => w.id)
  );
  const rows = list.map((w) => {
    const isPend = pendingIds.has(w.id);
    const muscles = (w.muscle_groups || []).slice(0, 3).join(", ");
    return `
      <div class="coach-hist-row">
        <div style="min-width:0; flex:1;">
          <div class="source-name">${escapeHtml(w.title)}${isPend ? ` <span class="ins-tag warn">Pending sync</span>` : ""}</div>
          <div class="source-sub">${formatShortDate(w.date)} · ${w.duration_min || "?"}m · RPE ${w.rpe ?? "—"}/10${muscles ? ` · ${escapeHtml(muscles)}` : ""}</div>
          ${w.notes ? `<div class="source-sub" style="opacity:0.85;">"${escapeHtml(w.notes)}"</div>` : ""}
        </div>
        <button type="button" class="mini-btn danger" data-coach-del="${escapeAttr(w.id)}" title="Delete logged workout">✕</button>
      </div>
    `;
  }).join("");

  return `
    <div class="w2-card">
      <div class="w2-head" style="margin-bottom:${showHistory ? "8px" : "0"};">
        <div>
          <div class="w2-title">📒 Logged Coach Workouts (${state.workoutLog.length})</div>
          <div class="w2-sub">Two-way memory loop fed into Yesterday Recap & 7D/30D AI</div>
        </div>
        <button type="button" class="mini-btn" id="coachToggleHistBtn">${showHistory ? "▴ Hide" : "▾ Show"}</button>
      </div>
      ${showHistory ? `<div class="coach-hist-list">${rows}</div>` : ""}
    </div>
  `;
}

export function renderCoachTab() {
  const container = document.getElementById("view-coach");
  if (!container) return;

  const today = localDateStr(0);
  const day = getMergedDay(today);
  const prot = isDateProtected(today);
  const rd = evaluateReadinessModel(day, today, prot);
  const ins = state.insightsData || {};
  const cv = ins.core_verdict || null;
  const planner = ins.exercise_planner || null;
  const d0 = planner && planner.days ? planner.days[0] : null;
  const d1 = planner && planner.days ? planner.days[1] : null;
  const hasKey = Boolean(getGeminiApiKey());

  const contextCard = `
    <div class="w2-card coach-ctx-card">
      <div class="w2-head">
        <div>
          <div class="w2-title">🏋️ AI Fitness Coach</div>
          <div class="w2-sub">Shared Mastermind brain · adapts to vitals, weather & fatigue</div>
        </div>
        <span class="brief-badge ${rd.badgeCls}">${rd.readinessScore ?? "—"}/100 · ${cv ? escapeHtml(cv.readiness_mode) : escapeHtml(rd.badgeText)}</span>
      </div>
      <div class="coach-stat-pills">
        ${(() => {
          const events = getTargetEventsList().slice(0, 2);
          const soonTrv = getUpcomingTravelList().find((t) => t.state === "in_progress" || (t.state === "upcoming" && t.daysUntilStart <= 3));
          const chips = events.map((trip) =>
            `<span class="trip-phase-pill phase-base_build">🏔️ ${escapeHtml(trip.name)} · ${escapeHtml(trip.statusLabel)}</span>`
          );
          if (soonTrv) {
            const isAct = soonTrv.kind === "active";
            const trTxt = soonTrv.state === "in_progress" ? "In progress" : `in ${soonTrv.daysUntilStart}d`;
            chips.push(`<span class="travel-chip ${isAct ? "active-trip" : ""}">${isAct ? "🎿" : "✈️"} ${escapeHtml(soonTrv.label)} · ${trTxt}</span>`);
          }
          return chips.join("");
        })()}
        ${rd.bank7 && rd.bank7.daysUsed >= 1 ? `<span class="vital-chip ${rd.bank7.bankHrs >= -0.5 ? "ok" : (rd.bank7.bankHrs >= -3 ? "warn" : "bad")}">Sleep Bank ${rd.bank7.bankHrs >= 0 ? "+" : ""}${rd.bank7.bankHrs}h</span>` : ""}
        <span class="vital-chip ok">3D Load ${rd.recentMins}m</span>
        ${planner && planner.readiness && planner.readiness.pmc_form !== undefined ? `<span class="vital-chip ${planner.readiness.pmc_form < -20 ? "warn" : "ok"}">Form ${planner.readiness.pmc_form >= 0 ? "+" : ""}${planner.readiness.pmc_form}</span>` : ""}
      </div>
      ${cv && cv.primary_focus ? `<div class="coach-verdict-line"><b>Today's Focus:</b> ${escapeHtml(cv.primary_focus)}</div>` : ""}
      ${(d0 || d1) ? `
        <div class="coach-wx-strip">
          ${d0 ? `<span><b>Today:</b> ${d0.icon} ${Math.round(d0.temp_max_c)}°C · ${escapeHtml(d0.tag)}</span>` : ""}
          ${d1 ? `<span><b>Tmrw:</b> ${d1.icon} ${Math.round(d1.temp_max_c)}°C · ${escapeHtml(d1.tag)}</span>` : ""}
        </div>
      ` : ""}
    </div>
  `;

  const keyBar = !hasKey ? `
    <div class="ask-key-bar" style="margin-bottom:10px; border-radius:12px;">
      <div class="ask-key-note">Add your <b>Google AI Studio Gemini key</b> (stored locally on this device) to generate workouts:</div>
      <div class="ask-key-row">
        <input type="password" id="coachKeyInp" placeholder="AIza..." />
        <button type="button" class="organize-btn active" id="coachKeySaveBtn">Save</button>
      </div>
    </div>
  ` : "";

  const chipGroup = (label, opts, current, attr) => `
    <div class="coach-chip-group">
      <div class="coach-group-lbl">${label}</div>
      <div class="coach-chips">
        ${opts.map((o) => {
          const isActive = current instanceof Set ? current.has(o) : o === current;
          return `<button type="button" class="coach-chip ${isActive ? "active" : ""}" ${attr}="${escapeAttr(o)}">${escapeHtml(o)}</button>`;
        }).join("")}
      </div>
    </div>
  `;

  const homeGearNote = selSettings.has("Home Equipment")
    ? `<div class="source-sub" style="margin:-4px 0 10px; font-size:11px;">Home gear: Bodyweight/stretches, dumbbells, resistance band, hangboard · No jumping at home</div>`
    : (selSettings.has("Indoor Bodyweight")
      ? `<div class="source-sub" style="margin:-4px 0 10px; font-size:11px;">Bodyweight only: zero equipment (hotel room / park friendly)</div>`
      : "");

  const builderCard = `
    <div class="w2-card">
      ${keyBar}
      ${chipGroup("Time", TIME_OPTIONS, selTime, "data-coach-time")}
      ${chipGroup("Setting / Access (toggle 1 or more)", SETTING_OPTIONS, selSettings, "data-coach-setting")}
      ${homeGearNote}
      ${chipGroup("Effort", EFFORT_OPTIONS, selEffort, "data-coach-effort")}
      <div class="coach-chip-group" style="margin-bottom:10px;">
        <div class="coach-group-lbl">Constraints or Focus (Optional)</div>
        <input type="text" id="coachConstraintsInp" class="search-input" style="margin:0;"
          placeholder="e.g., knees feel tight, upper body + core" value="${escapeAttr(constraintsText)}" />
      </div>
      <button type="button" class="sync-btn" id="coachGenerateBtn" ${coachBusy ? "disabled" : ""}>
        ${coachBusy ? "Building Workout…" : (currentPlan ? "✨ Rebuild Workout" : "✨ Build Today's Workout")}
      </button>
      <div id="coachGenStatus" class="ask-status ${coachStatus ? "" : "hidden"}" style="margin-top:8px;">${escapeHtml(coachStatus)}</div>
      ${coachErr ? `<div class="force-msg err" style="margin-top:8px;">${escapeHtml(coachErr)}</div>` : ""}
      ${coachSuccess ? `<div class="force-msg ok" style="margin-top:8px;">${escapeHtml(coachSuccess)}</div>` : ""}
    </div>
  `;

  container.innerHTML = contextCard + builderCard + renderPlanCard() + renderHistoryCard();

  container.querySelectorAll("[data-coach-time]").forEach((b) => {
    b.onclick = () => { selTime = b.dataset.coachTime; renderCoachTab(); };
  });
  container.querySelectorAll("[data-coach-setting]").forEach((b) => {
    b.onclick = () => {
      const val = b.dataset.coachSetting;
      if (selSettings.has(val)) {
        if (selSettings.size > 1) selSettings.delete(val);
      } else {
        selSettings.add(val);
      }
      saveSelectedSettings(selSettings);
      renderCoachTab();
    };
  });
  container.querySelectorAll("[data-coach-effort]").forEach((b) => {
    b.onclick = () => { selEffort = b.dataset.coachEffort; renderCoachTab(); };
  });

  const conInp = container.querySelector("#coachConstraintsInp");
  if (conInp) conInp.oninput = (e) => { constraintsText = e.target.value; };

  const keySave = container.querySelector("#coachKeySaveBtn");
  if (keySave) {
    keySave.onclick = () => {
      const inp = container.querySelector("#coachKeyInp");
      const v = (inp && inp.value || "").trim();
      if (!v) return;
      setGeminiApiKey(v);
      const settingsInp = document.getElementById("cfgGeminiKey");
      if (settingsInp) settingsInp.value = v;
      coachErr = "";
      renderCoachTab();
    };
  }

  const genBtn = container.querySelector("#coachGenerateBtn");
  if (genBtn) genBtn.onclick = generateWorkout;
  const regenBtn = container.querySelector("#coachRegenBtn");
  if (regenBtn) regenBtn.onclick = generateWorkout;

  const rpeSlider = container.querySelector("#coachRpeSlider");
  if (rpeSlider) {
    rpeSlider.oninput = (e) => {
      draftRpe = Number(e.target.value);
      const lbl = container.querySelector("#coachRpeVal");
      if (lbl) lbl.textContent = String(draftRpe);
    };
  }
  const notesInp = container.querySelector("#coachNotesInp");
  if (notesInp) notesInp.oninput = (e) => { draftNotes = e.target.value; };

  const logBtn = container.querySelector("#coachLogWorkoutBtn");
  if (logBtn && currentPlan) {
    logBtn.onclick = () => {
      const entry = {
        id: `wo_${Date.now()}`,
        date: localDateStr(0),
        created_at: new Date().toISOString(),
        title: currentPlan.title,
        focus: currentPlan.focus,
        duration_min: Number(currentPlan.duration_min) || parseDurationMins(selTime),
        setting: Array.from(selSettings).join(" + "),
        effort: selEffort,
        muscle_groups: Array.isArray(currentPlan.muscle_groups) ? currentPlan.muscle_groups : [],
        exercises: (currentPlan.main_sets || []).map((ex) => ({
          name: ex.name,
          prescription: ex.prescription,
          rpe_or_zone: ex.rpe_or_zone,
        })),
        rpe: draftRpe,
        notes: draftNotes.trim(),
      };
      coachSuccess = `Logged "${entry.title}" (${entry.duration_min}m, RPE ${entry.rpe}/10). Sync with GitHub so tomorrow's AI counts it.`;
      currentPlan = null;
      logCoachWorkout(entry);
    };
  }

  const toggleHistBtn = container.querySelector("#coachToggleHistBtn");
  if (toggleHistBtn) {
    toggleHistBtn.onclick = () => { showHistory = !showHistory; renderCoachTab(); };
  }

  container.querySelectorAll("[data-coach-del]").forEach((b) => {
    b.onclick = () => {
      if (confirm("Remove this logged workout?")) deleteCoachWorkout(b.dataset.coachDel);
    };
  });
}
