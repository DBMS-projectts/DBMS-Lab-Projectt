-- Add the remaining IIUC departments to LIMS (run once in MySQL, after migrations 006-008)
-- Existing: BBA, CSE, EEE, ELL, LLB. This adds the other 10 from the IIUC program list.

INSERT INTO departments (department_name, department_code, status) VALUES ('Computer & Communication Engineering', 'CCE', 'ACTIVE');
INSERT INTO departments (department_name, department_code, status) VALUES ('Electronic & Telecommunication Engineering', 'ETE', 'ACTIVE');
INSERT INTO departments (department_name, department_code, status) VALUES ('Civil Engineering', 'CE', 'ACTIVE');
INSERT INTO departments (department_name, department_code, status) VALUES ('Pharmacy', 'PHARM', 'ACTIVE');
INSERT INTO departments (department_name, department_code, status) VALUES ('Economics & Banking', 'EB', 'ACTIVE');
INSERT INTO departments (department_name, department_code, status) VALUES ('Arabic Language & Literature', 'ALL', 'ACTIVE');
INSERT INTO departments (department_name, department_code, status) VALUES ('Qur''anic Sciences & Islamic Studies', 'QSIS', 'ACTIVE');
INSERT INTO departments (department_name, department_code, status) VALUES ('Da''wah & Islamic Studies', 'DIS', 'ACTIVE');
INSERT INTO departments (department_name, department_code, status) VALUES ('Sciences of Hadith & Islamic Studies', 'SHIS', 'ACTIVE');
INSERT INTO departments (department_name, department_code, status) VALUES ('Shariah & Islamic Studies', 'SIS', 'ACTIVE');
