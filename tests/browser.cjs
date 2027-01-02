// Chạy với Playwright và PGlite. Mô phỏng cổng HTTP và Auth, dùng SQL thật.
const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");
(async () => {
  const db = new PGlite(),
    uid = "00000000-0000-4000-a000-111111111111";
  await db.exec(`create role service_role;create role anon; create role authenticated; create schema auth;
create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb,created_at timestamptz default now(),email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz,is_anonymous boolean default false,is_sso_user boolean default false);
insert into auth.users(id,email,email_confirmed_at) values ('${uid}','test@example.org',now()),('00000000-0000-4000-a000-222222222222','second@example.org',now()),('00000000-0000-4000-a000-333333333333','unconfirmed@example.org',null);
create function auth.uid() returns uuid language sql as $$select coalesce(nullif(current_setting('test.caller',true),''),'${uid}')::uuid$$;`);
  await db.exec(fs.readFileSync(path.join(__dirname, "../database/setup.sql"), "utf8"));
  await db.exec(`insert into mb.teachers values ('${uid}',true)`);
  const br = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ["--disable-gpu"],
  });
  const errors = [];
  const origin = "https://school.test/muc-bay/";
  const teacherId = "00000000-0000-4000-a000-444444444444";
  let teacherLogin, activateAdmin, newAdmin;
  const invitedId = "00000000-0000-4000-a000-666666666666";
  const activation = require("node:module").stripTypeScriptTypes(
    fs.readFileSync(path.join(__dirname, "../supabase/functions/admin-activate/index.ts"), "utf8"));
  new Function("Deno","fetch",activation)({
    serve: fn => activateAdmin=fn,
    env: {get: k => k === "SUPABASE_URL" ? "https://stub.supabase.co" : "SERVER_ONLY"}
  }, async (url,options) => {
    const data = JSON.parse(options.body);
    assert.equal(options.headers.Authorization, "Bearer SERVER_ONLY");
    if (url.endsWith("/mb_admin_activation")) {
      const result = await db.query("select public.mb_admin_activation($1,$2,$3) as ok",
        [data.addr,data.invitation,data.new_user]);
      return Response.json(result.rows[0].ok);
    }
    assert.equal(url,"https://stub.supabase.co/auth/v1/admin/users");
    assert.deepEqual(data,{email:"invitee@example.org",password:"New-password-demo",email_confirm:true,
      app_metadata:{mb_admin_signup:true}});
    assert.equal(newAdmin,undefined);
    await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values ($1,$2,now(),$3)",
      [invitedId,data.email,JSON.stringify(data.app_metadata)]);
    newAdmin = data;
    return Response.json({id:invitedId});
  });
  const args = {
    mb_live_host: ["op","data"],
    mb_live_student: ["op","data"],
    mb_staff: ["portal"],
    mb_classroom: ["op", "data"],
    mb_teacher_team: ["op", "data"],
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
    page.setDefaultTimeout(9000);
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
      if (u.pathname === "/functions/v1/teacher-activate") {
        const { email } = req.postDataJSON();
        assert.deepEqual(Object.keys(req.postDataJSON()).sort(),["email","password"]);
        teacherLogin = "t-" + require("node:crypto").createHash("sha256").update(email).digest("hex").slice(0,48)
          + "@teacher.stub.supabase.co";
        await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values ($1,$2,now(),$3)",
          [teacherId,teacherLogin,JSON.stringify({mb_gmail:email})]);
        return route.fulfill({json:{ok:true}});
      }
      if (u.pathname === "/functions/v1/admin-activate") {
        const res = await activateAdmin(new Request(req.url(), {method:"POST",body:req.postData()}));
        return route.fulfill({status:res.status,json:await res.json()});
      }
      if (u.pathname === "/auth/v1/token") {
        const { email, password } = req.postDataJSON();
        const token = newAdmin && email === newAdmin.email && password === newAdmin.password ? "invitee" :
          email === teacherLogin ? "teacher" : email === "second@example.org" ? "second" :
          email === "test@example.org" ? "test" : "";
        return token ? route.fulfill({json:{access_token:token}}) : route.fulfill({status:400,json:{}});
      }
      if (u.pathname === "/auth/v1/logout") return route.fulfill({status:204});
      const func = path.basename(u.pathname),
        body = req.postDataJSON();
      if (["mb_live_host", "mb_staff", "mb_admin", "mb_classroom", "mb_roster", "mb_cup_admin", "mb_teacher_team"].includes(func))
        assert.match(req.headers().authorization, /^Bearer (test|second|teacher|invitee)$/);
      assert.equal(req.headers().apikey, "sb_publishable_test");
      const params = args[func].map((k) =>
        typeof body[k] === "object" ? JSON.stringify(body[k]) : body[k],
      );
      try {
        const res = await db.transaction(async (tx) => {
          if (req.headers().authorization === "Bearer invitee")
            await tx.exec(`set local test.caller='${invitedId}'`);
          if (req.headers().authorization === "Bearer teacher")
            await tx.exec(`set local test.caller='${teacherId}'`);
          if (req.headers().authorization === "Bearer second")
            await tx.exec("set local test.caller='00000000-0000-4000-a000-222222222222'");
          return tx.query(
            "select public." + func + "(" + params.map((_, i) => "$" + (i + 1)).join(",") + ") as output",
            params,
          );
        });
        await route.fulfill({ json: res.rows[0].output });
      } catch (e) {
        await route.fulfill({ status: 400, json: { code: e.code, message: e.message } });
      }
    });
    await page.goto(url);
    return page;
  }
  try {
    const field = "#practiceInput";
    const guest = await open(origin);
    const calls = [];
    guest.on("request", (req) => {
      if (req.method() === "POST") calls.push(req.url());
    });
    await guest.waitForSelector("#welcomeTitle");
    assert.equal(await guest.isVisible(".tabs"), false);
    assert.equal(await guest.locator("form").count(), 0);
    assert.equal(await guest.locator(".fingertip").count(), 10);
    assert.equal(await guest.textContent("#remaining"), "00:00");
    const sentence = await guest.textContent("#practiceSample");
    assert.ok(sentence.length > 10 && sentence.length < 80);
    await guest.fill(field, "x");
    assert.equal(await guest.textContent("#mistakes"), "1");
    assert.equal(await guest.textContent("#practiceEcho mark"), "x");
    await guest.click("#again");
    assert.equal(await guest.inputValue(field), "");
    assert.equal(await guest.textContent("#remaining"), "00:00");
    await guest.dispatchEvent(field, "compositionstart");
    await guest.fill(field, sentence.normalize("NFD"));
    assert.equal(await guest.isVisible(field), true);
    await guest.dispatchEvent(field, "compositionend");
    await guest.waitForSelector("#trialTitle");
    assert.equal(await guest.locator(".metrics b").nth(1).textContent(), "100%");
    assert.equal(await guest.locator(".metrics b").last().textContent(), "0");
    await guest.click("#retry");
    await guest.setViewportSize({ width: 390, height: 844 });
    await guest.click("#change");
    const plain = await guest.textContent("#practiceSample");
    assert.notEqual(plain, sentence);
    assert.match(plain, /^[a-zA-Z .]+$/);
    assert.ok(await guest.evaluate(() => document.body.scrollWidth <= innerWidth));
    await guest.fill(field, "x" + plain.slice(1));
    await guest.waitForSelector("#trialTitle");
    assert.equal(await guest.locator(".metrics b").last().textContent(), "1");
    assert.match(await guest.textContent(".coach"), /thay cho/);
    assert.deepEqual(calls, []);
    assert.equal(await guest.evaluate(() => localStorage.length), 0);
    assert.equal(await guest.locator(".role-choices a").count(),2);
    await guest.click('.role-choices a[href="#teacher"]');
    await guest.waitForSelector("[data-mode]");
    assert.equal(await guest.locator("[data-mode]").count(),2);
    await guest.click('[data-mode="register"]');
    assert.equal(await guest.locator("form input").count(),2);
    await guest.fill('[name=email]', "new.teacher@gmail.com");
    await guest.fill('[name=password]', "teacher-placeholder");
    await guest.click('[type=submit]');
    await guest.waitForSelector("#teacherCode");
    const teacherCode = await guest.textContent("#teacherCode");
    assert.match(teacherCode,/^[A-F0-9]{10}$/);
    assert.equal(await guest.locator("#manageTeam,#manageStudents,#adminLink:visible").count(),0);
    assert.ok(await guest.evaluate(() => document.body.scrollWidth <= innerWidth));
    await guest.click("#new");
    await guest.fill("[name=title]","Bài của cô");
    await guest.fill("textarea","Cánh chim");
    await guest.click("[type=submit]");
    await guest.waitForSelector("article code");
    await guest.click("#manageClass");
    await guest.waitForSelector("#refreshEmpty");
    await guest.click("#logout");
    await guest.waitForSelector(".teacher-entry");
    await guest.click(".brand");
    await guest.fill(field,sentence);
    await guest.click('.role-choices a[href="#student"]');
    await guest.click("#signUp");
    await guest.waitForSelector("form [name=class_name]");
    assert.equal(await guest.getAttribute("#signUp", "aria-pressed"), "true");
    await guest.click(".brand");
    await guest.fill(field, "Chim");
    await guest.click("#enterSchool");
    await guest.waitForSelector("form [name=student]");
    assert.equal(await guest.isVisible(field), false);
    assert.equal(await guest.getAttribute("#signIn", "aria-pressed"), "true");
    await guest.click(".brand");
    await guest.click('.practice-modes [href="#home"]');
    await guest.waitForSelector(".settings");
    assert.equal(await guest.isVisible("#examLink"), false);
    assert.equal(await guest.isVisible("#arenaLink"), false);
    assert.equal(await guest.isVisible('.tabs a[href="#progress"]'), false);
    await guest.click('.tabs a[href="#lessons"]');
    await guest.waitForSelector(".track");
    assert.equal(await guest.locator(".track a").count(),30);
    await guest.close();
    console.log("OK: guest typing, feedback, retry, no tracking, sign-up and login");
    const learner = await open(origin);
    await learner.click("#enterSchool");
    await learner.waitForSelector("#signIn");
    assert.equal(await learner.locator("form input").count(), 1);
    await learner.click("#signUp");
    await learner.fill("[name=fullname]", "Bạn Thử");
    await learner.fill("[name=student]", "FBN01001");
    await learner.fill("[name=class_name]", "qa");
    assert.equal(await learner.inputValue("[name=class_name]"),"QA");
    assert.equal(await learner.inputValue("[name=fullname]"),"BẠN THỬ");
    await learner.click("form [type=submit]");
    await learner.click(".account [href='#home']");
    await learner.waitForSelector(".keyboard .handMap");
    assert.equal(await learner.locator(".fingertip").count(), 10);
    const checkCue = async (code, finger) => {
      await learner.waitForFunction(
        ({ code, finger }) => {
          const key = document.querySelector('.cap.lit[data-code="' + code + '"]');
          const tips = document.querySelectorAll(
            '.handMap .marked[data-finger="' + finger + '"] .fingertip',
          );
          if (!key || !tips.length || document.querySelector(".struck")) return false;
          const box = key.getBoundingClientRect();
          return Array.from(tips).every((tip) => {
            const pos = tip.getBoundingClientRect();
            const x = pos.left + pos.width / 2,
              y = pos.top + pos.height / 2;
            return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
          });
        },
        { code, finger },
      );
    };
    assert.equal(
      await learner.evaluate(() => getComputedStyle(document.querySelector("#practiceInput")).opacity),
      "1",
    );
    await checkCue("KeyM", 4);
    await learner.click(".tabs a[href='#lessons']");
    await learner.waitForSelector(".tracks");
    for (const [width, height] of [
      [390, 844],
      [1366, 768],
    ]) {
      await learner.setViewportSize({ width, height });
      await learner.waitForTimeout(400);
      assert.ok(
        await learner.evaluate(() => {
          const center = (node) => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return { x: x + width / 2, y: y + height / 2 };
          };
          return (
            document.body.scrollWidth <= innerWidth &&
            Array.from(document.querySelectorAll(".handMap .fingertip")).every((nail) => {
              const i = nail.closest("[data-finger]").dataset.finger;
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
    await learner.click(".tabs a[href='#home']");
    await checkCue("KeyM", 4);
    await learner.click("#trialStart");
    await learner.keyboard.type("x");
    assert.match(await learner.textContent("#finger"), /Thử lại/);
    for (const key of "fjdksla; ") {
      assert.equal(await learner.locator(".marked .fingertip").count(), key === " " ? 2 : 1);
      assert.equal(await learner.textContent(".lit"), key === " " ? "Space" : key.toUpperCase());
      await learner.keyboard.type(key);
    }
    assert.match(await learner.textContent("#toast"), /Đúng cả 9/);
    assert.equal(await learner.inputValue(field), "");
    assert.equal(await learner.textContent("#remaining"), "01:00");
    assert.equal(await learner.isVisible("#end"), false);
    assert.equal(await learner.evaluate(() => localStorage.getItem("mucbay.practice.v2")), null);
    await learner.click("#placementToggle");
    assert.equal(await learner.isVisible(".keyboard .handMap"), false);
    await learner.click('[data-limit="30"]');
    await learner.selectOption("#language", "en");
    await learner.click("#change");
    await learner.evaluate(() => {
      window.strikes = [];
      document.querySelector("#practiceInput").addEventListener("keydown", () => {
        strikes.push(document.querySelector(".struck")?.dataset.code);
      });
    });
    await learner.keyboard.type("ax");
    assert.equal(await learner.inputValue(field), "ax");
    assert.equal(await learner.textContent("#practiceEcho"), "ax");
    assert.equal(await learner.textContent("#practiceEcho mark"), "x");
    assert.equal(await learner.textContent("#mistakes"), "1");
    await learner.keyboard.press("Backspace");
    assert.deepEqual(await learner.evaluate(() => window.strikes), ["KeyA", "KeyX", "Backspace"]);
    assert.equal(await learner.textContent("#practiceEcho"), "a");
    assert.equal(await learner.locator("#practiceEcho mark").count(), 0);
    assert.equal(await learner.textContent("#accuracy"), "100%");
    await learner.click("#toggleKeys");
    assert.equal(await learner.isVisible("#guide"), false);
    await learner.click("#toggleKeys");
    await learner.click("#focusMode");
    assert.equal(await learner.isVisible("header"), false);
    await learner.evaluate(() => {
      const now = performance.now();
      performance.now = () => now + 31000;
    });
    await learner.waitForSelector("#retry");
    await learner.evaluate(() => {
      delete performance.now;
    });
    assert.equal(await learner.isVisible("header"), true);
    assert.equal(await learner.isVisible("#suggestion"), true);
    assert.deepEqual(
      await learner.evaluate(() =>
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
    await learner.click("#retry");
    await learner.click('a[href="#lessons"]');
    assert.equal(await learner.locator(".track a").count(), 30);
    await learner.click('[href="#lesson-1"]');
    assert.equal(await learner.textContent(".lit"), "F");
    await learner.waitForSelector(".keyboard .handMap");
    await learner.click("#trialStart");
    await learner.keyboard.press("Escape");
    await learner.click("#placementToggle");
    await learner.keyboard.type("ff");
    assert.equal(await learner.isVisible("#trialStart"), false);
    assert.equal(await learner.textContent(".lit"), "Space");
    await learner.click("#placementToggle");
    assert.equal(await learner.locator(".marked .fingertip").count(), 2);
    await checkCue("Space", 8);
    await learner.focus(field);
    await learner.keyboard.type(" ");
    assert.equal(await learner.textContent(".lit"), "J");
    assert.match(await learner.textContent("#finger"), /Ngón trỏ phải/);
    for (let i = 1; i <= 30; i++) {
      if (i > 1) await learner.click(".result a.primary");
      const passage = await learner.evaluate((i) => lessons[i - 1][3], i);
      if (i === 3 || i === 4 || i === 5) {
        const [from, to, finger] =
          i === 3 ? ["KeyF", "KeyG", 3] : i === 4 ? ["KeyA", "KeyQ", 0] : ["KeyA", "KeyZ", 0];
        await checkCue(from, finger);
        await learner.fill(field, passage[0]);
        await checkCue(to, finger);
        await learner.keyboard.press("Backspace");
        await checkCue(from, finger);
      }
      if (i === 7) {
        await learner.fill(field, "ma má mà".normalize("NFD"));
        assert.equal(await learner.textContent("#practiceEcho"), "ma má mà");
        assert.equal(await learner.locator("#practiceEcho mark").count(), 0);
        await learner.press(field, "ArrowLeft");
        await checkCue("KeyA", 0);
      }
      if (i === 11) {
        await checkCue("KeyM", 4);
        await checkCue("ShiftLeft", 0);
      }
      if (i === 21) {
        await learner.fill(field, "Đợt ");
        await checkCue("Digit1", 0);
        await learner.setViewportSize({ width: 390, height: 844 });
        await checkCue("Digit1", 0);
        await learner.setViewportSize({ width: 1366, height: 768 });
        await checkCue("Digit1", 0);
      }
      if (i === 15) {
        await learner.fill(field, passage.split("\n")[0]);
        assert.equal(await learner.textContent(".lit"), "Enter");
        await checkCue("Enter", 7);
        await learner.press(field, "Enter");
        assert.equal(await learner.textContent("#practiceEcho"), passage.split("\n")[0] + "\n");
      }
      await learner.fill(field, passage.normalize("NFD"));
      await learner.waitForSelector(".result");
      assert.equal(await learner.getAttribute(".stars", "aria-label"), "3 trên 3 sao");
    }
    await learner.click('a[href="#progress"]');
    await learner.waitForSelector(".records");
    await learner
      .getByText(/Đã lưu tiến độ|Tiến độ được đồng bộ/)
      .first()
      .waitFor();
    await learner.reload();
    assert.equal(await learner.isVisible(".records"), false);

    await learner.fill("[name=student]", "FBN01001");
    await learner.click("form [type=submit]");
    await learner.waitForSelector(".records");
    assert.equal(await learner.locator(".record").count(), 30);
    assert.ok((await learner.textContent(".learn-head")).includes("90/90"));
    assert.ok(await learner.evaluate(() => !JSON.stringify(localStorage).includes("Chào anh Minh")));
    await learner.close();
    await db.exec("delete from mb.students where student='FBN01001'");
    console.log("OK: welcome, reauthentication, errors, time, fingers, 30 lessons, private history");
    const teacher = await open(origin);
    await teacher.click("#adminLink");
    await teacher.waitForSelector(".admin-entry");
    assert.equal(await teacher.locator("[data-mode]").count(),0);
    await teacher.fill("[name=email]", "test@example.org");
    await teacher.fill("[name=password]", "placeholder");
    await teacher.click("[type=submit]");
    await teacher.click("#manageTeam");
    await teacher.waitForSelector("[data-status]");
    assert.equal(await teacher.locator(".team form input").count(),1);
    await teacher.fill(".team [name=email]", "invitee@example.org");
    await teacher.getByRole("button", {name:"Cấp quyền",exact:true}).click();
    const firstLink = await teacher.inputValue("#inviteLink");
    assert.ok(firstLink.startsWith(origin+"#admin-invite="));
    assert.ok(!firstLink.includes("invitee") && !firstLink.includes("12345678"));
    assert.match(await teacher.getAttribute("#composeInvite","href"),/^mailto:invitee@example.org[?]/);
    await teacher.click("#cancel");
    await teacher.waitForSelector("#inviteLink",{state:"detached"});
    await teacher.click("[data-reissue]");
    await teacher.click("#accept");
    const invitation = await teacher.inputValue("#inviteLink");
    assert.notEqual(firstLink,invitation);
    await teacher.click("#cancel");
    const invitee = await open(invitation);
    await invitee.waitForSelector("[name=temporary]");
    assert.equal(invitee.url(),origin+"#admin");
    await invitee.fill("[name=email]","invitee@example.org");
    await invitee.fill("[name=temporary]","wrong");
    await invitee.fill("[name=password]","New-password-demo");
    await invitee.click("[type=submit]");
    await invitee.getByText(/Mật khẩu tạm chưa đúng/).waitFor();
    assert.equal(newAdmin,undefined);
    await invitee.fill("[name=temporary]","12345678");
    await invitee.click("[type=submit]");
    await invitee.click("#manageTeam");
    await invitee.waitForSelector(".team");
    assert.equal(await invitee.locator(".team form").count(),1);
    assert.equal(await invitee.locator("[data-remove]").count(),0);
    await invitee.click("[data-status]");
    await invitee.click("#accept");
    await invitee.getByRole("button",{name:"Mở khóa",exact:true}).click();
    await invitee.click("#accept");
    await invitee.getByRole("button",{name:"Khóa",exact:true}).waitFor();
    await invitee.fill(".team [name=email]", "second@example.org");
    await invitee.click(".team [type=submit]");
    await invitee.click("[data-remove]");
    await invitee.click("#accept");
    await invitee.waitForSelector("[data-remove]",{state:"detached"});
    await invitee.fill(".team [name=email]", "next@example.org");
    await invitee.click(".team [type=submit]");
    await invitee.waitForSelector("#inviteLink");
    await invitee.click("#cancel");
    await invitee.waitForSelector("[data-reissue]");
    await invitee.click("#logout");
    await invitee.fill("[name=email]","invitee@example.org");
    await invitee.fill("[name=password]","12345678");
    await invitee.click("[type=submit]");
    await invitee.getByText(/Email hoặc mật khẩu Mực Bay chưa đúng/).waitFor();
    await invitee.close();
    await teacher.click("#reloadTeam");
    await teacher.waitForSelector("[data-reissue]");
    await teacher.click("[data-remove]");
    await teacher.click("#accept");
    await teacher.waitForSelector("[data-remove]",{state:"detached"});
    assert.equal(await teacher.locator("[data-reissue]").count(),0);
    console.log("OK: one-click admin invitation, rotation, first login, private password, revoke");
    await teacher.fill(".team [name=email]", "second@example.org");
    await teacher.click(".team [type=submit]");
    await teacher.waitForSelector("[data-remove]");
    const colleague = await open(origin + "#admin");
    await colleague.fill("[name=email]", "second@example.org");
    await colleague.fill("[name=password]", "placeholder");
    await colleague.click("[type=submit]");
    await colleague.click("#manageTeam");
    await colleague.waitForSelector(".team");
    assert.equal(await colleague.locator(".team form").count(), 1);
    assert.equal(await colleague.locator("[data-status]").count(), 1);
    assert.equal(await colleague.locator("[data-remove]").count(), 0);
    assert.equal(await colleague.locator(".team-member").count(), 3);
    console.log("OK: new and existing administrators have equal account management controls");
    await colleague.click("#rooms");
    await colleague.waitForSelector("#refreshExams");
    await teacher.click("#rooms");
    await teacher.click("#manageStudents");
    await teacher.click("#addStudent");
    await teacher.fill("[name=student]", "FBN00001");
    await teacher.fill("[name=fullname]", "Nguyễn Minh Anh");
    await teacher.fill("[name=class_name]", "6a1");
    await teacher.click("[type=submit]");
    await teacher.click("#bulk");
    await teacher.fill("[name=paste]", "FBN00002\tNgọc Mai\t6A2\nFBN00003\tVũ Nam\t6A2");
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
    assert.equal(await account.locator("form input").count(),1);
    await account.fill("[name=student]", "fbn1000");
    await account.click("[type=submit]");
    await account.getByText(/Nhập FBN và đúng 5 chữ số/).waitFor();
    await account.fill("[name=student]","fbn00001");
    assert.equal(await account.inputValue("[name=student]"),"FBN00001");
    await account.click("[type=submit]");
    await account.waitForSelector("#studentOut");
    assert.match(await account.textContent("main"), /Nguyễn Minh Anh/);
    assert.match(await account.textContent("main"), /6A3/);
    await account.click("#examLink");
    await account.waitForSelector("[name=code]");
    assert.match(await account.textContent(".note"), /Nguyễn Minh Anh · FBN00001 · Lớp 6A3/);
    await account.click(".tabs a[href='#lessons']");
    await account.click(".track a[href='#lesson-1']");
    await account.fill("#practiceInput", await account.evaluate(() => lessons[0][3]));
    await account.waitForSelector(".result");
    await account.getByText("Đã lưu tiến độ theo mã HS.").waitFor();
    await account.click("#studentLink");
    await account.click("#studentOut");
    await account.goto(origin + "#progress");
    await account.waitForSelector("#signIn");
    assert.equal(await account.isVisible(".records"), false);
    await account.close();
    await teacher.click("#refreshRoster");
    await teacher.waitForSelector("tbody tr:nth-child(3)");
    await teacher.fill("#findStudent", "FBN00001");
    assert.equal(await teacher.textContent("tbody td:nth-child(5)"), "1");
    await teacher.click("[data-lock]");
    await teacher.click("#accept");
    await teacher.getByText("Đã khóa", { exact: true }).waitFor();
    await teacher.click("[data-lock]");
    await teacher.click("#accept");
    await teacher.waitForSelector("[data-lock]");
    await teacher.click("#rooms");
    console.log("OK: roster, Excel paste, login, room identity, private local progress, logout, lock");
    await teacher.click("#liveHost");
    await teacher.click("#createLive");
    await teacher.fill("[name=prompts]","Trời xanh");
    await teacher.click("[type=submit]");
    await teacher.waitForSelector("#liveNext");
    const roomCode = (await teacher.textContent("#liveTag")).match(/PHÒNG ([A-F0-9]{7})/)[1];
    const runner=await open(origin);
    const requests=[];
    runner.on("request",req=>{
      if (req.method()==="POST") requests.push([req.url().split("/").pop(),req.postDataJSON().op]);
    });
    await runner.setViewportSize({width:390,height:844});
    await runner.getByRole("link",{name:"Tham gia thi đấu trực tiếp",exact:true}).click();
    await runner.waitForSelector("[name=room]");
    assert.equal(await runner.locator("form input").count(),1);
    await runner.fill("[name=room]","ABC");
    await runner.press("[name=room]","Enter");
    await runner.getByRole("alert").filter({hasText:"không hợp lệ"}).waitFor();
    assert.equal(requests.length,0);
    const badCode=roomCode==="1234567"?"1234568":"1234567";
    await runner.fill("[name=room]",badCode);
    await runner.getByRole("alert").filter({hasText:"nhập lại mã."}).waitFor();
    assert.equal(await runner.locator("[name=fullname]").count(),0);
    await runner.fill("[name=room]",roomCode.toLowerCase());
    await runner.waitForSelector("[name=fullname]");
    assert.equal(await runner.locator("form input").count(),1);
    assert.equal(await runner.locator("input[name=student],input[name=class_name]").count(),0);
    assert.deepEqual(requests,[["mb_live_student","check"],["mb_live_student","check"]]);
    await runner.click("#changeRoom");
    await runner.fill("[name=room]",roomCode);
    await runner.press("[name=room]","Enter");
    await runner.fill("[name=fullname]","   ");
    await runner.click("[type=submit]");
    await runner.getByRole("alert").filter({hasText:"họ và tên"}).waitFor();
    assert.ok(await runner.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await runner.fill("[name=fullname]","Trần Minh Anh");
    await runner.click("[type=submit]");
    await runner.waitForSelector("#liveBoard");
    await teacher.getByText("Anh",{exact:true}).waitFor();
    assert.doesNotMatch(await teacher.textContent("#liveBoard"),/Trần Minh/);
    assert.equal(await runner.textContent("#raceClock"),"001");
    assert.ok(await runner.evaluate(()=>!JSON.stringify(sessionStorage).includes("Trần")));
    await runner.reload();
    await runner.fill("[name=room]",roomCode);
    await runner.waitForSelector("#liveBoard");
    assert.equal(await runner.textContent("#raceClock"),"001");
    assert.equal(requests.some(([fn])=>fn!=="mb_live_student"),false);
    await teacher.click("#liveNext");
    await runner.waitForSelector("#liveText",{timeout:13000});
    await runner.fill("#liveText","Trời xanh");
    await runner.getByText(/Đã chốt điểm/).waitFor();
    await teacher.getByText(/Đã chốt điểm/).waitFor();
    assert.doesNotMatch(await teacher.textContent("#liveBoard"),/FBN00002/);
    await teacher.once("dialog",d=>d.accept());
    await teacher.click("#liveFinish");
    await teacher.getByText("Kết quả chung cuộc").waitFor();
    await runner.getByText("Kết quả chung cuộc").waitFor();
    await runner.click("#leaveBoard");
    await runner.waitForSelector("#welcomeTitle");
    await runner.click(".live-entry");
    await runner.fill("[name=room]",roomCode);
    await runner.getByRole("alert").filter({hasText:"không còn hoạt động"}).waitFor();
    assert.equal(await runner.locator("[name=fullname]").count(),0);
    await runner.close();
    await teacher.click("#leaveBoard");
    await teacher.click("#backStaff");
    console.log("OK: guest room validation, name, resume, projection, live race and closed room");
    await teacher.click("#manageCups");
    await teacher.click("#newCup");
    await teacher.fill("[name=title]", "Cúp gõ nhanh");
    await teacher.selectOption("#source", "custom");
    await teacher.fill("[name=passage]", "Nắng mới");
    await teacher.selectOption("#cupClass", "6A2");
    await teacher.click("#selectAll");
    await teacher.click("[type=submit]");
    await teacher.waitForSelector("#closeStage");
    assert.equal(await teacher.locator("[data-delete-cup]").count(), 0);
    const compete = async (student, name, answer) => {
      const p = await open(origin + "#arena");

      await p.fill("[name=student]", student);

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
    const firstPlayer = await compete("FBN00002", "Ngọc Mai", "Nắng mới");
    const other = await compete("FBN00003", "Vũ Nam", "Nắng mơi");
    await other.waitForSelector("#overall");
    await firstPlayer.click("#reloadCup");
    await firstPlayer.waitForSelector("#overall");
    await teacher.click("#reloadCup");
    await teacher.waitForSelector("#overall");
    assert.match(await teacher.textContent(".champion"), /Ngọc Mai/);
    assert.equal(await teacher.textContent("#overall tbody tr:nth-child(2) .errors"), "1");
    assert.equal(await teacher.textContent("#overall tbody tr:first-child .hits"), "8");
    assert.doesNotMatch(await other.textContent("#overall"), /Ngọc Mai/);
    assert.equal(await other.locator("[data-delete-cup]").count(), 0);
    await other.click("#backCup");
    await other.waitForSelector("[data-cup]");
    assert.equal(await other.locator("[data-delete-cup]").count(), 0);
    await teacher.click("[data-delete-cup]");
    assert.match(await teacher.textContent("dialog"), /Cúp gõ nhanh/);
    assert.match(await teacher.textContent("dialog"), /2 học sinh/);
    assert.equal(await teacher.evaluate(() => document.activeElement.id), "cancel");
    await teacher.click("#cancel");
    assert.ok(await teacher.isVisible("#overall"));
    await teacher.click("#backCup");
    await teacher.waitForSelector("[data-delete-cup]");
    await teacher.setViewportSize({width:375,height:812});
    assert.ok(await teacher.evaluate(() => document.body.scrollWidth <= innerWidth));
    await teacher.click("[data-delete-cup] svg");
    assert.equal(await teacher.textContent("#accept"), "Xóa vĩnh viễn");
    await teacher.click("#accept");
    await teacher.getByText("Tạo giải đấu đầu tiên").waitFor();
    await teacher.setViewportSize({width:1280,height:800});
    await other.click("#reloadCups");
    await other.getByText("Chưa có giải nào của em").waitFor();
    await firstPlayer.close();
    await other.close();
    await teacher.click("#toAdmin");
    console.log("OK: match, standings, finished-only deletion, cancel, confirmation and student list refresh");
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
    await colleague.click("#refreshExams");
    await colleague.waitForSelector("article code");
    assert.equal(await colleague.textContent("article code"), code);
    await teacher.click("#manageTeam");
    await teacher.click("[data-remove]");
    await teacher.click("#accept");
    await teacher.getByText("Đã thu hồi quyền quản trị.").waitFor();
    await colleague.click("#refreshExams");
    await colleague.getByText(/chưa được cấp quyền/).waitFor();
    await colleague.close();
    await teacher.click("#rooms");
    console.log("OK: simultaneous admin sessions, shared exams and permission revocation");
    const play = async (sid, retake = false) => {
      const p = await open(origin + "?phong=" + code);
      if (!retake) await p.click("#signUp");
      await p.fill("[name=student]", sid);
      if (!retake) {
        await p.fill("[name=fullname]", "Học sinh " + sid);
        await p.fill("[name=class_name]", "6a1");
      }
      await p.click("[type=submit]");
      await p.click("#go");
      await p.fill("#answer", sid === "FBN01002" ? "Nắng ấm\nSân trường.".normalize("NFD") : "Nang");
      if (sid === "FBN01002") {
        await p.click("#finish");
        await p.click("#accept");
      } else
        await p.evaluate(() => {
          const now = performance.now();
          performance.now = () => now + 31000;
        });
      await p.getByText("Đã nộp bài thành công").waitFor();
      assert.equal(await p.locator(".metrics b").nth(1).textContent(), sid === "FBN01002" ? "100%" : "75%");
    };
    await Promise.all([play("FBN01002"), play("FBN01003")]);
    await teacher.click("[data-op=results]");
    await teacher.waitForSelector("tbody tr:nth-child(2)");
    assert.equal(await teacher.locator("tbody tr").count(), 2);
    const first = teacher.locator("tbody tr").filter({ hasText: "FBN01002" });
    await first.getByRole("button", { name: "Cho thi lại" }).click();
    await teacher.click("#accept");
    await teacher.getByText("Đã cho thi lại").waitFor();
    await play("FBN01002", true);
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
    const instructor = await open(origin+"#teacher");
    await instructor.fill("[name=email]", "new.teacher@gmail.com");
    await instructor.fill("[name=password]", "teacher-placeholder");
    await instructor.click("[type=submit]");
    await instructor.waitForSelector("#teacherCode");
    assert.equal(await instructor.textContent("#teacherCode"),teacherCode);
    assert.equal(await instructor.locator("article").count(),1);
    await instructor.click("#manageClass");
    await instructor.waitForSelector("#refreshEmpty");
    const newcomer = await open(origin + "#student");
    await newcomer.click("#signUp");
    assert.equal(await newcomer.locator("form input").count(), 3);
    await newcomer.fill("[name=student]", "FBN02000");
    await newcomer.fill("[name=fullname]", "Minh An");
    await newcomer.fill("[name=class_name]", "7X");
    await newcomer.click("form [type=submit]");
    await newcomer.waitForSelector("#studentOut");
    await newcomer.click("#teacherLinks summary");
    await newcomer.fill("#joinTeacher [name=code]",teacherCode);
    await newcomer.click("#joinTeacher button");
    await newcomer.waitForSelector("[data-leave]");
    await instructor.click("#refreshEmpty");
    await instructor.waitForSelector("#courseGrade");
    await instructor.selectOption("#courseGrade","7X");
    await instructor.getByText("Tiến độ lớp 7X").waitFor();
    await instructor.selectOption("[name=lesson]","1");
    await instructor.click(".assign-form button");
    await instructor.click("#accept");
    await instructor.waitForSelector("#closeCourse");
    await instructor.getByText("Chưa bắt đầu").waitFor();
    await newcomer.click("#refreshTasks");
    await newcomer.click('#assigned [href="#lesson-1"]');
    await newcomer.fill(field,"f");
    await newcomer.waitForFunction(()=>document.querySelector("#end")?.hidden===false);
    await instructor.click("#refreshClass");
    await instructor.getByText("Đang làm").waitFor();
    await newcomer.fill(field, await newcomer.evaluate(() => lessons[0][3]));
    await newcomer.getByText("Đã lưu tiến độ theo mã HS.").waitFor();
    await newcomer.click("#studentLink");
    await newcomer.getByText(/Hoàn thành · 3/).waitFor();
    await instructor.click("#refreshClass");
    await instructor.getByText("Hoàn thành", {exact:true}).waitFor();
    await instructor.click("#closeCourse");
    await instructor.click("#accept");
    await instructor.waitForSelector("#closeCourse", {state:"detached"});
    await newcomer.click("#refreshTasks");
    await newcomer.getByText(/Chưa có bài được giao/).waitFor();
    await newcomer.click("#teacherLinks summary");
    await newcomer.click("[data-leave]");
    await newcomer.click("#accept");
    await newcomer.waitForSelector("[data-leave]",{state:"detached"});
    await instructor.click("#rooms");
    await instructor.click("#manageClass");
    await instructor.waitForSelector("#refreshEmpty");
    await instructor.close();
    console.log("OK: signup, separate admin and teacher areas, join code, assignments, attempts and disconnect");
    await newcomer.click("#studentOut");
    await newcomer.close();
    const otherMachine = await open(origin + "#student");
    await otherMachine.fill("[name=student]", "fbn02000");
    assert.equal(await otherMachine.inputValue("[name=student]"), "FBN02000");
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
