"use strict";
// Keep the three identifiers in memory for this page only.
let signedStudent = null;
function studentDetails(student, fullname, class_name) {
  const row = {
    student: clean(student).toUpperCase(),
    fullname: clean(fullname),
    class_name: clean(class_name).toUpperCase(),
  };
  if (!/^[A-Z0-9_.-]{1,32}$/.test(row.student))
    throw Error("Mã HS chỉ gồm chữ cái A–Z, số, dấu chấm, gạch ngang hoặc gạch dưới.");
  if (!row.fullname || !row.class_name || row.fullname.length > 100 || row.class_name.length > 24)
    throw Error("Cần có họ tên (tối đa 100 ký tự) và lớp (tối đa 24 ký tự).");
  return row;
}
function detailsFrom(form) {
  return studentDetails(val(form, "student"), val(form, "fullname"), val(form, "class_name"));
}
function studentFields(s = {}, edit = false) {
  return (
    field("Mã HS", "student", "card", "Nhập mã học sinh", 32, s, edit) +
    field("Họ và tên", "fullname", "user", "Nhập họ và tên", 100, s) +
    field("Lớp", "class_name", "class", "Ví dụ 6A1", 24, s)
  );
}
function showStudent() {
  if (signedStudent) {
    const s = signedStudent;
    render(`<section class="sheet account stack">
      <div class="row"><img src="mascot.svg" alt=""><div><span class="pill ok">Đã đăng nhập</span><h1>${esc(s.fullname)}</h1><p>Mã HS <b>${esc(s.student)}</b> · Lớp <b>${esc(s.class_name)}</b></p></div></div>
      <a class="btn primary wide" href="#lessons">${icon("map")}Học gõ 10 ngón ${icon("arrow")}</a>
      <div class="split"><a class="btn light" href="#home">${icon("keys")}Luyện tự do</a><a class="btn light" href="#exam">${icon("cup")}Vào phòng thi</a></div>
      <a class="btn light" id="myArena" href="#arena">${icon("cup")}Thi đấu cùng lớp</a>
      <a class="btn light" href="#progress">${icon("chart")}Tiến bộ của em trên máy này</a>
      <p class="note">Em hãy đăng xuất trước khi nhường máy cho bạn. Tải lại trang hoặc mở Quản trị cũng sẽ kết thúc phiên học.</p>
      <button id="studentOut" class="light">Đăng xuất</button>
    </section>`);
    $("#studentOut").onclick = () => {
      arena.logout();
      route();
      toast("Đã đăng xuất học sinh.");
    };
    return;
  }
  render(`<section class="landing student-login">
    <div class="hero"><div><h1>Góc học sinh<br><span>Mực Bay</span></h1><p>Luyện gõ, theo dõi tiến bộ và vào phòng thi.</p></div><img src="mascot.svg" alt=""></div>
    <form class="card ticket stack" autocomplete="off"><div class="row"><span class="badge">${icon("user")}</span><h2>Đăng nhập học sinh</h2></div>
    <p class="muted">Nhập đúng thông tin trong danh sách giáo viên đã tạo.</p>
    ${studentFields()}${errBox}
    <button type="submit" class="primary wide">Đăng nhập ${icon("arrow")}</button>
    <small>Giáo viên thấy số lần và thời điểm đăng nhập gần nhất. Tiến bộ luyện tập lưu riêng trên trình duyệt này.</small>
    <a class="guest" href="#home">Luyện tự do với tư cách khách</a>
    </form></section>`);
  bindForm(async (f) => {
    const s = detailsFrom(f);
    const info = await rpc("student_login", { sid: s.student, pupil: s.fullname, grade: s.class_name });
    if (!f.isConnected) return;
    if (!info?.local_id) throw Error("Không thể xác nhận đăng nhập.");
    signedStudent = { ...s, local_id: info.local_id, arena_token: info.arena_token };
    route();
  });
}
async function rosterRequest(op = "list", data = {}) {
  return request("/rest/v1/rpc/mb_roster", { op, data }, true);
}
async function loadRoster(button) {
  button.disabled = true;
  try {
    const rows = await rosterRequest();
    if (button.isConnected && adminView && access) showRoster(rows);
  } catch (e) {
    if (button.isConnected) showError(e);
  } finally {
    button.disabled = false;
  }
}
function showRoster(rows, filter = { q: "", grade: "" }) {
  if (!adminView || !access) return;
  const grades = [...new Set(rows.map((r) => r.class_name))].sort((a, b) =>
    a.localeCompare(b, "vi", { numeric: true }),
  );
  render(`<section class="stack roster">
    <div class="row wrap between"><h1>Quản lý học sinh</h1><div class="row wrap actions">
    <button id="rooms" class="light">Phần thi</button><button id="logout" class="light">Đăng xuất</button></div></div>
    <div class="sheet stack">
      <div class="row wrap"><div class="grow"><h2>Danh sách lớp</h2><p class="muted">${rows.length} học sinh · ${grades.length} lớp · ${rows.filter((r) => !r.active).length} đã khóa</p></div>
      <button class="light" id="bulk">Dán từ Excel</button><button class="primary" id="addStudent">${icon("plus")}Thêm học sinh</button></div>
      <div class="row wrap filters"><input class="grow" type="search" id="findStudent" aria-label="Tìm học sinh" placeholder="Tìm theo mã hoặc họ tên" value="${esc(filter.q)}">
      <select aria-label="Lọc theo lớp" id="gradeFilter"><option value="">Tất cả lớp</option>${grades.map((g) => `<option value="${esc(g)}">Lớp ${esc(g)}</option>`).join("")}</select>
      <button id="refreshRoster" class="light" title="Làm mới" aria-label="Làm mới">${icon("reset")}</button></div>
      ${errBox}<div id="studentRows"></div>
      <small>Khóa sẽ ngăn lần đăng nhập và lượt thi mới của mã này. Bài đã nộp và lượt thi đang làm được giữ nguyên.</small>
    </div></section>`);
  $("#logout").onclick = teacherLogout;
  $("#rooms").onclick = () => dashboard().catch(showError);
  $("#addStudent").onclick = () => editStudent();
  $("#bulk").onclick = () => editStudent(null, true);
  $("#refreshRoster").onclick = (e) => loadRoster(e.currentTarget);
  const body = $("#studentRows"),
    grade = $("#gradeFilter"),
    search = $("#findStudent");
  if (grades.includes(filter.grade)) grade.value = filter.grade;
  const norm = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
  function draw() {
    filter = { grade: grade.value, q: search.value };
    const q = norm(clean(filter.q));
    const display = rows.filter(
      (s) =>
        (!filter.grade || s.class_name === filter.grade) && norm(s.student + " " + s.fullname).includes(q),
    );
    if (!display.length) {
      body.innerHTML = `<p class="note">${rows.length ? "Không tìm thấy học sinh phù hợp." : "Chưa có học sinh. Thêm từng em hoặc dán danh sách lớp từ Excel để các em đăng nhập."}</p>`;
      return;
    }
    body.innerHTML = `<div class="table"><table><thead><tr><th>Mã HS</th><th>Họ và tên</th><th>Lớp</th><th>Đăng nhập gần nhất</th><th>Số lần</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
      <tbody>${display.map((s, i) => `<tr><td>${esc(s.student)}</td><td>${esc(s.fullname)}</td><td>${esc(s.class_name)}</td><td>${s.last_login ? stamp(s.last_login) : "Chưa đăng nhập"}</td><td>${s.logins}</td><td><span class="pill ${s.active ? "ok" : "off"}">${s.active ? "Đang mở" : "Đã khóa"}</span></td><td><div class="row"><button class="light" data-edit="${i}">Sửa</button><button class="light" data-lock="${i}">${s.active ? "Khóa" : "Mở khóa"}</button></div></td></tr>`).join("")}</tbody></table></div>`;
    body.onclick = (event) => {
      const edit = event.target.closest("[data-edit]");
      if (edit) return editStudent(display[edit.dataset.edit]);
      const lock = event.target.closest("[data-lock]");
      if (!lock) return;
      const s = display[lock.dataset.lock],
        action = s.active ? "Khóa" : "Mở khóa";
      popup(
        action + " học sinh?",
        `<p>${esc(s.student)} · ${esc(s.fullname)} · Lớp ${esc(s.class_name)}</p>`,
        action,
        async () => {
          const updated = await rosterRequest("status", { student: s.student, active: !s.active });
          if (body.isConnected) showRoster(updated, filter);
        },
      );
    };
  }
  grade.onchange = search.oninput = draw;
  draw();
  function editStudent(existing = null, bulk = false) {
    render(`<form class="card exam stack roster-form">
      <h2>${bulk ? "Nhập danh sách lớp" : existing ? "Sửa thông tin học sinh" : "Thêm học sinh"}</h2>
      ${bulk ? `<p class="note">Sao chép 3 cột theo thứ tự <b>Mã HS, Họ và tên, Lớp</b> từ Excel. Bỏ hàng tiêu đề. Mỗi dòng là một học sinh, tối đa 500 dòng mỗi lần. Mã trùng sẽ dừng cả lần nhập.</p><label>Dán danh sách<textarea required rows="8" name="paste" placeholder="001&#9;Nguyễn Minh Anh&#9;6A1"></textarea></label>` : studentFields(existing || {}, !!existing)}
      ${errBox}<div class="row"><button class="light" type="button" id="cancelStudent">Hủy</button>
      <button class="primary grow" type="submit">${bulk ? "Thêm danh sách" : "Lưu học sinh"}</button></div></form>`);
    $("#cancelStudent").onclick = () => showRoster(rows, filter);
    bindForm(async (form) => {
      const entries = bulk
        ? form.elements.paste.value
            .split(/\r?\n/)
            .filter((l) => l.trim())
            .map((l, i) => {
              const cols = l.split("\t");
              if (cols.length !== 3) throw Error(`Dòng ${i + 1} cần 3 cột phân cách bằng phím Tab.`);
              try {
                return studentDetails(...cols);
              } catch (e) {
                throw Error(`Dòng ${i + 1} · ${e.message}`);
              }
            })
        : [detailsFrom(form)];
      if (!entries.length || entries.length > 500) throw Error("Hãy nhập từ 1 đến 500 dòng.");
      const updated = await rosterRequest(existing ? "edit" : "add", { rows: entries });
      if (form.isConnected) {
        showRoster(updated);
        toast(existing ? "Đã cập nhật học sinh." : `Đã thêm ${entries.length} học sinh.`);
      }
    });
  }
}
