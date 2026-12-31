"use strict";

// Align both hands to the rendered key centres, even after resizing or hiding the keyboard.
function mountPlacement({ preview, focus, exercise = false }) {
  const root = $("#guide"),
    board = root.querySelector(".keyboard");
  const row = board.querySelector(".keyrow:nth-child(3)");
  const first = row.children[1],
    last = row.children[10],
    space = board.querySelector('[data-finger="8"]');
  const positions = [0, 1, 2, 3, null, null, 4, 5, 6, 7];
  const order = "fjdksla; ";
  const names = [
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
  function hand(right) {
    return `<g transform="${right ? "translate(620 0) scale(-1 1)" : ""}" stroke="#203662" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
      <path fill="#ffdab6" fill-opacity=".82" d="M96 239 C92 218 69 213 54 175 L17 101 C7 78 34 68 47 89 L80 139 Q88 151 84 131 L75 99 C70 74 101 68 109 91 L121 131 Q125 142 127 130 L138 90 C144 67 176 74 171 99 L166 133 Q165 141 172 132 L202 88 C216 67 244 83 231 107 L202 168 Q195 184 213 181 L253 167 C279 161 292 192 266 201 L232 217 Q214 228 204 243Z"/>
      <path fill="#f2ad84" opacity=".6" stroke="none" d="M71 177 Q105 225 193 210 Q170 224 151 234 L97 235 Q91 214 71 177Z"/>
      <path fill="none" stroke="#d5906a" stroke-width="2.4" d="M64 135l-7 4m41-22 8-2m40 3 9 1m48 7 8 4m4 55q-17 2-23 15"/>
      <rect x="85" y="226" width="128" height="31" rx="11" fill="${right ? "#a889f5" : "#628cff"}"/>
      <path d="M99 240v8m10-8v8m10-8v8" stroke="#fff" opacity=".75"/>
      ${[
        [31, 94, -31],
        [93, 94, -15],
        [155, 94, 8],
        [217, 94, 30],
        [262, 184, 65],
      ]
        .map(
          ([x, y, angle], i) =>
            `<g data-finger="${i === 4 ? 8 : right ? 7 - i : i}" transform="translate(${x} ${y}) rotate(${angle})"><rect class="fingertip" x="-9" y="-10" width="18" height="20" rx="7"/></g>`,
        )
        .join("")}
     </g>`;
  }
  board.insertAdjacentHTML(
    "beforeend",
    `<svg class="handMap" viewBox="0 65 620 200" preserveAspectRatio="none" aria-hidden="true">${hand(false)}${hand(true)}</svg>`,
  );
  const map = board.querySelector(".handMap");
  function align() {
    if (!board.offsetWidth) return;
    const box = board.getBoundingClientRect(),
      a = first.getBoundingClientRect(),
      end = last.getBoundingClientRect(),
      bar = space.getBoundingClientRect();
    const pitch = (end.left + end.width / 2 - a.left - a.width / 2) / 9;
    const home = a.top + a.height * 0.92;
    const scale = (bar.top + bar.height / 2 - home) / 90;
    map.style.left = a.left + a.width / 2 - box.left - board.clientLeft - pitch / 2 + "px";
    map.style.top = home - box.top - board.clientTop - 29 * scale + "px";
    board.style.setProperty("--thumb-center", (a.left + end.right - bar.left - bar.right) / 2 + "px");
    map.style.width = pitch * 10 + "px";
    map.style.height = scale * 200 + "px";
    board.style.marginBottom = Math.max(0, home + 171 * scale - box.bottom + 4) + "px";
  }
  const observer = new ResizeObserver(align);
  observer.observe(board);
  observer.observe(first);
  align();
  const toggle = $("#placementToggle"),
    start = $("#trialStart"),
    input = $("#trialKey"),
    stop = $("#trialStop"),
    message = $("#finger");
  let index = 0,
    active = false,
    started = false;
  function mark(i) {
    map
      .querySelectorAll("[data-finger]")
      .forEach((g) => g.classList.toggle("marked", Number(g.dataset.finger) === i));
  }
  function visible(yes) {
    map.classList.toggle("hands-off", !yes);
    board.classList.toggle("with-hands", yes);
    toggle.setAttribute("aria-pressed", String(yes));
    toggle.querySelector("span").textContent = yes ? "Ẩn bàn tay" : "Hiện bàn tay";
    $("#restHint").hidden = !yes;
    align();
  }
  function reset() {
    active = false;
    input.hidden = stop.hidden = true;
    input.value = "";
    start.hidden = started;
    toggle.hidden = false;
    $("#restHint").hidden = map.classList.contains("hands-off");
    if (exercise) mark(preview().finger);
    else {
      mark(-1);
      board.querySelectorAll(".lit").forEach((el) => el.classList.remove("lit"));
      message.textContent = "Đặt tay trên hàng cơ sở";
    }
  }
  function promptKey(retry = false) {
    const key = order[index],
      i = key === " " ? 8 : positions["asdfghjkl;".indexOf(key)];
    preview(key);
    mark(i);
    const label = key === " " ? "phím cách" : key === ";" ? "phím chấm phẩy" : key.toUpperCase();
    message.textContent = `${retry ? "Thử lại" : index + 1 + "/9"} · Ngón ${names[i]} gõ ${label}`;
  }
  toggle.onclick = () => {
    visible(toggle.getAttribute("aria-pressed") !== "true");
    if (exercise && !matchMedia("(pointer: coarse)").matches) focus();
  };
  start.onclick = () => {
    visible(true);
    index = 0;
    active = true;
    start.hidden = toggle.hidden = true;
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
    toast("Đúng cả 9 phím! Em đã sẵn sàng.");
    if (exercise && !matchMedia("(pointer: coarse)").matches) focus();
    else start.focus({ preventScroll: true });
  };
  visible(true);
  return {
    update(cue, typing) {
      if (typing && !started) {
        started = true;
        start.hidden = true;
        if (active) {
          active = false;
          input.hidden = stop.hidden = true;
          toggle.hidden = false;
        }
      }
      if (cue && !active) mark(cue.finger);
    },
    cancel() {
      if (active) reset();
    },
    disconnect() {
      observer.disconnect();
    },
  };
}
