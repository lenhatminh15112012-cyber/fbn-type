"use strict";
const arena = (() => {
  let generation = 0,
    poll;
  function stop() {
    clearTimeout(poll);
    generation++;
  }
  const call = (admin, op, data = {}) =>
    admin
      ? request("/rest/v1/rpc/mb_cup_admin", { op, data }, true)
      : rpc("arena", { op, data: { ...data, token: signedStudent?.arena_token } });
  const badge = (s) => `<span class="pill">${s}</span>`;
  const stageName = (c) => (c.finished ? "Đã kết thúc" : c.stage === 2 ? "Chung kết" : "Vòng bảng");
  const group = (n) => "Bảng " + String.fromCharCode(64 + n);
  const rules = `<p><b>Mỗi cặp gặp nhau một lần.</b> Hai bạn nhận cùng văn bản và thời lượng. Mỗi người bấm bắt đầu riêng, có thể gõ cùng lúc hoặc lần lượt. Đồng hồ chạy ngay khi mở đề.</p>
 <p>Gõ đúng nhiều ký tự hơn sẽ thắng. Nếu bằng nhau, ưu tiên ít lỗi rồi thời gian ngắn hơn. Chấm đúng và sai theo từng vị trí đã gõ sau khi sửa. Bài trống hoặc bỏ lượt tính thua. Nếu cả hai bỏ lượt thì đều nhận 0 điểm.</p>
 <p>Thắng 3 điểm, hòa 1, thua 0. Nhất mỗi bảng vào vòng chung kết vòng tròn, tính điểm lại từ 0. Nếu chỉ có một bảng thì kết quả bảng quyết định giải.</p>
 <p>Khi bằng điểm, xét tổng đúng nhiều hơn, sai ít hơn, tổng thời gian ngắn hơn, cuối cùng là số thứ tự bốc thăm nhỏ hơn. Cần nộp ít nhất một lượt có nội dung để được đi tiếp.</p>`;
  function help() {
    popup("Thể lệ thi đấu", rules);
  }
  const banner = (title, sub) =>
    `<div class="cupHero row"><div class="grow"><b>${icon("cup")} THI ĐẤU</b><h1>${esc(title)}</h1><p>${esc(sub)}</p></div><img src="mascot.svg" alt=""></div>`;
  const hero = () => banner("Đấu trường Mực Bay", "Chia bảng · Đấu vòng tròn · Chung kết");
  const points = `<div class="scoring"><span>Thắng <b>+3</b></span><span>Hòa <b>+1</b></span><span>Thua <b>0</b></span></div>`;
  const frame = (body) => render(`<section class="arena stack">${body}</section>`);
  const deleteButton = (c, admin) => admin && c.finished
    ? `<button class="light deleteCup" data-delete-cup="${c.id}" aria-label="Xóa giải ${esc(c.title)}">
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>Xóa giải</button>`
    : "";
  function confirmDelete(c, button) {
    if (!c?.finished || !access || !adminView) return;
    const run = generation, session = access;
    popup(
      "Xóa giải đã kết thúc?",
      `<p><strong>${esc(c.title)}</strong><br><small>${c.total ?? c.players.length} học sinh · Tạo lúc ${stamp(c.created)}</small></p>
       <p>Toàn bộ lịch đấu, kết quả từng trận và bảng xếp hạng của giải này sẽ bị xóa vĩnh viễn.</p>
       <p>Tài khoản và tiến độ luyện gõ của học sinh vẫn được giữ.</p>`,
      "Xóa vĩnh viễn",
      async () => {
        if (generation !== run || access !== session || !button.isConnected || button.disabled) return;
        button.disabled = true;
        try {
          await call(true, "delete", { id: c.id });
          if (generation !== run || access !== session || !button.isConnected) return;
          open(true);
          toast("Đã xóa giải " + c.title + ".");
        } catch (e) {
          if (button.isConnected) showError(e);
        } finally {
          button.disabled = false;
        }
      },
    );
    $("#accept").classList.add("confirmDeleteCup");
    $("#cancel").textContent = "Hủy";
    $("#cancel").focus();
  }
  function logout() {
    if (signedStudent?.arena_token) call(false, "logout").catch(() => {});
    const s = signedStudent;
    if (s?.study_token)
      Promise.resolve(s.pending)
        .then(() => studyCall("logout", { token: s.study_token }))
        .catch(() => {});
    signedStudent = null;
  }
  function open(admin = false) {
    stop();
    if (!admin && signedStudent && !signedStudent.arena_token) return verifyStudent(() => open());
    if (!admin && !signedStudent) {
      frame(
        hero() +
          `<div class="sheet join stack"><h2>Vào giải của lớp</h2>
     <p>Đăng nhập bằng họ tên, lớp và mã FBN để xem giải của em.</p>
     ${points}<div class="row wrap"><a class="btn primary grow" href="#student">Đăng nhập học sinh ${icon("arrow")}</a><button id="rules" class="light">Thể lệ</button></div></div>`,
      );
      $("#rules").onclick = help;
      return;
    }
    frame(
      hero() +
        `<div class="row wrap cupListControls"><h2 class="grow">${admin ? "Quản lý giải đấu" : "Giải của em"}</h2>
   <button class="light" id="rules">Thể lệ</button><button class="light" id="reloadCups">${icon("reset")}Làm mới</button>
   ${admin ? `<button id="toAdmin" class="light">Phần thi</button><button class="primary" id="newCup">${icon("plus")}Tạo giải</button>` : ""}</div>${errBox}<div id="cups" class="stack">Đang tải giải đấu…</div>`,
    );
    $("#rules").onclick = help;
    $("#reloadCups").onclick = () => open(admin);
    const root = $("#cups");
    if (admin) {
      $("#toAdmin").onclick = () => dashboard().catch(showError);
      $("#newCup").onclick = async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          const list = await rosterRequest();
          if (root.isConnected) editor(list.filter((s) => s.active));
        } catch (e) {
          if (root.isConnected) showError(e);
        } finally {
          btn.disabled = false;
        }
      };
    }
    call(admin, "list")
      .then((list) => {
        if (!root.isConnected) return;
        root.innerHTML =
          list
            .map(
              (
                c,
              ) => `<div class="sheet cupCard row wrap"><div class="grow">${badge(stageName(c))}<h3>${esc(c.title)}</h3>
    <p>${c.total} học sinh · ${c.pools} bảng · ${c.seconds} giây/lượt</p>
    ${admin && c.finished ? `<small>Tạo lúc ${stamp(c.created)}</small>` : ""}</div>
    <div class="row wrap cupActions"><button class="light" data-cup="${c.id}">${c.finished ? "Xem xếp hạng" : "Vào giải"} ${icon("arrow")}</button>
    ${deleteButton(c, admin)}</div></div>`,
            )
            .join("") ||
          `<div class="sheet join stack">${points}<h3>${admin ? "Tạo giải đấu đầu tiên" : "Chưa có giải nào của em"}</h3>
    <p>${admin ? "Chọn học sinh trong danh sách lớp, số bảng và văn bản để bắt đầu." : "Khi giáo viên thêm em vào giải, bấm Làm mới để xem bảng đấu."}</p></div>`;
        root.onclick = (e) => {
          const remove = e.target.closest("[data-delete-cup]");
          if (admin && remove) return confirmDelete(list.find(c => c.id === remove.dataset.deleteCup), remove);
          const b = e.target.closest("[data-cup]");
          if (b) view(b.dataset.cup, admin);
        };
      })
      .catch((e) => {
        if (root.isConnected) root.textContent = e.message;
      });
  }
  function editor(students) {
    stop();
    if (students.length < 2) {
      if (staffProfile?.portal === "teacher") {
        frame(`<div class="sheet join stack"><h2>Chưa đủ học sinh</h2><p>Cần ít nhất hai học sinh đã kết nối để chia bảng.</p>
          ${teacherCodeCard()}<button id="cancelCup" class="light">Quay lại</button></div>`);
        $("#cancelCup").onclick = () => open(true);
        $("#copyTeacherCode").onclick = copyTeacherCode;
        return;
      }
      frame(`<div class="sheet join stack"><h2>Chưa đủ học sinh</h2><p>Hãy thêm ít nhất hai học sinh đang hoạt động trong danh sách lớp.</p>
     <button id="rosterFromCup" class="primary">Quản lý học sinh</button><button id="cancelCup" class="light">Quay lại</button>${errBox}</div>`);
      $("#rosterFromCup").onclick = (e) => loadRoster(e.currentTarget);
      $("#cancelCup").onclick = () => open(true);
      return;
    }
    const grades = [...new Set(students.map((s) => s.class_name))];
    frame(`<form class="sheet stack cupForm"><h1>Tạo giải đấu</h1>
   <label>Tên giải<input name="title" required maxlength="100" placeholder="Ví dụ Cúp gõ nhanh khối 6"></label>
   <div class="split"><label>Thời gian mỗi lượt (giây)<input name="seconds" type="number" min="30" max="600" required value="60"></label>
   <label>Số bảng<input name="pools" type="number" required min="1" max="12" value="${Math.min(12, Math.ceil(students.length / 5))}"></label></div>
   <label>Nội dung thi đấu<select id="source"><option value="mix">Luân phiên 6 đoạn văn tiếng Việt</option><option value="custom">Tự nhập một văn bản</option>
   ${lessons.map(([t], i) => `<option value="${i}">Bài ${i + 1} · ${esc(t)}</option>`).join("")}</select></label>
   <label id="customLabel" hidden>Văn bản dùng cho mọi trận<textarea name="passage" rows="5" maxlength="5000"></textarea></label>
   <div class="row wrap"><label class="grow">Chọn lớp<select id="cupClass"><option value="">Tất cả lớp</option>${grades.map((g) => `<option>${esc(g)}</option>`).join("")}</select></label>
   <button type="button" id="selectAll" class="light">Chọn cả lớp</button><button type="button" id="unselect" class="light">Bỏ chọn</button></div>
   <div id="pickPlayers">${students.map((s, i) => `<label><input type="checkbox" value="${i}"><span>${esc(s.fullname)}<small>${esc(s.student)} · ${esc(s.class_name)}</small></span></label>`).join("")}</div>
   <p id="size" class="note"></p><small>Hệ thống bốc thăm chia đều, từ 2 đến 12 em mỗi bảng. Tối đa 96 em và 12 bảng. Giải mở ngay sau khi tạo.</small>
   ${errBox}<div class="row"><button class="light" type="button" id="cancelCup">Hủy</button><button type="submit" class="primary grow">Chia bảng và mở giải</button></div></form>`);
    const f = $(".cupForm"),
      boxes = [...document.querySelectorAll("#pickPlayers input")],
      source = $("#source");
    const picked = () => boxes.filter((b) => b.checked).map((b) => students[b.value].student);
    const size = () => {
      const n = picked().length,
        k = Number(f.elements.pools.value);
      $("#size").textContent =
        `Đã chọn ${n} học sinh · ${k} bảng` +
        (n >= 2 && k > 0 ? ` · ${Math.floor(n / k)}${n % k ? "–" + Math.ceil(n / k) : ""} em/bảng` : "");
    };
    $("#cupClass").onchange = (e) =>
      boxes.forEach(
        (b) =>
          (b.parentElement.hidden = !!e.target.value && students[b.value].class_name !== e.target.value),
      );
    function select(all) {
      boxes.forEach((b) => {
        if (!b.parentElement.hidden) b.checked = all;
      });
      size();
    }
    $("#selectAll").onclick = () => select(true);
    $("#unselect").onclick = () => select(false);
    $("#pickPlayers").onchange = f.elements.pools.oninput = size;
    size();
    source.onchange = () => {
      $("#customLabel").hidden = source.value === "mix";
      f.elements.passage.required = source.value !== "mix";
      f.elements.passage.value = lessons[source.value]?.[3] || "";
    };
    $("#cancelCup").onclick = () => open(true);
    bindForm(async (form) => {
      const students = picked(),
        pools = +val(form, "pools"),
        title = val(form, "title");
      if (!title) throw Error("Hãy nhập tên giải.");
      if (students.length > 96 || students.length < 2 * pools || students.length > 12 * pools)
        throw Error("Điều chỉnh số bảng để mỗi bảng có 2–12 em, tối đa 96 em.");
      const passages =
        source.value === "mix"
          ? [16, 17, 18, 20, 26, 28].map((n) => lessons[n - 1][3])
          : [form.elements.passage.value.trim().normalize("NFC")];
      const c = await call(true, "create", {
        title,
        pools,
        students,
        seconds: +val(form, "seconds"),
        passages,
      });
      if (form.isConnected) view(c.id, true);
    });
  }
  function view(id, admin) {
    stop();
    const run = generation;
    let previous = "",
      revision,
      busy = false;
    frame(`<p>Đang tải bảng đấu…</p><button id="backCup" class="light">Danh sách giải</button>${errBox}`);
    $("#backCup").onclick = () => open(admin);
    async function refresh(manual = false) {
      if (generation !== run || busy) return;
      busy = true;
      clearTimeout(poll);
      try {
        const c = await call(admin, "view", { id, revision: manual ? undefined : revision });
        if (generation !== run) return;
        const state = JSON.stringify(c);
        if ($(".error")) $(".error").textContent = "";
        if (!c.unchanged && state !== previous && !modal.open) {
          revision = c.revision;
          const y = window.scrollY;
          draw(c, admin, refresh);
          if (previous) window.scrollTo(0, y);
          previous = state;
        }
        if (c.finished && previous === state) return;
      } catch (e) {
        if (generation === run) showError(e);
      }
      busy = false;
      if (generation === run) poll = setTimeout(refresh, 15000);
    }
    refresh();
  }
  const accuracy = (r) =>
    r.hits + r.mistakes ? ((100 * r.hits) / (r.hits + r.mistakes)).toFixed(1) + "%" : "—";
  function draw(c, admin, refresh) {
    const players = new Map(c.players.map((p) => [p.seed, p]));
    const name = (i) =>
      esc(players.get(i).name) +
      (c.me === i ? " (em)" : "") +
      (admin ? `<small>${esc(players.get(i).student)} · ${esc(players.get(i).class_name)}</small>` : "");
    const turns = c.turns.filter((t) => t.stage === c.stage);
    const remaining = turns.filter((t) => t.hits === null).length;
    const poolRows = c.stats.filter((r) => r.stage === 1);
    const finalRows = c.stats.filter((r) => r.stage === 2);
    const ranking = [...poolRows].sort(
      (a, b) =>
        Number(b.valid > 0) - Number(a.valid > 0) ||
        a.pos - b.pos ||
        b.pts / b.played - a.pts / a.played ||
        b.hits - a.hits ||
        a.mistakes - b.mistakes ||
        a.ms - b.ms ||
        a.player - b.player,
    );
    const full = [
      ...finalRows,
      ...ranking.filter((r) => !finalRows.some((f) => f.player === r.player)),
    ].map((r, i) => {
      const g = poolRows.find((x) => x.player === r.player);
      return {
        ...r,
        pos: i + 1,
        hits: g.hits + (r.stage === 2 ? r.hits : 0),
        mistakes: g.mistakes + (r.stage === 2 ? r.mistakes : 0),
        round: r.stage === 2 ? "Chung kết" : group(g.pool),
      };
    });
    const leading = full[0];
    function table(rows, overall = false) {
      return `<div class="table"><table><thead><tr><th>Hạng</th><th>Học sinh</th>${overall ? "<th>Vòng</th>" : "<th>Trận</th><th>Thắng</th><th>Hòa</th><th>Thua</th>"}<th>Điểm</th><th>Đúng</th><th>Sai</th><th>Chính xác</th></tr></thead>
    <tbody>${rows
      .map(
        (r) => `<tr class="${c.me === r.player ? "mine" : ""}"><td>${r.pos}</td><td>${name(r.player)}</td>
    ${overall ? `<td>${r.round}</td>` : `<td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.played - r.wins - r.draws}</td>`}
    <td><b>${r.pts}</b></td><td class="hits">${r.hits}</td><td class="errors">${r.mistakes}</td><td>${accuracy(r)}</td></tr>`,
      )
      .join("")}</tbody></table></div>`;
    }
    const mine = turns.filter((t) => t.player === c.me),
      active = mine.find((t) => t.started && t.hits === null);
    const record = (t) =>
      t.absent
        ? "Bỏ lượt"
        : t.hits === null
          ? t.started
            ? "Đang gõ"
            : "Chưa gõ"
          : `${t.hits} đúng · ${t.mistakes} sai · ${(t.ms / 1000).toFixed(2)}s`;
    const versus = (t) =>
      c.turns.find((x) => x.stage === t.stage && x.opponent === t.player && x.player === t.opponent);
    const outcome = (t) =>
      t.pts === null
        ? "Chờ kết quả"
        : t.pts === 3
          ? "Thắng +3"
          : t.pts === 1
            ? "Hòa +1"
            : t.absent
              ? "Bỏ lượt"
              : "Thua +0";
    const schedule = c.turns
      .filter((t) => t.player < t.opponent)
      .sort((a, b) => b.stage - a.stage || players.get(a.player).pool - players.get(b.player).pool);
    frame(`<div class="row wrap controls"><button class="light" id="backCup">Danh sách giải</button><span class="grow"></span><button class="light" id="rules">Thể lệ</button>
  ${!c.finished ? `<button class="light" id="reloadCup">${icon("reset")}Làm mới</button>${admin ? '<button id="closeStage" class="light">Chốt vòng</button>' : ""}` : deleteButton(c, admin)}</div>
  ${banner(c.title, `${stageName(c)} · ${c.players.length} học sinh · ${c.seconds} giây/lượt`)}${errBox}
  ${
    c.finished
      ? `<div class="sheet cupCard stack" id="overall"><h2>Bảng xếp hạng chung cuộc</h2>
    ${leading.valid ? `<div class="champion row">${icon("cup")} Vô địch · ${name(leading.player)}</div>` : "<p>Không có bài hợp lệ ở vòng quyết định.</p>"}
    ${table(full, true)}<small>Điểm của vòng cuối mỗi em tham gia. Đúng, sai và độ chính xác tính trên ký tự đã gõ trong toàn giải. Sau các em vào chung kết, xếp theo hạng trong bảng rồi điểm trung bình mỗi trận.</small></div>`
      : `<div class="row wrap between">${points}<small>Đã nộp hoặc bỏ lượt ${turns.length - remaining}/${turns.length} · Tự cập nhật sau 15 giây</small></div>
    ${admin ? "" : `<div class="sheet cupCard stack"><h2>Trận của em</h2>${mine.map((t) => `<div class="pair row wrap"><div class="grow"><b>Gặp ${name(t.opponent)}</b><p>${record(t)}</p><small>Đối thủ · ${record(versus(t))}</small></div>${t.hits === null ? `<button class="primary" data-play="${t.opponent}" ${active && active !== t ? "disabled" : ""}>${t.started ? "Tiếp tục" : "Bắt đầu"}</button>` : badge(outcome(t))}</div>`).join("") || "<p>Em đã hoàn thành vòng bảng. Hãy theo dõi vòng chung kết.</p>"}</div>`}`
  }
  ${finalRows.length ? `<div class="sheet cupCard stack"><h2>Vòng chung kết</h2>${table(finalRows)}</div>` : ""}
  ${Array.from({ length: c.pools }, (_, i) => {
    const rows = poolRows.filter((r) => r.pool === i + 1);
    return `<div class="sheet cupCard stack"><div class="row wrap between"><h2>${group(i + 1)}</h2>${c.stage === 2 && rows[0].valid ? badge("Vào chung kết · " + name(rows[0].player)) : ""}</div>${table(rows)}</div>`;
  }).join("")}
  <div class="sheet cupCard stack"><h2>Lịch đấu và kết quả từng cặp</h2><div class="table"><table><thead><tr><th>Vòng</th><th>Học sinh</th><th>Kết quả</th><th>Học sinh</th><th>Kết quả</th><th>Điểm</th></tr></thead>
  <tbody>${schedule
    .map((a) => {
      const b = versus(a);
      return `<tr class="${[a.player, b.player].includes(c.me) ? "mine" : ""}"><td>${a.stage === 2 ? "Chung kết" : group(players.get(a.player).pool)}</td><td>${name(a.player)}</td><td>${record(a)}</td><td>${name(b.player)}</td><td>${record(b)}</td><td>${a.pts === null ? "—" : a.pts + " : " + b.pts}</td></tr>`;
    })
    .join("")}</tbody></table></div></div>`);
    $("#backCup").onclick = () => open(admin);
    $("#rules").onclick = help;
    const remove = $(".controls [data-delete-cup]");
    if (remove) remove.onclick = () => confirmDelete(c, remove);
    if ($("#reloadCup")) $("#reloadCup").onclick = refresh;
    if ($("#closeStage"))
      $("#closeStage").onclick = () =>
        popup(
          "Chốt " + stageName(c).toLowerCase() + "?",
          `<p>Còn ${remaining} lượt chưa nộp. Các lượt chưa bắt đầu sẽ tính là bỏ lượt. Không thể hoàn tác sau khi chốt.</p>`,
          "Chốt vòng",
          async () => {
            await call(true, "close", { id: c.id, stage: c.stage });
            view(c.id, true);
          },
        );
    document.querySelectorAll("[data-play]").forEach((btn) => {
      const opponent = +btn.dataset.play;
      btn.onclick = () =>
        popup(
          "Đấu với " + players.get(opponent).name,
          `<p>Thời gian mỗi lượt là ${c.seconds} giây. Nếu mở lại, đồng hồ vẫn chạy từ lần đầu. Bài trống tính là bỏ lượt.</p>`,
          "Vào trận",
          () => play(c, opponent, players.get(opponent).name),
        );
    });
  }
  async function play(c, opponent, label) {
    const params = { id: c.id, stage: c.stage, opponent };
    stop();
    running = true;
    $("header").hidden = true;
    document.querySelectorAll("[data-play],.controls button").forEach((b) => (b.disabled = true));
    const start = performance.now();
    try {
      const game = await call(false, "start", params);
      person = { fullname: signedStudent.fullname, class_name: signedStudent.class_name };
      typeExam({ ...game, title: "Gặp " + label }, start, {
        submit: (answer) => call(false, "submit", { ...params, answer }),
        done: (r) => {
          person = {};
          view(c.id, false);
          toast(r.absent ? "Bỏ lượt" : `Đã nộp · ${r.hits} đúng · ${r.mistakes} sai`);
        },
        exit: () => view(c.id, false),
      });
    } catch (e) {
      running = false;
      view(c.id, false);
      toast(e.message);
    }
  }
  return { open, stop, help, logout };
})();
