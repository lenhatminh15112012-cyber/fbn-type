"use strict";
// Keep the signed-in identity in memory on shared devices.
function studentCode(value) {
  const id = clean(value).toUpperCase();
  if (!/^FBN[0-9]{5}$/.test(id)) throw Error("Nhập FBN và đúng 5 chữ số, ví dụ FBN01234.");
  return id;
}
function uppercaseFields(selector) {
  for (const input of document.querySelectorAll(selector)) {
    const update = e => {
      if (e.isComposing) return;
      const start = input.selectionStart, end = input.selectionEnd;
      const upper = input.value.toLocaleUpperCase("vi");
      if (upper === input.value) return;
      input.value = upper;
      input.setSelectionRange(start, end);
    };
    input.addEventListener("input", update);
    input.addEventListener("compositionend", update);
  }
}
let signedStudent = null;
function studentDetails(student, fullname, class_name) {
  const row = {
    student: studentCode(student),
    fullname: clean(fullname),
    class_name: clean(class_name).toUpperCase(),
  };
  if (!row.fullname || !row.class_name || row.fullname.length > 100 || row.class_name.length > 24)
    throw Error("Cần có họ tên (tối đa 100 ký tự) và lớp (tối đa 24 ký tự).");
  return row;
}
function detailsFrom(form) {
  return studentDetails(val(form, "student"), val(form, "fullname"), val(form, "class_name"));
}
function studentFields(s = {}, edit = false) {
  return (
    field("Mã HS", "student", "card", "Ví dụ FBN01234", 32, s, edit) +
    field("Họ và tên", "fullname", "user", "Nhập họ và tên", 100, s) +
    field("Lớp", "class_name", "class", "Ví dụ 6A1", 24, s)
  );
}
const studyCall = (op, data) => rpc("study", { op, data });
function showStudent(register = false, initial = {}) {
  if (signedStudent) {
    const s = signedStudent;
    const { best } = s.progress;
    const done = Object.keys(best).length;
    const next = lessons.findIndex((_, i) => !best[i + 1]) + 1;
    render(`<section class="sheet account stack">
      <div class="row"><img src="mascot.svg" alt=""><div><span class="pill ok">Đã đăng nhập</span>
       <h1>${esc(s.fullname)}</h1><p>Mã FBN · ${esc(s.student)}${s.class_name ? ` · Lớp ${esc(s.class_name)}` : ""}</p></div></div>
      <a href="#live" class="btn live-entry">${icon("cup")}Thi trực tiếp · Nhập mã phòng</a>
      <div id="assigned"></div>
      <div id="teacherLinks"></div>
      <div class="journey-summary"><div class="row between"><b>${done}/30 bài hoàn thành</b><span>★ ${Object.values(best).reduce((n, v) => n + v, 0)}/90</span></div>
      <progress value="${done}" max="30" aria-label="Số bài hoàn thành"></progress>
      <p>${next ? `Bài ${next} · ${esc(lessons[next - 1][0])}` : "Em đã hoàn thành cả 30 bài!"}</p></div>
      <a class="btn primary wide" href="#lesson-${next || 1}">${next ? (done ? "Học tiếp" : "Bắt đầu học") : "Ôn lại"} ${icon("arrow")}</a>
      <a class="btn light" href="#home">${icon("keys")}Luyện gõ tự do</a>
      <div class="split"><a class="btn light" href="#lessons">${icon("map")}Hành trình</a><a class="btn light" href="#progress">${icon("chart")}Tiến bộ</a></div>
      <div class="split"><a class="btn light" href="#exam">${icon("card")}Vào phòng thi</a><a class="btn light" id="myArena" href="#arena">${icon("cup")}Thi đấu</a></div>
      <small id="syncNotice" role="status">${esc(s.notice)}</small>
      <small>Hãy đăng xuất trước khi nhường máy cho bạn. Tải lại trang hoặc mở Góc giáo viên cũng kết thúc phiên học.</small>
      <button id="studentOut" class="light">Đăng xuất</button>
    </section>`);
    studentTasks(s);
    studentConnections(s);
    $("#studentOut").onclick = () => {
      arena.logout();
      route();
      toast("Đã đăng xuất học sinh.");
    };
    return;
  }
  const title = register ? "Đăng ký học sinh" : "Đăng nhập học sinh";
  render(`<section class="landing student-login">
    <div class="hero"><div><h1>Góc học sinh<br><span>Mực Bay</span></h1><p>Lưu từng bước tiến bộ và học tiếp trên mọi máy.</p></div><img src="mascot.svg" alt=""></div>
    <form class="card ticket stack" autocomplete="off">
    <div class="login-choice"><button type="button" id="signIn" aria-pressed="${!register}">Đăng nhập</button><button id="signUp" type="button" aria-pressed="${register}">Đăng ký</button></div>
    <h2>${title}</h2>
    <p class="muted">${register ? "Nếu trường đã cấp mã, em chỉ cần đăng nhập." : "Chỉ cần mã học sinh để tiếp tục học và dự thi."}</p>
    ${register ? studentFields(initial) : field("Mã HS", "student", "card", "Ví dụ FBN01234", 32, initial)}
    <small>FBN và đúng 5 chữ số. Chữ thường sẽ tự chuyển thành chữ hoa.</small>
    ${errBox}<button type="submit" class="primary wide">${register ? "Tạo tài khoản" : "Đăng nhập"} ${icon("arrow")}</button>
    <small>${register ? "Nhà trường quản lý mã HS, họ tên và lớp của em. " : ""}Giữ riêng mã FBN và đăng xuất khi dùng xong máy chung.</small>
    <a class="guest" href="#welcome">Về trang chủ</a>
    </form></section>`);
  uppercaseFields(".student-login input");
  const change = (mode) => {
    if (mode === register || $("form [type=submit]").disabled) return;
    const values = Object.fromEntries(new FormData($("main form")));
    if (["#student", "#register"].includes(location.hash))
      history.replaceState(null, "", mode ? "#register" : "#student");
    showStudent(mode, values);
  };
  $("#signUp").onclick = () => change(true);
  $("#signIn").onclick = () => change(false);
  bindForm(async (f) => {
    const s = register ? detailsFrom(f) : {student: studentCode(val(f,"student"))};
    const info = await studyCall(register ? "register" : "login", s);
    if (!f.isConnected) return;
    if (info?.error) throw Error(info.error);
    if (!info?.study_token) throw Error("Không thể xác nhận đăng nhập.");
    signedStudent = { ...s, fullname:info.fullname, class_name:info.class_name, local_id: info.local_id, study_token: info.study_token, tasks: info.tasks || [] };
    practice.restore(signedStudent, info);
    if (location.hash === "#register") history.replaceState(null, "", "#student");
    route();
  });
}
// Ask only for the missing class when entering a scored activity.
function verifyStudent(destination) {
  const s = signedStudent;
  async function verify(grade) {
    const identity = studentDetails(s.student, s.fullname, grade);
    const info = await studyCall("verify", { ...identity, token: s.study_token });
    if (s !== signedStudent) return false;
    Object.assign(s, identity, { arena_token: info.arena_token });
    return true;
  }
  if (s.arena_token) return destination();
  render(`<form class="card center stack"><h2>Xác nhận trước khi thi</h2>
   <p class="note">${esc(s.fullname)} · ${esc(s.student)}</p>
   <p class="muted">Xác nhận lớp đã đăng ký để vào phòng thi và giải đấu của em.</p>
   ${field("Lớp", "class_name", "class", "Ví dụ 6A1", 24, s)}
   ${errBox}<button type="submit" class="primary wide">Tiếp tục ${icon("arrow")}</button>
   <a class="btn light" href="#student">Về góc học sinh</a></form>`);
  const form = $("main form");
  const proceed = async () => {
    if ((await verify(val(form, "class_name"))) && form.isConnected) destination();
  };
  bindForm(proceed);
  if (s.class_name) form.requestSubmit();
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
  if (!adminView || !access || staffProfile?.portal !== "admin") return;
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
    body.innerHTML = `<div class="table"><table><thead><tr><th>Mã FBN</th><th>Họ và tên</th><th>Lớp</th><th>Đăng nhập gần nhất</th><th>Số lần</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
      <tbody>${display.map((s, i) => `<tr><td>${esc(s.student)}${s.changed_code ? '<br><small class="pill ok">Mã mới</small>' : ""}</td><td>${esc(s.fullname)}</td><td>${esc(s.class_name)}</td><td>${s.last_login ? stamp(s.last_login) : "Chưa đăng nhập"}</td><td>${s.logins}</td><td><span class="pill ${s.active ? "ok" : "off"}">${s.active ? "Đang mở" : "Đã khóa"}</span></td><td><div class="row"><button class="light" data-edit="${i}">Sửa</button><button class="light" data-lock="${i}">${s.active ? "Khóa" : "Mở khóa"}</button></div></td></tr>`).join("")}</tbody></table></div>`;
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
      ${bulk ? `<p class="note">Sao chép 3 cột theo thứ tự <b>Mã FBN, Họ và tên, Lớp</b> từ Excel. Bỏ hàng tiêu đề. Mỗi dòng là một học sinh, tối đa 500 dòng mỗi lần. Mã trùng sẽ dừng cả lần nhập.</p><label>Dán danh sách<textarea required rows="8" name="paste" placeholder="FBN01234&#9;Nguyễn Minh Anh&#9;6A1"></textarea></label>` : studentFields(existing || {}, !!existing)}
      ${errBox}<div class="row"><button class="light" type="button" id="cancelStudent">Hủy</button>
      <button class="primary grow" type="submit">${bulk ? "Thêm danh sách" : "Lưu học sinh"}</button></div></form>`);
    uppercaseFields(".roster-form [name=student],.roster-form [name=class_name]");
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
