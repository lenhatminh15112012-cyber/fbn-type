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
    <p class="muted">${admin ? "Lần đầu dùng mật khẩu tạm, hãy mở liên kết riêng trong lời mời quản trị." :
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

function adminFirstLogin(invitation) {
  render(`<form class="center card stack teacher-entry admin-entry">
    <div class="row"><span class="badge">${icon("shield")}</span><h2>Kích hoạt tài khoản quản trị</h2></div>
    <p class="muted">Nhập email được mời và mật khẩu tạm. Từ lần sau, hãy đăng nhập bằng mật khẩu mới.</p>
    <label>Email quản trị<input name="email" type="email" required maxlength="254" autocomplete="username"></label>
    <label>Mật khẩu tạm<input name="temporary" type="password" required autocomplete="off"></label>
    <label>Mật khẩu mới<input name="password" type="password" required minlength="10" maxlength="72"
      placeholder="Ít nhất 10 ký tự" autocomplete="new-password"></label>
    ${errBox}
    <button type="submit" class="primary wide">Đổi mật khẩu và đăng nhập ${icon("arrow")}</button>
    <button type="button" class="plain" id="backToLogin">Đã có tài khoản? Đăng nhập</button>
  </form>`);
  $("#backToLogin").onclick = adminLogin;
  bindForm(async f => {
    const email = val(f, "email").toLowerCase();
    const password = f.elements.password.value;
    const result = await request("/functions/v1/admin-activate", {
      email, invitation, temporary: f.elements.temporary.value, password,
    });
    if (!f.isConnected) return;
    if (!result?.ok) throw Error("Chưa kích hoạt được tài khoản.");
    try {
      const items = await login(email, password, "admin", f);
      if (f.isConnected) await dashboard(items);
    } catch {
      if (!f.isConnected) return;
      staffEntry("login", email);
      showError(Error("Đã kích hoạt tài khoản. Hãy đăng nhập bằng mật khẩu mới."));
    }
  });
}

function showAdminInvite(email, invitation) {
  const link = location.origin + location.pathname + "#admin-invite=" + invitation;
  const subject = "Kích hoạt tài khoản quản trị Mực Bay";
  const body = `Mở liên kết dưới đây trong vòng 24 giờ để kích hoạt tài khoản quản trị Mực Bay cho ${email}.\r\n\r\n${link}\r\n\r\nNhập mật khẩu tạm 12345678 và đặt mật khẩu riêng. Liên kết chỉ dùng được một lần. Vui lòng không chuyển tiếp thư này.`;
  popup("Đã tạo lời mời quản trị", `
    <p>Gửi riêng liên kết và mật khẩu tạm <b>12345678</b> đến <b>${esc(email)}</b>. Trang web chưa gửi email.</p>
    <label>Liên kết dùng một lần trong 24 giờ<input readonly id="inviteLink" autocomplete="off"></label>
    <div class="row wrap">
      <a class="btn primary grow" id="composeInvite">Soạn email</a>
      <button class="light grow" id="copyInvite">${icon("copy")}Chép liên kết</button>
    </div>`);
  const field = $("#inviteLink"), mail = $("#composeInvite"), copy = $("#copyInvite");
  field.value = link;
  field.onclick = () => field.select();
  mail.href = "mailto:" + encodeURIComponent(email).replace("%40","@") +
    "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      copy.textContent = "Đã chép liên kết";
    } catch {
      field.select();
      copy.textContent = "Chọn Sao chép hoặc Ctrl+C";
    }
  };
  const panel = modal.firstElementChild;
  modal.addEventListener("close", () => panel.remove(), { once: true });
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
  const { members, pending = [], invitation } = result;
  const list = admin => members.map((m,i) => m.admin !== admin ? "" :
    `<div class="row wrap team-member"><div class="grow"><strong>${esc(m.email)}</strong>${m.me ? " (bạn)" : ""}
      <p>${m.owner ? "Quản trị chính" : m.admin ? "Quản trị viên" : m.enabled ? "Giáo viên" : "Đã khóa"}</p></div>
      ${!m.owner && !m.me ? m.admin ?
        `<button class="light" data-remove="${i}">Thu hồi quyền</button>` :
        `<button class="light" data-status="${i}">${m.enabled ? "Khóa" : "Mở khóa"}</button>` : ""}</div>`).join("");
  render(`<section class="team stack">
    <div class="row between wrap"><h1>Quản lý tài khoản</h1><div class="row wrap">
      <button class="light" id="rooms">Về quản trị</button><button id="logout" class="light">Đăng xuất</button></div></div>
    <div class="sheet stack">
      <div class="row wrap between"><h2>Quản trị viên</h2><button class="light" id="reloadTeam">${icon("reset")}Làm mới</button></div>
      <p class="muted">Mọi quản trị viên đều có toàn quyền quản lý Mực Bay. Bạn không thể thu hồi quyền của chính mình hoặc của quản trị chính.</p>
      ${list(true)}
    </div>
    <form class="sheet stack"><h2>Thêm quản trị viên</h2>
       <p>Người được cấp quyền có thể xem dữ liệu toàn trường, thêm quản trị viên và thu hồi quyền của người khác.</p>
       <label>Email quản trị viên<input name="email" type="email" maxlength="254" required autocomplete="off" placeholder="ten@gmail.com"></label>
       <p class="muted">Tài khoản mới dùng mật khẩu tạm <b>12345678</b> cùng liên kết riêng. Tài khoản đã xác nhận email giữ mật khẩu hiện tại và được cấp quyền ngay.</p>
       ${errBox}
       <button class="primary" type="submit">${icon("plus")}Cấp quyền</button>
      </form>
      ${!pending.length ? "" : `<section class="sheet stack"><h2>Chờ kích hoạt</h2>
       ${pending.map((m,i) => `<div class="row wrap team-member"><div class="grow"><strong>${esc(m.email)}</strong>
         <p>${Date.parse(m.expires) <= Date.now() ? "Đã hết hạn" : "Hết hạn lúc " + stamp(m.expires)}</p></div>
         <button class="primary" data-reissue="${i}">Tạo lại liên kết</button>
         <button class="light" data-cancel="${i}">Hủy lời mời</button></div>`).join("")}</section>`}
      <section class="sheet stack"><h2>Giáo viên</h2>
       <p class="muted">Gmail do giáo viên tự khai. Các tài khoản này chỉ có quyền dạy học.</p>
       ${list(false) || "<p>Chưa có tài khoản giáo viên.</p>"}</section>
  </section>`);
  $("#rooms").onclick = () => dashboard().catch(showError);
  $("#reloadTeam").onclick = () => loadTeam().catch(showError);
  $("#logout").onclick = teacherLogout;
  if (invitation) showAdminInvite(data.email, invitation);
  else if (op === "grant") toast("Đã cấp quyền quản trị. Mật khẩu được giữ nguyên.");
  else if (op === "revoke") toast("Đã thu hồi quyền quản trị.");
  else if (op === "cancel") toast("Đã hủy lời mời.");
  bindForm(f => loadTeam("grant", {email:val(f,"email").toLowerCase()}));
  document.querySelectorAll("[data-reissue],[data-cancel]").forEach(b => {
    b.onclick = () => {
      const { email } = pending[b.dataset.reissue ?? b.dataset.cancel];
      const again = b.hasAttribute("data-reissue");
      popup(again ? "Tạo lại liên kết?" : "Hủy lời mời?",
        `<p>Liên kết cũ dành cho <b>${esc(email)}</b> sẽ hết hiệu lực ngay.</p>`,
        again ? "Tạo lại" : "Hủy lời mời", () => loadTeam(again ? "reissue" : "cancel", {email}));
    };
  });
  document.querySelectorAll("[data-remove],[data-status]").forEach(b => {
    b.onclick = () => {
      const {id,email,enabled,admin} = members[b.dataset.remove ?? b.dataset.status];
      const action = admin ? "Thu hồi quyền" : enabled ? "Khóa" : "Mở khóa";
      popup(action + " tài khoản?", `<p>${action} tài khoản ${esc(email)}. ${admin ? "Các lời mời chưa kích hoạt do tài khoản này tạo sẽ hết hiệu lực." : "Dữ liệu đã tạo được giữ lại."}</p>`,
        action, () => admin ? loadTeam("revoke",{id,email}) : loadTeam("status",{id,enabled:!enabled}));
    };
  });
}
