export function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

export function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

export function fmtClock(h) {
  if (h === null || h === undefined || isNaN(Number(h))) return "—";
  const norm = ((Number(h) % 24) + 24) % 24;
  let hh = Math.floor(norm);
  const mm = Math.round((norm - hh) * 60);
  if (mm === 60) hh = (hh + 1) % 24;
  const ap = hh >= 12 ? "p" : "a";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  const mStr = mm === 60 ? "00" : String(mm).padStart(2, "0");
  return `${h12}:${mStr}${ap}`;
}

export function fmtVal(val, unit = "", isBinary = false) {
  if (val === null || val === undefined || val === "") return isBinary ? "No" : "—";
  if (isBinary) return Number(val) >= 1 ? "Yes" : "No";
  const n = Number(val);
  if (isNaN(n)) return String(val);
  if (unit === "" && Math.abs(n) >= 1000) return Math.round(n).toLocaleString();
  const s = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  if (["h", "m", "%", "°C", "/10", "L", "g"].includes(unit)) return `${s}${unit}`;
  return `${s}${unit ? " " + unit : ""}`;
}

export function renderMarkdownLite(raw) {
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
