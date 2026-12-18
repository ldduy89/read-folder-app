/* eslint-disable react-hooks/exhaustive-deps */
import React, { useEffect, useLayoutEffect, useState, useRef, useMemo } from "react";
import fileIcon from "./file.png";
import folderIcon from "./folder.png";
import "./App.css";
import ReactPlayer from "react-player";
import { getResume, setResume, clearResume, pruneResumeInFolder, RESUME_MAX_FRACTION } from "./resumePosition";
import _ from "lodash";
import Duration from "./Duration";
import { plainCueText, fadeOutMs } from "./assText";
import {
  buildAssLayer,
  buildSavedMatcher,
  highlightSaved,
  hoverSavedHandlers,
  wordSelectHandlers,
  swipeSelectHandlers,
  recentWordSelect,
  SUB_FONT_CHOICES,
  setSubFontFamily,
  basicSubStyle
} from "./assLayer";
import { getWords, WORDS_EVENT, WORDS_KEY } from "./translateLib";
import TranslatePopup from "./translatePopup";
import AddSubtitle from "./addSubtitle";
import BarButton from "./components/BarButton";
import MenuPanel from "./components/MenuPanel";
import TrackButton from "./components/TrackButton";
import { isTV, isTouch } from "./device";
import {
  ArrowBackIcon,
  CameraIcon,
  CcIcon,
  ClockIcon,
  FastForwardIcon,
  FontAaIcon,
  FullscreenExitIcon,
  FullscreenIcon,
  HeadphoneIcon,
  HeadphoneWhiteIcon,
  PanelHiddenIcon,
  PanelIcon,
  PauseIcon,
  PlayCircleIcon,
  PlayIcon,
  RepeatIcon,
  RewindIcon,
  SkipNextIcon,
  SkipPreviousIcon,
  SubtitlesIcon,
  TriangleLeftIcon,
  TriangleRightIcon,
  VolumeOffIcon,
  VolumeUpIcon
} from "./icons";
import { Link, useHistory } from "react-router-dom";
import { HiArrowsPointingIn, HiArrowsPointingOut } from "react-icons/hi2";

// Danh sách trong thư mục: thư mục lên trước, file sau (giữ thứ tự của server trong mỗi nhóm)
const foldersFirst = (list) => [...list.filter((d) => d.type !== "file"), ...list.filter((d) => d.type === "file")];

// Cuộn chỉ khung danh sách có thanh cuộn (không cuộn cả trang), để phần tử nằm giữa khung
const centerInScroll = (el) => {
  const isScrollable = (n) => {
    const oy = getComputedStyle(n).overflowY;
    return (oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight;
  };
  const docEl = document.scrollingElement || document.documentElement;
  const docScrollable = docEl.scrollHeight > docEl.clientHeight;
  // Khung cuộn trong cùng chứa file (nếu có)
  let p = el.parentElement;
  while (p && p !== document.body && !isScrollable(p)) p = p.parentElement;
  if (p && p !== document.body) {
    const pr = p.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    p.scrollTop += er.top + er.height / 2 - (pr.top + pr.height / 2);
  } else if (docScrollable) {
    // Không có khung cuộn riêng: thẻ body/trang là thứ đang cuộn -> căn file giữa màn hình
    const r = el.getBoundingClientRect();
    docEl.scrollTop += r.top + r.height / 2 - window.innerHeight / 2;
    return;
  }
  // Các khung cuộn cha khác: chỉ cuộn nếu file nằm ngoài vùng nhìn của khung đó
  for (let q = p ? p.parentElement : el.parentElement; q && q !== document.body; q = q.parentElement) {
    if (!isScrollable(q)) continue;
    const qr = q.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top < qr.top || r.bottom > qr.bottom) el.scrollIntoView({ block: "nearest" });
  }
  // Cuối cùng: nếu file vẫn nằm ngoài màn hình thì cuộn trang để đưa về giữa
  const r2 = el.getBoundingClientRect();
  if (docScrollable && (r2.top < 0 || r2.bottom > window.innerHeight)) {
    docEl.scrollTop += r2.top + r2.height / 2 - window.innerHeight / 2;
  }
};

// Cue đang hiển thị được giữ trong store (không phải state của Home): đổi cue không làm Home render lại.
const makeCueStore = (init = []) => ({
  value: init,
  listeners: new Set(),
  set(v) {
    if (v === this.value) return;
    this.value = v;
    this.listeners.forEach((fn) => fn(v));
  },
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
});
const cueStore = makeCueStore();
const cueStore2 = makeCueStore();
// Dòng đang phát và khoảng trống giữa sub: chỉ khung danh sách (CueRows) đăng ký, không làm Home render
const cueIndexStore = makeCueStore(-1);
const gapStore = makeCueStore(null);

// Khung danh sách cue: tự đăng ký dòng đang phát và khoảng trống, nên đổi dòng chỉ render lại khung này
// Chapter: mỗi dòng dạng "* Tên (Nghĩa) — [[mm:ss](link&t=giây)]"
const timeToSec = (t) => t.split(":").reduce((acc, v) => acc * 60 + Number(v), 0);
const parseChapters = (text) => {
  const out = [];
  String(text || "")
    .split("\n")
    .forEach((raw) => {
      const line = raw.trim().replace(/^[*\-•]\s*/, "");
      const m = line.match(/\[\[(\d{1,2}(?::\d{2}){1,2})\]|(\d{1,2}:\d{2}(?::\d{2})?)/);
      if (!m) return;
      const tp = line.match(/[?&]t=(\d+)/);
      const start = tp ? Number(tp[1]) : timeToSec(m[1] || m[2]);
      const head = line.slice(0, m.index).replace(/[\s—–\-\[]+$/, "").trim(); // bỏ dấu gạch, khoảng trắng và "[" còn sót lại trước mốc thời gian
      const vi = head.match(/\(([^()]*)\)\s*$/);
      const title = vi ? head.slice(0, vi.index).trim() : head;
      if (!title) return;
      out.push({ title, vi: vi ? vi[1].trim() : "", start });
    });
  return out;
};
const fmtChapterTime = (sec) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = Math.floor(sec % 60);
  const p = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${p(h)}:${p(m)}:${p(ss)}` : `${p(m)}:${p(ss)}`;
};
const CHAP_BTN = {
  padding: "4px 10px",
  background: "none",
  border: "1px solid #444",
  borderRadius: 6,
  color: "#ccc",
  cursor: "pointer",
  font: "inherit",
  fontSize: 13,
};

function CueRows({ cueList, audioOnly, fsSide, touch, seekToCue, savedMatcher, formatClock, loopIndex, toggleLoop, chapters = [], seekToChapter }) {
  const cueIndex = useStoreValue(cueIndexStore);
  const gap = useStoreValue(gapStore);
  // Chapter nằm giữa các câu: chapter có mốc trong khoảng (câu trước, câu này] được chèn trước câu này
  const lowerOf = (i) => (i > 0 ? cueList[i - 1].start : -Infinity);
  const chaptersBefore = (i) => chapters.filter((ch) => ch.start > lowerOf(i) && ch.start <= cueList[i].start);
  const chaptersAfter = cueList.length ? chapters.filter((ch) => ch.start > cueList[cueList.length - 1].start) : [];
  const chapterRow = (ch, key) => (
    <div
      key={key}
      onClick={() => seekToChapter && seekToChapter(ch)}
      title="Chapter: bấm để phát từ đây"
      style={{
        padding: "8px 10px",
        margin: "6px 0",
        cursor: "pointer",
        background: "#4a3b10",
        borderTop: "1px solid #ffd700",
        borderBottom: "1px solid #ffd700",
        color: "#ffd700",
      }}
    >
      <div style={{ fontWeight: 600 }}>{ch.title}</div>
      <div style={{ fontSize: "12px", opacity: 0.85 }}>
        {fmtChapterTime(ch.start)}
        {ch.vi ? ` · ${ch.vi}` : ""}
      </div>
    </div>
  );
  return (
    <>
      {cueList.map((cue, i) => (
        <React.Fragment key={i}>
          {chaptersBefore(i).map((ch, k) => chapterRow(ch, "ch" + i + "_" + k))}
          {gap && gap.next === i && (
            <div
              title="Còn bao lâu đến sub tiếp theo"
              style={{ height: 3, margin: "6px 10px 0", background: "#333", borderRadius: 2, overflow: "hidden" }}
            >
              <div id="gap_bar" style={{ height: "100%", width: `${gap.p * 100}%`, background: "#ffd700", transition: "width .25s linear" }} />
            </div>
          )}
          <div
            id={`cue_${i}`}
            onClick={audioOnly ? undefined : () => seekToCue(cue)} // chỉ nghe: bấm vào chữ để tô đen / dịch, đi tới câu bằng nút riêng
            style={{
              padding: "6px 10px",
              cursor: audioOnly ? "default" : "pointer",
              display: "flex",
              alignItems: "flex-start",
              gap: "8px",
              borderLeft: `3px solid ${i === cueIndex ? "#ffd700" : "transparent"}`,
              background: i === cueIndex ? "#2c2c2c" : "transparent",
              color: i === cueIndex ? "#fff" : "#aaa"
            }}
          >
            <div style={{ flex: 1 }}>
              <span style={{ color: "#777", fontSize: fsSide ? "10px" : "12px", marginRight: "8px" }}>{formatClock(cue.start)}</span>
              <span data-sub-seg="1" style={audioOnly ? { cursor: "text", userSelect: "text", WebkitUserSelect: "text" } : undefined}>
                {highlightSaved(cue.text, savedMatcher, "c" + i)}
              </span>
            </div>
            {audioOnly && (
              <button
                type="button"
                title="Phát video từ câu này"
                onClick={(e) => {
                  e.stopPropagation();
                  seekToCue(cue);
                }}
                style={{
                  flexShrink: 0,
                  width: fsSide ? (touch ? "28px" : "22px") : touch ? "36px" : "28px",
                  height: fsSide ? (touch ? "28px" : "22px") : touch ? "36px" : "28px",
                  borderRadius: "50%",
                  border: "1px solid #5aa564",
                  background: "transparent",
                  color: "#7fcf8a",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  lineHeight: 1,
                  fontSize: "13px",
                  padding: 0,
                  cursor: "pointer"
                }}
              >
                ▶
              </button>
            )}
            <button
              type="button"
              title="Lặp lại câu này"
              aria-pressed={i === loopIndex}
              onClick={(e) => {
                e.stopPropagation();
                toggleLoop(i);
              }}
              style={{
                flexShrink: 0,
                width: fsSide ? (touch ? "28px" : "22px") : touch ? "36px" : "28px",
                height: fsSide ? (touch ? "28px" : "22px") : touch ? "36px" : "28px",
                borderRadius: "50%",
                border: "1px solid " + (i === loopIndex ? "#ffd700" : "#444"),
                background: i === loopIndex ? "#ffd700" : "transparent",
                color: i === loopIndex ? "#000" : "#888",
                fontSize: "14px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                lineHeight: 1,
                padding: 0,
                cursor: "pointer"
              }}
            >
              ⟲
            </button>
          </div>
        </React.Fragment>
      ))}
      {chaptersAfter.map((ch, k) => chapterRow(ch, "chend" + k))}
    </>
  );
}

function useStoreValue(store) {
  const [v, setV] = useState(store.value);
  useEffect(() => store.subscribe(setV), [store]);
  return v;
}

const EMPTY_CUES = [];
// Component hiển thị sub: tự đăng ký cue từ store, nên đổi cue chỉ render lại chính nó.
// Cue có toạ độ (\\pos / \\move) trong nội dung: hiển thị theo toạ độ, không đi kiểu trượt
const hasPosCue = (c) => /\\(pos|move)\s*\(/.test((c && c.text) || "");
const SubtitleLayer = React.memo(function SubtitleLayer({ meta, rect, secondaryOn, controlsHidden, posMode, saved, hover, onGrab, onWord, getTime }) {
  // posMode "only": chỉ vẽ các cue có toạ độ (phần còn lại do kiểu trượt lo)
  const keep = (list) => (posMode === "only" ? list.filter(hasPosCue) : list);
  const cues = keep(useStoreValue(cueStore));
  const cues2 = keep(useStoreValue(cueStore2));
  return (
    buildAssLayer(cues, meta, rect, {
      secondary: secondaryOn ? cues2 : EMPTY_CUES,
      controlsHidden,
      onGrab,
      saved,
      hover,
      onWord,
      getTime
    }) || null
  );
});

// Kiểu "trượt lên": mỗi câu trượt lên từ dưới, bắt đầu trước giờ bắt đầu của câu 0.4s; hiện tối đa 3 câu cùng lúc
const SLIDE_LEAD = 0.4;
const SLIDE_MAX = 3;
const plainSubText = (t) =>
  String(t || "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/<[^>]+>/g, "")
    .trim();
const SlideSubtitleLayer = React.memo(function SlideSubtitleLayer({ rect, lang, secondary, controlsHidden, saved, hover, onWord }) {
  const [lines, setLines] = useState([]);
  const itemRefs = useRef(new Map());
  const colRef = useRef(null); // khối chứa toàn bộ dòng: trượt lên như một đoạn văn
  const lastRef = useRef(null); // {key, dist}: khoảng cách từ đáy dòng cuối tới đáy khối (để đo độ dịch)
  useEffect(() => {
    if (!lang && !secondary) return undefined;
    const tracks = new Map(); // 1 = sub chính, 2 = sub phụ
    let timer = null;
    let tick = null;
    let tries = 0;
    let lastKey = "";
    const check = () => {
      const videoEl = document.getElementsByTagName("video")[0];
      if (!videoEl) return;
      const t = videoEl.currentTime;
      const all = [];
      const byStart = (a, b) => a.startTime - b.startTime;
      // Giới hạn 3 dòng tính riêng cho từng sub: dòng thứ 4 của sub nào thì dòng cũ nhất của sub đó bị ẩn.
      // Dòng sắp đến giờ (trong 0.4s) trượt lên từ dưới nhưng chưa tính vào giới hạn.
      tracks.forEach((track, src) => {
        if (!track.cues) return;
        const started = [];
        const entering = [];
        Array.from(track.cues).forEach((c) => {
          if (hasPosCue(c)) return; // cue có toạ độ do kiểu thường vẽ
          if (c.startTime <= t) started.push(c);
          else if (c.startTime - SLIDE_LEAD <= t) entering.push(c);
        });
        started.sort(byStart).slice(-SLIDE_MAX).forEach((c) => all.push({ src, c }));
        entering.sort(byStart).forEach((c) => all.push({ src, c }));
      });
      all.sort((a, b) => a.c.startTime - b.c.startTime || a.src - b.src);
      const picked = all
        .map(({ src, c }) => ({
          key: `${src}-${c.startTime}-${c.endTime}-${c.id || ""}`,
          text: plainSubText(c.text),
          active: t >= c.startTime && t < c.endTime,
        }))
        .filter((x) => x.text);
      const k = picked.map((x) => `${x.key}${x.active ? "*" : ""}`).join("|");
      if (k !== lastKey) {
        lastKey = k;
        setLines(picked);
      }
    };
    const attach = () => {
      const videoEl = document.getElementsByTagName("video")[0];
      const list = videoEl && videoEl.textTracks ? Array.from(videoEl.textTracks) : [];
      if (lang && !tracks.has(1)) {
        const tr = list.find((x) => x.language === lang);
        if (tr) {
          tr.mode = "hidden"; // hidden vẫn tải đủ cue, chỉ không để trình duyệt tự vẽ
          tracks.set(1, tr);
        }
      }
      if (secondary && !tracks.has(2)) {
        const tr = list.find((x) => x.language === secondary);
        if (tr) {
          tr.mode = "hidden";
          tracks.set(2, tr);
        }
      }
      if (tracks.size && !tick) tick = setInterval(check, 50);
      const done = (!lang || tracks.has(1)) && (!secondary || tracks.has(2));
      if (!done && tries++ < 120) timer = setTimeout(attach, 500);
    };
    attach();
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
      setLines([]);
    };
  }, [lang, secondary]);

  // Cả khối trượt lên cùng một tốc độ. Khi có dòng mới ở đáy, khối được dịch xuống đúng bằng phần chiều cao
  // dòng mới rồi trượt về vị trí, trong SLIDE_LEAD giây (đúng lúc dòng đó đến giờ hiện).
  useLayoutEffect(() => {
    const col = colRef.current;
    if (!col) return;
    const distOf = (el) => col.offsetHeight - (el.offsetTop + el.offsetHeight);
    const prev = lastRef.current;
    const prevEl = prev && itemRefs.current.get(prev.key);
    if (prevEl) {
      const shift = distOf(prevEl) - prev.dist;
      if (Math.abs(shift) > 0.5) {
        col.style.transition = "none";
        col.style.transform = `translateY(${shift}px)`;
        void col.offsetHeight;
        col.style.transition = `transform ${SLIDE_LEAD}s ease-out`;
        col.style.transform = "";
      }
    }
    const last = lines[lines.length - 1];
    const lastEl = last && itemRefs.current.get(last.key);
    lastRef.current = lastEl ? { key: last.key, dist: distOf(lastEl) } : null;
  }, [lines]);

  if (!rect || lines.length === 0) return null;
  const unit = rect.width / 36; // cỡ chữ cơ bản, cùng công thức với sub thường
  const bs = basicSubStyle(unit);
  const viewH = Math.round((unit * bs.lineHeight + unit * 0.08 + 4) * 3); // khung cố định cao đúng 3 dòng
  return (
    <>
      <style>{`.slide-sub{text-align:center;white-space:pre-wrap;max-width:90%;margin-top:4px}`}</style>
      <div
        style={{
          position: "absolute",
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          alignItems: "center",
          // Thanh điều khiển đang hiện: nâng phụ đề lên trên thanh (cùng cách với sub thường); ẩn thì hạ xuống sát đáy
          paddingBottom: controlsHidden
            ? rect.height * 0.06
            : `calc(var(--width-bar, 50px) + var(--bar-gap, 0px) + ${Math.max(10, Math.round(rect.height * 0.03))}px)`,
          transition: "padding-bottom .25s ease-in",
          boxSizing: "border-box",
          overflow: "hidden",
          pointerEvents: "none",
          zIndex: controlsHidden ? 35 : 15,
        }}
      >
        <div style={{ position: "relative", width: "100%", height: viewH, flexShrink: 0, overflow: "hidden", pointerEvents: "none" }}>
          <div
            ref={colRef}
            style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", flexDirection: "column", alignItems: "center", pointerEvents: "none" }}
          >
            {lines.map((l) => (
              <div
                key={l.key}
                ref={(el) => (el ? itemRefs.current.set(l.key, el) : itemRefs.current.delete(l.key))}
                className="slide-sub"
                data-sub-seg="1"
                style={{
                  ...basicSubStyle(unit),
                  ...(l.active ? { outline: "1px solid rgba(255,204,0,0.9)" } : { filter: "brightness(0.8)" }),
                  pointerEvents: "auto",
                  userSelect: "text",
                  WebkitUserSelect: "text",
                  cursor: "text",
                  touchAction: "none",
                }}
                {...(onWord ? wordSelectHandlers({ onWord }) : {})}
                {...(onWord ? swipeSelectHandlers({ onWord }) : {})}
                {...(onWord && hover ? hoverSavedHandlers(onWord) : {})}
              >
                {saved ? highlightSaved(l.text, saved, l.key) : l.text}
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
});

// Vị trí phát tách khỏi state của Home: chỉ các thành phần hiển thị thời gian đăng ký vào đây,
// nên mỗi lần tiến trình đổi không làm Home render lại (kéo theo cả giao diện).
const playbackStore = {
  played: 0,
  listeners: new Set(),
  set(v) {
    this.played = v;
    this.listeners.forEach((fn) => fn(v));
  },
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
};

// Khi thanh điều khiển đang ẩn thì không cập nhật; hiện lại thì đồng bộ một lần với vị trí hiện tại.
function usePlayedPosition(hidden) {
  const [played, setPlayed] = useState(playbackStore.played);
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  useEffect(
    () =>
      playbackStore.subscribe((v) => {
        if (!hiddenRef.current) setPlayed(v);
      }),
    []
  );
  useEffect(() => {
    if (!hidden) setPlayed(playbackStore.played);
  }, [hidden]);
  return played;
}

function ProgressSeek({ seeking, seekingLine, hidden }) {
  const played = usePlayedPosition(hidden);
  return <div className="v-progressSeek" style={{ width: `${(seeking ? seekingLine : played) * 100}%` }}></div>;
}

function CurrentTime({ duration, seeking, seekingLine, hidden }) {
  const played = usePlayedPosition(hidden);
  return <Duration seconds={duration * (seeking ? seekingLine : played)}></Duration>;
}

// Xoay màn hình theo toàn màn hình (điện thoại / máy tính bảng): vào full -> khoá ngang, thoát -> khoá dọc rồi trả lại tự xoay.
// Chỉ chạy ở trình duyệt có screen.orientation.lock (Chrome / Firefox Android); iPhone không hỗ trợ nên bỏ qua êm.
const orient = () => (typeof window !== "undefined" && window.screen && window.screen.orientation) || null;
const lockOrient = (type) => {
  const o = orient();
  if (!o || !o.lock) return Promise.resolve();
  try {
    return o.lock(type).catch(() => {});
  } catch (e) {
    return Promise.resolve();
  }
};
const unlockOrient = () => {
  const o = orient();
  try {
    if (o && o.unlock) o.unlock();
  } catch (e) {}
};

const Home = (props) => {
  const playerRef = useRef(null);
  const currentRef = useRef(null);
  let history = useHistory();
  let hostname = window.location.hostname;
  let rootPath = decodeURIComponent(window.location.pathname);
  const fullPathRoot = _.filter(rootPath.split("/"), (root) => !!root);
  let root = _.first(fullPathRoot) || "";
  let fileNameUrl = _.last(fullPathRoot) || "";
  let pathName = _.drop(_.clone(fullPathRoot)).join("/");
  let backRootPath = _.dropRight(_.clone(fullPathRoot)).join("/");
  let pathViewFile = fullPathRoot.join("/");
  const fName = props?.location?.state?.folder;

  const queryParams = new URLSearchParams(window.location.search);
  const type = queryParams.get("type");
  const publicURL = `http://${hostname}:80/public/`;
  const subtitlesURL = `http://${hostname}:80/subtitles/`;
  const subtitlesStyleURL = `http://${hostname}:80/subtitles-style/`;
  const trasksURL = `http://${hostname}:80/trasks/`;
  const pickURL = `http://${hostname}:80/pick/`;
  const audiosURL = `http://${hostname}:80/audios/`;
  const mediaPrepareURL = `http://${hostname}:80/media-prepare/`;
  const mediaURL = `http://${hostname}:80/media-file/`;
  const audioPrepareURL = `http://${hostname}:80/audio-prepare/`;
  const audioFileURL = `http://${hostname}:80/audio-file/`;
  const sample_video = document.getElementById("sample_video");
  const video = document.getElementsByTagName("video")[0];
  const textTracks = _.get(video, "textTracks", null);
  const stateInit = {
    pip: false,
    playing: true,
    controls: false,
    light: false,
    volume: 1,
    muted: false,
    played: 0,
    loaded: 0,
    duration: 0,
    playbackRate: (() => {
      try {
        const r = parseFloat(localStorage.getItem("playbackRate"));
        return r >= 0.25 && r <= 3 ? r : 1.0;
      } catch (e) {
        return 1.0;
      }
    })(),
    loop: false
  };

  const [folders, setFolders] = useState([]);
  const [filesOfParent, setFilesOfParent] = useState([]);
  const [subtitles, setSubtitles] = useState(null);
  const [trWord, setTrWord] = useState(null); // { text, anchor, id } từ / đoạn sub đang dịch
  // Mở cửa sổ dịch cho một từ / đoạn (bấm chọn, rê chuột lên từ đã lưu, Ctrl+C+C)
  const openTranslate = (text, anchor, meta) => text && setTrWord({ text, anchor, id: Date.now(), hoverId: meta && meta.hoverId });
  // Từ đã lưu -> tô sáng trong sub; cập nhật ngay khi lưu / xoá từ (cả ở tab khác)
  const [savedSrcs, setSavedSrcs] = useState(() => getWords().map((w) => w.src));
  const savedMatcher = React.useMemo(() => buildSavedMatcher(savedSrcs), [savedSrcs]);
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

  // Nhấn Ctrl+C (Cmd+C trên Mac) hai lần trong 600ms khi đang bôi đen chữ -> dịch đoạn đang chọn (giống chế độ Ctrl+C+C của extension)
  useEffect(() => {
    let last = 0;
    const onKey = (e) => {
      if (e.repeat || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || e.code !== "KeyC") return;
      const tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const now = Date.now();
      if (now - last > 600) {
        last = now;
        return;
      }
      last = 0;
      const sel = window.getSelection && window.getSelection();
      const text = sel && sel.rangeCount ? sel.toString().trim() : "";
      if (!text) return;
      const r = sel.getRangeAt(0).getBoundingClientRect();
      setTrWord({ text: text.slice(0, 1000), anchor: { x: r.left, y: r.bottom, top: r.top }, id: Date.now() });
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  const [fileName, setFileName] = useState("");
  const [nextFile, setNextFile] = useState("");
  const [previousFile, setPreviousFile] = useState("");
  const [hide, setHide] = useState(false);
  const [boxTracks, setBoxTracks] = useState(false);
  const [state, setState] = useState(stateInit);
  const [isFullSreen, setIsFullSreen] = useState(false);
  const [indexFile, setIndexFile] = useState(null);
  const [indexSub, setIndexSub] = useState(0);
  const [subDelay, setSubDelay] = useState(0); // độ trễ phụ đề (giây). Dương = phụ đề hiện trễ hơn
  // TV: điều khiển kiểu remote (di chuyển chuột để chọn). PC/khác: dùng chuột bình thường.
  const isMouse = !isTV();
  const touch = isMouse && isTouch(); // điện thoại / máy tính bảng: nút to hơn, chạm hai bên video để tua
  // Kích thước cửa sổ: màn hình dọc hoặc hẹp thì xếp video ở trên, khung phụ đề ở dưới
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);
  // Cảm ứng + đang full screen: khung sub nằm bên cạnh video (xếp ngang), có nút đóng / mở
  const fsSide = touch && isFullSreen;
  const [sideOpen, setSideOpen] = useState(() => {
    try {
      return localStorage.getItem("fsSideOpen") === "1";
    } catch (e) {
      return false;
    }
  });
  const toggleSide = () => {
    setSideOpen((v) => {
      try {
        localStorage.setItem("fsSideOpen", v ? "0" : "1");
      } catch (e) {}
      return !v;
    });
  };
  const stacked = isMouse && !fsSide && (view.h > view.w || view.w < 640);
  // Chế độ chỉ nghe tiếng: ẩn hình (video vẫn chạy), khung phụ đề chiếm chỗ của video, bấm vào chữ để tô đen / dịch
  const [audioOnly, setAudioOnly] = useState(false);
  // Video phủ toàn bộ cửa sổ trình duyệt (ẩn tiêu đề và khung sub)
  const [browserFull, setBrowserFull] = useState(false);
  const [subFont, setSubFont] = useState(() => {
    try {
      return localStorage.getItem("subFontChoice") || "";
    } catch (e) {
      return "";
    }
  });
  setSubFontFamily(subFont); // áp dụng ngay cho lần vẽ sub kế tiếp
  useEffect(() => {
    try {
      localStorage.setItem("subFontChoice", subFont);
    } catch (e) {}
  }, [subFont]);
  const [cuePanelHidden, setCuePanelHidden] = useState(false); // ẩn khung phụ đề bên phải (danh sách câu)
  // Độ rộng khung sub bên phải: kéo cạnh trái để đổi, null = mặc định (min(360px, 40vw)); nhớ trong localStorage
  const [sidePanelWidth, setSidePanelWidth] = useState(() => {
    try {
      const v = Number(localStorage.getItem("sidePanelWidth"));
      return v > 0 ? v : null;
    } catch (e) {
      return null;
    }
  });
  const sideDragRef = useRef(null);
  const startSideDrag = (e) => {
    e.preventDefault();
    const panel = document.getElementById("cue_panel");
    sideDragRef.current = { x: e.clientX, w: panel ? panel.getBoundingClientRect().width : 360 };
    const onMove = (ev) => {
      const d = sideDragRef.current;
      if (!d) return;
      const maxW = Math.max(240, window.innerWidth * 0.7);
      const next = Math.min(maxW, Math.max(200, d.w + (d.x - ev.clientX))); // kéo sang trái thì rộng ra
      setSidePanelWidth(Math.round(next));
    };
    const onUp = () => {
      sideDragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const panel = document.getElementById("cue_panel");
      if (panel) {
        try {
          localStorage.setItem("sidePanelWidth", String(Math.round(panel.getBoundingClientRect().width)));
        } catch (err) {}
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const resetSideWidth = () => {
    setSidePanelWidth(null);
    try {
      localStorage.removeItem("sidePanelWidth");
    } catch (e) {}
  };
  // Khung bên phải có 2 tab: Transcript (phụ đề) và Chapter (danh sách chương, lưu theo từng file)
  const [sideTab, setSideTab] = useState("transcript");
  const chapterKey = `chapters:${pathViewFile}`; // khoá localStorage cũ, chỉ dùng để chuyển dữ liệu lên server
  const chaptersURL = `http://${hostname}:80/chapters/`;
  const [chapterText, setChapterText] = useState("");
  const [chapterDraft, setChapterDraft] = useState("");
  const [chapterEditing, setChapterEditing] = useState(false);
  // Chapter lưu trên server (giống subtitle): tải theo đường dẫn video
  useEffect(() => {
    let alive = true;
    const url = chaptersURL + pathViewFile.split("/").map(encodeURIComponent).join("/");
    setChapterText("");
    setChapterDraft("");
    setChapterEditing(false);
    fetch(url)
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        const t = (data && data.text) || "";
        if (t) {
          setChapterText(t);
          setChapterDraft(t);
          setChapterEditing(!parseChapters(t).length);
          return;
        }
        // Chưa có trên server: chuyển chapter cũ từ localStorage lên server một lần
        let local = "";
        try {
          local = localStorage.getItem(chapterKey) || "";
        } catch (e) {}
        if (!local.trim()) {
          setChapterEditing(true);
          return;
        }
        fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: local }) })
          .then((r) => r.json())
          .then((d) => {
            if (!alive || !d || !d.ok) return;
            setChapterText(local);
            setChapterDraft(local);
            setChapterEditing(!parseChapters(local).length);
            try {
              localStorage.removeItem(chapterKey);
            } catch (e) {}
          })
          .catch(() => {});
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pathViewFile]);
  const chapters = useMemo(() => parseChapters(chapterText), [chapterText]);
  const chapterNowSec = (state.played || 0) * (state.duration || 0);
  const chapterIdx = chapters.reduce((acc, c, i) => (c.start <= chapterNowSec + 0.5 ? i : acc), -1);
  const saveChapters = (text) => {
    setChapterText(text);
    setChapterDraft(text);
    setChapterEditing(!parseChapters(text).length);
    // Text rỗng = xoá chapter trên server
    fetch(chaptersURL + pathViewFile.split("/").map(encodeURIComponent).join("/"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    }).catch(() => {});
  };
  const seekToChapter = (ch) => {
    const player = playerRef.current;
    if (!player) return;
    const target = Math.max(ch.start, 0);
    player.seekTo(target, "seconds");
    scheduleSeekSave();
    setLoopIndex(-1);
    setStateElm({ playing: true, ...(state.duration > 0 ? { played: target / state.duration } : {}) });
    markSeek();
  };
  // CC: bật/tắt phụ đề vẽ trên video (không ảnh hưởng khung phụ đề bên phải)
  const [subOverlayOff, setSubOverlayOff] = useState(() => {
    try {
      return localStorage.getItem("subOverlayOff") === "1";
    } catch (e) {
      return false;
    }
  });
  const toggleSubOverlay = () => {
    const v = !subOverlayOff;
    setSubOverlayOff(v);
    try {
      localStorage.setItem("subOverlayOff", v ? "1" : "0");
    } catch (e) {}
  };
  // Kiểu hiển thị phụ đề trên video: "classic" (như cũ) hoặc "slide" (trượt lên)
  const [subStyle, setSubStyle] = useState(() => {
    try {
      return localStorage.getItem("subStyle") === "slide" ? "slide" : "classic";
    } catch (e) {
      return "classic";
    }
  });
  const chooseSubStyle = (v) => {
    setSubStyle(v);
    try {
      localStorage.setItem("subStyle", v);
    } catch (e) {}
  };
  const layoutStacked = stacked || audioOnly; // chỉ nghe thì luôn xếp dọc: thanh điều khiển gọn ở trên, danh sách sub phía dưới

  // Điện thoại: nhấn giữ + kéo cột chọn để bôi đen KHÔNG phát mouseup nên không dịch được như trên PC.
  // Nghe selectionchange: vừa chọn vào chữ sub thì tạm dừng (sub đổi câu sẽ mất vùng chọn), dừng tay 0.7s thì dịch đoạn đang chọn.
  const trWordRef = useRef(null);
  trWordRef.current = trWord;
  const audioOnlyRef = useRef(false);
  audioOnlyRef.current = audioOnly;
  useEffect(() => {
    if (!touch) return;
    let timer;
    // Vùng chọn hiện tại nếu nằm trong chữ sub (lớp sub trên video, hoặc khung danh sách khi đang chỉ nghe), ngược lại null
    const subSelection = () => {
      const sel = window.getSelection && window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      const node = sel.anchorNode;
      const el = node && (node.nodeType === 1 ? node : node.parentElement);
      const seg = el && el.closest ? el.closest("[data-sub-seg]") : null;
      if (!seg) return null;
      if (seg.closest("#cue_panel") && !audioOnlyRef.current) return null; // khung danh sách chỉ dịch ở chế độ chỉ nghe (giống PC)
      const text = sel.toString().replace(/\s+/g, " ").trim();
      return text ? { sel, text: text.slice(0, 1000) } : null;
    };
    const onSelectionChange = () => {
      clearTimeout(timer);
      if (recentWordSelect()) return; // vừa bấm 1 từ: đã tự dịch rồi
      const first = subSelection();
      if (!first) return;
      if (playingRef.current) setStateElmRef.current({ playing: false }); // chọn chữ thì tạm dừng cho kịp bôi đen / đọc nghĩa
      timer = setTimeout(() => {
        const cur = subSelection();
        if (!cur || recentWordSelect()) return;
        if (trWordRef.current && trWordRef.current.text === cur.text) return; // đoạn này đang được dịch
        const r = cur.sel.getRangeAt(0).getBoundingClientRect();
        openTranslate(cur.text, { x: r.left, y: r.bottom, top: r.top });
      }, 700);
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [touch]);
  // Độ rộng thật của khung chứa video + phụ đề (đo lại khi xoay màn hình / đổi kích thước)
  const stackRef = useRef(null);
  // Chiều cao còn lại từ đầu khối video xuống đáy màn hình: video và khung sub căng hết trang
  const [stackTop, setStackTop] = useState(0);
  useLayoutEffect(() => {
    const el = stackRef.current;
    if (el) setStackTop(Math.round(el.getBoundingClientRect().top + window.scrollY));
  }, [view.w, view.h, layoutStacked, fsSide, audioOnly, type, pathViewFile]);
  const fillH = Math.max(view.h - stackTop - 24, 360) + "px";
  const [stackW, setStackW] = useState(0);
  useEffect(() => {
    const el = stackRef.current;
    if (!el) return;
    const w = el.clientWidth;
    if (w && w !== stackW) setStackW(w);
  }, [view.w, view.h, stacked, type, pathViewFile]);
  const bodyW = stackW || Math.min(view.w * 0.96, 1800);
  const [audioList, setAudioList] = useState([]);
  const [boxAudio, setBoxAudio] = useState(false);
  const [boxFont, setBoxFont] = useState(false); // menu chọn font phụ đề
  const [indexFont, setIndexFont] = useState(0); // mục đang chọn (remote) trong menu font
  const [indexSpeed, setIndexSpeed] = useState(0); // mục đang chọn (remote) trong menu tốc độ
  const [boxSpeed, setBoxSpeed] = useState(false); // menu tốc độ phát
  const [boxDelay, setBoxDelay] = useState(false); // menu chỉnh độ trễ phụ đề
  const [indexDelay, setIndexDelay] = useState(0);
  const [indexAudio, setIndexAudio] = useState(0);
  const [toast, setToast] = useState("");
  const toastRef = useRef(null);
  const [audioSrc, setAudioSrc] = useState(null); // Safari: audio tách riêng, phát bằng <audio> đồng bộ với video không tiếng
  const audioElRef = useRef(null);
  const [safariError, setSafariError] = useState(""); // thông báo trong khung video khi Safari không phát được file
  const [mediaSrc, setMediaSrc] = useState(null); // null = file gốc; có giá trị = file đã remux (video + audio đã chọn)
  const resumeAtRef = useRef(null); // vị trí cần tua tới sau khi đổi nguồn video
  const resumeReadyRef = useRef(false); // đã khôi phục xong vị trí của file hiện tại (trước đó không lưu vị trí)
  const audioTokenRef = useRef(0);
  const prepTimerRef = useRef(null); // đếm giây khi đang tách audio // huỷ polling cũ khi chọn audio khác / đổi file
  const audioTargetRef = useRef(null); // audio đang được chọn (kể cả khi đang tách)
  // Trạng thái popup mới nhất (handler back đọc từ đây, tránh closure cũ)
  const swipeCue = swipeSelectHandlers({ onWord: openTranslate });
  const popupRef = useRef({ trWord: false, boxTracks: false, boxAudio: false, boxSpeed: false, boxDelay: false, boxFont: false });
  popupRef.current = { trWord: !!trWord, boxTracks, boxAudio, boxSpeed, boxDelay, boxFont };

  const playedRef = useRef(0); // tiến trình hiện tại, đọc trực tiếp cho tua (không đợi state)

  if (!_.isEmpty(textTracks) && !_.isEmpty(subtitles)) {
    for (const element of textTracks) {
      element.mode = "hidden"; // phụ đề do JS vẽ bằng overlay (nền đen đặc)
    }
  }

  // Đóng popup đang mở (ưu tiên trên cùng). Trả về true nếu đã đóng được popup.
  const closePopupIfOpen = () => {
    const open = popupRef.current;
    if (open.trWord) {
      setTrWord(null);
      popupRef.current = { ...open, trWord: false };
    } else if (open.boxDelay) {
      setBoxDelay(false);
      setBoxFont(false);
      popupRef.current = { ...open, boxDelay: false };
    } else if (open.boxFont) {
      setBoxFont(false);
      popupRef.current = { ...open, boxFont: false };
    } else if (open.boxSpeed) {
      setBoxSpeed(false);
      setBoxFont(false);
      popupRef.current = { ...open, boxSpeed: false };
    } else if (open.boxAudio) {
      setBoxAudio(false);
      setBoxFont(false);
      popupRef.current = { ...open, boxAudio: false };
    } else if (open.boxTracks) {
      setBoxTracks(false);
      setBoxFont(false);
      popupRef.current = { ...open, boxTracks: false };
    } else {
      return false;
    }
    if (!isMouse) setIndexFile(0);
    return true;
  };

  // Bấm ra ngoài menu điều khiển (sub, phông, tốc độ, độ trễ, âm thanh) thì đóng menu.
  // Bấm trong menu hoặc trên thanh điều khiển thì không đóng (các nút trên thanh tự xử lý).
  const closeBoxesRef = useRef(null);
  closeBoxesRef.current = () => {
    const p = popupRef.current;
    if (p.trWord) return; // cửa sổ dịch tự đóng bằng logic riêng
    if (!(p.boxTracks || p.boxAudio || p.boxSpeed || p.boxDelay || p.boxFont)) return;
    let guard = 0;
    while (guard++ < 6 && closePopupIfOpen());
  };
  useEffect(() => {
    const onDown = (e) => {
      // TV: màng che (.v-overlayVideo, z-index tối đa) luôn là target của mọi cú bấm OK, nên "bấm ra ngoài" luôn đúng
      // và sẽ đóng popup NGAY TRƯỚC khi onClick của #sample_video kịp chọn mục (.s-active / .a-active...).
      // Popup trên TV chỉ đóng bằng nút back / điều hướng remote (closePopupIfOpen), không đóng theo pointerdown.
      if (!isMouse) return;
      const t = e.target;
      if (t && t.closest && t.closest(".v-subtitlesList, .v-controlBar")) return;
      closeBoxesRef.current();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  // Toàn trình duyệt: khoá cuộn trang và chặn vuốt, để không kéo xuống thấy thanh trình duyệt (Safari iPhone)
  useEffect(() => {
    if (!browserFull) return undefined;
    const prevOverflow = document.body.style.overflow;
    const prevBg = document.body.style.background;
    document.body.style.overflow = "hidden";
    document.body.style.background = "#000";
    // iPhone xoay ngang: viewport-fit=cover để video tràn cả hai bên (vùng an toàn), khôi phục khi thoát
    const meta = document.querySelector('meta[name="viewport"]');
    const prevViewport = meta ? meta.getAttribute("content") : null;
    if (meta) meta.setAttribute("content", "width=device-width, initial-scale=1, viewport-fit=cover");
    const stopScroll = (e) => e.preventDefault();
    document.addEventListener("touchmove", stopScroll, { passive: false });
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.background = prevBg;
      if (meta && prevViewport !== null) meta.setAttribute("content", prevViewport);
      document.removeEventListener("touchmove", stopScroll);
    };
  }, [browserFull]);

  const onBackButtonEvent = (e) => {
    if (closePopupIfOpen()) {
      // Có popup: chỉ đóng popup, giữ trang xem và "bẫy" lần back tiếp theo
      window.history.pushState(null, null, window.location.pathname + window.location.search);
      return;
    }
    window.history.pushState(null, null, window.location.pathname + window.location.search);
    history.replace(`/${backRootPath}`, { folder: _.last(fullPathRoot) });
  };

  useEffect(() => {
    if (type === "file") onFullSreenEvent();
  }, []);

  useLayoutEffect(() => {
    setSubtitles(null);
    setSubDelay(0);
    setStateElm({ played: 0, playing: true });
    setBoxTracks(false);
    setBoxFont(false);
    setBoxAudio(false);
    setBoxFont(false);
    setBoxDelay(false);
    setBoxFont(false);
    setBoxSpeed(false);
    setBoxFont(false);
    stopExternalAudio();
    setAudioList([]);
    // Vào video: tua tới vị trí đã lưu (nếu có). Đặt sau stopExternalAudio() vì hàm đó xoá resumeAtRef
    resumeReadyRef.current = false;
    resumeAtRef.current = type === "file" ? getResume(pathViewFile) : null;
    if (type !== "file") {
      fetch(publicURL + fullPathRoot.join("/"))
        .then((response) => response.json())
        .then((data) => setFolders(foldersFirst(data)));
    } else {
      getSubtitles();
      getAudioList();
      fetch(publicURL + backRootPath)
        .then((response) => response.json())
        .then((data) => {
          const files = data.filter((d) => d.type === "file");
          setFilesOfParent(files);
          // Vào thư mục: xoá vị trí đã lưu của các video không còn trong thư mục
          pruneResumeInFolder(
            backRootPath,
            files.map((f) => f.name)
          );
        });
    }
    window.addEventListener("fullscreenchange", onFullSreenEvent);
    window.history.pushState(null, null, window.location.pathname + window.location.search);
    window.addEventListener("popstate", onBackButtonEvent);
    return () => {
      window.removeEventListener("popstate", onBackButtonEvent);
      window.removeEventListener("fullscreenchange", onFullSreenEvent);
    };
  }, [rootPath]);

  useEffect(() => {
    const index = _.findIndex(filesOfParent, (f) => f.name === fileNameUrl);
    setFileName((filesOfParent[index] || {}).name);
    setNextFile((filesOfParent[index + 1] || {}).name);
    setPreviousFile((filesOfParent[index - 1] || {}).name);
  }, [filesOfParent]);

  useEffect(() => {
    if (!_.isEmpty(folders)) {
      setIndexFile(fName ? _.findIndex(folders, (f) => f.name === fName) : 0);
    }
  }, [folders]);

  useEffect(() => {
    const files = document.getElementsByClassName("f-active");
    if (files && !_.isEmpty(files)) {
      for (const element of files) {
        element.classList.remove("f-active");
      }
    }
    const nextFile = document.getElementById(`file_${indexFile}`);
    if (nextFile) {
      nextFile.classList.add("f-active");
      centerInScroll(nextFile); // giữ file đang focus ở giữa danh sách, không cuộn cả trang
    }
    const playFile = document.getElementById(`play_${indexFile}`);
    if (playFile) {
      playFile.classList.add("f-active");
    }
  }, [indexFile, state]);

  useEffect(() => {
    const files = document.getElementsByClassName("s-active");
    if (files && !_.isEmpty(files)) {
      for (const element of files) {
        element.classList.remove("s-active");
      }
    }
    // indexSub: 0..n = cột Sub 1 (Off + n sub), từ n+1 trở đi = cột Sub 2 (Off + các sub còn lại)
    const subCount = subtitles ? subtitles.length : 0;
    const subFile = document.getElementById(indexSub <= subCount ? `sub_${indexSub}` : `sub2_${indexSub - subCount - 1}`);
    if (subFile) {
      subFile.classList.add("s-active");
    }
  }, [indexSub, subtitles]);

  useEffect(() => {
    const items = document.getElementsByClassName("a-active");
    if (items && !_.isEmpty(items)) {
      for (const element of Array.from(items)) {
        element.classList.remove("a-active");
      }
    }
    const audioItem = document.getElementById(`aud_${indexAudio}`);
    if (audioItem) {
      audioItem.classList.add("a-active");
    }
  }, [indexAudio, boxAudio, audioList]);

  // ---------- Chọn audio (server tách audio track -> phát bằng <audio> đồng bộ với video) ----------
  const encodedPathViewFile = () => pathViewFile.split("/").map(encodeURIComponent).join("/");

  const showToast = (text, ms = 2000) => {
    setToast(text);
    clearTimeout(toastRef.current);
    if (ms > 0) toastRef.current = setTimeout(() => setToast(""), ms);
  };

  const getAudioList = () => {
    audioTargetRef.current = null;
    fetch(audiosURL + encodedPathViewFile())
      .then((response) => response.json())
      .then((data) => {
        if (!Array.isArray(data)) return;
        const defaultIndex = 0; // luôn mặc định audio đầu tiên, bỏ qua cờ default trong file
        setAudioList(data.map((a, i) => ({ label: a.label, isDefault: i === defaultIndex, enabled: i === defaultIndex })));
      })
      .catch(() => setAudioList([]));
  };

  const markAudioEnabled = (index) => {
    setAudioList((list) => list.map((a, i) => ({ ...a, enabled: i === index })));
    setIndexAudio(index);
  };

  const stopExternalAudio = () => {
    audioTokenRef.current = 0;
    resumeAtRef.current = null;
    setMediaSrc(null);
    setAudioSrc(null);
    setSafariError("");
  };

  // Safari (iPhone/Mac) không phát được file .mkv gốc: dùng bản remux mp4 của audio mặc định
  const isSafariBrowser = typeof navigator !== "undefined" && /safari/i.test(navigator.userAgent) && !/chrome|chromium|crios|android/i.test(navigator.userAgent);
  const isIPhoneSafari = isSafariBrowser && /iPhone|iPod/i.test(navigator.userAgent);
  const needRemux = isIPhoneSafari && /\.mkv$/i.test(pathViewFile || "");

  const autoRemuxFor = useRef(null);
  useEffect(() => {
    if (!needRemux || !audioList.length || mediaSrc) return;
    if (autoRemuxFor.current === pathViewFile) return;
    const d = audioList.findIndex((a) => a.isDefault);
    if (d < 0) return;
    autoRemuxFor.current = pathViewFile;
    changeAudio(d);
  }, [audioList, needRemux, mediaSrc, pathViewFile]);

  // ---------- Safari: video không tiếng + audio tách riêng phát bằng <audio> đồng bộ ----------
  useEffect(() => {
    const a = new Audio();
    a.preload = "auto";
    audioElRef.current = a;
    return () => {
      a.pause();
      a.removeAttribute("src");
      audioElRef.current = null;
    };
  }, []);

  useEffect(() => {
    const a = audioElRef.current;
    if (!a) return;
    if (!audioSrc) {
      a.pause();
      a.removeAttribute("src");
      a.load();
      return;
    }
    const onMeta = () => {
      a.currentTime = playerRef.current ? playerRef.current.getCurrentTime() || 0 : 0;
    };
    a.addEventListener("loadedmetadata", onMeta, { once: true });
    a.src = audioSrc;
    a.load();
    return () => a.removeEventListener("loadedmetadata", onMeta);
  }, [audioSrc]);

  useEffect(() => {
    const a = audioElRef.current;
    if (!a || !audioSrc) return;
    if (state.playing) {
      a.currentTime = playerRef.current ? playerRef.current.getCurrentTime() || 0 : a.currentTime;
      a.play().catch(() => {});
    } else {
      a.pause();
    }
  }, [state.playing, audioSrc]);

  useEffect(() => {
    const a = audioElRef.current;
    if (a) a.playbackRate = state.playbackRate;
  }, [state.playbackRate, audioSrc]);

  useEffect(() => {
    const a = audioElRef.current;
    if (a) {
      a.volume = state.volume;
      a.muted = state.muted;
    }
  }, [state.volume, state.muted, audioSrc]);

  const clearPrepTimer = () => {
    clearInterval(prepTimerRef.current);
    prepTimerRef.current = null;
  };

  // Safari: video mp4 không tiếng (dùng chung cho mọi audio), audio chọn tách riêng ở /audio-file
  const changeAudioSafari = (index, item, token) => {
    const startedAt = Date.now();
    const showWaiting = () => showToast(`Đang chuẩn bị audio: ${item.label}... ${Math.round((Date.now() - startedAt) / 1000)}s`, 0);
    const fail = (msg, onFail) => {
      clearPrepTimer();
      audioTargetRef.current = null;
      showToast(msg, 3000);
      if (onFail) onFail();
    };
    const pollUntilReady = (url, onReady, onFail) => {
      const poll = () =>
        fetch(url)
          .then((response) => response.json())
          .then((data) => {
            if (audioTokenRef.current !== token) return;
            if (data.ready) onReady();
            else if (data.waiting) setTimeout(poll, 1500);
            else fail("Không tách được audio này", onFail);
          })
          .catch(() => {
            if (audioTokenRef.current === token) fail("Không kết nối được server audio", onFail);
          });
      poll();
    };

    showWaiting();
    prepTimerRef.current = setInterval(() => {
      if (audioTokenRef.current !== token) return clearPrepTimer();
      showWaiting();
    }, 1000);

    if (!mediaSrc) {
      const videoQuery = encodedPathViewFile() + "?noaudio=1&track=0";
      pollUntilReady(mediaPrepareURL + videoQuery, () => {
        if (audioTokenRef.current !== token) return;
        setSafariError("");
        setMediaSrc(mediaURL + videoQuery);
      }, () => setSafariError("Safari không phát được file này"));
    }

    pollUntilReady(audioPrepareURL + encodedPathViewFile() + `?track=${index}`, () => {
      if (audioTokenRef.current !== token) return;
      clearPrepTimer();
      setAudioSrc(audioFileURL + encodedPathViewFile() + `?track=${index}`);
      markAudioEnabled(index);
      showToast(`Audio: ${item.label}`);
    });
  };

  const changeAudio = (index) => {
    const item = audioList[index];
    if (!item) return;
    clearPrepTimer();
    audioTargetRef.current = index;
    const token = Date.now();
    audioTokenRef.current = token;

    if (needRemux) {
      changeAudioSafari(index, item, token);
      return;
    }

    if (item.isDefault && !needRemux) {
      // Audio gốc: quay về file gốc, giữ nguyên vị trí phát
      if (mediaSrc) {
        resumeAtRef.current = playerRef.current ? playerRef.current.getCurrentTime() || 0 : 0;
        setMediaSrc(null);
      }
      markAudioEnabled(index);
      showToast(`Audio: ${item.label}`);
      return;
    }

    const startedAt = Date.now();
    const showWaiting = () => showToast(`Đang chuẩn bị audio: ${item.label}... ${Math.round((Date.now() - startedAt) / 1000)}s`, 0);
    showWaiting();
    prepTimerRef.current = setInterval(() => {
      if (audioTokenRef.current !== token) return clearPrepTimer();
      showWaiting();
    }, 1000);

    // audioOnlyFallback = true: ghép video + audio thất bại -> tách riêng audio đó ra (m4a) để nghe
    let audioOnlyFallback = false;
    const fmtQuery = needRemux ? "" : "&fmt=mkv"; // Chrome/Edge: giữ nguyên video + audio chọn, copy sang mkv (không mã hoá lại); Safari: mp4
    const poll = () => {
      const prepareURL = audioOnlyFallback ? audioPrepareURL : mediaPrepareURL;
      fetch(prepareURL + encodedPathViewFile() + `?track=${index}${audioOnlyFallback ? "" : fmtQuery}`)
        .then((response) => response.json())
        .then((data) => {
          if (audioTokenRef.current !== token) return; // đã chọn audio khác
          if (data.ready) {
            clearPrepTimer();
            resumeAtRef.current = playerRef.current ? playerRef.current.getCurrentTime() || 0 : 0;
            setMediaSrc((audioOnlyFallback ? audioFileURL : mediaURL) + encodedPathViewFile() + `?track=${index}${audioOnlyFallback ? "" : fmtQuery}`);
            markAudioEnabled(index);
            showToast(audioOnlyFallback ? `Audio: ${item.label} (chỉ có tiếng, không có hình)` : `Audio: ${item.label}`, audioOnlyFallback ? 4000 : undefined);
          } else if (data.waiting) {
            setTimeout(poll, 1500);
          } else if (!audioOnlyFallback) {
            audioOnlyFallback = true; // không ghép được với video: tách riêng audio ra
            setTimeout(poll, 0);
          } else {
            clearPrepTimer();
            audioTargetRef.current = null;
            showToast("Không tách được audio này", 3000);
          }
        })
        .catch(() => {
          if (audioTokenRef.current !== token) return;
          clearPrepTimer();
          audioTargetRef.current = null;
          showToast("Không kết nối được server audio", 3000);
        });
    };
    poll();
  };

  const cycleAudio = () => {
    if (audioList.length < 2) {
      showToast("File này chỉ có 1 audio");
      return;
    }
    let current = audioTargetRef.current;
    if (current === null || current === undefined)
      current = Math.max(
        _.findIndex(audioList, (a) => a.enabled),
        0
      );
    changeAudio((current + 1) % audioList.length);
  };

  const boxFontHandle = () => {
    if (!boxFont) {
      setIndexFont(
        Math.max(
          0,
          SUB_FONT_CHOICES.findIndex((f) => f.value === subFont)
        )
      );
      setBoxTracks(false);
      setBoxFont(false);
      setBoxDelay(false);
      setBoxFont(false);
      setBoxSpeed(false);
      setBoxFont(false);
      setBoxAudio(false);
      setBoxFont(false);
    }
    setBoxFont(!boxFont);
  };
  const boxAudioHandle = () => {
    if (_.isEmpty(audioList) && !isMouse) return; // PC/điện thoại: popup còn có nút tắt âm nên vẫn mở
    if (!boxAudio) {
      setIndexAudio(
        Math.max(
          _.findIndex(audioList, (a) => a.enabled),
          0
        )
      );
      setBoxTracks(false);
      setBoxFont(false);
      setBoxDelay(false);
      setBoxFont(false);
      setBoxSpeed(false);
      setBoxFont(false);
    }
    setBoxAudio(!boxAudio);
  };

  const changeSubtitle = (language, noSetSub) => {
    if (textTracks && textTracks.length > 0) {
      for (const element of textTracks) {
        element.mode = "hidden";
      }
    }
    const newSybtitle = _.clone(subtitles);
    newSybtitle.forEach((sub) => {
      sub.default = sub.language === language;
    });
    if (!noSetSub) setSubtitles(newSybtitle);
  };

  useEffect(() => {
    const items = document.getElementsByClassName("d-active");
    if (items && !_.isEmpty(items)) {
      for (const element of Array.from(items)) {
        element.classList.remove("d-active");
      }
    }
    const delayItem = document.getElementById(`del_${indexDelay}`);
    if (delayItem) {
      delayItem.classList.add("d-active");
    }
  }, [indexDelay, boxDelay]);

  // ---------- Chỉnh độ trễ phụ đề ----------
  const SUB_DELAY_STEP = 0.1; // giây
  const SUB_DELAY_STEP_LONG = 1; // giây, giữ Shift

  const formatDelay = (d) => `${d > 0 ? "+" : ""}${d.toFixed(1)}s`;

  // Kéo dài thời gian hiển thị mỗi sub thêm tối đa 0.5s, nhưng không vượt quá thời điểm bắt đầu của sub kế tiếp
  const SUB_EXTEND_MAX = 0.5; // giây
  const SUB_CLEAR_GAP = 0.05; // giây: sub cũ kết thúc trước sub kế tiếp một chút để không bao giờ chồng lên nhau

  // Dịch thời gian của tất cả cue (tính từ thời điểm gốc nên không bị cộng dồn sai số) và kéo dài thời gian hiển thị
  const applySubDelay = (delay) => {
    const videoEl = document.getElementsByTagName("video")[0];
    if (!videoEl || !videoEl.textTracks) return;
    for (const track of Array.from(videoEl.textTracks)) {
      if (!track.cues || !track.cues.length) continue;
      if (track._appliedDelay === delay && track._appliedCount === track.cues.length) continue; // đã áp đúng, không quét lại
      const cues = Array.from(track.cues);
      if (cues.every((c) => c._subDelay === delay)) {
        track._appliedDelay = delay;
        track._appliedCount = track.cues.length;
        continue;
      }
      for (const cue of cues) {
        if (cue._origStart === undefined) {
          cue._origStart = cue.startTime;
          cue._origEnd = cue.endTime;
        }
      }
      const sorted = cues.slice().sort((a, b) => a._origStart - b._origStart);
      sorted.forEach((cue, i) => {
        // sub kế tiếp = cue gần nhất có thời điểm bắt đầu sau thời điểm bắt đầu của cue này
        let nextStart = Infinity;
        for (let j = i + 1; j < sorted.length; j++) {
          if (sorted[j]._origStart > cue._origStart) {
            nextStart = sorted[j]._origStart;
            break;
          }
        }
        // không bao giờ rút ngắn: nếu sub kế tiếp bắt đầu trước khi cue này hết thì giữ nguyên thời điểm kết thúc gốc
        const extEnd = Math.max(cue._origEnd, Math.min(cue._origEnd + SUB_EXTEND_MAX, nextStart - SUB_CLEAR_GAP));
        cue.startTime = cue._origStart + delay;
        cue.endTime = extEnd + delay;
        cue._subDelay = delay;
      });
      track._appliedDelay = delay;
      track._appliedCount = track.cues.length;
    }
  };

  // ---------- Danh sách phụ đề bên cạnh video (PC) ----------
  const [cueList, setCueList] = useState([]); // [{ start, end, text }]
  // Khung danh sách cue (có ô tiến độ khoảng trống, dòng đang phát) chỉ hiện trên PC hoặc khi chỉ nghe.
  // Trên TV (đang xem hình) khung này không được render, nên không cần cập nhật cueIndex / gap.
  const panelVisibleRef = useRef(false);
  panelVisibleRef.current = isMouse || audioOnly;
  const [loopIndex, setLoopIndex] = useState(-1); // cue đang bật lặp lại (-1: tắt)
  const loopWaitRef = useRef(false); // khoá ngắn sau mỗi lần tua lặp
  const loopTimerRef = useRef(null);
  const loopSinceRef = useRef(0);
  const setStateElmRef = useRef(null);
  const lastCueRef = useRef(-2);
  const userScrollRef = useRef(0);
  const activeSubLang = _.get(
    _.find(subtitles || [], (sub) => sub.default),
    "language",
    null
  );

  const cleanCueText = (text) => plainCueText(text);

  // ---------- Phụ đề tự vẽ theo thiết lập trong sub (ASS: vị trí, cỡ chữ, màu...), nền đen đặc ----------
  const [assMeta, setAssMeta] = useState(null); // { playResX, playResY, styles } của sub đang chọn
  useEffect(() => {
    setAssMeta(null);
    if (type !== "file" || !activeSubLang || !pathViewFile) return;
    let cancelled = false;
    fetch(subtitlesStyleURL + pathViewFile + `?language=${activeSubLang}`)
      .then((r) => r.json())
      .then((d) => !cancelled && setAssMeta(d || {}))
      .catch(() => !cancelled && setAssMeta({}));
    return () => {
      cancelled = true;
    };
  }, [activeSubLang, pathViewFile]);

  useEffect(() => {
    cueStore.set(EMPTY_CUES);
    if (type !== "file" || !activeSubLang) return;
    let timer;
    let tries = 0;
    let track = null;
    const onCueChange = () => {
      const cues = track && track.activeCues ? Array.from(track.activeCues) : [];
      const next = cues.map((c) => ({ key: `${c.startTime}-${c.endTime}`, id: c.id, text: c.text || "", start: c.startTime, end: c.endTime }));
      // Cue vừa kết thúc có \fad: giữ thêm đúng thời gian mờ ra (cue vẫn đậm đến lúc kết thúc, không bật lại)
      const prev = cueStore.value;
      const prevActive = prev.filter((x) => !x.leaving);
      const leaving = prevActive
        .filter((p) => !next.some((n) => n.key === p.key && n.id === p.id))
        .map((p) => ({ ...p, leaving: true, leaveId: `${p.key}|${p.id}|${Math.random()}`, fadeMs: fadeOutMs(p.text) }))
        .filter((x) => x.fadeMs > 0);
      leaving.forEach((x) => setTimeout(() => cueStore.set(cueStore.value.filter((y) => y.leaveId !== x.leaveId)), x.fadeMs));
      const merged = [...next, ...prev.filter((x) => x.leaving), ...leaving];
      cueStore.set(sameCues(prev, merged) ? prev : merged);
    };
    const attach = () => {
      const videoEl = document.getElementsByTagName("video")[0];
      track = videoEl && videoEl.textTracks ? Array.from(videoEl.textTracks).find((t) => t.language === activeSubLang) : null;
      if (track) {
        track.mode = "hidden";
        track.addEventListener("cuechange", onCueChange);
        onCueChange();
      } else if (tries++ < 120) {
        timer = setTimeout(attach, 500);
      }
    };
    attach();
    return () => {
      clearTimeout(timer);
      if (track) track.removeEventListener("cuechange", onCueChange);
    };
  }, [activeSubLang, pathViewFile]);

  // ---------- Sub 2 (hiện nhỏ, không đậm, nằm dưới sub 1) ----------
  const [secondLang, setSecondLang] = useState(() => {
    try {
      return localStorage.getItem("secondSubLang") || null;
    } catch (e) {
      return null;
    }
  });
  const chooseSecondSub = (language) => {
    setSecondLang(language);
    try {
      if (language) localStorage.setItem("secondSubLang", language);
      else localStorage.removeItem("secondSubLang");
    } catch (e) {}
  };
  const secLang = secondLang && secondLang !== activeSubLang && (subtitles || []).some((sub) => sub.language === secondLang) ? secondLang : null;
  useEffect(() => {
    cueStore2.set(EMPTY_CUES);
    if (type !== "file" || !secLang) return;
    let timer;
    let tries = 0;
    let track = null;
    const onCueChange = () => {
      const cues = track && track.activeCues ? Array.from(track.activeCues) : [];
      const next = cues.map((c) => ({ key: `${c.startTime}-${c.endTime}`, text: c.text || "", start: c.startTime, end: c.endTime }));
      cueStore2.set(sameCues(cueStore2.value, next) ? cueStore2.value : next);
    };
    const attach = () => {
      const videoEl = document.getElementsByTagName("video")[0];
      track = videoEl && videoEl.textTracks ? Array.from(videoEl.textTracks).find((t) => t.language === secLang) : null;
      if (track) {
        track.mode = "hidden"; // hidden vẫn tải cue, chỉ không để trình duyệt tự vẽ
        track.addEventListener("cuechange", onCueChange);
        onCueChange();
      } else if (tries++ < 120) {
        timer = setTimeout(attach, 500);
      }
    };
    attach();
    return () => {
      clearTimeout(timer);
      if (track) track.removeEventListener("cuechange", onCueChange);
    };
  }, [secLang, activeSubLang, pathViewFile]);

  const formatClock = (sec) => {
    const total = Math.max(Math.floor(sec), 0);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const ss = String(total % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  };

  // Đổi ngôn ngữ phụ đề / đổi file -> xoá danh sách cũ
  useEffect(() => {
    setCueList([]);
    cueIndexStore.set(-1);
    lastCueRef.current = -2;
    setLoopIndex(-1);
  }, [activeSubLang, pathViewFile]);

  // Đọc cue từ track phụ đề đang chọn (đọc lại khi đổi độ trễ vì thời gian cue đã bị dịch)
  useEffect(() => {
    if (!(isMouse || audioOnly) || type !== "file" || !activeSubLang) return;
    let timer;
    let tries = 0;
    const load = () => {
      const videoEl = document.getElementsByTagName("video")[0];
      const track = videoEl && videoEl.textTracks ? Array.from(videoEl.textTracks).find((t) => t.language === activeSubLang) : null;
      if (track && track.cues && track.cues.length) {
        applySubDelay(subDelay); // áp độ trễ + kéo dài trước, để danh sách cue khớp thời gian đang hiển thị
        setCueList(
          Array.from(track.cues)
            .map((c) => ({ start: c.startTime, end: c.endTime, text: cleanCueText(c.text) }))
            .filter((c) => c.text)
        );
        lastCueRef.current = -2;
      } else if (tries++ < 120) {
        timer = setTimeout(load, 500); // phụ đề tải bất đồng bộ, thử lại tối đa ~60s
      }
    };
    load();
    return () => clearTimeout(timer);
  }, [activeSubLang, subDelay, pathViewFile, audioOnly]);

  // So sánh gap theo trường (không dùng JSON.stringify mỗi tick)
  const sameCues = (a, b) =>
    a === b ||
    (a.length === b.length && a.every((c, i) => c.key === b[i].key && c.id === b[i].id && c.text === b[i].text && c.leaveId === b[i].leaveId));

  // Theo dõi thời gian video -> highlight cue hiện tại và cuộn tới nó
  useEffect(() => {
    if (!(isMouse || audioOnly) || _.isEmpty(cueList)) return;
    const id = setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      const t = player.getCurrentTime() || 0;
      let lo = 0;
      let hi = cueList.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (cueList[mid].start <= t) {
          found = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      const live = found >= 0 && t < cueList[found].end ? found : -1;
      const panelOn = panelVisibleRef.current;
      if (panelOn && live !== cueIndexStore.value) cueIndexStore.set(live);
      // Khi không có sub đang hiện: tính tỉ lệ thời gian đã trôi từ lúc sub trước kết thúc tới lúc sub kế tiếp bắt đầu
      let nextGap = null;
      const nextIdx = found + 1;
      if (live === -1 && nextIdx < cueList.length) {
        const gapStart = found >= 0 ? cueList[found].end : 0;
        const gapEnd = cueList[nextIdx].start;
        if (gapEnd - gapStart > 2) {
          // chỉ hiện thanh khi khoảng trống giữa hai sub trên 2 giây
          const p = Math.min(1, Math.max(0, (t - gapStart) / (gapEnd - gapStart)));
          nextGap = { next: nextIdx, p: Math.round(p * 100) / 100 };
        }
      }
      // Thanh khoảng trống chỉ cần render lại khi xuất hiện / biến mất / sang sub khác (hiếm).
      // Khi chỉ đổi tỉ lệ (p đổi mỗi 1%) thì cập nhật thẳng vào DOM, không render lại cả component.
      const prevNext = gapStore.value ? gapStore.value.next : null;
      const nowNext = nextGap ? nextGap.next : null;
      if (!panelOn) {
        // không có khung danh sách trên TV: bỏ qua
      } else if (prevNext !== nowNext) {
        gapStore.set(nextGap);
      } else if (nextGap) {
        const bar = document.getElementById("gap_bar");
        if (bar) bar.style.width = `${nextGap.p * 100}%`;
        gapStore.value = nextGap; // lưu giá trị mới nhất để so sánh lần sau, không render
      }
      if (found !== lastCueRef.current) {
        lastCueRef.current = found;
        const panel = document.getElementById("cue_panel");
        const item = document.getElementById(`cue_${found}`);
        // Người dùng vừa tự cuộn thì không giành quyền cuộn trong 3 giây
        if (panel && item && Date.now() - userScrollRef.current > 3000) {
          panel.scrollTo({ top: item.offsetTop - panel.clientHeight / 2 + item.offsetHeight / 2, behavior: "smooth" });
        }
      }
    }, 250);
    return () => clearInterval(id);
  }, [cueList, audioOnly]);

  // Mở khung sub bên cạnh: cuộn tới câu đang phát
  useEffect(() => {
    if (!fsSide || !sideOpen) return;
    const t = setTimeout(() => {
      const panel = document.getElementById("cue_panel");
      const item = document.getElementById(`cue_${lastCueRef.current}`);
      if (panel && item) panel.scrollTop = item.offsetTop - panel.clientHeight / 2 + item.offsetHeight / 2;
    }, 60);
    return () => clearTimeout(t);
  }, [fsSide, sideOpen]);

  const seekToCue = (cue) => {
    const player = playerRef.current;
    if (!player) return;
    const target = Math.max(cue.start, 0) + 0.01;
    player.seekTo(target, "seconds");
    scheduleSeekSave();
    setStateElm({ playing: true, ...(state.duration > 0 ? { played: target / state.duration } : {}) }); // tua xong thì phát luôn nếu đang dừng
    markSeek();
  };

  // Lặp lại một chapter: hết đoạn thì tua về đầu chapter và phát tiếp (đoạn = từ chapter này đến chapter sau)
  const [chapterLoopIdx, setChapterLoopIdx] = useState(-1);
  const chLoopWaitRef = useRef(false);
  const chLoopTimerRef = useRef(null);
  const chLoopSinceRef = useRef(0);
  useEffect(() => {
    if (chapterLoopIdx < 0) return;
    const id = setInterval(() => {
      if (chLoopWaitRef.current) return;
      const ch = chapters[chapterLoopIdx];
      const player = playerRef.current;
      if (!ch || !player) return;
      if (Date.now() - chLoopSinceRef.current < 800) return; // chờ lệnh tua ban đầu có hiệu lực
      const end = chapters[chapterLoopIdx + 1] ? chapters[chapterLoopIdx + 1].start : player.getDuration ? player.getDuration() : 0;
      if (!end) return;
      const t = player.getCurrentTime() || 0;
      if (t < ch.start - 0.5 || t > end + 0.5) {
        setChapterLoopIdx(-1); // người dùng tua ra ngoài chapter -> tắt lặp
        return;
      }
      if (t >= end - 0.1) {
        chLoopWaitRef.current = true;
        player.seekTo(ch.start + 0.01, "seconds");
        chLoopTimerRef.current = setTimeout(() => {
          chLoopWaitRef.current = false;
        }, 300);
      }
    }, 150);
    return () => {
      clearInterval(id);
      clearTimeout(chLoopTimerRef.current);
      chLoopWaitRef.current = false;
    };
  }, [chapterLoopIdx, chapters]);
  const toggleChapterLoop = (i) => {
    if (chapterLoopIdx === i) {
      setChapterLoopIdx(-1);
      return;
    }
    const ch = chapters[i];
    if (!ch || !playerRef.current) return;
    chLoopSinceRef.current = Date.now();
    setLoopIndex(-1); // tắt lặp phụ đề nếu đang bật
    seekToChapter(ch);
    setChapterLoopIdx(i);
  };

  // Lặp lại một phụ đề: hết cue thì tua ngay về đầu cue và phát tiếp
  useEffect(() => {
    if (loopIndex < 0) return;
    const id = setInterval(() => {
      if (loopWaitRef.current) return;
      const cue = cueList[loopIndex];
      const player = playerRef.current;
      if (!cue || !player) return;
      if (Date.now() - loopSinceRef.current < 800) return; // chờ lệnh tua ban đầu có hiệu lực
      const t = player.getCurrentTime() || 0;
      if (t < cue.start - 0.5 || t > cue.end + 0.5) {
        setLoopIndex(-1); // người dùng tua ra ngoài câu -> tắt lặp
        return;
      }
      if (t >= cue.end - 0.1) {
        // Hết câu -> tua ngay về đầu câu, không dừng; khoá ngắn để không tua lặp nhiều lần
        loopWaitRef.current = true;
        player.seekTo(cue.start + 0.01, "seconds");
        loopTimerRef.current = setTimeout(() => {
          loopWaitRef.current = false;
        }, 300);
      }
    }, 150);
    return () => {
      clearInterval(id);
      clearTimeout(loopTimerRef.current);
      loopWaitRef.current = false;
    };
  }, [loopIndex, cueList]);

  const toggleLoop = (i) => {
    if (loopIndex === i) {
      setLoopIndex(-1);
      return;
    }
    const cue = cueList[i];
    const player = playerRef.current;
    if (!cue || !player) return;
    const target = Math.max(cue.start, 0) + 0.01;
    loopSinceRef.current = Date.now();
    player.seekTo(target, "seconds");
    scheduleSeekSave();
    setLoopIndex(i);
    setStateElm({ playing: true, ...(state.duration > 0 ? { played: target / state.duration } : {}) });
  };

  const boxDelayHandle = () => {
    if (_.isEmpty(subtitles)) return;
    if (!boxDelay) {
      setIndexDelay(0);
      setBoxTracks(false);
      setBoxFont(false);
      setBoxAudio(false);
      setBoxFont(false);
      setBoxSpeed(false);
      setBoxFont(false);
    }
    setBoxDelay(!boxDelay);
  };

  const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const SPEED_STEP = 0.25;
  const formatSpeed = (r) => `${_.round(r, 2)}x`;
  const boxSpeedHandle = () => {
    if (!boxSpeed) {
      setIndexSpeed(Math.max(0, SPEED_OPTIONS.indexOf(state.playbackRate)));
      setBoxTracks(false);
      setBoxFont(false);
      setBoxAudio(false);
      setBoxFont(false);
      setBoxDelay(false);
      setBoxFont(false);
    }
    setBoxSpeed(!boxSpeed);
  };
  // delta === null: về 1x; còn lại: tăng/giảm tương đối. Cũng nhận { set: x } để chọn thẳng một mức
  const changeSpeed = (delta) => {
    const next = delta === null ? 1 : delta && delta.set ? delta.set : _.clamp(_.round(state.playbackRate + delta, 2), 0.25, 3);
    setStateElm({ playbackRate: next });
    try {
      localStorage.setItem("playbackRate", String(next));
    } catch (e) {}
    showToast(`Tốc độ: ${formatSpeed(next)}`);
    handleAutoHide();
  };

  const changeSubDelay = (delta) => {
    const next = delta === null ? 0 : _.clamp(_.round(subDelay + delta, 1), -60, 60);
    setSubDelay(next);
    applySubDelay(next);
    showToast(`Độ trễ phụ đề: ${formatDelay(next)}`);
    handleAutoHide();
  };

  // Phụ đề tải bất đồng bộ / bị nạp lại -> áp lại độ trễ và kéo dài thời gian hiển thị định kỳ
  useEffect(() => {
    applySubDelay(subDelay);
    const id = setInterval(() => applySubDelay(subDelay), 1000);
    return () => clearInterval(id);
  }, [subDelay]);

  // ---------- Pick thư mục để hiện ở trang Home ----------
  // Pick: POST /pick/<đường dẫn thư mục>. Bỏ pick: DELETE /pick/<tên trên Home>.
  // Cập nhật danh sách tại chỗ (không tải lại) để vị trí đang chọn không bị nhảy về đầu.
  const encodePath = (p) => p.split("/").map(encodeURIComponent).join("/");

  const togglePick = (folder) => {
    const isRootList = root === "";
    const folderPath = _.filter([root, pathName, folder.name], (elm) => !!elm).join("/");
    const request = folder.picked
      ? fetch(pickURL + encodeURIComponent(folder.pickedName || folder.name), { method: "DELETE" })
      : fetch(pickURL + encodePath(folderPath), { method: "POST" });
    request
      .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
      .then(({ ok, data }) => {
        if (!ok) throw new Error(data && data.error);
        if (folder.picked) {
          // Bỏ pick: ở Home thì thư mục biến mất khỏi danh sách
          setFolders((list) =>
            isRootList
              ? list.filter((f) => f.name !== folder.name)
              : list.map((f) => (f.name === folder.name ? { ...f, picked: false, pickedName: undefined } : f))
          );
          showToast(`Đã bỏ pick: ${folder.name}`);
        } else {
          setFolders((list) => list.map((f) => (f.name === folder.name ? { ...f, picked: true, pickedName: data.name } : f)));
          showToast(`Đã pick: ${folder.name} (hiện ở trang Home)`);
        }
      })
      .catch(() => showToast("Không pick được thư mục này", 3000));
  };

  const handleActionFile = (fileName, path) => {
    if (fileName) {
      // Chuyển sang video khác bằng nút tới/lui (hoặc hết video): bỏ vị trí đã lưu của video đang xem
      resumeReadyRef.current = false;
      clearResume(pathViewFile);
      history.replace(`/${[path, fileName].join("/")}?type=file`);
    }
  };

  // Theo dõi kích thước khung video (đổi cỡ cửa sổ, vào/ra toàn màn hình) để chữ phụ đề co giãn theo
  const [frameH, setFrameH] = useState(0);
  const [frameW, setFrameW] = useState(0);
  useEffect(() => {
    let ro;
    let timer;
    let tries = 0;
    const measure = (el) => {
      setFrameH(Math.round(el.offsetHeight));
      setFrameW(Math.round(el.offsetWidth));
    };
    const attach = () => {
      const el = document.getElementById("sample_video");
      if (el) {
        measure(el);
        if (typeof ResizeObserver !== "undefined") {
          ro = new ResizeObserver(() => measure(el));
          ro.observe(el);
        }
      } else if (tries++ < 20) {
        timer = setTimeout(attach, 300);
      }
    };
    const onWinResize = () => {
      const el = document.getElementById("sample_video");
      if (el) measure(el);
    };
    attach();
    window.addEventListener("resize", onWinResize);
    document.addEventListener("fullscreenchange", onWinResize);
    return () => {
      clearTimeout(timer);
      if (ro) ro.disconnect();
      window.removeEventListener("resize", onWinResize);
      document.removeEventListener("fullscreenchange", onWinResize);
    };
  }, [type, pathViewFile]);

  // Vùng hình video thật sự hiển thị (trừ viền đen khi khác tỉ lệ khung) — toạ độ ASS tính theo vùng này
  const [picRect, setPicRect] = useState(null);
  // Đổi file hoặc tua sang video khác: xóa vị trí và sub của video cũ để không canh sai
  useEffect(() => {
    setPicRect(null);
    cueStore.set(EMPTY_CUES);
    cueStore2.set(EMPTY_CUES);
    cueIndexStore.set(-1);
    gapStore.set(null);
  }, [pathViewFile]);

  useEffect(() => {
    const calc = () => {
      const frame = document.getElementById("sample_video");
      const videoEl = document.getElementsByTagName("video")[0];
      if (!frame) return;
      const fw = frame.offsetWidth;
      const fh = frame.offsetHeight;
      if (!fw || !fh) return;
      const vw = videoEl ? videoEl.videoWidth : 0;
      const vh = videoEl ? videoEl.videoHeight : 0;
      let r = { left: 0, top: 0, width: fw, height: fh, vw, vh };
      if (vw && vh) {
        const k = Math.min(fw / vw, fh / vh);
        const w = vw * k;
        const h = vh * k;
        r = { left: (fw - w) / 2, top: (fh - h) / 2, width: w, height: h, vw, vh };
      }
      setPicRect((prev) =>
        prev &&
        Math.abs(prev.left - r.left) < 0.5 &&
        Math.abs(prev.top - r.top) < 0.5 &&
        Math.abs(prev.width - r.width) < 0.5 &&
        Math.abs(prev.height - r.height) < 0.5 &&
        prev.vw === r.vw &&
        prev.vh === r.vh
          ? prev
          : r
      );
    };
    calc();
    // Thẻ video có thể bị tạo lại khi đổi file hoặc tua: kiểm tra mỗi giây, chỉ làm việc khi thẻ hoặc khung đổi
    let vid = null;
    let obsFrame = null;
    let ro = null;
    const hasRO = typeof ResizeObserver !== "undefined";
    const frameEl = () => document.getElementById("sample_video");
    const onVidEvent = () => calc();
    // Chỉ các sự kiện báo đổi nguồn video (không gồm playing/loadeddata để tua không đo lại)
    const VID_EVENTS = ["loadedmetadata", "emptied", "resize"];
    if (hasRO) ro = new ResizeObserver(() => calc());
    const bindVideo = () => {
      const cur = document.getElementsByTagName("video")[0] || null;
      const f = frameEl();
      if (cur === vid && f === obsFrame) return;
      if (cur !== vid) {
        if (vid) VID_EVENTS.forEach((ev) => vid.removeEventListener(ev, onVidEvent));
        vid = cur;
        if (vid) VID_EVENTS.forEach((ev) => vid.addEventListener(ev, onVidEvent));
      }
      obsFrame = f;
      if (ro) {
        ro.disconnect();
        if (f) ro.observe(f);
        if (vid) ro.observe(vid);
      }
      calc();
    };
    bindVideo();
    const pollId = setInterval(bindVideo, 1000);
    // Fallback cho trình duyệt TV cũ không có ResizeObserver
    if (!hasRO) window.addEventListener("resize", calc);
    return () => {
      clearInterval(pollId);
      if (ro) ro.disconnect();
      if (vid) VID_EVENTS.forEach((ev) => vid.removeEventListener(ev, onVidEvent));
      if (!hasRO) window.removeEventListener("resize", calc);
    };
  }, [frameW, frameH, pathViewFile]);

  const videoH = frameH || (sample_video ? sample_video.offsetHeight : 0);
  const videoW = frameW || (sample_video ? sample_video.offsetWidth : 0);
  // Cảm ứng + khung hẹp: ẩn nút tua 2 phút (đã có chạm hai bên video) và nút âm lượng (điện thoại có phím cứng),
  // chuyển chữ thời gian lên thanh tiêu đề để 8 nút còn lại to và dễ bấm
  const containerW = sample_video ? sample_video.offsetWidth : videoW;
  const sizeW = audioOnly ? containerW || videoW : videoW; // chỉ nghe: khung video bị thu nhỏ nên lấy độ rộng khung thay vì độ rộng ảnh
  const compactTouch = touch && containerW > 0 && containerW < 700;
  // Điện thoại màn hình hẹp, chưa xem toàn màn hình: ẩn bớt nút chọn sub / font / tốc độ / audio cho đỡ chật
  const hideExtraIcons = compactTouch && !isFullSreen;
  const touchButtons = compactTouch ? 7 : 9; // số nút trên thanh điều khiển
  const touchTimeW = compactTouch ? 0 : 110; // chỗ chừa cho chữ thời gian trên thanh điều khiển
  const barPx =
    touch && containerW
      ? Math.round(Math.min(Math.max((containerW - 24 - touchTimeW) / (touchButtons + 0.2), 34), 56))
      : sizeW
        ? Math.round(Math.min(Math.max(sizeW / 28, 32), 110))
        : 50;
  const titlePx = Math.round(Math.min(Math.max((containerW || sizeW || 600) / 40, 14), 40)); // cỡ chữ tiêu đề, co giãn theo độ rộng khung
  const hideUI = hide && !audioOnly; // chỉ nghe thì thanh điều khiển luôn hiện
  const sizeBar = {
    // Nút điều khiển và chữ thời gian co giãn liên tục theo độ rộng khung video
    "--width-bar": barPx + "px",
    // Không có phụ đề: bỏ khoảng trống dành cho phụ đề/thanh điều khiển (chỉ áp dụng khi có sub)
    "--bar-gap": _.isEmpty(subtitles) ? "0px" : undefined,
    "--font-size": sizeW ? Math.round(Math.min(Math.max(sizeW / 90, touch ? 13 : 11), 26)) + "px" : "12px",
    // Chiều cao tối đa của popup chọn (sub / tốc độ / audio): không cao quá khung video (chỉ nghe: khung rất thấp nên cho tối đa 230px, popup mở lên trên)
    "--menu-max-h": audioOnly ? "230px" : videoH ? Math.max(videoH - barPx - 16, 80) + "px" : "70vh",
    // Tiêu đề video co giãn theo độ rộng khung video
    "--font-size-title": titlePx + "px"
  };

  const toggleAudioOnly = () => {
    if (!audioOnly && isFullSreen) handleFullSreen(false); // đang full screen thì thoát trước khi ẩn hình
    setBrowserFull(false);
    setAudioOnly(!audioOnly);
  };

  useEffect(() => {
    // Chỉ tự full screen trên TV. PC: người dùng tự bật bằng phím F / nút / double click.
    if (sample_video && type === "file" && !isMouse) {
      handleFullSreen(true);
    }
  }, [sample_video]);

  const onFullSreenEvent = (e) => {
    if (!document.fullscreenElement) {
      // TV: thoát full screen = quay về danh sách. PC: ở lại trang xem video.
      // TV: thoát full screen = quay về danh sách, trừ khi đang có popup (popup sẽ do nút back đóng)
      const popupOpen = Object.values(popupRef.current).some(Boolean);
      if (!isMouse && !popupOpen) history.replace(`/${backRootPath}`, { folder: _.last(fullPathRoot) });
      setIsFullSreen(false);
      // Thoát full (kể cả bằng cử chỉ quay lại): về màn dọc, rồi trả lại chế độ tự xoay
      if (touch) lockOrient("portrait").then(() => setTimeout(unlockOrient, 600));
    } else {
      setIsFullSreen(true);
      // Vào full: xoay ngang ngay (trừ video quay dọc)
      if (touch) {
        const v = document.querySelector("#sample_video video");
        const portraitVideo = v && v.videoWidth && v.videoHeight > v.videoWidth;
        if (!portraitVideo) lockOrient("landscape");
      }
    }
  };

  const setStateElm = (value) => {
    if (value && "played" in value) {
      playedRef.current = value.played;
      playbackStore.set(value.played);
    }
    setState((prev) => ({ ...prev, ...value })); // state phẳng: không cần cloneDeep mỗi lần onProgress
  };

  setStateElmRef.current = setStateElm;

  const handleFullSreen = (isFullSreen) => {
    if (isFullSreen) {
      if (audioOnly) setAudioOnly(false); // bấm full screen khi đang chỉ nghe: hiện lại video
      // Cảm ứng: full screen cả khối (video + khung sub) để mở được khung sub bên cạnh
      const fsTarget = touch && stackRef.current ? stackRef.current : sample_video;
      // iPhone Safari không phóng to được khối: dùng chế độ "Toàn trình duyệt" (giữ nguyên sub và các nút)
      const cssFull = () => setBrowserFull(true);
      if (!fsTarget || !fsTarget.requestFullscreen) return cssFull();
      const req = fsTarget.requestFullscreen();
      if (req && req.catch) req.catch(cssFull);
    } else {
      setBrowserFull(false);
      const exitFs = () => {
        const videoEl = document.getElementsByTagName("video")[0];
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
        else if (videoEl && videoEl.webkitExitFullscreen) videoEl.webkitExitFullscreen();
      };
      if (touch) {
        // Khoá dọc trước khi thoát (trình duyệt chỉ cho khoá khi còn đang full); iOS không khoá được thì vẫn thoát
        Promise.resolve(lockOrient("portrait")).catch(() => {}).then(exitFs);
      } else {
        exitFs();
      }
    }
  };

  const handleSeekMouseDown = () => {
    setStateElm({ seeking: true, seekingLine: playedRef.current });
  };

  const handleSeekChange = (e) => {
    setStateElm({ seekingLine: parseFloat(e.target.value) });
  };

  const handleSeekMouseUp = (e) => {
    setStateElm({ seeking: false, played: state.seekingLine, playing: true }); // tua xong thì phát luôn nếu đang dừng
    playerRef.current?.seekTo(parseFloat(state.seekingLine * state.duration), "seconds");
    scheduleSeekSave();
    markSeek();
  };

  const handleChangeSeek = (isNext, seconds) => {
    let newSeconds = parseFloat(playedRef.current * state.duration) + (isNext ? seconds || 15 : -(seconds || 15));
    newSeconds = newSeconds > 0 ? newSeconds : 0;
    setStateElm({ played: newSeconds / state.duration, playing: true }); // tua xong thì phát luôn nếu đang dừng
    playerRef.current?.seekTo(newSeconds, "seconds");
    scheduleSeekSave();
    markSeek();
  };

  // Sau một lần tua, các sự kiện chuột/chạm ngay sau đó (click, di chuột) không được kéo thời gian ẩn về 3 giây
  const seekAtRef = useRef(0);
  const markSeek = () => {
    seekAtRef.current = Date.now();
    // Đang ẩn thanh điều khiển thì tua không hiện nó ra; chỉ làm mới bộ đếm khi đang hiện
    if (!hide) handleAutoHide(null, 1000);
  };

  const handleAutoHide = (event, delay = 3000) => {
    const ms = delay === 3000 && Date.now() - seekAtRef.current < 1500 ? 1000 : delay;
    setHide(false);
    clearTimeout(currentRef.current);
    // Chế độ chuột: luôn tự ẩn sau 3s, không phụ thuộc indexFile (indexFile chỉ dùng cho chế độ remote)
    // Chế độ remote: chỉ tự ẩn khi đang ở thanh điều khiển chính (indexFile === 0)
    if (isMouse || indexFile === 0) {
      currentRef.current = setTimeout(() => {
        setHide(true);
        setBoxTracks(false);
        setBoxFont(false);
        setBoxAudio(false);
        setBoxFont(false);
        setBoxDelay(false);
        setBoxFont(false);
        setBoxSpeed(false);
        setBoxFont(false);
        if (!isMouse) setIndexFile(0);
      }, ms);
    }
  };

  // Đang dừng rồi chạy lại (bấm play, tua, phím tắt...): giao diện điều khiển ẩn sau 1 giây
  const prevPlayingRef = useRef(state.playing);
  useEffect(() => {
    const wasPlaying = prevPlayingRef.current;
    prevPlayingRef.current = state.playing;
    if (!wasPlaying && state.playing) handleAutoHide(null, 1000);
  }, [state.playing]);

  const getSubtitles = () => {
    fetch(trasksURL + pathViewFile)
      .then((response) => response.json())
      .then((data) => {
        if (_.isArray(data)) {
          setSubtitles(data);
        } else {
          setTimeout(() => {
            getSubtitles();
          }, 3000);
        }
      });
  };

  const actionInListFileHandle = (action) => {
    let newIndex = action ? indexFile + 1 : indexFile - 1;
    if (newIndex < 0) newIndex = folders.length - 1;
    if (newIndex >= folders.length) newIndex = 0;
    setIndexFile(newIndex);
  };

  const upDownVideoHandle = (action) => {
    if (boxDelay) {
      if (!action && indexDelay === 0) {
        setBoxDelay(false);
        setBoxFont(false);
        setIndexFile(0);
        return;
      }
      let newIndex = action ? indexDelay + 1 : indexDelay - 1;
      if (newIndex < 0) newIndex = 2;
      if (newIndex > 2) newIndex = 0;
      setIndexDelay(newIndex);
      return;
    }
    if (boxAudio) {
      if (!action && indexAudio === 0) {
        setBoxAudio(false);
        setBoxFont(false);
        setIndexFile(0);
        return;
      }
      let newIndex = action ? indexAudio + 1 : indexAudio - 1;
      if (newIndex < 0) newIndex = audioList.length - 1;
      if (newIndex >= audioList.length) newIndex = 0;
      setIndexAudio(newIndex);
      return;
    }
    if (boxFont) {
      if (!action && indexFont === 0) {
        setBoxFont(false);
        setIndexFile(0);
        return;
      }
      const n = SUB_FONT_CHOICES.length;
      setIndexFont(((action ? indexFont + 1 : indexFont - 1) + n) % n);
      return;
    }
    if (boxSpeed) {
      if (!action && indexSpeed === 0) {
        setBoxSpeed(false);
        setIndexFile(0);
        return;
      }
      const n = SPEED_OPTIONS.length;
      setIndexSpeed(((action ? indexSpeed + 1 : indexSpeed - 1) + n) % n);
      return;
    }
    if (!boxTracks) {
      let newIndex = action ? 3 : 0;
      if (indexFile === 0 && !action) {
        setHide(true);
        if (indexFile === 3 && action) setIndexFile(0);
      } else {
        setIndexFile(newIndex);
      }
    } else {
      // Danh sách điều hướng: Sub 1 (Off + n sub) rồi tới Sub 2 (Off + các sub khác Sub 1), khi có từ 2 sub trở lên
      if (!action && indexSub === 0) {
        setBoxTracks(false);
        setBoxFont(false);
        setIndexFile(0);
        return;
      }
      const subCount = subtitles.length;
      const sub2Count = subCount > 1 ? subtitles.filter((sub) => sub.language !== activeSubLang).length + 1 : 0;
      const maxIndex = subCount + sub2Count;
      let newIndex = action ? indexSub + 1 : indexSub - 1;
      if (newIndex < 0) newIndex = maxIndex;
      if (newIndex > maxIndex) newIndex = 0;
      setIndexSub(newIndex);
    }
  };

  const leftRightVideoHandle = (action) => {
    if (indexFile === 0) {
      handleChangeSeek(action);
    } else {
      let newIndex = action ? indexFile + 1 : indexFile - 1;
      if (newIndex < 1) newIndex = 12;
      if (newIndex > 12) newIndex = 1;
      setIndexFile(newIndex);
    }
  };

  const boxTrackHandle = () => {
    if (!_.isEmpty(subtitles) && !boxTracks) {
      const index = _.findIndex(subtitles, (s) => !!s.default);
      setIndexSub(index + 1);
    }
    if (!_.isEmpty(subtitles)) {
      setBoxAudio(false);
      setBoxFont(false);
      setBoxDelay(false);
      setBoxFont(false);
      setBoxSpeed(false);
      setBoxFont(false);
      setBoxTracks(!boxTracks);
    }
  };

  // ---------- Điều khiển bằng bàn phím ----------
  const SEEK_STEP = 10; // giây, phím ← →
  const SEEK_STEP_LONG = 60; // giây, Shift + ← →

  const seekBy = (delta) => {
    const player = playerRef.current;
    if (!player) return;
    const current = player.getCurrentTime() || 0;
    const max = state.duration > 0 ? Math.max(state.duration - 1, 0) : Infinity;
    const target = Math.min(Math.max(current + delta, 0), max);
    player.seekTo(target, "seconds");
    scheduleSeekSave();
    setStateElm({ playing: true, ...(state.duration > 0 ? { played: target / state.duration } : {}) }); // tua xong thì phát luôn nếu đang dừng
    markSeek();
  };

  const togglePlay = () => {
    setStateElm({ playing: !state.playing });
    handleAutoHide();
  };

  const changeVolume = (delta) => {
    const volume = Math.min(Math.max(_.round(state.volume + delta, 2), 0), 1);
    setStateElm({ volume, muted: false });
    handleAutoHide();
  };

  // Gắn lại listener sau mỗi lần render để handler luôn thấy state mới nhất
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target && e.target.tagName;
      if (tag === "TEXTAREA" || (tag === "INPUT" && e.target.type !== "range")) return;

      // Tránh việc phím Space/Enter vừa chạy shortcut vừa "bấm" nút đang được focus
      const active = document.activeElement;
      if (active && (active.tagName === "BUTTON" || (active.tagName === "INPUT" && active.type === "range"))) {
        active.blur();
      }

      if (type === "file") {
        switch (e.key) {
          case " ":
          case "Spacebar":
          case "Enter":
          case "k":
          case "K":
          case "MediaPlayPause":
            e.preventDefault();
            if (!e.repeat) togglePlay();
            break;
          case "MediaPlay":
            e.preventDefault();
            setStateElm({ playing: true });
            break;
          case "MediaPause":
            e.preventDefault();
            setStateElm({ playing: false });
            break;
          case "ArrowRight":
            e.preventDefault();
            seekBy(e.shiftKey ? SEEK_STEP_LONG : SEEK_STEP);
            break;
          case "ArrowLeft":
            e.preventDefault();
            seekBy(-(e.shiftKey ? SEEK_STEP_LONG : SEEK_STEP));
            break;
          case "l":
          case "L":
          case "MediaFastForward":
            e.preventDefault();
            seekBy(SEEK_STEP_LONG / 6);
            break;
          case "j":
          case "J":
          case "MediaRewind":
            e.preventDefault();
            seekBy(-SEEK_STEP_LONG / 6);
            break;
          case "ArrowUp":
            e.preventDefault();
            changeVolume(0.1);
            break;
          case "ArrowDown":
            e.preventDefault();
            changeVolume(-0.1);
            break;
          case "m":
          case "M":
            e.preventDefault();
            setStateElm({ muted: !state.muted });
            break;
          case "a":
          case "A":
            e.preventDefault();
            if (!e.repeat) cycleAudio();
            break;
          case "]":
          case ">":
            e.preventDefault();
            changeSpeed(SPEED_STEP);
            break;
          case "[":
          case "<":
            e.preventDefault();
            changeSpeed(-SPEED_STEP);
            break;
          case "\\":
            e.preventDefault();
            changeSpeed(null);
            break;
          case "h":
          case "H":
            e.preventDefault();
            changeSubDelay(e.shiftKey ? SUB_DELAY_STEP_LONG : SUB_DELAY_STEP);
            break;
          case "g":
          case "G":
            e.preventDefault();
            changeSubDelay(-(e.shiftKey ? SUB_DELAY_STEP_LONG : SUB_DELAY_STEP));
            break;
          case "n":
          case "N":
          case "PageDown":
          case "MediaTrackNext":
            e.preventDefault();
            handleActionFile(nextFile, backRootPath);
            break;
          case "p":
          case "P":
          case "PageUp":
          case "MediaTrackPrevious":
            e.preventDefault();
            handleActionFile(previousFile, backRootPath);
            break;
          case "f":
          case "F":
            e.preventDefault();
            handleFullSreen(!isFullSreen);
            break;
          case "v":
          case "V":
            // Chỉ nghe tiếng (ẩn / hiện video)
            e.preventDefault();
            if (isMouse && !e.repeat) toggleAudioOnly();
            break;
          case "Escape":
          case "Backspace":
            if (browserFull) {
              e.preventDefault();
              setBrowserFull(false);
              break;
            }
            // Đang full screen thì Esc do trình duyệt xử lý (thoát full screen); lần sau mới quay về danh sách
            if (!document.fullscreenElement) {
              e.preventDefault();
              if (closePopupIfOpen()) break;
              history.replace(`/${backRootPath}`, { folder: _.last(fullPathRoot) });
            }
            break;
          default:
            break;
        }
      } else {
        // Màn hình danh sách thư mục / file
        switch (e.key) {
          case "ArrowUp":
          case "ArrowLeft":
            e.preventDefault();
            if (!_.isEmpty(folders)) actionInListFileHandle(false);
            break;
          case "ArrowDown":
          case "ArrowRight":
            e.preventDefault();
            if (!_.isEmpty(folders)) actionInListFileHandle(true);
            break;
          case "Enter": {
            e.preventDefault();
            const link = document.getElementsByClassName("f-active")[0]?.getElementsByTagName("a")[0];
            if (link) link.click();
            break;
          }
          case "Backspace":
            if (root !== "") {
              e.preventDefault();
              history.replace(`/${backRootPath}`, { folder: _.last(fullPathRoot) });
            }
            break;
          default:
            break;
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // ---------- Chạm hai bên video để tua (màn hình cảm ứng) ----------
  const TAP_ZONE = 0.28; // mỗi bên chiếm 28% bề ngang video
  const TAP_SEEK = 10; // giây mỗi lần chạm
  const [tapHint, setTapHint] = useState(null); // { side, total }
  const tapAccumRef = useRef({ side: "", total: 0, time: 0 });
  const tapHintTimerRef = useRef(null);

  const tapZoneOf = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / (rect.width || 1);
    return x < TAP_ZONE ? "left" : x > 1 - TAP_ZONE ? "right" : "center";
  };

  const DOUBLE_TAP_MS = 280; // hai lần chạm cách nhau không quá thời gian này mới tính là chạm đôi
  const tapPendingRef = useRef(null); // lần chạm đơn ở hai bên đang chờ xem có phải chạm đôi không
  const playingRef = useRef(true);
  playingRef.current = state.playing;

  const doTapSeek = (zone) => {
    const now = Date.now();
    const acc = tapAccumRef.current;
    // chạm liên tiếp cùng một bên thì cộng dồn số giây hiển thị
    const total = acc.side === zone && now - acc.time < 900 ? acc.total + TAP_SEEK : TAP_SEEK;
    tapAccumRef.current = { side: zone, total, time: now };
    seekBy(zone === "left" ? -TAP_SEEK : TAP_SEEK);
    setTapHint({ side: zone, total });
    clearTimeout(tapHintTimerRef.current);
    tapHintTimerRef.current = setTimeout(() => setTapHint(null), 800);
  };

  const handleOverlayTap = (e) => {
    // Bấm ra ngoài chữ sub (phát / tạm dừng): bỏ tô đen từ đang chọn
    const sel = window.getSelection && window.getSelection();
    if (sel && sel.rangeCount) sel.removeAllRanges();
    if (touch) {
      const zone = tapZoneOf(e);
      if (zone !== "center") {
        const now = Date.now();
        const pend = tapPendingRef.current;
        const acc = tapAccumRef.current;
        const chaining = acc.side === zone && now - acc.time < 900; // đang tua liên tục: mỗi cú chạm tiếp theo tua tiếp
        const isDouble = pend && pend.zone === zone && now - pend.time < DOUBLE_TAP_MS;
        if (chaining || isDouble) {
          if (pend) clearTimeout(pend.timer);
          tapPendingRef.current = null;
          doTapSeek(zone); // chạm đôi -> tua
          return;
        }
        // Chạm 1 lần: chờ xem có chạm lần 2 không; nếu không thì phát / dừng video
        if (pend) {
          clearTimeout(pend.timer);
          if (pend.zone !== zone) setStateElmRef.current({ playing: !playingRef.current }); // chạm đơn bên kia vẫn tính là phát / dừng
        }
        const timer = setTimeout(() => {
          tapPendingRef.current = null;
          setStateElmRef.current({ playing: !playingRef.current });
        }, DOUBLE_TAP_MS);
        tapPendingRef.current = { zone, time: now, timer };
        return;
      }
    }
    setStateElm({ playing: !state.playing });
  };

  const handleOverlayDoubleClick = (e) => {
    // TV: bấm OK nhanh sẽ thành "double click"; ở TV thoát full screen = quay về danh sách nên tuyệt đối không xử lý double click
    if (!isMouse) return;
    // Chạm 2 lần ở hai bên = tua 2 lần, không bật/tắt full screen
    if (touch && tapZoneOf(e) !== "center") return;
    // Cảm ứng: chạm đôi giữa màn hình không bật full screen (dễ bị kích hoạt nhầm khi bấm play).
    // Muốn full screen thì bấm nút phóng to.
    if (touch) return;
    handleFullSreen(!isFullSreen);
  };

  // ---------- Remote kiểu con trỏ: đọc hướng di chuyển + lọc "nảy ngược" ----------
  // Khi con trỏ chạm mép màn hình, một số TV đẩy con trỏ ngược lại ngay sau khi nhận nút (vd bấm trái -> sang trái 1 nấc
  // rồi tự sang phải). Bỏ qua sự kiện ngược chiều trên cùng trục nếu nó xảy ra ngay sau một thao tác.
  const REMOTE_MIN_MOVE = 5; // px, nhỏ hơn thì coi là nhiễu
  const REMOTE_BOUNCE_MS = 250; // cửa sổ thời gian để coi sự kiện ngược chiều là "nảy lại"
  const lastRemoteMoveRef = useRef({ axis: "", dir: 0, time: 0 });

  const readRemoteMove = (event) => {
    const { movementX, movementY } = event;
    let axis = "";
    let value = 0;
    if (!movementX && movementY && Math.abs(movementY) > REMOTE_MIN_MOVE) {
      axis = "y";
      value = movementY;
    } else if (movementX && !movementY && Math.abs(movementX) > REMOTE_MIN_MOVE) {
      axis = "x";
      value = movementX;
    } else {
      return null;
    }
    const dir = value > 0 ? 1 : -1;
    const now = Date.now();
    const last = lastRemoteMoveRef.current;
    if (last.axis === axis && last.dir === -dir && now - last.time < REMOTE_BOUNCE_MS) {
      lastRemoteMoveRef.current = { ...last, time: now }; // gia hạn: chuỗi nảy nhiều nhịp vẫn bị bỏ qua
      return null;
    }
    lastRemoteMoveRef.current = { axis, dir, time: now };
    return { axis, forward: dir > 0 };
  };

  // Lớp phụ đề: chỉ dựng lại khi cue / sub / vị trí khung / trạng thái liên quan đổi (không dựng lại mỗi lần onProgress)
  const onWordRef = useRef(null);
  const resumeSaveAtRef = useRef(0);
  // Lưu vị trí xem dở sau khi tua: đợi 3 giây không tua nữa mới lưu vị trí hiện tại,
  // rồi tính lại mốc 15 giây cho lần lưu định kỳ.
  const seekSavePendingRef = useRef(null);
  const pathViewRef = useRef(pathViewFile);
  pathViewRef.current = pathViewFile;
  const flushSeekSave = () => {
    const pending = seekSavePendingRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    seekSavePendingRef.current = null;
    pending.run();
  };
  const scheduleSeekSave = () => {
    if (seekSavePendingRef.current) clearTimeout(seekSavePendingRef.current.timer);
    const run = () => {
      const player = playerRef.current;
      if (!player || !pathViewRef.current) return;
      const t = player.getCurrentTime() || 0;
      if (t < 1 || playedRef.current >= RESUME_MAX_FRACTION) return;
      resumeSaveAtRef.current = Date.now();
      setResume(pathViewRef.current, t);
    };
    seekSavePendingRef.current = { timer: setTimeout(flushSeekSave, 3000), run };
  };
  useEffect(() => () => flushSeekSave(), []);
  onWordRef.current = openTranslate;
  const controlsHidden = hide && state.playing;
  // Callback ổn định (đọc qua ref) để SubtitleLayer memo không render lại vô ích
  const grabStable = React.useCallback(() => playingRef.current && setStateElmRef.current({ playing: false }), []);
  const getTimeStable = React.useCallback(() => (playerRef.current ? playerRef.current.getCurrentTime() || 0 : 0), []);
  const wordStable = React.useCallback((text, anchor, meta) => onWordRef.current && onWordRef.current(text, anchor, meta), []);

  return (
    <>
      <div
        className="App"
        onMouseMove={(event) => {
          if (!isMouse && !isFullSreen) {
            const move = readRemoteMove(event);
            if (move) actionInListFileHandle(move.forward);
          }
        }}
        onClick={() => {
          if (!isMouse) {
            document.getElementsByClassName("f-active")[0].getElementsByTagName("a")[0].click();
          }
        }}
      >
        <div className="flex min-h-screen flex-col items-center justify-start text-[calc(10px+2vmin)] text-white max-[800px]:min-h-dvh max-[800px]:overflow-x-clip">
          <div
            className="w-full max-w-250 mx-auto box-border text-left text-[20px] max-[800px]:h-auto max-[800px]:w-full max-[800px]:overflow-visible max-[800px]:px-3 max-[800px]:pt-3 max-[800px]:pb-8 max-[800px]:text-[16px]"
            id="body"
            style={isMouse && type === "file" ? { width: "96vw", maxWidth: "1800px", height: "auto", overflow: "visible" } : undefined}
          >
            {/* Hàng đầu trang: nút quay lại (icon) + đường dẫn mục. Trang xem file không hiện tên file. */}
            <div className="flex items-start gap-3 mb-6 min-w-0 pt-4 compact:flex-wrap compact:items-center compact:gap-2 compact:mb-2 compact:px-0 compact:pb-0">
              {root !== "" && (
                <Link
                  id={`back_0`}
                  className="flex-none inline-flex items-center justify-center w-10 h-10 rounded-full text-[aliceblue] no-underline [-webkit-tap-highlight-color:transparent] outline-none [&_svg]:w-[26px] [&_svg]:h-[26px] hover:bg-[rgba(255,255,255,0.14)] focus-visible:bg-[rgba(255,255,255,0.14)] compact:w-[34px] compact:h-[34px] compact:[&_svg]:w-[22px] compact:[&_svg]:h-[22px]"
                  to={`/${backRootPath}`}
                  title="Quay lại"
                  aria-label="Quay lại"
                >
                  <ArrowBackIcon />
                </Link>
              )}
              <div className="flex-[1_1_auto] min-w-0 pt-[7px] leading-[1.3] [overflow-wrap:break-word] compact:pt-0 compact:text-[15px]">
                <b>
                  {root !== "" ? (
                    <Link id={`path_0`} to="/">
                      Home
                    </Link>
                  ) : (
                    "Home"
                  )}
                </b>
                {(type === "file" ? _.dropRight(fullPathRoot) : fullPathRoot).map((path, index, crumbs) => {
                  const currentPathArr = _.dropRight(fullPathRoot, fullPathRoot.length - index - 1);
                  const isCurrent = type !== "file" && index + 1 === crumbs.length; // thư mục đang mở: chỉ hiện chữ
                  return (
                    <b key={index}>
                      {" / "}
                      {root !== "" && !isCurrent && (
                        <Link id={`path_${index + 1}`} to={`/${currentPathArr.join("/")}`}>
                          {path}
                        </Link>
                      )}
                      {root !== "" && isCurrent && path}
                    </b>
                  );
                })}
                {type === "file" && <AddSubtitle apiBase={`http://${hostname}:80`} videoPath={pathViewFile} onSaved={() => getSubtitles()} />}
              </div>
              {isMouse && (
                <div className="ml-auto flex flex-wrap justify-end gap-2 shrink-0 min-w-0 max-w-full compact:order-first compact:w-full compact:ml-0 compact:justify-start compact:gap-1.5">
                  {type === "file" && !audioOnly && (
                    <button
                      type="button"
                      className={`inline-flex items-center gap-1.5 px-3 py-1 text-[15px] leading-[1.4] text-white no-underline whitespace-nowrap border border-[rgba(255,255,255,0.35)] rounded-lg hover:bg-[rgba(255,255,255,0.14)] focus-visible:bg-[rgba(255,255,255,0.14)] hover:border-[rgba(255,255,255,0.7)] focus-visible:border-[rgba(255,255,255,0.7)] compact:box-border compact:w-[34px] compact:h-[34px] compact:p-0 compact:justify-center compact:text-[17px] compact:rounded-full bg-transparent font-[inherit] text-white cursor-pointer ${browserFull ? "!border-[#ffd700] !bg-[rgba(255,215,0,0.2)]" : ""}`}
                      onClick={() => setBrowserFull(!browserFull)}
                      aria-pressed={browserFull}
                      title={browserFull ? "Thoát toàn trình duyệt (Esc)" : "Phóng video toàn trình duyệt"}
                      aria-label={browserFull ? "Thoát toàn trình duyệt" : "Toàn trình duyệt"}
                    >
                      {browserFull ? <HiArrowsPointingIn size="16" /> : <HiArrowsPointingOut size="16" />}
                      <span className="compact:hidden">{browserFull ? "Thoát toàn trình duyệt" : "Toàn trình duyệt"}</span>
                    </button>
                  )}
                  {type === "file" && (
                    <button
                      type="button"
                      className={`inline-flex items-center gap-1.5 px-3 py-1 text-[15px] leading-[1.4] text-white no-underline whitespace-nowrap border border-[rgba(255,255,255,0.35)] rounded-lg hover:bg-[rgba(255,255,255,0.14)] focus-visible:bg-[rgba(255,255,255,0.14)] hover:border-[rgba(255,255,255,0.7)] focus-visible:border-[rgba(255,255,255,0.7)] compact:box-border compact:w-[34px] compact:h-[34px] compact:p-0 compact:justify-center compact:text-[17px] compact:rounded-full bg-transparent font-[inherit] text-white cursor-pointer ${audioOnly ? "!border-[#ffd700] !bg-[rgba(255,215,0,0.2)]" : ""}`}
                      onClick={toggleAudioOnly}
                      aria-pressed={audioOnly}
                      title={audioOnly ? "Hiện video (V)" : "Chỉ nghe tiếng, ẩn video (V)"}
                      aria-label={audioOnly ? "Hiện video" : "Chỉ nghe"}
                    >
                      {audioOnly ? (
                        // đang chỉ nghe: biểu tượng máy quay = bấm để hiện lại video
                        <CameraIcon width="16" height="16" />
                      ) : (
                        // tai nghe = bấm để chỉ nghe tiếng
                        <HeadphoneIcon width="16" height="16" />
                      )}
                      <span className="compact:hidden">{audioOnly ? "Hiện video" : "Chỉ nghe"}</span>
                    </button>
                  )}
                  {type === "file" && !_.isEmpty(subtitles) && (
                    <button
                      type="button"
                      className={`inline-flex items-center gap-1.5 px-3 py-1 text-[15px] leading-[1.4] text-white no-underline whitespace-nowrap border border-[rgba(255,255,255,0.35)] rounded-lg hover:bg-[rgba(255,255,255,0.14)] focus-visible:bg-[rgba(255,255,255,0.14)] hover:border-[rgba(255,255,255,0.7)] focus-visible:border-[rgba(255,255,255,0.7)] compact:box-border compact:w-[34px] compact:h-[34px] compact:p-0 compact:justify-center compact:text-[17px] compact:rounded-full bg-transparent font-[inherit] text-white cursor-pointer ${cuePanelHidden ? "!border-[#ffd700] !bg-[rgba(255,215,0,0.2)]" : ""}`}
                      onClick={() => setCuePanelHidden(!cuePanelHidden)}
                      aria-pressed={cuePanelHidden}
                      title={cuePanelHidden ? "Hiện khung phụ đề bên phải" : "Ẩn khung phụ đề bên phải"}
                      aria-label={cuePanelHidden ? "Hiện khung phụ đề" : "Ẩn khung phụ đề"}
                    >
                      {cuePanelHidden ? <PanelHiddenIcon width="16" height="16" /> : <PanelIcon width="16" height="16" />}
                      <span className="compact:hidden">{cuePanelHidden ? "Hiện khung sub" : "Ẩn khung sub"}</span>
                    </button>
                  )}
                  <a
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-[15px] leading-[1.4] text-white no-underline whitespace-nowrap border border-[rgba(255,255,255,0.35)] rounded-lg hover:bg-[rgba(255,255,255,0.14)] focus-visible:bg-[rgba(255,255,255,0.14)] hover:border-[rgba(255,255,255,0.7)] focus-visible:border-[rgba(255,255,255,0.7)] compact:box-border compact:w-[34px] compact:h-[34px] compact:p-0 compact:justify-center compact:text-[17px] compact:rounded-full"
                    href="/translate-words"
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Danh sách từ đã lưu"
                    aria-label="Từ đã lưu"
                  >
                    <span aria-hidden="true">★</span>
                    <span className="compact:hidden">Từ đã lưu</span>
                  </a>
                  <a
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-[15px] leading-[1.4] text-white no-underline whitespace-nowrap border border-[rgba(255,255,255,0.35)] rounded-lg hover:bg-[rgba(255,255,255,0.14)] focus-visible:bg-[rgba(255,255,255,0.14)] hover:border-[rgba(255,255,255,0.7)] focus-visible:border-[rgba(255,255,255,0.7)] compact:box-border compact:w-[34px] compact:h-[34px] compact:p-0 compact:justify-center compact:text-[17px] compact:rounded-full"
                    href="/notes"
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Ghi chú"
                    aria-label="Ghi chú"
                  >
                    <span aria-hidden="true">✎</span>
                    <span className="compact:hidden">Ghi chú</span>
                  </a>
                  <a
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-[15px] leading-[1.4] text-white no-underline whitespace-nowrap border border-[rgba(255,255,255,0.35)] rounded-lg hover:bg-[rgba(255,255,255,0.14)] focus-visible:bg-[rgba(255,255,255,0.14)] hover:border-[rgba(255,255,255,0.7)] focus-visible:border-[rgba(255,255,255,0.7)] compact:box-border compact:w-[34px] compact:h-[34px] compact:p-0 compact:justify-center compact:text-[17px] compact:rounded-full"
                    href="/translate-settings"
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Cấu hình dịch: ngôn ngữ, Gemini, đồng bộ Google Sheet"
                    aria-label="Cấu hình dịch"
                  >
                    <span aria-hidden="true">⚙</span>
                    <span className="compact:hidden">Cấu hình dịch</span>
                  </a>
                </div>
              )}
            </div>
            {type !== "file" ? (
              <div className="pb-8">
                {folders.map((folder, index) => {
                  const fullPath = _.filter([root, pathName, folder.name], (elm) => !!elm).join("/");
                  return (
                    <div
                      className={`App-item py-[5px] max-[800px]:flex max-[800px]:items-start max-[800px]:py-[9px] ${indexFile === index ? "f-active" : ""}`}
                      id={`file_${index}`}
                      key={index}
                    >
                      <img
                        className="max-[800px]:w-[18px] max-[800px]:flex-none max-[800px]:mt-[3px]"
                        src={folder.type === "file" ? fileIcon : folderIcon}
                        alt="icon"
                      />
                      <Link className="row-link" to={`/${fullPath}${folder.type === "file" ? "?type=file" : ""}`}>
                        {folder.name}
                      </Link>
                      {/* Home: ổ đĩa không có nút, thư mục đã pick có nút "Bỏ pick". Trong thư mục: thư mục con có nút Pick. TV (remote) không hiện nút. */}
                      {isMouse && folder.type === "folder" && (root !== "" || folder.picked) && (
                        <button
                          type="button"
                          className={`ml-3 rounded-full border border-[#808080] bg-transparent px-2.5 py-px align-middle flex-none cursor-pointer text-[0.7em] leading-[1.6] text-[#bbb] hover:border-[#61dafb] hover:text-[#61dafb] max-[800px]:ml-auto max-[800px]:px-3 max-[800px]:py-1 max-[800px]:text-[0.8em] ${folder.picked ? "!border-[#ffd700] !text-[#ffd700]" : ""}`}
                          title={folder.picked ? "Bỏ pick (xoá khỏi trang Home)" : "Pick để hiện ở trang Home"}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            togglePick(folder);
                          }}
                        >
                          {folder.picked ? (root === "" ? "Bỏ pick" : "Đã pick ✓") : "Pick"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                ref={stackRef}
                style={
                  isMouse
                    ? fsSide
                      ? { display: "flex", flexDirection: "row", gap: 0, alignItems: "stretch", width: "100vw", height: "100vh", background: "#000" }
                      : layoutStacked
                        ? { display: "flex", flexDirection: "column", gap: "12px", width: "100%" }
                        : { display: "flex", gap: "12px", alignItems: "flex-start" }
                    : undefined
                }
              >
                <div
                  className="player-wrapper"
                  style={
                    browserFull && isMouse && !audioOnly
                      ? { position: "fixed", inset: 0, width: "100vw", height: "100vh", zIndex: 40, background: "#000" }
                      : isMouse
                        ? fsSide
                          ? { height: "100%", flex: 1, minWidth: 0 }
                          : audioOnly
                            ? { width: "100%", height: 0, overflow: "hidden", marginBottom: "-12px" } // chỉ nghe: ẩn hẳn cả khung video lẫn thanh điều khiển (video vẫn chạy); -12px bù khoảng cách giữa hai khối xếp dọc
                            : stacked
                              ? { width: "100%", height: Math.round((bodyW * 9) / 16) + "px" } // video 16:9 chiếm hết bề ngang
                              : { height: fillH, flex: 1, minWidth: 0 }
                        : undefined
                  }
                >
                  <div
                    onMouseMove={(event) => {
                      handleAutoHide();
                      if (!isMouse && isFullSreen) {
                        const move = readRemoteMove(event);
                        if (move) {
                          if (move.axis === "y") upDownVideoHandle(move.forward);
                          else leftRightVideoHandle(move.forward);
                        }
                      }
                    }}
                    onClick={() => {
                      handleAutoHide();
                      if (!isMouse) {
                        if (indexFile === 0) {
                          setStateElm({ playing: !state.playing });
                        } else if (boxDelay) {
                          document.getElementsByClassName("d-active")[0]?.click();
                        } else if (boxAudio) {
                          document.getElementsByClassName("a-active")[0]?.click();
                        } else if (boxFont) {
                          document.getElementsByClassName("fo-active")[0]?.click();
                        } else if (boxSpeed) {
                          document.getElementsByClassName("sp-active")[0]?.click();
                        } else if (boxTracks) {
                          document.getElementsByClassName("s-active")[0]?.click();
                        } else {
                          document.getElementsByClassName("f-active")[0].click();
                        }
                      }
                    }}
                    id="sample_video"
                    className={`v-vlite ${state.playing ? "v-playing" : "v-paused"} ${hideUI ? "nocursor" : ""} ${isMouse ? "" : "v-remote"} ${audioOnly ? "audio-only" : ""}`}
                    style={sizeBar}
                  >
                    {!isMouse && <div className="mang"></div>}
                    {safariError && (
                      <div
                        role="alert"
                        style={{ position: "absolute", inset: 0, zIndex: 20, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 24, textAlign: "center", color: "#fff", background: "rgba(0,0,0,0.75)" }}
                      >
                        <div style={{ fontSize: 20, fontWeight: 600 }}>{safariError}</div>
                        <div style={{ fontSize: 15, opacity: 0.8 }}>Hãy thử mở bằng trình duyệt khác (Chrome, Edge) hoặc dùng file mp4.</div>
                      </div>
                    )}
                    {!!subtitles && (
                      <ReactPlayer
                        ref={playerRef}
                        className="react-player vlite-js"
                        // style={{ "--shadow": borderText(5, "#000") }}
                        controls={state.controls}
                        url={mediaSrc || publicURL + pathViewFile}
                        pip={state.pip}
                        playing={state.playing}
                        light={state.light}
                        loop={state.loop}
                        playbackRate={state.playbackRate}
                        volume={state.volume}
                        muted={state.muted}
                        onReady={() => {
                          if (resumeAtRef.current !== null && playerRef.current) {
                            playerRef.current.seekTo(resumeAtRef.current, "seconds");
                            resumeAtRef.current = null;
                          }
                          resumeReadyRef.current = true;
                          setSafariError("");
                        }}
                        progressInterval={300}
                        onError={() => {
                          if (isSafariBrowser && (mediaSrc || !needRemux)) setSafariError("Safari không phát được file này");
                        }}
                        onDuration={(duration) => setStateElm({ duration: duration })}
                        onEnded={() => handleActionFile(nextFile, backRootPath)}
                        onProgress={(stage) => {
                          playedRef.current = stage.played;
                          // Safari: giữ <audio> khớp với video (sau khi tua hoặc lệch)
                          const aEl = audioElRef.current;
                          if (aEl && audioSrc && Math.abs(aEl.currentTime - stage.playedSeconds) > 0.4) aEl.currentTime = stage.playedSeconds;
                          playbackStore.set(stage.played); // chỉ thành phần hiển thị thời gian nhận, Home không render lại
                          // Chỉ lưu khi đã tua xong vị trí cũ, tránh ghi đè bằng số 0
                          if (!resumeReadyRef.current || resumeAtRef.current !== null) return;
                          if (stage.played >= RESUME_MAX_FRACTION) clearResume(pathViewFile);
                          else if (stage.playedSeconds > 0 && Date.now() - resumeSaveAtRef.current > 15000) {
                            resumeSaveAtRef.current = Date.now();
                            setResume(pathViewFile, stage.playedSeconds);
                          }
                        }}
                        config={{
                          attributes: {
                            crossOrigin: "anonymous"
                          },
                          file: {
                            // playsinline: iPhone phát ngay trong khung app thay vì ép sang trình phát gốc toàn màn hình
                            attributes: { playsInline: true, "webkit-playsinline": "true" },
                            tracks: subtitles.map((sub, index) => ({
                              kind: "subtitles",
                              src: subtitlesURL + pathViewFile + `?language=${sub.language}`,
                              srcLang: sub.language,
                              default: true,
                              className: "subtitle-track"
                            }))
                          }
                        }}
                      />
                    )}

                    {!audioOnly && !subOverlayOff && subStyle === "slide" && <SlideSubtitleLayer rect={picRect} lang={activeSubLang} secondary={secLang} controlsHidden={controlsHidden} saved={savedMatcher} hover={isMouse && !touch} onWord={wordStable} />}
                    {!audioOnly && !subOverlayOff && (
                      <SubtitleLayer
                        meta={assMeta}
                        rect={picRect}
                        secondaryOn={!!secLang}
                        controlsHidden={controlsHidden}
                        posMode={subStyle === "slide" ? "only" : undefined}
                        saved={savedMatcher}
                        hover={isMouse && !touch}
                        onGrab={grabStable}
                        onWord={wordStable}
                        getTime={getTimeStable}
                      />
                    )}
                    {fsSide && !_.isEmpty(subtitles) && (
                      <button
                        type="button"
                        aria-label={sideOpen ? "Đóng khung phụ đề" : "Mở khung phụ đề"}
                        title={sideOpen ? "Đóng khung phụ đề" : "Mở khung phụ đề"}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSide();
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        onTouchEnd={(e) => e.stopPropagation()}
                        style={{
                          position: "absolute",
                          right: 0,
                          top: "50%",
                          transform: "translateY(-50%)",
                          zIndex: 15,
                          width: "40px",
                          height: "72px",
                          border: 0,
                          borderRadius: "10px 0 0 10px",
                          background: "rgba(0,0,0,0.55)",
                          color: "#fff",
                          fontSize: "20px",
                          padding: 0,
                          opacity: hideUI ? 0 : 1,
                          pointerEvents: hideUI ? "none" : "auto",
                          transition: "opacity .25s"
                        }}
                      >
                        {sideOpen ? "▶" : "◀"}
                      </button>
                    )}
                    {trWord && !audioOnly && (
                      <TranslatePopup
                        key={trWord.id}
                        apiBase={`http://${hostname}:80`}
                        text={trWord.text}
                        anchor={trWord.anchor}
                        hoverId={trWord.hoverId}
                        onClose={() => setTrWord(null)}
                      />
                    )}

                    {!!toast && (
                      <div
                        style={{
                          position: "absolute",
                          top: "12px",
                          right: "12px",
                          zIndex: 20,
                          padding: "8px 16px",
                          borderRadius: 6,
                          background: "rgba(0,0,0,0.75)",
                          color: "#fff",
                          fontSize: "var(--font-size)",
                          pointerEvents: "none"
                        }}
                      >
                        {toast}
                      </div>
                    )}
                    <div
                      className={`v-topBar flex items-center gap-3 absolute top-0 left-0 w-full h-auto min-h-[calc(var(--font-size-title,24px)*1.5)] !pb-[calc(var(--font-size-title,24px)*0.5)] !pt-[5px] !pl-[15px] !pr-[10px] text-left [background:linear-gradient(180deg,#000,hsla(0,0%,100%,0))] [transition:.25s_ease-in] ${hideUI ? "ui-hidden" : ""}`}
                    >
                      <span className="v-topTitle flex-1 min-w-0 whitespace-nowrap overflow-hidden text-ellipsis !text-[length:var(--font-size-title,24px)]">
                        {fileName}
                      </span>
                      {compactTouch && (
                        <span className="v-topTime shrink-0 whitespace-nowrap !text-[calc(var(--font-size-title,24px)*0.85)]">
                          <CurrentTime duration={state.duration} seeking={state.seeking} seekingLine={state.seekingLine} hidden={hideUI} />
                          &nbsp;/&nbsp;
                          <Duration seconds={state.duration}></Duration>
                        </span>
                      )}
                      {isMouse && !audioOnly && (
                        <button
                          type="button"
                          title={browserFull ? "Thoát toàn trình duyệt (Esc)" : "Phóng video toàn trình duyệt"}
                          aria-label={browserFull ? "Thoát toàn trình duyệt" : "Toàn trình duyệt"}
                          aria-pressed={browserFull}
                          onClick={(e) => {
                            e.stopPropagation();
                            setBrowserFull(!browserFull);
                          }}
                          style={{
                            flexShrink: 0,
                            position: "relative",
                            zIndex: 31, // nằm trên lớp bắt bấm của video
                            width: Math.round(titlePx * 1.9) + "px",
                            height: Math.round(titlePx * 1.9) + "px",
                            padding: 0,
                            borderRadius: "50%",
                            border: "1px solid " + (browserFull ? "#ffd700" : "rgba(255,255,255,0.5)"),
                            background: browserFull ? "rgba(255,215,0,0.25)" : "rgba(255,255,255,0.15)",
                            cursor: "pointer",
                            pointerEvents: hideUI ? "none" : "auto"
                          }}
                        >
                          {browserFull ? <HiArrowsPointingIn size="60%" fill="#fff" /> : <HiArrowsPointingOut size="60%" fill="#fff" />}
                        </button>
                      )}
                    </div>
                    <div
                      className="v-overlayVideo"
                      // Chế độ TV: màng che nằm trên cả lớp sub (z-index 15) và cửa sổ dịch (z-index 2147483000), và phủ KÍN cả vùng thanh điều khiển
                      // (height 100%) để cú bấm thật không lọt xuống nút nào (vd nút full screen khi con trỏ kẹt ở góc dưới bên phải).
                      // Mọi thao tác của remote đi qua onClick của #sample_video (focus bằng indexFile + .click() trực tiếp lên nút).
                      style={isMouse ? undefined : { zIndex: 2147483647, height: "100%" }}
                      onClick={isMouse ? handleOverlayTap : undefined}
                      onDoubleClick={isMouse ? handleOverlayDoubleClick : (e) => e.stopPropagation()}
                    ></div>
                    {touch && tapHint && (
                      <div
                        style={{
                          position: "absolute",
                          top: "45%",
                          [tapHint.side === "left" ? "left" : "right"]: "10%",
                          transform: "translateY(-50%)",
                          zIndex: 20,
                          padding: "0.5em 1em",
                          borderRadius: "999px",
                          background: "rgba(0,0,0,0.65)",
                          color: "#fff",
                          fontSize: "calc(var(--font-size) * 1.6)",
                          whiteSpace: "nowrap",
                          pointerEvents: "none"
                        }}
                      >
                        {tapHint.side === "left" ? `« ${tapHint.total} giây` : `${tapHint.total} giây »`}
                      </div>
                    )}
                    <button
                      className="v-bigPlay absolute left-1/2 top-1/2 z-[2] [transform:translateX(-50%)_translateY(-50%)] [height:calc(var(--width-bar,50px)*1.2)] [width:calc(var(--width-bar,50px)*1.2)] flex items-center justify-center p-0 border-none outline-none cursor-pointer appearance-none [background:none] [color:inherit] [font-family:inherit] [font-size:inherit] opacity-90 hover:opacity-100 [transition:opacity_0.25s_ease] [&_svg]:fill-white [&_svg]:h-full [&_svg]:w-full [&_svg]:opacity-90 [&_svg]:[transition:opacity_0.25s_ease]"
                      aria-label="Play"
                      onClick={() => setStateElm({ playing: !state.playing })}
                    >
                      <PlayCircleIcon />
                    </button>
                    <div className={`v-controlBar ${hideUI ? "ui-hidden" : ""}`}>
                      <div className="v-progressBar" id="play_0">
                        <ProgressSeek seeking={state.seeking} seekingLine={state.seekingLine} hidden={hideUI} />
                        <input
                          onMouseDown={handleSeekMouseDown}
                          onChange={handleSeekChange}
                          onMouseUp={handleSeekMouseUp}
                          onPointerDown={() => handleSeekMouseDown()}
                          onPointerUp={(event) => handleSeekMouseUp(event)}
                          type="range"
                          className="v-progressInput"
                          min={0}
                          max={0.999999}
                          step="any"
                          value="0"
                          orient="horizontal"
                        />
                      </div>
                      <div className="v-controlBarContent">
                        <div className="v-playPauseButton" id="play_1" onClick={() => handleActionFile(previousFile, backRootPath)}>
                          <span className="v-previousIcon v-iconNext">
                            <SkipPreviousIcon />
                          </span>
                        </div>
                        <div
                          className="v-playPauseButton"
                          id="play_2"
                          style={compactTouch ? { display: "none" } : undefined}
                          onClick={() => handleChangeSeek(false, 120)}
                        >
                          <span className="v-nextIcon v-iconNext">
                            <RewindIcon />
                          </span>
                        </div>
                        <div className="v-playPauseButton" id="play_3" onClick={() => setStateElm({ playing: !state.playing })}>
                          <span className="v-playerIcon v-iconPlay">
                            <PlayIcon height="100%" width="100%" />
                          </span>

                          <span className="v-playerIcon v-iconPause">
                            <PauseIcon height="100%" width="100%" />
                          </span>
                        </div>
                        <div
                          className="v-playPauseButton"
                          id="play_4"
                          style={compactTouch ? { display: "none" } : undefined}
                          onClick={() => handleChangeSeek(true, 120)}
                        >
                          <span className="v-nextIcon v-iconNext">
                            <FastForwardIcon />
                          </span>
                        </div>
                        <div className="v-playPauseButton" id="play_5" onClick={() => handleActionFile(nextFile, backRootPath)}>
                          <span className="v-nextIcon v-iconNext">
                            <SkipNextIcon />
                          </span>
                        </div>
                        <div
                          className="v-time text-white float-left h-full flex items-center !text-[length:var(--font-size)]"
                          style={compactTouch ? { display: "none" } : undefined}
                        >
                          <span className="v-currentTime">
                            <CurrentTime duration={state.duration} seeking={state.seeking} seekingLine={state.seekingLine} hidden={hideUI} />
                          </span>
                          &nbsp;/&nbsp;
                          <span className="v-duration">
                            <Duration seconds={state.duration}></Duration>
                          </span>
                        </div>
                        <BarButton
                          name="v-subtitle"
                          id="play_6"
                          style={hideExtraIcons ? { display: "none" } : undefined}
                          onClick={() => boxTrackHandle()}
                          icon={<SubtitlesIcon height="100%" width="100%" fillOpacity={`${_.isEmpty(subtitles) ? "0.3" : "1"}`} />}
                        >
                          <MenuPanel open={boxTracks}>
                            <div style={{ display: "flex", alignItems: "flex-start" }}>
                              <ul className="v-subCol !px-[0.45em] !py-0 [&:first-child]:!pl-0 [&:last-child]:!pr-0 [&+&]:!ml-[0.45em] [&+&]:!pl-[0.9em] [&+&]:!border-l [&+&]:!border-solid [&+&]:!border-[#e6e8ec]">
                                <li className="flex items-center gap-[0.6em] !px-[0.3em] !pt-[0.2em] !pb-[0.6em] !text-[1em] !font-medium whitespace-nowrap pointer-events-none text-[#46557a]">
                                  <CcIcon />
                                  Sub 1
                                </li>
                                <li id={`sub_0`} onClick={() => changeSubtitle(null)}>
                                  <TrackButton data-language="off" active={!subtitles || !subtitles.find((s) => !!s.default)}>
                                    Off
                                  </TrackButton>
                                </li>
                                {subtitles &&
                                  subtitles.map((sub, index) => {
                                    return (
                                      <li id={`sub_${index + 1}`} onClick={() => changeSubtitle(sub.language)} key={index}>
                                        <TrackButton data-language="off" active={!!sub.default}>
                                          {sub.lable}
                                        </TrackButton>
                                      </li>
                                    );
                                  })}
                              </ul>
                              {subtitles && subtitles.length > 1 && (
                                <ul className="v-subCol !px-[0.45em] !py-0 [&:first-child]:!pl-0 [&:last-child]:!pr-0 [&+&]:!ml-[0.45em] [&+&]:!pl-[0.9em] [&+&]:!border-l [&+&]:!border-solid [&+&]:!border-[#e6e8ec]">
                                  <li className="flex items-center gap-[0.6em] !px-[0.3em] !pt-[0.2em] !pb-[0.6em] !text-[1em] !font-medium whitespace-nowrap pointer-events-none text-[#46557a]">
                                    <CcIcon />
                                    Sub 2
                                  </li>
                                  <li id="sub2_0" onClick={() => chooseSecondSub(null)}>
                                    <TrackButton data-language="off" active={!secLang}>
                                      Off
                                    </TrackButton>
                                  </li>
                                  {subtitles
                                    .filter((sub) => sub.language !== activeSubLang)
                                    .map((sub, index) => (
                                      <li id={`sub2_${index + 1}`} onClick={() => chooseSecondSub(sub.language)} key={`s2_${index}`}>
                                        <TrackButton data-language="off" active={secLang === sub.language}>
                                          {sub.lable}
                                        </TrackButton>
                                      </li>
                                    ))}
                                </ul>
                              )}
                            </div>
                            {/* Kiểu hiển thị phụ đề trên video: thường / trượt lên */}
                            <div className="!mt-[0.3em] !pt-[0.6em] !px-[0.3em] !border-t !border-solid !border-[#e6e8ec]" onClick={(e) => e.stopPropagation()}>
                              <TrackButton active={subStyle === "slide"} onClick={() => chooseSubStyle(subStyle === "slide" ? "classic" : "slide")}>
                                Kiểu trượt lên
                              </TrackButton>
                            </div>
                            {/* Chỉnh độ trễ phụ đề: lùi / tới / reset (PC + điện thoại; TV dùng nút đồng hồ riêng) */}
                            {isMouse && (
                              <div
                                className="flex gap-[0.4em] !mt-[0.3em] !pt-[0.8em] !pb-0 !px-0 !border-t !border-solid !border-[#e6e8ec]"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  className="flex-1 inline-flex items-center gap-[0.45em] appearance-none py-[0.5em] px-[0.8em] bg-[#f0f1f4] border-none rounded-full text-[#1b2233] cursor-pointer [font-family:inherit] text-[0.95em] font-medium whitespace-nowrap [transition:background-color_.2s_ease,transform_.1s_ease] hover:bg-[#e4e6ec] active:scale-[0.97] coarse:min-h-[44px] [&_svg]:w-[1.2em] [&_svg]:h-[1.2em] [&_svg]:flex-none [&_svg]:text-[#2b4a7e] justify-center"
                                  title="Phụ đề hiện sớm hơn 0.1s (phím G)"
                                  onClick={() => changeSubDelay(-SUB_DELAY_STEP)}
                                >
                                  <TriangleLeftIcon />
                                  −0.1s
                                </button>
                                <button
                                  type="button"
                                  className="flex-1 inline-flex items-center gap-[0.45em] appearance-none py-[0.5em] px-[0.8em] bg-[#f0f1f4] border-none rounded-full text-[#1b2233] cursor-pointer [font-family:inherit] text-[0.95em] font-medium whitespace-nowrap [transition:background-color_.2s_ease,transform_.1s_ease] hover:bg-[#e4e6ec] active:scale-[0.97] coarse:min-h-[44px] [&_svg]:w-[1.2em] [&_svg]:h-[1.2em] [&_svg]:flex-none [&_svg]:text-[#2b4a7e] justify-center"
                                  title="Phụ đề hiện trễ hơn 0.1s (phím H)"
                                  onClick={() => changeSubDelay(SUB_DELAY_STEP)}
                                >
                                  <TriangleRightIcon />
                                  +0.1s
                                </button>
                                <button
                                  type="button"
                                  className="flex-1 inline-flex items-center gap-[0.45em] appearance-none py-[0.5em] px-[0.8em] bg-[#f0f1f4] border-none rounded-full text-[#1b2233] cursor-pointer [font-family:inherit] text-[0.95em] font-medium whitespace-nowrap [transition:background-color_.2s_ease,transform_.1s_ease] hover:bg-[#e4e6ec] active:scale-[0.97] coarse:min-h-[44px] [&_svg]:w-[1.2em] [&_svg]:h-[1.2em] [&_svg]:flex-none [&_svg]:text-[#2b4a7e] justify-center"
                                  title="Đặt lại độ trễ"
                                  onClick={() => changeSubDelay(null)}
                                >
                                  <RepeatIcon />
                                  Reset ({formatDelay(subDelay)})
                                </button>
                              </div>
                            )}
                          </MenuPanel>
                        </BarButton>
                        {!_.isEmpty(subtitles) && (
                          <BarButton
                            name="v-cc"
                            id="play_cc"
                            style={hideExtraIcons ? { display: "none" } : undefined}
                            onClick={toggleSubOverlay}
                            icon={<CcIcon height="100%" width="100%" style={{ fill: "none", color: "#fff", opacity: subOverlayOff ? 0.35 : 0.85 }} />}
                          />
                        )}
                        <BarButton
                          name="v-subtitle"
                          id="play_7"
                          style={hideExtraIcons ? { display: "none" } : undefined}
                          onClick={() => boxFontHandle()}
                          icon={<FontAaIcon height="100%" width="100%" />}
                        >
                          <MenuPanel open={boxFont}>
                            <ul>
                              {SUB_FONT_CHOICES.map((f, fi) => (
                                <li key={f.label} className={indexFont === fi ? "fo-active" : ""} onClick={() => setSubFont(f.value)}>
                                  <TrackButton
                                    active={subFont === f.value}
                                    style={{ fontFamily: f.value || '"Varela Round", Helvetica, Arial, sans-serif' }}
                                  >
                                    {f.label}
                                  </TrackButton>
                                </li>
                              ))}
                            </ul>
                          </MenuPanel>
                        </BarButton>
                        <BarButton
                          name="v-subtitle"
                          id="play_8"
                          style={hideExtraIcons ? { display: "none" } : undefined}
                          onClick={() => boxSpeedHandle()}
                          icon={
                            <svg height="100%" version="1.1" viewBox="0 0 36 36" width="100%">
                              <text
                                x="18"
                                y="23"
                                textAnchor="middle"
                                fill="#fff"
                                fontWeight="700"
                                fontSize={formatSpeed(state.playbackRate).length <= 2 ? 16 : formatSpeed(state.playbackRate).length <= 4 ? 13 : 11}
                                fontFamily="inherit"
                              >
                                {formatSpeed(state.playbackRate)}
                              </text>
                            </svg>
                          }
                        >
                          <MenuPanel open={boxSpeed}>
                            <ul>
                              {SPEED_OPTIONS.map((r, si) => (
                                <li
                                  key={`speed_${r}`}
                                  className={indexSpeed === si ? "sp-active" : ""}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    changeSpeed({ set: r });
                                  }}
                                >
                                  <TrackButton active={state.playbackRate === r}>{r === 1 ? "Bình thường (1x)" : formatSpeed(r)}</TrackButton>
                                </li>
                              ))}
                            </ul>
                          </MenuPanel>
                        </BarButton>
                        <BarButton
                          name="v-subtitle"
                          id="play_9"
                          style={isMouse ? { display: "none" } : undefined}
                          onClick={() => boxDelayHandle()}
                          icon={<ClockIcon height="100%" width="100%" fillOpacity={`${_.isEmpty(subtitles) ? "0.3" : "1"}`} />}
                        >
                          <MenuPanel open={boxDelay}>
                            <ul>
                              <li
                                id="del_0"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  changeSubDelay(SUB_DELAY_STEP);
                                }}
                              >
                                <TrackButton action>Trễ hơn (+0.1s)</TrackButton>
                              </li>
                              <li
                                id="del_1"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  changeSubDelay(-SUB_DELAY_STEP);
                                }}
                              >
                                <TrackButton action>Sớm hơn (-0.1s)</TrackButton>
                              </li>
                              <li
                                id="del_2"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  changeSubDelay(null);
                                }}
                              >
                                <TrackButton action>Đặt lại độ trễ ({formatDelay(subDelay)})</TrackButton>
                              </li>
                            </ul>
                          </MenuPanel>
                        </BarButton>
                        <BarButton
                          name="v-subtitle"
                          id="play_10"
                          style={hideExtraIcons ? { display: "none" } : undefined}
                          onClick={() => boxAudioHandle()}
                          icon={<HeadphoneWhiteIcon height="100%" width="100%" fillOpacity={`${_.size(audioList) > 1 || isMouse ? "1" : "0.3"}`} />}
                        >
                          <MenuPanel open={boxAudio} extra="!left-auto !right-0 ![transform:none] v-popRight">
                            <ul>
                              {audioList.map((audio, index) => (
                                <li id={`aud_${index}`} onClick={() => changeAudio(index)} key={index}>
                                  <TrackButton active={audio.enabled}>{audio.label}</TrackButton>
                                </li>
                              ))}
                            </ul>
                            {isMouse && (
                              <div
                                className="flex gap-[0.4em] !mt-[0.3em] !pt-[0.8em] !pb-0 !px-0 !border-t !border-solid !border-[#e6e8ec] v-muteBar"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  className={`flex-1 inline-flex items-center gap-[0.45em] appearance-none py-[0.5em] px-[0.8em] bg-[#f0f1f4] border-none rounded-full text-[#1b2233] cursor-pointer [font-family:inherit] text-[0.95em] font-medium whitespace-nowrap [transition:background-color_.2s_ease,transform_.1s_ease] hover:bg-[#e4e6ec] active:scale-[0.97] coarse:min-h-[44px] [&_svg]:w-[1.2em] [&_svg]:h-[1.2em] [&_svg]:flex-none [&_svg]:text-[#2b4a7e] justify-start !pl-[1em] ${state.muted ? "!bg-[#e6eeff] !text-[#0f1a33] !font-semibold [&_svg]:!text-[#1f5eff]" : ""}`}
                                  title="Bật / tắt âm (phím M)"
                                  aria-pressed={state.muted}
                                  onClick={() => {
                                    setStateElm({ muted: !state.muted });
                                    handleAutoHide();
                                  }}
                                >
                                  {state.muted ? <VolumeOffIcon /> : <VolumeUpIcon />}
                                  {state.muted ? "Đang tắt âm - bấm để bật" : "Tắt âm"}
                                </button>
                              </div>
                            )}
                          </MenuPanel>
                        </BarButton>
                        <BarButton
                          name="v-volume"
                          id="play_11"
                          style={isMouse ? { display: "none" } : undefined}
                          onClick={() => setStateElm({ muted: !state.muted })}
                          extra={state.muted ? "v-muted" : ""}
                          icon={
                            <>
                              <span className="v-playerIcon v-iconVolumeHigh">
                                <VolumeUpIcon height="100%" width="100%" />
                              </span>
                              <span className="v-playerIcon v-iconVolumeMute">
                                <VolumeOffIcon height="100%" width="100%" />
                              </span>
                            </>
                          }
                        />
                        <BarButton
                          name="v-fullscreen"
                          id="play_12"
                          onClick={() => handleFullSreen(!(isFullSreen || browserFull))}
                          extra={isFullSreen ? "v-exit" : ""}
                          icon={
                            <>
                              <span className="v-playerIcon v-iconFullscreen">
                                <FullscreenIcon height="100%" width="100%" />
                              </span>
                              <span className="v-playerIcon v-iconShrink">
                                <FullscreenExitIcon height="100%" width="100%" />
                              </span>
                            </>
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>
                {(isMouse || audioOnly) && !_.isEmpty(subtitles) && (!fsSide || sideOpen) && !cuePanelHidden && !fsSide && !layoutStacked && (
                  <div
                    title="Kéo để đổi độ rộng khung sub (bấm đúp để về mặc định)"
                    onPointerDown={startSideDrag}
                    onDoubleClick={resetSideWidth}
                    style={{ width: 8, flexShrink: 0, alignSelf: "stretch", cursor: "col-resize", touchAction: "none", borderLeft: "1px solid #333" }}
                  />
                )}
                {(isMouse || audioOnly) && !_.isEmpty(subtitles) && (!fsSide || sideOpen) && !cuePanelHidden && (
                  <div
                    id="cue_panel"
                    {...hoverSavedHandlers(openTranslate)}
                    {...(audioOnly ? wordSelectHandlers({ onWord: openTranslate }) : {})}
                    onWheel={() => (userScrollRef.current = Date.now())}
                    onMouseDown={(e) => {
                      userScrollRef.current = Date.now();
                      // Chỉ nghe: bấm vào chữ thì tạm dừng để bôi đen / đọc nghĩa kịp (giống chữ sub trên video)
                      if (audioOnly && state.playing && e.target && e.target.closest && e.target.closest("[data-sub-seg]"))
                        setStateElm({ playing: false });
                    }}
                    onTouchStart={(e) => {
                      userScrollRef.current = Date.now();
                      if (touch && audioOnly) swipeCue.onTouchStart(e);
                    }}
                    onTouchMove={(e) => {
                      if (touch && audioOnly) swipeCue.onTouchMove(e);
                    }}
                    onTouchEnd={() => {
                      if (touch && audioOnly) swipeCue.onTouchEnd();
                    }}
                    style={{
                      touchAction: touch && audioOnly ? "pan-y" : undefined, // cuộn dọc như thường, quẹt ngang để chọn chữ
                      userSelect: audioOnly ? "text" : undefined,
                      WebkitUserSelect: audioOnly ? "text" : undefined,
                      width: fsSide ? "max(200px, 25vw)" : layoutStacked ? "100%" : sidePanelWidth ? `${sidePanelWidth}px` : "min(360px, 40vw)",
                      flexShrink: 0,
                      display: browserFull && isMouse ? "none" : undefined,
                      height: fsSide ? "100%" : audioOnly ? "max(240px, calc(100vh - 130px))" : stacked ? "50vh" : fillH, // chỉ nghe: khung sub chiếm gần hết phần còn lại của màn hình
                      maxWidth: audioOnly ? "900px" : undefined,
                      alignSelf: audioOnly ? "center" : undefined,
                      overflowY: "auto",
                      position: "relative",
                      background: "#141414",
                      color: "#ddd",
                      textAlign: "left",
                      cursor: "default",
                      fontSize: fsSide ? "13px" : audioOnly ? "17px" : "15px", // toàn màn hình: khung hẹp nên chữ nhỏ hơn
                      lineHeight: 1.4,
                      borderRadius: fsSide ? 0 : "6px"
                    }}
                  >
                    <div
                      style={{
                        position: "sticky",
                        top: 0,
                        zIndex: 2,
                        display: "flex",
                        background: "#141414",
                        borderBottom: "1px solid #2a2a2a",
                      }}
                    >
                      {[
                        ["transcript", "Transcript"],
                        ["chapter", "Chapter"],
                      ].map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSideTab(key)}
                          style={{
                            flex: 1,
                            padding: "8px 6px",
                            background: "none",
                            border: 0,
                            borderBottom: sideTab === key ? "2px solid #ffd700" : "2px solid transparent",
                            color: sideTab === key ? "#fff" : "#888",
                            cursor: "pointer",
                            font: "inherit",
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {sideTab === "chapter" ? (
                      chapterEditing || !chapters.length ? (
                        <div style={{ padding: "12px" }}>
                          <div style={{ color: "#aaa", marginBottom: 6 }}>Dán danh sách chapter (mỗi dòng một chapter)</div>
                          <textarea
                            value={chapterDraft}
                            onChange={(e) => setChapterDraft(e.target.value)}
                            rows={12}
                            placeholder={"* Ordering food at a restaurant (Gọi món tại nhà hàng) — [[00:00](...)]"}
                            style={{
                              width: "100%",
                              boxSizing: "border-box",
                              background: "#1e1e1e",
                              color: "#ddd",
                              border: "1px solid #333",
                              borderRadius: 6,
                              padding: 8,
                              font: "inherit",
                              fontSize: 13,
                            }}
                          />
                          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                            <button type="button" style={CHAP_BTN} onClick={() => saveChapters(chapterDraft)}>
                              Lưu chapter
                            </button>
                            {chapters.length > 0 && (
                              <button type="button" style={CHAP_BTN} onClick={() => setChapterEditing(false)}>
                                Huỷ
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div style={{ padding: "6px 0" }}>
                          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "4px 12px" }}>
                            <button
                              type="button"
                              style={CHAP_BTN}
                              onClick={() => {
                                setChapterDraft(chapterText);
                                setChapterEditing(true);
                              }}
                            >
                              Sửa
                            </button>
                            <button type="button" style={CHAP_BTN} onClick={() => saveChapters("")}>
                              Xoá
                            </button>
                          </div>
                          {chapters.map((ch, i) => (
                            <div
                              key={i}
                              onClick={() => seekToChapter(ch)}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 10,
                                padding: "8px 12px",
                                cursor: "pointer",
                                background: i === chapterIdx ? "#2a2a2a" : "transparent",
                                borderLeft: i === chapterIdx ? "3px solid #ffd700" : "3px solid transparent",
                              }}
                            >
                              <span style={{ color: "#8ab4f8", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                                {fmtChapterTime(ch.start)}
                              </span>
                              <span style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ color: "#eee" }}>{ch.title}</div>
                                {ch.vi && <div style={{ color: "#999", fontSize: "0.9em" }}>{ch.vi}</div>}
                              </span>
                              <button
                                type="button"
                                title={chapterLoopIdx === i ? "Tắt lặp chapter" : "Lặp lại chapter này"}
                                aria-label={chapterLoopIdx === i ? "Tắt lặp chapter" : "Lặp lại chapter này"}
                                aria-pressed={chapterLoopIdx === i}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleChapterLoop(i);
                                }}
                                style={{
                                  flexShrink: 0,
                                  background: "none",
                                  border: "none",
                                  padding: 4,
                                  cursor: "pointer",
                                  color: chapterLoopIdx === i ? "#ffd700" : "#888",
                                }}
                              >
                                <RepeatIcon width="16" height="16" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )
                    ) : !activeSubLang ? (
                      <div style={{ padding: "16px", color: "#888" }}>Phụ đề đang tắt. Bật phụ đề ở nút CC để xem danh sách.</div>
                    ) : _.isEmpty(cueList) ? (
                      <div style={{ padding: "16px", color: "#888" }}>Đang tải phụ đề...</div>
                    ) : (
                      <CueRows
                        cueList={cueList}
                        audioOnly={audioOnly}
                        fsSide={fsSide}
                        touch={touch}
                        seekToCue={seekToCue}
                        savedMatcher={savedMatcher}
                        formatClock={formatClock}
                        loopIndex={loopIndex}
                        toggleLoop={toggleLoop}
                        chapters={chapters}
                        seekToChapter={seekToChapter}
                      />
                    )}
                  </div>
                )}
                {audioOnly && trWord && (
                  <TranslatePopup
                    key={trWord.id}
                    apiBase={`http://${hostname}:80`}
                    text={trWord.text}
                    anchor={trWord.anchor}
                    hoverId={trWord.hoverId}
                    onClose={() => setTrWord(null)}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};

export default Home;
