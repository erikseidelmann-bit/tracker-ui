export function parseCSVLine(line) {
  const res = [];
  let cur = "", inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === "," && !inQ) { res.push(cur); cur = ""; }
    else cur += ch;
  }
  res.push(cur);
  return res;
}

function b64Decode(str) {
  return decodeURIComponent(escape(atob(str.replace(/\n/g, ""))));
}

function b64Encode(str) {
  return btoa(unescape(encodeURIComponent(str)));
}

export async function ghGet(config, path) {
  const url = `https://api.github.com/repos/${config.owner}/${config.repo}/contents/${path}`;
  const res = await fetch(url, {
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: "application/vnd.github+json"
    }
  });
  if (res.status === 404) return { content: "", sha: null };
  if (!res.ok) throw new Error(`GitHub GET ${path}: ${res.status}`);
  const json = await res.json();
  return { content: b64Decode(json.content), sha: json.sha };
}

export async function ghPut(config, path, content, sha, message) {
  const url = `https://api.github.com/repos/${config.owner}/${config.repo}/contents/${path}`;
  const body = { message, content: b64Encode(content) };
  if (sha) body.sha = sha;
  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`GitHub PUT ${path}: ${res.status}`);
}

export async function ghDispatchWorkflow(config, workflowFile, ref = "main", inputs = null) {
  const url = `https://api.github.com/repos/${config.owner}/${config.repo}/actions/workflows/${workflowFile}/dispatches`;
  const payload = inputs ? { ref, inputs } : { ref };
  return fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
}

export async function lookupLiveCity(lat, lon) {
  if (!navigator.onLine) return "";
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`;
    const res = await fetch(url);
    if (!res.ok) return "";
    const data = await res.json();
    return data.city || data.locality || data.principalSubdivision || "";
  } catch (_) {
    return "";
  }
}