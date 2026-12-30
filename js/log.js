import {
  state, appView, OVERVIEW_CATEGORIES, localDateStr, formatDisplayDate,
  formatRelativeTime, formatShortDate, maxAllowedDateStr, cleanFloat,
  getMetricConfig, normalizeConfig, markPending, markConfigPending, setDailyNote,
  shiftCurrentDate, setCurrentDate, forceSyncAllSources, forceSyncSource, computeTargetTripStatus, getTargetEventsList, getUpcomingTravelList,
  archiveTag, unarchiveTag, renameTag, archiveMetric, unarchiveMetric, renameMetric
} from "./state.js";

const DEFAULT_LIMIT_TAGS = new Set([
  "alcohol", "late_meal", "late_caffeine", "afternoon_caffeine", "afternoon_caffine",
  "couch_sleep", "ate_junk_food", "intrusive_thoughts", "work_stress", "relationship_stress",
  "poor_sleep", "screen_before_bed"
]);
const DEFAULT_CONTEXT_TAGS = new Set([
  "sick", "injured", "transit_day", "traveling_work", "traveling_personal",
  "rest_day", "solo_day", "social_event", "weekend"
]);
function getTagRole(tag) {
  if (state.tagRoles && ["build", "limit", "context"].includes(state.tagRoles[tag])) return state.tagRoles[tag];
  if (DEFAULT_CONTEXT_TAGS.has(tag)) return "context";
  if (DEFAULT_LIMIT_TAGS.has(tag)) return "limit";
  return "build";
}

let addingMetric = false;
let editingMetrics = false;
let addingTag = false;
let editingTags = false;
let showingSources = false;
let forceSyncBusy = false;

const ZERO_DEFAULT_METRICS = ["water", "coffees", "alcoholic_drinks"];

function ensureZeroDefaults(d) {
  if (!state.metricsByDate[d]) state.metricsByDate[d] = {};
  ZERO_DEFAULT_METRICS.forEach((k) => {
    if (state.metricsByDate[d][k] === undefined) {
      state.metricsByDate[d][k] = 0;
    }
  });
}

function setMetricValue(metric, newVal) {
  const d = appView.currentDate;
  if (!state.metricsByDate[d]) state.metricsByDate[d] = {};
  if (newVal === "" || newVal === null || newVal === undefined || isNaN(Number(newVal))) {
    delete state.metricsByDate[d][metric];
  } else {
    state.metricsByDate[d][metric] = cleanFloat(Number(newVal));
    ensureZeroDefaults(d);
  }
  markPending(d);
}

function renderCategorySelect() {
  const sel = document.getElementById("newTagCategory");
  const prev = sel.value;
  sel.innerHTML = "";
  state.categories.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat;
    opt.textContent = cat;
    sel.appendChild(opt);
  });
  sel.value = prev && state.categories.includes(prev) ? prev : "Uncategorized";
}


let editingPersonalGoals = false;
let draftTravel = [];
let draftEvents = [];

function renderPersonalGoalsSection() {
  const toggleBtn = document.getElementById("togglePersonalGoalsBtn");
  const card = document.getElementById("personalGoalsCard");
  const inputsEl = document.getElementById("personalGoalsInputs");
  const previewEl = document.getElementById("personalGoalsPreview");
  const tripEditorEl = document.getElementById("targetTripEditor");
  if (!toggleBtn || !card || !inputsEl || !previewEl) return;

  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const goals = Array.isArray(state.personalGoals) ? state.personalGoals : [];
  const events = getTargetEventsList();
  const travels = getUpcomingTravelList();
  toggleBtn.textContent = editingPersonalGoals ? "▴ Done" : ((goals.length || events.length || travels.length) ? "✎ Edit" : "+ Add Goals");
  toggleBtn.classList.toggle("active", editingPersonalGoals);
  card.classList.toggle("hidden", !editingPersonalGoals);
  previewEl.classList.toggle("hidden", editingPersonalGoals);

  if (editingPersonalGoals) {
    inputsEl.innerHTML = [0, 1, 2, 3].map((i) => `
      <input type="text" class="pgoal-input" data-goal-idx="${i}" maxlength="120"
        placeholder="Goal ${i + 1} (e.g. Build aerobic base for summer alpine trips)"
        value="${esc(goals[i] || "")}" />
    `).join("");
    if (tripEditorEl) {
      const evRows = draftEvents.map((ev, i) => `
        <div class="travel-row">
          <div class="travel-row-info">
            <b>${esc(ev.name)}</b>
            <span class="source-sub">${formatShortDate(ev.date)}${ev.note ? ` · ${esc(ev.note)}` : ""}</span>
          </div>
          <button type="button" class="mini-btn danger" data-del-event="${i}" title="Remove event">✕</button>
        </div>
      `).join("");
      const trvRows = draftTravel.map((tr, i) => {
        const isAct = tr.kind === "active";
        return `
        <div class="travel-row">
          <div class="travel-row-info">
            <b>${isAct ? "🎿" : "✈️"} ${esc(tr.label || "Travel")}</b>
            <span class="source-sub">${formatShortDate(tr.start_date)} – ${formatShortDate(tr.end_date)}${tr.note ? ` · ${esc(tr.note)}` : ""}</span>
          </div>
          <div style="display:flex; gap:5px; align-items:center;">
            <button type="button" class="mini-btn travel-kind-btn ${isAct ? "is-active" : ""}" data-toggle-travel-kind="${i}" title="Toggle Limited vs Active / Ski trip">${isAct ? "Active / Ski" : "Limited"}</button>
            <button type="button" class="mini-btn danger" data-del-travel="${i}" title="Remove travel dates">✕</button>
          </div>
        </div>
      `;
      }).join("");
      tripEditorEl.innerHTML = `
        <div class="trip-form-hdr">🏔️ Upcoming Big Days / Events <span class="source-sub" style="font-weight:400;">(optional)</span></div>
        <div class="source-sub" style="font-size:11px; margin-top:-3px;">AI decides build &amp; taper timing automatically from your fitness &amp; recovery.</div>
        ${evRows ? `<div class="travel-list">${evRows}</div>` : ""}
        <input type="text" id="newEventName" maxlength="60" placeholder="e.g. Sun Run under 50m, Spearhead Traverse" />
        <input type="text" id="newEventNote" maxlength="140" placeholder="Optional note (e.g. current 10K ~54m, priority)" />
        <div class="trip-form-row">
          <input type="date" id="newEventDate" title="Event date" />
          <button type="button" class="mini-btn active" id="addEventBtn">+ Add</button>
        </div>
        <div class="trip-form-hdr" style="margin-top:8px;">✈️ Upcoming Travel Dates <span class="source-sub" style="font-weight:400;">(optional)</span></div>
        <div class="source-sub" style="font-size:11px; margin-top:-3px;">Tap <b>Limited / Active</b> on any trip so the AI knows if exercise is reduced or high-volume (e.g. ski trip).</div>
        ${trvRows ? `<div class="travel-list">${trvRows}</div>` : ""}
        <input type="text" id="newTravelLabel" maxlength="48" placeholder="Label (e.g. Work trip, Japan ski trip)" />
        <input type="text" id="newTravelNote" maxlength="140" placeholder="Optional note (e.g. 18d skiing, +16h jet lag)" />
        <div class="trip-form-row">
          <select id="newTravelKind" title="Trip activity level">
            <option value="limited">Limited food &amp; exercise</option>
            <option value="active">Active / Ski trip</option>
          </select>
        </div>
        <div class="trip-form-row">
          <input type="date" id="newTravelStart" title="Start date" />
          <input type="date" id="newTravelEnd" title="End date" />
          <button type="button" class="mini-btn active" id="addTravelBtn">+ Add</button>
        </div>
      `;
    }
  } else {
    const evPillsHtml = events.map((ev) => `
      <div class="trip-preview-pill">
        <span>🏔️ <b>${esc(ev.name)}</b> · ${ev.statusLabel}</span>
        <span class="source-sub">${formatShortDate(ev.date)}</span>
        ${ev.note ? `<span class="trip-note-sub">${esc(ev.note)}</span>` : ""}
      </div>
    `).join("");
    const travelPillsHtml = travels.map((tr) => {
      const isAct = tr.kind === "active";
      const whenTxt = tr.state === "in_progress"
        ? "In progress"
        : (tr.state === "upcoming" ? `in ${tr.daysUntilStart}d` : "Just returned");
      return `<div class="travel-preview-pill">
        <span>${isAct ? "🎿" : "✈️"} <b>${esc(tr.label)}</b> · ${formatShortDate(tr.start_date)}–${formatShortDate(tr.end_date)}</span>
        <span class="travel-chip ${isAct ? "active-trip" : ""}">${isAct ? "Active / Ski" : "Limited"} · ${whenTxt}</span>
        ${tr.note ? `<span class="trip-note-sub">${esc(tr.note)}</span>` : ""}
      </div>`;
    }).join("");
    previewEl.innerHTML = evPillsHtml + travelPillsHtml + (goals.length
      ? goals.map((g, i) => `<div class="pgoal-pill"><span class="pgoal-num">${i + 1}</span><span>${g}</span></div>`).join("")
      : ((!events.length && !travels.length) ? `<div class="empty-hint" style="margin-bottom:10px;">No persistent AI goals set yet — tap <b>+ Add Goals</b> to guide your AI Coach &amp; reports.</div>` : ""));
  }
}

document.addEventListener("click", (e) => {
  const addEvBtn = e.target && e.target.closest ? e.target.closest("#addEventBtn") : null;
  if (addEvBtn) {
    const name = (document.getElementById("newEventName")?.value || "").trim().slice(0, 60);
    const date = (document.getElementById("newEventDate")?.value || "").trim().slice(0, 10);
    const note = (document.getElementById("newEventNote")?.value || "").trim().slice(0, 140);
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      alert("Enter an event name and valid date.");
      return;
    }
    draftEvents.push(note ? { id: `ev_${Date.now()}`, name, date, note } : { id: `ev_${Date.now()}`, name, date });
    draftEvents.sort((a, b) => a.date.localeCompare(b.date));
    renderPersonalGoalsSection();
    return;
  }
  const delEvBtn = e.target && e.target.closest ? e.target.closest("[data-del-event]") : null;
  if (delEvBtn) {
    const idx = Number(delEvBtn.dataset.delEvent);
    if (!isNaN(idx) && idx >= 0 && idx < draftEvents.length) {
      draftEvents.splice(idx, 1);
      renderPersonalGoalsSection();
    }
    return;
  }
  const toggleTrvKindBtn = e.target && e.target.closest ? e.target.closest("[data-toggle-travel-kind]") : null;
  if (toggleTrvKindBtn) {
    const idx = Number(toggleTrvKindBtn.dataset.toggleTravelKind);
    if (!isNaN(idx) && idx >= 0 && idx < draftTravel.length) {
      draftTravel[idx].kind = draftTravel[idx].kind === "active" ? "limited" : "active";
      renderPersonalGoalsSection();
    }
    return;
  }
  const addTrvBtn = e.target && e.target.closest ? e.target.closest("#addTravelBtn") : null;
  if (addTrvBtn) {
    const lbl = (document.getElementById("newTravelLabel")?.value || "").trim().slice(0, 48) || "Travel";
    const s = (document.getElementById("newTravelStart")?.value || "").trim().slice(0, 10);
    const en = (document.getElementById("newTravelEnd")?.value || "").trim().slice(0, 10);
    const kind = document.getElementById("newTravelKind")?.value === "active" ? "active" : "limited";
    const note = (document.getElementById("newTravelNote")?.value || "").trim().slice(0, 140);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(en) || en < s) {
      alert("Pick a valid travel start and end date (end on or after start).");
      return;
    }
    draftTravel.push(note ? { id: `trv_${Date.now()}`, label: lbl, start_date: s, end_date: en, kind, note } : { id: `trv_${Date.now()}`, label: lbl, start_date: s, end_date: en, kind });
    draftTravel.sort((a, b) => a.start_date.localeCompare(b.start_date));
    renderPersonalGoalsSection();
    return;
  }
  const delTrvBtn = e.target && e.target.closest ? e.target.closest("[data-del-travel]") : null;
  if (delTrvBtn) {
    const idx = Number(delTrvBtn.dataset.delTravel);
    if (!isNaN(idx) && idx >= 0 && idx < draftTravel.length) {
      draftTravel.splice(idx, 1);
      renderPersonalGoalsSection();
    }
    return;
  }
  const tBtn = e.target && e.target.closest ? e.target.closest("#togglePersonalGoalsBtn") : null;
  if (tBtn) {
    editingPersonalGoals = !editingPersonalGoals;
    if (editingPersonalGoals) {
      const existingEvs = Array.isArray(state.targetEvents) && state.targetEvents.length
        ? state.targetEvents
        : (state.targetTrip && state.targetTrip.name ? [state.targetTrip] : []);
      draftEvents = existingEvs.map((ev) => ({ ...ev }));
      draftTravel = Array.isArray(state.upcomingTravel) ? state.upcomingTravel.map((t) => ({ ...t })) : [];
    }
    renderPersonalGoalsSection();
    return;
  }
  const sBtn = e.target && e.target.closest ? e.target.closest("#savePersonalGoalsBtn") : null;
  if (sBtn) {
    const vals = Array.from(document.querySelectorAll(".pgoal-input"))
      .map((el) => el.value.trim())
      .filter(Boolean)
      .slice(0, 4);
    state.personalGoals = vals;

    // Also include a filled-but-unclicked event row if valid
    const pendingEvName = (document.getElementById("newEventName")?.value || "").trim().slice(0, 60);
    const pendingEvDate = (document.getElementById("newEventDate")?.value || "").trim().slice(0, 10);
    const pendingEvNote = (document.getElementById("newEventNote")?.value || "").trim().slice(0, 140);
    if (pendingEvName && /^\d{4}-\d{2}-\d{2}$/.test(pendingEvDate)) {
      draftEvents.push(pendingEvNote ? { id: `ev_${Date.now()}`, name: pendingEvName, date: pendingEvDate, note: pendingEvNote } : { id: `ev_${Date.now()}`, name: pendingEvName, date: pendingEvDate });
    }
    const seenEv = new Set();
    state.targetEvents = draftEvents
      .filter((ev) => {
        if (!ev || !ev.name || !/^\d{4}-\d{2}-\d{2}$/.test(ev.date)) return false;
        const k = `${ev.name.toLowerCase()}|${ev.date}`;
        if (seenEv.has(k)) return false;
        seenEv.add(k);
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 8);
    state.targetTrip = state.targetEvents[0] || null;

    // Also include a filled-but-unclicked travel row if valid
    const pendingLbl = (document.getElementById("newTravelLabel")?.value || "").trim().slice(0, 48) || "Travel";
    const pendingS = (document.getElementById("newTravelStart")?.value || "").trim().slice(0, 10);
    const pendingE = (document.getElementById("newTravelEnd")?.value || "").trim().slice(0, 10);
    const pendingKind = document.getElementById("newTravelKind")?.value === "active" ? "active" : "limited";
    const pendingNote = (document.getElementById("newTravelNote")?.value || "").trim().slice(0, 140);
    if (/^\d{4}-\d{2}-\d{2}$/.test(pendingS) && /^\d{4}-\d{2}-\d{2}$/.test(pendingE) && pendingE >= pendingS) {
      draftTravel.push(pendingNote ? { id: `trv_${Date.now()}`, label: pendingLbl, start_date: pendingS, end_date: pendingE, kind: pendingKind, note: pendingNote } : { id: `trv_${Date.now()}`, label: pendingLbl, start_date: pendingS, end_date: pendingE, kind: pendingKind });
    }
    state.upcomingTravel = draftTravel
      .filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.start_date) && /^\d{4}-\d{2}-\d{2}$/.test(t.end_date) && t.end_date >= t.start_date)
      .sort((a, b) => a.start_date.localeCompare(b.start_date))
      .slice(0, 8);
    markConfigPending();
    editingPersonalGoals = false;
    renderPersonalGoalsSection();
  }
});


function fmtTelemetryDur(sec) {
  if (sec === null || sec === undefined || isNaN(Number(sec))) return "";
  const s = Math.max(0, Math.round(Number(sec)));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function renderTelemetryBlock(history) {
  if (!Array.isArray(history) || !history.length) return "";
  const wfLabel = {
    morning_sleep: "Morning Sync",
    daily_sync: "Daily Sync",
    rebuild_master: "Rebuild",
    manual: "Manual",
  };
  const evLabel = {
    schedule: "Auto",
    workflow_dispatch: "Forced",
    push: "Log Push",
    manual: "Manual",
  };
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const latest = history[0];
  const latestHasFail = Array.isArray(latest.failed) && latest.failed.length > 0;
  const latestHasWarn = (Array.isArray(latest.ai_errors) && latest.ai_errors.length > 0) || latest.ai_tier_ok === false;
  const sumDotCls = latestHasFail ? "err" : (latestHasWarn ? "warn" : "ok");
  const sumDur = fmtTelemetryDur(latest.duration_sec);
  const sumNote = latestHasFail
    ? `Failed: ${latest.failed.join(", ")}`
    : (latestHasWarn ? `${latest.ai_calls || 0} AI · retries` : `${latest.ai_calls || 0} AI`);

  const rowsHtml = history.map((r) => {
    const hasFail = Array.isArray(r.failed) && r.failed.length > 0;
    const errs = Array.isArray(r.ai_errors) ? r.ai_errors : [];
    const hasWarn = errs.length > 0 || r.ai_tier_ok === false;
    const dotCls = hasFail ? "err" : (hasWarn ? "warn" : "ok");
    const wf = wfLabel[r.workflow] || r.workflow || "Sync";
    const ev = evLabel[r.event] || r.event || "";
    const dur = fmtTelemetryDur(r.duration_sec);
    const models = Array.isArray(r.ai_models) && r.ai_models.length ? r.ai_models.join(", ") : "";
    const aiLine = r.ai_calls > 0
      ? `${r.ai_calls} AI${models ? ` · ${models}` : ""}${r.ai_tier_ok === false ? " (fallback)" : ""}`
      : "No AI calls";
    const badges = [
      ...(hasFail ? [`<span class="tel-pill err">✕ ${esc(r.failed.join(", "))}</span>`] : []),
      ...errs.slice(0, 3).map((e) => `<span class="tel-pill warn">⚠ ${esc(e)}</span>`),
    ].join("");
    return `
      <div class="tel-row">
        <div class="tel-left">
          <div class="tel-head">
            <span class="tel-dot ${dotCls}"></span>
            <span class="tel-wf">${esc(wf)}</span>
            ${ev ? `<span class="tel-ev">${esc(ev)}</span>` : ""}
          </div>
          <div class="tel-sub">${esc(aiLine)}</div>
          ${badges ? `<div class="tel-pills">${badges}</div>` : ""}
        </div>
        <div class="tel-right" title="${r.at ? new Date(r.at).toLocaleString() : ""}">
          <div class="tel-time">${formatRelativeTime(r.at)}</div>
          ${dur ? `<div class="tel-dur">${dur}</div>` : ""}
        </div>
      </div>
    `;
  }).join("");

  return `
    <details class="telemetry-details">
      <summary class="telemetry-summary">
        <span class="tel-sum-left"><span class="tel-dot ${sumDotCls}"></span>Sync & AI Telemetry (${history.length})</span>
        <span class="tel-sum-right">${formatRelativeTime(latest.at)}${sumDur ? ` · ${sumDur}` : ""} · ${esc(sumNote)}</span>
      </summary>
      <div class="telemetry-list">${rowsHtml}</div>
    </details>
  `;
}

function renderSourcesPanel() {
  const toggleBtn = document.getElementById("toggleSourcesBtn");
  const card = document.getElementById("sourcesCard");
  const statusDataPeek = state.syncStatus && state.syncStatus.sources;
  const hasAnyError = statusDataPeek && Object.values(statusDataPeek).some((s) => s && s.status === "error");
  toggleBtn.textContent = (hasAnyError ? "⚠ " : "") + (showingSources ? "▴ Hide" : "▾ Show");
  toggleBtn.classList.toggle("active", showingSources);
  toggleBtn.classList.toggle("has-error", Boolean(hasAnyError));
  card.classList.toggle("hidden", !showingSources);

  const listEl = document.getElementById("sourcesList");
  listEl.innerHTML = "";
  const statusData = state.syncStatus && state.syncStatus.sources;
  if (!statusData) {
    listEl.innerHTML = `<div class="empty-hint">Sync with GitHub to load source status.</div>`;
    return;
  }

  const syncableSources = new Set(["garmin", "cronometer", "weather"]);
  ["garmin", "weather", "cronometer", "manual", "master"].forEach((key) => {
    const s = statusData[key];
    if (!s) return;
    const updatedTs = s.last_updated || s.last_checked;
    const checkedTs = s.last_checked;
    const showChecked = Boolean(
      checkedTs && s.last_updated && (Date.parse(checkedTs) - Date.parse(s.last_updated)) > 120000
    );
    const row = document.createElement("div");
    const isErr = s.status === "error";
    row.className = "source-row" + (isErr ? " source-error" : "");
    const btnHtml = syncableSources.has(key)
      ? `<button type="button" class="mini-btn source-sync-btn" data-sync-source="${key}" ${forceSyncBusy ? "disabled" : ""} title="Sync only ${s.label} (fast, no AI call)">↻</button>`
      : "";
    row.innerHTML = `
      <div>
        <div class="source-name">${s.label}${isErr ? ` <span class="sync-err-badge">⚠ Failed</span>` : ""}</div>
        <div class="source-sub">${s.mode}${s.days ? ` · ${s.days}d` : ""}</div>
      </div>
      <div class="source-right-wrap">
        <div class="source-right" title="New data landed: ${updatedTs ? new Date(updatedTs).toLocaleString() : "Never"}${checkedTs ? ` | Last polled: ${new Date(checkedTs).toLocaleString()}` : ""}">
          <div class="source-time">Data ${formatRelativeTime(updatedTs)}</div>
          <div class="source-date">thru ${formatShortDate(s.latest_date)}</div>
          ${showChecked ? `<div class="source-checked">Checked ${formatRelativeTime(checkedTs)}</div>` : ""}
        </div>
        ${btnHtml}
      </div>
    `;
    listEl.appendChild(row);
  });
  listEl.querySelectorAll("[data-sync-source]").forEach((btn) => {
    btn.onclick = () => runSourceSync(btn.dataset.syncSource);
  });
  const hist = state.syncStatus && state.syncStatus.run_history;
  const telHtml = renderTelemetryBlock(hist);
  if (telHtml) listEl.insertAdjacentHTML("beforeend", telHtml);
}

async function runSourceSync(source = "all") {
  if (forceSyncBusy) return;
  forceSyncBusy = true;
  const allBtn = document.getElementById("forceSyncAllBtn");
  const msgEl = document.getElementById("forceSyncMsg");
  if (allBtn) allBtn.disabled = true;
  document.querySelectorAll("[data-sync-source]").forEach((b) => { b.disabled = true; });
  const setMsg = (txt, cls = "") => {
    if (!msgEl) return;
    msgEl.textContent = txt;
    msgEl.className = "force-msg" + (cls ? ` ${cls}` : "");
  };
  try {
    const res = source === "all"
      ? await forceSyncAllSources((txt) => setMsg(txt))
      : await forceSyncSource(source, (txt) => setMsg(txt));
    setMsg(res.msg, res.ok ? "ok" : "err");
  } catch (err) {
    setMsg("Sync failed: " + (err.message || err), "err");
  } finally {
    forceSyncBusy = false;
    if (allBtn) allBtn.disabled = false;
    document.querySelectorAll("[data-sync-source]").forEach((b) => { b.disabled = false; });
    renderSourcesPanel();
  }
}

export function openSourcesDrawer() {
  showingSources = true;
  const noteInp = document.getElementById("dailyNoteInput");
  if (noteInp && document.activeElement !== noteInp) {
    noteInp.value = (state.notesByDate && state.notesByDate[curDate]) || "";
  }

  renderPersonalGoalsSection();
  renderSourcesPanel();
  document.getElementById("sourcesSection").scrollIntoView({ behavior: "smooth" });
}

export function renderLogTab() {
  normalizeConfig();
  const curDate = appView.currentDate;
  const maxD = maxAllowedDateStr();
  const picker = document.getElementById("datePicker");
  picker.max = maxD;
  picker.value = curDate;
  document.getElementById("dateLabel").textContent = formatDisplayDate(curDate);
  document.getElementById("nextDay").disabled = curDate >= maxD;

  const addMetricBtn = document.getElementById("toggleAddMetricBtn");
  addMetricBtn.textContent = addingMetric ? "✕ Close" : "+ Add";
  addMetricBtn.classList.toggle("active", addingMetric);
  document.getElementById("addMetricBox").classList.toggle("hidden", !addingMetric);

  const editMetricsBtn = document.getElementById("toggleEditMetricsBtn");
  editMetricsBtn.textContent = editingMetrics ? "✓ Done" : "✎ Edit";
  editMetricsBtn.classList.toggle("active", editingMetrics);

  const addTagBtn = document.getElementById("toggleAddTagBtn");
  addTagBtn.textContent = addingTag ? "✕ Close" : "+ Add";
  addTagBtn.classList.toggle("active", addingTag);
  document.getElementById("addTagBox").classList.toggle("hidden", !addingTag);

  const orgBtn = document.getElementById("toggleEditTagsBtn");
  orgBtn.textContent = editingTags ? "✓ Done" : "✎ Organize";
  orgBtn.classList.toggle("active", editingTags);
  document.getElementById("addCategoryBar").classList.toggle("hidden", !editingTags);

  renderCategorySelect();

  const dayMetrics = state.metricsByDate[curDate] || {};
  const mList = document.getElementById("metricsList");
  mList.innerHTML = "";
  const isCore = (m) => ["mood", "energy_level", "water", "coffees", "alcoholic_drinks"].includes(m);
  const archivedMetricSet = new Set(state.archivedMetrics || []);
  const activeMetrics = state.knownMetrics.filter((m) => !archivedMetricSet.has(m));

  activeMetrics.forEach((metric, aIdx) => {
    const mCfg = getMetricConfig(metric);
    const val = dayMetrics[metric] ?? "";

    if (editingMetrics) {
      const row = document.createElement("div");
      row.className = "metric-row edit-card";
      const top = document.createElement("div");
      top.className = "metric-top";
      const nameEl = document.createElement("span");
      nameEl.className = "metric-name";
      nameEl.textContent = metric.replace(/_/g, " ");

      const orderCtrls = document.createElement("div");
      orderCtrls.className = "cat-controls";
      const up = document.createElement("button");
      up.className = "mini-btn"; up.textContent = "↑"; up.disabled = aIdx <= 0;
      up.onclick = () => {
        const i1 = state.knownMetrics.indexOf(activeMetrics[aIdx - 1]);
        const i2 = state.knownMetrics.indexOf(metric);
        if (i1 >= 0 && i2 >= 0) {
          [state.knownMetrics[i1], state.knownMetrics[i2]] = [state.knownMetrics[i2], state.knownMetrics[i1]];
          markConfigPending();
        }
      };
      const dn = document.createElement("button");
      dn.className = "mini-btn"; dn.textContent = "↓"; dn.disabled = aIdx >= activeMetrics.length - 1;
      dn.onclick = () => {
        const i1 = state.knownMetrics.indexOf(metric);
        const i2 = state.knownMetrics.indexOf(activeMetrics[aIdx + 1]);
        if (i1 >= 0 && i2 >= 0) {
          [state.knownMetrics[i1], state.knownMetrics[i2]] = [state.knownMetrics[i2], state.knownMetrics[i1]];
          markConfigPending();
        }
      };
      orderCtrls.append(up, dn);

      if (!isCore(metric)) {
        const renBtn = document.createElement("button");
        renBtn.className = "mini-btn"; renBtn.textContent = "Rename";
        renBtn.onclick = () => {
          const raw = prompt(`Rename metric "${metric}" (preserves all history):`, metric);
          if (!raw) return;
          const clean = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
          if (!clean || clean === metric) return;
          if (isCore(clean)) { alert(`"${clean}" is a reserved core metric name.`); return; }
          if (state.knownMetrics.includes(clean)) {
            if (!confirm(`Metric "${clean}" already exists. Merge all "${metric}" history into "${clean}"?`)) return;
          }
          renameMetric(metric, clean);
        };
        orderCtrls.appendChild(renBtn);
      }

      const archBtn = document.createElement("button");
      archBtn.className = "mini-btn warn"; archBtn.textContent = "Archive";
      archBtn.title = "Hide from daily Log tab (keeps all history)";
      archBtn.onclick = () => archiveMetric(metric);
      orderCtrls.appendChild(archBtn);

      top.append(nameEl, orderCtrls);

      const ctrls = document.createElement("div");
      ctrls.className = "metric-edit-controls";

      const typeSel = document.createElement("select");
      typeSel.innerHTML = `<option value="number">Numeric</option><option value="scale">Scale (1–10)</option>`;
      typeSel.value = mCfg.type;
      typeSel.onchange = () => {
        state.metricConfig[metric] = typeSel.value === "scale"
          ? { ...mCfg, type: "scale", min: 1, max: 10 }
          : { ...mCfg, type: "number", step: mCfg.step || 1 };
        markConfigPending();
      };
      ctrls.appendChild(typeSel);

      if (mCfg.type === "number") {
        const lbl = document.createElement("label");
        lbl.className = "step-wrap"; lbl.textContent = "±";
        const inp = document.createElement("input");
        inp.type = "number"; inp.step = "any"; inp.min = "0.01"; inp.value = mCfg.step;
        inp.onchange = () => {
          const p = Number(inp.value);
          state.metricConfig[metric] = { ...mCfg, type: "number", step: p > 0 ? cleanFloat(p) : 1 };
          markConfigPending();
        };
        lbl.appendChild(inp);
        ctrls.appendChild(lbl);
      }

      if (!isCore(metric)) {
        const unitInp = document.createElement("input");
        unitInp.type = "text"; unitInp.placeholder = "Unit"; unitInp.value = mCfg.unit || "";
        unitInp.onchange = () => {
          state.metricConfig[metric] = { ...mCfg, unit: unitInp.value.trim() };
          markConfigPending();
        };

        const catSel = document.createElement("select");
        OVERVIEW_CATEGORIES.forEach((c) => {
          const opt = document.createElement("option");
          opt.value = c.key; opt.textContent = c.title;
          if (c.key === mCfg.category) opt.selected = true;
          catSel.appendChild(opt);
        });
        catSel.onchange = () => {
          state.metricConfig[metric] = { ...mCfg, category: catSel.value };
          markConfigPending();
        };

        const chartSel = document.createElement("select");
        chartSel.innerHTML = `<option value="auto">Auto</option><option value="line">Line</option><option value="bar">Bar</option>`;
        chartSel.value = mCfg.chart || "auto";
        chartSel.onchange = () => {
          state.metricConfig[metric] = { ...mCfg, chart: chartSel.value };
          markConfigPending();
        };

        ctrls.append(unitInp, catSel, chartSel);
      }

      row.append(top, ctrls);
      mList.appendChild(row);
      return;
    }

    if (mCfg.type === "scale") {
      const card = document.createElement("div");
      card.className = "metric-row scale-card";
      const top = document.createElement("div");
      top.className = "metric-top";
      const nameEl = document.createElement("span");
      nameEl.className = "metric-name"; nameEl.textContent = metric.replace(/_/g, " ");
      const badge = document.createElement("span");
      badge.className = "scale-val"; badge.textContent = val !== "" ? `${val} / 10` : "–";
      top.append(nameEl, badge);

      const grid = document.createElement("div");
      grid.className = "scale-grid";
      for (let n = 1; n <= 10; n++) {
        const btn = document.createElement("button");
        btn.className = "scale-btn" + (val !== "" && Number(val) === n ? " active" : "");
        btn.textContent = n;
        btn.onclick = () => setMetricValue(metric, val !== "" && Number(val) === n ? "" : n);
        grid.appendChild(btn);
      }
      card.append(top, grid);
      mList.appendChild(card);
    } else {
      const step = mCfg.step;
      const unitStr = mCfg.unit ? ` ${mCfg.unit}` : "";
      const isZeroDefault = val === "" && ZERO_DEFAULT_METRICS.includes(metric);
      const row = document.createElement("div");
      row.className = "metric-row";
      row.innerHTML = `
        <div class="metric-label-wrap">
          <span class="metric-name"></span>
          <span class="step-hint">±${step}${unitStr}</span>
        </div>
        <div class="stepper">
          <button data-act="dec">−</button>
          <input type="number" step="any" class="${isZeroDefault ? "default-zero" : ""}" value="${isZeroDefault ? 0 : val}" placeholder="–" />
          <button data-act="inc">+</button>
        </div>
      `;
      row.querySelector(".metric-name").textContent = metric.replace(/_/g, " ");
      const input = row.querySelector("input");
      const updateInput = (v) => {
        if (v === "" || v === null || isNaN(Number(v))) { setMetricValue(metric, ""); input.value = ""; }
        else { const c = cleanFloat(Number(v)); setMetricValue(metric, c); input.value = c; }
      };
      row.querySelector('[data-act="dec"]').onclick = () => updateInput(Math.max(0, (Number(input.value) || 0) - step));
      row.querySelector('[data-act="inc"]').onclick = () => updateInput((Number(input.value) || 0) + step);
      input.onchange = () => updateInput(input.value);
      mList.appendChild(row);
    }
  });

  if (editingMetrics && state.archivedMetrics.length > 0) {
    const archSec = document.createElement("div");
    archSec.className = "archived-box";
    const hdr = document.createElement("div");
    hdr.className = "archived-title";
    hdr.textContent = `Archived Metrics (${state.archivedMetrics.length}) — history preserved`;
    archSec.appendChild(hdr);
    state.archivedMetrics.forEach((m) => {
      const row = document.createElement("div");
      row.className = "archived-row";
      const lbl = document.createElement("span");
      lbl.textContent = m.replace(/_/g, " ");
      const restBtn = document.createElement("button");
      restBtn.className = "mini-btn";
      restBtn.textContent = "Restore";
      restBtn.onclick = () => unarchiveMetric(m);
      row.append(lbl, restBtn);
      archSec.appendChild(row);
    });
    mList.appendChild(archSec);
  }

  // Tags
  const dayTags = new Set(state.tagsByDate[curDate] || []);
  const archivedTagSet = new Set(state.archivedTags || []);
  const activeTags = state.knownTags.filter((t) => !archivedTagSet.has(t));
  const tContainer = document.getElementById("tagsContainer");
  tContainer.innerHTML = "";
  const customCats = state.categories.filter((c) => c !== "Uncategorized");

  const promptRenameTag = (tag) => {
    const raw = prompt(`Rename tag "${tag}" (preserves all history):`, tag);
    if (!raw) return;
    const clean = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (!clean || clean === tag) return;
    if (state.knownTags.includes(clean)) {
      if (!confirm(`Tag "${clean}" already exists. Merge all "${tag}" history into "${clean}"?`)) return;
    }
    renameTag(tag, clean);
  };

  state.categories.forEach((cat) => {
    const catTags = activeTags.filter((t) => (state.tagCategories[t] || "Uncategorized") === cat).sort();
    if (!editingTags && !catTags.length) return;

    const sec = document.createElement("div");
    sec.className = "cat-section";
    const header = document.createElement("div");
    header.className = "cat-header";
    const title = document.createElement("div");
    title.className = "cat-title"; title.textContent = cat;
    header.appendChild(title);

    if (editingTags && cat !== "Uncategorized") {
      const idx = customCats.indexOf(cat);
      const ctrls = document.createElement("div");
      ctrls.className = "cat-controls";

      const up = document.createElement("button");
      up.className = "mini-btn"; up.textContent = "↑"; up.disabled = idx <= 0;
      up.onclick = () => { [state.categories[idx - 1], state.categories[idx]] = [state.categories[idx], state.categories[idx - 1]]; markConfigPending(); };

      const dn = document.createElement("button");
      dn.className = "mini-btn"; dn.textContent = "↓"; dn.disabled = idx >= customCats.length - 1;
      dn.onclick = () => { [state.categories[idx], state.categories[idx + 1]] = [state.categories[idx + 1], state.categories[idx]]; markConfigPending(); };

      const ren = document.createElement("button");
      ren.className = "mini-btn"; ren.textContent = "Rename";
      ren.onclick = () => {
        const next = prompt("Rename category:", cat);
        const clean = next ? next.trim() : "";
        if (!clean || clean === cat) return;
        if (state.categories.some((c) => c.toLowerCase() === clean.toLowerCase())) { alert("Category already exists."); return; }
        state.categories = state.categories.map((c) => (c === cat ? clean : c));
        Object.keys(state.tagCategories).forEach((t) => { if (state.tagCategories[t] === cat) state.tagCategories[t] = clean; });
        markConfigPending();
      };

      const del = document.createElement("button");
      del.className = "mini-btn danger"; del.textContent = "Delete";
      del.onclick = () => {
        state.categories = state.categories.filter((c) => c !== cat);
        Object.keys(state.tagCategories).forEach((t) => { if (state.tagCategories[t] === cat) state.tagCategories[t] = "Uncategorized"; });
        markConfigPending();
      };
      ctrls.append(up, dn, ren, del);
      header.appendChild(ctrls);
    }

    sec.appendChild(header);

    if (!editingTags) {
      const grid = document.createElement("div");
      grid.className = "tags-grid";
      catTags.forEach((tag) => {
        const btn = document.createElement("button");
        btn.className = "tag-chip" + (dayTags.has(tag) ? " active" : "");
        btn.textContent = tag.replace(/_/g, " ");
        btn.onclick = () => {
          if (dayTags.has(tag)) dayTags.delete(tag); else dayTags.add(tag);
          state.tagsByDate[curDate] = Array.from(dayTags).sort();
          if (dayTags.size > 0) ensureZeroDefaults(curDate);
          markPending(curDate);
        };
        grid.appendChild(btn);
      });
      sec.appendChild(grid);
    } else if (!catTags.length) {
      const hint = document.createElement("div");
      hint.className = "empty-hint"; hint.textContent = "No tags yet — move tags here using the dropdowns.";
      sec.appendChild(hint);
    } else {
      const list = document.createElement("div");
      list.className = "tag-move-list";
      catTags.forEach((tag) => {
        const row = document.createElement("div");
        row.className = "tag-move-row";
        const nameEl = document.createElement("span");
        nameEl.className = "tag-move-name";
        nameEl.textContent = tag.replace(/_/g, " ");

        const ctrls = document.createElement("div");
        ctrls.className = "tag-row-ctrls";

        const sel = document.createElement("select");
        state.categories.forEach((c) => {
          const opt = document.createElement("option");
          opt.value = c; opt.textContent = c; if (c === cat) opt.selected = true;
          sel.appendChild(opt);
        });
        sel.onchange = () => { state.tagCategories[tag] = sel.value; markConfigPending(); };

        const role = getTagRole(tag);
        const roleBtn = document.createElement("button");
        roleBtn.className = `mini-btn tag-role-btn role-${role}`;
        roleBtn.textContent = role === "build" ? "Build" : (role === "limit" ? "Limit" : "Context");
        roleBtn.title = "Habit role for Weekly Balance & Forming/Slipping mirror (tap to cycle)";
        roleBtn.onclick = () => {
          const next = role === "build" ? "limit" : (role === "limit" ? "context" : "build");
          if (!state.tagRoles || typeof state.tagRoles !== "object") state.tagRoles = {};
          state.tagRoles[tag] = next;
          markConfigPending();
        };

        const renBtn = document.createElement("button");
        renBtn.className = "mini-btn"; renBtn.textContent = "✎"; renBtn.title = "Rename tag (preserves history)";
        renBtn.onclick = () => promptRenameTag(tag);

        const archBtn = document.createElement("button");
        archBtn.className = "mini-btn warn"; archBtn.textContent = "Archive"; archBtn.title = "Hide from daily Log tab (keeps history)";
        archBtn.onclick = () => archiveTag(tag);

        ctrls.append(roleBtn, sel, renBtn, archBtn);
        row.append(nameEl, ctrls);
        list.appendChild(row);
      });
      sec.appendChild(list);
    }
    tContainer.appendChild(sec);
  });

  if (editingTags && state.archivedTags.length > 0) {
    const archSec = document.createElement("div");
    archSec.className = "archived-box";
    const hdr = document.createElement("div");
    hdr.className = "archived-title";
    hdr.textContent = `Archived Tags (${state.archivedTags.length}) — history preserved`;
    archSec.appendChild(hdr);
    state.archivedTags.forEach((tag) => {
      const row = document.createElement("div");
      row.className = "archived-row";
      const lbl = document.createElement("span");
      lbl.textContent = tag.replace(/_/g, " ");
      const ctrls = document.createElement("div");
      ctrls.className = "cat-controls";
      const renBtn = document.createElement("button");
      renBtn.className = "mini-btn"; renBtn.textContent = "✎"; renBtn.title = "Rename & restore tag";
      renBtn.onclick = () => promptRenameTag(tag);
      const restBtn = document.createElement("button");
      restBtn.className = "mini-btn"; restBtn.textContent = "Restore";
      restBtn.onclick = () => unarchiveTag(tag);
      ctrls.append(renBtn, restBtn);
      row.append(lbl, ctrls);
      archSec.appendChild(row);
    });
    tContainer.appendChild(archSec);
  }

  const noteInp = document.getElementById("dailyNoteInput");
  if (noteInp && document.activeElement !== noteInp) {
    noteInp.value = (state.notesByDate && state.notesByDate[curDate]) || "";
  }

  renderPersonalGoalsSection();
  renderSourcesPanel();
}

export function initLogTab() {
  const picker = document.getElementById("datePicker");
  picker.addEventListener("click", () => { if (typeof picker.showPicker === "function") { try { picker.showPicker(); } catch (_) {} } });
  picker.onchange = (e) => setCurrentDate(e.target.value);

  document.getElementById("prevDay").onclick = () => shiftCurrentDate(-1);
  document.getElementById("nextDay").onclick = () => shiftCurrentDate(1);
  document.getElementById("todayBtn").onclick = () => setCurrentDate(localDateStr(0));

  document.getElementById("toggleAddMetricBtn").onclick = () => {
    addingMetric = !addingMetric; renderLogTab();
    if (addingMetric) document.getElementById("newMetricInput").focus();
  };
  document.getElementById("toggleEditMetricsBtn").onclick = () => { editingMetrics = !editingMetrics; renderLogTab(); };
  document.getElementById("toggleAddTagBtn").onclick = () => {
    addingTag = !addingTag; renderLogTab();
    if (addingTag) document.getElementById("newTagInput").focus();
  };
  document.getElementById("toggleEditTagsBtn").onclick = () => { editingTags = !editingTags; renderLogTab(); };
  document.getElementById("toggleSourcesBtn").onclick = () => { showingSources = !showingSources; renderSourcesPanel(); };

  const typeSel = document.getElementById("newMetricType");
  const stepWrap = document.getElementById("newMetricStepWrap");
  typeSel.onchange = () => stepWrap.classList.toggle("hidden", typeSel.value === "scale");

  // Auto-suggest category when typing common metric names like "weight"
  document.getElementById("newMetricInput").addEventListener("input", (e) => {
    const v = e.target.value.toLowerCase();
    const catSel = document.getElementById("newMetricCat");
    const chartSel = document.getElementById("newMetricChart");
    if (v.includes("weight") || v.includes("mass") || v.includes("fat")) {
      catSel.value = "vitals";
      chartSel.value = "line";
    }
  });

  const addMetric = () => {
    const name = document.getElementById("newMetricInput").value.trim().toLowerCase().replace(/\s+/g, "_");
    if (!name) return;
    const step = Number(document.getElementById("newMetricStep").value);
    const unit = document.getElementById("newMetricUnit").value.trim();
    const category = document.getElementById("newMetricCat").value || "mind_env";
    const chart = document.getElementById("newMetricChart").value || "auto";

    if (!state.knownMetrics.includes(name)) state.knownMetrics.push(name);
    state.archivedMetrics = (state.archivedMetrics || []).filter((m) => m !== name);
    state.metricConfig[name] = typeSel.value === "scale"
      ? { type: "scale", min: 1, max: 10, unit, category, chart }
      : { type: "number", step: step > 0 ? cleanFloat(step) : 1, unit, category, chart };

    document.getElementById("newMetricInput").value = "";
    document.getElementById("newMetricUnit").value = "";
    document.getElementById("newMetricStep").value = "1";
    markConfigPending();
  };

  const addCat = () => {
    const raw = document.getElementById("newCatInput").value.trim();
    if (!raw) return;
    const formatted = raw.charAt(0).toUpperCase() + raw.slice(1);
    if (!state.categories.some((c) => c.toLowerCase() === formatted.toLowerCase())) {
      state.categories.splice(state.categories.indexOf("Uncategorized"), 0, formatted);
      markConfigPending();
    }
    document.getElementById("newCatInput").value = "";
  };

  const addTag = () => {
    const name = document.getElementById("newTagInput").value.trim().toLowerCase().replace(/\s+/g, "_");
    const cat = document.getElementById("newTagCategory").value || "Uncategorized";
    if (!name) return;
    if (!state.knownTags.includes(name)) { state.knownTags.push(name); state.knownTags.sort(); }
    state.archivedTags = (state.archivedTags || []).filter((t) => t !== name);
    state.tagCategories[name] = cat;
    document.getElementById("newTagInput").value = "";
    markConfigPending();
  };

  document.getElementById("addMetricBtn").onclick = addMetric;
  document.getElementById("addCatBtn").onclick = addCat;
  document.getElementById("addTagBtn").onclick = addTag;
  document.getElementById("newMetricInput").addEventListener("keydown", (e) => { if (e.key === "Enter") addMetric(); });
  document.getElementById("newCatInput").addEventListener("keydown", (e) => { if (e.key === "Enter") addCat(); });
  document.getElementById("newTagInput").addEventListener("keydown", (e) => { if (e.key === "Enter") addTag(); });

  const noteInp = document.getElementById("dailyNoteInput");
  if (noteInp) {
    noteInp.addEventListener("input", () => { setDailyNote(appView.currentDate, noteInp.value, true); });
    noteInp.addEventListener("change", () => { setDailyNote(appView.currentDate, noteInp.value, false); });
    noteInp.addEventListener("blur", () => { setDailyNote(appView.currentDate, noteInp.value, false); });
  }

  document.getElementById("forceSyncAllBtn").onclick = () => runSourceSync("all");
}