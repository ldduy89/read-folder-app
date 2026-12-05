const fs = require('fs');
const cheerio = require('cheerio');

/**
 * Chuyển số giây (ví dụ 2.879) sang chuỗi HH:MM:SS.mmm
 */
function formatTimestamp(seconds) {
  const totalMs = Math.round(parseFloat(seconds) * 1000);
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;

  const pad = (n, len = 2) => String(n).padStart(len, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)}.${pad(ms, 3)}`;
}

/**
 * Đọc file HTML transcript và trả về chuỗi markdown
 */
function convertTranscript(html) {
  const $ = cheerio.load(html);
  const lines = [];

  $('span.transcript-segment').each((_, el) => {
    const $el = $(el);
    const start = $el.attr('data-start');

    // Lấy text, bỏ phần badge thời gian, gộp khoảng trắng thừa
    const $clone = $el.clone();
    $clone.find('.ts-badge').remove();
    const text = $clone.text().replace(/\s+/g, ' ').trim();

    if (start === undefined || !text) return;

    lines.push(`[${formatTimestamp(start)}] ${text}`);
  });

  return lines.join('\n');
}

// Sử dụng
const inputFile = process.argv[2] || 'transcript.html';
const outputFile = process.argv[3] || 'transcript.md';

const html = fs.readFileSync(inputFile, 'utf8');
const result = convertTranscript(html);

fs.writeFileSync(outputFile, result, 'utf8');
console.log(`Đã ghi ${result.split('\n').length} dòng vào ${outputFile}`);