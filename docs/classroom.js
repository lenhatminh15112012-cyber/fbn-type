"use strict";
function taskLabel(id) {
  return "Bài " + id + " · " + lessons[id - 1][0];
}
function taskState(work) {
  if (work?.stars) return "Hoàn thành";
  if (work?.attempts) return "Cần luyện thêm";
  return work?.started ? "Đang làm" : "Chưa bắt đầu";
}
function studentTasks(s) {
  const root = $("#assigned");
  function draw() {
    const tasks = s.tasks || [];
    root.innerHTML = `<div class="row between"><h2>Bài được giao</h2>
      <button class="light" id="refreshTasks" aria-label="Làm mới bài được giao">${icon("reset")}</button></div>
      ${tasks.map(t => `<a class="row" href="#lesson-${t.lesson}">
       <div class="grow"><b>${esc(taskLabel(t.lesson))}</b><small>${taskState(t)} · ${t.stars}/3 sao</small></div>${icon("arrow")}</a>`).join("") ||
        "<small>Chưa có bài được giao. Em có thể tiếp tục hành trình bên dưới.</small>"}`;
    $("#refreshTasks").onclick = refresh;
  }
  async function refresh() {
    const button = root.querySelector("button");
    button.disabled = true;
    try {
      await s.pending;
      if (!root.isConnected || signedStudent !== s) return;
      const tasks = await studyCall("tasks", { token: s.study_token });
      if (!root.isConnected || signedStudent !== s) return;
      s.tasks = tasks;
      draw();
    } catch (err) {
      if (button.isConnected) toast("Không cập nhật được bài giao. " + err.message);
    } finally {
      button.disabled = false;
    }
  }
  draw();
  refresh();
}

async function classroom(op = "list", data = {}, selected = "") {
  const caller = access, view = app.firstElementChild;
  if (!adminView || !caller || !view || view.dataset.busy) return;
  view.dataset.busy = "1";
  let result;
  try {
    result = await request("/rest/v1/rpc/mb_classroom", { op, data }, true);
  } catch (err) {
    if (caller === access && view.isConnected) showError(err);
    else if (view.isConnected) toast(err.message);
    return;
  } finally {
    delete view.dataset.busy;
  }
  if (!view.isConnected || !adminView || caller !== access) return;
  const { grade, grades, students, tasks } = result;
  if (op === "assign") selected = tasks.find(t => !t.closed && t.lesson === data.lesson)?.id || "";
  const current = tasks.find(t => t.id === selected);
  const header = `<div class="row between wrap"><h1>Học phần và tiến độ</h1>
    <div class="row wrap"><button class="light" id="rooms">Cuộc thi</button>
    <button class="light" id="logout">Đăng xuất</button></div></div>`;
  render(`<section class="classroom stack">${header}
    ${!grades.length ? `<div class="sheet stack"><h2>Chưa có học sinh</h2>
    <p>Thêm học sinh vào lớp để bắt đầu giao bài và theo dõi tiến độ.</p>
    <button class="primary" id="addRoster">Quản lý học sinh</button></div>` : `
    <form class="sheet assign-form">
      <label>Lớp<select id="courseGrade" name="grade">${grades.map(g=>`<option ${g===grade?"selected":""}>${esc(g)}</option>`).join("")}</select></label>
      <label>Chọn học phần<select name="lesson" required>
      <option value="">Chọn 1 trong 30 bài</option>
      ${lessons.map((_,i)=>`<option value="${i+1}" ${tasks.some(t=>!t.closed && t.lesson===i+1)?"disabled":""}>${esc(taskLabel(i+1))}</option>`).join("")}</select></label>
      <button class="primary" type="submit">${icon("plus")}Giao học phần</button>${errBox}
    </form>
    <div class="sheet stack">
      <div class="row between wrap"><h2>Tiến độ lớp ${esc(grade)}</h2>
       <button class="light" id="refreshClass">${icon("reset")}Làm mới</button></div>
      <div class="row wrap">
        <label class="grow">Xem tiến độ<select id="taskView">
          <option value="">Tổng quan 30 bài</option>
          ${tasks.map(t=>`<option value="${t.id}" ${t.id===selected?"selected":""}>${t.closed?"Đã kết thúc":"Đang giao"} · ${esc(taskLabel(t.lesson))} · ${stamp(t.created)}</option>`).join("")}
        </select></label>
        ${current?.manage && !current.closed ? '<button class="light" id="closeCourse">Kết thúc học phần</button>' : ""}
      </div>
      <div id="classReport"></div>
    </div>`}
  </section>`);
  $("#rooms").onclick = () => dashboard().catch(showError);
  $("#logout").onclick = teacherLogout;
  if (!grades.length) {
    $("#addRoster").onclick = (e) => loadRoster(e.currentTarget);
    return;
  }
  $("#courseGrade").onchange = e => classroom("list", {grade: e.target.value});
  $("#taskView").onchange = e => classroom("list", {grade}, e.target.value);
  $("#refreshClass").onclick = () => classroom("list", {grade}, selected);
  if ($("#closeCourse"))
    $("#closeCourse").onclick = () => popup("Kết thúc học phần?",
      `<p>Lớp ${esc(grade)} sẽ không còn thấy ${esc(taskLabel(current.lesson))} trong mục Bài được giao. Kết quả đã lưu vẫn được giữ.</p>`,
      "Kết thúc", () => classroom("close",{grade,id:selected},selected));
  bindForm(async form => {
    if (val(form,"grade") !== grade) throw Error("Hãy tải lại lớp trước khi giao bài.");
    const lesson = +val(form,"lesson");
    popup("Giao học phần?",`<p>Giao <b>${esc(taskLabel(lesson))}</b> cho lớp <b>${esc(grade)}</b>. Chỉ lượt luyện mới sau khi giao bài mới được tính.</p>`,
      "Giao bài", () => classroom("assign",{grade,lesson}));
  });
  const active = students.filter(s => s.active);
  const done = active.filter(s=>current ? current.work[s.student]?.stars : Object.keys(s.best).length===30).length;
  const rows = students.map(s => {
    const work = current?.work[s.student];
    const last = current ? work : s.latest;
    const count = Object.keys(s.best).length;
    const state = current ? taskState(work) : count + "/30 bài";
    const status = current && current.closed && state==="Đang làm" ? "Chưa nộp" : state;
    const stars = current ? work?.stars || 0 : Object.values(s.best).reduce((total, n)=>total+n,0);
    return `<tr><td><strong>${esc(s.fullname)}</strong><small>${esc(s.student)}${s.active?"":" · Đã khóa"}</small></td>
      <td><b class="${current && stars ? "passed":""}">${status}</b>${current ? `<small>${work?.attempts || 0} lượt</small>` : `<progress max="30" value="${count}" aria-label="${count} trên 30 bài"></progress>`}</td>
      <td>${stars}/${current?3:90}</td>
      <td>${last?.wpm ?? "—"}</td><td>${last?.accuracy != null ? last.accuracy+"%" : "—"}</td>
      <td>${last?.submitted ? stamp(last.submitted) : "—"}</td></tr>`;
  });
  $("#classReport").innerHTML = `
    <div class="metrics"><div><b>${active.length}</b>Học sinh đang học</div>
      <div><b>${done}</b>${current ? "Đã hoàn thành" : "Đã xong 30 bài"}</div>
      <div><b>${current ? active.length-done : tasks.filter(t=>!t.closed).length}</b>${current?"Chưa đạt":"Học phần đang giao"}</div></div>
    <p class="muted">${current ? "Hoàn thành khi gõ hết bài và đạt tối thiểu 80% chính xác. Số sao là mức cao nhất từ khi giao bài." : "Chọn học phần để xem tình trạng từng em. Bảng tổng quan hiển thị số bài đạt sao và lượt luyện mới nhất."}</p>
    <div class="table"><table><thead><tr><th>Học sinh</th><th>Tiến độ</th><th>Sao</th><th>WPM</th><th>Chính xác</th><th>Nộp gần nhất</th></tr></thead>
      <tbody>${rows.join("")}</tbody></table></div>
    <small>Tốc độ và độ chính xác tính theo lượt gần nhất. Chọn Làm mới để cập nhật.</small>`;
}
