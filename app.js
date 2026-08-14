const api = "";
const state = { classes: [], students: [], attendance: [] };

const $ = (id) => document.getElementById(id);
const today = new Date().toISOString().slice(0, 10);

$("attendanceDate").value = today;
$("reportFrom").value = today;
$("reportTo").value = today;
$("todayText").textContent = `Date: ${today}`;

function toast(message, isError = false) {
  const el = $("toast");
  el.textContent = message;
  el.style.background = isError ? "#b42318" : "#111827";
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3000);
}

async function request(path, options = {}) {
  const token = localStorage.getItem("token");
  const headers = {
    "Content-Type": "application/json",
    ...options.headers,
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetch(`${api}${path}`, {
    ...options,
    headers,
  });
  if (!response.ok) {
    let message = "Request failed";
    try {
      const body = await response.json();
      message = body.error || message;
    } catch {}
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}

function fillClassSelect(select, includeAll = false) {
  select.innerHTML = includeAll ? '<option value="">All classes</option>' : '';
  for (const item of state.classes) {
    const text = item.section ? `${item.name} - ${item.section}` : item.name;
    select.insertAdjacentHTML("beforeend", `<option value="${item.id}">${text}</option>`);
  }
}

function statusOptions(value) {
  return ["Present", "Absent", "Late", "Excused"]
    .map((status) => `<option value="${status}" ${status === value ? "selected" : ""}>${status}</option>`)
    .join("");
}

async function checkHealth() {
  const el = $("apiStatus");
  el.className = "checking";
  el.textContent = "Checking database connection...";
  try {
    const health = await request("/api/health");
    el.textContent = health.message;
    el.className = "";
  } catch (error) {
    el.textContent = "Database not connected. Check backend .env and MySQL.";
    el.className = "disconnected";
  }
}

async function loadClasses() {
  state.classes = await request("/api/classes");
  for (const id of ["studentClass", "attendanceClass"]) fillClassSelect($(id));
  fillClassSelect($("studentFilter"), true);
  fillClassSelect($("reportClass"), true);
  $("totalClasses").textContent = state.classes.length;
}

async function loadStudents() {
  const classId = $("studentFilter").value;
  state.students = await request(`/api/students${classId ? `?class_id=${classId}` : ""}`);
  $("totalStudents").textContent = state.students.length;
  renderStudents();
}

function renderStudents() {
  const tbody = $("studentsTable");
  if (!state.students.length) {
    tbody.innerHTML = '<tr><td colspan="6">No students found.</td></tr>';
    return;
  }
  tbody.innerHTML = state.students.map((student) => `
    <tr>
      <td>${student.roll_no}</td>
      <td>${student.name}</td>
      <td>${student.class_name}${student.section ? ` - ${student.section}` : ""}</td>
      <td>${student.email || ""}</td>
      <td>${student.phone || ""}</td>
      <td>
        <div class="row-actions">
          <button type="button" data-edit="${student.id}" class="ghost">Edit</button>
          <button type="button" data-delete="${student.id}" class="danger">Delete</button>
        </div>
      </td>
    </tr>
  `).join("");
}

function getPercentageBadge(percent) {
  const val = Number(percent) || 0;
  let className = "badge-danger";
  if (val >= 85) className = "badge-success";
  else if (val >= 75) className = "badge-warning";
  return `<span class="badge ${className}">${val}%</span>`;
}

async function loadAttendance() {
  const classId = $("attendanceClass").value;
  if (!classId) return;
  const data = await request(`/api/attendance?date=${$("attendanceDate").value}&class_id=${classId}`);
  state.attendance = data.records;
  renderAttendance();
  $("markedToday").textContent = data.records.filter((item) => item.status && item.status !== "").length;
}

function renderAttendance() {
  const tbody = $("attendanceTable");
  if (!state.attendance.length) {
    tbody.innerHTML = '<tr><td colspan="4">No students in this class.</td></tr>';
    return;
  }
  tbody.innerHTML = state.attendance.map((record) => `
    <tr data-student-id="${record.student_id}">
      <td style="font-weight: 600;">${record.roll_no}</td>
      <td style="font-weight: 500;">${record.name}</td>
      <td>
        <div class="status-group" data-value="${record.status || 'Present'}">
          <button type="button" class="btn-status present ${record.status === 'Present' ? 'active' : ''}" data-status="Present">Present</button>
          <button type="button" class="btn-status absent ${record.status === 'Absent' ? 'active' : ''}" data-status="Absent">Absent</button>
          <button type="button" class="btn-status late ${record.status === 'Late' ? 'active' : ''}" data-status="Late">Late</button>
          <button type="button" class="btn-status excused ${record.status === 'Excused' ? 'active' : ''}" data-status="Excused">Excused</button>
        </div>
      </td>
      <td><input class="remarks-input" value="${record.remarks || ""}" placeholder="Add optional remarks..."></td>
    </tr>
  `).join("");
}

async function saveAttendance() {
  const records = [...$("attendanceTable").querySelectorAll("tr[data-student-id]")].map((row) => ({
    student_id: Number(row.dataset.studentId),
    status: row.querySelector(".status-group").dataset.value || "Present",
    remarks: row.querySelector(".remarks-input").value,
  }));
  await request("/api/attendance/mark", {
    method: "POST",
    body: JSON.stringify({
      date: $("attendanceDate").value,
      class_id: Number($("attendanceClass").value),
      records,
    }),
  });
  toast("Attendance saved successfully!");
  await loadAttendance();
}

async function loadReport() {
  const params = new URLSearchParams({ from: $("reportFrom").value, to: $("reportTo").value });
  if ($("reportClass").value) params.set("class_id", $("reportClass").value);
  const data = await request(`/api/reports/summary?${params}`);
  const tbody = $("reportTable");
  if (!data.rows.length) {
    tbody.innerHTML = '<tr><td colspan="8">No report data found.</td></tr>';
    return;
  }
  tbody.innerHTML = data.rows.map((row) => `
    <tr>
      <td style="font-weight: 600;">${row.roll_no}</td>
      <td style="font-weight: 500;">${row.name}</td>
      <td>${row.class_name}${row.section ? ` - ${row.section}` : ""}</td>
      <td><span class="badge badge-success" style="opacity: 0.85;">${row.present_count || 0}</span></td>
      <td><span class="badge badge-danger" style="opacity: 0.85;">${row.absent_count || 0}</span></td>
      <td><span class="badge badge-warning" style="opacity: 0.85;">${row.late_count || 0}</span></td>
      <td><span class="badge badge-info" style="opacity: 0.85;">${row.excused_count || 0}</span></td>
      <td>${getPercentageBadge(row.attendance_percent)}</td>
    </tr>
  `).join("");
}

function clearStudentForm() {
  $("studentId").value = "";
  $("studentForm").reset();
  $("studentForm").querySelector("h2").textContent = "Add Student";
}

async function updateDashboardStats() {
  try {
    const stats = await request(`/api/stats?date=${today}`);
    $("totalStudents").textContent = stats.total_students || 0;
    $("totalClasses").textContent = stats.total_classes || 0;
    $("markedToday").textContent = stats.marked_today || 0;
  } catch (error) {
    console.error("Failed to load dashboard stats:", error);
  }
}

function checkAuth() {
  const token = localStorage.getItem("token");
  if (!token) {
    $("mainLayout").style.display = "none";
    $("userPanel").style.display = "none";
    $("authContainer").style.display = "block";
  } else {
    $("mainLayout").style.display = "block";
    $("userPanel").style.display = "flex";
    $("authContainer").style.display = "none";
    
    const name = localStorage.getItem("teacher_name");
    const subject = localStorage.getItem("teacher_subject");
    $("userBanner").textContent = `Welcome, ${name} (${subject})`;
  }
}

function saveTeacherSession(data) {
  localStorage.setItem("token", data.token || localStorage.getItem("token"));
  localStorage.setItem("teacher_name", data.teacher.name);
  localStorage.setItem("teacher_subject", data.teacher.subject);
}

async function validateSession() {
  if (!localStorage.getItem("token")) return false;

  try {
    const data = await request("/api/auth/me");
    saveTeacherSession(data);
    return true;
  } catch (error) {
    localStorage.clear();
    checkAuth();
    toast("Please log in again.", true);
    return false;
  }
}

async function bootstrap() {
  await checkHealth();
  if (await validateSession()) {
    await loadClasses();
    await loadStudents();
    await loadAttendance();
    await loadReport();
    await updateDashboardStats();
  }
}

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", async () => {
    document.querySelectorAll(".tab, .view").forEach((el) => el.classList.remove("active"));
    tab.classList.add("active");
    const viewId = tab.dataset.view;
    $(viewId).classList.add("active");
    
    // Auto-refresh when switching tab views
    try {
      if (viewId === "dashboard") {
        await updateDashboardStats();
      } else if (viewId === "students") {
        await loadStudents();
      } else if (viewId === "attendance") {
        await loadAttendance();
      } else if (viewId === "reports") {
        await loadReport();
      }
    } catch (error) {
      toast(error.message, true);
    }
  });
});

$("refreshBtn").addEventListener("click", () => bootstrap().catch((error) => toast(error.message, true)));
$("studentFilter").addEventListener("change", () => loadStudents().catch((error) => toast(error.message, true)));
$("loadAttendance").addEventListener("click", () => loadAttendance().catch((error) => toast(error.message, true)));
$("saveAttendance").addEventListener("click", () => saveAttendance().catch((error) => toast(error.message, true)));
$("loadReport").addEventListener("click", () => loadReport().catch((error) => toast(error.message, true)));
$("clearStudent").addEventListener("click", clearStudentForm);

$("classForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await request("/api/classes", {
      method: "POST",
      body: JSON.stringify({ name: $("className").value, section: $("section").value }),
    });
    $("classForm").reset();
    await loadClasses();
    toast("Class saved");
  } catch (error) {
    toast(error.message, true);
  }
});

$("studentForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = {
    name: $("studentName").value,
    roll_no: $("rollNo").value,
    email: $("email").value,
    phone: $("phone").value,
    class_id: Number($("studentClass").value),
  };
  const id = $("studentId").value;
  try {
    await request(id ? `/api/students/${id}` : "/api/students", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(payload),
    });
    clearStudentForm();
    await loadStudents();
    toast("Student saved");
  } catch (error) {
    toast(error.message, true);
  }
});

$("studentsTable").addEventListener("click", async (event) => {
  const editId = event.target.dataset.edit;
  const deleteId = event.target.dataset.delete;
  if (editId) {
    const student = state.students.find((item) => item.id === Number(editId));
    if (!student) return;
    $("studentId").value = student.id;
    $("studentName").value = student.name;
    $("rollNo").value = student.roll_no;
    $("email").value = student.email || "";
    $("phone").value = student.phone || "";
    $("studentClass").value = student.class_id;
    $("studentForm").querySelector("h2").textContent = "Edit Student";
  }
  if (deleteId && confirm("Delete this student?")) {
    try {
      await request(`/api/students/${deleteId}`, { method: "DELETE" });
      await loadStudents();
      toast("Student deleted");
    } catch (error) {
      toast(error.message, true);
    }
  }
});

$("attendanceTable").addEventListener("click", (event) => {
  const btn = event.target.closest(".btn-status");
  if (btn) {
    const group = btn.closest(".status-group");
    group.querySelectorAll(".btn-status").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    group.dataset.value = btn.dataset.status;
  }
});

// Login / Signup View switching
$("showLoginTab").addEventListener("click", () => {
  $("showLoginTab").classList.add("active");
  $("showRegisterTab").classList.remove("active");
  $("loginForm").style.display = "grid";
  $("registerForm").style.display = "none";
});

$("showRegisterTab").addEventListener("click", () => {
  $("showRegisterTab").classList.add("active");
  $("showLoginTab").classList.remove("active");
  $("registerForm").style.display = "grid";
  $("loginForm").style.display = "none";
});

// Authentication Submissions
$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const data = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: $("loginEmail").value,
        password: $("loginPassword").value
      })
    });
    saveTeacherSession(data);
    toast("Logged in successfully!");
    $("loginForm").reset();
    checkAuth();
    await bootstrap();
  } catch (err) {
    toast(err.message, true);
  }
});

$("registerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const data = await request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: $("registerName").value,
        email: $("registerEmail").value,
        password: $("registerPassword").value,
        subject: $("registerSubject").value,
        department: $("registerDepartment").value,
        phone: $("registerPhone").value
      })
    });
    saveTeacherSession(data);
    toast("Teacher account created!");
    $("registerForm").reset();
    checkAuth();
    await bootstrap();
  } catch (err) {
    toast(err.message, true);
  }
});

$("logoutBtn").addEventListener("click", async () => {
  try {
    await request("/api/auth/logout", { method: "POST" });
  } catch (err) {
    console.error("Logout request error:", err);
  }
  localStorage.clear();
  toast("Logged out successfully.");
  checkAuth();
});

// Run guards and initial bootstrap
checkAuth();
bootstrap().catch((error) => toast(error.message, true));
