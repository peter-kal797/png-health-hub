# PNG HealthLink
### National Clinical Information System for Papua New Guinea

> **Offline-first, SMS-interactive clinical record platform connecting urban hospitals with zero-data rural Community Health Posts.**

---

## 📖 The Story Behind the Build

In Papua New Guinea, nearly **63% of health posts are closed** due to staff vacancies and lack of infrastructure. For communities in the highlands, the islands, and the remote villages, a health facility can be a **one-hour walk, boat ride, or small plane journey** away. 

When a Community Health Worker (CHW) or Village Health Assistant (VHA) is stationed in one of these remote outposts, they face three critical challenges:
1.  **No Internet:** They cannot rely on cloud-based systems.
2.  **No Specialists:** They must make life-or-death clinical decisions alone.
3.  **No Data:** They need to report to the national government (DHIS2), but paper forms get lost in transit.

**PNG HealthLink** was built to solve all three problems. It is not just a database—it is a **clinical decision support tool**, an **offline-first workspace**, and a **national health bridge** designed specifically for the frontline health worker.

---

## 🚀 Key Features (Built for the Frontline)

### 1. 🌐 Offline-First Architecture (Built for the Last Mile)
*   **True PWA:** Installs like a native mobile app on any Android or iOS device.
*   **IndexedDB Syncing:** If the CHW loses internet, they can continue recording encounters. The app securely queues the data in the browser and **automatically syncs** to PostgreSQL when the network returns.
*   **Visual Network Status:** Top-right indicator shows "Online" or "Offline" so the CHW always knows their sync status.

### 2. 🩺 Clinical Decision Support (Life-Saving Red Flags)
The app thinks with the CHW. Real-time, evidence-based alerts aligned with PNG National Health Protocols:
*   **⚠️ Malaria Alert:** If "Fever + Chills" is entered, prompts the CHW to check RDT or refer.
*   **⚠️ TB Alert:** If "Cough > 2 weeks" or "Hemoptysis" is entered, mandates a referral.
*   **⚠️ SAM Alert (Malnutrition):** If MUAC < 11.5 cm, flashes a **CRITICAL ALERT** instructing immediate referral (Severe Acute Malnutrition).
*   **⚠️ Pre-eclampsia Alert:** If a pregnant mother's BP is ≥ 140/90, warns of potential pre-eclampsia and recommends hospital referral.

### 3. 👩🏽‍⚕️ Role-Based UX (The Right Tool for the Right Worker)
Not all health workers need the same interface. The UI adapts automatically based on the JWT role:
*   **Community Health Worker (CHW):** Simplified view with only essential tabs (Encounters, Vaccinations, Nutrition, Maternal). Billing and Pharmacy are hidden.
*   **Medical Officer / Doctor:** Full clinical view with all tabs (Pharmacy, Referrals, Guidelines, Dashboard).
*   **System Admin:** Full clinical view plus user management.

### 4. 📊 National Health Reporting (DHIS2 Integration)
*   **Push to DHIS2:** Aggregates facility data and sends it to the national DHIS2 server via an API bridge.
*   **Load Summary:** Pulls aggregated data (by Province, Diagnosis, Vaccine) into a clean dashboard.

### 5. 🌓 Dual-Theme UI (Ministry of Health Standard)
*   **Light Mode:** Clean, official, high-contrast—ideal for government presentations.
*   **Dark Mode:** Deep slate theme, easy on the eyes for CHWs working 12-hour shifts.
*   **Persistent Theme:** Saved to `localStorage`, remembers preference across sessions.

### 6. 🔒 Security First
*   **JWT Authentication:** HS256 with role-based claims.
*   **RBAC:** Backend enforces role-based access at every endpoint.
*   **Expiration Checks:** Frontend validates JWT expiration before auto-login.
*   **Full Logout:** Clears all sensitive data from `localStorage`.

---

## 🛠️ Technical Stack

| Layer | Technology | Why? |
| :--- | :--- | :--- |
| **Frontend** | Vanilla JS, HTML5, CSS3 | Lightweight, zero-dependency, ultra-fast on slow 3G networks. |
| **Charts** | Chart.js | Interactive analytics with theme-aware colors. |
| **Offline Storage**| IndexedDB, Web Crypto API | Secure local storage with AES-256-GCM encryption. |
| **Backend** | FastAPI (Python 3.12) | Async performance, automatic OpenAPI docs, Pydantic validation. |
| **Database** | PostgreSQL (Render) | Relational integrity, asyncpg driver, automated SQL migrations. |
| **Auth** | JWT (RS256-ready, HS256 dev default) | Stateless, scalable, RBAC-integrated. |
| **SMS** | Structured GSM command parser + AES-GCM PSK envelope | Enables feature-phone interaction for zero-data areas. |
| **Hosting** | Vercel (Frontend) + Render (Backend) | Global CDN + reliable Docker container hosting. |

---

## 📂 Project Structure

```text
png-health-hub/
├── backend/
│   ├── app/
│   │   ├── routers/       # Auth, Patients, Encounters, Clinical, DHIS2
│   │   ├── models.py      # SQLAlchemy ORM (Patients, TB DOTS, Nutrition, etc.)
│   │   ├── schemas.py     # Pydantic validation models
│   │   ├── security/      # JWT Auth, RBAC, Bcrypt hashing
│   │   └── main.py        # FastAPI app, CORS, Auto-migrations
│   ├── migrations/        # Raw SQL migration files (001 to 010)
│   └── Dockerfile         # Render deployment config
├── frontend/
│   ├── public/
│   │   ├── index.html     # Main SPA UI (Light/Dark themes)
│   │   ├── src/
│   │   │   ├── app.js     # Core logic, UI rendering, Red Flags
│   │   │   ├── api.js     # Centralized fetch wrapper & JWT
│   │   │   ├── db.js      # IndexedDB offline queue
│   │   │   └── crypto.js  # Web Crypto API
│   │   └── manifest.json  # PWA configuration
│   └── vercel.json        # Vercel deployment config
└── README.md