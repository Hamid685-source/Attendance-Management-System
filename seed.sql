USE attendance_db;

INSERT INTO classes (name, section) VALUES
  ('BS Computer Science', 'A'),
  ('BS Computer Science', 'B'),
  ('BS Software Engineering', 'A')
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO students (name, roll_no, email, phone, class_id) VALUES
  ('Ali Khan', 'CS-A-001', 'ali@example.com', '03000000001', 1),
  ('Sara Ahmed', 'CS-A-002', 'sara@example.com', '03000000002', 1),
  ('Hassan Raza', 'CS-A-003', 'hassan@example.com', '03000000003', 1),
  ('Mina Shah', 'CS-B-001', 'mina@example.com', '03000000004', 2),
  ('Usman Malik', 'SE-A-001', 'usman@example.com', '03000000005', 3)
ON DUPLICATE KEY UPDATE name = VALUES(name), email = VALUES(email), phone = VALUES(phone);

INSERT INTO teachers (name, email, password_hash, subject, phone, department, status) VALUES
  ('Dr. Alice', 'teacher1@example.com', 'ef92b778bafe771e8929ab57e53aafd9ec052250100a8e9e3c22e7d77564d24a', 'Mathematics', '03000000010', 'Science', 'Active'),
  ('Dr. Bob', 'teacher2@example.com', 'ef92b778bafe771e8929ab57e53aafd9ec052250100a8e9e3c22e7d77564d24a', 'Physics', '03000000011', 'Science', 'Active')
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  password_hash = VALUES(password_hash),
  subject = VALUES(subject),
  phone = VALUES(phone),
  department = VALUES(department),
  status = VALUES(status);
