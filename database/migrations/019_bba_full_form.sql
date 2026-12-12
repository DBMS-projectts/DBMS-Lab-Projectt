-- Fix BBA full form: BBA = Bachelor of Business Administration.
-- Idempotent; safe to run more than once. Aiven defaultdb (no USE line).

UPDATE departments
SET department_name = 'Bachelor of Business Administration',
    description = 'Department of Business Administration offering BBA — management, marketing and finance.'
WHERE department_code = 'BBA';
