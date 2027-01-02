import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const uid = "00000000-0000-4000-a000-111111111111";
await db.exec(`create role service_role;create role anon;create role authenticated;create schema auth;
create table auth.users(id uuid primary key, email text,raw_app_meta_data jsonb,created_at timestamptz);insert into auth.users values ('${uid}');
create function auth.uid() returns uuid language sql as $$select coalesce(nullif(current_setting('test.caller',true),''),'${uid}')::uuid$$;`);
await db.exec(readFileSync(new URL("../database/setup.sql", import.meta.url), "utf8"));
const q = async (s, p = []) => (await db.query("select " + s + " as value", p)).rows[0].value;
const admin = (op, d = {}) => q("public.mb_admin($1,$2)", [op, JSON.stringify(d)]);
await db.exec("set role anon");
await assert.rejects(admin("list"), /permission denied/);
await assert.rejects(q("* from mb.entries"), /permission denied/);
await db.exec("set role authenticated");
await assert.rejects(admin("list"), /chưa được cấp/);
await db.exec(`reset role; insert into mb.teachers values ('${uid}',true);set role authenticated`);
await db.exec("set role authenticated");
const rows = Array.from({ length: 7 }, (_, i) => ({
  student: "FBN0000" + i,
  fullname: "Bạn An " + i,
  class_name: "6A",
}));
await admin("list");
await q("mb_roster('add',$1)", [JSON.stringify({ rows })]);
const teacher = (op, d = {}) => q("mb_cup_admin($1,$2)", [op, JSON.stringify(d)]);
const setup = {
  title: "Cúp mùa xuân",
  pools: 2,
  students: rows.slice(0, 6).map((x) => x.student),
  seconds: 60,
  passages: ["Mây xanh", "Hoa nở"],
};
const { id } = await teacher("create", setup);
const view = () => teacher("view", { id });
const initial = await view();
await assert.rejects(teacher("delete", { id }), /đã kết thúc/);
assert.equal(initial.turns.length, 12);
assert.equal(initial.stats.length, 6);
await db.exec("set role anon");
await assert.rejects(view(), /permission denied/);
await assert.rejects(q("* from mb.turns"), /permission denied/);
const tokens = {};
for (const p of rows) {
  const info = await q("mb_student_login($1,$2,$3)", Object.values(p));
  tokens[p.student] = info.arena_token;
}
const student = (num, op, d = {}) =>
  q("mb_arena($1,$2)", [
    op,
    JSON.stringify({
      id,
      token: tokens[initial.players.find((x) => x.seed === num)?.student || "FBN00006"],
      ...d,
    }),
  ]);
await assert.rejects(student(7, "view"), /không có tên/);
const state = await student(1, "view");
assert.equal(state.players[1].student, null);
assert.equal(state.passages, undefined);
assert.equal((await student(1, "view", { revision: state.revision })).unchanged, true);
await assert.rejects(student(1, "close", { stage: 1 }), /quyền/);
await assert.rejects(student(1, "start", { stage: 1, opponent: 2 }), /không hợp lệ/);
const samples = {};
async function play(t) {
  const d = { opponent: t.opponent, stage: t.stage };
  const run = await student(t.player, "start", d);
  const key = [d.stage, Math.min(t.player, t.opponent), Math.max(t.player, t.opponent)].join("-");
  if (samples[key]) assert.equal(samples[key], run.passage);
  samples[key] = run.passage;
  const answer = t.player < t.opponent ? run.passage.normalize("NFD") : "zzz";
  const r = await student(t.player, "submit", { ...d, answer });
  assert.equal(r.hits, t.player < t.opponent ? run.passage.length : 0);
  assert.equal(r.mistakes, t.player < t.opponent ? 0 : 3);
  assert.deepEqual(await student(t.player, "submit", { ...d, answer: "" }), r);
}
for (const t of state.turns) await play(t);
const finals = await student(1, "view");
assert.equal(finals.stage, 2);
await db.exec("set role authenticated");
await assert.rejects(teacher("delete", { id }), /đã kết thúc/);
await db.exec("set role anon");
assert.deepEqual(
  finals.stats.filter((r) => r.stage === 2).map((x) => x.player),
  [1, 2],
);
for (const t of finals.turns.filter((t) => t.stage === 2)) await play(t);
const end = await student(3, "view");
assert.equal(end.finished, true);
await assert.rejects(student(1, "delete", { teacher: true }), /không có quyền/);
await assert.rejects(teacher("delete", { id }), /permission denied/);
assert.equal(end.stats.find((x) => x.stage === 2 && x.pos === 1).player, 1);
assert.equal(end.stats.find((x) => x.stage === 1 && x.player === 5).mistakes, 6);
await db.exec("set role authenticated");
const single = await teacher("create", { ...setup, pools: 1, students: setup.students.slice(0, 3) });
const p = await teacher("view", single);
const entry = { ...single, token: tokens[p.players[0].student], stage: 1, opponent: 2 };
await db.exec("set role anon");
await student(1, "start", entry);
await db.exec("set role authenticated");
await assert.rejects(teacher("close", { ...single, stage: 1 }), /đang gõ/);
await db.exec("reset role");
await db.query(
  "update mb.turns set started=now()-interval '2 minutes' where cup=$1 and started is not null",
  [single.id],
);
await teacher("close", { ...single, stage: 1 });
assert.equal((await teacher("view", single)).finished, true);
console.log(
  "OK: private league, equal passages, 2 groups, 6 pairs, correct/incorrect, final, expiry, closure",
);
const tie = await teacher("create", { ...setup, pools: 1, students: setup.students.slice(0, 2) });
await db.query("update mb.turns set hits=5,mistakes=1,ms=60000 where cup=$1", [tie.id]);
await teacher("close", { ...tie, stage: 1 });
const drawn = await teacher("view", tie);
assert.deepEqual(
  drawn.stats.map((x) => [x.player, x.pts, x.draws]),
  [
    [1, 1, 1],
    [2, 1, 1],
  ],
);
const creator = "00000000-0000-4000-a000-222222222222";
const colleague = "00000000-0000-4000-a000-333333333333";
await db.exec(`insert into auth.users(id) values ('${creator}'),('${colleague}');
  insert into mb.teachers(id) values ('${creator}'),('${colleague}');
  insert into mb.connections(teacher, student, grade) values ('${creator}','FBN00000','6A'),('${creator}','FBN00001','6A');
  set test.caller='${creator}'; set role authenticated;`);
await assert.rejects(teacher("delete", { id }), /quyền quản lý/);
const members = await q("mb_roster('list','{}')");
const own = await teacher("create", { ...setup, pools: 1, students: members.map(s => s.student) });
await assert.rejects(teacher("delete", own), /đã kết thúc/);
await teacher("close", { ...own, stage: 1 });
await db.exec(`set test.caller='${colleague}'`);
await assert.rejects(teacher("delete", own), /quyền quản lý/);
await db.exec(`set test.caller='${creator}'`);
assert.deepEqual(await teacher("delete", own), { deleted: own.id });
await assert.rejects(teacher("delete", own), /Không tìm thấy/);
await db.exec(`set test.caller='${uid}'`);
assert.deepEqual(await teacher("delete", { id }), { deleted: id });
assert.equal((await teacher("list")).length, 2);
assert.deepEqual(await teacher("view", tie), drawn);
await db.exec("set role anon");
assert.ok(!(await student(1, "list")).some(c => c.id === id));
await assert.rejects(student(1, "view"), /không có tên/);
await db.exec("reset role");
for (const target of [id, own.id]) {
  assert.equal(await q("(select count(*)::int from mb.cups where id=$1)", [target]), 0);
  assert.equal(await q("(select count(*)::int from mb.competitors where cup=$1)", [target]), 0);
  assert.equal(await q("(select count(*)::int from mb.turns where cup=$1)", [target]), 0);
}
assert.equal(await q("(select count(*)::int from mb.students)"), rows.length);
console.log("OK: deletion restricted to finished cups and authorized staff, no collateral changes");
await student(1, "logout");
await assert.rejects(student(1, "view"), /Phiên thi đấu/);
await db.close();
