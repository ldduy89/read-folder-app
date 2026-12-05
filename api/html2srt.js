#!/usr/bin/env node
// Chuyển HTML transcript (YouTube, khung 'Transcript') thành file .srt
// Cách dùng: node html2srt.js transcript.html transcript.srt

const fs = require("fs");

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return String.fromCodePoint(code);
    }
    return ENTITIES[e] !== undefined ? ENTITIES[e] : m;
  });
}

// "h:mm:ss" hoặc "m:ss" -> số giây
function parseTime(text) {
  return text
    .trim()
    .split(":")
    .map((p) => parseInt(p, 10))
    .reduce((acc, v) => acc * 60 + v, 0);
}

function srtTime(sec) {
  let ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000);
  ms -= h * 3600000;
  const m = Math.floor(ms / 60000);
  ms -= m * 60000;
  const s = Math.floor(ms / 1000);
  ms -= s * 1000;
  const p2 = (n) => String(n).padStart(2, "0");
  return `${p2(h)}:${p2(m)}:${p2(s)},${String(ms).padStart(3, "0")}`;
}

function parseSegments(html) {
  const segments = [];
  const segRe = /<transcript-segment-view-model\b[^>]*>([\s\S]*?)<\/transcript-segment-view-model>/g;
  let seg;
  while ((seg = segRe.exec(html)) !== null) {
    const body = seg[1];

    // Mốc thời gian: <div class="... ytwTranscriptSegmentViewModelTimestamp ...">0:06</div>
    const tsMatch = body.match(
      /<div\b[^>]*class="[^"]*\bytwTranscriptSegmentViewModelTimestamp\b[^"]*"[^>]*>([\s\S]*?)<\/div>/
    );
    // Lời thoại: <span ... role="text">...</span>
    const textMatch = body.match(/<span\b[^>]*role="text"[^>]*>([\s\S]*?)<\/span>/);

    if (!tsMatch || !textMatch) continue;

    const text = decodeEntities(textMatch[1].replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;

    segments.push({ start: parseTime(decodeEntities(tsMatch[1])), text });
  }
  return segments;
}

// Mỗi đoạn kéo dài đến lúc đoạn kế tiếp bắt đầu (tối đa maxLen giây)
function toSrt(segments, maxLen = 10) {
  return segments
    .map((seg, i) => {
      let end = i + 1 < segments.length ? Math.min(segments[i + 1].start, seg.start + maxLen) : seg.start + maxLen;
      if (end <= seg.start) end = seg.start + 1;
      return `${i + 1}\n${srtTime(seg.start)} --> ${srtTime(end)}\n${seg.text}\n`;
    })
    .join("\n");
}

function main() {
  const [src, dst] = process.argv.slice(2);
  if (!src || !dst) {
    console.log("Cách dùng: node html2srt.js transcript.html transcript.srt");
    process.exit(1);
  }
  const html = fs.readFileSync(src, "utf8");
  const segments = parseSegments(html);
  if (segments.length === 0) {
    console.error("Không tìm thấy đoạn transcript nào. Kiểm tra lại file HTML.");
    process.exit(2);
  }
  fs.writeFileSync(dst, toSrt(segments), "utf8");
  console.log(`Đã ghi ${segments.length} đoạn vào ${dst}`);
}

if (require.main === module) main();

module.exports = { parseSegments, toSrt, srtTime, parseTime };
