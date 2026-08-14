# Attendance Management System

A complete Attendance Management System using a browser frontend, Node.js backend, and MySQL database.

## Features

- Student registration with class assignment
- Class management
- Daily attendance marking: Present, Absent, Late, Excused
- Attendance editing by date and class
- Dashboard statistics
- Attendance summary reports
- MySQL schema and seed data included

## Requirements

- Node.js 18 or newer
- MySQL Server

## 1. Create the Database

Open MySQL and run:

```sql
SOURCE database/schema.sql;
SOURCE database/seed.sql;
```

Or copy and run the SQL from both files manually.

## 2. Configure Backend

```bash
cd backend
copy .env.example .env
```

Update `.env` with your MySQL username/password.

## 3. Install and Run

```bash
npm install
npm start
```

Open:

```text
http://localhost:3000
```

## Default Database

- Database name: `attendance_db`
- Backend port: `3000`

## Project Structure

```text
attendance-management-system/
  backend/
    server.js
    package.json
    .env.example
  database/
    schema.sql
    seed.sql
  frontend/
    index.html
    styles.css
    app.js
```
