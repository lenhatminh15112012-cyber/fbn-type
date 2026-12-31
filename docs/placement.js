"use strict";

// A short, untimed home-row drill. Only the field in this panel accepts trial keys.
function mountPlacement(expanded, focusExercise, previewKey) {
  const root = $("#placement");
  if (!root) return;
  const row = "asdfghjkl;";
  const names = ["Út", "Áp út", "Giữa", "Trỏ", "Trỏ", "Giữa", "Áp út", "Út"];
  const positions = [0, 1, 2, 3, null, null, 4, 5, 6, 7];
  const order = "fjdksla; ";
  const glyph = (key) => (key === " " ? "phím cách" : key === ";" ? "phím chấm phẩy" : key.toUpperCase());
  const finger = (i) =>
    i === 8 ? "Ngón cái" : "Ngón " + names[i].toLowerCase() + (i < 4 ? " trái" : " phải");
  const labels = positions
    .map((i, j) => {
      const letter = row[j].toUpperCase();
      const anchor = letter === "F" || letter === "J";
      return `<g class="seat" transform="translate(${31 + 62 * j} 0)" ${i === null ? "" : `data-finger="${i}"`}>
      <text class="digitName" y="21">${i === null ? "" : names[i]}</text>
      <rect class="keyBase" x="-26" y="34" width="52" height="52" rx="11"/>
      <rect class="keyFace" x="-26" y="30" width="52" height="52" rx="11"/>
      <text class="keyLetter" y="62">${letter}</text>
      ${anchor ? '<rect class="ridge" x="-11" y="68" width="22" height="4" rx="2"/>' : ""}
    </g>`;
    })
    .join("");
  // The thumbs point inward. Mirror the outline, but keep the finger assignments distinct.
  function hand(right) {
    return `<g transform="${right ? "translate(620 0) scale(-1 1)" : ""}" stroke="#293b62" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
      <path fill="#ffdbb7" d="M97 239 C93 215 70 209 58 175 L21 104 C12 84 36 74 48 93 L81 139 Q88 149 85 131 L76 96 C71 73 101 68 108 90 L121 131 Q125 142 127 130 L137 88 C142 65 173 70 171 94 L166 133 Q165 141 172 133 L201 90 C215 68 244 84 231 108 L209 158 Q205 169 217 163 L253 138 C274 124 293 151 275 168 L234 206 Q218 220 204 242Z"/>
      <path fill="#f9bd92" stroke="none" d="M71 177 Q105 225 193 210 Q170 224 151 234 L97 235 Q91 214 71 177Z"/>
      <path fill="none" stroke="#d5906a" stroke-width="2.6" d="M64 135l-7 4m41-22 8-2m40 3 9 1m48 7 8 4m6 35q-17 4-23 18"/>
      <rect x="85" y="226" width="128" height="31" rx="11" fill="${right ? "#a889f5" : "#628cff"}"/>
      <path d="M99 240v8m10-8v8m10-8v8" stroke="#fff" opacity=".7"/>
      ${[
        [36, 99, -31],
        [93, 93, -15],
        [154, 90, 8],
        [216, 97, 30],
        [262, 155, 47],
      ]
        .map(
          ([x, y, angle], i) =>
            `<g data-finger="${i === 4 ? 8 : right ? 7 - i : i}" transform="translate(${x} ${y}) rotate(${angle})"><rect class="fingertip" x="-9" y="-9" width="18" height="20" rx="7"/></g>`,
        )
        .join("")}
     </g>`;
  }
  root.innerHTML = `<button type="button" id="placementToggle" aria-controls="handPanel" aria-expanded="${expanded}">
    ${icon("hand")}<span>Cách đặt tay trên bàn phím</span><span class="grow"></span><small>${expanded ? "Thu gọn" : "Xem hướng dẫn"}</small>
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>
  <div id="handPanel" ${expanded ? "" : "hidden"}>
   <svg class="handMap" viewBox="0 0 620 267" role="img" aria-labelledby="handMapTitle">
    <title id="handMapTitle">Tay trái từ ngón út đến ngón trỏ đặt trên A, S, D, F. Tay phải từ ngón trỏ đến ngón út đặt trên J, K, L, chấm phẩy. Hai ngón cái ở trên phím cách.</title>
    ${labels}
    <g class="seat" data-finger="8"><text class="digitName" x="310" y="116">Ngón cái</text>
     <rect class="keyBase" x="234" y="132" width="152" height="42" rx="11"/>
     <rect class="keyFace" x="234" y="128" width="152" height="42" rx="11"/>
     <text class="keyLetter" x="310" y="155" style="font-size:18px">Cách</text>
    </g>
    ${hand(false)}${hand(true)}
    <text class="palm" x="135" y="191">Tay trái</text><text class="palm" x="485" y="191">Tay phải</text>
   </svg>
   <div class="handSteps">
     <ol>
      <li>Tìm gờ nổi trên <b>F</b> và <b>J</b>. Đặt ngón trỏ trái lên <b>F</b>, ngón trỏ phải lên <b>J</b>.</li>
      <li>Đặt hai ngón giữa lên <b>D</b> và <b>K</b>, hai ngón áp út lên <b>S</b> và <b>L</b>, hai ngón út lên <b>A</b> và <b>phím chấm phẩy</b>.</li>
      <li>Thả lỏng cổ tay, khum nhẹ các ngón. Để hai ngón cái trên <b>phím cách</b> và dùng một ngón để gõ. Gõ xong, đưa ngón về vị trí ban đầu.</li>
     </ol>
     <div id="handActions" class="row">
       <button id="trialStart" type="button">${icon("keys")}Thử 9 phím</button>
       <small id="trialHint" role="status">Không tính giờ hay điểm</small>
       <input id="trialKey" type="text" aria-label="Gõ thử phím được tô sáng" aria-describedby="trialHint" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Gõ thử" hidden>
       <button type="button" class="light" id="trialStop" hidden>Dừng</button>
     </div>
     <div class="row" id="handCue" hidden>${icon("keys")}<b></b></div>
   </div>
  </div>`;
  const toggle = $("#placementToggle"),
    panel = $("#handPanel"),
    start = $("#trialStart"),
    input = $("#trialKey"),
    stop = $("#trialStop"),
    message = $("#trialHint"),
    seats = root.querySelectorAll(".seat"),
    cue = $("#handCue");
  let index = 0;
  function reset() {
    root.querySelectorAll(".marked").forEach((el) => el.classList.remove("marked"));
    if (!input.hidden) previewKey?.();
    input.hidden = stop.hidden = true;
    input.value = "";
    start.hidden = false;
    message.textContent = "Không tính giờ hay điểm";
  }
  function illuminate(key, i) {
    root.querySelectorAll(".marked").forEach((el) => el.classList.remove("marked"));
    // Keys outside the middle row light up the finger only, not its resting key.
    seats[key === " " ? row.length : row.indexOf(key)]?.classList.add("marked");
    root.querySelectorAll(`g:not(.seat)[data-finger="${i}"]`).forEach((el) => el.classList.add("marked"));
  }
  function promptKey(retry = false) {
    const key = order[index],
      i = key === " " ? 8 : positions[row.indexOf(key)];
    illuminate(key, i);
    previewKey?.(key);
    message.textContent = `${retry ? "Thử lại" : "Phím " + (index + 1) + "/9"} · ${finger(i)} gõ ${glyph(key)}`;
  }
  toggle.onclick = () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute("aria-expanded", String(!panel.hidden));
    toggle.querySelector("small").textContent = panel.hidden ? "Xem hướng dẫn" : "Thu gọn";
    if (panel.hidden) {
      if (cue.hidden) reset();
      if (focusExercise && !matchMedia("(pointer: coarse)").matches) focusExercise();
    }
  };
  start.onclick = () => {
    index = 0;
    start.hidden = true;
    input.hidden = stop.hidden = false;
    promptKey();
    input.focus();
  };
  stop.onclick = () => {
    reset();
    start.focus();
  };
  input.onkeydown = (e) => {
    if (e.key === "Escape") stop.click();
  };
  input.onpaste = input.ondrop = (e) => e.preventDefault();
  input.oncompositionend = input.oninput = (e) => {
    if (e.isComposing || !input.value) return;
    const key = input.value.toLowerCase();
    input.value = "";
    if (key !== order[index]) return promptKey(true);
    if (++index < order.length) return promptKey();
    reset();
    message.textContent = "Đúng cả 9 phím! Em đã sẵn sàng.";
    if (focusExercise && !matchMedia("(pointer: coarse)").matches) focusExercise();
    else start.focus({ preventScroll: true });
  };
  return ({ key, finger, hint }) => {
    if (cue.hidden) {
      $("#handActions").hidden = true;
      input.value = "";
      cue.hidden = false;
    }
    illuminate(key, finger);
    cue.querySelector("b").textContent = hint;
  };
}
