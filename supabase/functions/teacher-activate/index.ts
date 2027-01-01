// Public teacher registration. Gmail is a username, never proof of mailbox
// ownership. Confirm only an internal, non-deliverable Auth identifier.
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
  const { email, password } = input || {};
  if (typeof email !== "string" || !/^[a-z0-9][a-z0-9.]{0,62}[a-z0-9]@gmail[.]com$/.test(email) ||
      email.includes("..") || typeof password !== "string" || password.length < 10 ||
      new TextEncoder().encode(password).length > 72 || input.invitation !== undefined) {
    return fail("Hãy nhập Gmail và mật khẩu Mực Bay từ 10 ký tự, tối đa 72 byte.");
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
    const available = await post("/rest/v1/rpc/mb_signup_available", { addr: email });
    if (!available.ok) throw Error();
    if ((await available.json()) !== true) {
      return fail("Chưa thể đăng ký. Nếu đã có tài khoản, hãy đăng nhập. Nếu chưa, hãy thử lại sau.");
    }
    // Match teacherAlias() in docs/api.js. No client-controlled role or
    // arbitrary metadata is forwarded. Never update an existing account.
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email));
    const hex = Array.from(new Uint8Array(digest, 0, 24), b => b.toString(16).padStart(2, "0")).join("");
    const created = await post("/auth/v1/admin/users", {
      email: "t-" + hex + "@teacher." + new URL(url).hostname, password, email_confirm: true,
      app_metadata: { mb_gmail: email },
    });
    if (!created.ok) return fail("Không tạo được tài khoản. Nếu Gmail này đã đăng ký, hãy đăng nhập. Nếu chưa, hãy thử mật khẩu mạnh hơn.");
    return Response.json({ ok: true }, { headers });
  } catch {
    return fail("Chưa kết nối được dịch vụ đăng ký. Vui lòng thử lại sau.", 503);
  }
});
