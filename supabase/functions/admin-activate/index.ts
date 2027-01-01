// No user session yet. A one-time, admin-issued secret authorizes activation.
// Never pass the shared temporary password to Auth or update existing users.
const headers = {
  "Access-Control-Allow-Origin": "https://lenhatminh15112012-cyber.github.io",
  "Access-Control-Allow-Headers": "content-type, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const fail = (message: string, status = 400) =>
  Response.json({ code: "P0001", message }, { status, headers });
const expired = () => fail("Email hoặc liên kết không đúng, đã hết hạn hoặc đã được dùng. Hãy liên hệ quản trị viên đã mời bạn.");

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return fail("Yêu cầu không hợp lệ.", 405);
  if (Number(req.headers.get("content-length")) > 2048) return fail("Dữ liệu quá dài.");
  const { email, invitation, temporary, password } = await req.json().catch(() => null) || {};
  if (typeof email !== "string" || email.length > 254 || !/^[^@\s]+@[^@\s]+$/.test(email) ||
      typeof invitation !== "string" || !/^[a-f0-9]{64}$/.test(invitation)) return expired();
  if (temporary !== "12345678") return fail("Mật khẩu tạm chưa đúng. Hãy xem lại lời mời.");
  if (typeof password !== "string" || password.trim().length < 10 ||
      new TextEncoder().encode(password).length > 72) {
    return fail("Hãy đặt mật khẩu riêng từ 10 ký tự, tối đa 72 byte.");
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
    const authorize = async (new_user: string | null) => {
      const res = await post("/rest/v1/rpc/mb_admin_activation", { addr: email, invitation, new_user });
      if (!res.ok) throw Error();
      return (await res.json()) === true;
    };
    if (!await authorize(null)) return expired();
    const created = await post("/auth/v1/admin/users", {
      email, password, email_confirm: true, app_metadata: { mb_admin_signup: true },
    });
    if (!created.ok) return fail("Chưa tạo được tài khoản. Hãy thử mật khẩu mạnh hơn hoặc liên hệ quản trị viên đã mời bạn.");
    const user = await created.json();
    if (!user?.id || !await authorize(user.id)) return expired();
    return Response.json({ ok: true }, { headers });
  } catch {
    return fail("Chưa kết nối được dịch vụ kích hoạt. Hãy thử lại hoặc liên hệ quản trị viên đã mời bạn.", 503);
  }
});
