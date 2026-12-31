// Chạy với Playwright và PGlite. Mô phỏng cổng HTTP và Auth, dùng SQL thật.
const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");
(async () => {
  const db = new PGlite(),
    uid = "00000000-0000-4000-a000-111111111111";
  await db.exec(`create role anon; create role authenticated; create schema auth;
create table auth.users(id uuid primary key); insert into auth.users values ('${uid}');
create function auth.uid() returns uuid language sql as $$select '${uid}'::uuid$$;`);
  await db.exec(fs.readFileSync(path.join(__dirname, "../database/setup.sql"), "utf8"));
  await db.exec(`insert into mb.teachers values ('${uid}')`);
  const br = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ["--disable-gpu"],
  });
  const errors = [];
  const origin = "https://school.test/muc-bay/";
  const args = {
    mb_room: ["room"],
    mb_admin: ["op", "data"],
    mb_start: ["room", "sid", "pupil", "grade"],
    mb_submit: ["token", "answer"],
  };
  async function open(url) {
    const page = await br.newPage();
    page.setDefaultTimeout(4500);
    page.on("pageerror", (e) => errors.push(e));
    await page.route("**/*", async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.hostname === "school.test") {
        const file =
          path.basename(u.pathname) === "muc-bay" ? "index.html" : u.pathname.slice("/muc-bay/".length);
        if (file === "config.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: "window.MUC_BAY={url:'https://stub.supabase.co',key:'sb_publishable_test'}",
          });
        return route.fulfill({ path: path.join(__dirname, "../docs", file) });
      }
      if (u.hostname !== "stub.supabase.co") return route.abort();
      if (u.pathname === "/auth/v1/token") return route.fulfill({ json: { access_token: "test" } });
      const func = path.basename(u.pathname),
        body = req.postDataJSON();
      if (func === "mb_admin") assert.equal(req.headers().authorization, "Bearer test");
      assert.equal(req.headers().apikey, "sb_publishable_test");
      const params = args[func].map((k) =>
        typeof body[k] === "object" ? JSON.stringify(body[k]) : body[k],
      );
      try {
        const res = await db.query(
          "select public." + func + "(" + params.map((_, i) => "$" + (i + 1)).join(",") + ") as output",
          params,
        );
        await route.fulfill({ json: res.rows[0].output });
      } catch (e) {
        await route.fulfill({ status: 400, json: { code: e.code, message: e.message } });
      }
    });
    await page.goto(url);
    return page;
  }
  try {
    const teacher = await open(origin + "#admin");
    await teacher.fill("[name=email]", "test@example.org");
    await teacher.fill("[name=password]", "placeholder");
    await teacher.click("[type=submit]");
    await teacher.click("#new");
    await teacher.fill("[name=title]", "Tập gõ tiếng Việt");
    await teacher.fill("[name=grade]", "6A1");
    await teacher.fill("[name=seconds]", "30");
    await teacher.fill("textarea", "Nắng ấm\nSân trường.");
    await teacher.click("[type=submit]");
    const code = await teacher.textContent("article code");
    const play = async (sid) => {
      const p = await open(origin + "?phong=" + code);
      await p.fill("[name=student]", sid);
      await p.fill("[name=fullname]", "Học sinh " + sid);
      await p.fill("[name=class_name]", "6a1");
      await p.click("[type=submit]");
      await p.click("#go");
      await p.fill("#answer", sid === "HS01" ? "Nắng ấm\nSân trường.".normalize("NFD") : "Nang");
      if (sid === "HS01") {
        await p.click("#finish");
        await p.click("#accept");
      } else
        await p.evaluate(() => {
          const now = performance.now();
          performance.now = () => now + 31000;
        });
      await p.getByText("Đã nộp bài thành công").waitFor();
      assert.equal(await p.locator(".metrics b").nth(1).textContent(), sid === "HS01" ? "100%" : "75%");
    };
    await Promise.all([play("HS01"), play("HS02")]);
    await teacher.click("[data-op=results]");
    await teacher.waitForSelector("tbody tr:nth-child(2)");
    assert.equal(await teacher.locator("tbody tr").count(), 2);
    const first = teacher.locator("tbody tr").filter({ hasText: "HS01" });
    await first.getByRole("button", { name: "Cho thi lại" }).click();
    await teacher.click("#accept");
    await teacher.getByText("Đã cho thi lại").waitFor();
    await play("HS01");
    await teacher.click("#update");
    await teacher.getByText("Lượt trước").waitFor();
    assert.equal(await teacher.locator("tbody tr").count(), 3);
    const [csv] = await Promise.all([teacher.waitForEvent("download"), teacher.click("#csv")]);
    assert.ok(fs.readFileSync(await csv.path(), "utf8").includes("Lượt trước"));
    await teacher.click("#back");
    await teacher.click("[data-op=toggle]");
    await teacher.click("[data-op=archive]");
    await teacher.getByText("Lưu trữ (1)").waitFor();
    await teacher.click("#archives");
    await teacher.getByRole("button", { name: "Khôi phục" }).click();
    await teacher.click("#archives");
    await teacher.getByText("Đã đóng", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "OK: shared room, two browsers, linked registration, manual and automatic submission, results, retake, CSV, archive, restore",
    );
  } finally {
    await br.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
