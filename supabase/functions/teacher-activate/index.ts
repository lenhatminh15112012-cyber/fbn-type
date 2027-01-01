// The one-time code is sent privately by the school to the approved Gmail address.
// Never return privileged credentials, sessions or raw upstream errors to the browser.
const headers = {
  "Access-Control-Allow-Origin": "https://lenhatminh15112012-cyber.github.io",
  "Access-Control-Allow-Headers": "content-type, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const fail = (message: string, status = 400) =>
  Response.json({ code: "P0001", message }, { status, headers });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return fail("Yêu cầu không hợp lệ.", 405);
  if (Number(req.headers.get("content-length")) > 2048) return fail("Dữ liệu quá dài.");
  const input = await req.json().catch(() => null);
  const { email, invitation, password } = input || {};
  if (typeof email !== "string" || !/^[a-z0-9][a-z0-9.+_-]{0,62}[a-z0-9]@gmail[.]com$/.test(email) ||
      typeof invitation !== "string" || !/^[a-f0-9]{32}$/.test(invitation) ||
      typeof password !== "string" || password.length < 10 || password.length > 72) {
    return fail("Kiểm tra Gmail, mã kích hoạt và mật khẩu Mực Bay từ 10 đến 72 ký tự.");
  }
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) throw Error();
    const post = (path: string, data: object) => fetch(url + path, {
      method: "POST",
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const approved = async (new_user: string | null) => {
      const response = await post("/rest/v1/rpc/mb_activate_teacher", { addr: email, invitation, new_user });
      if (!response.ok) throw Error();
      return (await response.json()) === true;
    };
    if (!await approved(null)) return fail("Gmail hoặc mã kích hoạt chưa đúng, đã dùng hoặc đã hết hạn.");
    // Create only. Never change the password of a pre-existing account.
    const created = await post("/auth/v1/admin/users", { email, password, email_confirm: true });
    if (!created.ok) return fail("Chưa tạo được tài khoản. Nếu đã có tài khoản, hãy đăng nhập và nhờ quản trị chính kiểm tra quyền. Nếu chưa, hãy thử mật khẩu mạnh hơn.");
    const user = await created.json();
    if (!user.id || !await approved(user.id)) {
      return fail("Tài khoản đã tạo. Hãy nhờ quản trị chính kiểm tra lại lớp được cấp.");
    }
    return Response.json({ ok: true }, { headers });
  } catch {
    return fail("Không kết nối được dịch vụ kích hoạt. Vui lòng thử đăng nhập hoặc liên hệ quản trị chính.", 503);
  }
});
