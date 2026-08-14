require("dotenv").config();

const path = require("path");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");

const app = express();
const port = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "frontend")));

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "attendance_db",
  port: Number(process.env.DB_PORT || 3306),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function requireFields(body, fields) {
  const missing = fields.filter((field) => body[field] === undefined || body[field] === "");
  if (missing.length) {
    const error = new Error(`Missing required field(s): ${missing.join(", ")}`);
    error.status = 400;
    throw error;
  }
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function normalizeText(value, fallback = "") {
  const text = String(value || "").trim();
  return text || fallback;
}

// Password Hashing Utility
function hashPassword(password) {
  return crypto.createHash("sha256").update(String(password)).digest("hex");
}

function teacherPayload(teacher) {
  return {
    id: teacher.id,
    name: teacher.name,
    email: teacher.email,
    subject: teacher.subject || "General",
    phone: teacher.phone || "",
    department: teacher.department || "",
    status: teacher.status || "Active",
  };
}

async function createSession(teacherId) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 7);

  await pool.query(
    "INSERT INTO sessions (token, teacher_id, expires_at) VALUES (?, ?, ?)",
    [token, teacherId, expiresAt]
  );

  return token;
}

async function ensureAuthSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS teachers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(120) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      subject VARCHAR(120) NOT NULL,
      phone VARCHAR(30),
      department VARCHAR(120),
      status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_teachers_status (status),
      INDEX idx_teachers_department (department)
    )
  `);

  const [teacherColumns] = await pool.query(`
    SELECT COLUMN_NAME
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'teachers'
  `);
  const columns = new Set(teacherColumns.map((column) => column.COLUMN_NAME));

  if (!columns.has("name")) {
    await pool.query("ALTER TABLE teachers ADD COLUMN name VARCHAR(120) NOT NULL DEFAULT 'Teacher'");
  }
  if (!columns.has("email")) {
    await pool.query("ALTER TABLE teachers ADD COLUMN email VARCHAR(120) NOT NULL");
  }
  if (!columns.has("password_hash")) {
    await pool.query("ALTER TABLE teachers ADD COLUMN password_hash VARCHAR(255) NOT NULL DEFAULT ''");
  }
  if (!columns.has("subject")) {
    await pool.query("ALTER TABLE teachers ADD COLUMN subject VARCHAR(120) NOT NULL DEFAULT 'General'");
  }
  if (!columns.has("phone")) {
    await pool.query("ALTER TABLE teachers ADD COLUMN phone VARCHAR(30)");
  }
  if (!columns.has("department")) {
    await pool.query("ALTER TABLE teachers ADD COLUMN department VARCHAR(120)");
  }
  if (!columns.has("status")) {
    await pool.query("ALTER TABLE teachers ADD COLUMN status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active'");
  }
  if (!columns.has("created_at")) {
    await pool.query("ALTER TABLE teachers ADD COLUMN created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
  }
  if (!columns.has("updated_at")) {
    await pool.query("ALTER TABLE teachers ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
  }

  const [emailIndexes] = await pool.query(`
    SELECT INDEX_NAME
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'teachers'
      AND COLUMN_NAME = 'email'
      AND NON_UNIQUE = 0
  `);
  if (!emailIndexes.length) {
    await pool.query("ALTER TABLE teachers ADD UNIQUE KEY unique_teacher_email (email)");
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      token VARCHAR(255) PRIMARY KEY,
      teacher_id INT NOT NULL,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_sessions_teacher (teacher_id),
      INDEX idx_sessions_expires (expires_at),
      CONSTRAINT fk_sessions_teacher FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE
    )
  `);
}

// Authentication Middleware
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized: Missing or invalid token" });
  }
  const token = authHeader.split(" ")[1];
  try {
    const [rows] = await pool.query(`
      SELECT teachers.* 
      FROM sessions 
      JOIN teachers ON teachers.id = sessions.teacher_id 
      WHERE sessions.token = ? AND sessions.expires_at > NOW()
    `, [token]);
    
    if (!rows.length) {
      return res.status(401).json({ error: "Unauthorized: Session has expired or is invalid" });
    }
    
    req.teacher = rows[0];
    next();
  } catch (err) {
    next(err);
  }
}

// --- Authentication Endpoints ---

app.post("/api/auth/register", asyncHandler(async (req, res) => {
  requireFields(req.body, ["name", "email", "password", "subject"]);
  const name = normalizeText(req.body.name);
  const email = normalizeEmail(req.body.email);
  const subject = normalizeText(req.body.subject, "General");
  const phone = normalizeText(req.body.phone);
  const department = normalizeText(req.body.department);
  const passwordHash = hashPassword(req.body.password);

  if (!name || !email || !req.body.password) {
    const error = new Error("Name, email, and password are required.");
    error.status = 400;
    throw error;
  }
  
  // Check duplicate email
  const [existing] = await pool.query("SELECT id FROM teachers WHERE email = ?", [email]);
  if (existing.length) {
    return res.status(409).json({ error: "Email address is already registered." });
  }

  const [result] = await pool.query(
    "INSERT INTO teachers (name, email, password_hash, subject, phone, department) VALUES (?, ?, ?, ?, ?, ?)",
    [name, email, passwordHash, subject, phone || null, department || null]
  );
  
  const token = await createSession(result.insertId);
  
  res.status(201).json({
    token,
    teacher: teacherPayload({
      id: result.insertId,
      name,
      email,
      subject,
      phone,
      department,
      status: "Active",
    })
  });
}));

app.post("/api/auth/login", asyncHandler(async (req, res) => {
  requireFields(req.body, ["email", "password"]);
  const email = normalizeEmail(req.body.email);
  const passwordHash = hashPassword(req.body.password);
  
  const [rows] = await pool.query(
    "SELECT * FROM teachers WHERE email = ? AND password_hash = ?",
    [email, passwordHash]
  );
  
  if (!rows.length) {
    return res.status(401).json({ error: "Invalid email or password." });
  }
  
  const teacher = rows[0];
  
  // Clear any existing sessions for this teacher to prevent table bloat
  await pool.query("DELETE FROM sessions WHERE teacher_id = ?", [teacher.id]);

  const token = await createSession(teacher.id);
  
  res.json({
    token,
    teacher: teacherPayload(teacher)
  });
}));

app.get("/api/auth/me", requireAuth, asyncHandler(async (req, res) => {
  res.json({ teacher: teacherPayload(req.teacher) });
}));

app.post("/api/auth/logout", requireAuth, asyncHandler(async (req, res) => {
  const authHeader = req.headers.authorization;
  const token = authHeader.split(" ")[1];
  await pool.query("DELETE FROM sessions WHERE token = ?", [token]);
  res.status(204).end();
}));

// --- Business Logic Endpoints ---

app.get("/api/health", asyncHandler(async (req, res) => {
  await pool.query("SELECT 1");
  res.json({ ok: true, message: "Attendance API is connected to MySQL" });
}));

app.get("/api/stats", requireAuth, asyncHandler(async (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const [rows] = await pool.query(`
    SELECT 
      (SELECT COUNT(*) FROM students) AS total_students,
      (SELECT COUNT(*) FROM classes) AS total_classes,
      (SELECT COUNT(*) FROM attendance WHERE attendance_date = ? AND teacher_id = ?) AS marked_today
  `, [date, req.teacher.id]);
  res.json(rows[0] || { total_students: 0, total_classes: 0, marked_today: 0 });
}));

app.get("/api/classes", requireAuth, asyncHandler(async (req, res) => {
  const [rows] = await pool.query("SELECT * FROM classes ORDER BY name");
  res.json(rows);
}));

app.post("/api/classes", requireAuth, asyncHandler(async (req, res) => {
  requireFields(req.body, ["name"]);
  const [result] = await pool.query(
    "INSERT INTO classes (name, section) VALUES (?, ?)",
    [req.body.name.trim(), (req.body.section || "").trim()]
  );
  const [rows] = await pool.query("SELECT * FROM classes WHERE id = ?", [result.insertId]);
  res.status(201).json(rows[0]);
}));

app.get("/api/students", requireAuth, asyncHandler(async (req, res) => {
  const classId = req.query.class_id;
  const params = [];
  let sql = `
    SELECT students.*, classes.name AS class_name, classes.section
    FROM students
    JOIN classes ON classes.id = students.class_id
  `;
  if (classId) {
    sql += " WHERE students.class_id = ?";
    params.push(classId);
  }
  sql += " ORDER BY classes.name, students.roll_no, students.name";
  const [rows] = await pool.query(sql, params);
  res.json(rows);
}));

app.post("/api/students", requireAuth, asyncHandler(async (req, res) => {
  requireFields(req.body, ["name", "roll_no", "class_id"]);
  const [result] = await pool.query(
    "INSERT INTO students (name, roll_no, email, phone, class_id) VALUES (?, ?, ?, ?, ?)",
    [req.body.name.trim(), req.body.roll_no.trim(), req.body.email || null, req.body.phone || null, req.body.class_id]
  );
  const [rows] = await pool.query("SELECT * FROM students WHERE id = ?", [result.insertId]);
  res.status(201).json(rows[0]);
}));

app.put("/api/students/:id", requireAuth, asyncHandler(async (req, res) => {
  requireFields(req.body, ["name", "roll_no", "class_id"]);
  await pool.query(
    "UPDATE students SET name = ?, roll_no = ?, email = ?, phone = ?, class_id = ? WHERE id = ?",
    [req.body.name.trim(), req.body.roll_no.trim(), req.body.email || null, req.body.phone || null, req.body.class_id, req.params.id]
  );
  const [rows] = await pool.query("SELECT * FROM students WHERE id = ?", [req.params.id]);
  res.json(rows[0]);
}));

app.delete("/api/students/:id", requireAuth, asyncHandler(async (req, res) => {
  await pool.query("DELETE FROM students WHERE id = ?", [req.params.id]);
  res.status(204).end();
}));

app.get("/api/attendance", requireAuth, asyncHandler(async (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const classId = req.query.class_id;
  if (!classId) {
    const error = new Error("class_id is required");
    error.status = 400;
    throw error;
  }

  const [rows] = await pool.query(`
    SELECT
      students.id AS student_id,
      students.name,
      students.roll_no,
      COALESCE(attendance.status, 'Present') AS status,
      COALESCE(attendance.remarks, '') AS remarks
    FROM students
    LEFT JOIN attendance
      ON attendance.student_id = students.id 
      AND attendance.attendance_date = ? 
      AND attendance.teacher_id = ?
    WHERE students.class_id = ?
    ORDER BY students.roll_no, students.name
  `, [date, req.teacher.id, classId]);

  res.json({ date, class_id: Number(classId), records: rows });
}));

app.post("/api/attendance/mark", requireAuth, asyncHandler(async (req, res) => {
  requireFields(req.body, ["date", "class_id", "records"]);
  if (!Array.isArray(req.body.records)) {
    const error = new Error("records must be an array");
    error.status = 400;
    throw error;
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const record of req.body.records) {
      await connection.query(`
        INSERT INTO attendance (student_id, class_id, teacher_id, attendance_date, status, remarks)
        VALUES (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE status = VALUES(status), remarks = VALUES(remarks), class_id = VALUES(class_id)
      `, [record.student_id, req.body.class_id, req.teacher.id, req.body.date, record.status, record.remarks || null]);
    }
    await connection.commit();
    res.json({ ok: true, saved: req.body.records.length });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.get("/api/reports/summary", requireAuth, asyncHandler(async (req, res) => {
  const from = req.query.from || new Date().toISOString().slice(0, 10);
  const to = req.query.to || from;
  const classId = req.query.class_id;

  const params = [from, to, req.teacher.id];
  let classFilter = "";
  if (classId) {
    classFilter = " AND students.class_id = ?";
    params.push(classId);
  }

  const [rows] = await pool.query(`
    SELECT
      students.id AS student_id,
      students.name,
      students.roll_no,
      classes.name AS class_name,
      classes.section,
      SUM(attendance.status = 'Present') AS present_count,
      SUM(attendance.status = 'Absent') AS absent_count,
      SUM(attendance.status = 'Late') AS late_count,
      SUM(attendance.status = 'Excused') AS excused_count,
      COUNT(attendance.id) AS total_marked,
      ROUND((SUM(attendance.status IN ('Present', 'Late')) / NULLIF(COUNT(attendance.id), 0)) * 100, 2) AS attendance_percent
    FROM students
    JOIN classes ON classes.id = students.class_id
    LEFT JOIN attendance ON attendance.student_id = students.id
      AND attendance.attendance_date BETWEEN ? AND ?
      AND attendance.teacher_id = ?
    WHERE 1 = 1 ${classFilter}
    GROUP BY students.id
    ORDER BY classes.name, students.roll_no, students.name
  `, params);

  res.json({ from, to, rows });
}));

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "index.html"));
});

app.use((error, req, res, next) => {
  console.error(error);
  res.status(error.status || 500).json({
    error: error.message || "Something went wrong",
  });
});

ensureAuthSchema()
  .then(() => {
    app.listen(port, () => {
      console.log(`Attendance Management System running at http://localhost:${port}`);
    });
  })
  .catch((error) => {
    console.error("Failed to prepare authentication tables:", error);
    process.exit(1);
  });
