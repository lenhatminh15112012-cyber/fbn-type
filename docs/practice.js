"use strict";
const practice = (() => {
  const icons = {
    keys: '<rect x="1.5" y="5" width="21" height="14" rx="3"/><path d="M5 9h.2m3.3 0h.2m3.3 0h.2m3.3 0h.2m3.3 0h.2M5 12h.2m3.3 0h.2m3.3 0h.2m3.3 0h.2m3.3 0h.2M8 15.5h8"/>',
    map: '<path d="m2 6 6-3 8 3 6-3v15l-6 3-8-3-6 3zm6-3v15m8-12v15"/>',
    cup: '<path d="M6 3h12v6a6 6 0 0 1-12 0zm0 2H2v2q0 5 5 5m11-7h4v2q0 5-5 5m-5 3v5m-5 1h10"/>',
    gauge: '<path d="M3 18a10 10 0 1 1 18 0ZM12 14l5-6"/><circle cx="12" cy="14" r="1"/>',
    target:
      '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    miss: '<circle cx="12" cy="12" r="10"/><path d="m9 9 6 6m0-6-6 6"/>',
    reset: '<path d="M3 4v6h6m-6 0a9 9 0 1 1 1 7"/>',
    focus: '<path d="M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5"/>',
    swap: '<path d="M3 7h4c4 0 6 10 10 10h4m-3-3 3 3-3 3M3 17h4q2 0 3-2m4-6q1-2 3-2h4m-3-3 3 3-3 3"/>',
    globe: '<circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4" ry="10"/><path d="M2 12h20"/>',
    hand: '<path d="M8 13V4a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-1c-3 0-5-3-9-9a1.7 1.7 0 0 1 2.5-2Z"/>',
  };
  const stages = [
    "Đặt tay và tìm phím",
    "Gõ tiếng Việt có dấu",
    "Viết câu và xuống dòng",
    "Đọc và gõ đoạn văn",
    "Văn phòng và số liệu",
    "Tốc độ và sức bền",
  ];
  const texts = {
    vi: [
      "mỗi buổi sáng tôi mở cửa sổ để đón những tia nắng đầu tiên trên cành cây một chú chim nhỏ đang cất tiếng hót trong veo giữa bầu trời xanh",
      "dòng sông uốn quanh làng quê hai bên bờ là những cánh đồng lúa chín vàng xa xa một cánh diều đang bay cao trong gió",
      "mùa hè năm ấy chúng tôi rủ nhau ra bãi cỏ ven đê ngồi dưới bóng cây và kể cho nhau nghe những câu chuyện thú vị",
      "từng giọt mưa khẽ chạm vào mái hiên trong căn phòng nhỏ có tiếng lật sách và hương trà thơm dịu lan trong không khí",
      "trên đường đến trường tôi đi qua một tiệm bánh nhỏ bác thợ vừa lấy bánh ra khỏi lò mùi thơm theo tôi đến tận cuối phố",
    ],
    en: [
      "the first light of day falls across my desk as i open a new book and listen to the birds outside my window",
      "a small boat moves slowly across the lake while the clouds turn pink and the last rays of sunlight touch the water",
      "we follow a quiet path along the river and find a little bridge that leads to a field of yellow flowers",
      "a curious cat sits by the front door and watches the children build a paper plane with bright blue wings",
    ],
    plain: [
      "ban mai trong lanh con duong nho dan toi ngoi truong than quen noi co ban be va thay co cung nhau hoc tap moi ngay",
      "tieng mua roi nhe tren mai hien tung giot nuoc long lanh nhu nhung vien ngoc nho nam tren la xanh",
      "moi buoi chieu chung toi dap xe qua canh dong lua va tha dieu tren bai co ven song",
    ],
  };
  const storageKey = () => "mucbay.practice.v2" + (signedStudent ? "." + signedStudent.local_id : "");
  let timer,
    limit = 60,
    language = "vi",
    offset = 0,
    showKeys = true;
  function stop() {
    clearInterval(timer);
    dispose();
    document.body.classList.remove("zen");
  }
  function readDevice() {
    try {
      const data = JSON.parse(localStorage.getItem(storageKey()));
      if (
        Array.isArray(data?.recent) &&
        data.best &&
        data.recent.every(
          (r) =>
            r &&
            Number.isInteger(r.id) &&
            r.id >= 0 &&
            r.id <= lessons.length &&
            Number.isInteger(r.stars) &&
            r.stars >= 0 &&
            r.stars <= 3,
        ) &&
        Object.values(data.best).every((n) => Number.isInteger(n) && n >= 1 && n <= 3)
      )
        return data;
    } catch {}
    return { recent: [], best: {} };
  }
  function cache(data) {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }
  function read() {
    return signedStudent ? signedStudent.progress : readDevice();
  }
  function sync(s, cached) {
    function status(msg) {
      s.notice = msg;
      if (signedStudent === s && $("#syncNotice")) $("#syncNotice").textContent = msg;
    }
    status("Đang lưu tiến độ…");
    const { best, recent } = s.progress;
    const payload = {
      token: s.study_token,
      best,
      recent: recent.map(({ id, stars, wpm, accuracy, elapsed, submitted }) => ({
        id,
        stars,
        wpm,
        accuracy,
        elapsed,
        submitted,
      })),
    };
    const job = Promise.resolve(s.pending)
      .then(() => studyCall("sync", payload))
      .then(() => {
        if (s.pending === job) status("Đã lưu tiến độ theo mã HS.");
      })
      .catch((err) => {
        if (s.pending === job)
          status((cached ? "Tiến độ mới chỉ lưu trên máy này. " : "Chưa lưu được tiến độ. ") + err.message);
      });
    s.pending = job;
  }
  function restore(s, cloud) {
    const local = readDevice(),
      best = { ...cloud.best };
    for (const [k, v] of Object.entries(local.best))
      if (/^(?:[1-9]|[12][0-9]|30)$/.test(k)) best[k] = Math.max(best[k] || 0, v);
    const byTime = new Map();
    for (const r of [...local.recent, ...cloud.recent]) {
      const at = Date.parse(r.submitted);
      if (Number.isFinite(at)) byTime.set(at, r);
    }
    const recent = [...byTime.entries()]
      .sort((a, b) => b[0] - a[0])
      .slice(0, 30)
      .map((x) => x[1]);
    s.progress = { recent, best };
    const stored = cache(s.progress);
    const dates = new Set(cloud.recent.map((r) => Date.parse(r.submitted)));
    if (
      Object.keys(best).some((k) => best[k] !== cloud.best[k]) ||
      recent.some((r) => !dates.has(Date.parse(r.submitted)))
    )
      sync(s, stored);
    else s.notice = "Tiến độ được đồng bộ theo mã HS.";
  }
  function save(result) {
    const data = read();
    data.recent = [result, ...data.recent].slice(0, 30);
    if (result.stars) data.best[result.id] = Math.max(data.best[result.id] || 0, result.stars);
    const stored = cache(data);
    if (signedStudent) sync(signedStudent, stored);
    else if (!stored) toast("Trình duyệt không cho lưu tiến bộ trên máy này.");
  }
  const stars = (n) =>
    `<span class="stars" aria-label="${n} trên 3 sao">${"★".repeat(n)}<span>${"★".repeat(3 - n)}</span></span>`;
  const hero = (title, sub, controls = "") =>
    `<div class="learn-head row"><img src="mascot.svg" alt=""><div class="grow"><h1>${title}</h1><p>${sub}</p></div>${controls}</div>`;
  const number = (n) => String(n).padStart(2, "0");
  const label = (id) => (id ? `Bài ${number(id)} · ${lessons[id - 1][0]}` : "Luyện gõ tự do");
  function guidePanel() {
    return `<section id="guide" aria-label="Cách đặt tay trên bàn phím"><div class="row guide-title">${icon("hand")}
      <b id="finger" role="status">Đặt tay trên hàng cơ sở</b>
      <button id="trialStart" type="button" title="Gõ thử trước khi bắt đầu, không tính điểm">${icon("keys")}Thử 9 phím</button>
      <input id="trialKey" type="text" aria-label="Gõ thử phím được tô sáng" aria-describedby="finger" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Gõ thử" hidden>
      <button type="button" id="trialStop" hidden>Dừng</button>
      <button type="button" id="placementToggle" aria-pressed="true">${icon("hand")}<span>Ẩn bàn tay</span></button>
      </div><div class="keyboard" aria-hidden="true">${keyboard()}</div>
      <p id="restHint">Đặt ngón trỏ lên hai gờ <b>F</b> và <b>J</b>. Tay trái trên <b>A S D F</b>, tay phải trên <b>J K L</b> và <b>phím chấm phẩy</b>. Hai ngón cái ở phím cách.</p>
      </section>`;
  }
  function journey() {
    const { best } = read();
    const next = lessons.findIndex((_, i) => !best[i + 1]) + 1;
    render(
      hero(
        "Hành trình 10 ngón",
        `Đã hoàn thành ${Object.keys(best).length}/30 bài · Chọn bất kỳ bài nào để luyện.`,
        `<a class="btn primary" href="#lesson-${next || 1}">${next ? "Học bài " + number(next) : "Ôn từ đầu"} ${icon("arrow")}</a>`,
      ) +
        guidePanel() +
        `<div class="tracks">${stages
          .map(
            (stage, i) =>
              `<section class="sheet track"><small>CHẶNG 0${i + 1}</small><h2>${stage}</h2>${lessons
                .slice(i * 5, i * 5 + 5)
                .map(([name], j) => {
                  const id = i * 5 + j + 1;
                  return `<a class="row" href="#lesson-${id}"><b>${number(id)}</b><span class="grow">${name}</span>${stars(best[id] || 0)}</a>`;
                })
                .join("")}</section>`,
          )
          .join("")}</div>`,
    );
    const hands = mountPlacement({ preview: guide });
    dispose = () => hands.disconnect();
  }
  function progress() {
    const { recent, best } = read();
    render(
      hero(
        "Tiến bộ của bạn",
        `${Object.keys(best).length}/30 bài hoàn thành · ${Object.values(best).reduce((n, v) => n + Number(v), 0)}/90 sao`,
        `<a class="btn primary" href="#lessons">Hành trình ${icon("arrow")}</a>`,
      ) +
        `<section class="sheet records"><h2>Lượt luyện gần đây</h2><p class="muted">${signedStudent ? `30 lượt gần nhất của mã HS ${esc(signedStudent.student)}. <span id="syncNotice" role="status">${esc(signedStudent.notice)}</span>` : `Kết quả khách chỉ lưu trên trình duyệt này. <a class="study-link" href="#student">Đăng nhập hoặc đăng ký để theo dõi trên nhiều máy →</a>`}</p>
    ${recent.length ? recent.map((r) => `<a class="record" href="${r.id ? "#lesson-" + Number(r.id) : "#home"}"><div><b>${esc(label(Number(r.id) || 0))}</b><br><small>${new Date(r.submitted).toLocaleString("vi-VN")} · ${esc(r.elapsed)} giây</small></div><b>${esc(r.wpm)} WPM</b><span>${esc(r.accuracy)}% đúng</span>${r.id ? stars(r.stars) : "<span></span>"}</a>`).join("") + (signedStudent ? "" : `<button id="erase" class="light">Xóa tiến bộ trên máy</button>`) : `<a class="btn light" href="#home">Luyện lượt đầu tiên ${icon("arrow")}</a>`}</section>`,
    );
    if ($("#erase"))
      $("#erase").onclick = () =>
        popup(
          "Xóa tiến bộ?",
          "<p>Xóa lịch sử và sao luyện gõ trong trình duyệt này. Điểm thi của lớp vẫn được giữ nguyên.</p>",
          "Xóa tiến bộ",
          () => {
            localStorage.removeItem(storageKey());
            progress();
          },
        );
  }
  const fingers = [
    "út trái",
    "áp út trái",
    "giữa trái",
    "trỏ trái",
    "trỏ phải",
    "giữa phải",
    "áp út phải",
    "út phải",
    "cái",
  ];
  const board = [
    ["`1234567890-=", "0012334456777", "Backspace"],
    ["qwertyuiop[]\\", "0123344567777", "", "Tab"],
    ["asdfghjkl;'", "01233445677", "Enter", "Caps"],
    ["zxcvbnm,./", "0123344567", "Shift", "Shift"],
    [" ", "8"],
  ];
  const keys = new Map();
  const symbols = {
    "`": "Backquote",
    "-": "Minus",
    "=": "Equal",
    "[": "BracketLeft",
    "]": "BracketRight",
    "\\": "Backslash",
    ";": "Semicolon",
    "'": "Quote",
    ",": "Comma",
    ".": "Period",
    "/": "Slash",
    " ": "Space",
  };
  function keyboard() {
    function cap(key, finger, mod = false, side = "") {
      const code = mod
        ? key + side
        : symbols[key] || (/[0-9]/.test(key) ? "Digit" + key : "Key" + key.toUpperCase());
      const id = keys.size;
      if (finger != null && (!mod || key === "Enter")) keys.set(key, { finger, id });
      return `<span data-code="${code}" class="cap ${mod ? "mod" : ""} ${"asdfjkl;".includes(key) ? "rest" : ""}" ${keys.has(key) ? `id="key-${id}"` : ""} ${finger != null ? `data-finger="${finger}"` : ""}><span class="legend">${esc(key === " " ? "Space" : key.length === 1 ? key.toUpperCase() : key)}</span></span>`;
    }
    keys.clear();
    return board
      .map(
        ([row, pattern, right, left]) =>
          `<div class="keyrow">${left ? cap(left, left === "Shift" ? 0 : null, true, left === "Shift" ? "Left" : "") : ""}${[...row].map((k, i) => cap(k, +pattern[i])).join("")}${right ? cap(right, 7, true, right === "Shift" ? "Right" : "") : ""}</div>`,
      )
      .join("");
  }
  // Show example keystrokes for individual Vietnamese letters. The device handles composition.
  function accents(ch) {
    const lower = ch.toLowerCase();
    if (lower === "đ") return "dd / d9";
    const [base, ...marks] = lower.normalize("NFD");
    const modifiers = {
      "\u0302": [base, "6"],
      "\u0306": ["w", "8"],
      "\u031b": ["w", "7"],
      "\u0301": ["s", "1"],
      "\u0300": ["f", "2"],
      "\u0309": ["r", "3"],
      "\u0303": ["x", "4"],
      "\u0323": ["j", "5"],
    };
    const parts = marks
      .filter((m) => modifiers[m])
      .map((m) => modifiers[m])
      .sort((a, b) => Number(b[1]) - Number(a[1]));
    return [0, 1].map((i) => base + parts.map((pair) => pair[i]).join("")).join(" / ");
  }
  function guide(ch) {
    document.querySelectorAll(".lit").forEach((el) => el.classList.remove("lit"));
    const plain = ch.toLowerCase().replace("đ", "d").normalize("NFD")[0];
    const ix = '~!@#$%^&*()_+{}|:"<>?'.indexOf(ch);
    const base = ix >= 0 ? "`1234567890-=[]\\;',./"[ix] : plain === "\n" ? "Enter" : plain;
    const k = keys.get(base);
    if (!k) return;
    const shift = ix >= 0 || ch !== ch.toLowerCase();
    if (shift)
      $(
        k.finger < 4 ? ".keyrow:nth-child(4) .mod:last-child" : ".keyrow:nth-child(4) .mod:first-child",
      ).classList.add("lit");
    const el = $("#key-" + k.id);
    el.classList.add("lit");
    $("#finger").textContent =
      (shift ? "Shift + " : "") +
      el.textContent +
      " · Ngón " +
      fingers[k.finger] +
      (ix < 0 && ch.toLowerCase() !== plain ? " · " + ch + " (" + accents(ch) + ")" : "");
  }
  function help() {
    popup(
      "Cách luyện gõ",
      `<p><b>Bắt đầu từ F và J</b><br>Đặt hai ngón trỏ lên gờ F và J, hai ngón giữa lên D và K, hai ngón áp út lên S và L, hai ngón út lên A và phím chấm phẩy. Dùng ngón cái cho phím cách. Khum tay nhẹ và đưa ngón về vị trí ban đầu sau mỗi lần gõ. Bấm Thử 9 phím để làm quen mà không tính giờ.</p>
   <p>Ngón tay di chuyển đến phím tiếp theo. Khi em nhấn phím, bàn phím ảo cũng nhấn theo. Xem chữ vừa nhập ở dòng “Em đang gõ”. Chỗ gạch đỏ là ký tự chưa khớp với bài mẫu.</p>
   <p>Bật bộ gõ tiếng Việt trên máy. Với Telex, gõ aw → ă, dd → đ, as → á. Với VNI, gõ a8 → ă, d9 → đ, a1 → á. Có thể sửa bằng Backspace.</p>
   <p>Đồng hồ chạy từ ký tự đầu tiên. WPM tính theo nhóm 5 ký tự đúng mỗi phút. Độ chính xác tính trên văn bản đã gõ sau khi sửa.</p>
   <p>Sau mỗi lượt, em có thể chọn bài ôn theo lời khuyên trên trang kết quả. Đăng nhập ở mục Học sinh để lưu tiến độ theo mã HS.</p>
   <p>Gõ hết bài trong Hành trình với độ chính xác từ 80%, 90% hoặc 98% để nhận 1, 2 hoặc 3 sao. Thời gian gợi ý chỉ để tham khảo.</p><a class="btn light" href="#lessons">Xem 30 bài học</a>`,
    );
    modal.querySelector("a").onclick = () => modal.close();
  }

  function exercise(id = 0, trial = null) {
    const lesson = lessons[id - 1];
    const pool = texts[language];
    const timed = !lesson && !trial;
    const passage =
      trial?.passage ??
      lesson?.[3] ??
      Array.from({ length: 26 }, (_, i) => pool[(offset + i) % pool.length]).join(" ");
    const target = chars(passage);
    const metric = (symbol, title, name, value) =>
      `<div class="measure row"><span>${icon(symbol)}</span><div><small>${title}</small><b id="${name}">${value}</b></div></div>`;
    const settings = `<div class="settings row"><div class="times row">${[30, 60, 120, 300].map((s) => `<button data-limit="${s}" aria-pressed="${limit === s}">${s <= 60 ? s + "s" : s / 60 + " phút"}</button>`).join("")}</div><label>${icon("globe")}<select id="language" aria-label="Ngôn ngữ"><option value="vi">Tiếng Việt</option><option value="plain">Không dấu</option><option value="en">Tiếng Anh</option></select></label></div>`;
    const heading =
      trial?.intro ??
      hero(
        lesson ? esc(lesson[0]) : "Luyện gõ tự do",
        lesson
          ? `Bài ${number(id)}/30 · Thời gian gợi ý ${duration(lesson[1])}`
          : 'Mới bắt đầu? <a href="#lessons">Học gõ 10 ngón →</a>',
        lesson ? '<a class="btn light" href="#lessons">Tất cả bài học</a>' : settings,
      );
    render(
      heading +
        (timed && online ? `<div class="live-shortcut">${live.entry()}</div>` : "") +
        `<section class="sheet trainer">
   <div class="stats row">${metric("time", "Thời gian", "remaining", "00:00")}${metric("gauge", "Tốc độ", "speed", "0 WPM")}${metric("target", "Chính xác", "accuracy", "100%")}${metric("miss", "Lỗi", "mistakes", 0)}
   <div class="tools row" ${trial ? "hidden" : ""}><button id="toggleKeys" aria-label="Bàn phím ảo" title="Ẩn hoặc hiện bàn phím">${icon("keys")}</button><button id="focusMode" aria-label="Chế độ tập trung" title="Chế độ tập trung">${icon("focus")}</button></div></div>
   <div class="line"><div></div></div>
   ${lesson ? `<p class="tip">${esc(lesson[2])}</p>` : ""}
   <div class="typebox">
     <div id="practiceSample" aria-label="Bài mẫu"></div>
     <div class="typed-band">
       <label for="practiceInput">${icon("edit")}<span>Em đang gõ</span></label>
       <div class="typed-editor">
         <div id="practiceEcho" aria-hidden="true"></div>
         <textarea id="practiceInput" aria-describedby="practiceSample" placeholder="Gõ lại bài mẫu ở đây…" rows="2" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></textarea>
       </div>
     </div>
   </div>
   <div class="bar row"><span id="prompt" class="row grow"></span><button id="end" class="light" hidden>Kết thúc</button>
   ${trial ? `<button id="change">${icon("globe")}${trial.switchLabel}</button>` : timed ? `<button id="change">${icon("swap")}Đổi bài</button>` : ""}
   <button id="again">${icon("reset")}Làm lại</button></div>
   </section>
   ${guidePanel()}${trial?.tour || ""}`,
    );
    const field = $("#practiceInput"),
      sample = $("#practiceSample"),
      echo = $("#practiceEcho");
    let start = null,
      done = false,
      composing = false,
      answer = "",
      painted = [],
      cursor,
      shown = 0;
    const focus = () => {
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    };
    const hands = mountPlacement({ exercise: true, focus, preview: (key = target[0]) => guide(key) });
    const elapsed = () => (start === null ? 0 : (performance.now() - start) / 1000);
    const getScore = () => {
      const result = score(answer, passage, Math.max(1, timed ? Math.min(limit, elapsed()) : elapsed()));
      const { typed, total, accuracy, speed } = result;
      return {
        ...result,
        id,
        wpm: Math.round(speed / 5),
        stars: lesson && typed === total ? [80, 90, 98].filter((n) => accuracy >= n).length : 0,
      };
    };
    function finish() {
      if (done || start === null) return;
      done = true;
      stop();
      modal.close();
      const r = getScore();
      const advice = practiceAdvice(chars(answer), target, r);
      // A welcome attempt belongs only to this screen, even on a shared computer.
      if (trial) return trial.finish(r, advice);
      if (r.typed) save(r);
      const next = id && id < lessons.length ? `#lesson-${id + 1}` : "#lessons";
      render(`<section class="sheet result stack"><img src="mascot.svg" alt=""><h1>${lesson ? (r.stars ? "Hoàn thành bài " + number(id) : "Kết quả bài " + number(id)) : "Kết quả luyện gõ"}</h1>
       ${lesson ? stars(r.stars) : ""}<p>Gõ đúng <b>${r.correct}/${r.typed}</b> ký tự đã nhập trong ${r.elapsed} giây.${lesson ? ` Bài có ${r.total} ký tự.` : ""}</p>
       <div class="metrics"><div><b>${r.wpm}</b>WPM</div><div><b>${r.speed}</b>Ký tự đúng/phút</div><div><b>${r.accuracy}%</b>Chính xác</div></div>
       <section class="coach"><h2>${icon("target")} ${esc(advice.topic)}</h2><p>${esc(advice.tip)}</p>
       <a id="suggestion" href="#lesson-${advice.lesson}">Ôn bài ${number(advice.lesson)} · ${esc(lessons[advice.lesson - 1][0])} ${icon("arrow")}</a></section>
       ${signedStudent ? `<small id="syncNotice" role="status">${esc(signedStudent.notice)}</small>` : `<a class="guest" href="#student">Đăng nhập để lưu các lượt sau theo mã HS</a>`}
       <div class="row wrap"><button class="light grow" id="retry">${icon("reset")}Luyện lại</button><a class="btn primary grow" href="${next}">${id && id < 30 ? "Bài tiếp theo" : "Hành trình"} ${icon("arrow")}</a></div>${signedStudent || demo ? '<a href="#progress">Xem tiến bộ</a>' : ""}${!id ? '<button id="free">Đổi bài và thời gian</button>' : ""}</section>`);
      $("#retry").onclick = () => exercise(id);
      if (id === advice.lesson)
        $("#suggestion").onclick = (e) => {
          e.preventDefault();
          exercise(id);
        };
      if (!id) $("#free").onclick = change;
    }
    function tick() {
      if (done || !field.isConnected) return;
      const t = elapsed();
      if (timed && t >= limit) return finish();
      const seconds = timed ? Math.ceil(limit - t) : Math.floor(t);
      $("#remaining").textContent = number(Math.floor(seconds / 60)) + ":" + number(seconds % 60);
      const r = getScore();
      $("#accuracy").textContent = (r.typed ? r.accuracy : 100) + "%";
      $("#speed").innerHTML = r.wpm + " <small>WPM</small>";
      $("#mistakes").textContent = r.typed - r.correct;
      $(".line div").style.width =
        Math.min(100, 100 * (timed ? t / limit : r.typed / target.length)) + "%";
    }
    function hint() {
      if (!field.isConnected) return;
      const active = document.activeElement === field;
      $("#prompt").textContent = !active
        ? "Nhấn vào văn bản để gõ"
        : start === null
          ? "Gõ để bắt đầu"
          : "Đúng " + getScore().correct + (timed ? "" : "/" + target.length) + " ký tự";
    }
    function scroll() {
      if (!cursor) return;
      sample.scrollTop = cursor.offsetTop - parseFloat(getComputedStyle(sample).lineHeight);
    }
    function paint() {
      // A selection event may arrive after the results have replaced the keyboard.
      if (done || !field.isConnected) return;
      const typed = chars(answer);
      const pos = Math.min(target.length, chars(field.value.slice(0, field.selectionStart)).length);
      // Render more lines on demand for long timed sessions.
      if (typed.length + 400 > shown && shown < target.length) {
        const end = Math.min(target.length, typed.length + 700);
        sample.insertAdjacentHTML(
          "beforeend",
          target
            .slice(shown, end)
            .map((c) => `<span>${c === "\n" ? "↵\n" : esc(c)}</span>`)
            .join(""),
        );
        shown = end;
      }
      cursor?.classList.remove("caret");
      for (let i = 0; i < Math.max(typed.length, painted.length) && i < shown; i++) {
        if (typed[i] !== painted[i])
          sample.children[i].className = i >= typed.length ? "" : typed[i] === target[i] ? "hit" : "miss";
      }
      painted = typed;
      cursor = sample.children[pos] || sample.lastElementChild;
      cursor.classList.add("caret");
      guide(target[pos] || target.at(-1));
      hands.update(start !== null);
      scroll();
      hint();
    }
    function update() {
      if (done || !field.isConnected) return;
      if (timed && elapsed() >= limit) return finish();
      answer = field.value.normalize("NFC");
      showTyped();
      if (start === null && answer) {
        start = performance.now();
        if (lesson && signedStudent?.tasks.some((task) => task.lesson === id)) {
          studyCall("begin_lesson", { token: signedStudent.study_token, lesson: id }).catch(() => {
            if (field.isConnected) toast("Chưa báo được trạng thái bắt đầu. Em vẫn có thể làm bài.");
          });
        }
        timer = setInterval(tick, 200);
        if (!lesson) $("#change").hidden = true;
      }
      $("#end").hidden = trial ? !answer : start === null;
      tick();
      paint();
      if (!composing && painted.length === target.length && painted.at(-1) === target.at(-1)) finish();
      else if (painted.length >= target.length && !composing)
        $("#prompt").textContent = "Sửa ký tự cuối hoặc bấm Kết thúc";
    }
    field.oninput = update;
    field.addEventListener("compositionstart", () => (composing = true));
    field.addEventListener("compositionend", () => {
      composing = false;
      update();
    });
    field.onpaste = field.ondrop = (e) => {
      e.preventDefault();
      toast("Hãy tự gõ từng ký tự để đo tốc độ.");
    };
    // Keep the native caret, selection and Vietnamese input method. Only draw error
    // highlights behind the text. The student's answer never leaves this exercise.
    function followInput() {
      echo.scrollTop = field.scrollTop;
      echo.scrollLeft = field.scrollLeft;
    }
    function showTyped() {
      const typed = chars(answer);
      const fragment = document.createDocumentFragment();
      let run = "";
      for (let i = 0; i < typed.length; i++) {
        const c = typed[i];
        if (c === target[i]) {
          run += c;
          continue;
        }
        if (run) {
          fragment.append(run);
          run = "";
        }
        const mark = document.createElement("mark");
        const begin = i;
        if (c === "\n") mark.className = "break-error";
        else while (i + 1 < typed.length && typed[i + 1] !== "\n" && typed[i + 1] !== target[i + 1]) i++;
        mark.textContent = typed.slice(begin, i + 1).join("");
        fragment.append(mark);
      }
      if (run) fragment.append(run);
      echo.replaceChildren(fragment);
      followInput();
    }
    field.onscroll = followInput;
    field.onkeydown = hands.press;
    sample.onclick = focus;
    field.onclick = paint;
    field.onselect = paint;
    field.onkeyup = (e) => {
      if (["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) paint();
    };
    field.onfocus = field.onblur = hint;
    function toggle() {
      $("#guide").hidden = !showKeys;
      $("#toggleKeys").setAttribute("aria-pressed", showKeys);
    }
    if (!trial) toggle();
    $("#toggleKeys").onclick = () => {
      hands.cancel();
      showKeys = !showKeys;
      toggle();
      focus();
    };
    $("#focusMode").onclick = () => {
      hands.cancel();
      const zen = document.body.classList.toggle("zen");
      $("#focusMode").setAttribute("aria-pressed", zen);
      $("#focusMode").title = zen ? "Thoát tập trung" : "Chế độ tập trung";
      window.scrollTo(0, 0);
      focus();
    };
    const restart = () => {
      stop();
      if (trial) return trial.restart();
      exercise(id);
    };
    function change() {
      offset = (offset + 1) % pool.length;
      restart();
    }
    if (trial) {
      $("#trialStart").hidden = true;
      $("#change").onclick = () => {
        stop();
        trial.switchMode();
      };
    } else if (timed) {
      $("#change").onclick = change;
      $("#language").value = language;
      $("#language").onchange = (e) => {
        language = e.target.value;
        offset = 0;
        restart();
      };
      document.querySelectorAll("[data-limit]").forEach(
        (b) =>
          (b.onclick = () => {
            limit = +b.dataset.limit;
            restart();
          }),
      );
    }
    $("#again").onclick = restart;
    $("#end").onclick = finish;
    if (!matchMedia("(pointer: coarse)").matches) focus();
    paint();
    tick();
    document.fonts.ready.then(() => {
      if (field.isConnected) scroll();
    });
    const resize = new ResizeObserver(() => {
      scroll();
      followInput();
    });
    resize.observe(field);
    resize.observe(sample);
    dispose = () => {
      field.onselect = null;
      resize.disconnect();
      hands.disconnect();
    };
  }
  let dispose = () => {};
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && document.body.classList.contains("zen")) $("#focusMode")?.click();
  });
  function open(page) {
    const id = Number(page.match(/^lesson-(\d+)$/)?.[1]);
    if (page === "lessons") return journey();
    if (page === "progress") return progress();
    exercise(lessons[id - 1] ? id : 0);
  }
  return { icons, open, stop, help, restore, preview: (trial) => exercise(0, trial) };
})();
