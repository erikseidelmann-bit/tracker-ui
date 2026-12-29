export const GEMINI_KEY_STORAGE = "tracker_gemini_key";

const MODEL_CHAINS = {
  deep: ["gemini-helium", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
  fast: ["gemini-3.5-flash-lite", "gemini-helium", "gemini-3.6-flash"],
};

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

export async function callGeminiDirect({
  systemInstruction,
  contents,
  mode = "deep",
  responseMimeType = null,
  responseSchema = null,
  maxOutputTokens = 2048,
  temperature = 0.3,
  onStatus = null,
}) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new Error("Add your Gemini API key in Settings (or above) first.");
  if (!navigator.onLine) throw new Error("You are offline — reconnect to call Gemini.");

  const models = MODEL_CHAINS[mode] || MODEL_CHAINS.deep;
  let lastErr = "Gemini request failed.";

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    if (onStatus) onStatus(i === 0 ? `Generating with ${model}…` : `Busy — trying ${model}…`);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const isG4 = model.startsWith("gemini-4-") || model.startsWith("gemini-helium");
    const genCfg = {
      maxOutputTokens: isG4 ? Math.max(maxOutputTokens, 4096) : maxOutputTokens,
    };
    if (!isG4 && temperature !== null) genCfg.temperature = temperature;
    if (responseMimeType) genCfg.responseMimeType = responseMimeType;
    if (responseSchema) genCfg.responseSchema = responseSchema;

    const body = {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig: genCfg,
    };

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(body),
      });
      if (res.status === 429 || res.status === 503 || res.status === 500 || res.status === 404) {
        lastErr = `${model} unavailable (HTTP ${res.status}).`;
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
