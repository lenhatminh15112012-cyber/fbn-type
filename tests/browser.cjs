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
    mb_study: ["op", "data"],
    mb_arena: ["op", "data"],
    mb_cup_admin: ["op", "data"],
    mb_roster: ["op", "data"],
    mb_student_login: ["sid", "pupil", "grade"],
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
      if (func === "mb_admin" || func === "mb_roster" || func === "mb_cup_admin")
        assert.equal(req.headers().authorization, "Bearer test");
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
    const guest = await open(origin);
    const field = "#practiceInput";
    await guest.waitForSelector(".keyboard .handMap");
    assert.equal(await guest.locator(".fingertip").count(), 10);
    for (const [width, height] of [
      [390, 844],
      [1366, 768],
    ]) {
      await guest.setViewportSize({ width, height });
      await guest.waitForTimeout(400);
      assert.ok(
        await guest.evaluate(() => {
          const center = (node) => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return { x: x + width / 2, y: y + height / 2 };
          };
          return (
            document.body.scrollWidth <= innerWidth &&
            Array.from(document.querySelectorAll(".handMap .fingertip")).every((nail) => {
              const i = nail.parentNode.dataset.finger;
              const key = document.querySelector(
                '.cap.rest[data-finger="' + i + '"],.cap[data-finger="8"]',
              );
              const { left, right, top, bottom } = key.getBoundingClientRect(),
                { x, y } = center(nail);
              return left <= x && x <= right && top <= y && y <= bottom;
            })
          );
        }),
      );
    }
    await guest.click("#trialStart");
    await guest.keyboard.type("x");
    assert.match(await guest.textContent("#finger"), /Thử lại/);
    for (const key of "fjdksla; ") {
      assert.equal(await guest.locator(".marked .fingertip").count(), key === " " ? 2 : 1);
      assert.equal(await guest.textContent(".lit"), key === " " ? "Space" : key.toUpperCase());
      await guest.keyboard.type(key);
    }
    assert.match(await guest.textContent("#toast"), /Đúng cả 9/);
    assert.equal(await guest.inputValue(field), "");
    assert.equal(await guest.textContent("#remaining"), "01:00");
    assert.equal(await guest.isVisible("#end"), false);
    assert.equal(await guest.evaluate(() => localStorage.getItem("mucbay.practice.v2")), null);
    await guest.click("#placementToggle");
    assert.equal(await guest.isVisible(".keyboard .handMap"), false);
    await guest.click('[data-limit="30"]');
    await guest.selectOption("#language", "en");
    await guest.click("#change");
    await guest.keyboard.type("ax");
    assert.equal(await guest.textContent("#mistakes"), "1");
    await guest.keyboard.press("Backspace");
    assert.equal(await guest.textContent("#accuracy"), "100%");
    await guest.click("#toggleKeys");
    assert.equal(await guest.isVisible("#guide"), false);
    await guest.click("#toggleKeys");
    await guest.click("#focusMode");
    assert.equal(await guest.isVisible("header"), false);
    await guest.evaluate(() => {
      const now = performance.now();
      performance.now = () => now + 31000;
    });
    await guest.waitForSelector("#retry");
    assert.equal(await guest.isVisible("header"), true);
    assert.equal(await guest.isVisible("#suggestion"), true);
    assert.deepEqual(
      await guest.evaluate(() =>
        [
          ["ma", "má"],
          ["nghĩ", "nghỉ"],
          ["a", "A"],
          ["ab", "a b"],
          ["f", "j"],
          ["d", "đ"],
          ["9", "8"],
          ["Mới", "Mới"],
        ].map(
          ([typed, expected]) =>
            practiceAdvice(chars(typed), chars(expected), score(typed, expected, 5)).lesson,
        ),
      ),
      [7, 8, 11, 12, 1, 6, 21, 10],
    );
    await guest.click("#retry");
    await guest.click('a[href="#lessons"]');
    assert.equal(await guest.locator(".track a").count(), 30);
    await guest.click('[href="#lesson-1"]');
    assert.equal(await guest.textContent(".lit"), "F");
    await guest.waitForSelector(".keyboard .handMap");
    await guest.click("#trialStart");
    await guest.keyboard.press("Escape");
    await guest.click("#placementToggle");
    await guest.keyboard.type("ff");
    assert.equal(await guest.isVisible("#trialStart"), false);
    assert.equal(await guest.textContent(".lit"), "Space");
    await guest.click("#placementToggle");
    assert.equal(await guest.locator(".marked .fingertip").count(), 2);
    await guest.focus(field);
    await guest.keyboard.type(" ");
    assert.equal(await guest.textContent(".lit"), "J");
    assert.match(await guest.textContent("#finger"), /Ngón trỏ phải/);
    for (let i = 1; i <= 30; i++) {
      if (i > 1) await guest.click(".result a.primary");
      const passage = await guest.evaluate((i) => lessons[i - 1][3], i);
      if (i === 15) {
        await guest.fill(field, passage.split("\n")[0]);
        assert.equal(await guest.textContent(".lit"), "Enter");
      }
      await guest.fill(field, passage.normalize("NFD"));
      await guest.waitForSelector(".result");
      assert.equal(await guest.getAttribute(".stars", "aria-label"), "3 trên 3 sao");
    }
    await guest.click('a[href="#progress"]');
    await guest.waitForSelector(".records");
    await guest.reload();
    assert.equal(await guest.locator(".record").count(), 30);
    assert.match(await guest.textContent(".learn-head"), /90\/90/);
    assert.ok(
      await guest.evaluate(() => !localStorage.getItem("mucbay.practice.v2").includes("Chào anh Minh")),
    );
    await guest.click("#erase");
    await guest.click("#accept");
    assert.equal(await guest.locator(".record").count(), 0);
    await guest.click("#examLink");
    await guest.waitForSelector("[name=student]");
    await guest.close();
    console.log("OK: free practice, errors, time, fingers, all 30 lessons, history, reset");
    const teacher = await open(origin + "#admin");
    await teacher.fill("[name=email]", "test@example.org");
    await teacher.fill("[name=password]", "placeholder");
    await teacher.click("[type=submit]");
    await teacher.click("#manageStudents");
    await teacher.click("#addStudent");
    await teacher.fill("[name=student]", "001");
    await teacher.fill("[name=fullname]", "Nguyễn Minh Anh");
    await teacher.fill("[name=class_name]", "6a1");
    await teacher.click("[type=submit]");
    await teacher.click("#bulk");
    await teacher.fill("[name=paste]", "002\tNgọc Mai\t6A2\n003\tVũ Nam\t6A2");
    await teacher.click("[type=submit]");
    await teacher.waitForSelector("tbody tr:nth-child(3)");
    await teacher.selectOption("#gradeFilter", "6A2");
    assert.equal(await teacher.locator("tbody tr").count(), 2);
    await teacher.selectOption("#gradeFilter", "");
    await teacher.fill("#findStudent", "nguyen");
    assert.equal(await teacher.locator("tbody tr").count(), 1);
    await teacher.click("[data-edit]");
    await teacher.fill("[name=class_name]", "6A3");
    await teacher.click("[type=submit]");
    await teacher.waitForSelector("tbody tr:nth-child(3)");
    const account = await open(origin + "#student");
    await account.fill("[name=student]", "001");
    assert.equal(await account.locator("form input").count(), 1);
    await account.click("[type=submit]");
    await account.waitForSelector("#studentOut");
    assert.doesNotMatch(await account.textContent("main"), /Nguyễn Minh Anh/);
    await account.click("#examLink");
    await account.fill("[name=fullname]", "Nguyễn   Minh Anh");
    await account.fill("[name=class_name]", "6a1");
    await account.click("[type=submit]");
    await account.getByText(/Thông tin chưa khớp/).waitFor();
    await account.fill("[name=class_name]", "6a3");
    await account.click("[type=submit]");
    await account.waitForSelector("[name=code]");
    assert.match(await account.textContent(".note"), /Nguyễn Minh Anh · 001 · Lớp 6A3/);
    await account.click(".tabs a[href='#lessons']");
    await account.click(".track a[href='#lesson-1']");
    await account.fill("#practiceInput", await account.evaluate(() => lessons[0][3]));
    await account.waitForSelector(".result");
    await account.getByText("Đã lưu tiến độ theo mã HS.").waitFor();
    await account.click("#studentLink");
    await account.click("#studentOut");
    await account.click(".tabs a[href='#progress']");
    await account.waitForSelector(".records");
    assert.equal(await account.locator(".record").count(), 0);
    await account.close();
    await teacher.click("#refreshRoster");
    await teacher.waitForSelector("tbody tr:nth-child(3)");
    await teacher.fill("#findStudent", "001");
    assert.equal(await teacher.textContent("tbody td:nth-child(5)"), "1");
    await teacher.click("[data-lock]");
    await teacher.click("#accept");
    await teacher.getByText("Đã khóa", { exact: true }).waitFor();
    await teacher.click("[data-lock]");
    await teacher.click("#accept");
    await teacher.waitForSelector("[data-lock]");
    await teacher.click("#rooms");
    console.log("OK: roster, Excel paste, login, room identity, private local progress, logout, lock");
    await teacher.click("#manageCups");
    await teacher.click("#newCup");
    await teacher.fill("[name=title]", "Cúp gõ nhanh");
    await teacher.selectOption("#source", "custom");
    await teacher.fill("[name=passage]", "Nắng mới");
    await teacher.selectOption("#cupClass", "6A2");
    await teacher.click("#selectAll");
    await teacher.click("[type=submit]");
    await teacher.waitForSelector("#closeStage");
    const compete = async (student, name, answer) => {
      const p = await open(origin + "#arena");
      await p.click(".arena a[href='#student']");
      await p.fill("[name=student]", student);
      await p.click("[type=submit]");
      await p.click("#myArena");
      await p.fill("[name=fullname]", name);
      await p.fill("[name=class_name]", "6A2");
      await p.click("[type=submit]");
      await p.click("[data-cup]");
      await p.click("[data-play]");
      await p.click("#accept");
      await p.fill("#answer", answer);
      await p.click("#finish");
      await p.click("#accept");
      await p.waitForSelector("#backCup");
      return p;
    };
    const firstPlayer = await compete("002", "Ngọc Mai", "Nắng mới");
    const other = await compete("003", "Vũ Nam", "Nắng mơi");
    await other.waitForSelector("#overall");
    await firstPlayer.click("#reloadCup");
    await firstPlayer.waitForSelector("#overall");
    await teacher.click("#reloadCup");
    await teacher.waitForSelector("#overall");
    assert.match(await teacher.textContent(".champion"), /Ngọc Mai/);
    assert.equal(await teacher.textContent("#overall tbody tr:nth-child(2) .errors"), "1");
    assert.equal(await teacher.textContent("#overall tbody tr:first-child .hits"), "8");
    assert.doesNotMatch(await other.textContent("#overall"), /Ngọc Mai/);
    await firstPlayer.close();
    await other.close();
    await teacher.click("#backCup");
    await teacher.click("#toAdmin");
    console.log("OK: create, match, two logins, standings, name privacy, winner, hit/error counts");
    await teacher.click("#new");
    await teacher.selectOption("#pickLesson", "15");
    assert.equal(await teacher.inputValue("[name=title]"), "Thơ bốn dòng");
    assert.equal(await teacher.inputValue("[name=seconds]"), "90");
    assert.match(await teacher.inputValue("textarea"), /Mây nghiêng/);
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
    const newcomer = await open(origin + "#student");
    await newcomer.click("#signUp");
    assert.equal(await newcomer.locator("form input").count(), 3);
    await newcomer.fill("[name=student]", "SELF007");
    await newcomer.fill("[name=fullname]", "Minh An");
    await newcomer.fill("[name=class_name]", "7X");
    await newcomer.click("form [type=submit]");
    await newcomer.click(".account a.primary");
    await newcomer.fill(field, await newcomer.evaluate(() => lessons[0][3]));
    await newcomer.getByText("Đã lưu tiến độ theo mã HS.").waitFor();
    await newcomer.click("#studentLink");
    await newcomer.click("#studentOut");
    await newcomer.close();
    const otherMachine = await open(origin + "#student");
    await otherMachine.fill("[name=student]", "self007");
    await otherMachine.click("form [type=submit]");
    assert.match(await otherMachine.textContent(".journey-summary"), /1\/30 bài hoàn thành/);
    assert.equal(await otherMachine.getAttribute(".account a.primary", "href"), "#lesson-2");
    await otherMachine.click('.account [href="#progress"]');
    await otherMachine.waitForSelector(".record");
    assert.equal(await otherMachine.locator(".record").count(), 1);
    await otherMachine.click('.tabs a[href="#lessons"]');
    await otherMachine.click('.track a[href="#lesson-1"]');
    await otherMachine.fill(field, await otherMachine.evaluate(() => "q" + lessons[0][3].slice(1)));
    await otherMachine.waitForSelector("#suggestion");
    assert.equal(await otherMachine.getAttribute("#suggestion", "href"), "#lesson-1");
    assert.match(await otherMachine.textContent(".coach"), /gõ “q” thay cho “f”/);
    await otherMachine.click("#suggestion");
    await otherMachine.waitForSelector(field);
    console.log("OK: registration, code-only cross-device progress and targeted coaching");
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
