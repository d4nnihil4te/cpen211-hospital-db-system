# Accra Hospital Management & Patient Record System (CPEN 211 Project 2)

A full-stack PostgreSQL web application implementing the Accra Hospital `schema.sql`, Task 2 analytical queries, Task 3 indexing benchmarks, Task 4 ACID transactions & concurrency simulation, and Task 5 RBAC security & backup/restore scripts.

Every UI form and filter passes values safely into parameterized PostgreSQL queries (`$1`, `$2`, ...), and the built-in **SQL Log** drawer records every executed statement, bound parameter value, active database role, and real execution time.

## Project Structure

```
hospital-db-app/
├── docs/
│   └── REPORT.md           # Full CPEN 211 report (ER diagram, EXPLAIN ANALYZE, ACID, RBAC)
├── db/
│   ├── schema.sql          # Task 1 schema + sample seed data
│   ├── queries.sql         # Task 2 10 SQL queries
│   ├── indexing.sql        # Task 3 synthetic load, EXPLAIN & indexes
│   ├── transaction.sql     # Task 4 BEGIN/FOR UPDATE/COMMIT script
│   ├── security.sql        # Task 5 roles, grants & revokes
│   └── security_full.sql   # Extended grants (sequences + lookup SELECT) for live app RBAC
├── server/
│   ├── db.js               # pg Pools (admin + administrator/doctor/receptionist roles)
│   ├── sqlCatalog.js       # Parameterized Task 2 & Task 3 query catalog
│   ├── initDb.js           # CLI helper to initialize/reset hospital_db
│   └── index.js            # Express REST API server
└── public/
    ├── index.html          # Main semantic application shell
    ├── css/styles.css      # Responsive clinical daylight design system
    └── js/                 # Modular frontend views (Overview, Records, Queries, Perf, Billing, Security, ER)
```

## Deliverables
- **Full Project Report (Tasks 1–5):** [docs/REPORT.md](docs/REPORT.md)
- **Demo Video:** *(Add demo video link here)*

## Deploy Live (One-Click on Render)
1. Go to [render.com](https://render.com) and sign in with GitHub.
2. Click **New → Blueprint** and select `d4nnihil4te/cpen211-hospital-db-system`.
3. Click **Apply** — Render reads [`render.yaml`](render.yaml), provisions a free PostgreSQL database and Node.js web service, injects `DATABASE_URL` with SSL, and automatically seeds `db/schema.sql` on first startup.

*(Note: Free managed PostgreSQL plans restrict `CREATE ROLE`, so Tasks 1–4 run live in full on Render while Task 5 role-switching demonstrates full enforcement on local PostgreSQL.)*

## Quick Start (Local)

1. Ensure PostgreSQL 14+ is running and create the database & admin user:
   ```sql
   CREATE USER hospital_admin WITH SUPERUSER LOGIN PASSWORD 'hospital_pass_2026';
   CREATE DATABASE hospital_db OWNER hospital_admin;
   ```
2. Copy `.env.example` to `.env` (update credentials if needed).
3. Install dependencies and initialize the database:
   ```bash
   npm install
   npm run db:init
   ```
4. Start the server:
   ```bash
   npm start
   ```
   Open `http://localhost:3000`.

## Notes on the SQL Queries
- **Task 2 (`server/sqlCatalog.js`)**: All 10 queries from `db/queries.sql` are parameterized (`$1`) so UI fields (Hospital Number, Staff Number, Minimum Balance Due, Visit Threshold, Excluded Status) bind directly into PostgreSQL without string interpolation.
- **Task 3 (`Indexing & Perf`)**: Generates synthetic `appointments` rows (`generate_series(1, $1)`), creates/drops the 3 composite indexes (`idx_appointments_doctor_status`, `idx_appointments_patient_time`, `idx_bills_patient_status`), and compares real `EXPLAIN (ANALYZE, BUFFERS)` execution plans side by side.
- **Task 4 (`Billing & ACID`)**: Executes the `BEGIN` -> `SELECT ... FOR UPDATE` -> `INSERT INTO payments` -> `UPDATE bills` -> `COMMIT`/`ROLLBACK` workflow, plus a **2-user concurrent race simulator** using two separate PostgreSQL client connections.
- **Task 5 (`Security & Backup`)**: Enforces real PostgreSQL role privileges via the `administrator`, `doctor`, and `receptionist` roles and performs real `pg_dump` backups and `psql` restores into `backups/`.
