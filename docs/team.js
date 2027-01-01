"use strict";

function staffEntry(mode = "login", initial = "") {
  const admin = location.hash === "#admin";
  const register = !admin && mode === "register";
  render(`<form class="center card stack teacher-entry ${admin ? "admin-entry" : ""}">
    <div class="row"><span class="badge">${icon(admin ? "shield" : "class")}</span>
      <h2>${admin ? "Quản trị Mực Bay" : "Góc giáo viên"}</h2></div>
    ${demo ? '<p>Chế độ thử trên máy. Chỉ nhập dữ liệu mẫu.</p>' : `
    ${admin ? "" : `<div class="login-choice">
      <button type="button" data-mode="login" aria-pressed="${!register}">Đăng nhập</button>
      <button type="button" data-mode="register" aria-pressed="${register}">Đăng ký</button>
    </div>`}
    <p class="muted">${admin ? "Dành cho quản trị viên đã được cấp quyền quản lý toàn trường." :
      register ? "Dùng địa chỉ Gmail làm tên đăng nhập. Tạo tài khoản xong, thầy cô có thể mở cuộc thi ngay." :
      "Mở cuộc thi, giao bài và xem tiến độ của học sinh đã kết nối."}</p>
    <label>${admin ? "Email quản trị" : "Gmail của thầy cô"}
      <input required type="email" name="email" autocomplete="username" value="${esc(initial)}" maxlength="254" placeholder="${admin ? "Email quản trị đã đăng ký" : "giaovien@gmail.com"}"></label>
    <label>Mật khẩu Mực Bay<input name="password" type="password" required ${register ? 'minlength="10" maxlength="72" autocomplete="new-password" placeholder="Tự đặt từ 10 ký tự"' : 'autocomplete="current-password"'}></label>
    ${admin ? "" : "<small>Dùng mật khẩu riêng cho Mực Bay. Không nhập mật khẩu Gmail.</small>"}`}
    ${errBox}
    <button type="submit" class="primary wide">${demo ? "Mở trang quản trị mẫu" : register ? "Tạo tài khoản giáo viên" : admin ? "Đăng nhập quản trị" : "Đăng nhập"} ${icon("arrow")}</button>
    <a class="guest" href="#welcome">Về trang đầu</a>
  </form>`);
  const form = $(".teacher-entry");
  form.querySelectorAll("[data-mode]").forEach(b => {
    b.onclick = () => {
      if (!form.querySelector("[type=submit]").disabled && mode !== b.dataset.mode)
        staffEntry(b.dataset.mode, val(form, "email"));
    };
  });
  bindForm(async (f) => {
    const email = demo ? "" : val(f, "email").toLowerCase();
    if (!admin && !demo && (!/^[a-z0-9][a-z0-9.]{0,62}[a-z0-9]@gmail[.]com$/.test(email) || email.includes("..")))
      throw Error("Hãy nhập địa chỉ Gmail kết thúc bằng @gmail.com.");
    const password = f.elements.password?.value;
    if (register) {
      const result = await request("/functions/v1/teacher-activate", { email, password });
      if (!f.isConnected) return;
      if (!result?.ok) throw Error("Chưa tạo được tài khoản.");
    }
    try {
      const items = await login(email, password, admin ? "admin" : "teacher", f);
      if (f.isConnected) await dashboard(items);
    } catch (err) {
      if (!f.isConnected) return;
      if (!register) throw err;
      staffEntry("login", email);
      showError(Error("Tài khoản đã tạo. Hãy đăng nhập lại bằng mật khẩu vừa đặt."));
    }
  });
}

async function loadTeam(op = "list", data = {}) {
  const view = app.firstElementChild, session = access;
  if (staffProfile?.portal !== "admin" || !session || !view || view.dataset.busy) return;
  view.dataset.busy = "true";
  let result;
  try {
    result = await request("/rest/v1/rpc/mb_teacher_team", { op, data }, true);
  } finally {
    delete view.dataset.busy;
  }
  if (!view.isConnected || !adminView || access !== session) return;
  const { owner, members } = result;
  const list = admin => members.map((m,i) => m.admin !== admin ? "" :
    `<div class="row wrap team-member"><div class="grow"><strong>${esc(m.email)}</strong>${m.me ? " (bạn)" : ""}
      <p>${m.owner ? "Quản trị chính" : m.admin ? "Quản trị viên" : m.enabled ? "Giáo viên" : "Đã khóa"}</p></div>
      ${owner && !m.owner && !m.me ? m.admin ?
        `<button class="light" data-remove="${i}">Thu hồi quyền</button>` :
        `<button class="light" data-status="${i}">${m.enabled ? "Khóa" : "Mở khóa"}</button>` : ""}</div>`).join("");
  render(`<section class="team stack">
    <div class="row between wrap"><h1>Quản lý tài khoản</h1><div class="row wrap">
      <button class="light" id="rooms">Về quản trị</button><button id="logout" class="light">Đăng xuất</button></div></div>
    <div class="sheet stack">
      <div class="row wrap between"><h2>Quản trị viên</h2><button class="light" id="reloadTeam">${icon("reset")}Làm mới</button></div>
      ${list(true)}${owner ? "" : "<p>Chỉ quản trị chính có thể xem và thay đổi quyền của tài khoản khác.</p>"}
    </div>${errBox}
    ${!owner ? "" : `<section class="sheet stack"><h2>Giáo viên</h2>
       <p class="muted">Gmail do giáo viên tự khai. Các tài khoản này chỉ có quyền dạy học.</p>
       ${list(false) || "<p>Chưa có tài khoản giáo viên.</p>"}</section>
      <form class="sheet stack"><h2>Thêm quản trị viên</h2>
       <p>Chỉ cấp quyền cho tài khoản được tạo riêng và đã xác nhận email trong Supabase. Tài khoản giáo viên không thể chuyển sang quản trị.</p>
       <label>Email quản trị viên<input name="email" type="email" maxlength="254" required autocomplete="off"></label>
       <button class="primary" type="submit">${icon("plus")}Cấp quyền quản trị</button>
      </form>`}
  </section>`);
  $("#rooms").onclick = () => dashboard().catch(showError);
  $("#reloadTeam").onclick = () => loadTeam().catch(showError);
  $("#logout").onclick = teacherLogout;
  if (!owner) return;
  if (op === "grant" || op === "revoke") toast(op === "grant" ? "Đã cấp quyền quản trị." : "Đã thu hồi quyền quản trị.");
  bindForm(async f => {
    const email = val(f, "email").toLowerCase();
    popup("Cấp quyền quản trị?", `<p><b>${esc(email)}</b> sẽ được quản lý học sinh, đề thi, giải đấu và kết quả toàn trường.</p>`,
      "Cấp quyền", () => loadTeam("grant", {email}));
  });
  document.querySelectorAll("[data-remove],[data-status]").forEach(b => {
    b.onclick = () => {
      const {id,email,enabled,admin} = members[b.dataset.remove ?? b.dataset.status];
      const action = admin ? "Thu hồi quyền" : enabled ? "Khóa" : "Mở khóa";
      popup(action + " tài khoản?", `<p>${action} tài khoản ${esc(email)}. Dữ liệu đã tạo được giữ lại.</p>`,
        action, () => admin ? loadTeam("revoke",{id,email}) : loadTeam("status",{id,enabled:!enabled}));
    };
  });
}
