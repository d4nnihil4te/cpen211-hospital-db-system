// Parameterized versions of the Task 2 SQL queries.
// UI field values are passed strictly via $1, $2, ... query parameters.

const TASK2_QUERIES = [
  {
    id: 'patient_history',
    number: 1,
    title: 'Patient Appointment History',
    description: 'Retrieve appointment histories for a specific patient by hospital number.',
    badge: 'JOIN',
    sql: `SELECT p.hospital_number, p.full_name AS patient_name, a.appointment_id, a.scheduled_at,
       d.full_name AS doctor_name, dept.dept_name, a.status, a.reason
FROM appointments a
JOIN patients p ON a.patient_id = p.patient_id
JOIN doctors d ON a.doctor_id = d.doctor_id
JOIN departments dept ON a.dept_id = dept.dept_id
WHERE p.hospital_number = $1
ORDER BY a.scheduled_at DESC;`,
    params: [
      {
        name: 'hospital_number',
        label: 'Hospital Number ($1)',
        type: 'select_or_text',
        source: 'patients_hospital_number',
        defaultValue: 'HOS-1001',
        placeholder: 'HOS-1001',
      },
    ],
  },
  {
    id: 'doctor_appointments',
    number: 2,
    title: 'Doctor Assigned Appointments',
    description: 'Display all appointments assigned to a specific doctor by staff number.',
    badge: 'JOIN',
    sql: `SELECT d.staff_number, d.full_name AS doctor_name, a.appointment_id,
       p.hospital_number, p.full_name AS patient_name, a.scheduled_at, a.status, a.reason
FROM appointments a
JOIN doctors d ON a.doctor_id = d.doctor_id
JOIN patients p ON a.patient_id = p.patient_id
WHERE d.staff_number = $1
ORDER BY a.scheduled_at ASC;`,
    params: [
      {
        name: 'staff_number',
        label: 'Staff Number ($1)',
        type: 'select_or_text',
        source: 'doctors_staff_number',
        defaultValue: 'DOC-001',
        placeholder: 'DOC-001',
      },
    ],
  },
  {
    id: 'top_doctors',
    number: 3,
    title: 'Doctors With Highest Appointments',
    description: 'Uses CTEs and DENSE_RANK() window function to identify the busiest doctor(s).',
    badge: 'CTE + Window',
    sql: `WITH doctor_counts AS (
    SELECT d.doctor_id, d.staff_number, d.full_name AS doctor_name, dept.dept_name,
           COUNT(a.appointment_id) AS total_appointments
    FROM doctors d
    JOIN departments dept ON d.dept_id = dept.dept_id
    LEFT JOIN appointments a ON d.doctor_id = a.doctor_id
    GROUP BY d.doctor_id, d.staff_number, d.full_name, dept.dept_name
),
ranked_doctors AS (
    SELECT *, DENSE_RANK() OVER (ORDER BY total_appointments DESC) AS rnk
    FROM doctor_counts
)
SELECT staff_number, doctor_name, dept_name, total_appointments
FROM ranked_doctors
WHERE rnk = 1
ORDER BY doctor_name;`,
    params: [],
  },
  {
    id: 'department_revenue',
    number: 4,
    title: 'Total Revenue by Department',
    description: 'Calculates billed, collected, and outstanding revenue generated per department.',
    badge: 'Aggregate',
    sql: `SELECT dept.dept_name,
       COUNT(DISTINCT b.bill_id) AS total_bills,
       COALESCE(SUM(b.total_amount), 0.00) AS total_billed,
       COALESCE(SUM(b.amount_paid), 0.00) AS total_collected,
       COALESCE(SUM(b.balance_due), 0.00) AS total_outstanding
FROM departments dept
LEFT JOIN appointments a ON dept.dept_id = a.dept_id
LEFT JOIN consultations c ON a.appointment_id = c.appointment_id
LEFT JOIN bills b ON c.consultation_id = b.consultation_id
GROUP BY dept.dept_id, dept.dept_name
ORDER BY total_collected DESC;`,
    params: [],
  },
  {
    id: 'outstanding_bills',
    number: 5,
    title: 'Patients With Outstanding Bills',
    description: 'Finds all unpaid or partially paid bills with remaining balance above threshold.',
    badge: 'Filter',
    sql: `SELECT p.hospital_number, p.full_name AS patient_name, p.phone,
       b.bill_id, b.total_amount, b.amount_paid, b.balance_due, b.status
FROM bills b
JOIN patients p ON b.patient_id = p.patient_id
WHERE b.balance_due > $1 AND b.status IN ('Unpaid', 'Partially Paid')
ORDER BY b.balance_due DESC, p.full_name;`,
    params: [
      {
        name: 'min_balance',
        label: 'Minimum Balance Due (GH₵) ($1)',
        type: 'number',
        defaultValue: 0,
        step: '0.01',
        min: 0,
      },
    ],
  },
  {
    id: 'frequent_patients',
    number: 6,
    title: 'Frequent Hospital Visitors',
    description: 'Retrieves patients with more than N completed hospital visits (default > 3).',
    badge: 'HAVING',
    sql: `SELECT p.patient_id, p.hospital_number, p.full_name AS patient_name,
       COUNT(a.appointment_id) AS total_visits
FROM patients p
JOIN appointments a ON p.patient_id = a.patient_id
WHERE a.status = 'Completed'
GROUP BY p.patient_id, p.hospital_number, p.full_name
HAVING COUNT(a.appointment_id) > $1
ORDER BY total_visits DESC;`,
    params: [
      {
        name: 'min_visits',
        label: 'More Than Visits ($1)',
        type: 'number',
        defaultValue: 3,
        step: '1',
        min: 0,
      },
    ],
  },
  {
    id: 'monthly_revenue',
    number: 7,
    title: 'Monthly Hospital Revenue Report',
    description: 'Uses a CTE and DATE_TRUNC() to aggregate payment totals by billing month.',
    badge: 'CTE',
    sql: `WITH monthly_payments AS (
    SELECT DATE_TRUNC('month', paid_at)::DATE AS month_start,
           COUNT(payment_id) AS payment_count,
           SUM(amount_paid) AS total_collected
    FROM payments
    GROUP BY DATE_TRUNC('month', paid_at)
)
SELECT TO_CHAR(month_start, 'YYYY-MM') AS billing_month, payment_count, total_collected
FROM monthly_payments
ORDER BY billing_month;`,
    params: [],
  },
  {
    id: 'rank_doctors',
    number: 8,
    title: 'Rank Doctors by Consultations',
    description: 'Ranks all doctors by number of consultations performed using DENSE_RANK().',
    badge: 'Window',
    sql: `SELECT d.staff_number, d.full_name AS doctor_name, dept.dept_name,
       COUNT(c.consultation_id) AS consultation_count,
       DENSE_RANK() OVER (ORDER BY COUNT(c.consultation_id) DESC) AS consultation_rank
FROM doctors d
JOIN departments dept ON d.dept_id = dept.dept_id
LEFT JOIN appointments a ON d.doctor_id = a.doctor_id
LEFT JOIN consultations c ON a.appointment_id = c.appointment_id
GROUP BY d.doctor_id, d.staff_number, d.full_name, dept.dept_name
ORDER BY consultation_rank, d.full_name;`,
    params: [],
  },
  {
    id: 'avg_fee_by_dept',
    number: 9,
    title: 'Average Consultation Fee by Dept',
    description: 'Calculates average consultation fee and total consultations per department.',
    badge: 'Aggregate',
    sql: `SELECT dept.dept_name, COUNT(c.consultation_id) AS total_consultations,
       ROUND(COALESCE(AVG(c.fee), 0.00), 2) AS avg_consultation_fee
FROM departments dept
LEFT JOIN appointments a ON dept.dept_id = a.dept_id
LEFT JOIN consultations c ON a.appointment_id = c.appointment_id
GROUP BY dept.dept_id, dept.dept_name
ORDER BY avg_consultation_fee DESC;`,
    params: [],
  },
  {
    id: 'incomplete_appointments',
    number: 10,
    title: 'Incomplete Appointments',
    description: 'Identifies all appointments whose status is not equal to Completed.',
    badge: 'Filter',
    sql: `SELECT a.appointment_id, p.hospital_number, p.full_name AS patient_name,
       d.full_name AS doctor_name, dept.dept_name, a.scheduled_at, a.status, a.reason
FROM appointments a
JOIN patients p ON a.patient_id = p.patient_id
JOIN doctors d ON a.doctor_id = d.doctor_id
JOIN departments dept ON a.dept_id = dept.dept_id
WHERE a.status <> $1
ORDER BY a.scheduled_at ASC;`,
    params: [
      {
        name: 'excluded_status',
        label: 'Exclude Status ($1)',
        type: 'select',
        options: ['Completed', 'Cancelled', 'No-Show', 'Scheduled'],
        defaultValue: 'Completed',
      },
    ],
  },
];

const TASK3_QUERIES = {
  doctor_status: {
    id: 'doctor_status',
    title: 'Doctor + Status Appointments Lookup',
    sql: `SELECT * FROM appointments WHERE doctor_id = $1 AND status = $2`,
    indexName: 'idx_appointments_doctor_status',
    indexSql: `CREATE INDEX IF NOT EXISTS idx_appointments_doctor_status ON appointments (doctor_id, status);`,
  },
  patient_time: {
    id: 'patient_time',
    title: 'Patient Recent Appointments History',
    sql: `SELECT * FROM appointments WHERE patient_id = $1 ORDER BY scheduled_at DESC LIMIT 50`,
    indexName: 'idx_appointments_patient_time',
    indexSql: `CREATE INDEX IF NOT EXISTS idx_appointments_patient_time ON appointments (patient_id, scheduled_at DESC);`,
  },
  bills_patient_status: {
    id: 'bills_patient_status',
    title: 'Patient Bills by Status',
    sql: `SELECT * FROM bills WHERE patient_id = $1 AND status = $2`,
    indexName: 'idx_bills_patient_status',
    indexSql: `CREATE INDEX IF NOT EXISTS idx_bills_patient_status ON bills (patient_id, status);`,
  },
};

module.exports = {
  TASK2_QUERIES,
  TASK3_QUERIES,
};
