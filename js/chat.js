import { state, localDateStr, getMergedDay } from "./state.js";

const GEMINI_KEY_STORAGE = "tracker_gemini_key";
const MODEL_CHAINS = {
  deep: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
  fast: ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"],
};
const STARTER_PROMPTS = [
  "Why did my HRV or recovery dip recently?",
  "How does my sleep this week compare to the last 4 weeks?",
  "What's the biggest bottleneck for my current goals?",
  "What do my highest-energy days have in common?",
];

let chatHistory = [];   // [{ role: "user"|"model", text, model? }]
let chatMode = "deep";  // "deep" | "fast"
let chatBusy = false;
let initialized = false;

export function getGeminiApiKey() {
  try { return (localStorage.getItem(GEMINI_KEY_STORAGE) || "").trim(); } catch (_) { return ""; }
}

export function setGeminiApiKey(key) {
  try {
    const clean = String(key || "").trim();
    if (clean) localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    else localStorage.removeItem(GEMINI_KEY_STORAGE);
  } catch (_) {}
}

function shiftDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function round1(v) {
  if (v === null || v === undefined || v === "" || isNaN(Number(v))) return undefined;
  return Math.round(Number(v) * 10) / 10;
}

function round0(v) {
  if (v === null || v === undefined || v === "" || isNaN(Number(v))) return undefined;
  return Math.round(Number(v));
}

function avgArr(arr, digits = 1) {
  const nums = arr.filter((x) => x !== undefined && x !== null && !isNaN(Number(x))).map(Number);
  if (!nums.length) return undefined;
  const m = nums.reduce((a, b) => a + b, 0) / nums.length;
  const f = Math.pow(10, digits);
  return Math.round(m * f) / f;
}

function buildCompactDataContext() {
  const today = localDateStr(0);
  const ins = state.insightsData || {};

  // 1. Compact 45-day daily log (live-merged with unsynced local edits)
  const daily45 = [];
  for (let i = 44; i >= 0; i--) {
    const ds = shiftDate(today, -i);
    const day = getMergedDay(ds);
    const v = (day && day.v) || {};
    const meta = (day && day.meta) || {};
    const row = { d: ds };
    const set = (k, val) => { if (val !== undefined && val !== null && val !== "") row[k] = val; };

    set("slp_h", round1(v.sleep_hours));
    set("slp_sc", round0(v.sleep_score));
    set("hrv", round0(v.hrv));
    set("rhr", round0(v.rhr));
    set("bb", round0(v.body_battery_max));
    set("str", round0(v.stress_avg));
    set("steps", round0(v.steps));
    set("act_m", round0(v.intensity_mins));
    set("kcal_in", round0(v.calories_in));
    set("kcal_tot", round0(v.total_kcal));
    set("prot", round0(v.protein_g));
    set("fib", round0(v.fiber_g));
    set("h2o", round1(v.water_l));
    set("cof", round0(v.coffees));
    set("alc", round0(v.alcohol));
    set("wt", round1(v.manual_weight ?? v.weight));
    set("mood", round1(v.mood));
    set("nrg", round1(v.energy));
    set("sun", round1(v.sunshine_hours));
    set("city", meta.city || undefined);

    if (day && Array.isArray(day.tags) && day.tags.length) row.tags = day.tags;
    if (day && Array.isArray(day.activities) && day.activities.length) {
      row.wk = day.activities.map((a) => `${a.name}${a.duration_min ? ` ${Math.round(a.duration_min)}m` : ""}`);
    }
    if (Object.keys(row).length > 1) daily45.push(row);
  }

  // 2. Compact 14-week weekly rollups across up to 98 days
  const weekBuckets = new Map();
  for (let i = 97; i >= 0; i--) {
    const ds = shiftDate(today, -i);
    const day = getMergedDay(ds);
    const v = (day && day.v) || {};
    const [y, m, d] = ds.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const monOffset = (dt.getDay() + 6) % 7;
    const wkStart = shiftDate(ds, -monOffset);
    if (!weekBuckets.has(wkStart)) {
      weekBuckets.set(wkStart, {
        wk: wkStart, slp: [], hrv: [], rhr: [], steps: [], act: [],
        kcal: [], prot: [], alc: [], mood: [], nrg: [], wt: [], workouts: 0, days: 0,
      });
    }
    const b = weekBuckets.get(wkStart);
    const hasAny = v.sleep_hours != null || v.steps != null || v.hrv != null || v.mood != null || v.calories_in != null;
    if (hasAny) b.days++;
    if (v.sleep_hours != null) b.slp.push(v.sleep_hours);
    if (v.hrv != null) b.hrv.push(v.hrv);
    if (v.rhr != null) b.rhr.push(v.rhr);
    if (v.steps != null) b.steps.push(v.steps);
    if (v.intensity_mins != null) b.act.push(v.intensity_mins);
    if (v.calories_in != null) b.kcal.push(v.calories_in);
    if (v.protein_g != null) b.prot.push(v.protein_g);
    if (v.alcohol != null) b.alc.push(v.alcohol);
    if (v.mood != null) b.mood.push(v.mood);
    if (v.energy != null) b.nrg.push(v.energy);
    if ((v.manual_weight ?? v.weight) != null) b.wt.push(v.manual_weight ?? v.weight);
    if (day && Array.isArray(day.activities)) b.workouts += day.activities.length;
  }

  const weekly14 = Array.from(weekBuckets.values())
    .filter((b) => b.days > 0)
    .slice(-14)
    .map((b) => {
      const o = { wk: b.wk, d: b.days };
      const set = (k, val) => { if (val !== undefined) o[k] = val; };
      set("slp_h", avgArr(b.slp, 1));
      set("hrv", avgArr(b.hrv, 0));
      set("rhr", avgArr(b.rhr, 0));
      set("steps", avgArr(b.steps, 0));
      set("act_m", avgArr(b.act, 0));
      set("kcal", avgArr(b.kcal, 0));
      set("prot", avgArr(b.prot, 0));
      set("alc_tot", b.alc.length ? Math.round(b.alc.reduce((a, c) => a + Number(c), 0) * 10) / 10 : undefined);
      set("mood", avgArr(b.mood, 1));
      set("nrg", avgArr(b.nrg, 1));
      set("wt", avgArr(b.wt, 1));
      if (b.workouts) o.wk_cnt = b.workouts;
      return o;
    });

  // 3. Key verified analytics from insights_data.json
  const watchlist = (ins.watchlist || []).slice(0, 8).map((w) => ({
    title: w.title, severity: w.severity, detail: w.detail,
  }));
  const correlations = (ins.correlations || []).slice(0, 10).map((c) => ({
    headline: c.headline, window: c.window_label, r: c.r, n: c.n, detail: c.detail,
  }));
  const shifts = ((ins.regime_shifts && ins.regime_shifts.shifts) || []).slice(0, 6).map((s) => ({
    metric: s.label, date: s.shift_date, before: s.before_mean, after: s.after_mean, pct: s.pct_change,
  }));
  const goals = Array.isArray(state.personalGoals) ? state.personalGoals.filter(Boolean).slice(0, 6) : [];
  const goalsCfg = state.goals || {};

  return {
    as_of_local_date: today,
    personal_goals: goals,
    numeric_targets: goalsCfg,
    latest_coach: ins.daily_nudge ? { date: ins.daily_nudge.as_of_date, message: ins.daily_nudge.message } : null,
    active_watchlist: watchlist,
    top_correlations: correlations,
    regime_shifts: shifts,
    weekly_summary_14w: weekly14,
    daily_log_45d: daily45,
  };
}

function escapeHtml(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderMarkdownLite(raw) {
  const safe = escapeHtml(raw);
  const lines = safe.split(/\r?\n/);
  let html = "";
  let inList = false;
  for (const line of lines) {
    const m = line.match(/^\s*[-*•]\s+(.*)$/);
    const formatted = (m ? m[1] : line)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
    if (m) {
      if (!inList) { html += '<ul class="ask-ul">'; inList = true; }
      html += `<li>${formatted}</li>`;
    } else {
      if (inList) { html += "</ul>"; inList = false; }
      if (formatted.trim()) html += `<p class="ask-p">${formatted}</p>`;
    }
  }
  if (inList) html += "</ul>";
  return html || `<p class="ask-p">${safe}</p>`;
}

async function queryGeminiChat(userText, onStatus) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new Error("Add your Gemini API key below (or in Settings) first.");
  if (!navigator.onLine) throw new Error("You are offline — reconnect to chat with your data.");

  const ctx = buildCompactDataContext();
  const sysInst =
    "You are a candid, data-grounded personal health analyst answering questions about the user's own tracked health, Garmin, Cronometer, weather, and habit data. " +
    "Ground every number, date, and trend strictly in the JSON dataset provided in context. Never invent missing dates or stats; if data is sparse or missing, say so plainly. " +
    "Synthesize cross-signal patterns (sleep, HRV, RHR, workouts, nutrition, alcohol, travel, mood/energy) concisely in plain conversational prose or tight bullets.\n\n" +
    `<user_health_dataset>\n${JSON.stringify(ctx)}\n</user_health_dataset>`;

  const priorTurns = chatHistory.slice(-10).map((m) => ({
    role: m.role === "model" ? "model" : "user",
    parts: [{ text: m.text }],
  }));
  priorTurns.push({ role: "user", parts: [{ text: userText }] });

  const models = MODEL_CHAINS[chatMode] || MODEL_CHAINS.deep;
  let lastErr = "Gemini request failed.";

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    if (onStatus) onStatus(i === 0 ? `Analyzing with ${model}…` : `Busy — trying ${model}…`);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: sysInst }] },
      contents: priorTurns,
      generationConfig: { temperature: 0.3, maxOutputTokens: 1536 },
    };
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(body),
      });
      if (res.status === 429 || res.status === 503 || res.status === 500) {
        lastErr = `${model} temporarily unavailable (HTTP ${res.status}).`;
        continue;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (data && data.error && data.error.message) || `HTTP ${res.status}`;
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          throw new Error(`API key error (${res.status}): ${msg}`);
        }
        lastErr = `${model}: ${msg}`;
        continue;
      }
      const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      const text = parts.filter((p) => p && !p.thought && p.text).map((p) => p.text).join("").trim();
      if (!text) {
        lastErr = `${model} returned an empty response.`;
        continue;
      }
      return { text, model };
    } catch (err) {
      if (String(err.message || "").startsWith("API key error")) throw err;
      lastErr = err.message || String(err);
    }
  }
  throw new Error(lastErr);
}

function ensureModalDom() {
  if (document.getElementById("askDataModal")) return;
  const wrap = document.createElement("div");
  wrap.className = "modal ask-modal";
  wrap.id = "askDataModal";
  wrap.innerHTML = `
    <div class="modal-card ask-drawer">
      <div class="ask-head">
        <div>
          <div class="ask-title">💬 Ask Your Data</div>
          <div class="ask-sub">Live 45D daily + 14W trends + stats</div>
        </div>
        <div class="ask-head-actions">
          <div class="range-toggle ask-mode-toggle" title="Model tier">
            <button type="button" class="range-btn active" data-ask-mode="deep">Deep</button>
            <button type="button" class="range-btn" data-ask-mode="fast">Fast</button>
          </div>
          <button type="button" class="mini-btn" id="askClearBtn" title="Clear conversation">Clear</button>
          <button type="button" class="mini-btn" id="askCloseBtn" title="Close">✕</button>
        </div>
      </div>

      <div class="ask-key-bar hidden" id="askKeyBar">
        <div class="ask-key-note">Paste your free <b>Google AI Studio Gemini key</b> (stored locally on this device only):</div>
        <div class="ask-key-row">
          <input type="password" id="askInlineKeyInput" placeholder="AIza..." />
          <button type="button" class="organize-btn active" id="askInlineKeySave">Save</button>
        </div>
      </div>

      <div class="ask-messages" id="askMessages"></div>
      <div class="ask-status hidden" id="askStatus"></div>

      <form class="ask-input-row" id="askForm">
        <input type="text" id="askInput" placeholder="Ask about your sleep, HRV, workouts, diet…" autocomplete="off" />
        <button type="submit" class="organize-btn active" id="askSendBtn">Send</button>
      </form>
    </div>
  `;
  document.body.appendChild(wrap);

  wrap.addEventListener("click", (e) => {
    if (e.target === wrap) closeAskDataDrawer();
  });
  wrap.querySelector("#askCloseBtn").addEventListener("click", closeAskDataDrawer);
  wrap.querySelector("#askClearBtn").addEventListener("click", () => {
    chatHistory = [];
    renderMessages();
  });
  wrap.querySelectorAll("[data-ask-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      chatMode = btn.dataset.askMode || "deep";
      wrap.querySelectorAll("[data-ask-mode]").forEach((b) => b.classList.toggle("active", b.dataset.askMode === chatMode));
    });
  });
  wrap.querySelector("#askInlineKeySave").addEventListener("click", () => {
    const inp = wrap.querySelector("#askInlineKeyInput");
    const val = (inp.value || "").trim();
    if (!val) return;
    setGeminiApiKey(val);
    const settingsInp = document.getElementById("cfgGeminiKey");
    if (settingsInp) settingsInp.value = val;
    inp.value = "";
    syncKeyBar();
    wrap.querySelector("#askInput").focus();
  });
  wrap.querySelector("#askForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = wrap.querySelector("#askInput");
    const q = (inp.value || "").trim();
    if (!q || chatBusy) return;
    inp.value = "";
    await submitQuestion(q);
  });
}

function syncKeyBar() {
  const bar = document.getElementById("askKeyBar");
  if (!bar) return;
  bar.classList.toggle("hidden", Boolean(getGeminiApiKey()));
}

function renderMessages() {
  const box = document.getElementById("askMessages");
  if (!box) return;
  if (!chatHistory.length) {
    const chips = STARTER_PROMPTS.map(
      (p) => `<button type="button" class="ask-chip" data-ask-chip="${escapeHtml(p)}">${escapeHtml(p)}</button>`
    ).join("");
    box.innerHTML = `
      <div class="ask-empty">
        <div class="ask-empty-t">Ask anything about your last 45 days, 14-week trends, workouts, nutrition, or correlations.</div>
        <div class="ask-chips">${chips}</div>
      </div>
    `;
    box.querySelectorAll("[data-ask-chip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!chatBusy) submitQuestion(btn.dataset.askChip);
      });
    });
    return;
  }

  box.innerHTML = chatHistory.map((m) => `
    <div class="ask-msg ${m.role === "user" ? "user" : "model"} ${m.isError ? "error" : ""}">
      <div class="ask-bubble">
        ${m.role === "user" ? escapeHtml(m.text) : renderMarkdownLite(m.text)}
      </div>
      ${m.model ? `<div class="ask-meta">${escapeHtml(m.model)}</div>` : ""}
    </div>
  `).join("");
  box.scrollTop = box.scrollHeight;
}

async function submitQuestion(text) {
  if (!getGeminiApiKey()) {
    syncKeyBar();
    const status = document.getElementById("askStatus");
    if (status) {
      status.textContent = "Paste your Gemini API key above to ask questions.";
      status.classList.remove("hidden");
    }
    return;
  }
  chatBusy = true;
  const sendBtn = document.getElementById("askSendBtn");
  const statusEl = document.getElementById("askStatus");
  if (sendBtn) sendBtn.disabled = true;

  chatHistory.push({ role: "user", text });
  renderMessages();

  try {
    const res = await queryGeminiChat(text, (msg) => {
      if (statusEl) {
        statusEl.textContent = msg;
        statusEl.classList.remove("hidden");
      }
    });
    chatHistory.push({ role: "model", text: res.text, model: res.model });
  } catch (err) {
    chatHistory.push({ role: "model", text: `⚠️ ${err.message || "Request failed."}`, isError: true });
  } finally {
    chatBusy = false;
    if (sendBtn) sendBtn.disabled = false;
    if (statusEl) statusEl.classList.add("hidden");
    syncKeyBar();
    renderMessages();
  }
}

export function openAskDataDrawer(initialPrompt = "") {
  ensureModalDom();
  syncKeyBar();
  renderMessages();
  const modal = document.getElementById("askDataModal");
  if (modal) modal.classList.add("open");
  const inp = document.getElementById("askInput");
  if (initialPrompt && !chatBusy) {
    submitQuestion(initialPrompt);
  } else if (inp) {
    setTimeout(() => inp.focus(), 60);
  }
}

export function closeAskDataDrawer() {
  const modal = document.getElementById("askDataModal");
  if (modal) modal.classList.remove("open");
}

function wireSettingsGeminiField() {
  const inp = document.getElementById("cfgGeminiKey");
  if (!inp) return;
  inp.value = getGeminiApiKey();

  const saveBtn = document.getElementById("saveSettings");
  if (saveBtn && !saveBtn.dataset.geminiWired) {
    saveBtn.dataset.geminiWired = "1";
    saveBtn.addEventListener("click", () => {
      setGeminiApiKey(inp.value);
      syncKeyBar();
    });
  }

  const settingsModal = document.getElementById("settingsModal");
  if (settingsModal && !settingsModal.dataset.geminiObs) {
    settingsModal.dataset.geminiObs = "1";
    new MutationObserver(() => {
      if (settingsModal.classList.contains("open")) {
        inp.value = getGeminiApiKey();
      }
    }).observe(settingsModal, { attributes: true, attributeFilter: ["class"] });
  }
}

export function initAskData() {
  if (initialized) return;
  initialized = true;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      wireSettingsGeminiField();
      ensureModalDom();
    });
  } else {
    wireSettingsGeminiField();
    ensureModalDom();
  }
}
