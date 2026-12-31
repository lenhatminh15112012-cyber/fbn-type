"use strict";
// Analyze the corrected answer on this device. Positional scoring remains unchanged.
function practiceAdvice(typed, target, result) {
  const { id, elapsed } = result;
  const next = id && id < lessons.length ? id + 1 : 1;
  if (!typed.length)
    return {
      topic: "Làm quen với hai phím mốc",
      tip: "Chưa có ký tự để nhận xét. Đặt hai ngón trỏ lên F và J, rồi gõ chậm từng cặp ff và jj.",
      lesson: 1,
    };
  if (result.typed === result.correct) {
    if (id && result.typed < target.length)
      return {
        topic: "Giữ nhịp đến cuối bài",
        tip: `Em đã gõ đúng cả ${result.typed} ký tự đã nhập. Lần tới, chia bài thành từng cụm ngắn và thử hoàn thành đủ ${target.length} ký tự.`,
        lesson: id,
      };
    if (id && elapsed > lessons[id - 1][1])
      return {
        topic: "Luyện tốc độ",
        tip: `Em gõ chính xác 100%. Hãy thử rút thời gian từ ${elapsed} giây xuống ${Math.max(lessons[id - 1][1], Math.floor(elapsed * 0.95))} giây bằng cách đọc trước một cụm ngắn.`,
        lesson: id,
      };
    if (!id && result.typed < 15)
      return {
        topic: "Gõ thêm để tìm điểm cần ôn",
        tip: `Em đã gõ đúng ${result.typed} ký tự. Hãy thử cả một câu để luyện thêm cách chuyển giữa hai tay.`,
        lesson: 10,
      };
    return {
      topic: "Giữ độ chính xác khi tăng tốc",
      tip: `Không có lỗi trong phần em đã gõ. Thử tăng từ ${result.wpm} lên ${result.wpm + 2} WPM và giữ độ chính xác ít nhất 98%.`,
      lesson: id && id < lessons.length ? next : 26,
    };
  }
  const plain = (c) => (c || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
  const tones = (c) => c.normalize("NFD").replace(/[\u0300\u0301\u0303\u0309\u0323]/g, "");
  function classify(a, b) {
    if (a === "\n" || b === "\n") return 15;
    if (a === " " || b === " ") return 12;
    if (a && b && a.toLowerCase() === b.toLowerCase()) return 11;
    if (a && b && plain(a) === plain(b)) {
      if (tones(a.toLowerCase()) !== tones(b.toLowerCase())) return 6;
      if ([a, b].every((c) => /[\u0303\u0309]/.test(c.normalize("NFD")))) return 8;
      return 7;
    }
    const c = plain(a || b);
    if (/[0-9]/.test(c)) return 21;
    if (/[.,;:!?'"]/.test(c)) return 12;
    if (!/[a-z]/.test(c)) return 24;
    if ("fj".includes(c)) return 1;
    if ("qwertyuiop".includes(c)) return 4;
    if ("zxcvbnm".includes(c)) return 5;
    return 2;
  }
  // Recover after a missing or extra key, without counting an unfinished suffix as errors.
  const errors = new Map();
  for (let i = 0, j = 0; i < typed.length;) {
    let a = target[j] || "",
      b = typed[i];
    if (a === b) {
      i++;
      j++;
      continue;
    }
    const matches = (x, y) =>
      typed[x] !== undefined &&
      typed[x] === target[y] &&
      (x + 1 === typed.length || typed[x + 1] === target[y + 1]);
    if (!a || matches(i + 1, j)) {
      a = "";
      i++;
    } else if (matches(i, j + 1)) {
      b = "";
      j++;
    } else {
      i++;
      j++;
    }
    const group = classify(a, b);
    const record = errors.get(group) || { count: 0, expected: a, entered: b };
    record.count++;
    errors.set(group, record);
  }
  const [lesson, issue] = [...errors].sort((a, b) => b[1].count - a[1].count)[0] || [id || 1, { count: 0 }];
  const tips = {
    1: ["Hai phím F và J", "Tìm gờ nổi bằng hai ngón trỏ rồi gõ chậm ff, jj và fj."],
    2: ["Hàng phím cơ sở", "Sau mỗi cụm, đặt tay trái về A S D F, tay phải về J K L và phím chấm phẩy."],
    4: ["Hàng phím trên", "Vươn từng ngón lên hàng trên, gõ các cặp F–R, J–U rồi trở về hàng cơ sở."],
    5: ["Hàng phím dưới", "Gõ chậm từng cặp như F–V, J–M rồi trở về vị trí đặt tay."],
    6: ["Chữ có dấu phụ", "Ôn các cặp a–ă–â, o–ô–ơ và d–đ. Với Telex, thử aw, aa, oo, ow và dd."],
    7: [
      "Dấu thanh tiếng Việt",
      "Gõ trọn từng tiếng rồi kiểm tra dấu. Với Telex, thử ma, mas, maf, mar, max, maj.",
    ],
    8: [
      "Phân biệt hỏi và ngã",
      "Gõ chậm hai cụm nghỉ ngơi và nghĩ ngợi. Với Telex, r tạo dấu hỏi và x tạo dấu ngã.",
    ],
    11: [
      "Chữ hoa và chữ thường",
      "Dùng tay đối diện giữ Shift khi gõ chữ hoa, rồi thả Shift trước chữ tiếp theo.",
    ],
    12: [
      "Khoảng trắng và dấu câu",
      "Gõ sát dấu câu vào từ trước, sau đó nhấn phím cách một lần nếu còn từ trên dòng.",
    ],
    15: ["Xuống dòng", "Nhấn Enter ở ký hiệu ↵. Nếu có một dòng trống, hãy nhấn Enter hai lần."],
    21: ["Hàng phím số", "Luyện từng nhóm ba số, đọc lại số trước khi chuyển sang nhóm kế tiếp."],
    24: ["Ký hiệu đặc biệt", "Kiểm tra phím Shift và gõ chậm từng ký hiệu trước khi ghép vào câu."],
  };
  const [topic, task] = tips[lesson] || [
    "Giữ đúng vị trí",
    "Gõ lại từng cụm ngắn và sửa ngay từ ký tự sai đầu tiên.",
  ];
  const label = (c) => (c === " " ? "dấu cách" : c === "\n" ? "dấu xuống dòng" : `“${c}”`);
  let example = "";
  if (issue.count) {
    const { entered, expected } = issue;
    const mistake = !expected
      ? `gõ thừa ${label(entered)}`
      : !entered
        ? `bỏ sót ${label(expected)}`
        : `gõ ${label(entered)} thay cho ${label(expected)}`;
    example =
      issue.count === 1
        ? `Em đã ${mistake}. `
        : `Em mắc ${issue.count} lỗi trong nhóm này, chẳng hạn ${mistake}. `;
  }
  return {
    topic,
    lesson,
    tip: example + task + (id && !result.stars ? " Gõ hết bài và đạt từ 80% chính xác để nhận sao." : ""),
  };
}
