-- TASK 3
INSERT INTO appointments (patient_id, doctor_id, dept_id, scheduled_at, status, reason)
SELECT
    1 + (g % 3),
    1 + (g % 3),
    CASE (g % 3) WHEN 0 THEN 1 WHEN 1 THEN 2 ELSE 4 END,
    TIMESTAMP '2026-01-01 08:00:00' + (g || ' minutes')::INTERVAL,
    CASE WHEN g % 4 = 0 THEN 'Scheduled' ELSE 'Completed' END,
    'Synthetic load row ' || g
FROM generate_series(1, 50000) AS g;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM appointments WHERE doctor_id = 1 AND status = 'Completed';

CREATE INDEX idx_appointments_doctor_status ON appointments (doctor_id, status);
CREATE INDEX idx_appointments_patient_time ON appointments (patient_id, scheduled_at DESC);
CREATE INDEX idx_bills_patient_status ON bills (patient_id, status);

ANALYZE appointments;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM appointments WHERE doctor_id = 1 AND status = 'Completed';
