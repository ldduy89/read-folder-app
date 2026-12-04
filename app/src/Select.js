// Dropdown tùy biến (thay cho <select> mặc định): khung tối, bo góc, danh sách mở bên dưới.
// options: [{ value, label }]. Có ô tìm kiếm khi searchable (mặc định bật khi nhiều hơn 8 lựa chọn).
import React, { useEffect, useRef, useState } from "react";

const CSS = `
.sel{position:relative;display:inline-block;min-width:150px;max-width:100%;font:inherit;color:inherit;vertical-align:middle}
.sel-box{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:8px 12px;border:1px solid var(--line,#3e4451);border-radius:10px;background:var(--bg,#282c34);color:inherit;font:inherit;cursor:pointer;text-align:left;transition:border-color .15s}
.sel.open .sel-box,.sel-box:focus-within{border-color:var(--accent,#61afef);outline:none}
.sel-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sel-input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:inherit;font:inherit;padding:0}
.sel-icon{flex-shrink:0;color:var(--muted,#9aa0a6)}
.sel-pop{position:absolute;top:calc(100% + 6px);left:0;right:0;z-index:60;background:#2d313a;border:1px solid var(--line,#3e4451);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.35);overflow:hidden}
.sel.up .sel-pop{top:auto;bottom:calc(100% + 6px)}
.sel-list{max-height:320px;overflow-y:auto;padding:6px 0}
.sel-opt{padding:10px 16px;cursor:pointer;color:#e6e6e6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sel-opt:hover,.sel-opt.hi{background:#353b47}
.sel-opt.on{color:var(--accent,#61afef)}
.sel-empty{padding:10px 16px;color:var(--muted,#9aa0a6)}
`;

// Chuẩn hoá để tìm không phân biệt hoa thường và dấu (gõ "tieng" vẫn ra "Tiếng")
const norm = (s) =>
  String(s || "")
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");

const Chevron = () => (
  <svg className="sel-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);
const SearchIcon = () => (
  <svg className="sel-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);

export default function Select({ value, options, onChange, title, searchable, className = "", dropUp = false }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const canSearch = searchable ?? options.length > 8;
  const selected = options.find((o) => o.value === value);
  const shown = canSearch && q ? options.filter((o) => norm(o.label).includes(norm(q))) : options;

  const close = () => {
    setOpen(false);
    setQ("");
  };
  const pick = (v) => {
    onChange(v);
    close();
  };

  // Chạm ra ngoài thì đóng
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
        setQ("");
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const onKey = (e) => {
    if (e.key === "Escape") return close();
    if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      return setOpen(true);
    }
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHi((h) => Math.min(h + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHi((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[hi]) pick(shown[hi].value);
    }
  };

  const openIt = () => {
    setHi(Math.max(0, shown.findIndex((o) => o.value === value)));
    setOpen(true);
  };

  return (
    <div className={"sel" + (open ? " open" : "") + (dropUp ? " up" : "") + (className ? " " + className : "")} ref={rootRef}>
      <style>{CSS}</style>
      {canSearch ? (
        <div className="sel-box" onClick={() => { if (!open) openIt(); inputRef.current && inputRef.current.focus(); }}>
          <input
            ref={inputRef}
            className="sel-input"
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-label={title}
            title={title}
            autoComplete="off"
            spellCheck={false}
            placeholder={selected ? selected.label : ""}
            value={open ? q : selected ? selected.label : ""}
            onFocus={openIt}
            onChange={(e) => {
              setQ(e.target.value);
              setHi(0);
              setOpen(true);
            }}
            onKeyDown={onKey}
          />
          <SearchIcon />
        </div>
      ) : (
        <button
          type="button"
          className="sel-box"
          role="combobox"
          aria-expanded={open}
          aria-label={title}
          title={title}
          onClick={() => (open ? close() : openIt())}
          onKeyDown={onKey}
        >
          <span className="sel-label">{selected ? selected.label : ""}</span>
          <Chevron />
        </button>
      )}
      {open && (
        <div className="sel-pop">
          <div className="sel-list" role="listbox">
            {shown.map((o, i) => (
              <div
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                className={"sel-opt" + (o.value === value ? " on" : "") + (i === hi ? " hi" : "")}
                onMouseEnter={() => setHi(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o.value)}
              >
                {o.label}
              </div>
            ))}
            {shown.length === 0 && <div className="sel-empty">Không có kết quả</div>}
          </div>
        </div>
      )}
    </div>
  );
}
