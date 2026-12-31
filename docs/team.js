"use strict";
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
  const { owner, members, total } = result;
  const authUsers =
    "https://supabase.com/dashboard/project/" + new URL(cfg.url).hostname.split(".")[0] + "/auth/users";
  render(`<section class="team stack">
   <div class="row between wrap"><h1>Quản trị viên</h1><div class="row wrap"><button class="light" id="rooms">Phần thi</button><button id="logout" class="light">Đăng xuất</button></div></div>
   <div class="sheet stack">
    <div class="row wrap between"><h2>${total} tài khoản quản trị</h2><button class="light" id="reloadTeam">${icon("reset")}Làm mới</button></div>
    <p class="muted">Mỗi giáo viên đăng nhập bằng tài khoản riêng. Các giáo viên cùng quản lý danh sách học sinh, phần thi, giải đấu và kết quả của tất cả các lớp.</p>
    ${members
      .map(
        (
          member,
          i,
        ) => `<div class="row wrap team-member"><div class="grow"><strong>${esc(member.email)}</strong>${member.me ? " (bạn)" : ""}<p>${member.owner ? "Quản trị chính" : "Giáo viên quản trị"}</p></div>
     ${owner && !member.owner && !member.me ? `<button class="light" data-remove="${i}">Thu hồi quyền</button>` : ""}</div>`,
      )
      .join("")}
    ${owner ? "" : '<p class="note">Chỉ quản trị chính có thể xem danh sách và thay đổi quyền của giáo viên khác.</p>'}
    ${owner ? "" : errBox}
   </div>
   ${
     owner
       ? `<form class="sheet stack">
     <h2>Thêm quản trị viên</h2>
     <p>Nhập email đã xác nhận của giáo viên trong dự án Supabase này. Nếu giáo viên chưa có tài khoản, mở <a class="study-link" href="${authUsers}" target="_blank" rel="noopener noreferrer">Người dùng Supabase ↗</a> và chọn <b>Add user → Create new user</b> trước.</p>
     <label>Email giáo viên<input name="email" type="email" maxlength="254" required autocomplete="off" placeholder="giaovien@truong.edu.vn"></label>
     ${errBox}<button class="primary" type="submit">${icon("plus")}Cấp quyền quản trị</button>
   </form>`
       : ""
   }
 </section>`);
  $("#rooms").onclick = () => dashboard().catch(showError);
  $("#reloadTeam").onclick = () => loadTeam().catch(showError);
  $("#logout").onclick = teacherLogout;
  if (!owner) return;
  if (op !== "list") toast(op === "grant" ? "Đã cấp quyền quản trị." : "Đã thu hồi quyền quản trị.");
  bindForm(async (f) => {
    const email = val(f, "email").toLowerCase();
    popup(
      "Cấp quyền quản trị?",
      `<p><b>${esc(email)}</b> sẽ có quyền xem và quản lý dữ liệu học sinh, đề thi, giải đấu và kết quả của tất cả các lớp.</p>`,
      "Cấp quyền",
      () => loadTeam("grant", { email }),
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
