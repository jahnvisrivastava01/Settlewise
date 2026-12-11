# SettleWise

A compact, responsive multi-tenant shared-expense and bill-splitting application built with React + Vite, Express, PostgreSQL, and Firebase Authentication.

**Made by Jahnvi Srivastava**

## Implemented Workflows

- **Firebase + JWT Hybrid Authentication:** Sign in with **Google** or **Email/Password** (with password reset), backed by Firebase Admin token verification and PostgreSQL user/workspace provisioning.
- **Workspaces & 1-Click Sample Onboarding:** Personal and team workspaces with a 1-click **"Load sample trip"** seeder so first-time users can explore charts, splits, and settlements immediately.
- **Role-Based Access Control (RBAC):** Group membership with **Admin**, **Member**, and **Viewer** roles. Add existing SettleWise accounts by email or update roles inline.
- **Admin-Only Group Archiving:** Soft-archives groups while preserving the immutable audit history.
- **Expense Creation, Editing & Proportional Redistribution:** Create and edit expenses; editing an amount redistributes existing member shares proportionally.
- **4 Split Modes + Proportional GST & Delivery:** Equal, exact, percentage, and itemized splits. In itemized mode, GST/tax and delivery charges are allocated in exact proportion to each member's assigned item subtotals, with live balance validation (`Balanced ✓`).
- **Receipt Image OCR:** Built-in Tesseract.js receipt scanning that extracts merchant, date, line items, quantities, GST, and total into editable form fields for human review.
- **Interactive Analytics & Debt Simplification:**
  - Interactive category spending donut chart with click-to-filter expenses.
  - Member **Paid vs. Fair Share** comparison bar chart.
  - Greedy min-cash-flow algorithm with an interactive settlement flow graph that collapses circular debts into the fewest possible transfers.
- **Settlement Tracking & Immutable Audit Feed:** Mark suggested transfers as settled with automatic balance recalculation, backed by a PostgreSQL trigger-enforced append-only activity log.
- **Persistent Light / Dark Theme:** Responsive layout with smooth transitions and saved theme preferences.

## Requirements

- Node.js 20+
- PostgreSQL 14+
- A Firebase project with **Google** and **Email/Password** sign-in methods enabled

## Setup on Windows / VS Code

### 1. Database

Create the database once:

```cmd
"C:\Program Files\PostgreSQL\15\bin\psql.exe" -U postgres

```

At the PostgreSQL prompt:

```sql
CREATE DATABASE settlewise;
\q

```

From the project root, apply the schema (safe to re-run on an existing database):

```cmd
"C:\Program Files\PostgreSQL\15\bin\psql.exe" -U postgres -d settlewise -f server/schema.sql

```

*(If PostgreSQL is installed in another version folder, replace `15` in the path.)*

### 2. Firebase Credentials

1. In the [Firebase Console](https://console.firebase.google.com/), enable **Google** and **Email/Password** under **Authentication → Sign-in method**.
2. Download your Firebase Admin SDK private key from **Project Settings → Service accounts → Generate new private key** and save it as `server/serviceAccountKey.json` (kept out of Git via `.gitignore`).
3. Copy your Web App config values from **Project Settings → General → Your apps** for `client/.env`.

### 3. Backend

Open Terminal 1:

```cmd
cd /d J:\SettleWise_Pro_JahnviSrivastava\settlewise\server
copy .env.example .env

```

Edit `server/.env` and set your PostgreSQL credentials and Firebase key path:

```env
PORT=4000
DATABASE_URL=postgres://postgres:YOUR_PASSWORD@localhost:5432/settlewise
JWT_SECRET=replace_with_a_long_random_secret
CLIENT_ORIGIN=http://localhost:5173
FIREBASE_SERVICE_ACCOUNT=./serviceAccountKey.json

```

Then install dependencies and start the API:

```cmd
npm install
npm run dev

```

Keep Terminal 1 running. Health check: `http://localhost:4000/api/health`.

### 4. Frontend

Open Terminal 2:

```cmd
cd /d J:\SettleWise_Pro_JahnviSrivastava\settlewise\client

```

Create `client/.env` with your Firebase Web SDK keys:

```env
VITE_FIREBASE_API_KEY=your_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id

```

Then install dependencies and start the Vite dev server:

```cmd
npm install
npm run dev

```

Open `http://localhost:5173`.





