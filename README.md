# SettleWise Pro

A compact, responsive shared-expense application built with React + Vite, Express and PostgreSQL.

**Made by Jahnvi Srivastava**

## Implemented workflows

- Account registration and login with JWT authentication.
- Personal workspace lookup and group creation.
- Group membership with Admin, Member and Viewer roles. Add an existing SettleWise account by email; re-adding the same email updates its role.
- Admin-only group archive (keeps the immutable audit history intact).
- Create and edit expenses. Editing the amount redistributes existing member shares proportionally.
- Equal, exact, percentage and itemized splits. Itemized GST/tax and delivery are allocated in proportion to assigned item subtotals; item amounts plus tax and delivery must match the entered total.
- Receipt image OCR suggestions with editable form fields. OCR is heuristic; always verify merchant, date, items and totals before saving.
- Group balances and minimum-cash-flow transfer suggestions.
- Settlement records and mark-as-settled workflow. Settled payments are reflected in recalculated balances.
- Group activity/audit feed.
- Persistent light/dark theme and compact typography.

## Requirements

- Node.js 20+
- PostgreSQL 14+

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

From the project root, run the schema. If the database already exists, this command safely applies the added columns and tables too:

```cmd
"C:\Program Files\PostgreSQL\15\bin\psql.exe" -U postgres -d settlewise -f server/schema.sql
```

If PostgreSQL is installed in another version folder, replace `15` in the path.

### 2. Backend

Open Terminal 1:

```cmd
cd /d J:\SettleWise_Pro_Updated\server
copy .env.example .env
```

Edit `server/.env` and set your actual PostgreSQL password:

```env
PORT=4000
DATABASE_URL=postgres://postgres:YOUR_PASSWORD@localhost:5432/settlewise
JWT_SECRET=replace_with_a_long_random_secret
CLIENT_ORIGIN=http://localhost:5173
```

Then:

```cmd
npm install
npm run dev
```

Keep Terminal 1 running. Health check: `http://localhost:4000/api/health`.

### 3. Frontend

Open Terminal 2:

```cmd
cd /d J:\SettleWise_Pro_Updated\client
npm install
npm run dev
```

Open `http://localhost:5173`.

## Notes

- Add members by email; the person must register first.
- A group creator is its first Admin. Admins can add members and change roles by submitting the same email with a new role.
- OCR extraction is approximate and should always be reviewed.
- This is a portfolio project starter, not a production-hardened financial service. Before public deployment add email invitations, password reset, rate limiting, secure cookie/session strategy, file scanning, stronger validation, automated integration tests and deployment secrets management.
