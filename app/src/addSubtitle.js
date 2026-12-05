import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";

// Nút "Thêm sub" (đặt cạnh đường dẫn, bên trái) + hộp nhập: dán text dạng
//   [00:00:06] >> Yes, please have a seat. Welcome to our
//   [00:00:08] restaurant.
// đặt tên rồi lưu xuống service (server tự nối các dòng cùng một câu và tạo file sub cạnh video).
const BTN =
  "inline-flex items-center gap-1.5 px-3 py-1 text-[15px] leading-[1.4] text-white no-underline whitespace-nowrap border border-[rgba(255,255,255,0.35)] rounded-lg hover:bg-[rgba(255,255,255,0.14)] focus-visible:bg-[rgba(255,255,255,0.14)] hover:border-[rgba(255,255,255,0.7)] focus-visible:border-[rgba(255,255,255,0.7)] compact:box-border compact:w-[34px] compact:h-[34px] compact:p-0 compact:justify-center compact:text-[17px] compact:rounded-full bg-transparent font-[inherit] cursor-pointer ml-3 align-middle";

const S = {
  overlay: { position: "fixed", inset: 0, zIndex: 100000, background: "rgba(0,0,0,0.65)", display: "flex", alignItems: "center", justifyContent: "center", padding: 12 },
  box: { width: "min(760px, 100%)", maxHeight: "92vh", overflow: "auto", background: "#202124", color: "#e8eaed", borderRadius: 12, border: "1px solid rgba(255,255,255,0.2)", padding: 16, fontSize: 15, lineHeight: 1.4, boxSizing: "border-box" },
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, fontSize: 18, fontWeight: 600 },
  label: { display: "block", margin: "10px 0 4px", color: "#bdc1c6", fontSize: 14 },
  input: { width: "100%", boxSizing: "border-box", padding: "8px 10px", fontSize: 15, color: "#fff", background: "#17181a", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 8, outline: "none", fontFamily: "inherit" },
  area: { width: "100%", boxSizing: "border-box", minHeight: 260, padding: "8px 10px", fontSize: 14, color: "#fff", background: "#17181a", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 8, outline: "none", fontFamily: "ui-monospace, Menlo, Consolas, monospace", resize: "vertical" },
  row: { display: "flex", alignItems: "center", gap: 10, marginTop: 12, flexWrap: "wrap" },
  save: { padding: "7px 18px", fontSize: 15, color: "#202124", background: "#ffd700", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 600 },
  ghost: { padding: "7px 14px", fontSize: 15, color: "#fff", background: "transparent", border: "1px solid rgba(255,255,255,0.35)", borderRadius: 8, cursor: "pointer" },
  x: { background: "transparent", border: "none", color: "#fff", fontSize: 22, cursor: "pointer", lineHeight: 1 }
};

export default function AddSubtitle({ apiBase, videoPath, onSaved }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("en");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { ok } | { err }

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const save = async () => {
    const n = name.trim();
    if (!n) return setMsg({ err: "Hãy nhập tên cho sub." });
    if (!text.trim()) return setMsg({ err: "Hãy dán nội dung sub." });
    setBusy(true);
    setMsg(null);
    try {
      const url = `${apiBase}/subs/${String(videoPath).split("/").map(encodeURIComponent).join("/")}`;
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: n, text }) }).then((x) => x.json());
      if (r && r.ok) {
        setMsg({ ok: `Đã lưu sub "${r.name}": ${r.cues} câu (${r.file}).` });
        if (onSaved) onSaved(r);
      } else {
        setMsg({ err: (r && r.error) || "Không lưu được sub." });
      }
    } catch (e) {
      setMsg({ err: "Không kết nối được máy chủ." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={BTN} onClick={() => setOpen(true)} title="Thêm sub cho video này" aria-label="Thêm sub">
        <span aria-hidden="true">＋</span>
        <span className="compact:hidden">Thêm sub</span>
      </button>
      {open &&
        createPortal(
          <div style={S.overlay} onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
            <div style={S.box} role="dialog" aria-label="Thêm sub">
              <div style={S.head}>
                <span>Thêm sub cho video</span>
                <button type="button" style={S.x} onClick={() => setOpen(false)} aria-label="Đóng">
                  ×
                </button>
              </div>
              <label style={S.label} htmlFor="addsub-name">
                Tên sub (hiện trong danh sách phụ đề; lưu trùng tên sẽ ghi đè)
              </label>
              <input id="addsub-name" style={S.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="vd: en, a-z" maxLength={40} />
              <label style={S.label} htmlFor="addsub-text">
                Nội dung (mỗi dòng dạng [00:00:02] &gt;&gt; câu thoại; các dòng cùng một câu sẽ tự được nối)
              </label>
              <textarea
                id="addsub-text"
                style={S.area}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={"[00:00:00] Ordering food at a restaurant.\n[00:00:02] >> Good afternoon. Is this table free?\n[00:00:06] >> Yes, please have a seat. Welcome to our\n[00:00:08] restaurant."}
                spellCheck={false}
              />
              <div style={S.row}>
                <button type="button" style={{ ...S.save, opacity: busy ? 0.6 : 1 }} onClick={save} disabled={busy}>
                  {busy ? "Đang lưu…" : "Lưu sub"}
                </button>
                <button type="button" style={S.ghost} onClick={() => setOpen(false)}>
                  Đóng
                </button>
                {msg && msg.ok && <span style={{ color: "#81c995" }}>{msg.ok}</span>}
                {msg && msg.err && <span style={{ color: "#f28b82" }}>{msg.err}</span>}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
