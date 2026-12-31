import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const uid = "00000000-0000-4000-a000-111111111111";
await db.exec(`create role anon;create role authenticated;create schema auth;
create table auth.users(id uuid primary key);insert into auth.users values ('${uid}');
create function auth.uid() returns uuid language sql as $$select '${uid}'::uuid$$;`);
await db.exec(readFileSync(new URL("../database/setup.sql", import.meta.url), "utf8"));
const q = async (s, p = []) => (await db.query("select " + s + " as value", p)).rows[0].value;
const admin = (op, d = {}) => q("public.mb_admin($1,$2)", [op, JSON.stringify(d)]);
await db.exec("set role anon");
await assert.rejects(admin("list"), /permission denied/);
await assert.rejects(q("* from mb.entries"), /permission denied/);
await db.exec("set role authenticated");
await assert.rejects(admin("list"), /chưa được cấp/);
await db.exec(`reset role; insert into mb.teachers values ('${uid}');set role authenticated`);
const spec = { title: "Ngữ văn", seconds: 30, class_name: "6A", passage: "Lá rơi\nSân trường." };
const { code } = await admin("save", spec);
await db.exec("set role anon");
const room = () => q("mb_room($1)", [code]);
assert.equal((await room()).passage, undefined);
const start = (grade = "6A") => q("mb_start($1,'hs01','Học Sinh',$2)", [code, grade]);
await assert.rejects(start("8B"), /chưa khớp/);
const attempt = await start();
await assert.rejects(start(), /đã có lượt/);
const submit = (a) => q("mb_submit($1,$2)", [attempt.ticket, a]);
await assert.rejects(submit("X".repeat(80)), /vượt/);
const result = await submit("Lá rơi\nSân trường!".normalize("NFD"));
assert.equal(result.correct, result.total - 1);
assert.deepEqual(await submit(""), result);
await db.exec("set role authenticated");
assert.equal((await admin("list"))[0].done, 1);
assert.equal((await admin("results", { code }))[0].student, "HS01");
await assert.rejects(admin("save", { code, ...spec }), /bản sao/);
const first = (await admin("results", { code }))[0];
await admin("reset", { code, student: "HS01", started: first.started });
await start();
const second = (await admin("results", { code }))[0];
assert.equal(second.history[0].result.correct, result.correct);
assert.equal(second.history[0].ticket, undefined);
assert.equal(second.retry, false);
await db.exec("reset role;update mb.entries set started=now()-interval '2 minutes';");
const expired = await q("(select ticket from mb.entries)");
await assert.rejects(q("mb_submit($1,$2)", [expired, "Lá"]), /Quá hạn/);
await admin("toggle", { code, active: false });
assert.equal(await room(), null);
await assert.rejects(start(), /đã đóng/);
await admin("archive", { code, archived: true });
assert.equal((await admin("list"))[0].archived, true);
await admin("archive", { code, archived: false });
assert.equal((await admin("list"))[0].archived, false);
console.log("OK: permissions, registration, limits, scoring, expiry, room lifecycle");
await db.exec("set role anon");
const roster = (op, data = {}) => q("public.mb_roster($1,$2)", [op, JSON.stringify(data)]);
const enter = (sid = "001", pupil = "Minh Anh", grade = "6a1") =>
  q("public.mb_student_login($1,$2,$3)", [sid, pupil, grade]);
await assert.rejects(q("* from mb.students"), /permission denied/);
await assert.rejects(roster("list"), /permission denied/);
await assert.rejects(enter(), /chưa khớp/);
await db.exec("reset role; delete from mb.teachers; set role authenticated");
await assert.rejects(roster("list"), /chưa được/);
await db.exec("reset role; insert into mb.teachers values ('" + uid + "'); set role authenticated");
const student = { student: "001", fullname: "Minh Anh", class_name: "6A1" };
await roster("add", { rows: [student] });
await assert.rejects(roster("add", { rows: [{ ...student, student: "002" }, student] }), /trùng/);
assert.equal((await roster("list")).length, 1);
const exam = await admin("save", { ...spec, class_name: "6A1" });
const roomStart = () => q("public.mb_start($1,'001','Minh Anh','6A1')", [exam.code]);
await db.exec("set role anon");
await assert.rejects(enter("001", "Minh Ánh"), /chưa khớp/);
await assert.rejects(enter("001", "Minh Anh", "6B"), /chưa khớp/);
const login = await enter();
assert.deepEqual(Object.keys(login).sort(), ["arena_token", "local_id"]);
await db.exec("set role authenticated");
assert.equal((await roster("list"))[0].logins, 1);
await roster("status", { student: "001", active: false });
await db.exec("set role anon");
await assert.rejects(enter(), /chưa khớp/);
await assert.rejects(roomStart(), /chưa khớp/);
await db.exec("set role authenticated");
await roster("status", { student: "001", active: true });
await roster("edit", { rows: [{ ...student, fullname: "Lan Anh" }] });
await db.exec("set role anon");
await assert.rejects(roomStart(), /chưa khớp/);
assert.equal((await enter("001", "Lan Anh")).local_id, login.local_id);
await q("public.mb_start($1,'001','Lan Anh','6A1')", [exam.code]);
console.log(
  "OK: roster isolation, teacher permissions, duplicate rollback, sign-in, edit, lock, linked exams",
);
await db.exec("set role anon");
const study = (op, data) => q("public.mb_study($1,$2)", [op, JSON.stringify(data)]);
const sid = { student: "0042" };
const who = { ...sid, fullname: "Vũ Minh", class_name: "6A" };
await assert.rejects(q("* from mb.study_progress"), /permission denied/);
await assert.rejects(study("login", sid), /chưa được/);
const student1 = await study("register", who);
assert.ok(student1.study_token);
await assert.rejects(study("register", { ...who, fullname: "Khác" }), /đã được/);
const update = {
  token: student1.study_token,
  best: { 1: 3, 5: 2 },
  recent: [
    {
      id: 1,
      stars: 3,
      elapsed: 16,
      accuracy: 100,
      wpm: 36,
      submitted: new Date().toISOString(),
      answer: "private text",
    },
  ],
};
const firstSync = await study("sync", update);
assert.equal(firstSync.recent.length, 1);
assert.ok(!JSON.stringify(firstSync).includes("private text"));
const secondSync = await study("sync", { ...update, best: { 1: 1, 2: 2, 3: 6 } });
assert.deepEqual(secondSync.best, { 1: 3, 2: 2, 5: 2 });
assert.equal(secondSync.recent.length, 1);
const again = await study("login", sid);
assert.equal(again.fullname, undefined);
assert.equal(again.class_name, undefined);
assert.equal(again.arena_token, undefined);
assert.deepEqual(again.best, secondSync.best);
assert.equal(again.recent.length, 1);
await assert.rejects(study("sync", update), /Phiên học/);
await assert.rejects(study("verify", { token: again.study_token, ...who, fullname: "Khác" }), /chưa khớp/);
assert.ok((await study("verify", { token: again.study_token, ...who })).arena_token);
await study("logout", { token: again.study_token });
await assert.rejects(study("sync", { ...update, token: again.study_token }), /Phiên học/);
await db.exec("reset role; update mb.students set active=false where student='0042'; set role anon");
await assert.rejects(study("login", sid), /bị khóa/);
console.log(
  "OK: self registration, limited code-only access, progress merge, rollback, verification, lock",
);
await db.close();
