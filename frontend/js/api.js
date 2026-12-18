/* All network access and the session token live here. */
import { API_BASE, SESSION_KEY } from "./config.js";
import { emit } from "./events.js";

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message); this.name = "ApiError"; this.status = status; this.code = code || null;
  }
}

/* HTTP Basic expects UTF-8 credentials; plain btoa() throws on non-Latin-1
   characters (for example a Bangla password). */
export function toBasicToken(email, password) {
  const bytes = new TextEncoder().encode(email + ":" + password);
  let binary = "";
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

/* Persistent login: the token lives in localStorage so closing the
   tab/browser and returning keeps the user signed in until explicit
   Logout or a 401. Sessions stored by older builds in sessionStorage
   are migrated on first read so nobody is kicked by the upgrade. */
export function getToken() {
  try {
    const token = localStorage.getItem(SESSION_KEY);
    if (token) return token;
    const legacy = sessionStorage.getItem(SESSION_KEY);
    if (legacy) {
      localStorage.setItem(SESSION_KEY, legacy);
      sessionStorage.removeItem(SESSION_KEY);
      return legacy;
    }
  } catch (_) { /* storage unavailable */ }
  return null;
}
export function setToken(token) {
  try { localStorage.setItem(SESSION_KEY, token); } catch (_) {}
  try { sessionStorage.removeItem(SESSION_KEY); } catch (_) {}
}
export function clearToken() {
  try { localStorage.removeItem(SESSION_KEY); } catch (_) {}
  try { sessionStorage.removeItem(SESSION_KEY); } catch (_) {}
}
export function hasToken() { return getToken() !== null; }

function authHeader() {
  const token = getToken();
  return token ? { Authorization: "Basic " + token } : {};
}

async function errorFrom(response) {
  let detail = "HTTP " + response.status;
  let code = null;
  try {
    const body = await response.json();
    detail = body.detail || body.message || detail;
    code = body.code || null;
  } catch (_) { /* body was not JSON */ }
  return new ApiError(detail, response.status, code);
}

/* A 401 while we hold a token means the session is no longer valid. */
function checkExpired(response) {
  if (response.status === 401 && hasToken()) emit("auth:expired");
}

async function request(path, options = {}, { json = true } = {}) {
  /* timeoutMs is opt-in (catalogue cold-start retries): a hung request
     must reject so callers can retry instead of showing Loading forever.
     Uploads/AI calls pass no timeout and keep their old behaviour. */
  const { timeoutMs, signal: externalSignal, ...fetchOptions } = options;
  const headers = { ...authHeader(), ...(options.headers || {}) };
  if (json && options.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  let controller = null;
  let timer = null;
  let signal = externalSignal;
  if (timeoutMs && typeof AbortController === "function") {
    controller = new AbortController();
    signal = controller.signal;
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener?.("abort", () => controller.abort(), { once: true });
    }
  }
  const fetchPromise = fetch(API_BASE + path, { ...fetchOptions, headers, signal });
  let response;
  try {
    if (timeoutMs) {
      response = await Promise.race([
        fetchPromise,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller?.abort();
            reject(new ApiError("Request timed out after "
              + Math.round(timeoutMs / 1000) + " seconds", 0, "TIMEOUT"));
          }, timeoutMs);
        })
      ]);
    } else {
      response = await fetchPromise;
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!response.ok) {
    checkExpired(response);
    throw await errorFrom(response);
  }
  return response;
}

/* In-flight GET dedupe: refreshAll, the notification bell and the
   visible section often ask for the same list at the same moment
   (e.g. /borrowings three times on a circulation refresh). Share one
   network request; each caller gets its own copy of the parsed body.
   Mutations, uploads, timed/abortable requests are never deduped. */
const inFlightGets = new Map();

/** JSON request. Resolves to the parsed body, or null for 204. */
export async function api(path, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const dedupe = method === "GET" && options.body === undefined
    && !options.timeoutMs && !options.signal;
  if (!dedupe) {
    const response = await request(path, options);
    if (response.status === 204) return null;
    return response.json();
  }
  const key = (getToken() || "") + " " + path;
  let pending = inFlightGets.get(key);
  if (!pending) {
    pending = (async () => {
      const response = await request(path, options);
      if (response.status === 204) return null;
      return response.json();
    })();
    inFlightGets.set(key, pending);
    const clear = () => { if (inFlightGets.get(key) === pending) inFlightGets.delete(key); };
    pending.then(clear, clear);
  }
  const body = await pending;
  return body == null ? body : JSON.parse(JSON.stringify(body));
}

/** multipart/form-data upload (the browser sets the boundary header). */
export async function apiUpload(path, formData) {
  const response = await request(path, { method: "POST", body: formData }, { json: false });
  return response.json();
}

/** Binary download (e.g. CSV error report). */
export async function apiBlob(path) {
  const response = await request(path, {}, { json: false });
  return response.blob();
}

/** Login probe: does not touch the stored token and never emits auth:expired. */
export async function probeLogin(token) {
  const response = await fetch(API_BASE + "/auth/me", { headers: { Authorization: "Basic " + token } });
  if (!response.ok) throw new ApiError("Invalid email or password", response.status);
  return response.json();
}
