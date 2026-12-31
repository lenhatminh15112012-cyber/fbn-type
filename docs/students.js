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
const studyCall = (op, data) => rpc("study", { op, data });
function showStudent(register = false, initial = "") {
  if (signedStudent) {
    const s = signedStudent;
    const { best } = s.progress;
    const done = Object.keys(best).length;
    const next = lessons.findIndex((_, i) => !best[i + 1]) + 1;
    render(`<section class="sheet account stack">
      <div class="row"><img src="mascot.svg" alt=""><div><span class="pill ok">Đã đăng nhập</span>
       <h1>${s.fullname ? esc(s.fullname) : "Mã HS " + esc(s.student)}</h1>${s.fullname ? `<p>${esc(s.student)} · Lớp ${esc(s.class_name)}</p>` : ""}</div></div>
      <div class="journey-summary"><div class="row between"><b>${done}/30 bài hoàn thành</b><span>★ ${Object.values(best).reduce((n, v) => n + v, 0)}/90</span></div>
      <progress value="${done}" max="30" aria-label="Số bài hoàn thành"></progress>
      <p>${next ? `Bài ${next} · ${esc(lessons[next - 1][0])}` : "Em đã hoàn thành cả 30 bài!"}</p></div>
      <a class="btn primary wide" href="#lesson-${next || 1}">${next ? (done ? "Học tiếp" : "Bắt đầu học") : "Ôn lại"} ${icon("arrow")}</a>
      <div class="split"><a class="btn light" href="#lessons">${icon("map")}Hành trình</a><a class="btn light" href="#progress">${icon("chart")}Tiến bộ</a></div>
      <div class="split"><a class="btn light" href="#exam">${icon("card")}Vào phòng thi</a><a class="btn light" id="myArena" href="#arena">${icon("cup")}Thi đấu</a></div>
      <small id="syncNotice" role="status">${esc(s.notice)}</small>
      <small>Hãy đăng xuất trước khi nhường máy cho bạn. Tải lại trang hoặc mở Quản trị cũng kết thúc phiên học.</small>
      <button id="studentOut" class="light">Đăng xuất</button>
    </section>`);
    $("#studentOut").onclick = () => {
      arena.logout();
      route();
      toast("Đã đăng xuất học sinh.");
    };
    return;
  }
  const values = { student: initial };
  render(`<section class="landing student-login">
    <div class="hero"><div><h1>Góc học sinh<br><span>Mực Bay</span></h1><p>Tiếp tục hành trình luyện gõ trên mọi máy.</p></div><img src="mascot.svg" alt=""></div>
    <form class="card ticket stack" autocomplete="off">
    <div class="login-choice"><button type="button" id="signIn" aria-pressed="${!register}">Đăng nhập</button><button id="signUp" type="button" aria-pressed="${register}">Đăng ký</button></div>
    <h2>${register ? "Đăng ký học sinh" : "Đăng nhập học sinh"}</h2>
    <p class="muted">${register ? "Chỉ đăng ký một lần. Nếu giáo viên đã thêm em vào danh sách, hãy chọn Đăng nhập." : "Nhập mã HS đã đăng ký để xem tiến độ và học tiếp."}</p>
    ${register ? studentFields(values) : field("Mã HS", "student", "card", "Nhập mã học sinh", 32, values)}
    ${errBox}<button type="submit" class="primary wide">${register ? "Tạo tài khoản" : "Đăng nhập"} ${icon("arrow")}</button>
    <small>${register ? "Giáo viên quản lý mã HS, họ tên và lớp của em. " : ""}Ai biết mã HS cũng có thể xem và ghi thêm kết quả luyện tập. Hãy giữ riêng mã của em.</small>
    <a class="guest" href="#home">Luyện tự do với tư cách khách</a>
    </form></section>`);
  const change = (mode) => {
    if (mode !== register) showStudent(mode, $("[name=student]").value);
  };
  $("#signUp").onclick = () => change(true);
  $("#signIn").onclick = () => change(false);
  bindForm(async (f) => {
    const student = val(f, "student").toUpperCase();
    if (!/^[A-Z0-9_.-]{1,32}$/.test(student))
      throw Error("Mã HS chỉ gồm chữ cái A–Z, số, dấu chấm, gạch ngang hoặc gạch dưới.");
    const s = register ? detailsFrom(f) : { student };
    const info = await studyCall(register ? "register" : "login", s);
    if (!f.isConnected) return;
    if (!info?.study_token) throw Error("Không thể xác nhận đăng nhập.");
    signedStudent = { ...s, local_id: info.local_id, study_token: info.study_token };
    practice.restore(signedStudent, info);
    route();
  });
}
// A code-only session can never enter a match or disclose a classmate's identity.
function verifyStudent(destination) {
  const s = signedStudent;
  render(`<form class="card center stack"><h2>Xác nhận trước khi thi</h2><p class="muted">Nhập họ tên và lớp đã đăng ký cho mã HS của em.</p>
 ${studentFields(s, true)}${errBox}<button type="submit" class="primary wide">Tiếp tục ${icon("arrow")}</button><a class="btn light" href="#student">Về góc học sinh</a></form>`);
  bindForm(async (form) => {
    const identity = detailsFrom(form);
    const info = await studyCall("verify", { ...identity, token: s.study_token });
    if (!form.isConnected || s !== signedStudent) return;
    Object.assign(s, identity, { arena_token: info.arena_token });
    destination();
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
