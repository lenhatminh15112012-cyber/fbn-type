"use strict";
const cfg = window.MUC_BAY || {};
const online =
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(cfg.url) &&
  /^sb_publishable_[a-zA-Z0-9_-]+$/.test(cfg.key);
const demo =
  !cfg.url &&
  !cfg.key &&
  (location.protocol === "file:" || ["localhost", "127.0.0.1"].includes(location.hostname));
let access = "";
const chars = (s) => Array.from(s.normalize("NFC"));
const same = (a, b) => a === b;
function score(answer, passage, elapsed) {
  const a = chars(answer),
    p = chars(passage),
    correct = a.filter((c, i) => same(c, p[i])).length;
  const round = (n) => Math.round(n * 10) / 10;
  return {
    correct,
    typed: a.length,
    total: p.length,
    accuracy: round((100 * correct) / Math.max(1, a.length)),
    speed: round((60 * correct) / elapsed),
    elapsed: round(elapsed),
    submitted: new Date().toISOString(),
  };
}
async function request(path, body, admin = false) {
  if (!online) throw Error("Chưa thiết lập kết nối với máy chủ.");
  const headers = { "Content-Type": "application/json", apikey: cfg.key };
  if (admin) headers.Authorization = "Bearer " + access;
  let res;
  try {
    res = await fetch(cfg.url + path, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw Error("Mất kết nối với máy chủ. Hãy kiểm tra mạng và thử lại.");
  }
  const r = await res.json().catch(() => null);
  if (!res.ok) {
    if (path.includes("/token"))
      throw Error("Email hoặc mật khẩu Mực Bay chưa đúng. Hãy kiểm tra lại khu vực đăng nhập.");
    if (res.status === 401 && admin) {
      access = "";
      throw Error("Phiên đã hết hạn. Hãy đăng nhập lại.");
    }
    throw Error(
      r?.code === "P0001"
        ? r.message
        : "Không thực hiện được yêu cầu. Hãy kiểm tra cấu hình và thử lại.",
    );
  }
  return r;
}
let staffProfile = null;
async function teacherAlias(email) {
  // The teacher username is separate from confirmed administrator addresses.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email));
  const hex = Array.from(new Uint8Array(digest, 0, 24), b => b.toString(16).padStart(2, "0")).join("");
  return "t-" + hex + "@teacher." + new URL(cfg.url).hostname;
}
async function login(email, password, portal, form) {
  const username = !demo && portal === "teacher" ? await teacherAlias(email) : email;
  const token = demo ? "demo" :
    (await request("/auth/v1/token?grant_type=password", { email: username, password })).access_token;
  if (!form.isConnected) return;
  access = token;
  try {
    const profile = demo ? { portal: "admin" } : await request("/rest/v1/rpc/mb_staff", { portal }, true);
    if (access !== token || !form.isConnected) return;
    if (profile?.portal !== portal && !demo) throw Error("Sai khu vực đăng nhập.");
    staffProfile = profile;
    return await adminCall("list");
  } catch (e) {
    if (token === access) {
      access = "";
      staffProfile = null;
    }
    throw e;
  }
}
const rpc = (op, data) => request("/rest/v1/rpc/mb_" + op, data, op === "admin");
const localKey = "mucbay.v1";
function readLocal() {
  const db = localStorage.getItem(localKey);
  return db
    ? JSON.parse(db)
    : {
        exams: [
          {
            code: "MUCBAY",
            title: "Khoa học · Những giọt nước",
            class_name: "",
            seconds: 180,
            active: true,
            passage:
              "Nước xanh nằm gọn trong ly\nSao ngoài thành cốc li ti giọt tròn?\n\nKhi gặp thành cốc lạnh, hơi nước trong không khí ngưng tụ thành những giọt nước nhỏ. Buổi sớm, em cũng có thể quan sát những giọt sương trên lá.",
          },
        ],
        entries: [],
      };
}
function saveLocal(db) {
  localStorage.setItem(localKey, JSON.stringify(db));
}
async function adminCall(op, data = {}) {
  if (!demo) return rpc("admin", { op, data });
  if (!access) throw Error("Hãy đăng nhập lại.");
  const db = readLocal(),
    e = db.exams.find((x) => x.code === data.code);
  const rows = (c) => db.entries.filter((x) => x.code === c);
  if (op === "list")
    return db.exams.map((x) => ({
      ...x,
      total: rows(x.code).length,
      done: rows(x.code).filter((y) => y.result).length,
    }));
  if (op === "results") return rows(data.code);
  if (op === "save" && !data.code) {
    const exam = { ...data, active: true, code: crypto.randomUUID().slice(0, 8).toUpperCase() };
    db.exams.unshift(exam);
    saveLocal(db);
    return exam;
  }
  if (!e) throw Error("Phần thi không còn tồn tại.");
  if (op === "save") {
    if (rows(e.code).length) throw Error("Đã có học sinh vào thi. Hãy tạo bản sao để sửa đề.");
    Object.assign(e, data);
  }
  if (op === "toggle") e.active = data.active;
  if (op === "reset") {
    const item = rows(e.code).find((x) => x.student === data.student && x.started === data.started);
    if (!item) throw Error("Hãy làm mới để kiểm tra lượt thi hiện tại.");
    item.retry = true;
  }
  if (op === "archive" && !e.active) e.archived = !!data.archived;
  saveLocal(db);
  return e;
}
async function roomInfo(room) {
  const e = demo
    ? readLocal().exams.find((x) => x.active && x.code === room)
    : await rpc("room", { room });
  if (!e) throw Error("Phòng thi đã đóng hoặc mã chưa đúng.");
  return e;
}
async function startExam(room, { student: sid, fullname: pupil, class_name: grade }) {
  if (!demo) return rpc("start", { room, sid, pupil, grade });
  const e = await roomInfo(room),
    db = readLocal();
  if (e.class_name && grade !== e.class_name) throw Error("Lớp chưa khớp với phòng thi.");
  const prior = db.entries.find((x) => x.code === room && x.student === sid);
  if (prior && !prior.retry) throw Error("Mã HS đã có lượt thi. Hãy báo giáo viên để được hỗ trợ.");
  const ticket = crypto.randomUUID();
  const history = [];
  if (prior) {
    const { ticket: oldTicket, retry, history: prev = [], ...record } = prior;
    history.push(...prev, record);
    db.entries = db.entries.filter((b) => b !== prior);
  }
  db.entries.unshift({
    history,
    code: room,
    ticket,
    student: sid,
    fullname: pupil,
    class_name: grade,
    started: new Date().toISOString(),
  });
  saveLocal(db);
  return { ...e, ticket };
}
async function submitExam(token, answer) {
  if (!demo) return rpc("submit", { token, answer });
  const db = readLocal(),
    b = db.entries.find((x) => x.ticket === token);
  if (!b) throw Error("Lượt thi không còn tồn tại.");
  if (b.result) return b.result;
  const e = db.exams.find((x) => x.code === b.code);
  const elapsed = Math.max(1, (Date.now() - Date.parse(b.started)) / 1000);
  if (elapsed > e.seconds + 12) throw Error("Quá hạn nộp bài. Vui lòng báo giáo viên.");
  b.result = score(answer, e.passage, Math.min(e.seconds, elapsed));
  saveLocal(db);
  return b.result;
}
