"use strict";

// The same small articulated hand is mirrored for the right side.
// The origin is the centre line of the first key minus half a key pitch.
function animateHands(board) {
  const rest = [
    [31, 94],
    [93, 94],
    [155, 94],
    [217, 94],
    [262, 184],
  ];
  const joints = [
    [63, 169],
    [101, 158],
    [143, 156],
    [183, 161],
    [193, 201],
  ];
  const index = (right, i) => (i === 4 ? 8 : right ? 7 - i : i);
  function hand(right) {
    const paths = rest.map(() => "<path/>").join("");
    return `<g transform="${right ? "translate(620 0) scale(-1 1)" : ""}">
      <g class="glove" stroke="#203662" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.8">
       <g class="outlines" fill="none" stroke-width="38">${paths}</g>
       <path fill="#ffdbba" d="M94 240 Q89 223 71 207 Q51 185 47 157 Q76 140 111 141 Q168 136 199 153 L201 181 Q219 177 228 194 Q238 208 220 221 L202 240Z"/>
       <g class="fingers" fill="none" stroke="#ffdbba" stroke-width="32.5">${paths}</g>
       <path fill="#f2ad84" opacity=".62" stroke="none" d="M69 181 Q100 222 193 210 Q170 224 151 234 L97 235 Q91 214 69 181Z"/>
       <path fill="none" stroke="#d5906a" stroke-width="2.3" d="M216 183q-17 3-23 15"/>
       <rect x="85" y="226" width="128" height="31" rx="11" fill="${right ? "#a889f5" : "#628cff"}"/>
       <path d="M99 240v8m10-8v8m10-8v8" stroke="#fff" opacity=".75"/>
       ${rest.map((_, i) => `<g data-finger="${index(right, i)}"><path class="crease" d="M-4 0q4 2 8 0" stroke="#d5906a" stroke-width="2.4" fill="none"/><g class="tip-joint"><rect class="fingertip" x="-9" y="-10" width="18" height="20" rx="7"/></g></g>`).join("")}
      </g>
    </g>`;
  }
  board.insertAdjacentHTML(
    "beforeend",
    `<svg class="handMap" viewBox="0 65 620 200" preserveAspectRatio="none" aria-hidden="true">${hand(false)}${hand(true)}</svg>`,
  );
  const map = board.querySelector(".handMap");
  const palms = Array.from(map.querySelectorAll(".glove"), (g) => ({
    g,
    digits: Array.from(g.querySelectorAll("[data-finger]"), (node, i) => ({
      node,
      outline: g.querySelector(".outlines").children[i],
      fill: g.querySelector(".fingers").children[i],
      crease: node.querySelector(".crease"),
      tip: node.querySelector(".tip-joint"),
    })),
  }));
  const keys = Array.from(board.querySelectorAll(".cap"));
  const keyByCode = new Map(keys.map((el) => [el.dataset.code, el]));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const locations = new Map();
  let guided = [],
    pressed = [],
    frame = 0,
    release,
    previous,
    disposed = false;
  const row = board.querySelector(".keyrow:nth-child(3)");
  const first = row.children[1],
    last = row.children[10],
    space = keyByCode.get("Space");
  // Translate the wrist for long reaches. For nearby keys, keep the other fingers anchored.
  function pose(right) {
    const targets = pressed.length ? pressed : guided;
    const key = targets.find(
      (el) => Number(el.dataset.finger) !== 8 && Number(el.dataset.finger) >= 4 === right,
    );
    const thumb = targets.includes(space);
    const i = key ? (right ? 7 - Number(key.dataset.finger) : Number(key.dataset.finger)) : -1;
    const down = pressed.length > 0;
    const [x, y] = locations.get(key) || [0, 0];
    const dx = key ? (right ? 620 - x : x) - rest[i][0] : 0;
    const dy = key ? y - rest[i][1] + (down ? 5 : 0) : 0;
    const high = key?.parentNode === board.firstElementChild;
    const px = dx - Math.max(-48, Math.min(48, dx * 0.74)),
      py = dy * (high ? 0.49 : dy < 0 ? 0.27 : 0.58);
    const points = [px, py];
    rest.forEach(([a, b], j) => {
      if (i === j) points.push(a + dx, b + dy);
      else if (j === 4 && thumb) points.push(a + 8, b + (down ? 7 : -6));
      else
        points.push(
          a + px * Math.min(0.94, Math.abs(px) / 65),
          b + py * (high ? (j === 4 ? 0.66 : 0.95) : 0.08),
        );
    });
    return points;
  }
  function render(hand, points) {
    const [px, py] = points;
    hand.g.setAttribute("transform", `translate(${px} ${py})`);
    hand.digits.forEach(({ outline, fill, tip, crease }, i) => {
      const [a, b] = joints[i],
        x = points[2 + i * 2] - px,
        y = points[3 + i * 2] - py;
      const u = (a + x) / 2 + [-4, -2, 1, 5, 2][i],
        v = (b + y) / 2 - (i === 4 ? 6 : 4);
      const d = `M${a} ${b} Q${u} ${v} ${x} ${y}`;
      outline.setAttribute("d", d);
      fill.setAttribute("d", d);
      const angle = (Math.atan2(x - u, v - y) * 180) / Math.PI;
      tip.setAttribute("transform", `translate(${x} ${y}) rotate(${angle})`);
      crease.setAttribute(
        "transform",
        `translate(${(a + 2 * u + x) / 4} ${(b + 2 * v + y) / 4}) rotate(${angle})`,
      );
    });
  }
  function move(immediate = false) {
    if (disposed || !locations.size || !board.classList.contains("with-hands")) return;
    cancelAnimationFrame(frame);
    const to = [pose(false), pose(true)],
      from = previous,
      begin = performance.now();
    const changed = to.map((arr, i) => !from || arr.some((v, k) => v !== from[i][k]));
    if (!changed.some(Boolean)) return;
    const ms = immediate || !from || reduce.matches ? 0 : pressed.length ? 62 : 143;
    const paint = (now) => {
      const t = ms ? Math.min(1, Math.max(0, (now - begin) / ms)) : 1;
      const mix = 1 - (1 - t) ** 3;
      previous =
        t === 1 ? to : to.map((arr, i) => arr.map((value, k) => from[i][k] + (value - from[i][k]) * mix));
      palms.forEach((p, i) => {
        if (changed[i]) render(p, previous[i]);
      });
      if (t < 1) frame = requestAnimationFrame(paint);
    };
    if (ms) frame = requestAnimationFrame(paint);
    else paint(begin);
  }
  function align() {
    if (disposed || !board.offsetWidth) return;
    const box = board.getBoundingClientRect(),
      a = first.getBoundingClientRect(),
      end = last.getBoundingClientRect(),
      bar = space.getBoundingClientRect();
    const pitch = (end.left + end.width / 2 - a.left - a.width / 2) / 9;
    const home = a.top + a.height * 0.9,
      scale = (bar.top + bar.height / 2 - home) / 90;
    const left = a.left + a.width / 2 - pitch / 2;
    map.style.left = left - box.left - board.clientLeft + "px";
    map.style.top = home - box.top - board.clientTop - 29 * scale + "px";
    board.style.setProperty("--thumb-center", (a.left + end.right - bar.left - bar.right) / 2 + "px");
    map.style.width = pitch * 10 + "px";
    map.style.height = scale * 200 + "px";
    // Leave room below the space bar when the wrist follows the bottom row.
    board.style.marginBottom = Math.max(0, home + 195 * scale - box.bottom + 3) + "px";
    for (const el of keys) {
      const r = el.getBoundingClientRect();
      const ratio = el.classList.contains("mod") ? (el.dataset.finger === "0" ? 0.77 : 0.23) : 0.5;
      locations.set(el, [
        ((r.left + r.width * ratio - left) * 62) / pitch,
        94 + (r.top + r.height * 0.79 - home) / scale,
      ]);
    }
    move(true);
  }
  const observer = new ResizeObserver(align);
  observer.observe(board);
  observer.observe(first);
  function indicate(cls, list) {
    const fingers = list.map((el) => Number(el.dataset.finger));
    for (const { digits } of palms)
      for (const { node } of digits)
        node.classList.toggle(cls, fingers.includes(Number(node.dataset.finger)));
  }
  function point() {
    const next = keys.filter((el) => el.classList.contains("lit"));
    if (guided.length === next.length && next.every((el, i) => el === guided[i])) return;
    guided = next;
    indicate("marked", guided);
    if (!pressed.length) move();
  }
  function lift() {
    clearTimeout(release);
    pressed.forEach((el) => el.classList.remove("struck"));
    pressed = [];
    map.classList.remove("touching");
    indicate("tapping", []);
  }
  function press(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || !board.offsetWidth) return;
    const key = keyByCode.get(event.code);
    if (!key || !key.hasAttribute("data-finger")) return;
    lift();
    pressed = [key];
    if (event.shiftKey && !event.code.startsWith("Shift"))
      pressed.push(keyByCode.get(Number(key.dataset.finger) < 4 ? "ShiftRight" : "ShiftLeft"));
    pressed.forEach((el) => el.classList.add("struck"));
    map.classList.add("touching");
    indicate("tapping", pressed);
    move();
    release = setTimeout(() => {
      lift();
      move();
    }, 100);
  }
  return {
    map,
    align,
    point,
    press,
    disconnect() {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      lift();
    },
  };
}

// Align both hands to the rendered key centres, even after resizing or hiding the keyboard.
function mountPlacement({ preview, focus, exercise = false }) {
  const root = $("#guide"),
    board = root.querySelector(".keyboard");
  const motion = animateHands(board),
    map = motion.map;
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
  const toggle = $("#placementToggle"),
    start = $("#trialStart"),
    input = $("#trialKey"),
    stop = $("#trialStop"),
    message = $("#finger");
  let index = 0,
    active = false,
    started = false;
  function visible(yes) {
    map.classList.toggle("hands-off", !yes);
    board.classList.toggle("with-hands", yes);
    toggle.setAttribute("aria-pressed", String(yes));
    toggle.querySelector("span").textContent = yes ? "Ẩn bàn tay" : "Hiện bàn tay";
    $("#restHint").hidden = !yes;
    motion.align();
  }
  function reset() {
    active = false;
    input.hidden = stop.hidden = true;
    input.value = "";
    input.placeholder = "Gõ thử";
    start.hidden = started;
    toggle.hidden = false;
    $("#restHint").hidden = map.classList.contains("hands-off");
    if (exercise) preview();
    else {
      board.querySelectorAll(".lit").forEach((el) => el.classList.remove("lit"));
      message.textContent = "Đặt tay trên hàng cơ sở";
    }
    motion.point();
  }
  function promptKey(retry = false) {
    const key = order[index],
      i = key === " " ? 8 : positions["asdfghjkl;".indexOf(key)];
    preview(key);
    motion.point();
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
    else motion.press(e);
  };
  input.onpaste = input.ondrop = (e) => e.preventDefault();
  input.oncompositionend = input.oninput = (e) => {
    if (e.isComposing || !input.value) return;
    const key = input.value.toLowerCase();
    input.placeholder = key === " " ? "Cách" : key;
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
    press: motion.press,
    update(typing) {
      if (typing && !started) {
        started = true;
        start.hidden = true;
        if (active) {
          active = false;
          input.hidden = stop.hidden = true;
          toggle.hidden = false;
        }
      }
      if (!active) motion.point();
    },
    cancel() {
      if (active) reset();
    },
    disconnect() {
      motion.disconnect();
    },
  };
}
