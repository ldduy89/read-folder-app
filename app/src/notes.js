// notes.js — trang "Ghi chú" mở ở /notes.
// Hai chế độ xem: "split" (danh sách bên trái, nội dung bên phải) và "stack" (tất cả ghi chú liền nhau: tiêu đề rồi nội dung).
// Lưu trên trình duyệt trước; có cấu hình đồng bộ thì đẩy lên tab "Notes" của Google Sheet.
import React, { useEffect, useMemo, useRef, useState } from "react";
import Select from "./components/Select";
import { Link } from "react-router-dom";
import { apiBaseOf, apiPost, chunkText, getWords, syncNotesNow, syncNow, syncSummary, WORDS_EVENT, WORDS_KEY } from "./translateLib";
import { buildSavedMatcher, highlightSaved, hoverSavedHandlers, swipeSelectHandlers, wordSelectHandlers } from "./assLayer";
import TranslatePopup from "./translatePopup";

const NOTES_KEY = "cctNotes";
const VIEW_KEY = "cctNotesView"; // "split" | "stack"
const LOOP_GAP = 500; // ms nghỉ giữa các lần lặp một câu
const playSafe = (au) => {
  const pr = au.play();
  if (pr && pr.catch) pr.catch(() => {});
};
const LEVEL_KEY = "cctNotesLevel"; // trình độ nghe: A1..C2 (quyết định tốc độ đọc)
// Trình độ nghe: gửi lên server để nhắc Gemini đọc với tốc độ / cách đọc phù hợp (xem LEVEL_PROMPTS trong api/translate.js)
const LEVELS = [
  { id: "A1", label: "rất chậm" },
  { id: "A2", label: "chậm" },
  { id: "B1", label: "hơi chậm" },
  { id: "B2", label: "vừa" },
  { id: "C1", label: "tự nhiên" },
  { id: "C2", label: "nhanh" },
];
const loadLevel = () => {
  try {
    const v = localStorage.getItem(LEVEL_KEY);
    return LEVELS.some((l) => l.id === v) ? v : "B2";
  } catch (e) {
    return "B2";
  }
};
const saveLevel = (v) => {
  try {
    localStorage.setItem(LEVEL_KEY, v);
  } catch (e) {}
};

const loadNotes = () => {
  try {
    const list = JSON.parse(localStorage.getItem(NOTES_KEY) || "[]");
    return Array.isArray(list) ? list.filter((n) => n && n.id) : [];
  } catch (e) {
    return [];
  }
};
const saveNotes = (list) => {
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(list));
  } catch (e) {}
};
const loadView = () => {
  try {
    return localStorage.getItem(VIEW_KEY) === "stack" ? "stack" : "split";
  } catch (e) {
    return "split";
  }
};
const saveView = (v) => {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch (e) {}
};
// ---- Hội thoại 2 người ----
// Dòng dạng "Tên: lời thoại" hoặc "A: lời thoại". Đúng 2 nhãn khác nhau thì đọc 2 giọng (người đầu = Kore, người sau = Puck); ngược lại đọc 1 giọng Kore.
const LABEL_RE = /^\s*([A-Za-z][A-Za-z0-9_.'-]*(?: [A-Za-z0-9_.'-]+)?):\s+\S/;
const labelOf = (line) => {
  const m = LABEL_RE.exec(line || "");
  return m ? m[1] : null;
};
const detectSpeakers = (content) => {
  const seen = [];
  for (const line of String(content || "").split("\n")) {
    const l = labelOf(line);
    if (l && !seen.includes(l)) seen.push(l);
    if (seen.length > 2) return null;
  }
  return seen.length === 2 ? seen : null;
};
// Gộp các dòng nguyên vẹn thành đoạn <= max ký tự (giữ xuống dòng để nhãn người nói còn ở đầu dòng)
const dialogueChunks = (content, max) => {
  const out = [];
  let cur = "";
  for (const line of String(content || "").split("\n")) {
    if (!line.trim()) continue;
    if (cur && (cur + "\n" + line).length > max) {
      out.push(cur);
      cur = "";
    }
    cur = cur ? cur + "\n" + line : line;
  }
  if (cur) out.push(cur);
  return out;
};
// ---- Tua theo câu ----
// Audio đọc cả ghi chú là một file liền; thời điểm bắt đầu từng câu được ước lượng theo độ dài chữ,
// rồi "bắt" vào các quãng lặng (chỗ nghỉ giữa câu) tìm thấy trong audio nên khá sát nhưng không tuyệt đối.
// Danh sách câu của ghi chú, cùng thứ tự và cách tách với khi hiển thị (line = dòng, part = câu trong dòng)
const flatSentences = (content, speakers) => {
  const out = [];
  String(content || "")
    .split("\n")
    .forEach((line, i) => {
      splitSentences(line).forEach((part, k) => {
        let spoken = part.trim();
        const l = speakers ? labelOf(spoken) : null;
        if (l && speakers.includes(l)) spoken = spoken.slice(spoken.indexOf(":") + 1).trim(); // nhãn người nói không được đọc
        out.push({ line: i, part: k, text: part, w: spoken.length + 12 }); // text: để khớp mốc chỉnh tay và gửi lên server căn thời gian
      });
    });
  return out;
};
// Khoảng chỉ số câu (trong flatSentences) của từng dòng: Map<line, {from, to}>
const lineRanges = (content, speakers) => {
  const map = new Map();
  flatSentences(content, speakers).forEach((x, n) => {
    const r = map.get(x.line);
    if (r) r.to = n;
    else map.set(x.line, { from: n, to: n });
  });
  return map;
};
// Tìm các quãng lặng >= 0.18s trong một kênh PCM float; offset = thời điểm bắt đầu của đoạn trong audio ghép
const findPauses = (data, rate, offset) => {
  const w = Math.max(1, Math.floor(rate * 0.02));
  const nw = Math.floor(data.length / w);
  const out = [];
  let run = -1;
  for (let j = 0; j < nw; j++) {
    let e = 0;
    for (let k = j * w; k < j * w + w; k++) e += data[k] * data[k];
    if (Math.sqrt(e / w) < 0.01) {
      if (run < 0) run = j;
    } else if (run >= 0) {
      const dur = (j - run) * 0.02;
      if (dur >= 0.18) out.push({ a: offset + run * 0.02, b: offset + j * 0.02, dur });
      run = -1;
    }
  }
  return out;
};
// Thời điểm bắt đầu và kết thúc từng câu (giây). sents: [{w}], pauses: [{a,b,dur}], D: tổng thời lượng
const computeMarks = (sents, pauses, D) => {
  const n = sents.length;
  const W = sents.reduce((a, x) => a + x.w, 0);
  if (!n || !(D > 0) || !(W > 0)) return null;
  const marks = [0];
  const ends = [];
  let cum = 0;
  for (let i = 1; i < n; i++) {
    cum += sents[i - 1].w;
    const est = (D * cum) / W;
    const prev = marks[i - 1];
    let best = null;
    let bestScore = -Infinity;
    for (const p of pauses) {
      const d = Math.abs(p.b - est);
      if (d > 1.5 || p.b <= prev + 0.4) continue;
      const score = Math.min(p.dur, 0.8) - 0.25 * d; // ưu tiên quãng nghỉ dài và gần chỗ ước lượng
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    const start = Math.min(best ? best.b : Math.max(est, prev + 0.4), Math.max(D - 0.1, prev + 0.01));
    marks.push(start);
    // câu trước kết thúc ở đầu quãng lặng (bỏ phần nghỉ), nếu không có quãng lặng thì lùi một chút
    const end = best ? best.a : start - 0.12;
    ends.push(end > prev + 0.2 ? end : start);
  }
  ends.push(D);
  return { marks, ends };
};
// Chỉ số câu đang đọc tại thời điểm t
// Mốc câu dạng 00:00.000 (giống app)
const fmtMsWeb = (sec) => {
  const ms = Math.max(0, Math.round(sec * 1000));
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(r).padStart(3, "0")}`;
};
const sentenceAt = (marks, t) => {
  let i = 0;
  while (i + 1 < marks.length && marks[i + 1] <= t + 0.05) i++;
  return i;
};

// Thứ tự do người dùng sắp xếp (trường pos). Ghi chú chưa có pos được gán theo ngày cập nhật (mới trước).
const sortNotes = (list) => {
  let base = list;
  if (list.some((n) => typeof n.pos !== "number")) {
    const used = list.filter((n) => typeof n.pos === "number").map((n) => n.pos);
    let next = used.length ? Math.max(...used) + 1 : 0;
    const byDate = [...list].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const pos = new Map();
    byDate.forEach((n) => {
      if (typeof n.pos !== "number") pos.set(n.id, next++);
    });
    base = list.map((n) => (typeof n.pos === "number" ? n : { ...n, pos: pos.get(n.id) }));
  }
  return [...base].sort((a, b) => a.pos - b.pos);
};
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
// Tách dòng thành các câu, mỗi câu kết thúc bằng . ! ? … (giữ khoảng trắng đầu câu)
// Chỉ tách khi dấu kết thúc câu đứng sau nó là khoảng trắng hoặc cuối dòng (không tách React.js, Node.js, v1.2...)
const splitSentences = (line) => {
  const out = [];
  const re = /[.!?…]+(?=\s|$)/g;
  let start = 0;
  let m;
  while ((m = re.exec(line))) {
    const end = m.index + m[0].length;
    out.push(line.slice(start, end));
    start = end;
  }
  if (start < line.length) out.push(line.slice(start));
  return out.filter((p) => p.trim());
};
// ---- Chỉnh điểm kết thúc từng câu bằng tay ----
// Lưu theo ghi chú: { [noteId]: { "line-part": { end, text } } }. Kèm text để bỏ qua khi nội dung câu đã đổi.
const END_KEY = "notes-end-overrides";
const loadEnds = () => {
  try {
    return JSON.parse(localStorage.getItem(END_KEY) || "{}");
  } catch (e) {
    return {};
  }
};
const saveEnds = (o) => localStorage.setItem(END_KEY, JSON.stringify(o));
// Hiện / ẩn các nút tùy chỉnh của từng câu (mặc định ẩn, chỉ còn nút lặp cả dòng màu vàng)
// Áp các mốc đã chỉnh tay (đầu / cuối câu) lên mảng mốc tự động marks, ends. Chỉ dùng mục còn khớp nội dung câu.
// Mốc chỉnh gắn với trình độ (A1..C2) vì tốc độ đọc khác nhau thì thời lượng và quãng lặng khác nhau.
const epKey = (noteId, lv) => noteId + "|" + lv;
// Giải mã audio đã up để tìm khoảng lặng (dự phòng khi Gemini không căn được)
const decodeForPauses = async (bytes) => {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx();
  try {
    const buf = await ctx.decodeAudioData(bytes.slice(0));
    const ch = buf.getChannelData(0);
    return { pauses: findPauses(ch, buf.sampleRate, 0), duration: buf.duration };
  } catch {
    return null;
  } finally {
    ctx.close();
  }
};

const applySentenceOverrides = (noteId, lv, sentences, marks, ends, D) => {
  const saved = loadEnds()[epKey(noteId, lv)] || {};
  sentences.forEach((x, n) => {
    const s0 = saved[x.line + "-" + x.part];
    if (!s0 || s0.text !== x.text) return;
    if (Number.isFinite(s0.start) && s0.start > 0 && s0.start < D && (n === 0 || s0.start > marks[n - 1] + 0.1)) {
      marks[n] = s0.start;
      if (n > 0 && ends[n - 1] > s0.start - 0.02) ends[n - 1] = Math.max(s0.start - 0.02, marks[n - 1] + 0.05);
    }
    if (Number.isFinite(s0.end) && s0.end > marks[n] + 0.1) ends[n] = Math.min(s0.end, D);
  });
};

const fmtClock = (sec) => {
  const t = Math.floor(sec || 0);
  return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
};
// Tốc độ phát (giữ nguyên cao độ nhờ playbackRate của trình phát)
const RATE_KEY = "notes-play-rate";
const RATES = ["0.5", "0.75", "1", "1.25", "1.5", "2"];
const loadRate = () => {
  try {
    const v = localStorage.getItem(RATE_KEY);
    return RATES.includes(v) ? v : "1";
  } catch (e) {
    return "1";
  }
};
const saveRate = (v) => {
  try {
    localStorage.setItem(RATE_KEY, v);
  } catch (e) {}
};

const fmtDate = (ts) => (ts ? new Date(ts).toLocaleDateString("vi-VN") : "");
// Ghi chú cũ chưa có ngày tạo thì dùng ngày cập nhật
const createdOf = (n) => n.createdAt || n.updatedAt;

// ---- Nhóm ghi chú ----
// Ghi chú không có nhóm (group rỗng) được gom vào một nhóm riêng "Không có nhóm", luôn nằm cuối
const NO_GROUP = "Không có nhóm";
const NEW_GROUP = "__new__";
const groupOf = (n) => (n.group || "").trim();
// Chia danh sách (đã sắp theo vị trí) thành các khối nhóm theo thứ tự xuất hiện đầu tiên; nhóm rỗng xếp cuối
const groupBlocks = (list) => {
  const names = [];
  list.forEach((n) => {
    const g = groupOf(n);
    if (!names.includes(g)) names.push(g);
  });
  names.sort((a, b) => (a === "") - (b === ""));
  return names.map((g) => ({ name: g, items: list.filter((n) => groupOf(n) === g) }));
};
// Nhóm đang thu gọn (tên nhóm; "" là nhóm không có nhóm), lưu trên trình duyệt
const COLLAPSED_KEY = "cctNotesCollapsed";
const loadCollapsed = () => {
  try {
    const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
};
const saveCollapsed = (v) => {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(v));
  } catch (e) {}
};

const CSS = `
.nt{--bg:#282c34;--fg:#e6e6e6;--muted:#9aa0a6;--line:#3e4451;--hover:#333a45;--sel:#3a4150;--accent:#61afef;--title:#61afef;min-height:100vh;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-sizing:border-box}
.nt *{box-sizing:border-box}
.nt .top{display:flex;align-items:center;gap:8px;padding:10px 16px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.nt h1{font-size:16px;margin:0 8px}
.nt .sp{flex:1}
.nt .btn{border:1px solid var(--line);background:none;color:var(--accent);cursor:pointer;padding:6px 12px;border-radius:8px;font:inherit;text-decoration:none;display:inline-block}
.nt .btn:hover{background:var(--hover)}
.nt .btn:disabled{opacity:.5;cursor:default}
.nt .btn.pri{background:var(--accent);color:var(--bg)}
.nt .btn.danger{color:#d93025}
.nt .btn.sm{padding:2px 8px;font-size:12px}
.nt .body{display:flex;flex-direction:column;flex:1;min-height:0;width:100%;max-width:1200px;margin:0 auto}
.nt .split{display:flex;flex:1;min-height:0}
.nt .list{width:300px;flex-shrink:0;border-right:1px solid var(--line);overflow-y:auto}
.nt .item{padding:10px 14px 10px 6px;border-bottom:1px solid var(--line);cursor:pointer;display:flex;align-items:center;gap:6px}
.nt .item{transition:transform .18s ease}
.nt .item.noanim{transition:none}
.nt .item.dragging{opacity:.5}
.nt .ibody{flex:1;min-width:0}
.nt .pcol{display:flex;align-items:center;gap:2px;flex-shrink:0}
.nt .pnum{width:22px;text-align:right;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.nt .grip{color:var(--muted);cursor:grab;padding:0 2px;font-size:12px;letter-spacing:-2px;user-select:none}
.nt .item:hover{background:var(--hover)}
.nt .item.on{background:var(--sel)}
.nt .item b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nt .item small,.nt .muted{color:var(--muted);font-size:12px}
.nt .view{flex:1;min-width:0;overflow-y:auto;padding:20px 24px}
.nt .view h2{margin:0 0 4px;font-size:20px;word-break:break-word}
.nt .view .actions{display:flex;gap:8px;margin:12px 0}
.nt .content{word-break:break-word;padding-top:10px;border-top:1px solid var(--line)}
.nt .content>div,.nt .txt>div{white-space:pre-wrap;min-height:1.5em;font-size:20px;line-height:1.5;user-select:text;-webkit-user-select:text}
.nt .content [data-sub-hit],.nt .txt [data-sub-hit]{cursor:pointer}
.nt .snd{display:inline-flex;align-items:center;vertical-align:middle;margin:0 4px;padding:2px;border:0;border-radius:4px;background:none;color:var(--muted);cursor:pointer;user-select:none;-webkit-user-select:none}
.nt .snd:hover{color:var(--accent);background:var(--hover)}
.nt .stack{flex:1;overflow-y:auto;padding:12px 24px 40px;width:100%;max-width:860px;margin:0 auto}
.nt .blk{padding:14px 0;border-bottom:1px solid var(--line)}
.nt .blk h3{margin:0 0 6px;font-size:18px;font-weight:400;color:var(--title);display:flex;align-items:center;gap:8px;word-break:break-word}
.nt .txt{word-break:break-word}
.nt .inl{display:grid;gap:8px;padding:4px 0 8px}
.nt .inl input[type=text]{font-size:18px;font-weight:400}
.nt .inl textarea{font-size:16px;line-height:1.5;min-height:120px}
.nt .inl .actions{display:flex;justify-content:flex-end;gap:8px}
.nt .empty{color:var(--muted);padding:24px}
.nt .player{position:fixed;left:0;right:0;bottom:0;display:flex;align-items:center;gap:10px;padding:10px 16px;background:var(--bg);border-top:1px solid var(--line);z-index:40}
.nt .player input[type=range]{flex:1;min-width:80px}
.nt .snd.on{color:var(--accent)}
.nt .cmp{color:#87ceeb;white-space:pre-wrap;margin:2px 0 8px;font-size:15px;line-height:1.5}
.nt .snd.snd-line{color:#e5c07b}
.nt .snd.snd-line:hover{color:#e5c07b;background:rgba(229,192,123,.12)}
.nt .snd.snd-line.on{color:#e5c07b;background:rgba(229,192,123,.18)}
.nt .snd.snd-start.on,.nt .snd.snd-end.on{color:var(--accent)}
.nt .snd.snd-end-clear{color:#e06c75;font-size:14px}
.nt .rate-pick{min-width:90px}
.nt .sed{display:flex;flex-direction:column;color:var(--fg);padding-bottom:8px}
.nt .sed-head{display:flex;align-items:center;justify-content:space-between;padding:8px 0 10px;border-bottom:1px solid var(--line);font-weight:600;margin-bottom:4px}
.nt .sed-link{background:none;border:0;color:var(--accent);font:inherit;font-weight:600;cursor:pointer;padding:4px 2px}
.nt .sed-body{padding:0}
.nt .sed-line{margin:16px 0 6px;color:var(--muted);font-size:13px}
.nt .sed-row{padding:10px 12px;border-radius:10px;margin-bottom:8px;border:1px solid transparent}
.nt .sed-row.on{background:var(--sel);border-color:var(--line)}
.nt .sed-text{font-size:17px;line-height:1.5;word-break:break-word}
.nt .sed-row.on .sed-text{color:var(--accent)}
.nt .sed-time{margin-top:4px;font-size:13px;color:var(--muted)}
.nt .sed-time .yel{color:#e5c07b}
.nt .sed-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.nt .sed-acts button{border:1px solid var(--line);background:none;color:var(--accent);border-radius:8px;padding:5px 10px;font:inherit;font-size:13px;cursor:pointer}
.nt .sed-acts button.clear{color:#e06c75}
.nt .cur{background:rgba(97,175,239,.22);border-radius:3px}
.nt .lvl{padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:inherit;font:inherit}
.nt.has-player{padding-bottom:64px}
.nt .status{color:var(--muted);font-size:12px}
.nt .status.err{color:#d93025}
.nt .overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;z-index:50}
.nt .modal{background:var(--bg);color:var(--fg);border-radius:12px;width:min(560px,100%);padding:18px;display:grid;gap:12px;box-shadow:0 8px 30px rgba(0,0,0,.3)}
.nt .modal h3{margin:0;font-size:16px}
.nt .modal label{display:grid;gap:4px;color:var(--muted);font-size:13px}
.nt input[type=text],.nt textarea{width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;font:inherit}
.nt textarea{min-height:200px;resize:vertical}
.nt .modal .actions{display:flex;justify-content:flex-end;gap:8px}
.nt .list{position:relative}
.nt .ghead{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:8px;width:100%;padding:8px 14px;background:var(--bg);border:0;border-bottom:1px solid var(--line);color:#e5c07b;font:inherit;font-size:12px;font-weight:600;text-align:left;cursor:pointer}
.nt .ghead:hover{background:var(--hover)}
.nt .gchev{width:10px;color:var(--muted);font-size:10px}
.nt .ghead span:last-child{color:var(--muted);font-weight:400;margin-left:auto}
.nt .stack .ghead{position:static;background:none;border:0;padding:18px 0 0;font-size:13px}
.nt .grp{display:grid;gap:8px}
.nt .grp .sel{display:block;width:100%}
.nt .fld{display:grid;gap:4px;color:var(--muted);font-size:13px}
.nt .ghead.drop{background:rgba(229,192,123,.16);box-shadow:inset 0 0 0 1px #e5c07b}
.nt .item.drop-before{box-shadow:inset 0 2px 0 #e5c07b}
@media (max-width:700px){
  .nt .split{flex-direction:column}
  .nt .list{width:auto;max-height:40vh;border-right:0;border-bottom:1px solid var(--line)}
  .nt .stack{padding:8px 14px 40px}
}
`;

// Chọn nhóm: nhóm có sẵn, "Không có nhóm", hoặc "+ Nhóm mới" để gõ tên nhóm mới
const GroupPicker = ({ value, groups, onChange }) => {
  const [creating, setCreating] = useState(() => !!value && !groups.includes(value));
  const options = [
    { value: "", label: NO_GROUP },
    ...groups.map((g) => ({ value: g, label: g })),
    { value: NEW_GROUP, label: "+ Nhóm mới…" },
  ];
  const pick = (v) => {
    if (v === NEW_GROUP) {
      setCreating(true);
      onChange("");
      return;
    }
    setCreating(false);
    onChange(v);
  };
  return (
    <div className="grp">
      <Select value={creating ? NEW_GROUP : value} options={options} onChange={pick} title="Nhóm" />
      {creating && (
        <input
          type="text"
          autoFocus
          aria-label="Tên nhóm mới"
          placeholder="Tên nhóm mới"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
};

const Notes = () => {
  const apiBase = apiBaseOf();
  const [notes, setNotes] = useState(() => sortNotes(loadNotes()));
  // Kéo thả: from = vị trí gốc, over = vị trí đang trỏ tới, h = chiều cao một dòng
  const [drag, setDrag] = useState(null);
  const [noAnim, setNoAnim] = useState(false);
  const listRef = useRef(null);
  // Dịch chuyển của từng dòng khi đang kéo, để chừa chỗ cho dòng đang kéo
  const dragShift = (j) => {
    if (!drag || drag.move || drag.over == null || drag.over === drag.from) return 0;
    const { from, over, h } = drag;
    if (j === from) return (over - from) * h;
    if (from < over && j > from && j <= over) return -h;
    if (from > over && j >= over && j < from) return h;
    return 0;
  };
  const endDrag = () => {
    setDrag(null);
    setNoAnim(true);
    setTimeout(() => setNoAnim(false), 0);
  };
  const [view, setView] = useState(loadView);
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const toggleGroup = (name) => {
    const next = collapsed.includes(name) ? collapsed.filter((g) => g !== name) : [...collapsed, name];
    setCollapsed(next);
    saveCollapsed(next);
  };
  const [selId, setSelId] = useState(null);
  const [modal, setModal] = useState(null); // null | { id?, title, content, err } — hộp thoại (chế độ danh sách)
  const [inline, setInline] = useState(null); // null | { id, title, content, err } — sửa trực tiếp (chế độ liền nhau)
  const [sync, setSync] = useState({ busy: false, text: "", err: false });
  const [uploads, setUploads] = useState({}); // id ghi chú -> đã có audio tải lên
  const [trWord, setTrWord] = useState(null); // { text, anchor, id, hoverId } từ / đoạn đang dịch

  const current = notes.find((n) => n.id === selId) || notes[0] || null;
  useEffect(() => {
    if (current) hasUpload(current.id);
  }, [current && current.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Danh sách hiển thị theo nhóm: các khối liền nhau, flat là thứ tự hiển thị (dùng cho kéo thả)
  const blocks = groupBlocks(notes);
  const flat = blocks.flatMap((b) => b.items);
  const showGroupHeads = notes.some((n) => groupOf(n));
  const allGroups = useMemo(() => [...new Set(notes.map(groupOf).filter(Boolean))], [notes]);

  // Từ đã lưu -> tô sáng trong nội dung; cập nhật ngay khi lưu / xoá từ (kể cả ở tab khác)
  const [savedSrcs, setSavedSrcs] = useState(() => getWords().map((w) => w.src));
  const savedMatcher = useMemo(() => buildSavedMatcher(savedSrcs), [savedSrcs]);
  useEffect(() => {
    const refresh = () => setSavedSrcs(getWords().map((w) => w.src));
    const onStorage = (e) => {
      if (!e.key || e.key === WORDS_KEY) refresh();
    };
    window.addEventListener(WORDS_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(WORDS_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  // Esc: đóng hộp thoại hoặc huỷ sửa trực tiếp
  useEffect(() => {
    if (!modal && !inline) return;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (modal) setModal(null);
      else setInline(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modal, inline]);

  const openTranslate = (text, anchor, meta) =>
    text && setTrWord({ text, anchor, id: Date.now(), hoverId: meta && meta.hoverId });

  // ---- Đọc ghi chú bằng Gemini TTS ----
  // Các đoạn WAV (cache trên server) được ghép thành một file, phát bằng một trình phát có thanh tua.
  const [tts, setTts] = useState(null); // { noteId, busy } khi đang tải để đọc
  const [player, setPlayer] = useState(null); // { noteId, duration, cur, playing } khi có trình phát
  const ttsRef = useRef({ id: 0, audio: null, url: null, marks: null, ends: null, autoMarks: null, autoEnds: null, level: null, loop: null });
  const [level, setLevel] = useState(loadLevel);
  const levelRef = useRef(level);
  const [rate, setRate] = useState(loadRate);
  const rateRef = useRef(rate);
  rateRef.current = rate;
  levelRef.current = level;

  const changeRate = (v) => {
    setRate(v);
    saveRate(v);
    const a = ttsRef.current.audio;
    if (a) a.playbackRate = Number(v) || 1;
  };

  const changeLevel = (lv) => {
    setLevel(lv);
    levelRef.current = lv;
    saveLevel(lv); // áp dụng cho lần bấm đọc tiếp theo (audio đang phát đã tạo xong rồi)
    fetch(apiBase + "/notes-prefs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ level: lv }),
    }).catch(() => {}); // lưu trên máy chủ để trình duyệt khác dùng cùng trình độ, nên dùng lại được file đã có
  };
  // Lấy trình độ chung từ máy chủ khi mở trang (lỗi mạng thì giữ trình độ đã lưu trên máy này)
  useEffect(() => {
    let alive = true;
    fetch(apiBase + "/notes-prefs")
      .then((r) => r.json())
      .then((j) => {
        if (!alive || !j || !j.ok || !LEVELS.some((l) => l.id === j.level)) return;
        setLevel(j.level);
        levelRef.current = j.level;
        saveLevel(j.level);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Lặp lại một câu: phát từ đầu câu đến cuối câu, nghỉ LOOP_GAP ms rồi phát lại, đến khi dừng
  const [loopIdx, setLoopIdx] = useState(-1); // chỉ số câu đầu của đoạn đang lặp (trong danh sách flatSentences), -1 là không lặp
  const [loopLast, setLoopLast] = useState(-1); // chỉ số câu cuối của đoạn đang lặp
  const [editNote, setEditNote] = useState(null); // id ghi chú đang mở màn chỉnh câu
  // Esc: đóng màn chỉnh câu
  useEffect(() => {
    if (!editNote) return;
    const onKey = (e) => {
      if (e.key === "Escape") setEditNote(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editNote]);
  const clearLoop = () => {
    const r = ttsRef.current;
    if (r.loop) {
      clearInterval(r.loop.timer);
      clearTimeout(r.loop.to);
      r.loop = null;
    }
    setLoopIdx(-1);
    setLoopLast(-1);
  };
  const startLoop = (idx, lastIdx = idx, once = false) => {
    clearLoop();
    const r = ttsRef.current;
    const a = r.audio;
    if (!a || !r.marks || idx < 0 || idx >= r.marks.length) return;
    const start = r.marks[idx];
    const rawEnd = (r.ends && r.ends[lastIdx]) || r.marks[lastIdx + 1] || a.duration || start + 3;
    const end = Math.min(rawEnd + 0.1, isFinite(a.duration) && a.duration ? a.duration : rawEnd + 0.1); // +0.1s để không cụt đuôi câu
    const loop = { idx, last: lastIdx, start, end, once, wait: false, timer: null, to: null };
    r.loop = loop;
    if (!once) {
      setLoopIdx(idx);
      setLoopLast(lastIdx);
    }
    a.currentTime = start;
    playSafe(a);
    loop.timer = setInterval(() => {
      const au = ttsRef.current.audio;
      if (!au || ttsRef.current.loop !== loop) return clearLoop();
      if (loop.wait || (au.paused && !au.ended)) return;
      if (au.currentTime >= loop.end - 0.02 || au.ended) {
        if (loop.once) {
          clearLoop();
          au.pause();
          return;
        }
        au.pause();
        loop.wait = true;
        loop.to = setTimeout(() => {
          if (ttsRef.current.loop !== loop) return;
          loop.wait = false;
          au.currentTime = loop.start;
          playSafe(au);
        }, LOOP_GAP);
      }
    }, 30);
  };

  const stopSpeak = () => {
    ttsRef.current.id++;
    clearLoop();
    const { audio, url } = ttsRef.current;
    if (audio) {
      audio.pause();
      audio.ontimeupdate = audio.onloadedmetadata = audio.onplay = audio.onpause = audio.onended = null;
    }
    if (url) URL.revokeObjectURL(url);
    ttsRef.current.audio = null;
    ttsRef.current.url = null;
    ttsRef.current.marks = null;
    ttsRef.current.ends = null;
    setTts(null);
    setPlayer(null);
  };
  useEffect(() => stopSpeak, []); // dừng khi rời trang
  // Chạm sang ghi chú khác thì dừng đọc ghi chú đang phát
  const leaveNote = (id) => {
    if (player && player.noteId !== id) stopSpeak();
  };

  // Tải một đoạn WAV từ server (đã cache thì trả về ngay)
  const fetchChunk = async (noteId, index, text, level, speakers) => {
    const res = await fetch(apiBase + "/notes-tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: noteId, index, text, level, speakers: speakers || undefined }),
    });
    if (!(res.headers.get("content-type") || "").startsWith("audio/")) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || "Không đọc được nội dung.");
    }
    return res.arrayBuffer();
  };

  // Giải mã từng đoạn (WAV từ Gemini hoặc MP3 từ Google Translate) rồi ghép thành một WAV 24kHz 16-bit mono
  const toPcmWav = async (bufs) => {
    const RATE = 24000;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx({ sampleRate: RATE });
    try {
      const decoded = [];
      for (const b of bufs) decoded.push(await ctx.decodeAudioData(b.slice(0)));
      const total = decoded.reduce((n, d) => n + d.length, 0);
      const out = new ArrayBuffer(44 + total * 2);
      const dv = new DataView(out);
      const str = (off, t) => [...t].forEach((c, k) => dv.setUint8(off + k, c.charCodeAt(0)));
      str(0, "RIFF");
      dv.setUint32(4, 36 + total * 2, true);
      str(8, "WAVE");
      str(12, "fmt ");
      dv.setUint32(16, 16, true);
      dv.setUint16(20, 1, true);
      dv.setUint16(22, 1, true);
      dv.setUint32(24, RATE, true);
      dv.setUint32(28, RATE * 2, true);
      dv.setUint16(32, 2, true);
      dv.setUint16(34, 16, true);
      str(36, "data");
      dv.setUint32(40, total * 2, true);
      let off = 44;
      let t0 = 0; // thời điểm bắt đầu của đoạn đang xử lý (giây)
      const pauses = [];
      for (let n = 0; n < decoded.length; n++) {
        const d = decoded[n];
        const ch = d.getChannelData(0);
        if (n > 0) pauses.push({ a: t0, b: t0, dur: 0.5 }); // chỗ nối giữa hai đoạn luôn là ranh giới câu
        for (const p of findPauses(ch, RATE, t0)) pauses.push(p);
        for (let k = 0; k < ch.length; k++, off += 2) {
          const v = Math.max(-1, Math.min(1, ch[k]));
          dv.setInt16(off, Math.round(v < 0 ? v * 0x8000 : v * 0x7fff), true);
        }
        t0 += ch.length / RATE;
      }
      return { blob: new Blob([out], { type: "audio/wav" }), pauses, duration: total / RATE };
    } finally {
      ctx.close();
    }
  };

  // Gửi WAV đã ghép lên server để Gemini đọc thời điểm từng câu (giây). Lỗi hoặc tắt thì trả về null.
  const fetchGeminiTimes = async (noteId, lv, sentences, blob) => {
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      const res = await fetch(apiBase + "/notes-timing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: noteId, level: lv, sentences: sentences.map((x) => x.text), wav: btoa(bin) }),
      });
      const j = await res.json();
      if (!j.ok || !Array.isArray(j.marks) || j.marks.length !== sentences.length) return null;
      return { marks: j.marks, ends: j.ends };
    } catch {
      return null;
    }
  };

  // Ghi chú có audio tải lên hay không (cập nhật trạng thái nút)
  const hasUpload = async (noteId) => {
    try {
      const r = await fetch(apiBase + "/notes-audio-info?id=" + encodeURIComponent(noteId));
      const j = await r.json();
      const has = !!(j && j.ok && j.has);
      setUploads((u) => (u[noteId] === has ? u : { ...u, [noteId]: has }));
      return has;
    } catch {
      return false;
    }
  };

  // Phát audio đã tải lên thay cho Gemini TTS. Mốc: Gemini căn theo chính audio (cache theo nội dung câu);
  // nếu không căn được thì tính theo khoảng lặng của audio.
  const playUploaded = async (noteId, sentences, loopAt) => {
    stopSpeak();
    const mine = ttsRef.current.id;
    setTts({ noteId, busy: true });
    const lv = levelRef.current;
    try {
      const res = await fetch(apiBase + "/notes-audio?id=" + encodeURIComponent(noteId));
      if (!res.ok) throw new Error("Chưa có audio tải lên.");
      const bytes = await res.arrayBuffer();
      if (mine !== ttsRef.current.id) return;
      const url = URL.createObjectURL(new Blob([bytes]));
      const audio = new Audio(url);
      audio.playbackRate = Number(rateRef.current) || 1;
      ttsRef.current.audio = audio;
      ttsRef.current.url = url;
      ttsRef.current.level = lv;
      await new Promise((ok, bad) => {
        audio.onloadedmetadata = () => ok();
        audio.onerror = () => bad(new Error("Không mở được file audio."));
      });
      if (mine !== ttsRef.current.id) return;
      const duration = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const texts = sentences.map((x) => x.text);
      let mk = null;
      try {
        const j = await apiPost(apiBase, "/notes-upload-timing", { id: noteId, sentences: texts });
        if (j && j.ok && Array.isArray(j.marks) && j.marks.length === texts.length) mk = { marks: j.marks, ends: j.ends };
      } catch {
        mk = null;
      }
      if (mine !== ttsRef.current.id) return;
      if (!mk) {
        const dec = await decodeForPauses(bytes);
        if (dec) mk = computeMarks(sentences, dec.pauses, dec.duration);
      }
      console.log("[timing]", JSON.stringify({ src: mk ? "upload" : "none" }));
      if (mk) {
        ttsRef.current.autoMarks = mk.marks.slice();
        ttsRef.current.autoEnds = mk.ends.slice();
        applySentenceOverrides(noteId, lv, sentences, mk.marks, mk.ends, duration);
      }
      ttsRef.current.marks = mk ? mk.marks : null;
      ttsRef.current.ends = mk ? mk.ends : null;
      audio.ontimeupdate = () => setPlayer((p) => p && { ...p, cur: audio.currentTime });
      audio.onplay = () => setPlayer((p) => p && { ...p, playing: true });
      audio.onpause = () => setPlayer((p) => p && { ...p, playing: false });
      audio.onended = () => setPlayer((p) => p && { ...p, playing: false, cur: 0 });
      setTts(null);
      setPlayer({ noteId, duration, cur: 0, playing: false });
      if (loopAt && ttsRef.current.marks && loopAt.from < ttsRef.current.marks.length) {
        startLoop(loopAt.from, loopAt.to, !!loopAt.once);
      } else await audio.play();
    } catch (e) {
      if (mine === ttsRef.current.id) {
        stopSpeak();
        setSync({ busy: false, text: e.message || "Không đọc được.", err: true });
      }
    }
  };

  // Tải file audio của ghi chú lên máy chủ, rồi gọi Gemini lấy thời điểm từng câu
  const uploadAudio = async (note, file) => {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setSync({ busy: false, text: "File quá lớn (tối đa 15MB).", err: true });
      return;
    }
    setSync({ busy: true, text: "Đang tải audio lên…", err: false });
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      const up = await apiPost(apiBase, "/notes-audio", { id: note.id, ext, data: btoa(bin) });
      if (!up || !up.ok) throw new Error((up && up.error) || "Không tải được audio lên.");
      setUploads((u) => ({ ...u, [note.id]: true }));
      stopSpeak(); // audio đang phát không còn khớp với nội dung mới
      setSync({ busy: true, text: "Đang lấy mốc thời gian cho từng câu…", err: false });
      const flatS = flatSentences(note.content, detectSpeakers(note.content));
      const tm = await apiPost(apiBase, "/notes-upload-timing", { id: note.id, sentences: flatS.map((x) => x.text) });
      const ok = !!(tm && tm.ok);
      setSync({
        busy: false,
        text: ok ? "Đã tải audio và lấy mốc thời gian." : "Đã tải audio. Chưa lấy được mốc, sẽ tính theo khoảng lặng khi phát.",
        err: !ok,
      });
    } catch (e) {
      setSync({ busy: false, text: e.message || "Lỗi tải audio.", err: true });
    }
  };

  const removeUpload = async (note) => {
    const r = await apiPost(apiBase, "/notes-audio-remove", { id: note.id });
    if (r && r.ok) {
      setUploads((u) => ({ ...u, [note.id]: false }));
      stopSpeak();
      setSync({ busy: false, text: "Đã bỏ audio. Đọc sẽ dùng Gemini.", err: false });
    }
  };

  // Đọc một dãy đoạn văn bản thành một file có thanh tua; nếu ghi chú đã up audio thì phát audio đó
  const speakTexts = async (noteId, texts, speakers, sentences, loopAt) => {
    if (sentences && (await hasUpload(noteId))) return playUploaded(noteId, sentences, loopAt);
    stopSpeak();
    const mine = ttsRef.current.id;
    if (!texts.length) return;
    setTts({ noteId, busy: true });
    const lv = levelRef.current;
    try {
      const bufs = [];
      for (let k = 0; k < texts.length; k++) {
        bufs.push(await fetchChunk(noteId, k, texts[k], lv, speakers));
        if (mine !== ttsRef.current.id) return; // đã bấm dừng
      }
      const wav = await toPcmWav(bufs);
      if (mine !== ttsRef.current.id) return;
      const url = URL.createObjectURL(wav.blob);
      const audio = new Audio(url);
      audio.playbackRate = Number(rateRef.current) || 1; // giữ cao độ nhờ playbackRate
      ttsRef.current.audio = audio;
      ttsRef.current.url = url;
      ttsRef.current.level = lv;
      // Mốc theo khoảng nghỉ (để so sánh) và mốc Gemini đọc từ audio (dùng khi có); chỉ khi đọc cả ghi chú
      const pauseMk = sentences ? computeMarks(sentences, wav.pauses, wav.duration) : null;
      const gem = sentences ? await fetchGeminiTimes(noteId, lv, sentences, wav.blob) : null;
      if (mine !== ttsRef.current.id) return; // đã bấm dừng trong lúc chờ Gemini
      const mk = gem || pauseMk;
      console.log("[timing]", JSON.stringify({ src: gem ? "gemini" : "pause", pause: pauseMk && pauseMk.marks, gemini: gem && gem.marks }));
      if (mk) {
        ttsRef.current.autoMarks = mk.marks.slice();
        ttsRef.current.autoEnds = mk.ends.slice();
        applySentenceOverrides(noteId, lv, sentences, mk.marks, mk.ends, wav.duration);
      }
      ttsRef.current.marks = mk ? mk.marks : null;
      ttsRef.current.ends = mk ? mk.ends : null;
      audio.onloadedmetadata = () => {
        setPlayer((p) => p && { ...p, duration: isFinite(audio.duration) && audio.duration > 0 ? audio.duration : p.duration });
      };
      audio.ontimeupdate = () => setPlayer((p) => p && { ...p, cur: audio.currentTime });
      audio.onplay = () => setPlayer((p) => p && { ...p, playing: true });
      audio.onpause = () => setPlayer((p) => p && { ...p, playing: false });
      audio.onended = () => setPlayer((p) => p && { ...p, playing: false, cur: 0 });
      setTts(null);
      // loadedmetadata có thể đã phát từ lúc new Audio(url) (trước khi chờ Gemini căn thời gian) nên không còn gọi lại;
      // lấy độ dài trực tiếp: audio.duration nếu đã có, không thì độ dài WAV vừa ghép
      setPlayer({ noteId, duration: isFinite(audio.duration) && audio.duration > 0 ? audio.duration : wav.duration, cur: 0, playing: false });
      if (loopAt && ttsRef.current.marks && loopAt.from < ttsRef.current.marks.length) {
        if (audio.readyState < 1) await new Promise((res) => audio.addEventListener("loadedmetadata", res, { once: true }));
        startLoop(loopAt.from, loopAt.to, !!loopAt.once); // đọc xong thì lặp (hoặc chỉ phát một lần) đoạn được chọn
      } else await audio.play();
    } catch (e) {
      if (mine === ttsRef.current.id) {
        stopSpeak();
        setSync({ busy: false, text: e.message || "Không đọc được.", err: true });
      }
    }
  };

  // Đọc toàn bộ nội dung ghi chú (tách thành đoạn dưới 3000 ký tự để tiết kiệm yêu cầu)
  const speakNote = (note) => {
    const content = (note.content || "").trim();
    const speakers = detectSpeakers(content);
    // đoạn lớn để ít yêu cầu Gemini; hội thoại thì cắt theo dòng để giữ nhãn người nói
    return speakTexts(note.id, speakers ? dialogueChunks(content, 3000) : chunkText(content, 3000), speakers, flatSentences(note.content, speakers));
  };

  const togglePlay = () => {
    const r = ttsRef.current;
    const a = r.audio;
    if (!a) return;
    if (r.loop) {
      const lp = r.loop;
      // đang lặp: bấm dừng chỉ tạm dừng, vẫn giữ chế độ lặp
      if (!a.paused) {
        a.pause();
        return;
      }
      // bấm phát tiếp (kể cả lúc đang nghỉ giữa hai lần lặp): phát lại và tiếp tục lặp
      clearTimeout(lp.to);
      lp.wait = false;
      if (a.currentTime < lp.start || a.currentTime >= lp.end - 0.02) a.currentTime = lp.start;
      playSafe(a);
      return;
    }
    if (a.paused) a.play();
    else a.pause();
  };
  // Tua tới / lui theo câu (khi đọc cả ghi chú); đọc một câu lẻ thì tua 5 giây
  const stepSentence = (dir) => {
    const a = ttsRef.current.audio;
    if (!a) return;
    clearLoop();
    const marks = ttsRef.current.marks;
    const t = a.currentTime;
    let target;
    if (marks && marks.length > 1) {
      const i = sentenceAt(marks, t);
      if (dir > 0) target = i + 1 < marks.length ? marks[i + 1] : null;
      else target = i === 0 || t - marks[i] > 1.5 ? marks[i] : marks[i - 1]; // lui: về đầu câu hiện tại nếu đã nghe một lúc, ngược lại về câu trước
    } else target = t + dir * 5;
    if (target == null) return;
    target = Math.max(0, Math.min(target, (isFinite(a.duration) ? a.duration : target) - 0.05));
    a.currentTime = target;
    setPlayer((p) => p && { ...p, cur: target });
  };

  // Bấm nút lặp ở một câu: bật / tắt lặp. Chưa có audio của ghi chú thì tạo (đọc cả ghi chú, thường đã có cache) rồi lặp câu đó.
  const repeatSentence = (note, line, part) => {
    const speakers = detectSpeakers(note.content);
    const idx = flatSentences(note.content, speakers).findIndex((x) => x.line === line && x.part === part);
    if (idx < 0) return;
    const r = ttsRef.current;
    if (r.loop && r.loop.idx === idx && player && player.noteId === note.id) {
      clearLoop(); // bấm lại đúng câu đang lặp: tắt lặp và dừng
      r.audio && r.audio.pause();
      return;
    }
    if (player && player.noteId === note.id && r.audio && r.marks) {
      startLoop(idx, idx);
      return;
    }
    const content = (note.content || "").trim();
    speakTexts(note.id, speakers ? dialogueChunks(content, 3000) : chunkText(content, 3000), speakers, flatSentences(note.content, speakers), { from: idx, to: idx });
  };

  // Nghe một câu (phát một lần rồi dừng)
  const playSentenceOnce = (note, line, part) => {
    const speakers = detectSpeakers(note.content);
    const flatS = flatSentences(note.content, speakers);
    const idx = flatS.findIndex((x) => x.line === line && x.part === part);
    if (idx < 0) return;
    const r = ttsRef.current;
    if (player && player.noteId === note.id && r.audio && r.marks) {
      startLoop(idx, idx, true);
      return;
    }
    const content = (note.content || "").trim();
    speakTexts(note.id, speakers ? dialogueChunks(content, 3000) : chunkText(content, 3000), speakers, flatS, { from: idx, to: idx, once: true });
  };

  const playLine = (note, line) => {
    const speakers = detectSpeakers(note.content);
    const rg = lineRanges(note.content, speakers).get(line);
    if (!rg) return;
    const r = ttsRef.current;
    if (r.loop && r.loop.once && r.loop.idx === rg.from && r.loop.last === rg.to && player && player.noteId === note.id) {
      clearLoop(); // bấm lại khi đang đọc dòng này: dừng
      r.audio && r.audio.pause();
      return;
    }
    if (player && player.noteId === note.id && r.audio && r.marks) {
      startLoop(rg.from, rg.to, true);
      return;
    }
    const content = (note.content || "").trim();
    speakTexts(note.id, speakers ? dialogueChunks(content, 3000) : chunkText(content, 3000), speakers, flatSentences(note.content, speakers), { from: rg.from, to: rg.to, once: true });
  };

  // Bấm nút lặp ở một dòng: lặp cả dòng (từ câu đầu đến câu cuối của dòng)
  const repeatLine = (note, line) => {
    const speakers = detectSpeakers(note.content);
    const rg = lineRanges(note.content, speakers).get(line);
    if (!rg) return;
    const r = ttsRef.current;
    if (r.loop && r.loop.idx === rg.from && r.loop.last === rg.to && player && player.noteId === note.id) {
      clearLoop(); // bấm lại đúng dòng đang lặp: tắt lặp và dừng
      r.audio && r.audio.pause();
      return;
    }
    if (player && player.noteId === note.id && r.audio && r.marks) {
      startLoop(rg.from, rg.to);
      return;
    }
    const content = (note.content || "").trim();
    speakTexts(note.id, speakers ? dialogueChunks(content, 3000) : chunkText(content, 3000), speakers, flatSentences(note.content, speakers), rg);
  };

  // Lưu một mốc đã chỉnh (start hoặc end) của câu x trong ghi chú
  const saveSentenceOverride = (noteId, lv, x, patch) => {
    const all = loadEnds();
    const ek = epKey(noteId, lv);
    all[ek] = all[ek] || {};
    const key = x.line + "-" + x.part;
    all[ek][key] = { ...(all[ek][key] && all[ek][key].text === x.text ? all[ek][key] : {}), ...patch, text: x.text };
    saveEnds(all);
  };
  const restartLoopIfCovers = (n) => {
    const r = ttsRef.current;
    if (r.loop && n >= r.loop.idx && n <= r.loop.last) startLoop(r.loop.idx, r.loop.last);
  };
  // Đặt đầu câu n là vị trí đang nghe (phải trước cuối câu và sau đầu câu trước)
  const setSentenceStart = (note, n, x) => {
    const r = ttsRef.current;
    const a = r.audio;
    if (!x) return;
    if (!a || !r.marks || !r.ends || !player || player.noteId !== note.id) {
      setSync({ busy: false, text: "Bấm 🔊 Đọc ở ghi chú này trước, rồi đặt đầu/cuối câu tại vị trí đang nghe", err: true });
      return;
    }
    const start = a.currentTime;
    if (start >= r.ends[n] - 0.1 || (n > 0 && start <= r.marks[n - 1] + 0.1)) {
      setSync({ busy: false, text: "Đầu câu phải nằm trong câu này, sau câu trước", err: true });
      return;
    }
    saveSentenceOverride(note.id, r.level, x, { start });
    r.marks[n] = start;
    if (n > 0 && r.ends[n - 1] > start - 0.02) r.ends[n - 1] = Math.max(start - 0.02, r.marks[n - 1] + 0.05);
    restartLoopIfCovers(n);
    setPlayer((p) => p && { ...p });
  };
  // Đặt cuối câu n là vị trí đang nghe (phải sau đầu câu)
  const setSentenceEnd = (note, n, x) => {
    const r = ttsRef.current;
    const a = r.audio;
    if (!x) return;
    if (!a || !r.marks || !r.ends || !player || player.noteId !== note.id) {
      setSync({ busy: false, text: "Bấm 🔊 Đọc ở ghi chú này trước, rồi đặt đầu/cuối câu tại vị trí đang nghe", err: true });
      return;
    }
    const end = Math.min(a.currentTime, isFinite(a.duration) && a.duration ? a.duration : a.currentTime);
    if (end <= r.marks[n] + 0.1) {
      setSync({ busy: false, text: "Vị trí đang nghe phải nằm sau đầu câu này", err: true });
      return;
    }
    saveSentenceOverride(note.id, r.level, x, { end });
    r.ends[n] = end;
    restartLoopIfCovers(n);
    setPlayer((p) => p && { ...p });
  };
  // Bỏ mọi chỉnh của câu n, rồi dựng lại mốc từ mốc tự động + các chỉnh còn lại
  const clearSentenceOverride = (note, n, x, sentences) => {
    const r = ttsRef.current;
    const all = loadEnds();
    const ek = epKey(note.id, r.level);
    if (all[ek]) {
      delete all[ek][x.line + "-" + x.part];
      saveEnds(all);
    }
    if (r.autoMarks && r.autoEnds && r.audio) {
      r.marks = r.autoMarks.slice();
      r.ends = r.autoEnds.slice();
      applySentenceOverrides(note.id, r.level, sentences, r.marks, r.ends, isFinite(r.audio.duration) ? r.audio.duration : r.ends[r.ends.length - 1]);
    }
    restartLoopIfCovers(n);
    setPlayer((p) => p && { ...p });
  };

  // Cuộn câu đang đọc vào vùng nhìn thấy khi chuyển câu
  const curIdx = player && ttsRef.current.marks ? sentenceAt(ttsRef.current.marks, player.cur) : -1;
  useEffect(() => {
    if (curIdx < 0) return;
    const el = document.querySelector(".nt .cur");
    if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [curIdx]);

  // Phím cách: tạm dừng / phát tiếp audio đang đọc (không áp dụng khi đang gõ chữ hoặc đang mở hộp thoại)
  useEffect(() => {
    let swallow = false;
    const typing = (t) => !!t && (t.isContentEditable || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || (t.tagName === "INPUT" && t.type !== "range"));
    const onDown = (e) => {
      if ((e.code === "ArrowLeft" || e.code === "ArrowRight") && !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)) {
        // thanh tua (input range) tự dùng mũi tên nên không chen vào khi nó đang được focus
        if (!ttsRef.current.audio || typing(e.target) || (e.target && e.target.tagName === "INPUT") || document.querySelector(".nt .overlay")) return;
        e.preventDefault();
        stepSentence(e.code === "ArrowRight" ? 1 : -1);
        return;
      }
      // Mũi tên lên: bật lặp câu đang đọc; bấm lại khi đang lặp đúng câu đó thì tắt lặp.
      // Mũi tên xuống: dừng / phát tiếp (cùng logic với phím cách).
      if ((e.code === "ArrowUp" || e.code === "ArrowDown") && !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)) {
        const r = ttsRef.current;
        if (!r.audio || !r.marks || typing(e.target) || (e.target && e.target.tagName === "INPUT") || document.querySelector(".nt .overlay")) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        if (e.code === "ArrowDown") {
          togglePlay();
          return;
        }
        const i = sentenceAt(r.marks, r.audio.currentTime);
        if (r.loop && !r.loop.once && i >= r.loop.idx && i <= r.loop.last) clearLoop();
        else startLoop(i, i);
        return;
      }
      if (e.code !== "Space" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (!ttsRef.current.audio || typing(e.target) || document.querySelector(".nt .overlay")) return;
      e.preventDefault(); // không cuộn trang, không "bấm" nút đang được focus (nút Đọc sẽ dừng hẳn audio)
      e.stopPropagation();
      swallow = true;
      if (!e.repeat) togglePlay();
    };
    const onUp = (e) => {
      if (e.code !== "Space" || !swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keyup", onUp, true);
    return () => {
      window.removeEventListener("keydown", onDown, true);
      window.removeEventListener("keyup", onUp, true);
    };
  }, []);

  const seek = (t) => {
    clearLoop();
    const a = ttsRef.current.audio;
    if (a) a.currentTime = t;
    setPlayer((p) => p && { ...p, cur: t });
  };

  const speakButton = (note) => {
    const loading = tts && tts.noteId === note.id;
    const active = loading || (player && player.noteId === note.id);
    return (
      <>
      <button
        type="button"
        className="btn sm"
        onClick={() => (active ? stopSpeak() : speakNote(note))}
        disabled={loading && tts.busy}
      >
        {loading ? "Đang tải…" : active ? "■ Dừng" : "🔊 Đọc"}
      </button>
      <button type="button" className="btn sm" onClick={() => setEditNote(note.id)} title="Chỉnh thời gian từng câu">
        Chỉnh câu
      </button>
      <label className="btn sm" title="Tải file audio của ghi chú; khi đọc sẽ dùng file này thay cho Gemini">
        Up audio
        <input
          type="file"
          accept="audio/*"
          hidden
          onChange={(e) => {
            const f = e.target.files && e.target.files[0];
            e.target.value = "";
            if (f) uploadAudio(note, f);
          }}
        />
      </label>
      {uploads[note.id] && (
        <button type="button" className="btn sm" onClick={() => removeUpload(note)} title="Bỏ audio tải lên, đọc lại bằng Gemini">
          Bỏ audio
        </button>
      )}
      </>
    );
  };

  const commit = (list) => {
    const sorted = sortNotes(list);
    setNotes(sorted);
    saveNotes(sorted);
  };

  const changeView = (v) => {
    setView(v);
    saveView(v);
  };

  // Gọi máy chủ; lỗi mạng hoặc chưa cấu hình đồng bộ đều trả về { ok:false, error }
  const call = (path, body) =>
    apiPost(apiBase, path, body).catch(() => ({ ok: false, error: "Không kết nối được máy chủ." }));

  const report = (r, okText) =>
    setSync({ busy: false, text: r.ok ? okText : `Đã lưu trên máy này. ${r.error || "Chưa đồng bộ được."}`, err: !r.ok });

  // Lưu một ghi chú (thêm mới nếu không có id). Trả về chuỗi lỗi, hoặc "" nếu đã lưu.
  const saveNote = (draft) => {
    const title = draft.title.trim();
    if (!title) return "Hãy nhập tiêu đề.";
    const now = Date.now();
    const existing = draft.id ? notes.find((n) => n.id === draft.id) : null;
    const compare = draft.compare || "";
    const group = (draft.group || "").trim();
    const topPos = notes.length ? Math.min(...notes.map((n) => n.pos)) - 1 : 0;
    const note = existing
      ? { ...existing, title, content: draft.content, compare, group, updatedAt: now, createdAt: createdOf(existing) }
      : { id: newId(), title, content: draft.content, compare, group, updatedAt: now, createdAt: now, pos: topPos };
    commit(existing ? notes.map((n) => (n.id === note.id ? note : n)) : [note, ...notes]);
    setSelId(note.id);
    setSync({ busy: true, text: "Đang lưu…", err: false });
    const contentChanged = !existing || existing.content !== draft.content; // chỉ nội dung đổi mới làm audio cũ mất hiệu lực
    call("/notes-upsert", { note, contentChanged }).then((r) => report(r, "Đã đồng bộ lên Sheet ✓"));
    return "";
  };

  const submit = (e) => {
    e.preventDefault();
    const err = saveNote(modal);
    if (err) return setModal({ ...modal, err });
    setModal(null);
  };

  const inlineSave = () => {
    const err = saveNote(inline);
    if (err) return setInline({ ...inline, err });
    setInline(null);
  };

  const remove = async (note) => {
    if (!note || !window.confirm(`Xóa ghi chú "${note.title}"?`)) return;
    const id = note.id;
    commit(notes.filter((n) => n.id !== id));
    setSelId(null);
    setSync({ busy: true, text: "Đang xóa…", err: false });
    report(await call("/notes-remove", { id }), "Đã xóa trên Sheet ✓");
  };

  // Đồng bộ cả từ đã lưu và ghi chú
  const syncAll = async () => {
    setSync({ busy: true, text: "Đang đồng bộ…", err: false });
    const [w, n] = await Promise.all([syncNow(apiBase), syncNotesNow(apiBase)]);
    setNotes(sortNotes(loadNotes()));
    const s2 = syncSummary(w, n);
    setSync({ busy: false, text: s2.text, err: s2.err });
  };

  // Chuyển ghi chú ở vị trí from (trong danh sách hiển thị) sang nhóm toGroup, đứng trước ghi chú beforeId (null = cuối nhóm).
  // Đổi thứ tự trong cùng nhóm cũng dùng hàm này. Chỉ đồng bộ các ghi chú có vị trí hoặc nhóm thay đổi.
  const moveNote = (base, from, toGroup, beforeId) => {
    if (from < 0 || from >= base.length) return;
    const now = Date.now();
    const moved = base[from];
    const arr = base.filter((_, k) => k !== from);
    const at = beforeId ? arr.findIndex((n) => n.id === beforeId) : -1;
    arr.splice(at < 0 ? arr.length : at, 0, { ...moved, group: toGroup });
    const next = arr.map((n, k) => {
      const o = notes.find((x) => x.id === n.id);
      if (o && o.pos === k && groupOf(o) === groupOf(n)) return o;
      return { ...n, pos: k, updatedAt: now };
    });
    const changed = next.filter((n) => notes.find((x) => x.id === n.id) !== n);
    commit(next);
    if (!changed.length) return;
    setSync({ busy: true, text: "Đang lưu thứ tự…", err: false });
    // Đổi thứ tự / đổi nhóm không đổi nội dung nên không xoá audio đã cache
    Promise.all(changed.map((note) => call("/notes-upsert", { note, contentChanged: false }))).then((rs) => {
      const bad = rs.find((r) => !r.ok);
      report(bad || { ok: true }, "Đã đồng bộ thứ tự ✓");
    });
  };
  // Đổi chỗ trong cùng nhóm: đưa ghi chú ở from về vị trí to
  const reorder = (base, from, to) => {
    if (from === to || from < 0 || to < 0 || from >= base.length || to >= base.length) return;
    const arr = base.filter((_, k) => k !== from);
    const before = to < arr.length ? arr[to].id : null;
    moveNote(base, from, groupOf(base[from]), before);
  };

  const openEdit = (note) => setModal({ id: note.id, title: note.title, content: note.content || "", compare: note.compare || "", group: note.group || "", err: "" });

  // Nội dung có tô sáng từ đã lưu, bôi đen để dịch, rê chuột vào từ đã lưu để xem nghĩa (dùng chung cho cả hai chế độ)
  // Chặn sự kiện bôi đen / dịch khi bấm icon đọc câu
  const stopAll = (e) => e.stopPropagation();
  const renderText = (note, cls) => {
    const lines = (note.content || "").split("\n");
    const speakers = detectSpeakers(note.content);
    // câu đang đọc (chỉ khi đọc cả ghi chú này): tô sáng
    const marks = player && player.noteId === note.id ? ttsRef.current.marks : null;
    const hi = marks ? sentenceAt(marks, player.cur) : -1;
    const flat = flatSentences(note.content, speakers);
    const idxOf = new Map(flat.map((x, n) => [x.line + "-" + x.part, n]));
    const ranges = lineRanges(note.content, speakers);
    const cmpLines = String(note.compare || "").split("\n");
    return (
    <div
      className={cls}
      {...hoverSavedHandlers(openTranslate)}
      {...wordSelectHandlers({ onWord: openTranslate })}
      {...swipeSelectHandlers({ onWord: openTranslate })}
    >
      {lines.map((line, i) => {
        const rg = ranges.get(i);
        const cmp = cmpLines[i] && cmpLines[i].trim() ? cmpLines[i] : null;
        return (
        <div key={i} data-sub-seg="1">
          {splitSentences(line).map((part, k) => {
            const lead = part.match(/^\s*/)[0];
            const core = part.trim();
            return (
              <React.Fragment key={k}>
                {lead}
                {idxOf && idxOf.get(i + "-" + k) === hi ? (
                  <span className="cur">{highlightSaved(core, savedMatcher, note.id + "-" + i + "-" + k)}</span>
                ) : (
                  highlightSaved(core, savedMatcher, note.id + "-" + i + "-" + k)
                )}
                <button
                  type="button"
                  className={"snd" + (idxOf && loopIdx >= 0 && idxOf.get(i + "-" + k) === loopIdx && loopLast === loopIdx ? " on" : "")}
                  title="Lặp lại câu này"
                  aria-label="Lặp lại câu này"
                  onMouseDown={stopAll}
                  onMouseUp={stopAll}
                  onDoubleClick={stopAll}
                  onTouchStart={stopAll}
                  onTouchEnd={stopAll}
                  onClick={(e) => {
                    e.stopPropagation();
                    repeatSentence(note, i, k);
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m17 2 4 4-4 4" />
                    <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
                    <path d="m7 22-4-4 4-4" />
                    <path d="M21 13v1a4 4 0 0 1-4 4H3" />
                  </svg>
                </button>
              </React.Fragment>
            );
          })}
          {rg && (
            <button
              type="button"
              className={"snd snd-line" + (loopIdx === rg.from && loopLast === rg.to ? " on" : "")}
              title="Lặp lại cả dòng này"
              aria-label="Lặp lại cả dòng này"
              onMouseDown={stopAll}
              onMouseUp={stopAll}
              onDoubleClick={stopAll}
              onTouchStart={stopAll}
              onTouchEnd={stopAll}
              onClick={(e) => {
                e.stopPropagation();
                repeatLine(note, i);
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m17 2 4 4-4 4" />
                <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
                <path d="m7 22-4-4 4-4" />
                <path d="M21 13v1a4 4 0 0 1-4 4H3" />
              </svg>
            </button>
          )}
          {rg && (
            <button
              type="button"
              className="snd snd-line"
              title="Đọc cả dòng này"
              aria-label="Đọc cả dòng này"
              onMouseDown={stopAll}
              onMouseUp={stopAll}
              onDoubleClick={stopAll}
              onTouchStart={stopAll}
              onTouchEnd={stopAll}
              onClick={(e) => {
                e.stopPropagation();
                playLine(note, i);
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M7 4.5v15l12-7.5z" fill="currentColor" />
              </svg>
            </button>
          )}
          {cmp && <div className="cmp">{cmp}</div>}
        </div>
        );
      })}
    </div>
    );
  };

  // Màn chỉnh câu: tiêu đề + danh sách câu theo dòng; mỗi câu có thời gian và các nút Nghe / Đặt đầu / Đặt cuối / Bỏ chỉnh
  const renderSentenceEditor = (note) => {
    const speakers = detectSpeakers(note.content);
    const lines = (note.content || "").split("\n");
    const flat = flatSentences(note.content, speakers);
    const idxOf = new Map(flat.map((x, n) => [x.line + "-" + x.part, n]));
    const shownLv = ttsRef.current.level || level;
    const savedEnds = loadEnds()[epKey(note.id, shownLv)] || {};
    const ready = player && player.noteId === note.id && ttsRef.current.marks;
    const marks = ready ? ttsRef.current.marks : null;
    const ends = ready ? ttsRef.current.ends : null;
    const hi = ready ? sentenceAt(marks, player.cur) : -1;
    return (
      <div className="sed" role="dialog" aria-label="Chỉnh câu">
        <div className="sed-head">
          <span>Chỉnh câu · {flat.length} câu</span>
          <button type="button" className="sed-link" onClick={() => setEditNote(null)}>
            Xong
          </button>
        </div>
        <div className="sed-body">
          {lines.map((line, i) => {
            const parts = splitSentences(line)
              .map((part, k) => ({ k, core: part.trim(), n: idxOf.get(i + "-" + k) }))
              .filter((p) => p.n !== undefined && p.core);
            if (!parts.length) return null;
            return (
              <div key={i}>
                <div className="sed-line">Dòng {i + 1}</div>
                {parts.map(({ k, core, n }) => {
                  const x = flat[n];
                  const key = i + "-" + k;
                  const edited = !!savedEnds[key] && savedEnds[key].text === x.text;
                  const v = edited ? savedEnds[key] : {};
                  const s0 = marks ? marks[n] : undefined;
                  const e0 = ends ? ends[n] : undefined;
                  return (
                    <div key={k} className={"sed-row" + (hi === n ? " on" : "")}>
                      <div className="sed-text">{core}</div>
                      <div className="sed-time">
                        <span className={Number.isFinite(v.start) ? "yel" : ""}>{s0 !== undefined ? fmtMsWeb(s0) : "—"}</span>
                        {" → "}
                        <span className={Number.isFinite(v.end) ? "yel" : ""}>{e0 !== undefined && Number.isFinite(e0) ? fmtMsWeb(e0) : "—"}</span>
                        {edited ? " · đã chỉnh" : ""}
                      </div>
                      <div className="sed-acts">
                        <button type="button" onClick={() => playSentenceOnce(note, i, k)}>
                          ▶ Nghe
                        </button>
                        <button type="button" onClick={() => setSentenceStart(note, n, x)}>
                          ⇥ Đặt đầu
                        </button>
                        <button type="button" onClick={() => setSentenceEnd(note, n, x)}>
                          ⇤ Đặt cuối
                        </button>
                        {edited && (
                          <button type="button" className="clear" onClick={() => clearSentenceOverride(note, n, x, flat)}>
                            Bỏ chỉnh
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className={"nt" + (player ? " has-player" : "")}>
      <style>{CSS}</style>

      <div className="body">
        <div className="top">
          <Link className="btn" to="/">← Trang chủ</Link>
          <h1>Ghi chú</h1>
          <span className="sp" />
          <Select
            className="lvl-pick"
            value={level}
            onChange={changeLevel}
            title="Trình độ nghe: áp dụng cho lần đọc tiếp theo"
            options={LEVELS.map((l) => ({ value: l.id, label: `${l.id} · ${l.label}` }))}
          />
          <button type="button" className="btn" onClick={() => changeView(view === "split" ? "stack" : "split")}>
            {view === "split" ? "Xem liền nhau" : "Xem danh sách"}
          </button>
          <button type="button" className="btn pri" onClick={() => setModal({ title: "", content: "", err: "" })}>
            + Thêm
          </button>
          <button type="button" className="btn" onClick={syncAll} disabled={sync.busy}>
            Đồng bộ Sheet
          </button>
          {sync.text && <span className={"status" + (sync.err ? " err" : "")}>{sync.text}</span>}
        </div>
      {view === "stack" ? (
        <div className="stack">
          {notes.length === 0 && <div className="empty">Chưa có ghi chú. Bấm “+ Thêm” để tạo.</div>}
          {flat.map((n, i) => (
            <React.Fragment key={n.id}>
            {showGroupHeads && (i === 0 || groupOf(flat[i - 1]) !== groupOf(n)) && (
              <button type="button" className="ghead" onClick={() => toggleGroup(groupOf(n))} aria-expanded={!collapsed.includes(groupOf(n))}>
                <span className="gchev">{collapsed.includes(groupOf(n)) ? "▸" : "▾"}</span>
                <span>{groupOf(n) || NO_GROUP}</span>
                <span>{flat.filter((x) => groupOf(x) === groupOf(n)).length}</span>
              </button>
            )}
            {!collapsed.includes(groupOf(n)) && <div className="blk" key={n.id} onPointerDown={() => leaveNote(n.id)}>
              <h3>
                <span>{n.title}</span>
                <span className="sp" />
                {inline && inline.id === n.id ? (
                  <>
                    <button type="button" className="btn sm" onClick={() => setInline(null)}>
                      Hủy
                    </button>
                    <button type="button" className="btn sm pri" onClick={inlineSave}>
                      Lưu
                    </button>
                  </>
                ) : (
                  <>
                    {speakButton(n)}
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => setInline({ id: n.id, title: n.title, content: n.content || "", compare: n.compare || "", group: n.group || "", err: "" })}
                    >
                      Sửa
                    </button>
                    <button type="button" className="btn sm danger" onClick={() => remove(n)}>
                      Xóa
                    </button>
                  </>
                )}
              </h3>
              {inline && inline.id === n.id ? (
                <div className="inl">
                  <input
                    type="text"
                    autoFocus
                    aria-label="Tiêu đề"
                    placeholder="Tiêu đề *"
                    value={inline.title}
                    onChange={(e) => setInline({ ...inline, title: e.target.value, err: "" })}
                  />
                  <GroupPicker
                    value={inline.group || ""}
                    groups={allGroups}
                    onChange={(g) => setInline({ ...inline, group: g, err: "" })}
                  />
                  <textarea
                    aria-label="Nội dung"
                    placeholder="Nội dung"
                    rows={Math.max(4, (inline.content.split("\n").length) + 1)}
                    value={inline.content}
                    onChange={(e) => setInline({ ...inline, content: e.target.value })}
                  />
                  <textarea
                    aria-label="Đối chiếu"
                    placeholder="Đối chiếu (mỗi dòng tương ứng một dòng nội dung)"
                    rows={Math.max(3, (inline.compare || "").split("\n").length + 1)}
                    value={inline.compare || ""}
                    onChange={(e) => setInline({ ...inline, compare: e.target.value })}
                  />
                  {inline.err && <span className="status err">{inline.err}</span>}
                </div>
              ) : (
                editNote === n.id ? renderSentenceEditor(n) : renderText(n, "txt")
              )}
            </div>}
            </React.Fragment>
          ))}
        </div>
      ) : (
        <div className="split">
          <div
            className="list"
            ref={listRef}
            onDragOver={(e) => {
              // Vị trí tính theo offsetTop (không bị ảnh hưởng bởi hiệu ứng trượt của dòng).
              // Thả trong cùng nhóm thì đổi chỗ; thả lên tiêu đề / dòng của nhóm khác thì chuyển ghi chú sang nhóm đó.
              e.preventDefault();
              const el = listRef.current;
              if (!el || !drag) return;
              const y = e.clientY - el.getBoundingClientRect().top + el.scrollTop;
              let hit = null;
              el.querySelectorAll("[data-drop]").forEach((node) => {
                if (node.offsetTop <= y) hit = node;
              });
              if (!hit) return;
              const g = hit.dataset.group;
              const isItem = hit.dataset.kind === "item";
              let next;
              if (g === groupOf(flat[drag.from])) {
                const idx = isItem ? Number(hit.dataset.idx) : drag.gFrom;
                next = { ...drag, over: Math.min(drag.gTo, Math.max(drag.gFrom, idx)), move: false, toGroup: null, before: null };
              } else {
                const before = isItem ? flat[Number(hit.dataset.idx)].id : ((flat.find((n) => groupOf(n) === g) || {}).id || null);
                next = { ...drag, move: true, toGroup: g, before };
              }
              if (next.over !== drag.over || next.move !== drag.move || next.toGroup !== drag.toGroup || next.before !== drag.before) setDrag(next);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (drag) {
                if (drag.move) {
                  moveNote(flat, drag.from, drag.toGroup, drag.before);
                  // Nhóm đích đang thu gọn thì mở ra để thấy ghi chú vừa chuyển vào
                  if (collapsed.includes(drag.toGroup)) {
                    const next = collapsed.filter((g) => g !== drag.toGroup);
                    setCollapsed(next);
                    saveCollapsed(next);
                  }
                } else reorder(flat, drag.from, drag.over);
              }
              endDrag();
            }}
          >
            {notes.length === 0 && <div className="empty">Chưa có ghi chú. Bấm “+ Thêm” để tạo.</div>}
            {flat.map((n, i) => (
              <React.Fragment key={n.id}>
              {showGroupHeads && (i === 0 || groupOf(flat[i - 1]) !== groupOf(n)) && (
                <button
                  type="button"
                  className={"ghead" + (drag && drag.move && drag.toGroup === groupOf(n) ? " drop" : "")}
                  data-drop="1"
                  data-kind="head"
                  data-group={groupOf(n)}
                  onClick={() => toggleGroup(groupOf(n))}
                  aria-expanded={!collapsed.includes(groupOf(n))}
                >
                  <span className="gchev">{collapsed.includes(groupOf(n)) ? "▸" : "▾"}</span>
                  <span>{groupOf(n) || NO_GROUP}</span>
                  <span>{flat.filter((x) => groupOf(x) === groupOf(n)).length}</span>
                </button>
              )}
              {!collapsed.includes(groupOf(n)) && <div
                key={n.id}
                data-idx={i}
                data-drop="1"
                data-kind="item"
                data-group={groupOf(n)}
                className={"item" + (current && current.id === n.id ? " on" : "") + (drag && drag.from === i ? " dragging" : "") + (noAnim ? " noanim" : "") + (drag && drag.move && drag.before === n.id ? " drop-before" : "")}
                style={{ transform: `translateY(${dragShift(i)}px)` }}
                draggable
                onDragStart={(e) => {
                  const blk = blocks.find((b) => b.items.includes(n));
                  const gFrom = flat.indexOf(blk.items[0]);
                  setDrag({ from: i, over: i, h: e.currentTarget.getBoundingClientRect().height, gFrom, gTo: gFrom + blk.items.length - 1, move: false, toGroup: null, before: null });
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", n.id);
                }}
                onDragEnd={() => setDrag(null)}
                onClick={() => { leaveNote(n.id); setSelId(n.id); }}
              >
                <div className="pcol" style={{ display: "flex", alignItems: "center", flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                  <span className="grip" title="Kéo để đổi vị trí" aria-hidden="true" style={{ color: "#9aa0a6", fontSize: 12, cursor: "grab" }}>⋮⋮</span>
                </div>
                <div className="ibody">
                  <b>{n.title}</b>
                  <small>{fmtDate(createdOf(n))}</small>
                </div>
              </div>}
              </React.Fragment>
            ))}
          </div>

          <div className="view">
            {current ? (
              <>
                <h2>{current.title}</h2>
                <span className="muted">Ngày tạo: {fmtDate(createdOf(current))}</span>
                <span className="muted"> · Nhóm: {groupOf(current) || NO_GROUP}</span>
                <div className="actions">
                  {speakButton(current)}
                  <button type="button" className="btn" onClick={() => openEdit(current)}>
                    Sửa
                  </button>
                  <button type="button" className="btn danger" onClick={() => remove(current)}>
                    Xóa
                  </button>
                </div>
                {editNote === current.id ? renderSentenceEditor(current) : renderText(current, "content")}
              </>
            ) : (
              <div className="empty">Chọn một ghi chú bên trái.</div>
            )}
          </div>
        </div>
      )}
      </div>

      {player && (
        <div className="player">
          <button type="button" className="btn" onClick={() => stepSentence(-1)} title="Câu trước (←)" aria-label="Câu trước">
            ⏮
          </button>
          <button type="button" className="btn" onClick={togglePlay}>
            {player.playing ? "❚❚" : "▶"}
          </button>
          <button type="button" className="btn" onClick={() => stepSentence(1)} title="Câu sau (→)" aria-label="Câu sau">
            ⏭
          </button>
          <input
            type="range"
            min={0}
            max={player.duration || 0}
            step={0.1}
            value={Math.min(player.cur, player.duration || 0)}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="Tua"
          />
          <span className="muted">
            {fmtClock(player.cur)} / {fmtClock(player.duration)}
          </span>
          <Select
            className="rate-pick"
            dropUp
            value={rate}
            onChange={changeRate}
            title="Tốc độ phát"
            options={RATES.map((r) => ({ value: r, label: `${r}×` }))}
          />
          <button type="button" className="btn" onClick={stopSpeak}>
            ■
          </button>
        </div>
      )}

      {trWord && (
        <TranslatePopup
          key={trWord.id}
          apiBase={apiBase}
          text={trWord.text}
          anchor={trWord.anchor}
          hoverId={trWord.hoverId}
          onClose={() => setTrWord(null)}
        />
      )}

      {modal && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setModal(null)}>
          <form className="modal" onSubmit={submit}>
            <h3>{modal.id ? "Sửa ghi chú" : "Thêm ghi chú"}</h3>
            <label>
              Tiêu đề *
              <input type="text" autoFocus value={modal.title} onChange={(e) => setModal({ ...modal, title: e.target.value, err: "" })} />
            </label>
            <div className="fld">
              <span>Nhóm</span>
              <GroupPicker
                value={modal.group || ""}
                groups={allGroups}
                onChange={(g) => setModal({ ...modal, group: g, err: "" })}
              />
            </div>
            <label>
              Nội dung
              <textarea value={modal.content} onChange={(e) => setModal({ ...modal, content: e.target.value })} />
            </label>
            <label>
              Đối chiếu (mỗi dòng tương ứng một dòng nội dung)
              <textarea value={modal.compare || ""} onChange={(e) => setModal({ ...modal, compare: e.target.value })} />
            </label>
            {modal.err && <span className="status err">{modal.err}</span>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal(null)}>
                Hủy
              </button>
              <button type="submit" className="btn pri">
                Lưu
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default Notes;
