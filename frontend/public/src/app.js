import { api, setToken, clearToken, isOnline } from "./api.js";
import { getDeviceKey } from "./crypto.js";
import { cachePatient, queueEncounter, listPending, markSynced, decryptQueueItem } from "./db.js";

let deviceKey = null;
let currentPatient = null;
const $ = (s) => document.querySelector(s);

const toast = (msg) => {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3000);
};

// ==========================================
// ROLE-BASED UI
// ==========================================
function applyRoleBasedUI() {
  const userRole = localStorage.getItem("hub_user_role") || "CommunityHealthWorker";

  // Hide the manual toggle button. Roles drive the UI now.
  const toggleBtn = $("#btn-vha-toggle");
  if (toggleBtn) toggleBtn.style.display = "none";

  // Simplify the UI for frontline health workers
  if (userRole === "CommunityHealthWorker" || userRole === "VillageHealthAssistant") {
    document.body.classList.add("vha-mode");
  } else {
    // Doctors and Admins get the full clinical view
    document.body.classList.remove("vha-mode");
  }
}

// ==========================================
// OFFLINE QUEUE HANDLERS
// ==========================================
async function checkQueue() {
  const pending = await listPending();
  const badge = $("#sync-badge");
  const count = $("#sync-count");
  if (pending.length > 0) { count.textContent = pending.length; badge.classList.remove("hidden"); }
  else { badge.classList.add("hidden"); }
}

async function flushQueue() {
  const pending = await listPending();
  if (!pending.length) return;
  toast("Syncing...");
  try {
    for (const rec of pending) {
      const item = await decryptQueueItem(deviceKey, rec);
      await api.createEncounter(item);
      await markSynced(rec.id);
    }
    toast("Synced!");
    checkQueue();
    if (currentPatient) loadHistory(currentPatient.patient_id);
  } catch (e) { toast("Sync failed: " + e.message); }
}

// ==========================================
// TAB NAVIGATION
// ==========================================
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.remove('hidden');
  };
});

// ==========================================
// NETWORK STATUS
// ==========================================
function updateNetworkStatus() {
  const el = document.getElementById('network-status');
  if (navigator.onLine) {
    el.innerHTML = '<span style="width: 10px; height: 10px; background: #10b981; border-radius: 50%; display: inline-block;"></span> Online';
    el.style.color = '#059669';
  } else {
    el.innerHTML = '<span style="width: 10px; height: 10px; background: #ef4444; border-radius: 50%; display: inline-block;"></span> Offline';
    el.style.color = '#dc2626';
  }
}
updateNetworkStatus();
window.addEventListener('online', updateNetworkStatus);
window.addEventListener('offline', updateNetworkStatus);

// ==========================================
// INITIALIZATION
// ==========================================
async function init() {
    // --- THEME HANDLING ---
  const savedTheme = localStorage.getItem("hub_theme");
  if (savedTheme === "dark") {
    document.documentElement.setAttribute("data-theme", "dark");
    if ($("#btn-theme-toggle")) $("#btn-theme-toggle").textContent = "Light Mode";
  }

  if ($("#btn-theme-toggle")) {
    $("#btn-theme-toggle").onclick = () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      if (isDark) {
        document.documentElement.removeAttribute("data-theme");
        localStorage.setItem("hub_theme", "light");
        $("#btn-theme-toggle").textContent = "Dark Mode";
      } else {
        document.documentElement.setAttribute("data-theme", "dark");
        localStorage.setItem("hub_theme", "dark");
        $("#btn-theme-toggle").textContent = "Light Mode";
      }
      // Re-render charts with new text colors
      if (typeof loadDashboard === "function") {
        try { loadDashboard(); } catch(e) {}
      }
    };
  }
  // --- Auto-login if the saved JWT is still valid ---
  const savedToken = localStorage.getItem("hub_jwt");
  if (savedToken) {
    try {
      const payload = JSON.parse(atob(savedToken.split('.')[1]));
      const exp = payload.exp * 1000;
      if (Date.now() < exp) {
        $("#login-view").classList.add("hidden");
        $("#app-view").classList.remove("hidden");
        $("#user-badge").textContent = localStorage.getItem("hub_user_name") || "Clinician";
        applyRoleBasedUI();
        toast("Welcome back");
      } else {
        localStorage.clear();
        toast("Session expired. Please log in again.");
      }
    } catch (e) {
      localStorage.clear();
    }
  }

  deviceKey = await getDeviceKey("123456");
  $("#sync-badge").onclick = flushQueue;
  checkQueue();

  // --- LOGIN ---
  $("#btn-login").onclick = async () => {
    try {
      const res = await api.login($("#username").value, $("#password").value);
      setToken(res.access_token, res.facility);
      localStorage.setItem("hub_user_name", res.full_name);
      localStorage.setItem("hub_user_role", res.role);

      $("#login-view").classList.add("hidden");
      $("#app-view").classList.remove("hidden");
      $("#user-badge").textContent = res.full_name;
      toast("Authenticated");

      applyRoleBasedUI(); // The fix: apply role UI immediately after login
    } catch (e) {
      $("#login-status").textContent = "Login failed: " + e.message;
    }
  };

  // --- LOGOUT ---
  $("#btn-logout").onclick = () => { localStorage.clear(); location.reload(); };

  // --- PATIENT SEARCH ---
  $("#btn-search").onclick = async () => {
    const q = $("#search-input").value.trim();
    try {
      const results = await api.searchPatients(q);
      const list = $("#patient-list");
      list.innerHTML = "";
      if (!results.length) { list.innerHTML = '<div style="padding:16px;text-align:center;color:#64748b;">No patients found.</div>'; return; }
      results.forEach(p => {
        const div = document.createElement("div");
        div.className = "patient-item";
        div.innerHTML = '<div class="name">' + p.first_name + ' ' + p.last_name + '</div><div class="id" style="color:#64748b;">' + p.patient_id + '</div>';
        div.onclick = () => selectPatient(p);
        list.appendChild(div);
      });
    } catch (e) { toast("Search failed: " + e.message); }
  };

  // --- DIAGNOSIS SEARCH ---
  $("#btn-diag-search").onclick = async () => {
    const q = $("#diag-search").value.trim();
    if (!q) return;
    try {
      const results = await api.searchDiagnoses(q);
      const list = $("#patient-list");
      list.innerHTML = "";
      if (!results.length) { list.innerHTML = '<div style="padding:16px;text-align:center;color:#64748b;">No encounters found matching that diagnosis.</div>'; return; }
      results.forEach(r => {
        const div = document.createElement("div");
        div.className = "patient-item";
        div.innerHTML = '<div class="name">' + r.diagnosis + '</div><div class="id" style="color:#64748b;">Patient: ' + r.patient_id + ' @ ' + r.facility + '</div>';
        div.onclick = async () => {
          try {
            const patient = await api.getPatient(r.patient_id);
            selectPatient(patient);
          } catch (e) { toast("Failed to load patient: " + e.message); }
        };
        list.appendChild(div);
      });
    } catch (e) { toast("Search failed: " + e.message); }
  };

  // --- QR SCANNER ---
  let html5QrCode = null;
  $("#btn-scan").onclick = async () => {
    const modal = document.getElementById("scanner-modal");
    modal.style.display = "block";
    if (!html5QrCode) html5QrCode = new Html5Qrcode("qr-reader");
    try {
      await html5QrCode.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        async (decodedText) => {
          await html5QrCode.stop();
          modal.style.display = "none";
          if (decodedText.startsWith("PNG-SP-")) {
            $("#search-input").value = decodedText;
            $("#btn-search").click();
          } else { toast("Invalid QR Code"); }
        },
        () => {}
      );
    } catch (err) {
      toast("Camera error: " + err.message);
      modal.style.display = "none";
    }
  };
  $("#btn-close-scanner").onclick = async () => {
    if (html5QrCode && html5QrCode.isScanning) await html5QrCode.stop();
    document.getElementById("scanner-modal").style.display = "none";
  };

  // --- REGISTER PATIENT ---
  $("#btn-show-register").onclick = () => {
    document.getElementById("registerModal").style.display = "flex";
  };

  $("#btnSavePatient").onclick = async () => {
    const fName = document.getElementById("regFirstName").value;
    const lName = document.getElementById("regLastName").value;
    const dob = document.getElementById("regDob").value;
    const gender = document.getElementById("regGender").value;
    const province = document.getElementById("regProvince").value;
    const blood = document.getElementById("regBlood").value;
    const allergies = document.getElementById("regAllergies").value || 'None';

    if (!fName || !lName || !dob) {
        alert("First Name, Last Name, and Date of Birth are required!");
        return;
    }

    const randomNum = Math.floor(Math.random() * 900000) + 100000;
    const patientId = `PNG-SP-${randomNum}`;

    try {
        await api.registerPatient({
            patient_id: patientId,
            first_name: fName,
            last_name: lName,
            date_of_birth: dob,
            gender: gender,
            home_province: province,
            blood_type: blood,
            severe_allergies: allergies
        });
        
        alert(`Patient Registered Successfully! ID: ${patientId}`);
        document.getElementById('registerModal').style.display = 'none';
        document.getElementById('regFirstName').value = '';
        document.getElementById('regLastName').value = '';
        document.getElementById('regDob').value = '';
        
        $("#search-input").value = patientId;
        $("#btn-search").click();
    } catch (e) {
        alert(`Error: ${e.message || 'Failed to register patient'}`);
    }
  };

  // --- SAVE ENCOUNTER ---
  $("#btn-save-encounter").onclick = async () => {
    if (!currentPatient) return;
    
    const symptoms = ($("#enc-symptoms").value || "").toLowerCase();
    let redFlag = null;
    if (symptoms.includes("cough") && (symptoms.includes("2 weeks") || symptoms.includes("3 weeks") || symptoms.includes("blood"))) {
        redFlag = "Suspected TB: Cough > 2 weeks or hemoptysis detected. Please create a referral immediately.";
    } else if (symptoms.includes("fever") && symptoms.includes("chills")) {
        redFlag = "Suspected Malaria: Fever + Chills. Please check RDT or create a referral.";
    }

    if (redFlag) {
        const proceed = confirm(`⚠️ CLINICAL ALERT ⚠️\n\n${redFlag}\n\nDo you want to proceed with saving this encounter?`);
        if (!proceed) return;
    }
    
    const eventId = (typeof crypto !== 'undefined' && crypto.randomUUID) 
        ? crypto.randomUUID() 
        : Date.now().toString() + Math.random().toString();

    const enc = {
      patient_id: currentPatient.patient_id, 
      facility_name: "CHW_LOCAL", 
      health_worker_id: "device",
      symptoms: $("#enc-symptoms").value || "None", 
      diagnosis: $("#enc-diagnosis").value || "None",
      medications_prescribed: $("#enc-meds").value || "None", 
      blood_pressure: $("#enc-bp").value || null,
      temperature: $("#enc-temp").value || null, 
      heart_rate: $("#enc-hr").value || null,
      weight: $("#enc-weight").value || null, 
      client_event_id: eventId
    };
    
    try {
      if (isOnline()) { 
          await api.createEncounter(enc); 
          toast("Saved!"); 
      } else { 
          await queueEncounter(deviceKey, enc); 
          toast("Queued offline"); 
      }
      $("#enc-symptoms").value = ""; 
      $("#enc-diagnosis").value = ""; 
      $("#enc-meds").value = "";
      $("#enc-bp").value = "";
      $("#enc-temp").value = "";
      $("#enc-hr").value = "";
      $("#enc-weight").value = "";
      loadHistory(currentPatient.patient_id);
    } catch (e) { 
        alert("Backend Error: " + e.message); 
        toast("Failed to save"); 
    }
  };

  // --- SAVE VACCINATION ---
  $("#btn-save-vax").onclick = async () => {
    if (!currentPatient) return;
    const body = {
      patient_id: currentPatient.patient_id, vaccine_name: $("#vax-name").value,
      dose_number: $("#vax-dose").value, date_administered: $("#vax-date").value,
      administered_by: $("#vax-by").value
    };
    try { await api.addVaccination(body); toast("Saved!"); loadVaccines(currentPatient.patient_id); }
    catch (e) { toast("Failed: " + e.message); }
  };

  // --- SAVE MATERNAL RECORD ---
  $("#btn-save-maternal").onclick = async () => {
    if (!currentPatient) return;
    
    const bpString = $("#mat-bp").value || "";
    const bpMatch = bpString.match(/(\d+)\/(\d+)/);
    if (bpMatch) {
      const systolic = parseInt(bpMatch[1]);
      const diastolic = parseInt(bpMatch[2]);
      if (systolic >= 140 || diastolic >= 90) {
        const proceed = confirm("⚠️ PRE-ECLAMPSIA ALERT ⚠️\n\nHigh Blood Pressure detected. Please refer this patient to a hospital immediately.\n\nProceed with saving?");
        if (!proceed) return;
      }
    }

    const body = {
      patient_id: currentPatient.patient_id, visit_date: $("#mat-date").value,
      gestational_age_weeks: $("#mat-age").value ? parseInt($("#mat-age").value) : null,
      blood_pressure: $("#mat-bp").value, weight: $("#mat-weight").value,
      fetal_heart_rate: $("#mat-fhr").value, notes: $("#mat-notes").value
    };
    try { await api.addMaternal(body); toast("Saved!"); loadMaternal(currentPatient.patient_id); }
    catch (e) { toast("Failed: " + e.message); }
  };

  // --- SAVE NUTRITION RECORD ---
  $("#btn-save-nutrition").onclick = async () => {
    if (!currentPatient) return;
    const muac = parseFloat($("#nut-muac").value);
    if (isNaN(muac) || muac <= 0) { alert("Please enter a valid MUAC measurement."); return; }

    if (muac < 11.5) {
      const proceed = confirm(`⚠️ CRITICAL ALERT: SAM DETECTED ⚠️\n\nMUAC is ${muac} cm (Severe Acute Malnutrition).\n\nPlease refer this child to the nearest health facility IMMEDIATELY.\n\nProceed with saving?`);
      if (!proceed) return;
    }

    const body = {
      patient_id: currentPatient.patient_id,
      muac_cm: muac,
      weight_kg: parseFloat($("#nut-weight").value) || null,
      height_cm: parseFloat($("#nut-height").value) || null
    };

    try {
      await api.addNutrition(body);
      toast("Nutrition record saved!");
      $("#nut-muac").value = ""; $("#nut-weight").value = ""; $("#nut-height").value = "";
      loadNutrition(currentPatient.patient_id);
    } catch (e) { alert("Failed: " + e.message); }
  };

  // --- SAVE DOTS LOG ---
  $("#btn-save-dots").onclick = async () => {
    if (!currentPatient) return;
    const body = {
      patient_id: currentPatient.patient_id,
      observed_by: $("#dots-by").value || "CHW",
      observed_date: $("#dots-date").value || new Date().toISOString().split('T')[0]
    };
    try {
      await api.addDots(body);
      toast("DOTS observation logged!");
      $("#dots-by").value = "";
      loadDots(currentPatient.patient_id);
    } catch (e) { toast("Failed: " + e.message); }
  };

  // --- INVENTORY / BILLING ---
  $("#btn-add-inventory").onclick = async () => {
    const body = {
      drug_name: $("#inv-name").value, quantity: parseInt($("#inv-qty").value),
      unit: $("#inv-unit").value, facility_name: $("#inv-facility").value
    };
    try { await api.addInventory(body); toast("Inventory added"); loadInventory(); }
    catch (e) { toast("Failed: " + e.message); }
  };

  $("#btn-add-bill").onclick = async () => {
    if (!currentPatient) return;
    const amt = parseFloat($("#bill-amount").value);
    if (isNaN(amt) || amt <= 0) { toast("Enter a valid amount"); return; }
    const body = {
      patient_id: currentPatient.patient_id,
      description: $("#bill-desc").value || "Consultation",
      amount: amt
    };
    try {
      await api.addBill(body);
      toast("Bill added");
      $("#bill-desc").value = ""; $("#bill-amount").value = "";
      loadBills(currentPatient.patient_id);
    } catch (e) { toast("Failed: " + e.message); }
  };

  $("#btn-print-bill").onclick = async () => {
    if (!currentPatient) return;
    try {
      const res = await api.printBill(currentPatient.patient_id);
      const w = window.open("", "_blank");
      w.document.write(res.html); w.document.close(); w.print();
    } catch (e) { toast("Failed: " + e.message); }
  };

  // --- REFERRALS ---
  $("#btn-create-referral").onclick = async () => {
    if (!currentPatient) { toast("Select a patient first."); return; }
    const body = {
      patient_id: currentPatient.patient_id,
      from_facility: $("#ref-from").value,
      to_facility: $("#ref-to").value,
      reason: $("#ref-reason").value
    };
    try {
      await api.createReferral(body);
      toast("Referral created");
      $("#ref-reason").value = "";
      loadInboundReferrals();
    } catch (e) { toast("Failed: " + e.message); }
  };

  // --- GUIDELINES ---
  $("#guide-search").oninput = async (e) => {
    const q = e.target.value.trim();
    try {
      const guides = q ? await api.searchGuidelines(q) : await api.listGuidelines();
      document.getElementById("guidelines-list").innerHTML = guides.length
        ? guides.map(g => '<div style="padding:12px;border-bottom:1px solid #cbd5e1;"><div style="color:#1e3a8a;font-weight:bold;">' + g.title + '</div><div style="font-size:12px;color:#64748b;">' + g.category + '</div><div style="margin-top:8px;">' + g.content + '</div></div>').join('')
        : '<div style="color:#64748b;">No results.</div>';
    } catch (e) { console.error(e); }
  };

  // --- QR & PRINTS ---
  $("#btn-qr").onclick = () => {
    if (!currentPatient) return;
    const modal = document.getElementById("qr-modal");
    modal.innerHTML = '<div id="qr-canvas"></div><button id="qr-close" style="margin-top:16px; background:#dc2626; color:white;">Close</button>';
    modal.style.display = "block";
    new QRCode(document.getElementById("qr-canvas"), { text: currentPatient.patient_id, width: 200, height: 200 });
    document.getElementById("qr-close").onclick = () => modal.style.display = "none";
  };

  $("#btn-print").onclick = async () => {
    if (!currentPatient) return;
    try {
      const report = await api.getFullReport(currentPatient.patient_id);
      const printWindow = window.open("", "_blank");
      const encRows = report.encounters.map(e => '<tr><td>' + e.date.substring(0,10) + '</td><td>' + e.facility + '</td><td>' + e.diagnosis + '</td></tr>').join('');
      const vaxRows = report.vaccines.map(v => '<tr><td>' + v.date + '</td><td>' + v.name + '</td><td>' + v.dose + '</td></tr>').join('');
      printWindow.document.write('<html><head><title>Report</title><style>body{font-family:sans-serif;padding:40px;}h1{color:#1e3a8a;}table{width:100%;border-collapse:collapse;}th,td{padding:8px;border-bottom:1px solid #eee;text-align:left;}.allergy{color:#dc2626;border:1px solid #dc2626;padding:8px;}</style></head><body><h1>Patient Report</h1><p><strong>Name:</strong> ' + report.patient.name + '</p><p><strong>ID:</strong> ' + report.patient.patient_id + '</p><p><strong>DOB:</strong> ' + report.patient.dob + '</p><p class="allergy">ALLERGY: ' + report.patient.allergies + '</p><h2>Encounters</h2><table><tr><th>Date</th><th>Facility</th><th>Diagnosis</th></tr>' + encRows + '</table><h2>Vaccinations</h2><table><tr><th>Date</th><th>Vaccine</th><th>Dose</th></tr>' + vaxRows + '</table></body></html>');
      printWindow.document.close(); printWindow.print();
    } catch (e) { toast("Failed: " + e.message); }
  };

  // --- DHIS2 ---
  $("#btn-dhis2-export").onclick = async () => {
    const btn = $("#btn-dhis2-export");
    btn.textContent = "Exporting...";
    btn.disabled = true;
    try {
      const res = await api.exportToDhis2();
      alert("Success: " + res.message);
    } catch (e) {
      alert("DHIS2 Export Failed: " + e.message);
    } finally {
      btn.textContent = "Push to DHIS2";
      btn.disabled = false;
    }
  };

  $("#btn-load-summary").onclick = async () => {
    const btn = $("#btn-load-summary");
    const container = $("#dhis2-summary-container");
    btn.textContent = "Loading...";
    btn.disabled = true;
    
    try {
      const summary = await api.getDhis2Summary();
      
      const provHTML = summary.byProvince.length 
        ? summary.byProvince.map(p => `<div style="display:flex; justify-content:space-between; padding: 8px; border-bottom: 1px solid #cbd5e1;"><span>${p.province}</span><strong>${p.count}</strong></div>`).join('')
        : '<div style="color:#64748b;">No data</div>';
      $("#summary-province").innerHTML = provHTML;

      const diagHTML = summary.byDiagnosis.length 
        ? summary.byDiagnosis.map(d => `<div style="display:flex; justify-content:space-between; padding: 8px; border-bottom: 1px solid #cbd5e1;"><span>${d.diagnosis}</span><strong>${d.count}</strong></div>`).join('')
        : '<div style="color:#64748b;">No data</div>';
      $("#summary-diagnosis").innerHTML = diagHTML;

      const vaxHTML = summary.byVaccine.length 
        ? summary.byVaccine.map(v => `<div style="display:flex; justify-content:space-between; padding: 8px; border-bottom: 1px solid #cbd5e1;"><span>${v.vaccine}</span><strong>${v.count}</strong></div>`).join('')
        : '<div style="color:#64748b;">No data</div>';
      $("#summary-vaccine").innerHTML = vaxHTML;

      container.style.display = "block";
    } catch (e) {
      alert("Failed to load summary: " + e.message);
    } finally {
      btn.textContent = "Load Summary";
      btn.disabled = false;
    }
  };
}

// ==========================================
// LOADERS
// ==========================================
async function loadInboundReferrals() {
  try {
    const facility = document.getElementById("ref-to").value;
    const refs = await api.listInbound(facility);
    const container = document.getElementById("inbound-list");
    if (!refs.length) { container.innerHTML = '<div style="color:#64748b;">No pending referrals.</div>'; return; }
    
    container.innerHTML = refs.map(r => `
      <div style="padding:12px;border-bottom:1px solid #cbd5e1;">
        <strong>${r.patient_id}</strong> - ${r.reason}<br>
        <span style="color:#64748b;">From: ${r.from_facility}</span>
        <div style="margin-top:8px; display:flex; gap:8px; align-items:center;">
            <span style="font-size:12px; padding:4px 8px; border-radius:4px; background:${r.status === 'ACCEPTED' ? '#059669' : '#dc2626'}; color:white;">
                ${r.status}
            </span>
            ${r.status === 'PENDING' ? `<button onclick="acceptReferral('${r.id}')" style="width:auto; padding:4px 8px; background:#1e3a8a; color:white; font-size:12px;">Accept</button>` : ''}
        </div>
      </div>
    `).join('');
  } catch (e) { console.error(e); }
}

window.acceptReferral = async function(id) {
  try {
    await api.acceptReferral(id);
    toast("Referral accepted!");
    loadInboundReferrals();
  } catch (e) { toast("Failed: " + e.message); }
};

async function loadGuidelines() {
  try {
    const guides = await api.listGuidelines();
    document.getElementById("guidelines-list").innerHTML = guides.length
      ? guides.map(g => '<div style="padding:12px;border-bottom:1px solid #cbd5e1;"><div style="color:#1e3a8a;font-weight:bold;">' + g.title + '</div><div style="font-size:12px;color:#64748b;">' + g.category + '</div><div style="margin-top:8px;">' + g.content + '</div></div>').join('')
      : '<div style="color:#64748b;">No guidelines loaded.</div>';
  } catch (e) { console.error(e); }
}

async function loadInventory() {
  try {
    const items = await api.listInventory();
    document.getElementById("inventory-list").innerHTML = items.length ? items.map(i => '<div style="display:flex;justify-content:space-between;padding:8px;border-bottom:1px solid #cbd5e1;"><span>' + i.drug_name + '</span><span>' + i.quantity + ' ' + i.unit + '</span></div>').join('') : '<div style="color:#64748b;">No inventory recorded.</div>';
    checkLowStock();
  } catch (e) { console.error(e); }
}

async function checkLowStock() {
  try {
    const items = await api.lowStock();
    const alert = document.getElementById("low-stock-alert");
    const list = document.getElementById("low-stock-list");
    if (!items.length) { alert.style.display = "none"; return; }
    alert.style.display = "block";
    list.innerHTML = items.map(i => i.drug_name + ' (' + i.quantity + ' ' + i.unit + ')').join(", ");
  } catch (e) { console.error(e); }
}

async function loadBills(pid) {
  try {
    const bills = await api.listBills(pid);
    document.getElementById("bills-list").innerHTML = bills.length ? bills.map(b => '<div style="display:flex;justify-content:space-between;padding:8px;border-bottom:1px solid #cbd5e1;"><span>' + b.description + '</span><span>PGK ' + parseFloat(b.amount).toFixed(2) + '</span></div>').join('') : '<div style="color:#64748b;">No bills recorded.</div>';
  } catch (e) { console.error(e); }
}

async function loadVaccines(pid) {
  const timeline = $("#vax-timeline");
  timeline.innerHTML = '<div style="color:#64748b;">Loading...</div>';
  try {
    const history = await api.listVaccinations(pid);
    timeline.innerHTML = history.length ? history.map(v => '<div class="timeline-item"><div class="timeline-date">' + v.date_administered + '</div><div class="timeline-content"><strong>' + v.vaccine_name + '</strong> (Dose ' + (v.dose_number || '-') + ')<br>' + (v.administered_by || '') + '</div></div>').join('') : '<div style="color:#64748b;">None.</div>';
  } catch (e) { timeline.innerHTML = '<div style="color:#dc2626;">Failed.</div>'; }
}

async function loadDots(pid) {
  const timeline = $("#dots-timeline");
  timeline.innerHTML = '<div style="color:#64748b;">Loading...</div>';
  try {
    const history = await api.listDots(pid);
    timeline.innerHTML = history.length ? history.map(d => `
      <div class="timeline-item">
        <div class="timeline-date">${d.observed_date}</div>
        <div class="timeline-content">
          <strong>Observed by:</strong> ${d.observed_by}
        </div>
      </div>
    `).join('') : '<div style="color:#64748b;">No DOTS logs.</div>';
  } catch (e) { timeline.innerHTML = '<div style="color:#dc2626;">Failed.</div>'; }
}

async function loadNutrition(pid) {
  const timeline = $("#nut-timeline");
  timeline.innerHTML = '<div style="color:#64748b;">Loading...</div>';
  try {
    const history = await api.listNutrition(pid);
    timeline.innerHTML = history.length ? history.map(n => `
      <div class="timeline-item">
        <div class="timeline-date">${new Date(n.created_at).toLocaleString()}</div>
        <div class="timeline-content">
          <strong>MUAC:</strong> ${n.muac_cm} cm | <strong>Weight:</strong> ${n.weight_kg || '-'} kg
          <br>
          <span style="color:${n.status === 'SAM' ? '#dc2626' : (n.status === 'MAM' ? '#f59e0b' : '#059669')}; font-weight:bold;">
            Status: ${n.status}
          </span>
        </div>
      </div>
    `).join('') : '<div style="color:#64748b;">None.</div>';
  } catch (e) { timeline.innerHTML = '<div style="color:#dc2626;">Failed to load.</div>'; }
}

async function loadMaternal(pid) {
  const timeline = $("#mat-timeline");
  const checklist = $("#anc-checklist");
  timeline.innerHTML = '<div style="color:#64748b;">Loading...</div>';
  
  try {
    const history = await api.listMaternal(pid);
    const visitCount = history.length + 1;
    let checklistHTML = "";
    
    if (visitCount === 1) {
      checklistHTML = `
        <ul style="padding-left: 20px; margin: 0;">
          <li>Confirm pregnancy & calculate EDD</li>
          <li>Check BP & Weight</li>
          <li>Provide Iron & Folic Acid</li>
          <li><strong>Malaria IPTP Dose 1</strong> (if > 13 weeks)</li>
          <li>Tetanus Toxoid</li>
        </ul>`;
    } else if (visitCount === 2 || visitCount === 3) {
      checklistHTML = `
        <ul style="padding-left: 20px; margin: 0;">
          <li>Check BP & Weight</li>
          <li><strong>Malaria IPTP Dose ${visitCount}</strong></li>
          <li>Provide Iron & Folic Acid</li>
        </ul>`;
    } else {
      checklistHTML = `
        <ul style="padding-left: 20px; margin: 0;">
          <li>Check BP & Weight</li>
          <li>Birth preparedness counseling</li>
          <li>Refer if high risk (e.g., high BP)</li>
        </ul>`;
    }
    checklist.innerHTML = `<strong>This is Visit #${visitCount}. Ensure:</strong>${checklistHTML}`;

    timeline.innerHTML = history.length ? history.map(m => `
      <div class="timeline-item">
        <div class="timeline-date">${m.visit_date}</div>
        <div class="timeline-content">
          Weeks: ${m.gestational_age_weeks || '-'} | BP: ${m.blood_pressure || '-'} | Weight: ${m.weight || '-'}
          <br>${m.notes || ''}
        </div>
      </div>
    `).join('') : '<div style="color:#64748b;">None.</div>';
    
  } catch (e) { 
    timeline.innerHTML = '<div style="color:#dc2626;">Failed to load.</div>'; 
    checklist.innerHTML = '';
  }
}

async function selectPatient(patient) {
  currentPatient = patient;
  document.querySelectorAll('.patient-item').forEach(el => el.classList.remove('active'));
  $("#empty-state").classList.add("hidden");
  $("#patient-details").classList.remove("hidden");
  $("#det-name").textContent = patient.first_name + " " + patient.last_name;
  $("#det-id").textContent = patient.patient_id;
  $("#det-dob").textContent = patient.date_of_birth;
  $("#det-blood").textContent = patient.blood_type;
  if (patient.severe_allergies && patient.severe_allergies !== "NONE") {
    $("#allergy-alert").classList.remove("hidden");
    $("#det-allergies").textContent = patient.severe_allergies;
  } else { $("#allergy-alert").classList.add("hidden"); }
  
  await cachePatient(deviceKey, patient);
  
  try { loadHistory(patient.patient_id); } catch (e) { console.error(e); }
  try { loadVaccines(patient.patient_id); } catch (e) { console.error(e); }
  try { loadMaternal(patient.patient_id); } catch (e) { console.error(e); }
  try { loadInventory(); } catch (e) { console.error(e); }
  try { loadBills(patient.patient_id); } catch (e) { console.error(e); }
  try { loadInboundReferrals(); } catch (e) { console.error(e); }
  try { loadGuidelines(); } catch (e) { console.error(e); }
  try { loadDashboard(); } catch (e) { console.error(e); }
  try { loadNutrition(patient.patient_id); } catch (e) { console.error(e); }
  try { loadDots(patient.patient_id); } catch (e) { console.error(e); }
}

async function loadHistory(pid) {
  const timeline = $("#encounter-timeline");
  timeline.innerHTML = '<div style="color:#64748b;">Loading...</div>';
  try {
    const history = await api.getHistory(pid);
    timeline.innerHTML = history.length ? history.map(h => '<div class="timeline-item"><div class="timeline-date">' + new Date(h.created_at).toLocaleString() + ' - ' + h.facility_name + '</div><div class="timeline-content"><strong>Dx:</strong> ' + h.diagnosis + '<br><strong>Sx:</strong> ' + h.symptoms + '<br><strong>Rx:</strong> ' + h.medications_prescribed + (h.blood_pressure ? '<br>BP: ' + h.blood_pressure : '') + (h.temperature ? ' | Temp: ' + h.temperature : '') + (h.heart_rate ? ' | HR: ' + h.heart_rate : '') + (h.weight ? ' | Wt: ' + h.weight : '') + '</div></div>').join('') : '<div style="color:#64748b;">No prior encounters.</div>';
  } catch (e) { timeline.innerHTML = '<div style="color:#dc2626;">Failed.</div>'; }
}

// ==========================================
// ANALYTICS DASHBOARD
// ==========================================
let diagChartInstance = null;
let timelineChartInstance = null;
async function loadDashboard() {
  try {
    // 1. Fetch the data
    const data = await api.getAnalytics();
    
    // 2. Get theme colors for charts
    const chartTextColor = getComputedStyle(document.documentElement).getPropertyValue('--chart-text').trim() || '#0f172a';
    const chartGridColor = getComputedStyle(document.documentElement).getPropertyValue('--border').trim() || '#e2e8f0';

    // 3. Update the numbers
    document.getElementById("stat-patients").textContent = data.total_patients;
    document.getElementById("stat-encounters").textContent = data.total_encounters;

    // 4. Render the Doughnut Chart
    const diagCanvas = document.getElementById('chartDiagnoses');
    if (diagChartInstance) diagChartInstance.destroy();

    if (data.top_diagnoses && data.top_diagnoses.length > 0) {
      const labels = data.top_diagnoses.map(d => d.diagnosis);
      const counts = data.top_diagnoses.map(d => d.count);

      diagChartInstance = new Chart(diagCanvas, {
        type: 'doughnut',
        data: {
          labels: labels,
          datasets: [{
            data: counts,
            backgroundColor: ['#1e3a8a', '#059669', '#f59e0b', '#dc2626', '#8b5cf6'],
            borderWidth: 0
          }]
        },
        options: {
          responsive: true,
          plugins: {
            legend: { position: 'bottom', labels: { color: chartTextColor } }
          }
        }
      });
    }

    // 5. Render the Line Chart
    const timelineCanvas = document.getElementById('chartTimeline');
    if (timelineChartInstance) timelineChartInstance.destroy();

    if (data.timeline && data.timeline.length > 0) {
      const labels = data.timeline.map(t => t.date);
      const counts = data.timeline.map(t => t.count);

      timelineChartInstance = new Chart(timelineCanvas, {
        type: 'line',
        data: {
          labels: labels,
          datasets: [{
            label: 'Encounters',
            data: counts,
            borderColor: '#38bdf8',
            backgroundColor: 'rgba(56, 189, 248, 0.2)',
            borderWidth: 2,
            tension: 0.3,
            fill: true,
            pointBackgroundColor: '#38bdf8'
          }]
        },
        options: {
          responsive: true,
          scales: {
            y: { beginAtZero: true, ticks: { color: chartTextColor }, grid: { color: chartGridColor } },
            x: { ticks: { color: chartTextColor }, grid: { display: false } }
          },
          plugins: {
            legend: { display: false }
          }
        }
      });
    }

  } catch (e) {
    console.warn("Could not load analytics:", e.message);
    document.getElementById("stat-patients").textContent = "-";
    document.getElementById("stat-encounters").textContent = "-";
  }
}

init();