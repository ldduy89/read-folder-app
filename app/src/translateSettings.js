// translateSettings.js — trang "Cài đặt dịch" riêng, mở ở /translate-settings (tách khỏi trang Từ đã lưu)
import React, { useEffect, useMemo, useState } from "react";
import { apiBaseOf, apiGet, apiPost, getTarget, setTarget } from "./translateLib";
import { CSS } from "./translateWords";

// Khối hướng dẫn gấp/mở được, đặt ngay dưới tiêu đề mỗi mục
const Guide = ({ title, children }) => (
  <details open className="guide mt-0.5 mb-2.5 text-[13px] leading-[1.6] text-[var(--muted)]">
    <summary className="cursor-pointer select-none text-[var(--accent)]">{title}</summary>
    <ol className="mt-1.5 pl-[22px]">{children}</ol>
  </details>
);

const fmtSec = (sec) => (sec < 90 ? sec + " giây" : sec < 5400 ? Math.ceil(sec / 60) + " phút" : Math.ceil(sec / 3600) + " giờ");
const scopeLabel = (scope) => (scope === "translate" ? "dịch" : scope.startsWith("tts:") ? "đọc (" + scope.slice(4) + ")" : scope);

// ---------- Cài đặt: ngôn ngữ đích, Gemini, đồng bộ Google Sheet ----------
const Settings = ({ apiBase }) => {
  const [cfg, setCfg] = useState(null);
  const [target, setTargetState] = useState(getTarget());
  const [gKeys, setGKeys] = useState(""); // key mới cần thêm, mỗi dòng một key
  const [gModel, setGModel] = useState("");
  const [sUrl, setSUrl] = useState("");
  const [sSecret, setSSecret] = useState("");
  const [msg, setMsg] = useState({ g: null, s: null, t: null });
  const [testLines, setTestLines] = useState([]);
  const say = (k, text, ok) => setMsg((m) => ({ ...m, [k]: text ? { text, ok } : null }));
  // Kết quả đồng bộ cấu hình với tab "Cấu hình" trên Google Sheet (server trả về trường sync)
  const syncNote = (r) => {
    const v = String((r && r.sync) || "");
    if (v === "pushed") return " · đã đồng bộ lên Sheet";
    if (v === "pulled") return " · đã lấy cấu hình từ Sheet";
    if (v === "error") return " · chưa kéo được cấu hình từ Sheet (kiểm tra URL / mã bí mật)";
    return v.startsWith("chưa đồng bộ") ? " · " + v : "";
  };

  const load = () =>
    apiGet(apiBase, "/translate-config")
      .then((c) => {
        setCfg(c);
        setGModel(c.geminiModel || "");
        setSUrl(c.syncUrl || "");
      })
      .catch(() => setCfg(false));
  useEffect(() => {
    load();
  }, []);

  if (cfg === false) return <div className="settings err">Không kết nối được máy chủ (cổng 80).</div>;
  if (!cfg) return <div className="settings">Đang tải…</div>;

  const post = (path, body) => apiPost(apiBase, path, body).catch(() => ({ ok: false, error: "Không kết nối được máy chủ." }));

  const saveTarget = () => {
    const t = target.trim() || "vi";
    setTarget(t);
    setTargetState(t);
    say("t", "Đã lưu ✓", true);
  };
  const saveGemini = async () => {
    const body = { geminiModel: gModel };
    if (gKeys.trim()) body.addGeminiKeys = gKeys; // để trống = giữ danh sách key cũ
    const r = await post("/translate-config", body);
    if (r.ok) {
      setGKeys("");
      await load();
    }
    say("g", r.ok ? `Đã lưu ✓ (thêm ${r.added || 0} key${r.skipped ? `, bỏ ${r.skipped} key trùng` : ""}; hiện có ${r.total})${syncNote(r)}` : r.error, r.ok);
  };
  const removeKey = async (id) => {
    const r = await post("/translate-config", { removeGeminiKey: id });
    if (r.ok) await load();
    say("g", r.ok ? "Đã xóa key ✓" + syncNote(r) : r.error, r.ok);
  };
  const clearGemini = async () => {
    if (!window.confirm("Xóa tất cả key Gemini?")) return;
    const r = await post("/translate-config", { clearGeminiKeys: true });
    if (r.ok) await load();
    say("g", r.ok ? "Đã xóa hết key ✓" + syncNote(r) : r.error, r.ok);
  };
  const testGemini = async () => {
    say("g", "Đang thử…", true);
    setTestLines([]);
    const r = await post("/gemini-test", { key: gKeys, model: gModel });
    // Thử các key vừa nhập (chưa lưu); không nhập gì thì thử tất cả key đã lưu
    setTestLines((r.results || []).map((x) => ({ ok: x.ok, text: `…${x.hint}: ${x.ok ? `dùng được ✓ (they're all over him → ${x.sample})` : x.error}` })));
    say("g", r.ok ? (r.results || []).filter((x) => x.ok).length + "/" + (r.results || []).length + " key dùng được" : r.error, r.ok);
    await load(); // cập nhật trạng thái nghỉ của từng key
  };
  const saveSync = async () => {
    const body = { syncUrl: sUrl };
    if (sSecret.trim()) body.syncSecret = sSecret; // để trống = giữ mã cũ
    const r = await post("/translate-config", body);
    if (r.ok) {
      setSSecret("");
      await load();
    }
    say("s", r.ok ? "Đã lưu ✓" + syncNote(r) : r.error, r.ok);
  };
  // Kéo key / model / trình độ từ tab "Cấu hình" về máy (Sheet là bản gốc), rồi tải lại màn hình
  const pullSheet = async () => {
    say("s", "Đang kéo từ Sheet…", true);
    let r;
    try {
      r = await apiGet(apiBase, "/config-pull");
    } catch (e) {
      r = { ok: false, error: "Không kết nối được máy chủ." };
    }
    if (r.ok) await load();
    say("s", r.ok ? (r.result === "skipped" ? "Chưa nhập URL và mã bí mật của Sheet" : r.result === "pushed" ? "Sheet còn trống nên đã đẩy cấu hình trên máy lên ✓" : "Đã lấy cấu hình từ Sheet ✓") : r.error, r.ok && r.result !== "skipped");
  };
  const testSync = async () => {
    say("s", "Đang thử…", true);
    const r = await post("/sync-test", { url: sUrl, secret: sSecret });
    say("s", r.ok ? `Kết nối được ✓ (${r.count} từ trên Sheet)` : r.error, r.ok);
  };

  const Msg = ({ k }) => (msg[k] ? <span className={msg[k].ok ? "ok" : "err"}>{msg[k].text}</span> : null);

  return (
    <div className="settings">
      <h2>Ngôn ngữ đích</h2>
      <div className="row">
        <input type="text" className="w-[90px]" value={target} onChange={(e) => setTargetState(e.target.value)} placeholder="vi" />
        <button className="btn" onClick={saveTarget}>
          Lưu
        </button>
        <Msg k="t" />
        <span className="syncstate">Mã ngôn ngữ, ví dụ vi, en, ja. Áp dụng cho trình duyệt này.</span>
      </div>

      <h2>Gemini (dịch cụm từ / câu)</h2>
      <Guide title="Hướng dẫn: lấy và cấu hình Gemini">
        <li>Không bắt buộc. Nếu bỏ trống key, cụm từ và câu sẽ được dịch bằng Google Translate.</li>
        <li>Vào Google AI Studio (aistudio.google.com/apikey), đăng nhập bằng tài khoản Google và bấm "Create API key".</li>
        <li>Có thể thêm nhiều key (mỗi dòng một key, tối đa 20), nên lấy từ các dự án Google khác nhau vì hạn mức tính theo dự án. Dán vào ô bên dưới, bấm Lưu, rồi bấm Thử.</li>
        <li>Server gọi lần lượt từng key. Key hết hạn mức hoặc bị lỗi sẽ được cho nghỉ một thời gian và chuyển sang key kế. Key chạy được sẽ được ghi nhớ và thử trước ở lần gọi sau, nên không bị lặp lại các key đã hỏng.</li>
        <li>Model mặc định là gemini-flash-lite-latest. Chỉ đổi khi bạn biết rõ model khác.</li>
        <li>Key được lưu trên máy chạy server, không gửi về trình duyệt (danh sách chỉ hiện 4 ký tự cuối).</li>
      </Guide>
      {cfg.geminiKeys && cfg.geminiKeys.length > 0 && (
        <div style={{ margin: "6px 0 10px" }}>
          {cfg.geminiKeys.map((k, i) => (
            <div className="row" key={k.id}>
              <code>
                #{i + 1} …{k.hint}
              </code>
              {k.active && <span className="ok">đang dùng</span>}
              {k.cooling.map((c) => (
                <span className="err" key={c.scope}>
                  {scopeLabel(c.scope)}: nghỉ {fmtSec(c.sec)}
                </span>
              ))}
              <button className="btn" onClick={() => removeKey(k.id)}>
                Xóa
              </button>
            </div>
          ))}
        </div>
      )}
      <label>
        {cfg.hasGeminiKey ? "Thêm API key (mỗi dòng một key, để trống nếu không thêm)" : "API key (mỗi dòng một key, bỏ trống thì dùng Google Translate)"}
        <textarea
          rows={3}
          value={gKeys}
          onChange={(e) => setGKeys(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          style={{ width: "100%", padding: "8px 10px", border: "1px solid var(--line, #3e4451)", borderRadius: 8, background: "transparent", color: "inherit", font: "inherit" }}
        />
      </label>
      <label>
        Model
        <input type="text" value={gModel} onChange={(e) => setGModel(e.target.value)} />
      </label>
      <div className="row">
        <button className="btn" onClick={saveGemini}>
          Lưu
        </button>
        <button className="btn" onClick={testGemini}>
          Thử
        </button>
        {cfg.hasGeminiKey && (
          <button className="btn" onClick={clearGemini}>
            Xóa tất cả key
          </button>
        )}
        <Msg k="g" />
      </div>
      {testLines.length > 0 && (
        <div style={{ whiteSpace: "pre-wrap", fontSize: 13, margin: "4px 0 10px" }}>
          {testLines.map((l, i) => (
            <div key={i} className={l.ok ? "ok" : "err"}>
              {l.text}
            </div>
          ))}
        </div>
      )}

      <h2>Đồng bộ Google Sheet</h2>
      <Guide title="Hướng dẫn: kết nối Google Sheet">
        <li>Tạo một Google Sheet mới, hoặc dùng sheet đã có từ tiện ích Copy-Copy Translate.</li>
        <li>Trong sheet, vào Tiện ích mở rộng (Extensions) &gt; Apps Script, dán đoạn script đồng bộ và đặt mã bí mật trong script. Tên menu có thể khác tùy ngôn ngữ giao diện.</li>
        <li>Bấm Triển khai (Deploy) &gt; Tạo bản triển khai mới, chọn loại "Ứng dụng web". Mục "Thực thi với tư cách" chọn Tôi, mục "Ai có quyền truy cập" chọn Bất kỳ ai. Sau đó bấm Triển khai và cấp quyền khi được hỏi.</li>
        <li>Copy URL của ứng dụng web (phải kết thúc bằng /exec) và dán vào ô URL Apps Script.</li>
        <li>Nhập đúng mã bí mật đã đặt trong script vào ô mã bí mật, rồi bấm Lưu.</li>
        <li>Bấm Thử kết nối. Nếu hiện "Kết nối được" là xong. Từ đó mọi từ lưu hoặc xoá sẽ được đồng bộ lên sheet.</li>
        <li>Nếu báo "Sai mã bí mật", kiểm tra lại mã trong script. Nếu báo không trả về JSON, kiểm tra lại quyền truy cập đã chọn Bất kỳ ai và URL có /exec chưa.</li>
      </Guide>
      <label>
        URL Apps Script (kết thúc bằng /exec)
        <input type="text" value={sUrl} onChange={(e) => setSUrl(e.target.value)} />
      </label>
      <label>
        Mã bí mật {cfg.hasSyncSecret ? "(đã có, để trống nếu giữ nguyên)" : ""}
        <input type="password" value={sSecret} onChange={(e) => setSSecret(e.target.value)} autoComplete="off" placeholder={cfg.hasSyncSecret ? "••••••••" : ""} />
      </label>
      <div className="row">
        <button className="btn" onClick={saveSync}>
          Lưu
        </button>
        <button className="btn" onClick={testSync}>
          Thử kết nối
        </button>
        <button className="btn" onClick={pullSheet}>
          Kéo cấu hình từ Sheet
        </button>
        <Msg k="s" />
      </div>
      <span className="syncstate">Key và mã bí mật được lưu trong file translate-config.json trên máy chạy server, không gửi về trình duyệt. Key Gemini, model và trình độ nghe được đồng bộ với tab "Cấu hình" trên Sheet (URL và mã bí mật thì nhập tay trên mỗi máy).</span>
    </div>
  );
};

const TranslateSettings = () => {
  const apiBase = useMemo(apiBaseOf, []);
  useEffect(() => {
    document.title = "Cài đặt dịch";
  }, []);
  return (
    <div className="tw">
      <style>{CSS}</style>
      <div className="wrap">
        <div className="top items-center">
          <a className="btn" href="/translate-words">← Từ đã lưu</a>
          <h1 className="m-0 text-[18px]">Cài đặt dịch</h1>
        </div>
        <Settings apiBase={apiBase} />
      </div>
    </div>
  );
};

export default TranslateSettings;
