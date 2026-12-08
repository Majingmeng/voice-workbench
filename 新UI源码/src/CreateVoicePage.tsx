import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRuntime } from "./runtime";
import { call, downloadBase64Audio } from "./api";

/**
 * 创建音色页面 —— 严格按 Figma 17–28 号设计稿实现。
 * 色值/字号/圆角/间距取自 figma数据-17至28-创建音色.json，不自由发挥。
 */

const A = "/assets";

type Tab = "ivc" | "design";
type IvcStep = 1 | 2 | 3;
type Preview = { generated_voice_id: string; audio_base_64: string; media_type: string; duration_secs?: number };

const PRESET_SCENES = ["对话式", "旁白", "有说服力的", "信息性"];
const SCENE_TEXT: Record<string, string> = {
  "对话式": "Hi, I'm Luna. It's lovely to meet you. Let's bring every story to life with our voices.",
  "旁白": "Night fell, and the city lights flickered on one by one. And so, our story begins here.",
  "有说服力的": "Trust me, this is the best decision you've made this year. The opportunity is right in front of you.",
  "信息性": "Welcome to today's episode. In this segment, we'll walk you through three important new features.",
};

const LANG_OPTIONS = ["英语", "中文"];
const ACCENT_OPTIONS = ["美国口音", "英国口音", "无"];
const GENDER_OPTIONS = ["女性", "男性"];
const AGE_OPTIONS = ["年轻", "中年", "老年"];

const RIGHTS_TEXT =
  "我在此确认，我拥有上传和克隆这些声音样本所需的所有权利或同意，并且不会将平台生成的内容用于任何非法、欺诈或有害目的。我重申我有义务遵守 ElevenLabs 的服务条款、禁止内容和使用政策以及隐私政策。";

const BEST_PRACTICE =
  '第一句写清语言和方言；再写年龄、性别、音色、语气、语速；最后加 "Perfect audio quality" 提升清晰度。不要用 "reverb / echo / phone" 这类效果词。';

const DEFAULT_PROMPT =
  "A deep, booming male voice of a massive evil ogre in his middle years. Thick, gravelly tone with a resonant, theatrical quality that's both menacing and absurdly silly. Speaking at a quick, excited pace with erratic bursts of maniacal energy. Perfect audio quality.";

const DEFAULT_PREVIEW_TEXT =
  "Your weapons are but toothpicks to me. [laughs] Surrender now and I may grant you a swift end. I've toppled kingdoms and devoured armies. What hope do you have against me?";

/** 把 [语气提示词] 渲染成青绿色高亮（图稿 22 号：#087484 / 浅青底）—— JSX 版（只读展示用） */
function renderToneText(text: string) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return parts.map((p, i) =>
    /^\[[^\]]+\]$/.test(p) ? <span className="cv-tone" key={i}>{p}</span> : <span key={i}>{p}</span>,
  );
}

/** HTML 字符串版（contentEditable 初始化用），转义后把 [xxx] 包成青绿胶囊 */
function renderToneHtml(text: string) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return text.split(/(\[[^\]]+\])/g).map((p) =>
    /^\[[^\]]+\]$/.test(p) ? `<span class="cv-tone">${esc(p)}</span>` : esc(p),
  ).join("");
}

function fmtDur(sec?: number) {
  if (!sec || sec <= 0) return "00:00";
  const m = Math.floor(sec / 60).toString().padStart(2, "0");
  const s = Math.floor(sec % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

export default function CreateVoicePage() {
  const rt = useRuntime();
  // 按细粒度权限决定默认 tab 和可切换项（本地单机版两项都开）
  const showIvc = rt.canUseIvc;
  const showDesign = rt.canUseDesign;
  const [tab, setTab] = useState<Tab>(showIvc ? "ivc" : "design");

  // 权限在登录后异步下发的极端情况下，纠正当前 tab 到有权限的那一个
  const effectiveTab: Tab = tab === "ivc" && !showIvc ? "design" : tab === "design" && !showDesign ? "ivc" : tab;

  return (
    <div className="cv-page">
      <div className="cv-head">
        <h1>创建音色</h1>
        <p>上传音频克隆，或用提示词设计一个新角色音色</p>
      </div>
      {(showIvc || showDesign) && (
        <div className="cv-subtabs">
          {showIvc && <button className={effectiveTab === "ivc" ? "active" : ""} onClick={() => setTab("ivc")}>即时语音克隆</button>}
          {showDesign && <button className={effectiveTab === "design" ? "active" : ""} onClick={() => setTab("design")}>声音设计</button>}
        </div>
      )}
      {!showIvc && !showDesign ? null : effectiveTab === "ivc" ? <IvcPanel /> : <DesignPanel />}
    </div>
  );
}

/* ============================== IVC 即时语音克隆 ============================== */
function IvcPanel() {
  const rt = useRuntime();
  const [step, setStep] = useState<IvcStep>(1);
  const [files, setFiles] = useState<{ name: string; size: number; dur: number; ok: boolean; msg: string; b64: string }[]>([]);
  const [denoise, setDenoise] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [language, setLanguage] = useState("英语");
  const [accent, setAccent] = useState("美国口音");
  const [gender, setGender] = useState("女性");
  const [age, setAge] = useState("年轻");
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ voice_id: string; name: string } | null>(null);
  const [scene, setScene] = useState("对话式");
  const [sceneAudio, setSceneAudio] = useState<{ url: string; name: string } | null>(null);
  const [sceneBusy, setSceneBusy] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const sceneAudioRef = useRef<HTMLAudioElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const totalDur = files.filter((f) => f.ok).reduce((s, f) => s + f.dur, 0);
  const allReady = files.length > 0 && files.every((f) => f.ok);

  const pickFiles = useCallback(async (list: FileList | null) => {
    if (!list) return;
    const next: typeof files = [];
    for (const f of Array.from(list)) {
      const low = f.name.toLowerCase();
      const extOk = /\.(mp3|wav|m4a)$/.test(low);
      const sizeOk = f.size <= 10 * 1024 * 1024;
      const b64 = await new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || "").split(",")[1] || "");
        r.onerror = () => resolve("");
        r.readAsDataURL(f);
      });
      let ok = extOk && sizeOk && !!b64;
      let msg = "✓ 上传成功";
      if (!extOk) { ok = false; msg = "格式不支持，请用 mp3 / wav / m4a"; }
      else if (!sizeOk) { ok = false; msg = "超过 10MB，请更换文件"; }
      else if (!b64) { ok = false; msg = "读取失败"; }
      // 时长检查：用 audio 元素读时长，<10 秒判为不合规
      let dur = 0;
      try {
        dur = await new Promise<number>((resolve) => {
          const a = document.createElement("audio");
          a.preload = "metadata";
          a.onloadedmetadata = () => resolve(a.duration || 0);
          a.onerror = () => resolve(0);
          a.src = URL.createObjectURL(f);
          setTimeout(() => resolve(0), 3000);
        });
      } catch { dur = 0; }
      if (ok && dur > 0 && dur < 10) { ok = false; msg = "时长不足 10 秒 · 请更换"; }
      next.push({ name: f.name, size: f.size, dur, ok, msg, b64 });
    }
    setFiles((prev) => [...prev, ...next]);
  }, []);

  const doCreate = async () => {
    if (!allReady || !name.trim() || !rights || busy) return;
    setBusy(true);
    try {
      const r = await call("add_voice", {
        name: name.trim(),
        description: desc.trim(),
        labels: { language, accent, gender, age },
        remove_background_noise: denoise,
        files: files.filter((f) => f.ok).map((f) => ({ name: f.name, data_base64: f.b64 })),
      });
      if (!r?.ok) { rt.notify(r?.error || "创建失败", "error"); return; }
      setCreated({ voice_id: r.voice_id, name: r.name || name });
      await rt.refreshVoices(true);
      rt.notify("音色创建成功，已加入音色列表", "success");
      setStep(3);
    } finally { setBusy(false); }
  };

  const playScene = async (sc: string) => {
    if (sceneBusy) return;
    setScene(sc);
    setSceneAudio(null);
    setSceneBusy(true);
    // 直接走后端单人生成（绕过工作台多角色检查），用刚创建的音色做试听
    try {
      const r = await call("generate", {
        mode: "single",
        voice_id: created?.voice_id,
        text: SCENE_TEXT[sc] || "Hi, this is a voice preview.",
        model_id: rt.cfg?.model_id || "eleven_v4",
        output_format: "mp3_44100_192",
      });
      if (r?.ok && r.files?.length) {
        setSceneAudio({ url: rt.urlOf(r.files[0]), name: `试听_${sc}.mp3` });
        void rt.refreshHistory();
        void rt.refreshQuota();
        // 生成完自动播放一次，避免用户以为播放器是坏的
        setTimeout(() => { void sceneAudioRef.current?.play().catch(() => {}); }, 120);
      } else if (r?.error) {
        rt.notify(r.error, "error");
      }
    } finally { setSceneBusy(false); }
  };

  const copyVoiceId = () => {
    if (!created?.voice_id) return;
    void navigator.clipboard?.writeText(created.voice_id).then(
      () => {
        setCopiedId(true);
        rt.notify("音色 ID 已复制", "success");
        setTimeout(() => setCopiedId(false), 1800);
      },
      () => rt.notify("复制失败，请手动选中 ID", "error"),
    );
  };

  const reset = () => {
    setFiles([]); setName(""); setDesc(""); setRights(false); setDenoise(false);
    setCreated(null); setSceneAudio(null); setCopiedId(false); setStep(1);
  };

  const stepNodes = ["上传音频", "音色信息", "完成 / 试听"];

  return (
    <div className="cv-card">
      <div className="cv-stepper">
        {stepNodes.map((label, i) => {
          const n = (i + 1) as IvcStep;
          return (
            <div className="cv-step-wrap" key={n}>
              <div className={`cv-step ${step === n ? "cur" : ""} ${step > n ? "done" : ""}`}>
                <span className="cv-step-num">{step > n ? "✓" : n}</span>
                <span>{label}</span>
              </div>
              {n < 3 && <div className={`cv-stepline ${step > n ? "done" : ""}`} />}
            </div>
          );
        })}
      </div>

      {step === 1 && (
        <div className="cv-section">
          <h2>上传音频样本</h2>
          <p className="cv-sub">可上传多个音频文件，用更完整的样本还原声音。</p>
          <div className="cv-drop" onClick={() => fileRef.current?.click()}
               onDragOver={(e) => e.preventDefault()}
               onDrop={(e) => { e.preventDefault(); pickFiles(e.dataTransfer.files); }}>
            <div className="cv-drop-ico"><img src={`${A}/upload-big.svg`} width={22} height={22} alt="" /></div>
            <div className="cv-drop-title">点击选择音频文件，或拖拽到此处</div>
            <div className="cv-drop-hint">支持 mp3 / wav / m4a · 每个文件最多 10MB</div>
            <input ref={fileRef} type="file" accept="audio/*" multiple hidden
                   onChange={(e) => { pickFiles(e.target.files); e.target.value = ""; }} />
          </div>
          {files.length > 0 && (
            <div className="cv-filelist">
              {files.map((f, i) => (
                <div className={`cv-file ${f.ok ? "" : "bad"}`} key={i}>
                  <img src={`${A}/cv-file.svg`} width={18} height={18} alt="" />
                  <span className="cv-file-name">{f.name}</span>
                  <span className="cv-file-meta">{fmtDur(f.dur)} · {(f.size / 1024 / 1024).toFixed(2)}MB</span>
                  <span className="cv-file-status">{f.msg}</span>
                  <button className="cv-file-x" onClick={() => setFiles((p) => p.filter((_, j) => j !== i))}>×</button>
                </div>
              ))}
            </div>
          )}
          <div className="cv-switch-row">
            <button className={`cv-switch ${denoise ? "on" : ""}`} onClick={() => setDenoise((v) => !v)} aria-label="去除背景噪音">
              <span />
            </button>
            <span>去除背景噪音</span>
          </div>
          <div className="cv-divider" />
          <div className="cv-foot">
            <div className="cv-hint">
              最小 10 秒 · 最佳 3 分钟<br />
              为获得最佳的克隆音色质量，请提供 3 分钟的音频样本
            </div>
            <div className="cv-foot-right">
              <button className="cv-btn primary" disabled={!allReady} onClick={() => setStep(2)}>下一步：填写音色信息 →</button>
              {!allReady && <div className="cv-hint tiny">上传合规的音频后继续</div>}
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="cv-section">
          <h2>填写音色信息</h2>
          <p className="cv-sub">已上传 {files.filter((f) => f.ok).length} 个音频样本 · 共 {fmtDur(totalDur)}</p>
          <div className="cv-form-grid">
            <label className="cv-field"><span>名称 <b>*</b></span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：Luna - 女旁白" /></label>
            <label className="cv-field"><span>描述</span><input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="可选，备注角色或项目" /></label>
            <label className="cv-field"><span>语言</span><select value={language} onChange={(e) => setLanguage(e.target.value)}>{LANG_OPTIONS.map((o) => <option key={o}>{o}</option>)}</select></label>
            <label className="cv-field"><span>口音</span><select value={accent} onChange={(e) => setAccent(e.target.value)}>{ACCENT_OPTIONS.map((o) => <option key={o}>{o}</option>)}</select></label>
            <label className="cv-field"><span>性别</span><select value={gender} onChange={(e) => setGender(e.target.value)}>{GENDER_OPTIONS.map((o) => <option key={o}>{o}</option>)}</select></label>
            <label className="cv-field"><span>年龄</span><select value={age} onChange={(e) => setAge(e.target.value)}>{AGE_OPTIONS.map((o) => <option key={o}>{o}</option>)}</select></label>
          </div>
          <label className="cv-rights">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
            <span>{RIGHTS_TEXT}</span>
          </label>
          <div className="cv-foot cv-foot-ivc">
            <button className="cv-btn" onClick={() => setStep(1)}>← 上一步</button>
            <div className="cv-hint tiny">创建成功后，音色会加入工作台现有音色列表。</div>
            <button className="cv-btn primary" disabled={!name.trim() || !rights || busy} onClick={doCreate}>
              {busy ? "◌  创建中…" : "创建音色"}
            </button>
          </div>
          {busy && <div className="cv-banner">◌  正在创建音色…请稍候，请勿重复提交</div>}
        </div>
      )}

      {step === 3 && created && (
        <div className="cv-section">
          {/* 299:847 —— 成功横条 + 右侧音色 ID / 复制 */}
          <div className="cv-success-banner">
            <span className="cv-ok-check">✓</span>
            <div className="cv-success-copy">
              <h2>音色创建成功 · {created.name}</h2>
              <p>已加入音色列表，下面是不同场景的试听。</p>
            </div>
            <div className="cv-voice-id">
              <span>音色 ID</span>
              <code title={created.voice_id}>{created.voice_id}</code>
              <button onClick={copyVoiceId}>{copiedId ? "已复制" : "复制ID"}</button>
            </div>
          </div>
          <div className="cv-divider" />
          <h3>试听不同场景</h3>
          <p className="cv-sub">选择场景，使用刚创建的音色生成并播放试听。</p>
          <div className="cv-scenes">
            {PRESET_SCENES.map((sc) => (
              <button className={`cv-scene ${scene === sc ? "on" : ""} ${sceneBusy && scene === sc ? "loading" : ""}`} key={sc}
                      disabled={sceneBusy} onClick={() => void playScene(sc)}>
                {sceneBusy && scene === sc
                  ? <><img className="cv-spin" src={`${A}/cv-spinner-sm.svg`} alt="" />生成中…</>
                  : <>▶&nbsp; {sc}</>}
              </button>
            ))}
          </div>
          {/* 308:2 —— 播放区加载态 */}
          {sceneBusy && (
            <div className="cv-audio-loading">
              <div className="cv-al-head">
                <b>正在生成试听</b>
                <span>{created.name} · {scene}</span>
              </div>
              <div className="cv-al-line">
                <img className="cv-spin" src={`${A}/cv-spinner-lg.svg`} alt="" />
                <span>音频生成需要一些时间，请耐心等待</span>
              </div>
              <span className="cv-al-tail">生成完成后即可播放和下载</span>
              <div className="cv-al-progress"><i /></div>
            </div>
          )}
          {!sceneBusy && <div className="cv-scene-text"><b>{scene}</b><br />{SCENE_TEXT[scene]}</div>}
          {!sceneBusy && sceneAudio && (
            <div className="cv-player">
              <audio ref={sceneAudioRef} controls src={sceneAudio.url} style={{ width: "100%" }} />
              <button className="cv-btn" onClick={() => rt.download({ url: sceneAudio.url, name: sceneAudio.name })}>下载音频</button>
            </div>
          )}
          <div className="cv-divider" />
          <div className="cv-foot">
            <button className="cv-btn" onClick={reset}>再克隆一个</button>
            <span className="cv-hint">音色已可在配音工作台的音色下拉列表中使用。</span>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================== 声音设计 ============================== */
function DesignPanel() {
  const rt = useRuntime();
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [previewText, setPreviewText] = useState(DEFAULT_PREVIEW_TEXT);
  const [guidance, setGuidance] = useState(5);
  const [busy, setBusy] = useState(false);
  const [previews, setPreviews] = useState<Preview[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [savedName, setSavedName] = useState("");
  const [savedDesc, setSavedDesc] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewInitedRef = useRef(false);

  const chars = previewText.length;
  const promptOk = prompt.length >= 20 && prompt.length <= 1000;
  const previewOk = chars >= 100 && chars <= 1000;
  const canGen = promptOk && previewOk && !busy;
  const guidLabel = guidance < 34 ? "低" : guidance > 66 ? "高" : "中等";

  // 首次挂载：把默认预览文本（含语气词）灌进 contentEditable 并就地高亮
  useEffect(() => {
    const editor = previewRef.current;
    if (!editor || previewInitedRef.current) return;
    previewInitedRef.current = true;
    editor.innerHTML = renderToneHtml(DEFAULT_PREVIEW_TEXT);
  }, []);

  /** 预览文本里输入闭合 [xxx] 时，就地套成青绿胶囊（只改 DOM，不动光标、不重建） */
  const wrapTypedTone = () => {
    const editor = previewRef.current;
    const sel = window.getSelection();
    if (!editor || !sel?.rangeCount || !sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!editor.contains(range.startContainer) || range.startContainer.nodeType !== Node.TEXT_NODE) return;
    const node = range.startContainer as Text;
    if ((node.parentElement as Element | null)?.closest?.(".cv-tone")) return;
    const text = node.textContent ?? "";
    const offset = range.startOffset;
    if (offset === 0) return;
    const before = text[offset - 1];
    const after = text[offset];
    const typedClose = before === "]" || before === "］";
    const insideClose = !typedClose && (after === "]" || after === "］");
    if (!typedClose && !insideClose) return;
    const closeIdx = typedClose ? offset - 1 : offset;
    let open = -1;
    for (let i = closeIdx - 1; i >= 0; i -= 1) {
      const ch = text[i];
      if (ch === "[" || ch === "［") { open = i; break; }
      if (ch === "]" || ch === "］") return;
    }
    if (open < 0) return;
    const inner = text.slice(open + 1, closeIdx);
    if (!inner.trim() || inner.length > 48) return;
    const tone = document.createElement("span");
    tone.className = "cv-tone";
    tone.textContent = `[${inner}]`;
    const rr = document.createRange();
    rr.setStart(node, open);
    rr.setEnd(node, closeIdx + 1);
    rr.deleteContents();
    const caret = document.createRange();
    if (insideClose) {
      rr.insertNode(tone);
      caret.setStart(tone.firstChild as Text, inner.length + 1);
    } else {
      const spacer = document.createTextNode(" ");
      const frag = document.createDocumentFragment();
      frag.append(tone, spacer);
      rr.insertNode(frag);
      caret.setStartAfter(tone.nextSibling ?? tone);
    }
    caret.collapse(true);
    sel.removeAllRanges();
    sel.addRange(caret);
    setPreviewText(editor.textContent || "");
  };

  const onPreviewInput = () => {
    const editor = previewRef.current;
    wrapTypedTone();
    if (editor) setPreviewText(editor.textContent || "");
  };

  const doGenerate = async () => {
    if (!canGen) return;
    setBusy(true); setPreviews(null); setPicked(null); setSaved(false);
    try {
      const r = await call("design_voice", {
        voice_description: prompt,
        text: previewText.replace("[语气提示词]", ""),
        guidance_scale: guidance,
        // 与 11labs 官网 Voice Design 抓包一致：v3 才识别 Audio Tags，v2 会把 [xxx] 念出来
        model_id: "eleven_ttv_v3",
        should_enhance: true,
        auto_generate_text: false,
        loudness: 0.5,
      });
      if (!r?.ok) { rt.notify(r?.error || "生成失败", "error"); return; }
      setPreviews(r.previews || []);
      rt.notify("已生成 3 个候选音色", "success");
      setTimeout(() => previewRef.current?.scrollIntoView({ block: "nearest" }), 60);
    } finally { setBusy(false); }
  };

  const doSave = async () => {
    if (picked === null || !previews || !savedName.trim() || saving) return;
    setSaving(true);
    try {
      const r = await call("save_designed_voice", {
        generated_voice_id: previews[picked].generated_voice_id,
        voice_name: savedName.trim(),
        voice_description: prompt,
      });
      if (!r?.ok) { rt.notify(r?.error || "保存失败", "error"); return; }
      setSaved(true);
      await rt.refreshVoices(true);
      rt.notify("音色已保存，已加入音色列表", "success");
    } finally { setSaving(false); }
  };

  const downloadSample = (i: number) => {
    const pv = previews?.[i];
    if (!pv) return;
    void downloadBase64Audio(pv.audio_base_64, `候选音色${i + 1}.mp3`);
  };

  const copyPreview = () => {
    void navigator.clipboard?.writeText(previewText).then(
      () => rt.notify("已复制试听文本", "success"),
      () => rt.notify("复制失败", "error"),
    );
  };

  return (
    <div className="cv-card">
      <div className="cv-section">
        <h2>用提示词设计音色</h2>
        <p className="cv-sub">描述你想象中的声音，一次获得 3 个候选。</p>
        <div className="cv-design-layout">
          <div className="cv-design-main">
            <div className="cv-field full">
              <div className="cv-field-head"><span>提示词 <b>*</b></span><span className="cv-count">{prompt.length} / 20–1000</span></div>
              <textarea className="cv-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={5} placeholder="描述年龄、性别、口音、语气、语速、音质。" />
              <div className="cv-best"><b>最佳实践：</b>{BEST_PRACTICE}</div>
            </div>
            <div className="cv-field full">
              <div className="cv-field-head">
                <span>预览文本 <b>*</b> <span className="cv-count-inline">100–1000 字符</span></span>
                <button className="cv-btn sm" onClick={() => {
                  setPreviewText(DEFAULT_PREVIEW_TEXT);
                  if (previewRef.current) previewRef.current.innerHTML = renderToneHtml(DEFAULT_PREVIEW_TEXT);
                }}>生成预览文本</button>
              </div>
              <div className="cv-preview-edit" ref={previewRef} contentEditable suppressContentEditableWarning
                   onInput={onPreviewInput} />
              <div className="cv-count right">{chars} / 100–1000 字符</div>
            </div>
          </div>
          <aside className="cv-design-side">
            <div className="cv-settings">
              <div className="cv-settings-head"><img src={`${A}/cv-gear.svg`} width={16} height={18} alt="" /> 设置</div>
              <div className="cv-settings-row"><span>引导强度</span><span className="cv-hint">{guidLabel}</span></div>
              <input className="cv-range" type="range" min={0} max={100} value={guidance}
                     onChange={(e) => setGuidance(Number(e.target.value))} />
              <div className="cv-range-labels"><span>更自由发挥</span><span>更贴合提示词</span></div>
              <div className="cv-hint tiny">数值越低越自由发挥，越高越贴合提示词。</div>
            </div>

            <div className="cv-flow-tip">
              <b>从想象到专属音色</b>
              <span>01&nbsp; 描述声音与试听文本</span>
              <span>02&nbsp; 试听 3 个候选，选择一个</span>
              <span>03&nbsp; 命名保存，加入音色列表</span>
            </div>
          </aside>
        </div>

        <div className="cv-cost-bar">
          <span className="cv-hint">本次将消耗 <b className="cv-cost-num">{chars}</b> 字符额度 · 生成 3 个候选只扣一次</span>
          <button className="cv-btn primary" disabled={!canGen} onClick={() => void doGenerate()}>
            {busy ? "◌  生成中…" : "生成音色"}
          </button>
        </div>
        {busy && <div className="cv-banner">◌  正在生成 3 个候选…请稍候，请勿重复提交。</div>}

        {previews && (
          <div className="cv-results">
            <div className="cv-results-head">
              <h2>生成结果 · 选一个音色</h2>
              <div className="cv-results-actions">
                <button className="cv-btn sm" onClick={copyPreview}>复制试听文本</button>
                <button className="cv-btn sm" disabled={!canGen} onClick={() => void doGenerate()}>重新生成</button>
              </div>
            </div>
            <p className="cv-sub">试听后选择一个音色，再填写名称保存（会占一个音色槽位）。重新生成将再次消耗 {chars} 字符额度。</p>
            <div className="cv-cands">
              {previews.map((pv, i) => (
                <div className={`cv-cand ${picked === i ? "sel" : ""}`} key={i} onClick={() => setPicked(i)}>
                  <div className="cv-cand-head">
                    <span className="cv-cand-title">音色 {i + 1}</span>
                    <button className="cv-cand-dl" title="下载试听样音" onClick={(e) => { e.stopPropagation(); downloadSample(i); }}>
                      <img src={`${A}/9389d.svg`} width={16} height={16} alt="" />
                    </button>
                  </div>
                  <audio controls src={`data:${pv.media_type || "audio/mpeg"};base64,${pv.audio_base_64}`} onClick={(e) => e.stopPropagation()} />
                  <div className="cv-cand-txt"><b>试听文本</b><div>{renderToneText(previewText)}</div></div>
                  <button className={`cv-btn ${picked === i ? "primary" : ""}`} onClick={(e) => { e.stopPropagation(); setPicked(i); }}>
                    {picked === i ? "✓ 已选择" : "选择此音色"}
                  </button>
                </div>
              ))}
            </div>
            {picked === null && <p className="cv-hint center">试听三个候选后，选择一个继续命名与保存。</p>}

            {picked !== null && (
              <div className="cv-save-area">
                <h3>保存音色</h3>
                <p className="cv-sub">已选择音色 {picked + 1} · 保存后将加入工作台音色列表</p>
                <div className="cv-form-grid">
                  <label className="cv-field"><span>音色名称 <b>*</b></span><input value={savedName} onChange={(e) => setSavedName(e.target.value)} placeholder="例如：Evil Ogre - 反派" /></label>
                  <label className="cv-field"><span>描述</span><input value={prompt} readOnly /></label>
                </div>
                <p className="cv-hint tiny">将占用 1 个音色槽位</p>
                <button className="cv-btn primary" disabled={!savedName.trim() || saving} onClick={() => void doSave()}>
                  {saving ? "◌  保存中…" : "保存音色"}
                </button>
                {saved && (
                  <div className="cv-saved"><span className="cv-ok-mark">✓</span> 已保存 {savedName} · 已加入音色列表，最近一次试听已保留
                    <button className="cv-btn sm" onClick={() => { setSaved(false); setPreviews(null); setPicked(null); setSavedName(""); }}>再设计一个</button>
                  </div>
                )}
                <p className="cv-hint tiny">保存失败：保留所选音色与表单，可重试。</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
