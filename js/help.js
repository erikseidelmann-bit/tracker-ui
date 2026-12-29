const HELP_SECTIONS = [
  {
    id: "usage",
    tab: "App Guide",
    title: "How to Use the App",
    items: [
      {
        term: "Log Tab (Daily Entry)",
        body: "Tap +/- or 1–10 bars for Metrics and tap chips for Tags. Everything saves offline immediately (works on flights and in the backcountry). Tap Sync with GitHub when online to push your logs and pull fresh Garmin, weather, and AI updates."
      },
      {
        term: "Add, Edit, Rename & Archive",
        body: "Use + Add to create new metrics or tags. Tap ✎ Edit (Metrics) or ✎ Organize (Tags) to reorder items, move tags between categories, rename them without losing historical CSV data (renaming onto an existing name merges history), or Archive retired items to hide them while keeping past data."
      },
      {
        term: "Goals (AI Context) on Log Tab",
        body: "Enter 2–4 plain-text personal goals and sync. These persist across days and steer your AI Coach, 1D–90D Insights reports, 7-Day Weather Planner, and Chart Lab's automatic ✨ AI Goal Views."
      },
      {
        term: "Cronometer CSV Upload (⚙ Settings)",
        body: "Export Daily Nutrition Summary (dailysummary.csv) from Cronometer and upload it inside ⚙ Settings. The app smart-merges new days into GitHub without overwriting older history."
      },
      {
        term: "GPS Weather Pin (📍)",
        body: "Captures your current city/coordinates for today's local weather and Home vs. Traveling splits. Tap it whenever you change cities."
      }
    ]
  },
  {
    id: "overview",
    tab: "Overview",
    title: "Overview, Goals, Colors & Rest Mode",
    items: [
      {
        term: "Daily Goals Pill & Auto / Manual / Off Modes",
        body: "Tap the goals pill at the top of Overview to see every target counted today. In 🎯 Goals & Layout, toggle Main (show on category card), Pill (count in top X/Y goals pill), and Top (pin to the Top Rings right under Readiness & Vitals) independently for any metric. Each metric can be set to Auto (dynamic: Active Burn follows Readiness Strain, Calories In follows Garmin Burn − 350 kcal deficit with editable offset, Steps & Sleep follow Garmin dynamic targets), Manual (fixed ≥ or ≤ target), or Off (excluded from the Goals pill while keeping drill-down 30D Norm/RDA grading)."
      },
      {
        term: "Rest Mode (🛡️ Protected)",
        body: "Protects your streaks on recovery, sick, injury, or travel days. Missing a target on a protected day bridges your streak across that date instead of resetting it to 0. Toggle manually via 🛡️ Rest Mode, or trigger automatically with the tags: sick, transit_day, injured, or rest_day."
      },
      {
        term: "Color Tiers (Red / Orange / Green / Gold ✦ / Blue)",
        body: "Red = Short of target; Orange = Close; Green = Hit target or inside your normal range; Gold ✦ = Crushed it (standout day); Blue = Neutral context (weather, or tags logged without an explicit goal). Tags stay neutral by default unless you opt a specific tag into a Manual goal (≥ 1 to build, ≤ 0 to avoid) in 🎯 Goals & Layout."
      },
      {
        term: "Auto-Grading Priority (Why Unconfigured Metrics Still Have Colors)",
        body: "Each metric is graded using the first rule that applies: (1) Your Custom Goal or Garmin Dynamic Target → (2) Built-in Clinical/RDA Target (vitamins, minerals, sleep stages) → (3) Your Personal 30-Day Normal Band (HRV, RHR, stress, respiration) → (4) Neutral Blue."
      },
      {
        term: "Readiness & Vitals Score (Push / Steady / Recovery)",
        body: "A 0–100 daily recovery snapshot indicating whether to push hard, train steady, or prioritize recovery. Contributing factors: overnight HRV vs. your 30D baseline, Resting HR vs. 30D baseline, Sleep Score & duration, Peak Body Battery, overnight stress/SpO2/respiration, 7D Sleep Bank, recent 3-day workout load, and PMC Form. Tap the card to expand the individual contributor bars."
      },
      {
        term: "5-Vital Strip, Symptom Radar & Strain Sweet Spot",
        body: "The 5-Vital Strip gives a quick check/flag readout of overnight recovery. Symptom/Strain Radar only pops up when 2+ overnight vitals drop together (an early warning for illness or overreaching). Strain Sweet Spot suggests today's exertion band based on morning recovery."
      }
    ]
  },
  {
    id: "metrics",
    tab: "Metrics",
    title: "Sleep, Biometrics & Derived Metrics",
    items: [
      {
        term: "7D Sleep Bank / Sleep Debt (sleep_bank_7d)",
        body: "Rolling 7-day total of (hours slept minus Garmin's Sleep Need, or 7.5h if unavailable). Negative numbers mean accumulated sleep debt (e.g., -2.9h); positive numbers mean a sleep surplus."
      },
      {
        term: "Sleep Efficiency & Stages",
        body: "Efficiency is time asleep divided by time in bed (85%+ is solid; 95%+ is gold). Deep sleep drives physical repair, REM supports memory and focus, and Light makes up the baseline rest."
      },
      {
        term: "HRV (Heart Rate Variability)",
        body: "Milliseconds of variation between heartbeats overnight. Higher relative to your own 30-day baseline signals stronger parasympathetic (rest-and-digest) recovery; sharp drops flag fatigue, alcohol, late meals, or illness."
      },
      {
        term: "RHR (Resting Heart Rate)",
        body: "Lowest overnight heart rate (bpm). Lower is generally better for aerobic fitness; a spike of +3 to +5 bpm above your 30-day average is a classic early sign of systemic strain or getting sick."
      },
      {
        term: "Body Battery, Stress, SpO2 & Respiration",
        body: "Body Battery (0–100) estimates energy reserves charged during sleep and drained by stress/activity. Stress (0–100) tracks sympathetic nervous-system load (lower is calmer). SpO2 is blood oxygen saturation (95%+ normal). Respiration is overnight breaths per minute."
      },
      {
        term: "Net Calories (net_kcal)",
        body: "Cronometer Calories In minus Garmin Total Burn on food-logged days. Negative = daily calorie deficit; positive = surplus. Useful as a relative daily gauge, though wearable burn estimates can drift by a few hundred kcal."
      },
      {
        term: "Weight Trend EMA (weight_trend)",
        body: "Exponential Moving Average of your weigh-ins that bridges gaps up to 7 days. Smooths out normal 2–4 lb water, sodium, and glycogen swings so you can see your true weight trajectory."
      },
      {
        term: "Implied TDEE (implied_tdee)",
        body: "Real maintenance calorie burn estimated directly from your logged food intake and Weight Trend change over 14–21 days—ignoring wearable calorie errors. Unlocks automatically once you have 6+ food logs and weigh-ins spanning 7+ days."
      },
      {
        term: "Fitness (CTL), Fatigue (ATL) & Form (pmc_form)",
        body: "Endurance Performance Management Chart (PMC) metrics built from your activity load. Fitness (CTL) is your ~42-day aerobic base; Fatigue (ATL) is your ~7-day recent strain; Form (TSB = CTL − ATL) measures freshness. Mildly negative Form (-5 to -20) is normal productive building; deeply negative risks burnout; positive Form means fresh and tapered."
      },
      {
        term: "Vert Gain & Zone 1–2 Aerobic",
        body: "Daily and rolling 7-day elevation gain (meters) plus minutes spent in Heart Rate Zones 1–2 from Garmin activities—key durability markers for long ski-touring and alpine days."
      }
    ]
  },
  {
    id: "charts",
    tab: "Chart Lab",
    title: "Chart Lab & Statistics Terms",
    items: [
      {
        term: "r (Correlation, e.g., r = -0.18 or +0.62)",
        body: "Measures how strongly two metrics move together, from -1.0 to +1.0. Positive (+) means both rise together; negative (−) means as one rises, the other falls. Rough guide: |r| under 0.20 = noise/negligible, 0.20–0.35 = weak, 0.35–0.55 = moderate, over 0.55 = strong. (Chart Lab uses Pearson r; Deep Stats correlations use Spearman rank r.)"
      },
      {
        term: "n (Sample Size, e.g., n = 20)",
        body: "Number of overlapping days where both metrics had logged values. Small samples (n < 15) fluctuate wildly by chance; 30+ days is reliable; 60+ days is high confidence."
      },
      {
        term: "p (p-value, e.g., p = 0.02)",
        body: "Probability that an observed correlation happened purely by luck. Lower is stronger; p < 0.05 is the standard threshold for statistical significance."
      },
      {
        term: "β (Standardized Beta) & CV R²",
        body: "Used in Confounder-Stripped Drivers and the Forecaster. β shows the isolated effect of one habit while holding all other habits constant. CV R² is the percentage of day-to-day variation the model can actually predict on unseen days."
      },
      {
        term: "Smoothing (Raw / 7D / 14D EMA)",
        body: "Raw plots exact daily numbers. 7D plots a 7-day rolling average to calm noisy metrics like HRV or steps. 14D EMA applies a weighted moving average that emphasizes recent days while staying smooth across gaps."
      },
      {
        term: "Lag Shift (Lag 0d, A leads +1d to +3d, -2d)",
        body: "Shifts Series A in time relative to Series B to test delayed effects. Example: set Series A = Alcohol, Series B = HRV, and Lag = A leads +1d to see how tonight's drinks affect tomorrow's HRV."
      },
      {
        term: "Event Markers (Tag Overlay)",
        body: "Draws pink vertical dashed lines on days a chosen tag was logged and prints a split summary comparing Series A's average on tag days vs. non-tag days."
      },
      {
        term: "✨ AI Goal Views vs. 🎛️ Custom vs. + Save View",
        body: "Purple ✨ pills auto-generate from your Log tab Goals whenever you update them. 🎛️ Custom is your remembered freeform scratchpad. + Save View pins any chart setup permanently to your preset bar."
      }
    ]
  },
  {
    id: "insights",
    tab: "Insights & ML",
    title: "Insights, AI, Deep Stats & Lab",
    items: [
      {
        term: "Brief (1D / 7D / 30D / 90D) & AI Coach",
        body: "Overview's AI Coach gives a quick daily nudge; Insights Brief delivers deeper reports across 1D (tactical check-in + 7-Day Weather Exercise Planner), 7D (weekly), 30D (monthly), and 90D (quarterly). Use ↻ Refresh buttons one at a time to regenerate."
      },
      {
        term: "Watchlist & Trend Shifts",
        body: "Proactive alerts for recurring micronutrient gaps (e.g., low Fiber or Magnesium), workout-day fueling shortfalls, and quiet 14-day baseline drifts. Tap ✕ to dismiss alerts you want to ignore."
      },
      {
        term: "Deep Stats: Correlations & Triage",
        body: "Tests Same-Day, Delayed (1–3D lag), and Consistency (7–21D rolling average) links. Badges note whether a pattern 'Holds at home ✓' or is 'Travel-linked ⚠️'. Tap 🔎 Plot to open it in Chart Lab, or ✕ False to hide spurious links (restorable under False)."
      },
      {
        term: "Confounder-Stripped Drivers & Synergies",
        body: "Drivers uses a multivariate Ridge model to separate true causes from coincidences (e.g., isolating alcohol from late bedtimes). Synergies flags 2-habit combos whose combined effect is bigger than the sum of each alone."
      },
      {
        term: "Cliffs & Sweet Spots, Bounce-Back & Regime Shifts",
        body: "Cliffs/Sweet Spots bin a habit (e.g., sleep hours or drinks) to find your exact tipping point. Bounce-Back Curves show how many days your vitals take to recover after big workouts, travel, or poor sleep. Regime Shifts pinpoint exact calendar dates when a long-term baseline changed."
      },
      {
        term: "ML Tab (Forecaster, Anatomy, Archetypes, Pixel Mosaic)",
        body: "Forecaster lets you slide tonight's choices to simulate tomorrow's Sleep, HRV, and Energy. Day Anatomy contrasts your top 18% vs. bottom 18% days. Archetypes groups days into recurring life modes. Pixel Mosaic shows a 90-day color heatmap (tap any square to jump to that date)."
      },
      {
        term: "Lab Tab (N-of-1 Experiments & Warming Up)",
        body: "Run structured self-trials (e.g., 14 days no late caffeine) comparing a Baseline period against an Active period with optional Washout days (transition days excluded from scoring) and automatic statistical verdicts. Patterns Warming Up shows how many logged days remain before deeper models reach full statistical power."
      },
      {
        term: "Coach Tab & Two-Way Workout Log",
        body: "Dedicated 4th bottom tab that builds time-boxed workouts using your shared Mastermind brain (today's readiness verdict, 7-day weather planner, recent Garmin load, and strength history). Tap '✓ Log This Workout' to save offline-first to workout_log.json so tomorrow's Yesterday Recap, AI Coach, and 7D/30D reports account for muscular fatigue that Garmin HR misses."
      },
      {
        term: "Multi-Day Streak Lags (Delayed Correlations)",
        body: "Scans 2–3+ consecutive-day runs (like 3 nights of drinks, short sleep, or heavy load) and 3-day cumulative doses against outcomes 3–10 days later, clustered into distinct non-overlapping calendar episodes (≥3 episodes spaced ≥4 days apart) with pre→post shifts, Benjamini-Hochberg FDR, and home-only checks."
      },
      {
        term: "5-Pillar Weekly Balance & Habit Momentum Mirror",
        body: "Scores Recovery, Fitness, Nutrition (adherence-neutral across logged days + hydration), Mind, and Habits over the last 7 completed days vs. prior 7 days. Tap the card on Overview to expand 1-line diagnostics, 14-day Forming ↑ / Slipping ↓ habits (classify tags as Build, Limit, or Context under Log → ✎ Organize), and your Body Recomp strip (weight, EMA trend, 14D delta, implied TDEE)."
      },
      {
        term: "Auto-Zero Counter Logging",
        body: "On the Log tab, Water, Coffees, and Alcoholic Drinks start visually at 0 (muted) without needing a separate button. Once you log or change any metric or tag for that day, any untouched zero-default counter is saved as 0. Days where you log or change nothing stay completely unlogged (NaN / no input)."
      },
      {
        term: "1-Line Daily Context Note",
        body: "Optional short note on the Log tab saved offline-first to manual_notes.csv. Fed directly into Morning Mastermind, Yesterday Recap, and Coach context so HRV drops or fatigue have real-life explanations."
      },
      {
        term: "Upcoming Big Events & Travel Dates",
        body: "Add multiple target events/big days (with optional notes for baseline/priority) and upcoming travel date ranges under Log → Goals. There is no fixed taper length — the AI decides build vs. taper timing dynamically from your live fitness, PMC Form, HRV, and sleep bank. Toggle each travel block between Limited (reduced healthy food & exercise) and Active / Ski (high daily physical volume with travel food/jet lag) so every AI surface — Morning Mastermind, 7-Day Planner, 90D Quarterly Report, Coach, Ask Your Data, and Morning Push — shares the exact same calendar."
      },
      {
        term: "Morning Push Digest (ntfy.sh)",
        body: "Optional phone push notification sent once each morning right after sleep-triggered Garmin sync & AI refresh finish. Shows your Readiness score, AI Coach note, today's weather workout window, and active trip countdown. Configure via the NTFY_TOPIC (and optional NTFY_TOKEN) secrets in GitHub Actions."
      }
    ]
  }
];

let activeHelpCat = "all";
let helpQuery = "";

function renderHelpBody() {
  const tabsEl = document.getElementById("helpCatTabs");
  const listEl = document.getElementById("helpBodyList");
  if (!tabsEl || !listEl) return;

  const tabs = [{ id: "all", tab: "All" }, ...HELP_SECTIONS.map((s) => ({ id: s.id, tab: s.tab }))];
  tabsEl.innerHTML = tabs.map((t) =>
    `<button class="pill-tab ${activeHelpCat === t.id ? "active" : ""}" data-hcat="${t.id}">${t.tab}</button>`
  ).join("");
  tabsEl.querySelectorAll("[data-hcat]").forEach((b) => {
    b.onclick = () => { activeHelpCat = b.dataset.hcat; renderHelpBody(); };
  });

  const q = helpQuery.trim().toLowerCase();
  const blocks = [];

  HELP_SECTIONS.forEach((sec) => {
    if (activeHelpCat !== "all" && sec.id !== activeHelpCat) return;
    const matched = sec.items.filter((it) =>
      !q || it.term.toLowerCase().includes(q) || it.body.toLowerCase().includes(q) || sec.title.toLowerCase().includes(q)
    );
    if (!matched.length) return;
    blocks.push(`
      <div class="help-sec">
        <div class="help-sec-title">${sec.title}</div>
        ${matched.map((it) => `
          <div class="help-item">
            <div class="help-term">${it.term}</div>
            <div class="help-def">${it.body}</div>
          </div>
        `).join("")}
      </div>
    `);
  });

  listEl.innerHTML = blocks.length
    ? blocks.join("")
    : `<div class="empty-hint" style="padding:18px 0; text-align:center;">No glossary entries match "${helpQuery.replace(/</g, "&lt;")}".</div>`;
}

export function initHelpModal() {
  const modal = document.getElementById("helpModal");
  const openBtn = document.getElementById("helpBtn");
  const closeBtn = document.getElementById("closeHelp");
  const searchEl = document.getElementById("helpSearch");
  if (!modal || !openBtn) return;

  const open = () => {
    renderHelpBody();
    modal.classList.add("open");
  };
  const close = () => modal.classList.remove("open");

  openBtn.onclick = open;
  if (closeBtn) closeBtn.onclick = close;
  modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
  if (searchEl) {
    searchEl.oninput = (e) => {
      helpQuery = e.target.value;
      renderHelpBody();
    };
  }
}
