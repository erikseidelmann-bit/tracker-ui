import { state } from "./state.js";

export function renderInsightsTab() {
  const container = document.getElementById("view-insights");
  const data = state.insightsData;

  if (!data) {
    const src = (state.syncStatus && state.syncStatus.sources) || {};
    const garminDays = (src.garmin && src.garmin.days) || 0;
    const nutrDays = (src.cronometer && src.cronometer.days) || 0;
    const manualDays = (src.manual && src.manual.days) || 0;
    container.innerHTML = `
      <div class="section-header"><h2>Data Insights</h2></div>
      <div class="sources-card">
        <div class="source-name" style="font-size:15px; margin-bottom:6px;">Phase 2 Ready: Correlation Engine</div>
        <div class="source-sub" style="line-height:1.5; margin-bottom:12px;">
          Once <code>analyze.py</code> generates <code>insights_data.json</code> in <code>personal_tracker</code>, this tab will automatically populate with:
        </div>
        <div class="source-row">
          <div><div class="source-name">Same-Day & Next-Day Correlations</div><div class="source-sub">What habits, sleep, nutrition & weather predict Mood, Energy & HRV</div></div>
        </div>
        <div class="source-row">
          <div><div class="source-name">Healthy Baseline Comparisons</div><div class="source-sub">Your 30-day rolling averages vs. clinical & demographic norms</div></div>
        </div>
        <div class="source-row">
          <div><div class="source-name">AI Summary & Recommendations</div><div class="source-sub">Weekly takeaways grounded in your dataset</div></div>
        </div>
        <div class="source-sub" style="margin-top:10px;">
          Current dataset: ${garminDays}d Garmin · ${nutrDays}d Cronometer · ${manualDays}d Manual logs
        </div>
      </div>
    `;
    return;
  }

  // Auto-renders once analyze.py begins publishing insights_data.json
  const corrHtml = (data.correlations || []).slice(0, 12).map((c) => `
    <div class="source-row">
      <div>
        <div class="source-name">${c.label || `${c.x} → ${c.y}`}</div>
        <div class="source-sub">${c.lag ? "Next-day lag" : "Same-day"} · n=${c.n}</div>
      </div>
      <div class="source-right">
        <div class="source-time">${c.r > 0 ? "+" : ""}${Number(c.r).toFixed(2)}</div>
      </div>
    </div>
  `).join("");

  container.innerHTML = `
    <div class="section-header"><h2>Top Correlations</h2></div>
    <div class="sources-card">${corrHtml || `<div class="empty-hint">Not enough overlapping days yet.</div>`}</div>
  `;
}