# PNG HealthLink
### National Clinical Information System for Papua New Guinea

> *Built for the one-hour walk, the boat ride, and the small plane.*

---

## Why I Built This

Papua New Guinea has a problem you can't see from a spreadsheet. Over 63% of health posts are closed. Staff vacancies. Broken infrastructure. The nearest hospital might be a one-hour walk, a two-hour boat ride, or a short plane ride away.

When a Community Health Worker (CHW) is stationed in one of these remote outposts, they face three brutal realities:

1.  **No Internet.** The cloud is useless when there is no signal.
2.  **No Specialists.** A CHW might be the only medical professional for 50 kilometers.
3.  **No Data.** Reporting to the national government (DHIS2) usually means paper forms that get lost, dampened, or delayed by months.

I built **PNG HealthLink** to solve all three. It is an offline-first clinical system designed for the frontline—not for the office.

---

## What It Actually Does

### 🧠 It Thinks With the Health Worker
When a CHW types "Fever + Chills," the app screams **⚠️ SUSPECTED MALARIA: CHECK RDT OR REFER.**

When they enter a MUAC of 10.5 cm, it flashes **⚠️ CRITICAL ALERT: SAM DETECTED. REFER IMMEDIATELY.**

It is not just recording data. It is saving lives in real-time, using protocols aligned with the PNG National Health Plan.

### 📱 It Works Without Internet
- **On the Web:** It is a Progressive Web App (PWA) that syncs to PostgreSQL the moment the network returns.
- **On Mobile:** It is a React Native app that stores encounters in `AsyncStorage` and pushes them to the server when the CHW walks into a village with 3G signal.

The CHW records. The app queues. The data syncs. No data is lost.

### 🏥 It Reports to the National Government (DHIS2)
This is the part I am most proud of. The app pushes data to **DHIS2**—the national health information system used by the PNG government.

- **Aggregate Data:** "We saw 5 Malaria cases this week."
- **Tracker Data:** "Jane Doe, a 23-year-old female, has an enrollment in the NCD Patient Monitoring program with hypertension and a BP of 120/80."

This means a CHW in the highlands can generate the exact data the National Department of Health needs, without filling out a single paper form.

### 👩🏽‍⚕️ It Adapts to the Person Holding the Phone
Not everyone needs the same screen.
- A **Community Health Worker** sees a simple UI: Encounters, Nutrition, and Maternal.
- A **Doctor** sees the full clinical view: Pharmacy, Billing, Referrals, Dashboard.
- An **Admin** sees the full view plus user management.

The app reads the JWT role and renders the interface automatically. No toggle buttons. No confusion.

### 🌓 It Respects the Eyes of the Person Using It
I added a **Dark Mode**. Not because it is a gimmick, but because a CHW working a 12-hour shift in a dimly lit aid post deserves to not stare into a bright white screen. The theme is saved in `localStorage` and persists across sessions.

---

## The Stack (and Why I Chose It)

| Layer | Technology | Why I used it |
| :--- | :--- | :--- |
| **Web Frontend** | Vanilla JS, HTML5, CSS3 | Zero dependencies. Loads on a 2G network. |
| **Mobile App** | React Native (Expo SDK 58) | Native camera for QR scanning. Secure storage. |
| **Backend** | FastAPI (Python 3.12) | Async. Fast. Automatic OpenAPI docs. |
| **Database** | PostgreSQL (Render) | Relational integrity. Asyncpg. Migrations. |
| **Auth** | JWT + RBAC | Role-based. Stateless. Scalable. |
| **DHIS2** | httpx + DHIS2 API | Tracker and Aggregate integration. |
| **Hosting** | Vercel (Web) + Render (API) | Global CDN. Free tier. |

---

## The Repository
 