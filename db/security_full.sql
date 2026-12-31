-- Extended RBAC setup applying the Task 5 roles for live app enforcement
-- Keeps db/security.sql intact; adds sequence/reference grants so roles can run app queries.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'administrator') THEN
        CREATE ROLE administrator LOGIN PASSWORD 'ChangeMe_Admin!';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'doctor') THEN
        CREATE ROLE doctor LOGIN PASSWORD 'ChangeMe_Doctor!';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'receptionist') THEN
        CREATE ROLE receptionist LOGIN PASSWORD 'ChangeMe_Reception!';
    END IF;
END $$;

GRANT CONNECT ON DATABASE hospital_db TO administrator, doctor, receptionist;
GRANT USAGE ON SCHEMA public TO administrator, doctor, receptionist;

-- Administrator: full database table & sequence administration
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO administrator;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO administrator;

-- Receptionist: patient registration and appointments; read-only directory lookups
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM receptionist;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM receptionist;
GRANT SELECT, INSERT, UPDATE ON patients, appointments TO receptionist;
GRANT SELECT ON departments, doctors, bills TO receptionist;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO receptionist;
REVOKE INSERT, UPDATE, DELETE ON payments FROM receptionist;
REVOKE INSERT, UPDATE, DELETE ON consultations, prescriptions, bills, doctors, departments FROM receptionist;

-- Doctor: authorized clinical records; read-only patients/appointments/directory
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM doctor;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM doctor;
GRANT SELECT, INSERT, UPDATE ON consultations, prescriptions TO doctor;
GRANT SELECT ON patients, appointments, doctors, departments TO doctor;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO doctor;
REVOKE INSERT, UPDATE, DELETE ON payments FROM doctor;
REVOKE INSERT, UPDATE, DELETE ON patients, bills, doctors, departments FROM doctor;
