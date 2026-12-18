const BASE = window.HUB_BACKEND_URL || "https://png-health-backend.onrender.com";
let _token = localStorage.getItem("hub_jwt") || null;
let _facility = localStorage.getItem("hub_facility") || "";

export function setToken(t, facility) {
  _token = t;
  if (t) localStorage.setItem("hub_jwt", t);
  if (facility) localStorage.setItem("hub_facility", facility);
}

export function clearToken() {
  _token = null;
  localStorage.removeItem("hub_jwt");
}

export function isOnline() {
  return navigator.onLine;
}

// Real connectivity check used by the network indicator
export async function checkConnectivity() {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${BASE}/health`, {
      method: "HEAD",
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(t);
    return res.ok;
  } catch {
    return false;
  }
}

async function request(path, opts = {}) {
  const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
  if (_token) headers["Authorization"] = `Bearer ${_token}`;

  try {
    const res = await fetch(BASE + path, { ...opts, headers });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`HTTP ${res.status}: ${errText}`);
    }
    return res.json();
  } catch (e) {
    if (e.name === "TypeError" || /failed to fetch|networkerror|aborted/i.test(e.message)) {
      throw new Error("offline");
    }
    throw e;
  }
}

export const api = {
  login: (username, password) =>
    request("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),
  searchPatients: (q) => request(`/api/v1/patients?q=${encodeURIComponent(q)}`),
  getPatient: (id) => request(`/api/v1/patients/${encodeURIComponent(id)}`),
  getHistory: (id) => request(`/api/v1/patients/${encodeURIComponent(id)}/encounters`),
  registerPatient: (body) => request("/api/v1/patients", { method: "POST", body: JSON.stringify(body) }),
  createEncounter: (body) => request("/api/v1/encounters", { method: "POST", body: JSON.stringify(body) }),
  listVaccinations: (id) => request(`/api/v1/clinical/vaccinations/${encodeURIComponent(id)}`),
  addVaccination: (body) => request("/api/v1/clinical/vaccinations", { method: "POST", body: JSON.stringify(body) }),
  listMaternal: (id) => request(`/api/v1/clinical/maternal/${encodeURIComponent(id)}`),
  addMaternal: (body) => request("/api/v1/clinical/maternal", { method: "POST", body: JSON.stringify(body) }),
  addNutrition: (body) => request("/api/v1/clinical/nutrition", { method: "POST", body: JSON.stringify(body) }),
  listNutrition: (id) => request(`/api/v1/clinical/nutrition/${encodeURIComponent(id)}`),
  addDots: (body) => request("/api/v1/clinical/dots", { method: "POST", body: JSON.stringify(body) }),
  listDots: (id) => request(`/api/v1/clinical/dots/${encodeURIComponent(id)}`),
  getFullReport: (id) => request(`/api/v1/reports/${encodeURIComponent(id)}`),
  getAnalytics: () => request("/api/v1/analytics"),
  getDhis2Summary: () => request("/api/v1/dhis2/summary"),
  exportToDhis2: () => request("/api/v1/dhis2/export", { method: "POST" }),
  listInventory: () => request("/api/v1/operations/inventory"),
  addInventory: (body) => request("/api/v1/operations/inventory", { method: "POST", body: JSON.stringify(body) }),
  listBills: (id) => request(`/api/v1/operations/bills/${encodeURIComponent(id)}`),
  addBill: (body) => request("/api/v1/operations/bills", { method: "POST", body: JSON.stringify(body) }),
  searchDiagnoses: (q) => request(`/api/v1/encounters/search/diagnosis?q=${encodeURIComponent(q)}`),
  lowStock: () => request("/api/v1/operations/low-stock"),
  printBill: (id) => request(`/api/v1/operations/bills/${encodeURIComponent(id)}/print`),
  listGuidelines: () => request("/api/v1/guidelines"),
  searchGuidelines: (q) => request(`/api/v1/guidelines/search?q=${encodeURIComponent(q)}`),
  createReferral: (body) => request("/api/v1/referrals", { method: "POST", body: JSON.stringify(body) }),
  listInbound: (facility) => request(`/api/v1/referrals/inbound/${encodeURIComponent(facility)}`),
  acceptReferral: (id) => request(`/api/v1/referrals/${encodeURIComponent(id)}/accept`, { method: "POST" }),
};