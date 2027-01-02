"use strict";
const live = (() => {
  let epoch = 0, timer, clock;
  const rules = "Mỗi câu tối đa 1.000 điểm theo phần gõ đúng và độ chính xác. Gõ đúng toàn câu được cộng tối đa 200 điểm theo thời gian còn lại.";
  const call = (host, op, data = {}) => request("/rest/v1/rpc/mb_live_" + (host ? "host" : "student"),
    {op, data:host ? data : {...data, token:signedStudent?.study_token}}, host);
  function stop() {
    epoch++;
    clearTimeout(timer);
    clearInterval(clock);
    if (document.fullscreenElement?.id === "liveBoard") document.exitFullscreen().catch(() => {});
  }
  async function host() {
    stop();
    const id = epoch, rooms = await call(true, "list");
    if (id !== epoch || !staffProfile) return;
    render(`<section class="stack live-menu">
      <div class="row wrap between"><h1>Thi trực tiếp</h1><button class="light" id="backStaff">Về quản lý</button></div>
      <section class="sheet stack">
        <h2>Cuộc đua gõ phím</h2>
        <p>Chiếu bảng điểm lên màn hình lớn. Học sinh đăng nhập, chọn <b>Thi trực tiếp</b> và nhập mã phòng. Khi đủ người, bắt đầu đếm ngược 5 giây.</p>
        <p class="muted">${rules}</p>
        <a class="guest" href="thi-truc-tiep.html" target="_blank" rel="noopener">Xem hướng dẫn tổ chức và cách chấm điểm ↗</a>
        <button class="primary" id="createLive">${icon("plus")}Tạo phòng trực tiếp</button>
      </section>${errBox}
      ${rooms.map(r => `<article class="sheet row between wrap">
        <div class="grow"><h2>${esc(r.title)}</h2><p>${stamp(r.created)} · ${r.finished ? "Đã kết thúc" : r.round_no ? "Câu "+r.round_no+"/"+r.rounds : "Chờ thí sinh"} · ${esc(r.code)}</p></div>
        <button class="light" data-live="${esc(r.code)}">${r.finished ? "Xem kết quả" : "Mở bảng chiếu"}</button></article>`).join("")}
    </section>`);
    $("#backStaff").onclick = () => dashboard().catch(showError);
    $("#createLive").onclick = create;
    app.querySelectorAll("[data-live]").forEach(b => b.onclick = () => board(true,b.dataset.live));
  }
  function create() {
    render(`<form class="card exam stack live-create">
      <h1>Tạo phòng thi trực tiếp</h1>
      <label>Tên cuộc thi<input name="title" maxlength="80" required value="Đường đua bàn phím"></label>
      <label>Số giây mỗi câu<input type="number" name="seconds" required min="15" max="300" value="90"></label>
      <label>Đề thi · Mỗi dòng một câu<textarea name="prompts" rows="7" required>Trên sân trường, những tán phượng xanh đung đưa trong gió.
Mỗi ngày luyện tập một chút, đôi tay sẽ dần quen với từng phím chữ.
Khi gõ văn bản tiếng Việt, em hãy chú ý dấu thanh, khoảng cách và dấu câu.</textarea></label>
      <p class="muted">Từ 1 đến 10 câu, tối đa 600 ký tự mỗi câu. Mỗi phòng nhận tối đa 200 số báo danh.</p>
      ${errBox}<div class="row wrap"><button class="light" id="backLive" type="button">Quay lại</button>
      <button class="primary grow" type="submit">Mở phòng chờ ${icon("arrow")}</button></div></form>`);
    $("#backLive").onclick = () => host().catch(showError);
    bindForm(async f => {
      const prompts = f.elements.prompts.value.normalize("NFC").split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
      const {code} = await call(true,"create",{title:val(f,"title"),seconds:Number(val(f,"seconds")),prompts});
      if (f.isConnected) board(true,code);
    });
  }
  function join() {
    render(`<form class="card center stack live-create">
      <div class="row"><span class="badge">${icon("cup")}</span><h1>Thi trực tiếp</h1></div>
      <p>Nhập mã 7 ký tự trên màn hình của thầy cô để nhận số báo danh.</p>
      ${field("Mã phòng trực tiếp","room","card","Mã phòng 7 ký tự",7)}
      ${errBox}<button type="submit" class="primary">Vào phòng ${icon("arrow")}</button>
      <small>${rules}</small><a class="guest" href="#student">Về góc học sinh</a></form>`);
    uppercaseFields("[name=room]");
    bindForm(async f => {
      const code = val(f,"room").toUpperCase();
      if (!/^[A-F0-9]{7}$/.test(code)) throw Error("Hãy kiểm tra mã phòng 7 ký tự.");
      const state = await call(false,"join",{code});
      if (f.isConnected) board(false,code,state);
    });
  }
  const seat = n => String(n).padStart(3,"0");
  function scoreTable(s) {
    const ends = ["review","finished"].includes(s.state);
    return `<table><thead><tr><th>Hạng</th><th>SBD</th><th>Thí sinh</th><th>Thời gian</th><th>Đúng</th><th>Câu này</th><th>Tổng</th></tr></thead>
      <tbody>${s.rows.map(row => `<tr><td>${s.round ? row.place : "–"}</td><td>${seat(row.seat)}</td>
        <td>${esc(row.nickname)}</td><td>${row.done ? (row.ms/1000).toFixed(1)+"s" : "–"}</td>
        <td>${row.accuracy == null ? "–" : row.accuracy+"%"}</td>
        <td>${row.done || ends ? row.points || 0 : s.state==="typing" ? "Đang gõ" : "Sẵn sàng"}</td>
        <td><b>${row.total.toLocaleString("vi")}</b></td></tr>`).join("")}</tbody></table>`;
  }
  function board(isHost,code,initial) {
    stop();
    const id=epoch;
    let round=-1, state, deadline, pending=false, action="", lastSent="", key="", dirty=false;
    render(`<section id="liveBoard" class="${isHost ? "projector" : "racer"}">
      <div class="row wrap between"><div class="grow"><p class="live-tag" id="liveTag"></p><h1 id="liveTitle">Đang vào phòng…</h1></div>
        ${isHost ? '<button id="expand" class="light">Toàn màn hình</button>' : ""}
        <button id="leaveBoard" class="light">${isHost ? "Về danh sách" : "Rời phòng"}</button></div>
      <div class="race-question"><div id="raceClock"></div><div class="grow">
        <h2 id="livePhase"></h2><p id="livePrompt"></p></div></div>
      <div id="raceInput" hidden><textarea rows="4" spellcheck="false" autocorrect="off" autocomplete="off" autocapitalize="off" aria-label="Bài gõ trực tiếp" id="liveText" placeholder="Gõ lại câu trên…"></textarea>
        <div class="row wrap between"><span id="liveStats"></span><button id="sendRace" class="primary">Nộp câu</button></div></div>
      <p id="liveAlert" role="alert"></p>
      <div class="row wrap between"><h2 id="liveCaption"></h2><div id="raceActions" class="row wrap"></div></div>
      <div id="scoreTable"></div>
      <div id="liveFoot"></div>
    </section>`);
    const panel=$("#liveBoard"), box=$("#liveText"), submit=$("#sendRace"), alert=$("#liveAlert");
    const active=()=>id===epoch && panel.isConnected;
    $("#leaveBoard").onclick=()=> isHost ? host().catch(showError) : location.hash="student";
    if (isHost) $("#expand").onclick=async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await panel.requestFullscreen();
      } catch { alert.textContent="Trình duyệt không hỗ trợ toàn màn hình. Có thể dùng phím F11."; }
    };
    panel.onfullscreenchange=()=>{ if(active() && isHost) $("#expand").textContent=document.fullscreenElement?"Thu nhỏ":"Toàn màn hình"; };
    const updateClock=()=>{
      if (!active() || !state) return;
      const left=Math.max(0, deadline-performance.now());
      const clock=$("#raceClock");
      clock.textContent=state==="lobby" ? "SBD" : state==="finished" ? "★" : state==="review" ? "✓" : Math.ceil(left/1000);
      if (state==="lobby") clock.textContent=isHost?String(currentCount):seat(initial.seat);
      clock.style.setProperty("--time", (state==="typing"?Math.min(1,left/(duration*1000)):1)*360+"deg");
      if (!left && state==="typing") box.disabled=submit.disabled=true;
    };
    let duration=0, currentCount=0, prompt="";
    const edit=()=>{
      const typed=Array.from(box.value.normalize("NFC")), sample=Array.from(prompt);
      const correct=typed.filter((c,i)=>sample[i]===c).length;
      $("#liveStats").textContent=`${correct}/${sample.length} ký tự đúng · ${typed.length-correct} lỗi`;
      $("#livePrompt").innerHTML=sample.map((c,i)=>i>=typed.length ? esc(c) :
        `<span class="${typed[i]===c?"hit":"missed"}">${esc(c)}</span>`).join("");
    };
    box.oninput=event=>{
      dirty=true;
      edit();
      if (!event.isComposing && box.value.normalize("NFC")===prompt) queue("submit");
    };
    box.onpaste=box.ondrop=e=>e.preventDefault();
    submit.onclick=()=>{if(box.value && !box.disabled) queue("submit");};
    function draw(s) {
      if (!active()) return;
      const me=s.rows[0], finished=s.state==="finished", review=s.state==="review", lobby=s.state==="lobby";
      const change=round!==s.round || state!==s.state;
      if(round!==s.round) action="";
      round=s.round; currentCount=s.count; state=s.state; duration=s.seconds; prompt=s.prompt||"";
      deadline=performance.now()+(state==="countdown"? -s.elapsed : duration*1000-s.elapsed);
      $("#liveTitle").textContent=s.title;
      $("#liveTag").textContent=`MỰC BAY  /  PHÒNG ${code}  ·  ${isHost ? s.count+" thí sinh" : "SBD "+seat(s.seat)}`;
      $("#livePhase").textContent=finished?"Kết quả chung cuộc":lobby?"Chờ thí sinh":
        `Câu ${round}/${s.rounds} · ${state==="countdown"?"Chuẩn bị":review?"Đã chốt điểm":"Gõ theo mẫu"}`;
      if (change) {
        if (finished) clearInterval(clock);
        $("#livePrompt").textContent=lobby ? (isHost?`Nhập mã phòng ${code}`:"Chờ thầy cô bắt đầu. Hãy giữ trang này mở.") :
          finished ? (isHost ? s.rows.filter(r=>r.place===1).map(r=>"SBD "+seat(r.seat)+" · "+r.nickname).join("  /  ") || "Phòng đã đóng" : `Hạng ${me.place}/${s.count} · ${me.total} điểm`) :
          prompt || "Đặt tay lên bàn phím…";
        if(state==="typing" && !isHost && !me.done) {
          box.value=lastSent=""; dirty=false; box.disabled=submit.disabled=false;
          $("#raceInput").hidden=false; edit(); box.focus();
        }
      }
      $("#raceInput").hidden=isHost || state!=="typing" || me?.done;
      $("#liveCaption").textContent=isHost ? (lobby?"Danh sách dự thi":finished?"Bảng tổng sắp":"Xếp hạng trực tiếp") :
        lobby?`${s.count} thí sinh đã vào phòng`:`Hạng ${me.place}/${s.count} · Tổng ${me.total} điểm`;
      const table=$("#scoreTable");
      if (isHost) {
        const markup=s.count?scoreTable(s):"<p>Chưa có thí sinh. Học sinh chọn Thi trực tiếp trong tài khoản rồi nhập mã phòng.</p>";
        if (markup!==key) {table.innerHTML=key=markup;}
        const actions=$("#raceActions");
        const html=(review||lobby) ? `${s.round<s.rounds ? `<button id="liveNext" class="primary" ${s.count?"":"disabled"}>${lobby?"Bắt đầu":"Câu tiếp theo"}</button>` : ""}
          <button class="light" id="liveFinish">${lobby?"Đóng phòng":"Kết thúc thi"}</button>`:"";
        if (actions.dataset.buttons!==html) {
          actions.innerHTML=actions.dataset.buttons=html;
          if ($("#liveNext")) $("#liveNext").onclick=()=>queue("next");
          if ($("#liveFinish")) $("#liveFinish").onclick=()=>{
            if(confirm("Chốt bảng điểm và đóng phòng thi này?")) queue("finish");
          };
        }
      } else table.textContent=lobby?rules:`Câu này · ${me.points||0} điểm · ${me.accuracy??0}% đúng${me.done?" · Đã nộp":""}`;
      $("#liveFoot").textContent=finished?"Xếp theo tổng điểm, sau đó theo số ký tự đúng. Bằng cả hai tiêu chí thì đồng hạng.":
        isHost ? `${s.rounds} câu · ${duration} giây mỗi câu · Điểm tạm tính tự cập nhật` :
        "Gõ đúng hết câu sẽ tự nộp. Khi hết giờ, hệ thống chấm phần gõ gần nhất máy chủ đã nhận.";
      updateClock();
    }
    function queue(op) {
      if (!active() || action) return;
      action=op;
      if (op==="submit") box.disabled=submit.disabled=true;
      if (!pending) poll();
    }
    async function poll() {
      if (!active() || pending) return;
      clearTimeout(timer); pending=true;
      const text=box.value.normalize("NFC");
      const op=action || (!isHost && state==="typing" && dirty && text!==lastSent ? "type":"view");
      const data={code,round};
      if (op==="type" || op==="submit") data.answer=text;
      let delay=1800;
      try {
        let result=await call(isHost,op,data);
        if (!active()) return;
        if (op==="next"||op==="finish") result=await call(true,"view",{code});
        if (!active()) return;
        if (data.answer!==undefined) lastSent=text;
        alert.textContent="";
        draw(result);
        if (state==="countdown" || state==="typing") delay=Math.min(delay,Math.max(100,deadline-performance.now()+30));
        if (state==="typing" && !isHost && deadline-performance.now()<3000) delay=Math.min(delay,400);
      } catch (err) {
        if (!active()) return;
        alert.textContent=err.message;
        if(op==="submit") box.disabled=submit.disabled=false;
        delay=3200;
      } finally {
        pending=false;
        if(action===op) action="";
        if(active() && state!=="finished") timer=setTimeout(poll,action?0:delay);
      }
    }
    if(initial) draw(initial);
    if(state!=="finished") {clock=setInterval(updateClock,200);poll();}
  }
  return {host,join,stop};
})();
