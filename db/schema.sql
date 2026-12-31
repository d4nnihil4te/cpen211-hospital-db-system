DROP TABLE IF EXISTS bills CASCADE;
DROP TABLE IF EXISTS payments CASCADE;
DROP TABLE IF EXISTS prescriptions CASCADE;
DROP TABLE IF EXISTS consultations CASCADE;
DROP TABLE IF EXISTS departments CASCADE;
DROP TABLE IF EXISTS appointments CASCADE;
DROP TABLE IF EXISTS doctors CASCADE;
DROP TABLE IF EXISTS patients CASCADE;

CREATE TABLE departments (
    dept_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dept_name VARCHAR(100) NOT NULL UNIQUE,
    floor_number INT NOT NULL CHECK (floor_number BETWEEN 0 AND 20),
    phone VARCHAR(100) NOT NULL
);

CREATE TABLE doctors (
    doctor_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_number VARCHAR(100) NOT NULL UNIQUE,
    full_name VARCHAR(100) NOT NULL,
    specialization VARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL UNIQUE,
    dept_id INT NOT NULL REFERENCES departments(dept_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);

CREATE TABLE patients (
    patient_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    hospital_number VARCHAR(100) NOT NULL UNIQUE,
    full_name VARCHAR(100) NOT NULL,
    dob DATE NOT NULL CHECK (dob <= CURRENT_DATE),
    gender VARCHAR(100) NOT NULL CHECK (gender IN ('Male', 'Female', 'Other')),
    phone VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE
);

CREATE TABLE appointments (
    appointment_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id INT NOT NULL REFERENCES patients(patient_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    doctor_id INT NOT NULL REFERENCES doctors(doctor_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    dept_id INT NOT NULL REFERENCES departments(dept_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    scheduled_at TIMESTAMP NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'Scheduled'
        CHECK (status IN ('Scheduled', 'Completed', 'Cancelled', 'No-Show')),
    reason TEXT
);

CREATE TABLE consultations (
    consultation_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    appointment_id INT NOT NULL UNIQUE REFERENCES appointments(appointment_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    notes TEXT,
    diagnosis TEXT NOT NULL,
    fee NUMERIC(10,2) NOT NULL CHECK (fee >= 0),
    consulted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE prescriptions (
    prescription_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    consultation_id INT NOT NULL REFERENCES consultations(consultation_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    medication_name VARCHAR(100) NOT NULL,
    dosage VARCHAR(100) NOT NULL,
    duration VARCHAR(100) NOT NULL,
    instructions TEXT
);

CREATE TABLE bills (
    bill_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id INT NOT NULL REFERENCES patients(patient_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    consultation_id INT UNIQUE REFERENCES consultations(consultation_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    total_amount NUMERIC(10,2) NOT NULL CHECK (total_amount >= 0),
    amount_paid NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (amount_paid >= 0),
    balance_due NUMERIC(10,2) NOT NULL CHECK (balance_due >= 0),
    status VARCHAR(100) NOT NULL DEFAULT 'Unpaid'
        CHECK (status IN ('Unpaid', 'Partially Paid', 'Paid')),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_bill_balance CHECK (balance_due = total_amount - amount_paid)
);

CREATE TABLE payments (
    payment_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    bill_id INT NOT NULL REFERENCES bills(bill_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    amount_paid NUMERIC(10,2) NOT NULL CHECK (amount_paid > 0),
    method VARCHAR(100) NOT NULL CHECK (method IN ('Cash', 'Mobile Money', 'Card', 'Insurance')),
    reference_code VARCHAR(50) NOT NULL UNIQUE,
    paid_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO departments (dept_name, floor_number, phone)
VALUES
('General Medicine', 1, '+233-30-200-0101'),
('Cardiology', 2, '+233-30-200-0102'),
('Gynecology', 3, '+233-30-200-0103'),
('Pediatrics', 4, '+233-30-200-0104');

INSERT INTO doctors (staff_number, full_name, specialization, email, dept_id) VALUES
('DOC-001', 'Dr. Princess Okafor', 'General Medicine', 'princessok@accrahospital.org', 1),
('DOC-002', 'Dr. Aisha Mohammed', 'Pediatrics', 'amohammed@accrahospital.org', 4),
('DOC-003', 'Dr. Sanni-Daniel Danielle', 'Cardiology', 'dsannidaniel@accrahospital.org', 2);

INSERT INTO patients (hospital_number, full_name, dob, gender, phone, email) VALUES
('HOS-1001', 'Ngozi Joseph-Nwosu', '1995-04-12', 'Female', '+233-24-500-0001', 'ngozijos@example.org'),
('HOS-1002', 'Omololu Arobadi', '1988-11-03', 'Male', '+233-24-500-0002', 'arobadibadi@example.org'),
('HOS-1003', 'Ibrahim Babangida', '2001-07-22', 'Male', '+233-24-500-0003', 'ibrahim.b@example.org');

INSERT INTO appointments (patient_id, doctor_id, dept_id, scheduled_at, status, reason) VALUES
(1, 1, 1, '2026-11-02 09:00:00', 'Completed', 'Persistent heartburn and stomach discomfort'),
(1, 3, 2, '2026-11-10 10:30:00', 'Completed', 'Palpitations and mild chest tightness'),
(2, 2, 4, '2026-11-15 11:00:00', 'Scheduled', 'Routine child checkup and follow-up');

INSERT INTO consultations (appointment_id, notes, diagnosis, fee, consulted_at) VALUES
(1, 'Vitals normal; mild epigastric tenderness', 'Acid reflux (GERD)', 250.00, '2026-11-02 09:25:00'),
(2, 'ECG ordered; slightly elevated heart rate', 'Essential hypertension with palpitations', 650.00, '2026-11-10 11:05:00');

INSERT INTO prescriptions (consultation_id, medication_name, dosage, duration, instructions) VALUES
(1, 'Omeprazole 20mg', '1 capsule daily', '14 days', 'Take 30 minutes before breakfast'),
(2, 'Amlodipine 5mg', '1 tablet daily', '30 days', 'Take in the morning with water; monitor blood pressure');

INSERT INTO bills (patient_id, consultation_id, total_amount, amount_paid, balance_due, status) VALUES
(1, 1, 250.00, 250.00, 0.00, 'Paid'),
(1, 2, 650.00, 150.00, 500.00, 'Partially Paid');

INSERT INTO payments (bill_id, amount_paid, method, reference_code, paid_at) VALUES
(1, 250.00, 'Cash', 'PAY-INIT-001', '2026-11-02 09:40:00'),
(2, 150.00, 'Card', 'PAY-INIT-002', '2026-11-10 11:20:00');
