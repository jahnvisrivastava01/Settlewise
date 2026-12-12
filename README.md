# SettleWise

A full-stack, multi-tenant shared-expense and bill-splitting application built with **React + Vite**, **Node.js + Express**, **PostgreSQL**, and **Firebase Authentication**.

**Live App:** [settlewise-theta.vercel.app](https://settlewise-theta.vercel.app/)  
**API Health:** [settlewise-api.onrender.com/api/health](https://settlewise-api.onrender.com/api/health)  
**Made by Jahnvi Srivastava**

---

## Implemented Workflows & Engineering Highlights

- **Firebase + JWT Hybrid Authentication:** Sign in with **Google** or **Email/Password** (with password reset), backed by Firebase Admin token verification and PostgreSQL user/workspace provisioning.
- **Multi-Tenant Workspaces & Smart Onboarding:** Isolated personal and team workspaces (create, switch, and owner-only archive/delete) with a 1-click **"Load sample trip"** seeder on Overview and an animated **How It Works** interactive walkthrough.
- **Role-Based Access Control (RBAC):** Group membership with **Admin**, **Member**, and **Viewer** roles. Add existing SettleWise accounts by email, update roles inline, or archive groups as an Admin.
- **Integer-Paise Financial Engine & Automated Tests:** Converts all currency values to integer paise during calculation to prevent floating-point rounding drift, verified by a `node --test` unit suite covering equal splits, proportional GST, min-cash-flow simplification, and IQR outlier detection.
- **4 Split Modes + Proportional GST & Delivery:** Equal, exact, percentage, and itemized splits. In itemized mode, GST/tax and delivery charges are allocated in exact proportion to each member's assigned item subtotals with live balance validation (`Balanced ✓`).
- **Expense Editing & RBAC-Controlled Deletion:** Edit amounts with proportional share redistribution, or delete mistaken entries (restricted to group Admins or the original payer) with every change recorded in the audit trail.
- **Receipt Image OCR:** Built-in Tesseract.js receipt scanning that extracts merchant, date, line items, quantities, GST, and total into editable form fields for human review.
- **IQR Statistical Outlier Detection:** Flags unusually high expenses in real time against the group's Interquartile Range (`Q3 + 1.5 × IQR`) threshold before saving.
- **Min-Cash-Flow Simplification & UPI QR Payouts:** Greedy graph simplification collapses circular debts into minimal transfers, paired with scannable **UPI QR codes** and `upi://pay` deep links pre-filled with the recipient's UPI handle and owed amount.
- **Real-Time Multi-Tab Sync (SSE) & Reliability Rails:** Streams live group updates across open browser tabs via **Server-Sent Events (SSE)**, prevents duplicate submissions via `Idempotency-Key` headers, and protects auth/OCR endpoints with sliding-window rate limiting.
- **Interactive Analytics, CSV Statements & Immutable Audit Log:**
  - Click-to-filter category spending donut chart and **Paid vs. Fair Share** member bar chart.
  - One-click **CSV statement export** per group.
  - PostgreSQL trigger-enforced append-only activity log (`BEFORE UPDATE OR DELETE` protection).
- **Persistent Light / Dark Theme:** Responsive layout with smooth view transitions and saved theme preferences.

---

## Tech Stack & Cloud Architecture

- **Frontend:** React 18, Vite, Lucide Icons, `qrcode` (deployed on **Vercel**)
- **Backend:** Node.js, Express, `pg`, Tesseract.js, Firebase Admin SDK (deployed on **Render**)
- **Database:** PostgreSQL with SSL & append-only triggers (hosted on **Supabase**)
- **Authentication:** Firebase Authentication + JWT session tokens

---

## Requirements

- Node.js 20+
- PostgreSQL 14+ (local or Supabase)
- A Firebase project with **Google** and **Email/Password** sign-in methods enabled

---

## Local Setup on Windows / VS Code

### 1. Database

Create the local database once:

```cmd
"C:\Program Files\PostgreSQL\15\bin\psql.exe" -U postgres

```

At the PostgreSQL prompt:

```sql
CREATE DATABASE settlewise;
\q

```

From the project root, apply the schema (includes `upi_id`, `idempotency_key`, and immutable audit triggers):

```cmd
"C:\Program Files\PostgreSQL\15\bin\psql.exe" -U postgres -d settlewise -f server/schema.sql

```

*(If PostgreSQL is installed in another version folder, replace `15` in the path.)*

### 2. Firebase Credentials

1. In the [Firebase Console](https://console.firebase.google.com/), enable **Google** and **Email/Password** under **Authentication → Sign-in method**.
2. Download your Firebase Admin SDK private key from **Project Settings → Service accounts → Generate new private key** and save it as `server/serviceAccountKey.json` (kept out of Git via `.gitignore`).
3. Copy your Web App config values from **Project Settings → General → Your apps** for `client/.env`.

### 3. Backend & Test Suite

Open Terminal 1:

```cmd
cd /d J:\SettleWise_Pro_JahnviSrivastava\settlewise\server
copy .env.example .env

```

Edit `server/.env`:

```env
PORT=4000
DATABASE_URL=postgres://postgres:YOUR_PASSWORD@localhost:5432/settlewise
JWT_SECRET=replace_with_a_long_random_secret
CLIENT_ORIGIN=http://localhost:5173
FIREBASE_SERVICE_ACCOUNT=./serviceAccountKey.json

```

Install dependencies, run the financial engine test suite, and start the API:

```cmd
npm install
node --test
npm run dev

```

Keep Terminal 1 running. Health check: `http://localhost:4000/api/health`.

### 4. Frontend

Open Terminal 2:

```cmd
cd /d J:\SettleWise_Pro_JahnviSrivastava\settlewise\client

```

Create `client/.env` with your Firebase Web SDK keys and API URL:

```env
VITE_API_URL=http://localhost:4000/api
VITE_FIREBASE_API_KEY=your_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id

```

Install dependencies and start the Vite dev server:

```cmd
npm install
npm run dev

```

Open `http://localhost:5173`.

