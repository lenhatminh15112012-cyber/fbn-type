"use strict";
const $ = (s) => document.querySelector(s),
  app = $("#app"),
  modal = $("#dialog");
const icons = {
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1.4 1-1.5 1.2-1.5 2.4M12 17h.01"/>',
  shield: '<path d="m12 2 8 3v6c0 5-3 9-8 11-5-2-8-6-8-11V5Z"/><path d="m9 12 2 2 4-4"/>',
  card: '<rect x="2" y="5" width="20" height="15" rx="3"/><circle cx="8" cy="11" r="2"/><path d="M5 16q3-4 6 0m3-6h5m-5 4h4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2c0-7 16-7 16 0v2"/>',
  class: '<path d="M2 9l10-5 10 5-10 5zM6 12v5q6 5 12 0v-5m4-3v7"/>',
  arrow: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  edit: '<path d="M3 21l5-1 13-13-4-4L4 16zM14 6l4 4M3 21h18"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/>',
  chart: '<path d="M4 19V9m8 10V4m8 15v-7"/>',
  time: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
};
const icon = (k) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">${icons[k]}</svg>`;
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const errBox = '<p class="error" role="alert"></p>';
const duration = (s) => (s % 60 === 0 ? s / 60 + " phút" : s + " giây");
const clean = (s) => s.trim().normalize("NFC").replace(/\s+/g, " ");
const val = (form, name) => clean(form.elements[name].value);
let person = {},
  running = false,
  currentCode = "",
  adminView = false,
  toastHandle;
const linked = new URLSearchParams(location.search).get("phong")?.trim().toUpperCase() || "";
function render(content) {
  modal.close();
  app.innerHTML = content;
  $("#role").innerHTML = adminView
    ? icon("arrow") + "Trang đầu"
    : demo ? "Quản trị" : icon("class") + "Giáo viên";
  $("#role").href = adminView ? "#welcome" : demo ? "#admin" : "#teacher";
  $("#adminLink").hidden = adminView || !online || !!signedStudent;
  $("header").hidden = running;
  window.scrollTo(0, 0);
}
function toast(text) {
  $("#toast")?.remove();
  clearTimeout(toastHandle);
  const el = document.createElement("div");
  el.id = "toast";
  el.role = "status";
  el.textContent = text;
  document.body.append(el);
  toastHandle = setTimeout(() => el.remove(), 3200);
}
function showError(e) {
  const box = $(".error");
  if (box) box.textContent = e.message;
  else toast(e.message);
}
function bindForm(fn) {
  const form = $("main form");
  form.onsubmit = async (event) => {
    event.preventDefault();
    const button = form.querySelector("[type=submit]");
    if (button.disabled) return;
    button.disabled = true;
    if ($(".error")) $(".error").textContent = "";
    try {
      await fn(form);
    } catch (e) {
      showError(e);
    } finally {
      button.disabled = false;
    }
  };
}
function popup(title, body, yes, action) {
  modal.innerHTML = `<div class="stack"><h2>${esc(title)}</h2>${body}<div class="row wrap"><button class="light grow" id="cancel">${yes ? "Quay lại" : "Đã hiểu"}</button>${yes ? `<button id="accept" class="primary grow">${esc(yes)}</button>` : ""}</div></div>`;
  $("#cancel").onclick = () => modal.close();
  if (yes)
    $("#accept").onclick = async () => {
      modal.close();
      try {
        await action();
      } catch (e) {
        showError(e);
      }
    };
  modal.showModal();
}
$("#help").setAttribute("aria-label", "Hướng dẫn");
$("#help").innerHTML = icon("help");
$("#help").title = "Hướng dẫn";
$("#help").onclick = () =>
  location.hash === "#arena"
    ? arena.help()
    : location.hash === "#student"
      ? popup(
          "Góc học sinh",
          "<p>Đăng nhập bằng mã FBN. Nếu nhà trường đã thêm em vào danh sách, em không cần đăng ký lại.</p><p>Mở Học sinh để xem bài được giao và đăng xuất khi học xong.</p>",
        )
      : document.body.classList.contains("learning")
        ? practice.help()
        : popup(
            "Hướng dẫn",
            `<p><b>1. Đăng nhập</b><br>Nhập mã FBN của em.</p><p><b>2. Vào phòng</b><br>Dùng liên kết hoặc mã phòng giáo viên cung cấp. ${demo ? "Mã mẫu là <b>MUCBAY</b>. Chỉ dùng thông tin giả để thử." : ""}</p><p><b>3. Làm bài</b><br>Bật bộ gõ tiếng Việt. Gõ đúng từng vị trí, kể cả dấu cách và xuống dòng. Bấm Nộp bài hoặc chờ hết giờ. Mỗi mã HS có một lượt trong mỗi phòng.</p><p class="note">Giáo viên vào Góc giáo viên để tạo đề, chia sẻ phòng và xem kết quả.</p>`,
          );
$("#status").className = online ? "online" : "";
$("#status").textContent = demo
  ? "Bản dùng thử · Chỉ lưu trên trình duyệt này"
  : online
    ? "Mực Bay · Phòng thi trực tuyến"
    : "Chưa kết nối cơ sở dữ liệu";
const examStatus = $("#status").textContent;
function field(title, name, k, placeholder, max, values = person, locked = false) {
  return `<label>${title}<span class="field">${icon(k)}<input name="${name}" required maxlength="${max}" autocomplete="off" placeholder="${placeholder}" value="${esc(values[name])}" ${locked ? "readonly" : ""}></span></label>`;
}
function home() {
  adminView = false;
  if (signedStudent && !signedStudent.class_name) return verifyStudent(home);
  if (signedStudent) {
    const { student, fullname, class_name } = signedStudent;
    person = { student, fullname, class_name };
    chooseRoom();
    if (linked) ready(linked).catch(showError);
    return;
  }
  render(`<section class="landing">
 <div class="hero"><div><h1>Thi đánh máy<br>cùng <span>Mực Bay</span></h1><p>Gõ thật chuẩn, bay thật xa!</p></div><img alt="" src="mascot.svg"></div>
 <form class="card ticket stack"><div class="row"><span class="badge">${icon("edit")}</span><h2>Đăng ký dự thi</h2></div>
 ${studentFields(person)}
 ${errBox}<button class="primary wide" type="submit">Tiếp tục ${icon("arrow")}</button>
 </form></section>`);
  bindForm(async (f) => {
    person = detailsFrom(f);
    chooseRoom();
    if (linked) await ready(linked);
  });
}
const identity = () =>
  `<p class="note">${esc(person.fullname)} · ${esc(person.student)} · Lớp ${esc(person.class_name)}</p>`;
function chooseRoom() {
  render(`<form class="center card stack"><h2>Vào phòng thi</h2>${identity()}
 <label>Mã phòng<input name="code" required maxlength="20" placeholder="Nhập mã giáo viên cung cấp" value="${esc(currentCode || linked || (demo ? "MUCBAY" : ""))}"></label>
 ${demo ? "<small>Phòng mẫu có mã <b>MUCBAY</b>. Hãy dùng thông tin giả để thử.</small>" : ""}
 ${errBox}<button class="primary wide" type="submit">Tìm phòng ${icon("arrow")}</button><button class="plain" type="button" id="back">${signedStudent ? "Về góc học sinh" : "Sửa thông tin"}</button></form>`);
  $("#back").onclick = () => (signedStudent ? (location.hash = "student") : home());
  bindForm((f) => ready(val(f, "code").toUpperCase()));
}
async function ready(code) {
  const container = $("main form"),
    e = await roomInfo(code);
  if (!container.isConnected) return;
  currentCode = code;
  if (e.class_name && person.class_name !== e.class_name)
    throw Error("Lớp chưa khớp với phòng thi. Em hãy kiểm tra thông tin.");
  render(`<section class="center card stack"><div class="row between wrap"><span class="pill">Phòng ${esc(code)}</span><b class="row">${icon("time")} ${duration(e.seconds)}</b></div>
 <h2>${esc(e.title)}</h2>${identity()}<p>Bật bộ gõ tiếng Việt trước khi bắt đầu. Đồng hồ chạy ngay khi mở đề. Mỗi mã HS có một lượt thi.</p><small>Giáo viên sẽ thấy thông tin đăng ký và kết quả khi em tham gia.</small>
 ${errBox}<button class="primary wide" id="go">Bắt đầu thi ${icon("arrow")}</button><button class="plain" id="back">Quay lại</button></section>`);
  $("#back").onclick = chooseRoom;
  $("#go").onclick = async () => {
    $("#go").disabled = true;
    running = true;
    $("header").hidden = true;
    $("#back").disabled = true;
    const start = performance.now();
    try {
      const data = await startExam(code, person);
      typeExam(data, start);
    } catch (e) {
      running = false;
      $("header").hidden = false;
      $("#go").disabled = $("#back").disabled = false;
      showError(e);
    }
  };
}
function typeExam(e, start, duel = null) {
  const p = chars(e.passage);
  render(`<div class="card stack exam">
 <div class="row between wrap"><h2>${esc(e.title)}</h2><div class="time row">${icon("time")}<span id="clock"></span></div></div>
 <div class="row between wrap muted small"><span>${esc(person.fullname)} · ${esc(person.class_name)}</span><span id="count"></span></div>
 <div class="text" id="sample"></div>
 <label>Phần gõ của em<textarea id="answer" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" class="typing" placeholder="Gõ lại đoạn văn phía trên…"></textarea></label>
 <div class="row between wrap"><small>Gõ đúng vị trí, chú ý dấu câu và xuống dòng.</small><button class="primary" id="finish">Nộp bài ${icon("arrow")}</button></div>${errBox}</div>`);
  const input = $("#answer"),
    sample = $("#sample"),
    btn = $("#finish");
  let frozen = false,
    finalText = "",
    busy = false,
    timer;
  function refresh() {
    let a = chars(input.value);
    if (a.length > p.length) {
      a = a.slice(0, p.length);
      input.value = a.join("");
    }
    let html = "",
      last = "";
    for (let i = 0; i < p.length; i++) {
      const mode = i < a.length ? (a[i] === p[i] ? "right" : "wrong") : i === a.length ? "current" : "rest";
      if (last !== mode) {
        html += (last ? "</span>" : "") + '<span class="' + mode + '">';
        last = mode;
      }
      html += p[i] === "\n" ? "↵\n" : esc(p[i]);
    }
    sample.innerHTML = html + "</span>";
    const pos = sample.querySelector(".current") || sample.lastElementChild;
    const delta = pos.getBoundingClientRect().top - sample.getBoundingClientRect().top;
    if (delta < 5 || delta > sample.clientHeight - 45) sample.scrollTop += delta - 60;
    $("#count").textContent = a.length + " / " + p.length + " ký tự";
  }
  for (const ev of ["paste", "drop"])
    input.addEventListener(ev, (event) => {
      event.preventDefault();
      toast("Hãy tự gõ nội dung bài thi.");
    });
  input.addEventListener("input", (event) => {
    if (!event.isComposing) refresh();
  });
  input.oncompositionend = refresh;
  async function finish() {
    if (busy) return;
    if (!frozen) {
      frozen = true;
      clearInterval(timer);
      modal.close();
      refresh();
      finalText = input.value.normalize("NFC");
      input.readOnly = true;
    }
    busy = true;
    btn.disabled = true;
    btn.textContent = "Đang nộp…";
    try {
      const result = duel ? await duel.submit(finalText) : await submitExam(e.ticket, finalText);
      running = false;
      if (duel) duel.done(result);
      else resultsStudent(result, e.title);
    } catch (err) {
      busy = false;
      btn.disabled = false;
      btn.textContent = "Thử nộp lại";
      showError(err);
      if (!$("#exit")) {
        const exit = document.createElement("button");
        exit.id = "exit";
        exit.textContent = "Thoát khi chưa lưu";
        exit.onclick = () =>
          popup(
            "Rời bài thi?",
            "<p>Bài có thể chưa được lưu. Em hãy báo giáo viên trước khi rời.</p>",
            "Thoát",
            () => {
              running = false;
              person = {};
              if (duel) duel.exit();
              else home();
            },
          );
        $(".exam").append(exit);
      }
    }
  }
  btn.onclick = () =>
    frozen
      ? finish()
      : popup(
          "Nộp bài thi?",
          `<p>Em đã gõ ${chars(input.value).length} / ${p.length} ký tự. Sau khi nộp, em sẽ không thể sửa bài.</p>`,
          "Nộp bài",
          finish,
        );
  function tick() {
    const s = Math.max(0, Math.ceil(e.seconds - (performance.now() - start) / 1000));
    $("#clock").textContent = [Math.floor(s / 60), s % 60].map((v) => ("0" + v).slice(-2)).join(":");
    if (s <= 10) $("#clock").className = "danger";
    if (!s) finish();
  }
  refresh();
  input.focus();
  timer = setInterval(tick, 200);
  tick();
}
function resultsStudent(r, title) {
  render(`<section class="center card stack"><span class="pill ok">Đã nộp bài thành công</span><h2>${esc(title)}</h2>${identity()}
 <div class="metrics"><div><b>${r.speed}</b>Ký tự đúng/phút</div><div><b>${r.accuracy}%</b>Chính xác</div><div><b>${r.elapsed}s</b>Thời gian</div></div>
 <p>Em gõ đúng <b>${r.correct}</b> trong ${r.typed} ký tự đã gõ. Đề có ${r.total} ký tự.</p><button id="done" class="primary wide">Về trang chủ</button></section>`);
  person = {};
  $("#done").onclick = () => (location.hash = "home");
}
function adminLogin() {
  staffProfile = null;
  archivedView = false;
  staffEntry();
}
async function teacherLogout() {
  const token = access;
  access = "";
  adminLogin();
  if (online && token)
    try {
      await fetch(cfg.url + "/auth/v1/logout?scope=local", {
        method: "POST",
        headers: { apikey: cfg.key, Authorization: "Bearer " + token },
      });
    } catch {}
}

let archivedView = false;
async function dashboard(items) {
  const session = access;
  items = items || (await adminCall("list"));
  if (!adminView || !session || session !== access || !staffProfile) return;
  const admin = staffProfile.portal === "admin";
  const all = items;
  items = all.filter((e) => !!e.archived === archivedView);
  render(`<section class="stack"><div class="row between wrap"><h1>${archivedView ? "Phòng đã lưu trữ" : admin ? "Quản trị Mực Bay" : "Góc giáo viên"}</h1>
 <div class="row actions wrap">${online ? `<button class="primary" id="liveHost">${icon("time")}Thi trực tiếp</button><button class="light" id="manageClass">${icon("map")}Học phần và tiến độ</button><button class="light" id="manageCups">${icon("cup")}Giải đấu</button>${admin ? `<button class="light" id="manageTeam">${icon("shield")}Quản lý tài khoản</button><button class="light" id="manageStudents">${icon("class")}Quản lý học sinh</button>` : ""}` : ""}<button class="light" id="archives">${archivedView ? "Về quản lý" : "Lưu trữ (" + all.filter((e) => e.archived).length + ")"}</button><button class="light" id="logout">Đăng xuất</button><button class="primary" id="new">${icon("plus")}Mở cuộc thi</button></div></div>
 ${admin ? "" : teacherCodeCard()}
 <div class="row between wrap"><p class="muted">Gửi liên kết hoặc mã phòng cho học sinh. Khi đóng phòng, những em đang thi vẫn có thể nộp bài.</p><button id="refreshExams" class="light">${icon("reset")}Làm mới</button></div>
 ${errBox}<div class="list">${
   items
     .map(
       (e, i) => `<article class="card panel stack" data-index="${i}">
 <div class="row wrap"><span class="pill ${e.active ? "ok" : "off"}">${e.active ? "Đang mở" : "Đã đóng"}</span><h3>${esc(e.title)}</h3>
 <span>Phòng <code>${esc(e.code)}</code></span></div>
 <div class="row wrap muted"><span>${e.class_name ? "Lớp " + esc(e.class_name) : "Mọi lớp"} · ${duration(e.seconds)} · ${chars(e.passage).length} ký tự</span><span class="grow"></span><span>${e.done} / ${e.total} lượt đã nộp</span></div>
 <div class="row wrap actions">
 <button class="light" data-op="results">${icon("chart")}Kết quả</button>
 ${e.active ? `<button class="light" data-op="copy">${icon("copy")}${demo || location.protocol === "file:" ? "Chép mã" : "Chép liên kết"}</button>` : ""}
 ${e.total ? "" : '<button class="light" data-op="edit">Sửa đề</button>'}
 <button class="light" data-op="clone">Nhân bản</button>
 <button class="light" data-op="toggle" ${e.archived ? "hidden" : ""}>${e.active ? "Đóng phòng" : "Mở phòng"}</button>
 ${e.active ? "" : `<button class="light" data-op="archive">${e.archived ? "Khôi phục" : "Lưu trữ"}</button>`}
 </div></article>`,
     )
     .join("") ||
   (archivedView
     ? '<div class="card panel">Chưa có phòng nào trong kho lưu trữ.</div>'
     : '<div class="card panel">Chưa có phần thi. Chọn “Mở cuộc thi” để nhập văn bản đầu tiên.</div>')
 }</div></section>`);
  if ($("#copyTeacherCode")) $("#copyTeacherCode").onclick = copyTeacherCode;
  $("#archives").onclick = () => {
    archivedView = !archivedView;
    dashboard().catch(showError);
  };
  $("#logout").onclick = teacherLogout;
  $("#refreshExams").onclick = () => dashboard().catch(showError);
  if ($("#liveHost")) $("#liveHost").onclick = () => live.host().catch(showError);
  if ($("#manageClass")) $("#manageClass").onclick = () => classroom();
  if ($("#manageTeam")) $("#manageTeam").onclick = () => loadTeam().catch(showError);
  if ($("#manageCups")) $("#manageCups").onclick = () => arena.open(true);
  if ($("#manageStudents")) $("#manageStudents").onclick = (e) => loadRoster(e.currentTarget);
  $("#new").onclick = () => editor();
  $(".list").onclick = async (ev) => {
    const b = ev.target.closest("[data-op]");
    if (!b) return;
    const e = items[b.closest("article").dataset.index],
      op = b.dataset.op,
      code = e.code;
    b.disabled = true;
    try {
      if (op === "results") await report(e);
      if (op === "edit" || op === "clone") editor(e, op === "clone");
      if (op === "copy") {
        const u = new URL(location.href);
        u.hash = "";
        u.search = "";
        u.searchParams.set("phong", code);
        const txt = demo || location.protocol === "file:" ? code : u.href;
        try {
          await navigator.clipboard.writeText(txt);
          toast(txt === code ? "Đã sao chép mã phòng" : "Đã sao chép liên kết");
        } catch {
          popup("Sao chép thủ công", `<input readonly value="${esc(txt)}">`);
          $("dialog input").select();
        }
      }
      if (op === "toggle") {
        await adminCall("toggle", { code, revision: e.revision, active: !e.active });
        await dashboard();
      }
      if (op === "archive") {
        await adminCall("archive", { code, revision: e.revision, archived: !e.archived });
        await dashboard();
        toast(e.archived ? "Đã khôi phục phòng ở trạng thái đóng" : "Đã lưu trữ phòng và kết quả");
      }
    } catch (e) {
      showError(e);
    } finally {
      b.disabled = false;
    }
  };
}
function editor(e = {}, clone = false) {
  const edit = e.code && !clone;
  render(`<form class="card exam stack"><h2>${edit ? "Sửa đề thi" : "Tạo phần thi"}</h2>
 ${!e.code ? `<label>Chọn bài mẫu (tùy chọn)<select id="pickLesson"><option value="">Chọn để điền nhanh nội dung</option>${lessons.map(([name], i) => `<option value="${i + 1}">Bài ${i + 1} · ${esc(name)}</option>`).join("")}</select></label>` : ""}
 <label>Tên phần thi<input name="title" value="${esc(e.title)}" required maxlength="100" placeholder="Ví dụ: Ngữ văn 6 – Bài thơ mùa xuân"></label>
 <div class="split">
 <label>Lớp dự thi<input name="grade" value="${esc(e.class_name)}" maxlength="24" placeholder="Ví dụ 6A1"></label>
 <label>Thời gian (giây)<input name="seconds" type="number" value="${e.seconds || 180}" required min="30" max="3600"></label>
 </div>
 <label>Văn bản học trên lớp<textarea rows="7" name="passage" placeholder="Dán đoạn văn hoặc bài thơ vào đây. Mỗi lần xuống dòng sẽ được tính là một ký tự." required>${esc(e.passage)}</textarea></label>
 <small id="length"></small>${errBox}
 <div class="row wrap"><button type="button" class="light" id="cancelEdit">Hủy</button><button class="primary grow" type="submit">${edit ? "Lưu thay đổi" : "Tạo và mở phòng"}</button></div></form>`);
  const area = $("textarea");
  area.oninput = () =>
    ($("#length").textContent =
      chars(area.value.trim()).length + " / 5.000 ký tự · Đề sẽ khóa chỉnh sửa sau lượt thi đầu tiên.");
  area.oninput();
  const pick = $("#pickLesson");
  if (pick)
    pick.onchange = () => {
      const lesson = lessons[+pick.value - 1];
      pick.value = "";
      if (!lesson) return;
      const apply = () => {
        if (!area.isConnected) return;
        $("[name=title]").value = lesson[0];
        $("[name=seconds]").value = lesson[1];
        area.value = lesson[3];
        area.oninput();
      };
      if (area.value || $("[name=title]").value)
        popup(
          "Dùng bài mẫu?",
          "<p>Tên đề, thời gian và văn bản sẽ được thay bằng nội dung bài mẫu.</p>",
          "Thay nội dung",
          apply,
        );
      else apply();
    };
  $("#cancelEdit").onclick = () => dashboard().catch(showError);
  bindForm(async (f) => {
    const spec = {
      title: val(f, "title"),
      class_name: val(f, "grade").toUpperCase(),
      seconds: +val(f, "seconds"),
      passage: area.value.trim().replace(/\t/g, " ").normalize("NFC"),
    };
    if (!spec.title || !spec.passage || chars(spec.passage).length > 5000)
      throw Error("Cần có tên đề và nội dung từ 1 đến 5.000 ký tự.");
    if (edit) Object.assign(spec, { code: e.code, revision: e.revision });
    const saved = await adminCall("save", spec);
    if (!edit) archivedView = false;
    await dashboard();
    toast("Đã lưu phòng " + saved.code);
  });
}
const columns = [
  "Mã HS",
  "Trạng thái lượt",
  "Họ và tên",
  "Lớp",
  "Bắt đầu",
  "Đã nộp",
  "Giây",
  "Ký tự đã gõ",
  "Ký tự đúng",
  "Độ dài đề",
  "Chính xác (%)",
  "Ký tự đúng/phút",
];
const stamp = (t) => new Date(t).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
function cells(b) {
  const r = b.result;
  return [
    b.student,
    b.previous ? "Lượt trước" : b.retry ? "Đã cho thi lại" : "Hiện tại",
    b.fullname,
    b.class_name,
    stamp(b.started),
    r ? stamp(r.submitted) : "Chưa nộp",
    r?.elapsed,
    r?.typed,
    r?.correct,
    r?.total,
    r?.accuracy,
    r?.speed,
  ];
}
function exportCsv(e, rows) {
  const cell = (v) => {
    const s = String(v ?? "");
    return '"' + (/^[=+@\-\t\r\n]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"';
  };
  const data = [["Mã phòng", "Đề thi", ...columns], ...rows.map((b) => [e.code, e.title, ...cells(b)])];
  const blob = new Blob(["\uFEFF", data.map((row) => row.map(cell).join(",")).join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "MucBay-" + e.code + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
async function report(e) {
  const session = access;
  const code = e.code,
    currentRows = await adminCall("results", { code }),
    rows = currentRows.flatMap((b) => [
      b,
      ...(b.history || [])
        .slice()
        .reverse()
        .map((row) => ({ ...row, previous: true })),
    ]);
  if (!adminView || !session || access !== session || !staffProfile) return;
  columns[0] = staffProfile?.portal === "teacher" ? "Mã dự thi" : "Mã HS";
  const done = currentRows.filter((x) => x.result);
  render(`<div class="stack"><div class="row wrap between"><h2>${esc(e.title)}</h2><button class="light" id="back">Về quản lý</button></div>
 <div class="card panel stack">
 <div class="row wrap actions"><b class="grow">${esc(code)} · ${done.length} / ${currentRows.length} lượt hiện tại đã nộp</b><button class="light" id="update">Làm mới</button><button class="primary" id="csv">Xuất CSV</button></div>
 <details><summary>Văn bản đề thi</summary><div class="text">${esc(e.passage)}</div></details>
 ${errBox}<div class="table"><table><thead><tr>${columns.map((x) => `<th>${x}</th>`).join("")}<th>Lượt thi</th></tr></thead>
 <tbody>${
   rows
     .map(
       (b, i) =>
         `<tr>${cells(b)
           .map((v) => `<td>${esc(v)}</td>`)
           .join(
             "",
           )}<td>${b.previous || b.retry || e.archived ? "—" : `<button class="light" data-i="${i}">Cho thi lại</button>`}</td></tr>`,
     )
     .join("") || '<tr><td colspan="13">Chưa có học sinh bắt đầu.</td></tr>'
 }</tbody></table></div>
 <small>Thời gian theo giờ Việt Nam. Độ chính xác tính trên số ký tự đã gõ. Ký tự chỉ được tính đúng khi trùng vị trí với đề.</small></div></div>`);
  $("#back").onclick = () => dashboard().catch(showError);
  $("#update").onclick = () => report(e).catch(showError);
  $("#csv").onclick = () => exportCsv(e, rows);
  $("tbody").onclick = (ev) => {
    const b = ev.target.closest("[data-i]");
    if (!b) return;
    const student = rows[b.dataset.i].student;
    popup(
      "Cho " + student + " thi lại?",
      "<p>Học sinh được bắt đầu thêm một lượt. Khi lượt mới bắt đầu, kết quả cũ sẽ nằm trong lịch sử và tệp CSV.</p>",
      "Cho thi lại",
      async () => {
        await adminCall("reset", { code, student, started: rows[b.dataset.i].started });
        await report(e);
      },
    );
  };
}
Object.assign(icons, practice.icons);
document
  .querySelectorAll(".tabs a,#examLink")
  .forEach((a, i) =>
    a.insertAdjacentHTML("afterbegin", icon(["keys", "map", "chart", "user", "cup", "card"][i])),
  );
function welcome(plain = false) {
  const sentence = "Chim non tung cánh bay qua sân trường.";
  const intro = `<div class="intro">
    <img src="mascot.svg" class="welcome-mascot" alt="">
    <div><h1 id="welcomeTitle">Gõ thử cùng <span>Mực Bay</span></h1>
    <p>Gõ theo mẫu để đo tốc độ và độ chính xác.</p></div>
  </div>`;
  const modes = `<div class="practice-modes">
    <a href="#home">${icon("gauge")}Luyện tốc độ</a>
    <a href="#lessons">${icon("map")}30 bài gõ 10 ngón</a>
    <a href="#lesson-1">${icon("hand")}Tập đặt tay</a>${live.entry()}</div>`;
  const tour = `<ol class="tour">
    <li><span>${icon("hand")}</span><div><h2>Gõ bằng 10 ngón</h2><p>Đặt hai ngón trỏ lên F và J. Ngón tay có chấm xanh sẽ chỉ phím tiếp theo.</p></div></li>
    <li><span>${icon("map")}</span><div><h2>Chinh phục 30 bài</h2><p>Luyện từ dấu thanh đến đoạn văn. Xem số sao và bài cần ôn sau mỗi lượt.</p></div></li>
    <li><span>${icon("cup")}</span><div><h2>Thi đấu cùng lớp</h2><p>Vào phòng thi của thầy cô hoặc tranh tài với các bạn qua từng vòng đấu.</p></div></li>
   </ol>`;
  practice.preview({
    intro: intro + modes,
    tour,
    passage: plain ? sentence.normalize("NFD").replace(/\p{M}/gu, "") : sentence,
    switchLabel: plain ? "Gõ có dấu" : "Gõ không dấu",
    switchMode: () => welcome(!plain),
    restart: () => welcome(plain),
    finish(r, advice) {
      render(`<section class="sheet result stack" aria-labelledby="trialTitle">
        <img src="mascot.svg" alt="">
        <h1 id="trialTitle" tabindex="-1">Kết quả gõ thử</h1>
        <p>Em gõ đúng <b>${r.correct}/${r.typed}</b> ký tự đã nhập trong ${r.elapsed} giây.${r.typed < r.total ? ` Câu mẫu có ${r.total} ký tự.` : ""}</p>
        <div class="metrics"><div><b>${r.wpm}</b>WPM</div><div><b>${r.accuracy}%</b>Chính xác</div><div><b>${r.typed - r.correct}</b>Lỗi</div></div>
        <section class="coach"><h2>${icon("target")} ${esc(advice.topic)}</h2><p>${esc(advice.tip)}</p></section>
        ${modes}<h2 class="pick-title">Đăng nhập để học cùng lớp</h2>
        <div class="role-choices">
          <a class="btn" href="#teacher">${icon("class")}Giáo viên<small>Mở cuộc thi, giao bài và xem tiến độ lớp</small></a>
          <a class="btn" href="#student">${icon("keys")}Học sinh<small>Luyện gõ, làm bài được giao và dự thi</small></a>
        </div>
        <div class="row wrap between"><small>Lượt gõ thử không được lưu.</small>
          <button class="plain" id="retry">${icon("reset")}Gõ lại</button></div>
      </section>`);
      $("#retry").onclick = () => welcome(plain);
      $("#trialTitle").focus({ preventScroll: true });
    },
  });
}
function route() {
  if (running) return;
  live.stop();
  practice.stop();
  arena.stop();
  let page = location.hash.slice(1) || (linked ? "exam" : "welcome");
  const invitation = online && /^admin-invite=([a-f0-9]{64})$/.exec(page)?.[1];
  if (invitation) {
    page = "admin";
    history.replaceState(null, "", location.pathname + "#admin");
  }
  if (page === "welcome" && (signedStudent || demo)) page = "home";
  if (page === "register" && signedStudent) page = "student";
  adminView = page === "admin" || page === "teacher";
  if (adminView && signedStudent) arena.logout();
  const guest = online && !signedStudent && !adminView;
  const free = page === "home" || page === "lessons" || /^lesson-([1-9]|[12][0-9]|30)$/.test(page);
  const gate = guest && !free;
  const learning = !gate && !["exam", "admin", "teacher", "student", "arena", "live", "welcome"].includes(page);
  document.body.classList.toggle("learning", learning);
  document.body.classList.toggle("entrance", gate || adminView);
  const opening = gate && page === "welcome";
  document.body.classList.toggle("opening", opening);
  $("#enterSchool").hidden = !guest || (!opening && !free);
  $("#enterSchool").textContent = "Đăng nhập";
  $('.tabs [href="#progress"]').hidden = guest;
  document.body.classList.toggle("public-practice",guest && free);
  $(".tabs").hidden = gate || adminView;
  $("#arenaLink").hidden = !online || !signedStudent;
  $("#studentLink").hidden = !online || !signedStudent;
  $("#studentLink").classList.toggle("connected", !!signedStudent);
  $("#studentLink").title = signedStudent ? "Góc học sinh · Đăng xuất" : "Đăng nhập học sinh";
  $("#examLink").hidden = adminView || gate || guest;
  $("#help").hidden = gate || adminView || page === "live";
  for (const a of document.querySelectorAll(".tabs a,#examLink")) {
    const active = a.hash === "#" + (page.startsWith("lesson-") ? "lessons" : page);
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  $("#status").textContent = learning
    ? signedStudent
      ? "Mực Bay · Đã đăng nhập học sinh"
      : "Luyện gõ miễn phí · Kết quả khách chỉ lưu trên máy này"
    : examStatus;
  person = {};
  currentCode = "";
  access = "";
  staffProfile = null;
  if (page === "live" && online) {
    $("#status").textContent = "Mực Bay · Thi đấu trực tiếp";
    return live.join();
  }
  if (gate) {
    $("#status").textContent = "Mực Bay · Luyện gõ tiếng Việt";
    if (page === "welcome") return welcome();
    return showStudent(page === "register");
  }
  if (learning) return practice.open(page);
  if (!demo && !online) {
    render(
      '<div class="card center stack"><h2>Chưa thiết lập phòng thi</h2><p>Quản trị viên cần điền địa chỉ Supabase và Publishable key trong docs/config.js theo hướng dẫn cài đặt.</p></div>',
    );
    return;
  }
  if (page === "arena" && online) {
    $("#status").textContent = "Mực Bay · Thi đấu";
    return arena.open();
  }
  if (page === "student" && online) {
    $("#status").textContent = "Mực Bay · Góc học sinh";
    return showStudent();
  }
  if (invitation) adminFirstLogin(invitation);
  else if (adminView) adminLogin();
  else home();
}
window.onhashchange = route;
$(".tabs a").onclick = () => {
  if (location.hash === "#home" && $(".result")) route();
};
$(".brand").onclick = (ev) => {
  ev.preventDefault();
  if (!running) {
    history.replaceState(null, "", location.pathname + (signedStudent || demo ? "#home" : "#welcome"));
    route();
  }
};
window.onbeforeunload = (e) => {
  if (running) {
    e.preventDefault();
    e.returnValue = true;
  }
};
route();
