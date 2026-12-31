const express = require('express');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
require('dotenv').config();

const { adminPool, baseConfig, connectionString, getRolePool, runTimedQuery } = require('./db');
const { TASK2_QUERIES, TASK3_QUERIES } = require('./sqlCatalog');

const execFileAsync = promisify(execFile);
const app = express();
const PORT = Number(process.env.PORT || 3000);
const DB_DIR = path.join(__dirname, '..', 'db');
const BACKUP_DIR = path.join(__dirname, '..', 'backups');

if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

function formatPgError(err) {
  const codeMap = {
    '23505': 'Duplicate value violates unique constraint',
    '23503': 'Referenced record does not exist or is in use',
    '23514': 'Value violates table CHECK constraint',
    '22P02': 'Invalid input syntax for column type',
    '42501': 'Permission denied by PostgreSQL RBAC policy',
    '40P01': 'Deadlock detected',
  };
  return {
    error: err.message || 'Database error',
    pgCode: err.code || null,
    hint: err.code ? codeMap[err.code] || null : null,
    detail: err.detail || null,
    constraint: err.constraint || null,
  };
}

function getPoolFromReq(req) {
  const requestedRole = req.headers['x-db-role'] || req.query.role || 'hospital_admin';
  const valid = ['hospital_admin', 'administrator', 'doctor', 'receptionist'];
  const role = valid.includes(requestedRole) ? requestedRole : 'hospital_admin';
  return { role, pool: getRolePool(role) };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ------------------------------------------------------------
// Health & Overview
// ------------------------------------------------------------
app.get('/api/health', async (req, res) => {
  try {
    const versionRes = await adminPool.query('SELECT version(), current_database() AS db, current_user AS usr');
    const countsRes = await adminPool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM departments) AS departments,
        (SELECT COUNT(*)::int FROM doctors) AS doctors,
        (SELECT COUNT(*)::int FROM patients) AS patients,
        (SELECT COUNT(*)::int FROM appointments WHERE reason NOT LIKE 'Synthetic load row %') AS appointments_real,
        (SELECT COUNT(*)::int FROM appointments) AS appointments_total,
        (SELECT COUNT(*)::int FROM consultations) AS consultations,
        (SELECT COUNT(*)::int FROM prescriptions) AS prescriptions,
        (SELECT COUNT(*)::int FROM bills) AS bills,
        (SELECT COUNT(*)::int FROM payments) AS payments
    `);
    res.json({
      connected: true,
      database: versionRes.rows[0].db,
      user: versionRes.rows[0].usr,
      version: versionRes.rows[0].version.split(' on ')[0],
      counts: countsRes.rows[0],
    });
  } catch (err) {
    res.status(500).json({ connected: false, ...formatPgError(err) });
  }
});

app.get('/api/dashboard', async (req, res) => {
  try {
    const [stats, recentAppointments, outstandingBills, deptRevenue] = await Promise.all([
      adminPool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM patients) AS total_patients,
          (SELECT COUNT(*)::int FROM doctors) AS total_doctors,
          (SELECT COUNT(*)::int FROM departments) AS total_departments,
          (SELECT COUNT(*)::int FROM appointments WHERE status <> 'Completed' AND reason NOT LIKE 'Synthetic load row %') AS pending_appointments,
          (SELECT COUNT(*)::int FROM appointments) AS total_appointments_all,
          (SELECT COUNT(*)::int FROM appointments WHERE reason LIKE 'Synthetic load row %') AS synthetic_rows,
          (SELECT COALESCE(SUM(amount_paid), 0.00) FROM payments) AS total_collected,
          (SELECT COALESCE(SUM(balance_due), 0.00) FROM bills WHERE status IN ('Unpaid', 'Partially Paid')) AS total_outstanding
      `),
      adminPool.query(`
        SELECT a.appointment_id, p.hospital_number, p.full_name AS patient_name,
               d.full_name AS doctor_name, dept.dept_name, a.scheduled_at, a.status, a.reason
        FROM appointments a
        JOIN patients p ON a.patient_id = p.patient_id
        JOIN doctors d ON a.doctor_id = d.doctor_id
        JOIN departments dept ON a.dept_id = dept.dept_id
        WHERE a.reason NOT LIKE 'Synthetic load row %'
        ORDER BY a.scheduled_at DESC
        LIMIT 8
      `),
      adminPool.query(`
        SELECT p.hospital_number, p.full_name AS patient_name, p.phone,
               b.bill_id, b.total_amount, b.amount_paid, b.balance_due, b.status
        FROM bills b
        JOIN patients p ON b.patient_id = p.patient_id
        WHERE b.balance_due > 0 AND b.status IN ('Unpaid', 'Partially Paid')
        ORDER BY b.balance_due DESC, p.full_name
      `),
      adminPool.query(`
        SELECT dept.dept_name,
               COUNT(DISTINCT b.bill_id)::int AS total_bills,
               COALESCE(SUM(b.total_amount), 0.00) AS total_billed,
               COALESCE(SUM(b.amount_paid), 0.00) AS total_collected,
               COALESCE(SUM(b.balance_due), 0.00) AS total_outstanding
        FROM departments dept
        LEFT JOIN appointments a ON dept.dept_id = a.dept_id
        LEFT JOIN consultations c ON a.appointment_id = c.appointment_id
        LEFT JOIN bills b ON c.consultation_id = b.consultation_id
        GROUP BY dept.dept_id, dept.dept_name
        ORDER BY total_collected DESC, dept.dept_name ASC
      `),
    ]);

    res.json({
      stats: stats.rows[0],
      recentAppointments: recentAppointments.rows,
      outstandingBills: outstandingBills.rows,
      deptRevenue: deptRevenue.rows,
    });
  } catch (err) {
    res.status(500).json(formatPgError(err));
  }
});

// ------------------------------------------------------------
// Task 1: Read & CRUD Endpoints (showing exact SQL executed)
// ------------------------------------------------------------
app.get('/api/records/:table', async (req, res) => {
  const { table } = req.params;
  const includeSynthetic = req.query.includeSynthetic === 'true';
  const limit = Math.min(Number(req.query.limit || 200), 1000);

  const queries = {
    departments: {
      sql: `SELECT dept_id, dept_name, floor_number, phone FROM departments ORDER BY dept_id ASC`,
      params: [],
    },
    doctors: {
      sql: `SELECT d.doctor_id, d.staff_number, d.full_name, d.specialization, d.email, d.dept_id, dept.dept_name
            FROM doctors d
            JOIN departments dept ON d.dept_id = dept.dept_id
            ORDER BY d.doctor_id ASC`,
      params: [],
    },
    patients: {
      sql: `SELECT patient_id, hospital_number, full_name, dob, gender, phone, email
            FROM patients
            ORDER BY patient_id ASC`,
      params: [],
    },
    appointments: {
      sql: includeSynthetic
        ? `SELECT a.appointment_id, a.patient_id, p.hospital_number, p.full_name AS patient_name,
                  a.doctor_id, d.staff_number, d.full_name AS doctor_name,
                  a.dept_id, dept.dept_name, a.scheduled_at, a.status, a.reason
           FROM appointments a
           JOIN patients p ON a.patient_id = p.patient_id
           JOIN doctors d ON a.doctor_id = d.doctor_id
           JOIN departments dept ON a.dept_id = dept.dept_id
           ORDER BY a.scheduled_at DESC
           LIMIT $1`
        : `SELECT a.appointment_id, a.patient_id, p.hospital_number, p.full_name AS patient_name,
                  a.doctor_id, d.staff_number, d.full_name AS doctor_name,
                  a.dept_id, dept.dept_name, a.scheduled_at, a.status, a.reason
           FROM appointments a
           JOIN patients p ON a.patient_id = p.patient_id
           JOIN doctors d ON a.doctor_id = d.doctor_id
           JOIN departments dept ON a.dept_id = dept.dept_id
           WHERE a.reason IS NULL OR a.reason NOT LIKE 'Synthetic load row %'
           ORDER BY a.scheduled_at DESC
           LIMIT $1`,
      params: [limit],
    },
    consultations: {
      sql: `SELECT c.consultation_id, c.appointment_id, p.hospital_number, p.full_name AS patient_name,
                   d.full_name AS doctor_name, dept.dept_name, c.diagnosis, c.notes, c.fee, c.consulted_at
            FROM consultations c
            JOIN appointments a ON c.appointment_id = a.appointment_id
            JOIN patients p ON a.patient_id = p.patient_id
            JOIN doctors d ON a.doctor_id = d.doctor_id
            JOIN departments dept ON a.dept_id = dept.dept_id
            ORDER BY c.consulted_at DESC`,
      params: [],
    },
    prescriptions: {
      sql: `SELECT pr.prescription_id, pr.consultation_id, p.full_name AS patient_name,
                   c.diagnosis, pr.medication_name, pr.dosage, pr.duration, pr.instructions
            FROM prescriptions pr
            JOIN consultations c ON pr.consultation_id = c.consultation_id
            JOIN appointments a ON c.appointment_id = a.appointment_id
            JOIN patients p ON a.patient_id = p.patient_id
            ORDER BY pr.prescription_id DESC`,
      params: [],
    },
    bills: {
      sql: `SELECT b.bill_id, b.patient_id, p.hospital_number, p.full_name AS patient_name,
                   b.consultation_id, c.diagnosis, b.total_amount, b.amount_paid, b.balance_due,
                   b.status, b.created_at
            FROM bills b
            JOIN patients p ON b.patient_id = p.patient_id
            LEFT JOIN consultations c ON b.consultation_id = c.consultation_id
            ORDER BY b.bill_id DESC`,
      params: [],
    },
    payments: {
      sql: `SELECT py.payment_id, py.bill_id, p.hospital_number, p.full_name AS patient_name,
                   py.amount_paid, py.method, py.reference_code, py.paid_at
            FROM payments py
            JOIN bills b ON py.bill_id = b.bill_id
            JOIN patients p ON b.patient_id = p.patient_id
            ORDER BY py.paid_at DESC, py.payment_id DESC`,
      params: [],
    },
  };

  const entry = queries[table];
  if (!entry) return res.status(404).json({ error: `Unknown table: ${table}` });

  try {
    const { role, pool } = getPoolFromReq(req);
    const result = await runTimedQuery(pool, entry.sql, entry.params);
    res.json({ role, ...result });
  } catch (err) {
    res.status(err.code === '42501' ? 403 : 500).json({ ...formatPgError(err), sql: entry.sql, params: entry.params });
  }
});

// Register department
app.post('/api/departments', async (req, res) => {
  const { dept_name, floor_number, phone } = req.body;
  const sql = `INSERT INTO departments (dept_name, floor_number, phone)
VALUES ($1, $2, $3)
RETURNING *;`;
  const params = [dept_name?.trim(), Number(floor_number), phone?.trim()];
  try {
    const { role, pool } = getPoolFromReq(req);
    const result = await runTimedQuery(pool, sql, params);
    res.status(201).json({ role, ...result });
  } catch (err) {
    res.status(err.code === '42501' ? 403 : 400).json({ ...formatPgError(err), sql, params });
  }
});

// Register doctor
app.post('/api/doctors', async (req, res) => {
  const { staff_number, full_name, specialization, email, dept_id } = req.body;
  const sql = `INSERT INTO doctors (staff_number, full_name, specialization, email, dept_id)
VALUES ($1, $2, $3, $4, $5)
RETURNING *;`;
  const params = [staff_number?.trim(), full_name?.trim(), specialization?.trim(), email?.trim(), Number(dept_id)];
  try {
    const { role, pool } = getPoolFromReq(req);
    const result = await runTimedQuery(pool, sql, params);
    res.status(201).json({ role, ...result });
  } catch (err) {
    res.status(err.code === '42501' ? 403 : 400).json({ ...formatPgError(err), sql, params });
  }
});

// Register patient
app.post('/api/patients', async (req, res) => {
  const { hospital_number, full_name, dob, gender, phone, email } = req.body;
  const sql = `INSERT INTO patients (hospital_number, full_name, dob, gender, phone, email)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;`;
  const params = [
    hospital_number?.trim(),
    full_name?.trim(),
    dob,
    gender,
    phone?.trim(),
    email?.trim() ? email.trim() : null,
  ];
  try {
    const { role, pool } = getPoolFromReq(req);
    const result = await runTimedQuery(pool, sql, params);
    res.status(201).json({ role, ...result });
  } catch (err) {
    res.status(err.code === '42501' ? 403 : 400).json({ ...formatPgError(err), sql, params });
  }
});

// Schedule appointment
app.post('/api/appointments', async (req, res) => {
  const { patient_id, doctor_id, dept_id, scheduled_at, status, reason } = req.body;
  const sql = `INSERT INTO appointments (patient_id, doctor_id, dept_id, scheduled_at, status, reason)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;`;
  const params = [
    Number(patient_id),
    Number(doctor_id),
    Number(dept_id),
    scheduled_at,
    status || 'Scheduled',
    reason?.trim() || null,
  ];
  try {
    const { role, pool } = getPoolFromReq(req);
    const result = await runTimedQuery(pool, sql, params);
    res.status(201).json({ role, ...result });
  } catch (err) {
    res.status(err.code === '42501' ? 403 : 400).json({ ...formatPgError(err), sql, params });
  }
});

// Update appointment status
app.patch('/api/appointments/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  const sql = `UPDATE appointments SET status = $1 WHERE appointment_id = $2 RETURNING *;`;
  const params = [status, Number(id)];
  try {
    const { role, pool } = getPoolFromReq(req);
    const result = await runTimedQuery(pool, sql, params);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Appointment not found', sql, params });
    res.json({ role, ...result });
  } catch (err) {
    res.status(err.code === '42501' ? 403 : 400).json({ ...formatPgError(err), sql, params });
  }
});

// Record consultation (optionally mark appointment completed & create bill)
app.post('/api/consultations', async (req, res) => {
  const { appointment_id, notes, diagnosis, fee, auto_bill } = req.body;
  const sql = `INSERT INTO consultations (appointment_id, notes, diagnosis, fee)
VALUES ($1, $2, $3, $4)
RETURNING *;`;
  const params = [Number(appointment_id), notes?.trim() || null, diagnosis?.trim(), Number(fee)];

  const { role, pool } = getPoolFromReq(req);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cRes = await client.query(sql, params);
    const consultation = cRes.rows[0];
    let createdBill = null;

    if (auto_bill) {
      const apptRes = await client.query(
        'SELECT patient_id FROM appointments WHERE appointment_id = $1',
        [Number(appointment_id)]
      );
      if (apptRes.rows[0]) {
        const feeNum = Number(fee);
        const bRes = await client.query(
          `INSERT INTO bills (patient_id, consultation_id, total_amount, amount_paid, balance_due, status)
           VALUES ($1, $2, $3, 0.00, $3, 'Unpaid')
           RETURNING *;`,
          [apptRes.rows[0].patient_id, consultation.consultation_id, feeNum]
        );
        createdBill = bRes.rows[0];
        await client.query(
          `UPDATE appointments SET status = 'Completed' WHERE appointment_id = $1`,
          [Number(appointment_id)]
        );
      }
    }

    await client.query('COMMIT');
    res.status(201).json({ role, sql, params, rows: [consultation], bill: createdBill, rowCount: 1 });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(err.code === '42501' ? 403 : 400).json({ ...formatPgError(err), sql, params });
  } finally {
    client.release();
  }
});

// Create prescription
app.post('/api/prescriptions', async (req, res) => {
  const { consultation_id, medication_name, dosage, duration, instructions } = req.body;
  const sql = `INSERT INTO prescriptions (consultation_id, medication_name, dosage, duration, instructions)
VALUES ($1, $2, $3, $4, $5)
RETURNING *;`;
  const params = [
    Number(consultation_id),
    medication_name?.trim(),
    dosage?.trim(),
    duration?.trim(),
    instructions?.trim() || null,
  ];
  try {
    const { role, pool } = getPoolFromReq(req);
    const result = await runTimedQuery(pool, sql, params);
    res.status(201).json({ role, ...result });
  } catch (err) {
    res.status(err.code === '42501' ? 403 : 400).json({ ...formatPgError(err), sql, params });
  }
});

// Create bill
app.post('/api/bills', async (req, res) => {
  const { patient_id, consultation_id, total_amount } = req.body;
  const total = Number(total_amount);
  const sql = `INSERT INTO bills (patient_id, consultation_id, total_amount, amount_paid, balance_due, status)
VALUES ($1, $2, $3, 0.00, $3, 'Unpaid')
RETURNING *;`;
  const params = [Number(patient_id), consultation_id ? Number(consultation_id) : null, total];
  try {
    const { role, pool } = getPoolFromReq(req);
    const result = await runTimedQuery(pool, sql, params);
    res.status(201).json({ role, ...result });
  } catch (err) {
    res.status(err.code === '42501' ? 403 : 400).json({ ...formatPgError(err), sql, params });
  }
});

// ------------------------------------------------------------
// Task 2: Parameterized SQL Query Runner
// ------------------------------------------------------------
app.get('/api/queries', async (req, res) => {
  try {
    const [patients, doctors] = await Promise.all([
      adminPool.query('SELECT hospital_number, full_name FROM patients ORDER BY hospital_number'),
      adminPool.query('SELECT staff_number, full_name FROM doctors ORDER BY staff_number'),
    ]);
    res.json({
      queries: TASK2_QUERIES,
      options: {
        patients_hospital_number: patients.rows.map((p) => ({
          value: p.hospital_number,
          label: `${p.hospital_number} — ${p.full_name}`,
        })),
        doctors_staff_number: doctors.rows.map((d) => ({
          value: d.staff_number,
          label: `${d.staff_number} — ${d.full_name}`,
        })),
      },
    });
  } catch (err) {
    res.status(500).json(formatPgError(err));
  }
});

app.post('/api/queries/:id', async (req, res) => {
  const queryDef = TASK2_QUERIES.find((q) => q.id === req.params.id);
  if (!queryDef) return res.status(404).json({ error: 'Query not found' });

  const input = req.body || {};
  const params = queryDef.params.map((p) => {
    const raw = input[p.name] !== undefined && input[p.name] !== '' ? input[p.name] : p.defaultValue;
    return p.type === 'number' ? Number(raw) : String(raw).trim();
  });

  try {
    const { role, pool } = getPoolFromReq(req);
    const result = await runTimedQuery(pool, queryDef.sql, params);
    res.json({
      id: queryDef.id,
      title: queryDef.title,
      role,
      ...result,
    });
  } catch (err) {
    res.status(err.code === '42501' ? 403 : 400).json({
      ...formatPgError(err),
      sql: queryDef.sql,
      params,
    });
  }
});

// ------------------------------------------------------------
// Task 3: Indexing & Query Performance Benchmarking
// ------------------------------------------------------------
app.get('/api/perf/status', async (req, res) => {
  try {
    const [counts, indexes] = await Promise.all([
      adminPool.query(`
        SELECT
          COUNT(*)::int AS total_appointments,
          COUNT(*) FILTER (WHERE reason LIKE 'Synthetic load row %')::int AS synthetic_rows,
          (SELECT COUNT(*)::int FROM bills) AS total_bills
        FROM appointments
      `),
      adminPool.query(`
        SELECT indexname, tablename, indexdef
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname IN (
            'idx_appointments_doctor_status',
            'idx_appointments_patient_time',
            'idx_bills_patient_status'
          )
        ORDER BY indexname
      `),
    ]);
    res.json({
      counts: counts.rows[0],
      indexes: indexes.rows,
      catalog: Object.values(TASK3_QUERIES),
    });
  } catch (err) {
    res.status(500).json(formatPgError(err));
  }
});

app.post('/api/perf/load', async (req, res) => {
  const count = Math.min(Math.max(Number(req.body?.count || 50000), 100), 100000);
  const sql = `INSERT INTO appointments (patient_id, doctor_id, dept_id, scheduled_at, status, reason)
SELECT
    1 + (g % 3),
    1 + (g % 3),
    CASE (g % 3) WHEN 0 THEN 1 WHEN 1 THEN 2 ELSE 4 END,
    TIMESTAMP '2026-01-01 08:00:00' + (g || ' minutes')::INTERVAL,
    CASE WHEN g % 4 = 0 THEN 'Scheduled' ELSE 'Completed' END,
    'Synthetic load row ' || g
FROM generate_series(1, $1::int) AS g;`;

  try {
    const result = await runTimedQuery(adminPool, sql, [count]);
    await adminPool.query('ANALYZE appointments; ANALYZE bills;');
    res.json({
      inserted: result.rowCount,
      durationMs: result.durationMs,
      sql,
      params: [count],
    });
  } catch (err) {
    res.status(500).json({ ...formatPgError(err), sql, params: [count] });
  }
});

app.delete('/api/perf/load', async (req, res) => {
  const sql = `DELETE FROM appointments WHERE reason LIKE 'Synthetic load row %';`;
  try {
    const result = await runTimedQuery(adminPool, sql, []);
    await adminPool.query('ANALYZE appointments;');
    res.json({ deleted: result.rowCount, durationMs: result.durationMs, sql, params: [] });
  } catch (err) {
    res.status(500).json(formatPgError(err));
  }
});

app.post('/api/perf/indexes', async (req, res) => {
  const statements = [
    `CREATE INDEX IF NOT EXISTS idx_appointments_doctor_status ON appointments (doctor_id, status);`,
    `CREATE INDEX IF NOT EXISTS idx_appointments_patient_time ON appointments (patient_id, scheduled_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_bills_patient_status ON bills (patient_id, status);`,
    `ANALYZE appointments;`,
    `ANALYZE bills;`,
  ];
  try {
    const start = process.hrtime.bigint();
    for (const st of statements) {
      await adminPool.query(st);
    }
    const durationMs = Number((Number(process.hrtime.bigint() - start) / 1e6).toFixed(3));
    const idxRes = await adminPool.query(`
      SELECT indexname, tablename, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname IN (
          'idx_appointments_doctor_status',
          'idx_appointments_patient_time',
          'idx_bills_patient_status'
        )
      ORDER BY indexname
    `);
    res.json({ durationMs, sql: statements.join('\n'), indexes: idxRes.rows });
  } catch (err) {
    res.status(500).json(formatPgError(err));
  }
});

app.delete('/api/perf/indexes', async (req, res) => {
  const statements = [
    `DROP INDEX IF EXISTS idx_appointments_doctor_status;`,
    `DROP INDEX IF EXISTS idx_appointments_patient_time;`,
    `DROP INDEX IF EXISTS idx_bills_patient_status;`,
    `ANALYZE appointments;`,
    `ANALYZE bills;`,
  ];
  try {
    const start = process.hrtime.bigint();
    for (const st of statements) {
      await adminPool.query(st);
    }
    const durationMs = Number((Number(process.hrtime.bigint() - start) / 1e6).toFixed(3));
    res.json({ durationMs, sql: statements.join('\n'), indexes: [] });
  } catch (err) {
    res.status(500).json(formatPgError(err));
  }
});

function extractNodeTypes(planNode, out = []) {
  if (!planNode) return out;
  out.push(planNode['Node Type'] + (planNode['Index Name'] ? ` (${planNode['Index Name']})` : ''));
  if (Array.isArray(planNode.Plans)) {
    planNode.Plans.forEach((child) => extractNodeTypes(child, out));
  }
  return out;
}

app.post('/api/perf/explain', async (req, res) => {
  const { query_id, doctor_id, status, patient_id, bill_status } = req.body || {};
  const qDef = TASK3_QUERIES[query_id] || TASK3_QUERIES.doctor_status;

  let params;
  if (qDef.id === 'doctor_status') {
    params = [Number(doctor_id || 1), status || 'Completed'];
  } else if (qDef.id === 'patient_time') {
    params = [Number(patient_id || 1)];
  } else {
    params = [Number(patient_id || 1), bill_status || 'Partially Paid'];
  }

  const explainJsonSql = `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${qDef.sql}`;
  const explainTextSql = `EXPLAIN (ANALYZE, BUFFERS) ${qDef.sql}`;

  try {
    const [jsonRes, textRes, idxCheck] = await Promise.all([
      adminPool.query(explainJsonSql, params),
      adminPool.query(explainTextSql, params),
      adminPool.query(`SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname=$1`, [qDef.indexName]),
    ]);

    const report = jsonRes.rows[0]['QUERY PLAN'][0];
    const plan = report.Plan;
    const nodeTypes = extractNodeTypes(plan);
    const usesIndex = nodeTypes.some((n) => n.toLowerCase().includes('index'));
    const planText = textRes.rows.map((r) => r['QUERY PLAN']).join('\n');

    res.json({
      queryId: qDef.id,
      title: qDef.title,
      sql: explainTextSql,
      params,
      indexPresent: idxCheck.rowCount > 0,
      indexName: qDef.indexName,
      usesIndex,
      nodeTypes,
      executionTimeMs: Number(report['Execution Time'].toFixed(3)),
      planningTimeMs: Number(report['Planning Time'].toFixed(3)),
      actualRows: plan['Actual Rows'],
      sharedHitBlocks: plan['Shared Hit Blocks'] ?? 0,
      sharedReadBlocks: plan['Shared Read Blocks'] ?? 0,
      planText,
    });
  } catch (err) {
    res.status(500).json({ ...formatPgError(err), sql: explainTextSql, params });
  }
});

// ------------------------------------------------------------
// Task 4: Transaction Management & Concurrency Simulation
// ------------------------------------------------------------
app.post('/api/transactions/pay', async (req, res) => {
  const { bill_id, amount_paid, method, reference_code, simulate_failure } = req.body || {};
  const billId = Number(bill_id);
  const amount = Number(amount_paid);
  const payMethod = method || 'Mobile Money';
  const refCode = String(reference_code || '').trim();

  const log = [];
  const client = await adminPool.connect();
  let committed = false;

  try {
    if (!refCode) throw new Error('Reference code is required to prevent duplicate payment processing.');
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Payment amount must be greater than 0.');

    log.push({ step: 'BEGIN', sql: 'BEGIN;', params: [], status: 'ok', message: 'Transaction started' });
    await client.query('BEGIN');

    const lockSql = `SELECT bill_id, balance_due, status FROM bills WHERE bill_id = $1 FOR UPDATE;`;
    const lockRes = await client.query(lockSql, [billId]);
    if (lockRes.rowCount === 0) {
      throw new Error(`Bill #${billId} does not exist.`);
    }
    const lockedBill = lockRes.rows[0];
    log.push({
      step: 'LOCK ROW',
      sql: lockSql,
      params: [billId],
      status: 'ok',
      message: `Row locked. Current balance_due: GH₵${Number(lockedBill.balance_due).toFixed(2)}, status: ${lockedBill.status}`,
    });

    const insertSql = `INSERT INTO payments (bill_id, amount_paid, method, reference_code)
VALUES ($1, $2, $3, $4)
RETURNING payment_id, bill_id, amount_paid, method, reference_code, paid_at;`;
    const insertRes = await client.query(insertSql, [billId, amount, payMethod, refCode]);
    log.push({
      step: 'INSERT PAYMENT',
      sql: insertSql,
      params: [billId, amount, payMethod, refCode],
      status: 'ok',
      message: `Recorded payment #${insertRes.rows[0].payment_id} (ref: ${refCode})`,
    });

    if (simulate_failure) {
      log.push({
        step: 'SIMULATED FAILURE',
        sql: '-- Simulated error after INSERT, before UPDATE bills',
        params: [],
        status: 'error',
        message: 'Network / application error injected to prove Atomicity (payment INSERT will be rolled back!)',
      });
      throw new Error('Simulated failure triggered before updating bill balance.');
    }

    const updateSql = `UPDATE bills
SET amount_paid = amount_paid + $1,
    balance_due = balance_due - $1,
    status = CASE WHEN balance_due - $1 = 0 THEN 'Paid' ELSE 'Partially Paid' END
WHERE bill_id = $2
  AND balance_due >= $1
RETURNING *;`;
    const updateRes = await client.query(updateSql, [amount, billId]);

    if (updateRes.rowCount === 0) {
      log.push({
        step: 'UPDATE BILL',
        sql: updateSql,
        params: [amount, billId],
        status: 'error',
        message: `Insufficient balance: tried to pay GH₵${amount.toFixed(2)} against balance GH₵${Number(lockedBill.balance_due).toFixed(2)}. Rolling back payment!`,
      });
      throw new Error(
        `Payment amount (GH₵${amount.toFixed(2)}) exceeds remaining balance (GH₵${Number(lockedBill.balance_due).toFixed(2)}).`
      );
    }

    log.push({
      step: 'UPDATE BILL',
      sql: updateSql,
      params: [amount, billId],
      status: 'ok',
      message: `Bill updated -> amount_paid: GH₵${Number(updateRes.rows[0].amount_paid).toFixed(2)}, balance_due: GH₵${Number(updateRes.rows[0].balance_due).toFixed(2)}, status: ${updateRes.rows[0].status}`,
    });

    await client.query('COMMIT');
    committed = true;
    log.push({ step: 'COMMIT', sql: 'COMMIT;', params: [], status: 'ok', message: 'All changes persisted atomically.' });

    res.json({
      outcome: 'COMMIT',
      committed: true,
      payment: insertRes.rows[0],
      bill: updateRes.rows[0],
      log,
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      // ignore rollback error
    }
    log.push({
      step: 'ROLLBACK',
      sql: 'ROLLBACK;',
      params: [],
      status: 'rollback',
      message: `Transaction aborted atomically. No partial payment or balance change was saved. (${err.message})`,
    });
    res.status(409).json({
      outcome: 'ROLLBACK',
      committed,
      ...formatPgError(err),
      log,
    });
  } finally {
    client.release();
  }
});

// Two-user concurrent payment race simulation on the same bill using FOR UPDATE
app.post('/api/transactions/simulate-concurrency', async (req, res) => {
  const billId = Number(req.body?.bill_id || 2);
  const amountA = Number(req.body?.amount_a || 500);
  const amountB = Number(req.body?.amount_b || 500);
  const methodA = req.body?.method_a || 'Mobile Money';
  const methodB = req.body?.method_b || 'Card';
  const runId = Date.now().toString(36).toUpperCase();
  const refA = `CONC-A-${runId}`;
  const refB = `CONC-B-${runId}`;
  const t0 = Date.now();
  const events = [];
  const push = (actor, phase, detail, status = 'info') => {
    events.push({ offsetMs: Date.now() - t0, actor, phase, detail, status });
  };

  const billCheck = await adminPool.query('SELECT * FROM bills WHERE bill_id = $1', [billId]);
  if (billCheck.rowCount === 0) {
    return res.status(404).json({ error: `Bill #${billId} not found.` });
  }
  const beforeBill = billCheck.rows[0];

  const clientA = await adminPool.connect();
  const clientB = await adminPool.connect();

  let resolveALocked;
  const aLocked = new Promise((resolve) => (resolveALocked = resolve));

  const runUserA = (async () => {
    try {
      await clientA.query('BEGIN');
      push('User A', 'BEGIN', 'Started transaction A (Cashier 1)');
      const lockA = await clientA.query(
        'SELECT bill_id, balance_due, status FROM bills WHERE bill_id = $1 FOR UPDATE',
        [billId]
      );
      push(
        'User A',
        'LOCK ACQUIRED',
        `Locked bill #${billId} via FOR UPDATE (balance: GH₵${Number(lockA.rows[0].balance_due).toFixed(2)})`,
        'ok'
      );
      resolveALocked();

      await sleep(1100); // hold row lock long enough for User B to visibly block on it

      const updA = await clientA.query(
        `UPDATE bills
         SET amount_paid = amount_paid + $1,
             balance_due = balance_due - $1,
             status = CASE WHEN balance_due - $1 = 0 THEN 'Paid' ELSE 'Partially Paid' END
         WHERE bill_id = $2 AND balance_due >= $1
         RETURNING *;`,
        [amountA, billId]
      );
      if (updA.rowCount === 0) {
        await clientA.query('ROLLBACK');
        push('User A', 'ROLLBACK', `Insufficient balance for GH₵${amountA.toFixed(2)}. Rolled back.`, 'rollback');
        return { outcome: 'ROLLBACK' };
      }
      await clientA.query(
        `INSERT INTO payments (bill_id, amount_paid, method, reference_code) VALUES ($1, $2, $3, $4)`,
        [billId, amountA, methodA, refA]
      );
      await clientA.query('COMMIT');
      push(
        'User A',
        'COMMIT',
        `Paid GH₵${amountA.toFixed(2)} (${refA}). New balance: GH₵${Number(updA.rows[0].balance_due).toFixed(2)} (${updA.rows[0].status}). Lock released!`,
        'ok'
      );
      return { outcome: 'COMMIT', bill: updA.rows[0] };
    } catch (err) {
      await clientA.query('ROLLBACK').catch(() => {});
      push('User A', 'ROLLBACK', err.message, 'rollback');
      return { outcome: 'ROLLBACK', error: err.message };
    } finally {
      clientA.release();
    }
  })();

  const runUserB = (async () => {
    await aLocked;
    await sleep(100);
    try {
      await clientB.query('BEGIN');
      push('User B', 'BEGIN', 'Started transaction B (Cashier 2) on the same bill');
      push('User B', 'WAITING ON LOCK', `Attempting SELECT ... FOR UPDATE on bill #${billId} — blocked by User A!`, 'warn');
      const lockB = await clientB.query(
        'SELECT bill_id, balance_due, status FROM bills WHERE bill_id = $1 FOR UPDATE',
        [billId]
      );
      push(
        'User B',
        'LOCK ACQUIRED',
        `Unblocked after User A finished! Sees fresh committed balance: GH₵${Number(lockB.rows[0].balance_due).toFixed(2)}`,
        'info'
      );

      const updB = await clientB.query(
        `UPDATE bills
         SET amount_paid = amount_paid + $1,
             balance_due = balance_due - $1,
             status = CASE WHEN balance_due - $1 = 0 THEN 'Paid' ELSE 'Partially Paid' END
         WHERE bill_id = $2 AND balance_due >= $1
         RETURNING *;`,
        [amountB, billId]
      );
      if (updB.rowCount === 0) {
        await clientB.query('ROLLBACK');
        push(
          'User B',
          'ROLLBACK',
          `Prevented overpayment! Needed GH₵${amountB.toFixed(2)} but remaining balance is GH₵${Number(lockB.rows[0].balance_due).toFixed(2)}.`,
          'rollback'
        );
        return { outcome: 'ROLLBACK', reason: 'Insufficient balance after User A committed' };
      }
      await clientB.query(
        `INSERT INTO payments (bill_id, amount_paid, method, reference_code) VALUES ($1, $2, $3, $4)`,
        [billId, amountB, methodB, refB]
      );
      await clientB.query('COMMIT');
      push(
        'User B',
        'COMMIT',
        `Paid GH₵${amountB.toFixed(2)} (${refB}). New balance: GH₵${Number(updB.rows[0].balance_due).toFixed(2)}.`,
        'ok'
      );
      return { outcome: 'COMMIT', bill: updB.rows[0] };
    } catch (err) {
      await clientB.query('ROLLBACK').catch(() => {});
      push('User B', 'ROLLBACK', err.message, 'rollback');
      return { outcome: 'ROLLBACK', error: err.message };
    } finally {
      clientB.release();
    }
  })();

  const [resA, resB] = await Promise.all([runUserA, runUserB]);
  const afterRes = await adminPool.query('SELECT * FROM bills WHERE bill_id = $1', [billId]);
  events.sort((a, b) => a.offsetMs - b.offsetMs);

  res.json({
    billId,
    beforeBill,
    afterBill: afterRes.rows[0],
    userA: resA,
    userB: resB,
    events,
  });
});

// ------------------------------------------------------------
// Task 5: RBAC Security & Backup/Restore
// ------------------------------------------------------------
app.get('/api/security/roles', async (req, res) => {
  try {
    const [roles, grants] = await Promise.all([
      adminPool.query(`
        SELECT rolname, rolsuper, rolcanlogin, rolcreatedb
        FROM pg_roles
        WHERE rolname IN ('administrator', 'doctor', 'receptionist')
        ORDER BY rolname
      `),
      adminPool.query(`
        SELECT grantee, table_name, STRING_AGG(privilege_type, ', ' ORDER BY privilege_type) AS privileges
        FROM information_schema.role_table_grants
        WHERE table_schema = 'public'
          AND grantee IN ('administrator', 'doctor', 'receptionist')
        GROUP BY grantee, table_name
        ORDER BY grantee, table_name
      `),
    ]);
    res.json({ roles: roles.rows, grants: grants.rows });
  } catch (err) {
    res.status(500).json(formatPgError(err));
  }
});

app.post('/api/security/apply-grants', async (req, res) => {
  const secPath = path.join(DB_DIR, 'security_full.sql');
  try {
    const sql = fs.readFileSync(secPath, 'utf8');
    await adminPool.query(sql);
    res.json({ ok: true, message: 'Task 5 RBAC roles and permissions re-applied.', sql });
  } catch (err) {
    res.status(500).json(formatPgError(err));
  }
});

app.post('/api/security/test', async (req, res) => {
  const { role, operation } = req.body || {};
  const validRoles = ['administrator', 'doctor', 'receptionist'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: 'Select administrator, doctor, or receptionist.' });
  }

  const tests = {
    select_patients: {
      label: 'Read Patients Table',
      sql: `SELECT patient_id, hospital_number, full_name FROM patients LIMIT 3;`,
      params: [],
    },
    insert_patient: {
      label: 'Insert Patient (rolled back)',
      sql: `INSERT INTO patients (hospital_number, full_name, dob, gender, phone) VALUES ('HOS-TEST-RBAC', 'RBAC Test Patient', '1999-01-01', 'Other', '+233-00-000-0000') RETURNING patient_id;`,
      params: [],
    },
    insert_consultation: {
      label: 'Insert Consultation (rolled back)',
      sql: `INSERT INTO consultations (appointment_id, notes, diagnosis, fee) VALUES (3, 'RBAC test', 'Routine check', 100.00) RETURNING consultation_id;`,
      params: [],
    },
    select_payments: {
      label: 'Read Payments Table',
      sql: `SELECT payment_id, bill_id, amount_paid, method FROM payments LIMIT 3;`,
      params: [],
    },
    insert_payment: {
      label: 'Insert Payment (rolled back)',
      sql: `INSERT INTO payments (bill_id, amount_paid, method, reference_code) VALUES (2, 10.00, 'Cash', 'PAY-RBAC-TEST-01') RETURNING payment_id;`,
      params: [],
    },
    delete_payment: {
      label: 'Delete Payment (rolled back)',
      sql: `DELETE FROM payments WHERE payment_id = 1;`,
      params: [],
    },
    update_bill: {
      label: 'Update Bill Status (rolled back)',
      sql: `UPDATE bills SET status = 'Unpaid' WHERE bill_id = 999999;`,
      params: [],
    },
  };

  const test = tests[operation];
  if (!test) return res.status(400).json({ error: 'Unknown test operation.' });

  const pool = getRolePool(role);
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const result = await client.query(test.sql, test.params);
    await client.query('ROLLBACK');
    res.json({
      role,
      operation,
      label: test.label,
      allowed: true,
      sql: test.sql,
      rowCount: result.rowCount,
      message: `ALLOWED — Role "${role}" has permission to execute this statement (test transaction rolled back cleanly).`,
    });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    const isMissingRole = err.code === '28P01' || err.code === '28000' || /role .* does not exist/i.test(err.message || '');
    res.json({
      role,
      operation,
      label: test.label,
      allowed: false,
      sql: test.sql,
      pgCode: err.code || null,
      error: err.message,
      message: isMissingRole
        ? `Role "${role}" is not available on this managed host (CREATE ROLE requires local PostgreSQL privileges). See db/security.sql for the role configuration.`
        : `DENIED (${err.code || 'ERROR'}) — ${err.message}`,
    });
  } finally {
    if (client) client.release();
  }
});

// Backup & Restore using real pg_dump / psql
app.get('/api/backup/list', (req, res) => {
  try {
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.endsWith('.sql'))
      .map((name) => {
        const stat = fs.statSync(path.join(BACKUP_DIR, name));
        return {
          name,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
        };
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    res.json({ backups: files });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/backup/create', async (req, res) => {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `hospital_db_${stamp}.sql`;
  const filePath = path.join(BACKUP_DIR, fileName);
  const env = connectionString
    ? { ...process.env }
    : { ...process.env, PGPASSWORD: process.env.PGPASSWORD || 'hospital_pass_2026' };

  const args = connectionString
    ? [connectionString, '--clean', '--if-exists', '-f', filePath]
    : [
        '-h', baseConfig.host,
        '-p', String(baseConfig.port),
        '-U', process.env.PGUSER || 'hospital_admin',
        '-d', baseConfig.database,
        '--clean',
        '--if-exists',
        '-f', filePath,
      ];

  const displayCmd = connectionString
    ? `pg_dump "$DATABASE_URL" --clean --if-exists -f backups/${fileName}`
    : `pg_dump -h ${baseConfig.host} -p ${baseConfig.port} -U ${process.env.PGUSER || 'hospital_admin'} -d ${baseConfig.database} --clean --if-exists -f backups/${fileName}`;

  try {
    await execFileAsync('pg_dump', args, { env });
    const stat = fs.statSync(filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    res.status(201).json({
      fileName,
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
      command: displayCmd,
      preview: content.split('\n').slice(0, 28).join('\n'),
    });
  } catch (err) {
    res.status(500).json({ error: err.stderr || err.message });
  }
});

app.post('/api/backup/restore', async (req, res) => {
  const fileName = path.basename(String(req.body?.fileName || ''));
  const filePath = path.join(BACKUP_DIR, fileName);
  if (!fileName || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Backup file not found.' });
  }
  const env = connectionString
    ? { ...process.env }
    : { ...process.env, PGPASSWORD: process.env.PGPASSWORD || 'hospital_pass_2026' };

  const args = connectionString
    ? [connectionString, '-v', 'ON_ERROR_STOP=1', '-f', filePath]
    : [
        '-h', baseConfig.host,
        '-p', String(baseConfig.port),
        '-U', process.env.PGUSER || 'hospital_admin',
        '-d', baseConfig.database,
        '-v', 'ON_ERROR_STOP=1',
        '-f', filePath,
      ];

  const displayCmd = connectionString
    ? `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backups/${fileName}`
    : `psql -h ${baseConfig.host} -p ${baseConfig.port} -U ${process.env.PGUSER || 'hospital_admin'} -d ${baseConfig.database} -v ON_ERROR_STOP=1 -f backups/${fileName}`;

  try {
    await execFileAsync('psql', args, { env });
    try {
      await adminPool.query(fs.readFileSync(path.join(DB_DIR, 'security_full.sql'), 'utf8'));
    } catch (_) {
      // Managed Postgres hosts may restrict CREATE ROLE
    }
    res.json({
      ok: true,
      fileName,
      command: displayCmd,
      message: `Database restored cleanly from ${fileName}.`,
    });
  } catch (err) {
    res.status(500).json({ error: err.stderr || err.message });
  }
});

// Reset database to original Task 1 seed data
app.post('/api/db/reset', async (req, res) => {
  try {
    const schemaSql = fs.readFileSync(path.join(DB_DIR, 'schema.sql'), 'utf8');
    await adminPool.query(schemaSql);
    let rolesApplied = true;
    try {
      const securitySql = fs.readFileSync(path.join(DB_DIR, 'security_full.sql'), 'utf8');
      await adminPool.query(securitySql);
    } catch (_) {
      rolesApplied = false;
    }
    res.json({
      ok: true,
      rolesApplied,
      message: rolesApplied
        ? 'Database reset to initial sample records and RBAC roles.'
        : 'Database reset to initial sample records (RBAC role creation skipped on managed host).',
    });
  } catch (err) {
    res.status(500).json(formatPgError(err));
  }
});

// Serve raw SQL scripts for inspection
app.get('/api/scripts/:name', (req, res) => {
  const allowed = ['schema.sql', 'queries.sql', 'indexing.sql', 'transaction.sql', 'security.sql', 'security_full.sql'];
  const name = path.basename(req.params.name);
  if (!allowed.includes(name)) return res.status(404).json({ error: 'Script not found' });
  try {
    const content = fs.readFileSync(path.join(DB_DIR, name), 'utf8');
    res.json({ name, content });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

async function ensureSchemaInitialized() {
  try {
    const check = await adminPool.query(`SELECT to_regclass('public.departments') AS tbl`);
    if (!check.rows[0].tbl) {
      console.log('Empty database detected — initializing schema.sql seed data...');
      const schemaSql = fs.readFileSync(path.join(DB_DIR, 'schema.sql'), 'utf8');
      await adminPool.query(schemaSql);
      console.log('Schema initialized successfully.');
    }
    try {
      const securitySql = fs.readFileSync(path.join(DB_DIR, 'security_full.sql'), 'utf8');
      await adminPool.query(securitySql);
    } catch (roleErr) {
      console.warn('Skipped RBAC role creation (expected on managed free Postgres):', roleErr.message);
    }
  } catch (err) {
    console.error('Database startup check failed:', err.message);
  }
}

ensureSchemaInitialized().finally(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Accra Hospital DB App listening on port ${PORT}`);
  });
});
