// translateWords.js — trang "Từ đã lưu" + cài đặt dịch, mở ở /translate-words (chuyển từ words.html / options.html của extension)
import React, { useEffect, useMemo, useRef, useState } from "react";
import { apiBaseOf, apiGet, copyText, createSpeaker, getTarget, getWords, googleDirect, isSingleWordText, setWords, syncNotesNow, syncNow, syncOps, syncSummary, wordId } from "./translateLib";
import Select from "./components/Select";

export const CSS = `
.tw{--bg:#282c34;--fg:#e6e6e6;--muted:#9aa0a6;--line:#3e4451;--hover:#333a45;--head:#2e333d;--accent:#61afef;min-height:100vh;background:var(--bg);color:var(--fg);font:13px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:left;box-sizing:border-box}
.tw *{box-sizing:border-box}
.tw .wrap{max-width:1100px;margin:0 auto}
.tw .sticky{position:sticky;top:0;z-index:2;background:var(--bg)}
.tw .top{padding:10px 16px 6px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.tw .menu{width:44px;text-align:center}
.tw h1{font-size:16px;margin:0 8px 0 0}
.tw input[type=search],.tw input[type=text],.tw input[type=password]{padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;font:inherit}
.tw .q{flex:1 1 120px;min-width:0}
.tw select{padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:inherit;font:inherit}
.tw .btn{border:1px solid var(--line);background:none;color:var(--accent);cursor:pointer;padding:6px 10px;border-radius:8px;font:inherit}
.tw .btn:hover{background:var(--hover)}
.tw .btn:disabled{opacity:.5;cursor:default}
.tw .btn.pri{background:var(--accent);color:var(--bg)}
.tw .btn.pri:hover{background:var(--accent);opacity:.9}
.tw .addform{padding:10px 16px 12px;border-bottom:1px solid var(--line);display:grid;grid-template-columns:minmax(120px,1fr) minmax(120px,1fr) minmax(160px,2fr) auto;gap:8px;align-items:start}
.tw .addform label{display:grid;gap:3px;color:var(--muted);font-size:12px}
.tw .addform input[type=text],.tw .addform textarea{width:100%;min-width:0;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;font:inherit}
.tw .addform textarea{resize:vertical;min-height:34px}
.tw .addform .row{display:flex;gap:8px;padding-top:18px}
@media (max-width:760px){.tw .addform{grid-template-columns:1fr}}
.tw .kinds{padding:0 16px;display:flex;gap:4px;border-bottom:1px solid var(--line);margin-bottom:8px}
.tw .kind{border:0;border-bottom:2px solid transparent;background:none;color:var(--muted);cursor:pointer;padding:6px 12px;font:inherit;font-weight:600}
.tw .kind:hover{color:var(--fg)}
.tw .kind.on{color:var(--accent);border-bottom-color:var(--accent)}
.tw .kind small{font-weight:400;margin-left:4px;opacity:.8}
.tw .letters{padding:0 16px 8px;display:flex;flex-wrap:wrap;gap:6px}
@media (max-width:760px){.tw .letters{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}.tw .letters::-webkit-scrollbar{display:none}.tw .letter{flex:none;padding:2px 9px}}
.tw .letter{border:1px solid var(--line);background:none;color:var(--fg);cursor:pointer;padding:3px 10px;border-radius:999px;font:inherit;font-size:12px;display:inline-flex;gap:5px;align-items:center}
.tw .letter:hover{background:var(--hover)}
.tw .letter.on{background:var(--accent);border-color:var(--accent);color:var(--bg)}
.tw .letter small{font-size:10px;opacity:.7}
.tw .syncstate{font-size:12px;color:var(--muted)}
.tw .syncstate.err,.tw .err{color:#d93025}
.tw .ok{color:#188038}
.tw .cols,.tw .item{display:grid;grid-template-columns:minmax(110px,1.1fr) minmax(130px,1.4fr) minmax(150px,2fr) 78px 54px;gap:10px;align-items:start;padding:0 16px}
.tw .cols{align-items:center;background:var(--head);border-top:1px solid var(--line);border-bottom:1px solid var(--line);height:28px;color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.03em}
.tw .item{min-height:30px;padding-top:4px;padding-bottom:4px;border-bottom:1px solid var(--line);cursor:pointer}
.tw .item:hover{background:var(--hover)}
.tw .src{font-weight:600}
.tw .detail,.tw .meta{color:var(--muted);font-size:12px}
.tw .srcwrap{display:flex;align-items:center;gap:4px;min-width:0}
.tw .item.open .srcwrap{align-items:flex-start}
.tw .spk{flex:none;border:0;background:none;cursor:pointer;padding:1px 3px;border-radius:4px;font-size:13px;line-height:1;opacity:.75;color:inherit}
.tw .spk:hover{opacity:1;background:var(--line)}
.tw .src,.tw .meaning{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw .detail{white-space:pre-line;line-height:1.6;word-break:break-word}
.tw .srcwrap .src{min-width:0}
.tw .item.open .src,.tw .item.open .meaning{white-space:normal;overflow:visible;word-break:break-word}
.tw .item.open{background:var(--hover)}
.tw .acts{text-align:right;white-space:nowrap;visibility:hidden}
.tw .item:hover .acts,.tw .item.open .acts{visibility:visible}
.tw .acts button{border:0;background:none;cursor:pointer;color:var(--muted);padding:2px 4px;border-radius:4px;font-size:13px}
.tw .acts button:hover{color:var(--fg);background:var(--line)}
.tw .empty{padding:40px 16px;text-align:center;color:var(--muted)}
.tw .toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:#323232;color:#fff;padding:8px 14px;border-radius:8px;display:flex;gap:12px;align-items:center}
.tw .toast button{border:0;background:none;color:#8ab4f8;cursor:pointer;font:inherit}
.tw .settings{padding:8px 16px 16px;border-bottom:1px solid var(--line);display:grid;gap:10px}
.tw .settings label{display:grid;gap:3px;color:var(--muted);font-size:12px}
.tw .settings .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.tw .settings input[type=text],.tw .settings input[type=password]{width:100%;max-width:560px}
.tw .settings h2{font-size:14px;margin:8px 0 0}
@media (max-width:760px){.tw .cols,.tw .item{grid-template-columns:minmax(90px,1fr) minmax(110px,1.3fr) 54px}.tw .cols>:nth-child(3),.tw .cols>:nth-child(4),.tw .item>:nth-child(3),.tw .item>:nth-child(4){display:none}
.tw .item>.acts{grid-column:3;grid-row:1}
.tw .item.open>.detail:not(:empty){display:block;grid-column:1/-1;grid-row:2;padding:6px 0 4px 22px;border-top:1px dashed var(--line);color:var(--fg)}}
`;

// Nghĩa theo từ loại từ server dịch (giống cửa sổ dịch): "Tính từ: a, b" mỗi loại một dòng
const dictText = (dict) =>
  ((dict && dict.pos) || [])
    .map((g) => {
      const words = [...new Set([...g.terms].sort((a, b) => (b.score || 0) - (a.score || 0)).map((t) => t.word))].slice(0, 3);
      const label = g.pos ? g.pos.charAt(0).toUpperCase() + g.pos.slice(1) : "";
      return words.length ? label + ": " + words.join(", ") : "";
    })
    .filter(Boolean)
    .join("\n");

const fmtDate = (t) => (t ? new Date(t).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "");

const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().trim();

// Chữ cái đầu của từ (bỏ dấu, viết hoa); ký tự không phải chữ/số gom vào "#"
const firstLetter = (w) => {
  const c = norm(w.src).replace(/^[^a-z0-9]+/, "").charAt(0);
  return c ? c.toUpperCase() : "#";
};

// Phân loại: "từ" = 1 từ; "câu" = kết thúc bằng . ! ? … hoặc dài từ SENTENCE_MIN_WORDS từ trở lên; còn lại là "cụm từ"
const SENTENCE_MIN_WORDS = 6;
const kindOf = (w) => {
  const t = String(w.src || "").trim();
  const n = t.split(/\s+/).filter(Boolean).length;
  if (n <= 1) return "word";
  if (n >= SENTENCE_MIN_WORDS || /[.!?…]["')\]]*$/.test(t)) return "sentence";
  return "phrase";
};

const Words = () => {
  const apiBase = useMemo(apiBaseOf, []);
  const speaker = useMemo(() => createSpeaker(apiBase), [apiBase]);
  const rootRef = useRef(null);
  const toastTimer = useRef(null);
  const lastDeleted = useRef(null);
  const [words, setList] = useState(getWords);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("new");
  const [kind, setKind] = useState("word"); // "word" | "phrase" | "sentence" | "manual" (từ nhập tay)
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ src: "", meaning: "", detail: "" });
  const [formErr, setFormErr] = useState("");
  const [autoBusy, setAutoBusy] = useState(false);
  const reqRef = useRef(0);
  const timerRef = useRef(null);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  // Gõ từ xong (dừng 700ms) thì tự gọi API dịch để điền Nghĩa và Chi tiết
  const autoTranslate = (text) => {
    clearTimeout(timerRef.current);
    const t = text.trim();
    if (!t) {
      reqRef.current++;
      setAutoBusy(false);
      return;
    }
    timerRef.current = setTimeout(async () => {
      const id = ++reqRef.current;
      setAutoBusy(true);
      try {
        const direct = isSingleWordText(t) ? await googleDirect(t, getTarget()) : null;
        const r = direct || (await apiGet(apiBase, `/translate?target=${encodeURIComponent(getTarget())}&text=${encodeURIComponent(t.slice(0, 5000))}`));
        if (id !== reqRef.current) return;
        if (r && r.ok) {
          setForm((f) => (f.src.trim() === t ? { ...f, meaning: r.text || "", detail: dictText(r.dict) } : f));
          setFormErr("");
        } else setFormErr((r && r.error) || "Không dịch được.");
      } catch (e) {
        if (id === reqRef.current) setFormErr("Không kết nối được máy chủ dịch (cổng 80).");
      } finally {
        if (id === reqRef.current) setAutoBusy(false);
      }
    }, 700);
  };
  const [letter, setLetter] = useState(""); // "" = tất cả
  const [open, setOpen] = useState({});
  const [toast, setToast] = useState(null); // { text, undo }
  const [sync, setSync] = useState({ busy: false, text: "", err: false });

  useEffect(() => {
    document.title = "Từ đã lưu";
    return () => speaker.stop();
  }, []);

  const save = (list) => {
    setWords(list);
    setList(list);
  };
  const showToast = (text, undo) => {
    setToast({ text, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setToast(null);
      lastDeleted.current = null;
    }, 5000);
  };

  // Các chữ cái đầu đang có trong danh sách + số từ của mỗi chữ
  const kindCount = useMemo(() => {
    const c = { word: 0, phrase: 0, sentence: 0, manual: 0 };
    for (const w of words) {
      c[kindOf(w)]++;
      if (w.manual) c.manual++;
    }
    return c;
  }, [words]);
  const inKind = useMemo(() => words.filter((w) => (kind === "manual" ? !!w.manual : kindOf(w) === kind)), [words, kind]);

  const letters = useMemo(() => {
    const m = new Map();
    for (const w of inKind) {
      const l = firstLetter(w);
      m.set(l, (m.get(l) || 0) + 1);
    }
    return [...m.entries()].sort(([a], [b]) => (a === "#") - (b === "#") || a.localeCompare(b));
  }, [inKind]);

  // Chữ đang chọn không còn từ nào (vd vừa xóa hết) thì quay về "Tất cả"
  useEffect(() => {
    if (letter && !letters.some(([l]) => l === letter)) setLetter("");
  }, [letters, letter]);

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    const a = inKind.filter((w) => (!letter || firstLetter(w) === letter) && (!k || `${w.src} ${w.meaning} ${w.detail || ""}`.toLowerCase().includes(k)));
    if (sort === "old") a.sort((x, y) => (x.savedAt || 0) - (y.savedAt || 0));
    else if (sort === "az") a.sort((x, y) => x.src.localeCompare(y.src, undefined, { sensitivity: "base" }));
    else a.sort((x, y) => (y.savedAt || 0) - (x.savedAt || 0));
    return a;
  }, [inKind, q, sort, letter]);

  const addWord = (e) => {
    e.preventDefault();
    const src = form.src.trim().slice(0, 500);
    const meaning = form.meaning.trim();
    if (!src || !meaning) return setFormErr("Cần nhập cả từ/câu và nghĩa.");
    const id = wordId(src);
    if (words.some((x) => x.id === id)) return setFormErr(`"${src.slice(0, 30)}" đã có trong danh sách.`);
    const w = { id, src, meaning, detail: form.detail.trim(), from: "", to: "", savedAt: Date.now(), manual: true };
    save([w, ...words]);
    syncOps(apiBase, [{ action: "add", word: w }]);
    setForm({ src: "", meaning: "", detail: "" });
    setFormErr("");
    setKind("manual");
    showToast(`Đã thêm "${src.slice(0, 30)}"`);
  };

  const remove = (w) => {
    lastDeleted.current = w;
    save(words.filter((x) => x.id !== w.id));
    syncOps(apiBase, [{ action: "remove", id: w.id }]);
    showToast(`Đã xóa "${w.src.slice(0, 30)}"`, true);
  };
  const undo = () => {
    const w = lastDeleted.current;
    if (!w) return;
    save([w, ...words.filter((x) => x.id !== w.id)]);
    syncOps(apiBase, [{ action: "add", word: w }]);
    lastDeleted.current = null;
    setToast(null);
  };

  const doSync = async () => {
    setSync({ busy: true, text: "Đang đồng bộ…", err: false });
    const [w, n] = await Promise.all([syncNow(apiBase), syncNotesNow(apiBase)]);
    setList(getWords());
    const s2 = syncSummary(w, n);
    setSync({ busy: false, text: s2.text, err: s2.err });
  };

  return (
    <div className="tw" ref={rootRef}>
      <style>{CSS}</style>
      <div className="wrap">
        <div className="sticky">
          <div className="top">
            <input className="q" type="search" placeholder="Tìm từ, nghĩa…" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
            <Select
              title="Sắp xếp"
              value={sort}
              onChange={setSort}
              options={[
                { value: "new", label: "Mới nhất" },
                { value: "old", label: "Cũ nhất" },
                { value: "az", label: "A → Z" },
              ]}
            />
            <button type="button" className="btn" onClick={doSync} disabled={sync.busy}>
              Đồng bộ
            </button>
            <button type="button" className="btn pri" onClick={() => setAdding((v) => !v)}>
              {adding ? "Ẩn nhập từ" : "+ Nhập từ mới"}
            </button>
            <a className="btn" href="/translate-settings" target="_blank" rel="noopener noreferrer" title="Cài đặt dịch">
              Cài đặt dịch
            </a>
            {sync.text && <span className={"syncstate" + (sync.err ? " err" : "")}>{sync.text}</span>}
          </div>
          {adding && (
            <form className="addform" onSubmit={addWord}>
              <label>
                Từ / câu *
                <input type="text" autoFocus value={form.src} onChange={(e) => { setForm({ ...form, src: e.target.value }); autoTranslate(e.target.value); }} />
              </label>
              <label>
                Nghĩa * {autoBusy && <small>· đang dịch…</small>}
                <input type="text" value={form.meaning} onChange={(e) => setForm({ ...form, meaning: e.target.value })} />
              </label>
              <label>
                Chi tiết
                <textarea rows={2} value={form.detail} onChange={(e) => setForm({ ...form, detail: e.target.value })} />
              </label>
              <div className="row">
                <button type="submit" className="btn pri">Thêm</button>
                <button type="button" className="btn" onClick={() => { setAdding(false); setFormErr(""); clearTimeout(timerRef.current); reqRef.current++; setAutoBusy(false); }}>Đóng</button>
              </div>
              {formErr && <span className="err" style={{ gridColumn: "1 / -1" }}>{formErr}</span>}
            </form>
          )}
          <div className="kinds">
            <button type="button" className={"kind" + (kind === "word" ? " on" : "")} onClick={() => setKind("word")}>
              Từ <small>{kindCount.word}</small>
            </button>
            <button type="button" className={"kind" + (kind === "phrase" ? " on" : "")} onClick={() => setKind("phrase")}>
              Cụm từ <small>{kindCount.phrase}</small>
            </button>
            <button type="button" className={"kind" + (kind === "sentence" ? " on" : "")} onClick={() => setKind("sentence")}>
              Câu <small>{kindCount.sentence}</small>
            </button>
            <button type="button" className={"kind" + (kind === "manual" ? " on" : "")} onClick={() => setKind("manual")} title="Từ bạn nhập tay bằng form, không phải từ lưu từ cửa sổ dịch">
              Nhập tay <small>{kindCount.manual}</small>
            </button>
          </div>
          {letters.length > 1 && (
            <div className="letters">
              <button type="button" className={"letter" + (letter === "" ? " on" : "")} onClick={() => setLetter("")}>
                Tất cả <small>{inKind.length}</small>
              </button>
              {letters.map(([l, n]) => (
                <button key={l} type="button" className={"letter" + (letter === l ? " on" : "")} onClick={() => setLetter(letter === l ? "" : l)}>
                  {l} <small>{n}</small>
                </button>
              ))}
            </div>
          )}
          <div className="cols">
            <span>Từ</span>
            <span>Nghĩa</span>
            <span>Chi tiết</span>
            <span>Ngày</span>
            <span></span>
          </div>
        </div>
        <div>
          {!shown.length && <div className="empty">{inKind.length ? "Không có kết quả." : words.length ? (kind === "manual" ? "Chưa có từ nào nhập tay. Bấm + Nhập từ mới." : kind === "sentence" ? "Chưa có câu nào." : kind === "phrase" ? "Chưa có cụm từ nào." : "Chưa có từ nào.") : "Chưa có từ nào. Dịch một từ rồi bấm ☆ Lưu trên cửa sổ dịch."}</div>}
          {shown.map((w) => {
            const lang = /^[a-z]{2,3}(-[A-Za-z]+)?$/.test(w.from || "") ? w.from : "en";
            return (
              <div key={w.id} className={"item" + (open[w.id] ? " open" : "")} onClick={() => setOpen((o) => ({ ...o, [w.id]: !o[w.id] }))}>
                <span className="srcwrap">
                  <button
                    type="button"
                    className="spk"
                    title="Đọc"
                    onClick={(e) => {
                      e.stopPropagation();
                      speaker.speak(w.src, lang);
                    }}
                  >
                    🔊
                  </button>
                  <span className="src" title={w.src}>
                    {w.src}
                  </span>
                </span>
                <span className="meaning" title={w.meaning}>
                  {w.meaning}
                </span>
                <span className="detail" title={w.detail || ""}>
                  {w.detail || ""}
                </span>
                <span className="meta" title={`${w.from || "?"} → ${w.to || "?"}`}>
                  {fmtDate(w.savedAt)}
                </span>
                <span className="acts">
                  <button
                    type="button"
                    title="Copy"
                    onClick={(e) => {
                      e.stopPropagation();
                      copyText([w.src, w.meaning, w.detail].filter(Boolean).join("\n"), rootRef.current);
                    }}
                  >
                    📋
                  </button>
                  <button
                    type="button"
                    title="Xóa"
                    onClick={(e) => {
                      e.stopPropagation();
                      remove(w);
                    }}
                  >
                    ✕
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {toast && (
        <div className="toast">
          <span>{toast.text}</span>
          {toast.undo && <button onClick={undo}>Hoàn tác</button>}
        </div>
      )}
    </div>
  );
};

export default Words;
