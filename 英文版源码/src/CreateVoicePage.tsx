import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRuntime } from "./runtime";
import { call, downloadBase64Audio } from "./api";

/**
 * Create Voice页面 —— 严格按 Figma 17–28 号设计稿实现。
 * 色值/字号/圆角/间距取自 figma-data-17-28-Create Voice.json，不自由发挥。
 */

const A = "/assets";

type Tab = "ivc" | "design";
type IvcStep = 1 | 2 | 3;
type Preview = { generated_voice_id: string; audio_base_64: string; media_type: string; duration_secs?: number };

const PRESET_SCENES = ["Conversational", "Narration", "Persuasive", "Informative"];
const SCENE_TEXT: Record<string, string> = {
  "Conversational": "Hi, I'm Luna. It's lovely to meet you. Let's bring every story to life with our voices.",
  "Narration": "Night fell, and the city lights flickered on one by one. And so, our story begins here.",
  "Persuasive": "Trust me, this is the best decision you've made this year. The opportunity is right in front of you.",
  "Informative": "Welcome to today's episode. In this segment, we'll walk you through three important new features.",
};

const LANG_OPTIONS = ["English", "Chinese"];
const ACCENT_OPTIONS = ["American accent", "British accent", "None"];
const GENDER_OPTIONS = ["Female", "Male"];
const AGE_OPTIONS = ["Young", "Middle-aged", "Older"];

const RIGHTS_TEXT =
  "I confirm that I hold all rights or consents required to upload and clone these voice samples, and that I will not use platform-generated content for any unlawful, fraudulent or harmful purpose. I reaffirm my obligation to comply with the ElevenLabs Terms of Service, Prohibited Content and Usage Policies, and Privacy Policy.";

const BEST_PRACTICE =
  'Start with language and accent, then age, gender, timbre, tone and pace. End with "Perfect audio quality" for clarity. Avoid effects words like "reverb / echo / phone".';

const DEFAULT_PROMPT =
  "A deep, booming male voice of a massive evil ogre in his middle years. Thick, gravelly tone with a resonant, theatrical quality that's both menacing and absurdly silly. Speaking at a quick, excited pace with erratic bursts of maniacal energy. Perfect audio quality.";

const DEFAULT_PREVIEW_TEXT =
  "Your weapons are but toothpicks to me. [laughs] Surrender now and I may grant you a swift end. I've toppled kingdoms and devoured armies. What hope do you have against me?";

/* */
function renderToneText(text: string) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return parts.map((p, i) =>
    /^\[[^\]]+\]$/.test(p) ? <span className="cv-tone" key={i}>{p}</span> : <span key={i}>{p}</span>,
  );
}

/* */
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
  //
  const showIvc = rt.canUseIvc;
  const showDesign = rt.canUseDesign;
  const [tab, setTab] = useState<Tab>(showIvc ? "ivc" : "design");

  //
  const effectiveTab: Tab = tab === "ivc" && !showIvc ? "design" : tab === "design" && !showDesign ? "ivc" : tab;

  return (
    <div className="cv-page">
      <div className="cv-head">
        <h1>Create Voice</h1>
        <p>Clone from an audio sample, or design a new voice from a prompt</p>
      </div>
      {(showIvc || showDesign) && (
        <div className="cv-subtabs">
          {showIvc && <button className={effectiveTab === "ivc" ? "active" : ""} onClick={() => setTab("ivc")}>Voice Clone</button>}
          {showDesign && <button className={effectiveTab === "design" ? "active" : ""} onClick={() => setTab("design")}>Voice Design</button>}
        </div>
      )}
      {!showIvc && !showDesign ? null : effectiveTab === "ivc" ? <IvcPanel /> : <DesignPanel />}
    </div>
  );
}

/* */
function IvcPanel() {
  const rt = useRuntime();
  const [step, setStep] = useState<IvcStep>(1);
  const [files, setFiles] = useState<{ name: string; size: number; dur: number; ok: boolean; msg: string; b64: string }[]>([]);
  const [denoise, setDenoise] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [language, setLanguage] = useState("English");
  const [accent, setAccent] = useState("American accent");
  const [gender, setGender] = useState("Female");
  const [age, setAge] = useState("Young");
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ voice_id: string; name: string } | null>(null);
  const [scene, setScene] = useState("Conversational");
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
      let msg = "✓ Uploaded";
      if (!extOk) { ok = false; msg = "Unsupported format. Use mp3 / wav / m4a."; }
      else if (!sizeOk) { ok = false; msg = "Over 10 MB, choose another file"; }
      else if (!b64) { ok = false; msg = "Could not read file"; }
      //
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
      if (ok && dur > 0 && dur < 10) { ok = false; msg = "Under 10 seconds · choose another"; }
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
      if (!r?.ok) { rt.notify(r?.error || "Could not create account", "error"); return; }
      setCreated({ voice_id: r.voice_id, name: r.name || name });
      await rt.refreshVoices(true);
      rt.notify("Voice created and added to your voice list", "success");
      setStep(3);
    } finally { setBusy(false); }
  };

  const playScene = async (sc: string) => {
    if (sceneBusy) return;
    setScene(sc);
    setSceneAudio(null);
    setSceneBusy(true);
    //
    try {
      const r = await call("generate", {
        mode: "single",
        voice_id: created?.voice_id,
        text: SCENE_TEXT[sc] || "Hi, this is a voice preview.",
        model_id: rt.cfg?.model_id || "eleven_v4",
        output_format: "mp3_44100_192",
      });
      if (r?.ok && r.files?.length) {
        setSceneAudio({ url: rt.urlOf(r.files[0]), name: `Preview_${sc}.mp3` });
        void rt.refreshHistory();
        void rt.refreshQuota();
        //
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
        rt.notify("Voice ID copied", "success");
        setTimeout(() => setCopiedId(false), 1800);
      },
      () => rt.notify("Copy failed; select the ID manually", "error"),
    );
  };

  const reset = () => {
    setFiles([]); setName(""); setDesc(""); setRights(false); setDenoise(false);
    setCreated(null); setSceneAudio(null); setCopiedId(false); setStep(1);
  };

  const stepNodes = ["Upload audio", "Voice info", "Done / Preview"];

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
          <h2>Upload audio samples</h2>
          <p className="cv-sub">Upload several audio files for a more faithful voice sample.</p>
          <div className="cv-drop" onClick={() => fileRef.current?.click()}
               onDragOver={(e) => e.preventDefault()}
               onDrop={(e) => { e.preventDefault(); pickFiles(e.dataTransfer.files); }}>
            <div className="cv-drop-ico"><img src={`${A}/upload-big.svg`} width={22} height={22} alt="" /></div>
            <div className="cv-drop-title">Click to choose audio files, or drag them here</div>
            <div className="cv-drop-hint">mp3 / wav / m4a · up to 10 MB per file</div>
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
            <button className={`cv-switch ${denoise ? "on" : ""}`} onClick={() => setDenoise((v) => !v)} aria-label="Remove background noise">
              <span />
            </button>
            <span>Remove background noise</span>
          </div>
          <div className="cv-divider" />
          <div className="cv-foot">
            <div className="cv-hint">
              Min 10 s · best 3 min<br />
              For the best clone quality, provide 3 minutes of audio
            </div>
            <div className="cv-foot-right">
              <button className="cv-btn primary" disabled={!allReady} onClick={() => setStep(2)}>Next：Voice info →</button>
              {!allReady && <div className="cv-hint tiny">Upload valid audio to continue</div>}
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="cv-section">
          <h2>Voice info</h2>
          <p className="cv-sub">Uploaded {files.filter((f) => f.ok).length} audio samples · {fmtDur(totalDur)} total</p>
          <div className="cv-form-grid">
            <label className="cv-field"><span>Name <b>*</b></span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Luna - female narration" /></label>
            <label className="cv-field"><span>Description</span><input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Optional: note the character or project" /></label>
            <label className="cv-field"><span>Language</span><select value={language} onChange={(e) => setLanguage(e.target.value)}>{LANG_OPTIONS.map((o) => <option key={o}>{o}</option>)}</select></label>
            <label className="cv-field"><span>Accent</span><select value={accent} onChange={(e) => setAccent(e.target.value)}>{ACCENT_OPTIONS.map((o) => <option key={o}>{o}</option>)}</select></label>
            <label className="cv-field"><span>Gender</span><select value={gender} onChange={(e) => setGender(e.target.value)}>{GENDER_OPTIONS.map((o) => <option key={o}>{o}</option>)}</select></label>
            <label className="cv-field"><span>Age</span><select value={age} onChange={(e) => setAge(e.target.value)}>{AGE_OPTIONS.map((o) => <option key={o}>{o}</option>)}</select></label>
          </div>
          <label className="cv-rights">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
            <span>{RIGHTS_TEXT}</span>
          </label>
          <div className="cv-foot cv-foot-ivc">
            <button className="cv-btn" onClick={() => setStep(1)}>← Back</button>
            <div className="cv-hint tiny">Once created, the voice joins your Workbench voice list.</div>
            <button className="cv-btn primary" disabled={!name.trim() || !rights || busy} onClick={doCreate}>
              {busy ? "◌  Creating…" : "Create Voice"}
            </button>
          </div>
          {busy && <div className="cv-banner">◌  Creating voice… please wait, do not submit again</div>}
        </div>
      )}

      {step === 3 && created && (
        <div className="cv-section">
          {/* 299:847 —— 成功横条 + 右侧Voice ID / 复制 */}
          <div className="cv-success-banner">
            <span className="cv-ok-check">✓</span>
            <div className="cv-success-copy">
              <h2>Voice created · {created.name}</h2>
              <p>Added to the voice list. Preview it across the scenes below.</p>
            </div>
            <div className="cv-voice-id">
              <span>Voice ID</span>
              <code title={created.voice_id}>{created.voice_id}</code>
              <button onClick={copyVoiceId}>{copiedId ? "Copied" : "Copy ID"}</button>
            </div>
          </div>
          <div className="cv-divider" />
          <h3>Preview different scenes</h3>
          <p className="cv-sub">Pick a scene to generate a preview with the voice you just created.</p>
          <div className="cv-scenes">
            {PRESET_SCENES.map((sc) => (
              <button className={`cv-scene ${scene === sc ? "on" : ""} ${sceneBusy && scene === sc ? "loading" : ""}`} key={sc}
                      disabled={sceneBusy} onClick={() => void playScene(sc)}>
                {sceneBusy && scene === sc
                  ? <><img className="cv-spin" src={`${A}/cv-spinner-sm.svg`} alt="" />Generating…</>
                  : <>▶&nbsp; {sc}</>}
              </button>
            ))}
          </div>
          {/* 308:2 —— Play区加载态 */}
          {sceneBusy && (
            <div className="cv-audio-loading">
              <div className="cv-al-head">
                <b>Generating preview</b>
                <span>{created.name} · {scene}</span>
              </div>
              <div className="cv-al-line">
                <img className="cv-spin" src={`${A}/cv-spinner-lg.svg`} alt="" />
                <span>Audio generation takes a moment, please wait</span>
              </div>
              <span className="cv-al-tail">Play and download once generation is done</span>
              <div className="cv-al-progress"><i /></div>
            </div>
          )}
          {!sceneBusy && <div className="cv-scene-text"><b>{scene}</b><br />{SCENE_TEXT[scene]}</div>}
          {!sceneBusy && sceneAudio && (
            <div className="cv-player">
              <audio ref={sceneAudioRef} controls src={sceneAudio.url} style={{ width: "100%" }} />
              <button className="cv-btn" onClick={() => rt.download({ url: sceneAudio.url, name: sceneAudio.name })}>Download Audio</button>
            </div>
          )}
          <div className="cv-divider" />
          <div className="cv-foot">
            <button className="cv-btn" onClick={reset}>Clone another</button>
            <span className="cv-hint">This voice is now available in the Voice Studio voice dropdown.</span>
          </div>
        </div>
      )}
    </div>
  );
}

/* */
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
  const guidLabel = guidance < 34 ? "Low" : guidance > 66 ? "High" : "Medium";

  //
  useEffect(() => {
    const editor = previewRef.current;
    if (!editor || previewInitedRef.current) return;
    previewInitedRef.current = true;
    editor.innerHTML = renderToneHtml(DEFAULT_PREVIEW_TEXT);
  }, []);

  /* */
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
        text: previewText.replace("[tone hint]", ""),
        guidance_scale: guidance,
        //
        model_id: "eleven_ttv_v3",
        should_enhance: true,
        auto_generate_text: false,
        loudness: 0.5,
      });
      if (!r?.ok) { rt.notify(r?.error || "Generation failed", "error"); return; }
      setPreviews(r.previews || []);
      rt.notify("Generated 3 voice candidates", "success");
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
      if (!r?.ok) { rt.notify(r?.error || "Could not save", "error"); return; }
      setSaved(true);
      await rt.refreshVoices(true);
      rt.notify("Voice saved and added to your voice list", "success");
    } finally { setSaving(false); }
  };

  const downloadSample = (i: number) => {
    const pv = previews?.[i];
    if (!pv) return;
    void downloadBase64Audio(pv.audio_base_64, `voice-candidate-${i + 1}.mp3`);
  };

  const copyPreview = () => {
    void navigator.clipboard?.writeText(previewText).then(
      () => rt.notify("Preview text copied", "success"),
      () => rt.notify("Copy failed", "error"),
    );
  };

  return (
    <div className="cv-card">
      <div className="cv-section">
        <h2>Design a voice with a prompt</h2>
        <p className="cv-sub">Describe the voice you imagine and get 3 candidates at once.</p>
        <div className="cv-design-layout">
          <div className="cv-design-main">
            <div className="cv-field full">
              <div className="cv-field-head"><span>Prompt <b>*</b></span><span className="cv-count">{prompt.length} / 20–1000</span></div>
              <textarea className="cv-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={5} placeholder="Describe age, gender, accent, tone, pace and timbre." />
              <div className="cv-best"><b>Best practice:</b>{BEST_PRACTICE}</div>
            </div>
            <div className="cv-field full">
              <div className="cv-field-head">
                <span>Preview text <b>*</b> <span className="cv-count-inline">100–1000 Characters</span></span>
                <button className="cv-btn sm" onClick={() => {
                  setPreviewText(DEFAULT_PREVIEW_TEXT);
                  if (previewRef.current) previewRef.current.innerHTML = renderToneHtml(DEFAULT_PREVIEW_TEXT);
                }}>Generate preview text</button>
              </div>
              <div className="cv-preview-edit" ref={previewRef} contentEditable suppressContentEditableWarning
                   onInput={onPreviewInput} />
              <div className="cv-count right">{chars} / 100–1000 Characters</div>
            </div>
          </div>
          <aside className="cv-design-side">
            <div className="cv-settings">
              <div className="cv-settings-head"><img src={`${A}/cv-gear.svg`} width={16} height={18} alt="" /> Settings</div>
              <div className="cv-settings-row"><span>Guidance</span><span className="cv-hint">{guidLabel}</span></div>
              <input className="cv-range" type="range" min={0} max={100} value={guidance}
                     onChange={(e) => setGuidance(Number(e.target.value))} />
              <div className="cv-range-labels"><span>More freedom</span><span>Closer to prompt</span></div>
              <div className="cv-hint tiny">Lower values give more freedom; higher values follow the prompt more closely.</div>
            </div>

            <div className="cv-flow-tip">
              <b>From an idea to your own voice</b>
              <span>01&nbsp; Describe the voice and preview text</span>
              <span>02&nbsp; Preview 3 candidates and pick one</span>
              <span>03&nbsp; Name and save to the voice list</span>
            </div>
          </aside>
        </div>

        <div className="cv-cost-bar">
          <span className="cv-hint">This will use <b className="cv-cost-num">{chars}</b> Character quota · 3 candidates cost only one charge</span>
          <button className="cv-btn primary" disabled={!canGen} onClick={() => void doGenerate()}>
            {busy ? "◌  Generating…" : "Generate voice"}
          </button>
        </div>
        {busy && <div className="cv-banner">◌  Generating 3 candidates… please wait, do not submit again.</div>}

        {previews && (
          <div className="cv-results">
            <div className="cv-results-head">
              <h2>Generation Result · Pick a voice</h2>
              <div className="cv-results-actions">
                <button className="cv-btn sm" onClick={copyPreview}>Copy preview text</button>
                <button className="cv-btn sm" disabled={!canGen} onClick={() => void doGenerate()}>Regenerate</button>
              </div>
            </div>
            <p className="cv-sub">Pick a voice after previewing, then name and save it (uses one voice slot). Regenerating will use another {chars} characters.</p>
            <div className="cv-cands">
              {previews.map((pv, i) => (
                <div className={`cv-cand ${picked === i ? "sel" : ""}`} key={i} onClick={() => setPicked(i)}>
                  <div className="cv-cand-head">
                    <span className="cv-cand-title">Voice {i + 1}</span>
                    <button className="cv-cand-dl" title="Download preview sample" onClick={(e) => { e.stopPropagation(); downloadSample(i); }}>
                      <img src={`${A}/9389d.svg`} width={16} height={16} alt="" />
                    </button>
                  </div>
                  <audio controls src={`data:${pv.media_type || "audio/mpeg"};base64,${pv.audio_base_64}`} onClick={(e) => e.stopPropagation()} />
                  <div className="cv-cand-txt"><b>Preview text</b><div>{renderToneText(previewText)}</div></div>
                  <button className={`cv-btn ${picked === i ? "primary" : ""}`} onClick={(e) => { e.stopPropagation(); setPicked(i); }}>
                    {picked === i ? "✓ Selected" : "Choose this voice"}
                  </button>
                </div>
              ))}
            </div>
            {picked === null && <p className="cv-hint center">Preview the three candidates, then pick one to name and save.</p>}

            {picked !== null && (
              <div className="cv-save-area">
                <h3>Save voice</h3>
                <p className="cv-sub">Voice {picked + 1} selected · saving adds it to the Workbench voice list</p>
                <div className="cv-form-grid">
                  <label className="cv-field"><span>Voice name <b>*</b></span><input value={savedName} onChange={(e) => setSavedName(e.target.value)} placeholder="e.g. Evil Ogre - villain" /></label>
                  <label className="cv-field"><span>Description</span><input value={prompt} readOnly /></label>
                </div>
                <p className="cv-hint tiny">Uses 1 voice slot</p>
                <button className="cv-btn primary" disabled={!savedName.trim() || saving} onClick={() => void doSave()}>
                  {saving ? "◌  Saving…" : "Save voice"}
                </button>
                {saved && (
                  <div className="cv-saved"><span className="cv-ok-mark">✓</span> Saved {savedName} · added to the voice list; the latest preview is kept
                    <button className="cv-btn sm" onClick={() => { setSaved(false); setPreviews(null); setPicked(null); setSavedName(""); }}>Design another</button>
                  </div>
                )}
                <p className="cv-hint tiny">Save failed: your selected voice and form are kept, so you can retry.</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
