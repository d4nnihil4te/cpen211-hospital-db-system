-- TASK 5
CREATE ROLE administrator LOGIN PASSWORD 'ChangeMe_Admin!';
CREATE ROLE doctor LOGIN PASSWORD 'ChangeMe_Doctor!';
CREATE ROLE receptionist LOGIN PASSWORD 'ChangeMe_Reception!';

GRANT CONNECT ON DATABASE hospital_db TO administrator, doctor, receptionist;
GRANT USAGE ON SCHEMA public TO administrator, doctor, receptionist;

GRANT SELECT, INSERT, UPDATE ON patients, appointments TO receptionist;
GRANT SELECT, INSERT, UPDATE ON consultations, prescriptions TO doctor;
REVOKE INSERT, UPDATE, DELETE ON payments FROM receptionist, doctor;
