-- Add the remaining IIUC departments to LIMS (after migrations 006-008).
-- Existing: BBA, CSE, EEE, ELL, LLB. This adds the other 10 from the IIUC program list.
-- Idempotent: every insert is guarded by WHERE NOT EXISTS on the unique
-- department_code, so re-running this file is safe and changes nothing.

INSERT INTO departments (department_name, department_code, status)
SELECT 'Computer & Communication Engineering', 'CCE', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'CCE');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Electronic & Telecommunication Engineering', 'ETE', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'ETE');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Civil Engineering', 'CE', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'CE');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Pharmacy', 'PHARM', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'PHARM');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Economics & Banking', 'EB', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'EB');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Arabic Language & Literature', 'ALL', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'ALL');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Qur''anic Sciences & Islamic Studies', 'QSIS', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'QSIS');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Da''wah & Islamic Studies', 'DIS', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'DIS');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Sciences of Hadith & Islamic Studies', 'SHIS', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'SHIS');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Shariah & Islamic Studies', 'SIS', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'SIS');
