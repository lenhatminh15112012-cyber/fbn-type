"use strict";
function teacherEntry(mode = "login", initial = "") {
  const register = mode === "register", activate = mode === "activate";
  render(`<form class="center card stack teacher-entry">
    <div class="row"><span class="badge">${icon("class")}</span><h2>Góc giáo viên</h2></div>
    ${demo ? '<p>Chế độ thử trên máy. Chỉ nhập dữ liệu mẫu.</p>' : `
    <div class="login-choice">
      <button type="button" data-mode="login" aria-pressed="${mode === "login"}">Đăng nhập</button>
      <button type="button" data-mode="register" aria-pressed="${register}">Đăng ký</button>
      <button type="button" data-mode="activate" aria-pressed="${activate}">Kích hoạt</button>
    </div>
    <p class="muted">${register ? "Đăng ký bằng Gmail của thầy cô. Quản trị chính sẽ xác nhận lớp và gửi mã kích hoạt vào Gmail này." :
      activate ? "Nhập mã quản trị chính gửi đến Gmail và đặt mật khẩu riêng cho Mực Bay." :
      "Mở cuộc thi, giao học phần và theo dõi tiến độ của từng học sinh."}</p>
    <label>${mode === "login" ? "Gmail hoặc email giáo viên" : "Gmail của thầy cô"}<input required type="email" name="email" autocomplete="username" value="${esc(initial)}" maxlength="254" placeholder="giaovien@gmail.com"></label>
    ${register ? '<label>Lớp phụ trách<input required name="classes" maxlength="160" placeholder="Ví dụ 6A1, 6A2"></label>' : ""}
    ${activate ? '<label>Mã kích hoạt<input required name="invitation" maxlength="32" autocomplete="one-time-code" placeholder="32 ký tự trong thư mời"></label>' : ""}
    ${register ? "" : `<label>Mật khẩu Mực Bay<input name="password" type="password" required ${activate ? 'minlength="10" maxlength="72" autocomplete="new-password" placeholder="Từ 10 ký tự"' : 'autocomplete="current-password"'}></label><small>Không nhập mật khẩu Gmail.</small>`}`}
    ${errBox}
    <button type="submit" class="primary wide">${demo ? "Mở trang quản trị mẫu" : register ? "Gửi đăng ký" : activate ? "Kích hoạt tài khoản" : "Đăng nhập"} ${icon("arrow")}</button>
    <a class="guest" href="#welcome">Về trang đầu</a>
  </form>`);
  const form = $(".teacher-entry");
  form.querySelectorAll("[data-mode]").forEach(b => {
    b.onclick = () => {
      if (!form.querySelector("[type=submit]").disabled && mode !== b.dataset.mode)
        teacherEntry(b.dataset.mode, val(form, "email"));
    };
  });
  bindForm(async (f) => {
    const email = demo ? "" : val(f, "email").toLowerCase();
    if ((register || activate) && !/^[a-z0-9][a-z0-9.+_-]{0,62}[a-z0-9]@gmail[.]com$/.test(email))
      throw Error("Hãy nhập địa chỉ Gmail kết thúc bằng @gmail.com.");
    if (register) {
      await rpc("teacher_request", { data: { email, classes: val(f, "classes") } });
      if (!f.isConnected) return;
      teacherEntry("activate", email);
      popup("Đã ghi nhận đăng ký", "<p>Quản trị chính sẽ kiểm tra lớp phụ trách và gửi mã qua Gmail. Khi nhận được mã, thầy cô mở Giáo viên → Kích hoạt để đặt mật khẩu.</p>");
      return;
    }
    const password = f.elements.password?.value;
    if (activate) {
      const r = await request("/functions/v1/teacher-activate", {
        email, invitation: val(f, "invitation").toLowerCase(), password,
      });
      if (!f.isConnected) return;
      if (!r?.ok) throw Error("Chưa kích hoạt được tài khoản.");
      teacherEntry("login",email);
      toast("Đã kích hoạt. Mời thầy cô đăng nhập.");
      return;
    }
    const items = await login(email, password);
    if (f.isConnected) await dashboard(items);
    else access = "";
  });
}

async function loadTeam(op = "list", data = {}) {
  const view = app.firstElementChild,
    session = access;
  if (!adminView || !session || !view || view.dataset.busy) return;
  view.dataset.busy = "true";
  let result;
  try {
    result = await request("/rest/v1/rpc/mb_teacher_team", { op, data }, true);
  } finally {
    delete view.dataset.busy;
  }
  if (!view.isConnected || !adminView || access !== session) return;
  const { owner, members, total, pending, invitation } = result;
  const authUsers =
    "https://supabase.com/dashboard/project/" + new URL(cfg.url).hostname.split(".")[0] + "/auth/users";
  render(`<section class="team stack">
   <div class="row between wrap"><h1>Quản trị viên</h1><div class="row wrap"><button class="light" id="rooms">Phần thi</button><button id="logout" class="light">Đăng xuất</button></div></div>
   <div class="sheet stack">
    <div class="row wrap between"><h2>${total} tài khoản quản trị</h2><button class="light" id="reloadTeam">${icon("reset")}Làm mới</button></div>
    <p class="muted">Giáo viên chỉ quản lý các lớp được cấp. Quản trị viên toàn trường có thể quản lý tất cả các lớp, đề thi và kết quả.</p>
    ${members
      .map(
        (
          member,
          i,
        ) => `<div class="row wrap team-member"><div class="grow"><strong>${esc(member.email)}</strong>${member.me ? " (bạn)" : ""}<p>${member.owner ? "Quản trị chính" : member.classes ? "Lớp " + esc(member.classes.join(", ")) : "Quản trị toàn trường"}</p></div>
     ${owner && !member.owner && !member.me ? `<button class="light" data-remove="${i}">Thu hồi quyền</button>` : ""}</div>`,
      )
      .join("")}
    ${owner ? "" : '<p class="note">Chỉ quản trị chính có thể xem danh sách và thay đổi quyền của giáo viên khác.</p>'}
    ${owner ? "" : errBox}
   </div>
   ${
     owner
       ? `<section class="sheet stack">
     <h2>Đăng ký giáo viên · ${pending.length}</h2>
     <p class="muted">${pending.length ? "Xác minh giáo viên và sửa danh sách lớp trước khi tạo mã. Chỉ gửi mã đến đúng Gmail đăng ký." : "Chưa có đăng ký chờ duyệt."}</p>
     ${pending.map((r,i)=>`<div class="team-member stack"><div><strong>${esc(r.email)}</strong>
       <p>Đề nghị dạy lớp ${esc(r.requested)}</p>
       ${r.expires ? `<small>Đã tạo mã có hạn đến ${stamp(r.expires)}. Tạo lại sẽ hủy mã trước.</small>` : ""}</div>
       <label>Lớp được cấp<input id="allow-${i}" value="${esc(r.classes?.join(", ") || r.requested)}" maxlength="160"></label>
       <div class="row wrap"><button class="light" data-reject="${i}">Từ chối</button><button class="primary" data-invite="${i}">Tạo mã kích hoạt</button></div></div>`).join("")}
     </section>
     <form class="sheet stack">
     <h2>Cấp quyền cho tài khoản có sẵn</h2>
     <p>Nhập email đã xác nhận của giáo viên trong dự án Supabase này. Nếu giáo viên chưa có tài khoản, mở <a class="study-link" href="${authUsers}" target="_blank" rel="noopener noreferrer">Người dùng Supabase ↗</a> và chọn <b>Add user → Create new user</b> trước.</p>
     <label>Email giáo viên<input name="email" type="email" maxlength="254" required autocomplete="off" placeholder="giaovien@truong.edu.vn"></label>
     <label>Lớp phụ trách<input name="classes" maxlength="160" placeholder="Ví dụ 6A1, 6A2"></label>
     <small>Chỉ để trống khi muốn cấp quyền toàn trường.</small>
     ${errBox}<button class="primary" type="submit">${icon("plus")}Cấp quyền quản trị</button>
   </form>`
       : ""
   }
 </section>`);
  $("#rooms").onclick = () => dashboard().catch(showError);
  $("#reloadTeam").onclick = () => loadTeam().catch(showError);
  $("#logout").onclick = teacherLogout;
  if (!owner) return;
  if (op === "grant" || op === "revoke") toast(op === "grant" ? "Đã cấp quyền quản trị." : "Đã thu hồi quyền quản trị.");
  if (op === "invite" && invitation) {
    const url = new URL(location.pathname, location.origin).href + "#admin";
    const body = `Thầy cô mở ${url}, chọn Kích hoạt, nhập Gmail và mã ${invitation} rồi đặt mật khẩu riêng cho Mực Bay. Mã có hiệu lực 48 giờ. Vui lòng không chia sẻ mã.`;
    const mailto = "mailto:" + data.email + "?subject=" + encodeURIComponent("Kích hoạt giáo viên Mực Bay") + "&body=" + encodeURIComponent(body);
    popup("Gửi mã qua Gmail", `<p>Gửi riêng đến <b>${esc(data.email)}</b>. Mã dùng một lần trong 48 giờ, chỉ hiển thị tại đây.</p>
      <label>Mã kích hoạt<input readonly id="issued" value="${esc(invitation)}"></label>
      <a class="btn light" href="${esc(mailto)}">Soạn thư mời</a><small>Thư chưa được gửi. Có thể chép mã và gửi từ hộp thư của trường.</small>`);
    $("#issued").onclick = (e) => e.target.select();
  }
  document.querySelectorAll("[data-invite],[data-reject]").forEach((b) => {
    b.onclick = () => {
      const i = b.dataset.invite ?? b.dataset.reject;
      const email = pending[i].email, classes = clean($("#allow-" + i).value);
      if (b.hasAttribute("data-reject"))
        return popup("Từ chối đăng ký?", `<p>Hủy yêu cầu và mã đang chờ của ${esc(email)}.</p>`, "Từ chối", () => loadTeam("reject", {email}));
      if (!classes) return toast("Cần chỉ định lớp phụ trách.");
      popup("Duyệt giáo viên?", `<p>${esc(email)} sẽ quản lý các lớp <b>${esc(classes)}</b> sau khi kích hoạt. Hãy xác minh người nhận trước khi cấp quyền.</p>`,
        "Tạo mã", () => loadTeam("invite", {email, classes}));
    };
  });
  bindForm(async (f) => {
    const email = val(f, "email").toLowerCase(), classes = val(f,"classes");
    popup(
      "Cấp quyền quản trị?",
      `<p><b>${esc(email)}</b> sẽ có quyền xem và quản lý dữ liệu học sinh, đề thi, giải đấu và kết quả của ${classes ? "lớp " + esc(classes) : "<b>tất cả các lớp</b>"}.</p>`,
      "Cấp quyền",
      () => loadTeam("grant", { email, classes }),
    );
  });
  document.querySelectorAll("[data-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        const { id, email } = members[b.dataset.remove];
        popup(
          "Thu hồi quyền quản trị?",
          `<p><b>${esc(email)}</b> sẽ mất quyền quản trị từ lần truy cập dữ liệu tiếp theo. Tài khoản và các bài thi đã tạo vẫn được giữ lại.</p>`,
          "Thu hồi",
          () => loadTeam("revoke", { id, email }),
        );
      }),
  );
}
