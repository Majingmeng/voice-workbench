import { useEffect, useMemo, useRef, useState } from "react";
import { useRuntime } from "./runtime";
import { call } from "./api";
import CreateVoicePage from "./CreateVoicePage";
import SpeakerRecognitionModal, { type SpeakerRecognitionMode } from "./SpeakerRecognitionModal";
import {
  Onboarding,
  UpdateNotice,
  hasSeenOnboarding,
  markOnboardingSeen,
  hasDeferredOnboarding,
  markOnboardingDeferred,
} from "./Onboarding";
import {
  type ScriptLine,
  type Caret,
  cleanInlineText,
  normalizeScriptText,
  escapeRe,
  insertRole as insertRoleModel,
  removeRole,
  splitEnter,
  mergeBackspace,
  pasteLines,
  insertLinesAtCaret,
  removeAllTones,
  linesToText,
  countChars,
  textToLines,
  normalizeForSend,
  createModelHistory,
  readModel,
  renderModel,
  roleTone,
  caretOffsetIn,
  setCaret,
} from "./scriptModel";

const A = "/assets";
const icons = {
  wave: `${A}/39a27.svg`,
  search: `${A}/7cd4e.svg`,
  gear: `${A}/2f45f.svg`,
  edit: `${A}/dfd3f.svg`,
  clock: `${A}/d3972.svg`,
  sliders: `${A}/8c685.svg`,
  shield: `${A}/27964.svg`,
  logout: `${A}/db238.svg`,
  upload: `${A}/5d4be.svg`,
  voice: `${A}/voice-nav.svg`,
  download: `${A}/9389d.svg`,
  spark: `${A}/f9c53.svg`,
  play: `${A}/f72a3.svg`,
  playPurple: `${A}/7e1a4.svg`,
  playDark: `${A}/728be.svg`,
  folder: `${A}/e8079.svg`,
  link: `${A}/ae27e.svg`,
  eye: `${A}/06af0.svg`,
};

type Page = "studio" | "history" | "connections" | "voice-lab" | "admin" | "login";
type Overlay = "roles" | "password" | "theme" | "ai" | "voices" | "tags" | null;
type RoleConfig = { id: string; name: string; voice: string; used: boolean };
type AiTagMode = "ai" | "local";

/** 由 ScriptEditor 注册，生成/导出前调用：规范化编辑器并返回最终文本 */
let normalizeEditorNow: (() => string) | null = null;

const voiceOptions = [
  { name: "Rachel", meta: "自然 · narration", id: "21m00Tcm4TlvDq8ikWAM" },
  { name: "Adam", meta: "深沉 · male", id: "pNInz6obpgDQGcFmaJgB" },
  { name: "Domi", meta: "温和 · female", id: "AZnzlk1XvdvUeBnXmlld" },
  { name: "Antoni", meta: "清晰 · male", id: "ErXwobaYiN019PkySvjV" },
  { name: "Bella", meta: "柔和 · female", id: "EXAVITQu4vr4xnSDxMaL" },
  { name: "Josh", meta: "沉稳 · male", id: "TxGEqnHWrfWFTfGW9XjX" },
  { name: "Elli", meta: "年轻 · clear", id: "MF3mGyEYCl7XYWbV9V6O" },
  { name: "Arnold", meta: "叙事 · mature", id: "VR6AewLTigWG4xSOukaG" },
];

function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  return <img className="icon" src={icons[name]} width={size} height={size} alt="" />;
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        <Icon name="wave" size={22} />
      </span>
      <span>
        <strong>配音工作台</strong>
        <small>Eleven v4 · 团队版</small>
      </span>
    </div>
  );
}

function Header({
  onOverlay,
  onTour,
}: {
  onOverlay: (value: Overlay) => void;
  onTour: () => void;
}) {
  const rt = useRuntime();
  return (
    <header className="header">
      <Brand />
      <div className="header-actions">
        <button className="soft tour-entry" onClick={onTour} title="看一遍说话人识别怎么用">
          <b>?</b>
          <span>新功能演示</span>
        </button>
        <button className="soft" onClick={() => onOverlay("password")}>
          改密码
        </button>
        <button className="soft" onClick={() => onOverlay("theme")}>
          外观
        </button>
        <span className="user">
          <i />
          {rt.user?.display_name || rt.user?.username || (rt.isHttp ? "未登录" : "本地工作台")}
          {rt.isAdmin ? "（管理员）" : ""}
        </span>
      </div>
    </header>
  );
}

function Sidebar({ page, setPage }: { page: Page; setPage: (page: Page) => void }) {
  const rt = useRuntime();
  const links: { page: Page; label: string; icon: keyof typeof icons }[] = [
    { page: "studio", label: "配音", icon: "edit" },
    { page: "history", label: "历史", icon: "clock" },
    // 连接页含 API Key / LLM / 输出目录等配置：网页模式下仅管理员可见，桌面本地版保留
    ...(rt.isHttp && !rt.isAdmin
      ? []
      : [{ page: "connections" as Page, label: "连接", icon: "sliders" as const }]),
    // 创建音色：管理员 + 白名单可见（Figma 17-28 稿）
    ...(rt.canCreateVoice
      ? [{ page: "voice-lab" as Page, label: "创建音色", icon: "voice" as const }]
      : []),
  ];
  return (
    <nav className="sidebar" aria-label="主导航">
      <div className="side-main">
        {links.map((item) => (
          <button
            className={page === item.page ? "active" : ""}
            onClick={() => setPage(item.page)}
            key={item.page}
          >
            {page === "history" && item.page === "history" ? (
              <img className="icon" src="/assets/390d4.svg" width={23} height={23} alt="" />
            ) : page === "connections" && item.page === "connections" ? (
              <img className="icon" src="/assets/77fca.svg" width={23} height={23} alt="" />
            ) : page === "admin" && item.page === "connections" ? (
              <img className="icon" src="/assets/f0381.svg" width={23} height={23} alt="" />
            ) : (page === "history" || page === "connections" || page === "admin") &&
              item.page === "studio" ? (
              <img className="icon" src="/assets/1fe85.svg" width={23} height={23} alt="" />
            ) : (
              <Icon name={item.icon} size={23} />
            )}
            <span>{item.label}</span>
          </button>
        ))}
      </div>
      {rt.isAdmin && (
        <button className={page === "admin" ? "active" : ""} onClick={() => setPage("admin")}>
          {page === "admin" ? (
            <img className="icon" src="/assets/c37d3.svg" width={20} height={20} alt="" />
          ) : (
            <Icon name="shield" />
          )}
          <span>管理</span>
        </button>
      )}
      <button
        onClick={() => {
          if (!rt.isHttp) {
            rt.notify("本地版无需登录，直接关窗口即可退出");
            return;
          }
          if (rt.loggedIn) rt.logout();
          else setPage("login");
        }}
      >
        {page === "admin" ? (
          <img className="icon" src="/assets/a43b7.svg" width={20} height={20} alt="" />
        ) : (
          <Icon name="logout" />
        )}
        <span>{rt.isHttp && rt.loggedIn ? "退出" : "登录"}</span>
      </button>
    </nav>
  );
}

function ScriptEditor({
  onOverlay,
  paramsOpen,
  onToggleParams,
  registerToneInserter,
  registerTagActions,
  availableRoles,
}: {
  onOverlay: (value: Overlay) => void;
  paramsOpen: boolean;
  onToggleParams: () => void;
  registerToneInserter: (inserter: (tone: string) => void) => void;
  registerTagActions: (actions: {
    apply: (mode: AiTagMode) => Promise<boolean>;
    removeAll: () => boolean;
    undo: () => boolean;
  }) => void;
  availableRoles: string[];
}) {
  /* A 方案：脚本 = {role, text}[] 纯数据模型，是唯一真相源。
     每个视觉行一个独立 contenteditable（.line-text），原生打字只在该行内发生，
     永远改不了行数；插入/删除/粘贴/回车/退格这些结构操作全部在数组上做，
     再按数组重建 DOM。行号 = 数组下标，处处一致，从结构上杜绝跑行/顶字/错位。 */
  const rt = useRuntime();
  const editorRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const modelRef = useRef<ScriptLine[]>([{ role: null, text: "" }]);
  const caretRef = useRef<Caret>({ line: 0, offset: 0 });
  const historyRef = useRef<ReturnType<typeof createModelHistory> | null>(null);
  if (!historyRef.current) historyRef.current = createModelHistory();
  const previousEnhancementRef = useRef<ScriptLine[] | null>(null);

  const [characterCount, setCharacterCount] = useState(0);
  const [rolesExpanded, setRolesExpanded] = useState(false);
  const allRoleNames = availableRoles;
  const rolesRef = useRef(allRoleNames);
  rolesRef.current = allRoleNames;
  const setScriptRef = useRef(rt.setScript);
  setScriptRef.current = rt.setScript;

  // 「+ 新建角色」快捷浮层（Figma 276:4 规格）
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickVoice, setQuickVoice] = useState("");
  const [pendingImportText, setPendingImportText] = useState<{ text: string; fileName: string } | null>(null);
  const [speakerRecognize, setSpeakerRecognize] = useState<{
    mode: SpeakerRecognitionMode;
    initialText: string;
    fileName?: string;
    savedCaret?: Caret;
  } | null>(null);
  const [speakerFeedback, setSpeakerFeedback] = useState<{ mode: SpeakerRecognitionMode; count: number } | null>(null);
  const voiceLabel = (voice: { name: string; labels?: Record<string, string>; category?: string }) =>
    `${voice.name} · ${voice.labels?.accent || voice.category || "默认"}`;
  const openQuickCreate = () => {
    setQuickName(`角色${String(rt.roles.length + 1).padStart(2, "0")}`);
    const fallback = rt.voices.find((v) => v.name === "Rachel") || rt.voices[0];
    setQuickVoice(fallback ? voiceLabel(fallback) : "");
    setQuickCreateOpen(true);
  };
  const confirmQuickCreate = () => {
    const name = quickName.trim();
    if (!name) {
      rt.notify("先填角色名称");
      return;
    }
    if (rt.roles.some((role) => role.name === name)) {
      rt.notify(`已有同名角色 ${name}`);
      return;
    }
    rt.setRoles((current) => [
      ...current,
      {
        id: `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        name,
        voice: quickVoice || "未设置",
        used: false,
      },
    ]);
    rt.notify(`已创建角色 ${name}`);
    setQuickCreateOpen(false);
  };

  const invalidateEnhancementUndo = () => {
    previousEnhancementRef.current = null;
  };
  const updateCount = () => {
    setCharacterCount(countChars(modelRef.current));
    setScriptRef.current(linesToText(modelRef.current));
  };

  // 光标位置始终以「数组下标 + 行内字符偏移」记录，不缓存 DOM Range（重建后必失效）
  const saveCaret = () => {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel?.rangeCount) return;
    const range = sel.getRangeAt(0);
    const container = range.startContainer;
    const body = (
      container.nodeType === Node.TEXT_NODE
        ? container.parentElement
        : (container as Element)
    )?.closest?.(".line-text") as HTMLElement | null;
    if (!body || !editor.contains(body)) return;
    const row = body.parentElement as HTMLElement | null;
    if (!row) return;
    const line = Array.from(editor.children).indexOf(row);
    if (line < 0) return;
    caretRef.current = { line, offset: caretOffsetIn(body, container, range.startOffset) };
  };
  const getCaret = (): Caret => {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (editor && sel?.rangeCount && editor.contains(sel.getRangeAt(0).startContainer)) saveCaret();
    return caretRef.current;
  };

  const paint = (caret?: Caret) => {
    const editor = editorRef.current;
    if (!editor) return;
    renderModel(editor, modelRef.current, allRoleNames);
    const target = caret ?? {
      line: Math.max(0, modelRef.current.length - 1),
      offset: modelRef.current[modelRef.current.length - 1]?.text.length ?? 0,
    };
    if (setCaret(editor, target.line, target.offset)) saveCaret();
    updateCount();
  };
  const applyModel = (next: ScriptLine[], caret?: Caret) => {
    modelRef.current = next;
    paint(caret);
  };
  const commit = (next: ScriptLine[], caret?: Caret, force = true) => {
    applyModel(next, caret);
    historyRef.current?.record(next, force);
    invalidateEnhancementUndo();
  };

  // 输入时只把 DOM 文本读回模型，绝不重建整篇（保住中文输入法和光标）
  const handleInput = () => {
    setSpeakerFeedback(null);
    const editor = editorRef.current;
    if (!editor) return;
    wrapTypedTone();
    modelRef.current = readModel(editor);
    historyRef.current?.record(modelRef.current, false);
    invalidateEnhancementUndo();
    updateCount();
    saveCaret();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl) {
      const key = event.key.toLowerCase();
      if (key === "z" || key === "y") {
        event.preventDefault();
        event.stopPropagation();
        const isRedo = key === "y" || (key === "z" && event.shiftKey);
        const next = isRedo ? historyRef.current?.forward() : historyRef.current?.back();
        if (!next) {
          rt.notify(isRedo ? "没有可重做的操作" : "没有可撤销的操作", "info");
          return;
        }
        applyModel(next);
        invalidateEnhancementUndo();
        return;
      }
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const c = getCaret();
      const result = splitEnter(modelRef.current, c.line, c.offset);
      commit(result.lines, result.caret);
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      const editor = editorRef.current;
      const sel = window.getSelection();
      // 选中了一段文字（非折叠选区）时，删除交给浏览器原生处理，onInput 会读回模型。
      // 不能误当成「光标停在行首」去合并上一行——否则选中的整行文字会被粘到上一行末尾，
      // 看起来像「删不掉」（实际是 mergeBackspace + preventDefault 拦掉了原生删除）。
      if (sel && !sel.isCollapsed) return;
      if (editor && sel?.rangeCount) {
        const range = sel.getRangeAt(0);
        const node = range.startContainer;
        const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element);
        const token = el?.closest?.(".speaker-token") as HTMLElement | null;
        if (token && editor.contains(token)) {
          const row = token.parentElement as HTMLElement | null;
          const line = row ? Array.from(editor.children).indexOf(row) : -1;
          if (line >= 0) {
            event.preventDefault();
            commit(removeRole(modelRef.current, line), { line, offset: 0 });
            return;
          }
        }
      }
      if (event.key === "Backspace") {
        const c = getCaret();
        if (c.offset === 0) {
          const result = mergeBackspace(modelRef.current, c.line, c.offset);
          if (result.changed) {
            event.preventDefault();
            commit(result.lines, result.caret);
          }
        }
      }
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const editor = editorRef.current;
    const raw = event.clipboardData.getData("text/plain");
    if (!editor || !raw) {
      if (editor && !raw) rt.notify("脚本编辑器只接受文字，图片无法粘贴", "info");
      return;
    }
    const pasted = textToLines(raw, allRoleNames);
    if (!pasted.length) return;
    const c = getCaret();
    const result = pasteLines(modelRef.current, c.line, c.offset, pasted);
    commit(result.lines, result.caret);
  };

  const insertRoleAtCaret = (role: string) => {
    const c = getCaret();
    const result = insertRoleModel(modelRef.current, c.line, c.offset, role);
    commit(result.lines, result.caret);
  };

  // 打字时把刚闭合的 [语气] 就地套成绿色胶囊（只改 DOM，不动行数、不动模型文本）
  const wrapTypedTone = () => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection?.rangeCount || !selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.startContainer) || range.startContainer.nodeType !== Node.TEXT_NODE)
      return;
    const node = range.startContainer as Text;
    if ((node.parentElement as Element | null)?.closest?.(".tone-token")) return;
    const text = node.textContent ?? "";
    const offset = range.startOffset;
    if (offset === 0) return;
    const before = text[offset - 1];
    const after = text[offset];
    const typedClose = before === "]" || before === "］";
    const insideClose = !typedClose && (after === "]" || after === "］");
    if (!typedClose && !insideClose) return;
    const closeIdx = typedClose ? offset - 1 : offset;
    const closing = text[closeIdx];
    const openChars = closing === "]" ? ["[", "［"] : ["［", "["];
    let open = -1;
    for (let i = closeIdx - 1; i >= 0; i -= 1) {
      const ch = text[i];
      if (openChars.includes(ch)) {
        open = i;
        break;
      }
      if (ch === "]" || ch === "［") return;
    }
    if (open < 0) return;
    const inner = text.slice(open + 1, closeIdx);
    if (!inner.trim() || inner.length > 48) return;
    const tone = document.createElement("span");
    tone.className = "tone-token";
    tone.textContent = `[${inner}]`;
    const replaceRange = document.createRange();
    replaceRange.setStart(node, open);
    replaceRange.setEnd(node, closeIdx + 1);
    replaceRange.deleteContents();
    if (insideClose) {
      replaceRange.insertNode(tone);
    } else {
      const spacer = document.createTextNode(" ");
      const frag = document.createDocumentFragment();
      frag.append(tone, spacer);
      replaceRange.insertNode(frag);
    }
    const caret = document.createRange();
    if (insideClose) caret.setStart(tone.firstChild as Text, inner.length + 1);
    else caret.setStartAfter(tone.nextSibling ?? tone);
    caret.collapse(true);
    selection.removeAllRanges();
    selection.addRange(caret);
    saveCaret();
  };

  const insertTone = (tone: string) => {
    const c = getCaret();
    const result = pasteLines(modelRef.current, c.line, c.offset, [{ role: null, text: `[${tone}]` }]);
    commit(result.lines, result.caret);
  };
  registerToneInserter(insertTone);

  registerTagActions({
    apply: async (mode) => {
      const textBefore = normalizeForSend(modelRef.current, allRoleNames);
      if (!textBefore.trim()) {
        rt.notify("脚本是空的，先输入内容再生成标签");
        return false;
      }
      previousEnhancementRef.current = modelRef.current.map((l) => ({ ...l }));
      rt.notify(mode === "ai" ? "正在用 AI 生成语气标签…" : "正在按本地规则生成标签…");
      const r = await rt.enhance({ mode, text: textBefore });
      if (!r?.ok) {
        previousEnhancementRef.current = null;
        rt.notify(r?.error || "标签增强失败");
        return false;
      }
      const next = textToLines(String(r.text || ""), allRoleNames);
      applyModel(next);
      historyRef.current?.record(next, true);
      if (linesToText(next) === textBefore) {
        previousEnhancementRef.current = null;
        rt.notify(
          mode === "local"
            ? "本地规则没找到适合加标签的位置（它只认叹气/低语/停顿这类明确词），试试「AI 标签」或手动打 [xxx]"
            : "AI 没有加任何标签，原文已还原",
          "info",
        );
      } else {
        rt.notify(`已用${mode === "ai" ? "AI" : "本地"}方式写入语气标签，点「撤销上次增强」可还原`);
      }
      return true;
    },
    removeAll: () => {
      const next = removeAllTones(modelRef.current);
      if (JSON.stringify(next) === JSON.stringify(modelRef.current)) return false;
      previousEnhancementRef.current = modelRef.current.map((l) => ({ ...l }));
      applyModel(next);
      historyRef.current?.record(next, true);
      return true;
    },
    undo: () => {
      const previous = previousEnhancementRef.current;
      if (!previous) return false;
      previousEnhancementRef.current = null;
      applyModel(previous);
      historyRef.current?.record(previous, true);
      return true;
    },
  });

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const initial: ScriptLine[] = [{ role: null, text: "" }];
    modelRef.current = initial;
    renderModel(editor, initial, allRoleNames);
    historyRef.current?.init(initial);
    updateCount();
  }, []);

  useEffect(() => {
    const normalizer = () => normalizeForSend(modelRef.current, rolesRef.current);
    normalizeEditorNow = normalizer;
    return () => {
      if (normalizeEditorNow === normalizer) normalizeEditorNow = null;
    };
  }, []);

  // 角色从角色表删除后，模型里对应行的角色字段清空（不是去 DOM 上摘胶囊）
  useEffect(() => {
    const valid = new Set(availableRoles);
    let changed = false;
    const next = modelRef.current.map((line) => {
      if (line.role && !valid.has(line.role)) {
        changed = true;
        return { ...line, role: null };
      }
      return line;
    });
    if (changed) {
      applyModel(next);
      historyRef.current?.record(next, true);
    }
  }, [availableRoles]);

  const clearEditor = () => {
    const next: ScriptLine[] = [{ role: null, text: "" }];
    commit(next, { line: 0, offset: 0 });
  };
  const importDirectly = (text: string) => {
    const lines = textToLines(text, allRoleNames);
    const next = lines.length ? lines : [{ role: null, text: "" }];
    commit(next, { line: 0, offset: 0 });
    rt.notify("脚本已导入");
  };
  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const editorEmpty = !modelRef.current.some((line) => line.role || line.text.trim());
    if (editorEmpty) setPendingImportText({ text, fileName: file.name });
    else importDirectly(text);
    event.target.value = "";
  };
  const openSpeakerRecognition = (mode: SpeakerRecognitionMode, initialText = "") => {
    const savedCaret = mode === "insert" ? getCaret() : undefined;
    setSpeakerRecognize({ mode, initialText, savedCaret });
  };
  const applySpeakerRecognition = (lines: ScriptLine[], newRoles: RoleConfig[], updatedRoles: RoleConfig[] = []) => {
    if (!speakerRecognize) return;
    if (newRoles.length || updatedRoles.length) {
      const updatedById = new Map(updatedRoles.map((role) => [role.id, role]));
      rt.setRoles((current) => [
        ...current.map((role) => {
          const updated = updatedById.get(role.id);
          return updated ? { ...role, voice: updated.voice } : role;
        }),
        ...newRoles.filter(
          (role) => !current.some((existing) => existing.name === role.name),
        ),
      ]);
    }
    if (speakerRecognize.mode === "import") {
      const next = lines.length ? lines : [{ role: null, text: "" }];
      commit(next, { line: 0, offset: 0 });
      rt.notify("说话人识别结果已导入");
    } else {
      const caret = speakerRecognize.savedCaret || caretRef.current;
      const result = insertLinesAtCaret(modelRef.current, caret.line, caret.offset, lines);
      commit(result.lines, result.caret);
      rt.notify("说话人识别结果已插入到原光标处");
    }
    setSpeakerFeedback({ mode: speakerRecognize.mode, count: lines.length });
    setSpeakerRecognize(null);
  };
  const undoSpeakerRecognition = () => {
    const previous = historyRef.current?.back();
    if (!previous) {
      rt.notify("没有可撤销的说话人识别操作", "info");
      return;
    }
    applyModel(previous);
    setSpeakerFeedback(null);
  };
  const handleExport = async () => {
    const text = normalizeEditorNow?.() ?? linesToText(modelRef.current);
    if (!text) {
      rt.notify("脚本是空的");
      return;
    }
    const r = await call("export_text", text);
    if (r?.ok) {
      rt.notify("脚本已导出到输出文件夹");
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "配音脚本.txt";
    a.click();
    URL.revokeObjectURL(url);
    rt.notify("已用浏览器下载导出脚本");
  };

  return (
    <section className="card script-card" data-tour="script-editor">
      <div className="card-title">
        <h2>配音脚本</h2>
        <button className="manage-roles" data-tour="manage-roles" onClick={() => onOverlay("roles")}>
          <img src="/assets-cut/gear.svg" width={16} height={16} alt="" />
          管理角色
          <span className="manage-count">{allRoleNames.length}</span>
        </button>
        <span className="grow" />
        <small>{characterCount} 字符</small>
        <button className="ghost compact" onClick={clearEditor}>
          清空
        </button>
        <input ref={fileRef} type="file" accept=".txt,.md,.text" hidden onChange={handleImport} />
        <button className="ghost compact speaker-recognition-entry" type="button" data-tour="speaker-entry" title="先放置光标，再点击插入识别文本" onClick={() => openSpeakerRecognition("insert")}>
          <span>＋</span> 插入识别文本
        </button>
        <button className="ghost compact" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" size={17} />
          导入
        </button>
        <button className="ghost compact" onClick={handleExport}>
          <Icon name="download" size={17} />
          导出
        </button>
        {!paramsOpen && (
          <button className="ghost compact params-toggle" onClick={onToggleParams}>
            参数 ›
          </button>
        )}
      </div>
      <div className={rolesExpanded ? "editor-tools expanded" : "editor-tools"}>
        <span>插入角色</span>
        <div className="quick-role-buttons">
          <button className="quick-create-role" type="button" data-tour="create-role" onClick={openQuickCreate}>
            <b>+</b>新建角色
          </button>
          {allRoleNames.map((role) => (
            <span className="role-chip" key={role}>
              <button
                className="pill role-chip-name"
                style={roleTone(role)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insertRoleAtCaret(role)}
                type="button"
              >
                {role}
              </button>
              <button
                className="role-chip-remove"
                type="button"
                title={`删除角色 ${role}`}
                aria-label={`删除角色 ${role}`}
                onClick={() => {
                  if (rt.roles.length <= 1) {
                    rt.notify("至少保留一个角色，删光了就没有音色可用来生成了");
                    return;
                  }
                  rt.setRoles((current) => current.filter((item) => item.name !== role));
                  rt.notify(`已删除角色 ${role}`);
                }}
              >
                <img src="/assets-cut/x-circle.svg" width={15} height={15} alt="" />
              </button>
            </span>
          ))}
        </div>
        <button
          className="role-expand-icon"
          type="button"
          aria-expanded={rolesExpanded}
          title={rolesExpanded ? "收起角色" : `展开全部 ${allRoleNames.length} 个角色`}
          onClick={() => setRolesExpanded((value) => !value)}
        >
          <img
            src={rolesExpanded ? "/assets-cut/chevrons-up.svg" : "/assets-cut/chevrons-down.svg"}
            width={32}
            height={32}
            alt=""
          />
        </button>
        <span className="tools-hint">光标处插入 · 自动换行</span>
      </div>
      {pendingImportText !== null && (
        <Modal title="导入的文件需要识别说话人吗？" close={() => setPendingImportText(null)} variant="import-choice">
          <div className="quick-create-body">
            <p className="quick-create-hint">文件已读取。要先识别说话人，还是按原方式直接导入？</p>
            <div className="import-choice-actions">
              <button type="button" onClick={() => setPendingImportText(null)}>取消</button>
              <button
                type="button"
                onClick={() => {
                  const pending = pendingImportText;
                  setPendingImportText(null);
                  importDirectly(pending.text);
                }}
              >
                直接导入
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const pending = pendingImportText;
                  setPendingImportText(null);
                  setSpeakerRecognize({ mode: "import", initialText: pending.text, fileName: pending.fileName });
                }}
              >
                识别说话人
              </button>
            </div>
          </div>
        </Modal>
      )}
      {speakerRecognize && (
        <SpeakerRecognitionModal
          mode={speakerRecognize.mode}
          initialText={speakerRecognize.initialText}
          fileName={speakerRecognize.fileName}
          savedCaret={speakerRecognize.savedCaret}
          roles={rt.roles}
          voices={rt.voices}
          onClose={() => setSpeakerRecognize(null)}
          onApply={applySpeakerRecognition}
        />
      )}
      {quickCreateOpen && (
        <Modal title="新建角色" close={() => setQuickCreateOpen(false)} variant="quick-create">
          <div className="quick-create-body">
            <label htmlFor="quick-role-name">角色名称</label>
            <input
              id="quick-role-name"
              value={quickName}
              onChange={(event) => setQuickName(event.target.value)}
            />
            <label htmlFor="quick-role-voice">角色音色</label>
            <select
              id="quick-role-voice"
              value={quickVoice}
              onChange={(event) => setQuickVoice(event.target.value)}
            >
              {rt.voices.map((voice) => {
                const label = voiceLabel(voice);
                return (
                  <option key={voice.voice_id} value={label}>
                    {label}
                  </option>
                );
              })}
            </select>
            <p className="quick-create-hint">使用默认名称和音色，快速创建角色。</p>
            <button className="quick-create-confirm" type="button" onClick={confirmQuickCreate}>
              确认新增
            </button>
          </div>
        </Modal>
      )}
      <div
        className="script-editor"
        contentEditable
        suppressContentEditableWarning
        ref={editorRef}
        onPaste={handlePaste}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          rt.notify("脚本编辑器只接受文字，不能拖入文件", "info");
        }}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onKeyUp={saveCaret}
        onMouseUp={saveCaret}
        spellCheck={false}
      />
      {speakerFeedback && (
        <div className="speaker-recognition-feedback">
          <span>
            {speakerFeedback.mode === "import"
              ? `已导入 ${speakerFeedback.count} 个文本块`
              : "已插入到保存的光标处，原有文本保持不变"}
          </span>
          <button type="button" onClick={undoSpeakerRecognition}>撤销</button>
        </div>
      )}
    </section>
  );
}

function estimateAudioSeconds(file: any, outputFormat: string) {
  const fmt = String(outputFormat || "");
  let bitrate = 128000;
  if (fmt.startsWith("pcm_")) bitrate = 44100 * 16;
  else if (fmt.startsWith("ulaw_") || fmt.startsWith("alaw_")) bitrate = 8000 * 8;
  else {
    const m = fmt.match(/_(\d{2,3})$/);
    if (m) bitrate = Number(m[1]) * 1000;
  }
  const size = Number(file?.size || 0);
  return size > 0 ? (size * 8) / bitrate : 0;
}

function formatAudioTime(seconds: number) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(
    Math.floor(safe % 60),
  ).padStart(2, "0")}`;
}

function ResultCard() {
  const rt = useRuntime();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progressSeconds, setProgressSeconds] = useState(0);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [volume, setVolume] = useState(1);
  /* 多段时 seg=0 表示整篇，1..N 表示第几段；合并失败时默认第 1 段 */
  const [seg, setSeg] = useState(0);
  const merged = rt.result?.merged_file as any;
  const hasMerged = !!merged && !merged.error && !!merged.url;
  const files: any[] = rt.result?.files || [];
  const multi = files.length > 1;
  const activeSeg = multi && !hasMerged && seg === 0 ? 1 : seg;
  const file = multi
    ? (activeSeg === 0 ? merged : files[activeSeg - 1])
    : (files[0] || (hasMerged ? merged : undefined));
  const src = file ? rt.urlOf(file) : "";
  const outputFormat = String(rt.result?.output_format || "");
  const fallbackSeconds = estimateAudioSeconds(file, outputFormat);
  const mergedSeconds = estimateAudioSeconds(merged, outputFormat);

  useEffect(() => {
    setSeg(hasMerged ? 0 : 1);
  }, [rt.result?.id, hasMerged]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !src) return;
    audio.src = src;
    audio.load();
    setProgressSeconds(0);
    setPlaying(false);
    setDurationSeconds(fallbackSeconds);
  }, [src, fallbackSeconds]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio || !src) return;
    if (audio.paused) {
      void audio.play().then(() => setPlaying(true)).catch(() => rt.notify("音频播放失败"));
    } else {
      audio.pause();
      setPlaying(false);
    }
  };

  const downloadLabel = multi
    ? activeSeg === 0
      ? "下载整篇"
      : `下载第 ${activeSeg} 段`
    : "下载音频";

  return (
    <section className={`card result-card${multi ? " is-multi" : ""}${multi && !hasMerged ? " is-merge-failed" : ""}`}>
      <div className="result-heading">
        <strong>生成结果</strong>
        {multi ? (
          <span className="result-summary">
            {hasMerged ? `共 ${files.length} 段 · 已合成整篇` : `共 ${files.length} 段`}
          </span>
        ) : (
          <span className="result-filename">{file?.name || "尚无生成结果"}</span>
        )}
      </div>

      {multi && !hasMerged && (
        <div className="result-merge-warning">
          <b>!</b>
          <span>整篇合并失败，已保留 {files.length} 个分段文件，可逐段播放或下载。</span>
        </div>
      )}

      {multi && (
        <div className="result-segments" role="group" aria-label="音频分段">
          {hasMerged && (
            <button
              type="button"
              className={activeSeg === 0 ? "active" : ""}
              aria-pressed={activeSeg === 0}
              onClick={() => setSeg(0)}
            >
              <b>整篇</b>
              <span>{formatAudioTime(mergedSeconds)}</span>
            </button>
          )}
          {files.map((item, index) => (
            <button
              type="button"
              className={activeSeg === index + 1 ? "active" : ""}
              aria-pressed={activeSeg === index + 1}
              onClick={() => setSeg(index + 1)}
              key={`${item.name || "segment"}-${index + 1}`}
            >
              <b>第 {index + 1} 段</b>
              <span>{formatAudioTime(estimateAudioSeconds(item, outputFormat))}</span>
            </button>
          ))}
        </div>
      )}

      <audio
        ref={audioRef}
        onTimeUpdate={(event) => setProgressSeconds(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => {
          const a = event.currentTarget;
          if (Number.isFinite(a.duration) && a.duration > 0) {
            setDurationSeconds(a.duration);
            return;
          }
          a.currentTime = 1e7;
          const onSeeked = () => {
            a.removeEventListener("seeked", onSeeked);
            const d = a.duration;
            a.currentTime = 0;
            setDurationSeconds(Number.isFinite(d) && d > 0 ? d : fallbackSeconds);
          };
          a.addEventListener("seeked", onSeeked);
        }}
        onEnded={() => setPlaying(false)}
      />

      <div className="player">
        <button className="play" type="button" aria-label={playing ? "暂停音频" : "播放音频"} onClick={toggle}>
          {playing ? "Ⅱ" : "▷"}
        </button>
        <span className="player-time">{formatAudioTime(progressSeconds)} / {formatAudioTime(durationSeconds)}</span>
        <button
          className="player-track"
          type="button"
          aria-label="播放进度，点击跳转"
          onClick={(event) => {
            const audio = audioRef.current;
            if (!audio || !durationSeconds) return;
            const track = event.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (event.clientX - track.left) / track.width));
            audio.currentTime = ratio * durationSeconds;
            setProgressSeconds(audio.currentTime);
          }}
        >
          <b className="progress" style={{ width: `${durationSeconds ? Math.min(100, (progressSeconds / durationSeconds) * 100) : 0}%` }} />
        </button>
        <label className="volume-control">
          <span>音量</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            aria-label="音量"
            onChange={(event) => setVolume(Number(event.target.value))}
          />
        </label>
      </div>

      <button className="soft" onClick={() => file && rt.download(file)}>
        <Icon name="download" size={17} />
        {downloadLabel}
      </button>
      <button
        className="soft"
        onClick={async () => {
          const r = await call("open_output_folder");
          if (!r?.ok) rt.notify(r?.error || "打开输出文件夹失败");
        }}
      >
        <Icon name="folder" size={17} />
        打开输出文件夹
      </button>
    </section>
  );
}

function GenerateBar({
  onOverlay,
  aiTagMode,
  onApplyTags,
}: {
  onOverlay: (value: Overlay) => void;
  aiTagMode: AiTagMode;
  onApplyTags: (mode: AiTagMode) => Promise<boolean>;
}) {
  const rt = useRuntime();
  const [error, setError] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  const charCount = (rt.script || "").replace(/\s/g, "").length;
  const speakerCount = rt.roles.filter((role) => role.used).length;
  const model = (rt.cfg?.models || []).find((m: any) => m.id === rt.params.model_id);
  const q = rt.quota || {};
  const used = Number(q.used ?? q.character_count ?? 0);
  const limit = Number(q.limit ?? q.character_limit ?? 0);
  const quotaText = q.unlimited
    ? `${used.toLocaleString("zh-CN")} · 不限额`
    : `${used.toLocaleString("zh-CN")} / ${limit.toLocaleString("zh-CN")} 字符`;
  const pct = q.unlimited || !limit ? 0 : Math.min(100, (used / limit) * 100);
  return (
    <>
      {rt.result && <ResultCard />}
      {rt.busy && <div className="gen-status">正在生成音频，请稍候…</div>}
      {error && <div className="gen-status error">{error}</div>}
      <section className="generate-bar">
        <div>
          <strong>{model?.name || rt.params.model_id} · 速度 {Number(rt.params.voice_settings.speed).toFixed(2)}</strong>
          <small>{charCount} 字符 · {speakerCount} 个说话者</small>
        </div>
        <button onClick={() => onOverlay("tags")}>快捷标签</button>
        <div className={`ai-tag-split${tagBusy ? " busy" : ""}`}>
          <button
            className="cyan ai-tag-main"
            type="button"
            disabled={rt.busy || tagBusy}
            aria-busy={tagBusy}
            onClick={async () => {
              if (tagBusy) return;
              setError("");
              setTagBusy(true);
              try {
                await onApplyTags(aiTagMode);
              } finally {
                setTagBusy(false);
              }
            }}
          >
            {tagBusy ? <i className="ai-tag-spinner" /> : <Icon name="spark" size={18} />}
            {tagBusy
              ? aiTagMode === "local" ? "本地处理中…" : "AI 生成中…"
              : aiTagMode === "local" ? "本地标签" : "AI 标签"}
          </button>
          <button
            className="cyan ai-tag-menu"
            type="button"
            aria-label="选择标签生成类型"
            disabled={rt.busy || tagBusy}
            onClick={() => onOverlay("ai")}
          >
            ▾
          </button>
        </div>
        <button
          className="primary"
          data-tour="generate"
          disabled={rt.busy}
          onClick={async () => {
            setError("");
            // 生成前重读编辑器并兜底拆行，确保发出去的就是界面上看到的
            const cleanText = normalizeEditorNow?.();
            const r = await rt.generate(cleanText === undefined ? {} : { text: cleanText });
            if (!r?.ok) setError(r?.error || "生成失败");
          }}
        >
          <Icon name="wave" size={18} />
          {rt.busy ? "正在生成…" : "生成语音"}
        </button>
        <div className="usage">
          本月用量 <b>{quotaText}</b>
          <i><span style={{ width: `${pct}%` }} /></i>
        </div>
      </section>
    </>
  );
}

function ParamsPanel({ onCollapse }: { onCollapse: () => void }) {
  const rt = useRuntime();
  const p = rt.params;
  const vs = p.voice_settings;
  const [advancedOpen, setAdvancedOpen] = useState(true);
  const setVS = (patch: Partial<typeof vs>) =>
    rt.setParams((prev) => ({ ...prev, voice_settings: { ...prev.voice_settings, ...patch } }));
  const models: { id: string; name: string; desc?: string }[] =
    rt.cfg?.models?.length ? rt.cfg.models : [{ id: p.model_id, name: p.model_id, desc: "" }];
  const sliders = [
    { label: "稳定性", value: Math.round(vs.stability * 100), display: (v: number) => (v / 100).toFixed(2), set: (v: number) => setVS({ stability: v / 100 }) },
    { label: "相似度", value: Math.round(vs.similarity_boost * 100), display: (v: number) => (v / 100).toFixed(2), set: (v: number) => setVS({ similarity_boost: v / 100 }) },
    { label: "风格夸张", value: Math.round(vs.style * 100), display: (v: number) => (v / 100).toFixed(2), set: (v: number) => setVS({ style: v / 100 }) },
    { label: "速度", value: Math.round((vs.speed - 0.5) * 100), display: (v: number) => (0.5 + v / 100).toFixed(2), set: (v: number) => setVS({ speed: 0.5 + v / 100 }) },
  ];
  const resetParams = () =>
    rt.setParams((prev) => ({
      ...prev,
      voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 },
    }));
  return (
    <aside className="params card">
      <h3>
        生成参数
        <button className="params-collapse" type="button" aria-label="折叠生成参数" onClick={onCollapse}>›</button>
      </h3>
      <small>全局设置 · 不影响角色音色配置</small>
      <label className="model-field">
        模型
        <select value={p.model_id} onChange={(event) => rt.setParams((prev) => ({ ...prev, model_id: event.target.value }))}>
          {models.map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}
        </select>
        <em>{models.find((m) => m.id === p.model_id)?.desc || "生成模型"}</em>
      </label>
      {sliders.map((slider) => (
        <label className="param-slider" key={slider.label}>
          {slider.label}
          <output>{slider.display(slider.value)}</output>
          <span className="slider-control">
            <i className="slider-track"><b style={{ width: `${slider.value}%` }} /></i>
            <i className="slider-thumb" style={{ left: `calc(${slider.value}% - 6px)` }} />
            <input aria-label={slider.label} type="range" min="0" max="100" value={slider.value} onChange={(event) => slider.set(Number(event.target.value))} />
          </span>
        </label>
      ))}
      <div className="switch-row">
        <span>说话者增强</span>
        <button className={vs.use_speaker_boost ? "param-switch on" : "param-switch"} type="button" role="switch" aria-checked={vs.use_speaker_boost} onClick={() => setVS({ use_speaker_boost: !vs.use_speaker_boost })}><i /></button>
      </div>
      <div className="params-divider" />
      <button className="advanced-heading" type="button" onClick={() => setAdvancedOpen((value) => !value)}>
        高级选项 <span>{advancedOpen ? "⌃" : "⌄"}</span>
      </button>
      {advancedOpen && (
        <div className="advanced-grid">
          <label>语言代码<input placeholder="en（可留空）" value={p.language_code} onChange={(event) => rt.setParams((prev) => ({ ...prev, language_code: event.target.value }))} /></label>
          <label>文本规范化<select value={p.apply_text_normalization} onChange={(event) => rt.setParams((prev) => ({ ...prev, apply_text_normalization: event.target.value }))}><option value="auto">auto</option><option value="on">on</option><option value="off">off</option></select></label>
          <label>随机种子<input placeholder="留空随机" value={p.seed} onChange={(event) => rt.setParams((prev) => ({ ...prev, seed: event.target.value }))} /></label>
        </div>
      )}
      <button className="reset-params" type="button" onClick={resetParams}>恢复默认参数</button>
    </aside>
  );
}

function Studio({
  onOverlay,
  registerToneInserter,
  registerTagActions,
  onApplyTags,
  aiTagMode,
  availableRoles,
}: {
  onOverlay: (value: Overlay) => void;
  registerToneInserter: (inserter: (tone: string) => void) => void;
  registerTagActions: (actions: {
    apply: (mode: AiTagMode) => Promise<boolean>;
    removeAll: () => boolean;
    undo: () => boolean;
  }) => void;
  onApplyTags: (mode: AiTagMode) => Promise<boolean>;
  aiTagMode: AiTagMode;
  availableRoles: string[];
}) {
  const [params, setParams] = useState(() => window.innerWidth > 1100);
  return (
    <div className={params ? "studio-grid with-params" : "studio-grid"}>
      <div className="studio-main">
        <ScriptEditor
          onOverlay={onOverlay}
          paramsOpen={params}
          onToggleParams={() => setParams(!params)}
          registerToneInserter={registerToneInserter}
          registerTagActions={registerTagActions}
          availableRoles={availableRoles}
        />
        <GenerateBar onOverlay={onOverlay} aiTagMode={aiTagMode} onApplyTags={onApplyTags} />
      </div>
      {params && <ParamsPanel onCollapse={() => setParams(false)} />}
    </div>
  );
}

type HistoryRecord = {
  id: number;
  files?: any[];
  merged_file?: any;
  text: string;
  voice: string;
  model: string;
  duration: string;
  durationSeconds?: number;
  createdAt: string;
  characters: number;
  filename: string;
};

const historyRows: HistoryRecord[] = [
  {
    id: 1,
    text: "走廊里空无一人，她终于把那口气吐了出来。",
    voice: "Rachel",
    model: "Eleven v3",
    duration: "00:28",
    createdAt: "11-20 13:42",
    characters: 128,
    filename: "output_01.mp3",
  },
  {
    id: 2,
    text: "欢迎收听本期节目，今天我们聊聊声音与想象力。",
    voice: "Adam",
    model: "Eleven v3",
    duration: "00:18",
    createdAt: "11-20 13:35",
    characters: 96,
    filename: "output_02.mp3",
  },
  {
    id: 3,
    text: "城市醒来的时候，第一束光落在旧车站的钟楼上。",
    voice: "Domi",
    model: "Eleven v3",
    duration: "00:32",
    createdAt: "11-20 11:08",
    characters: 48,
    filename: "output_03.mp3",
  },
];

const waveformHeights = [
  8, 74, 19, 48, 17, 9, 19, 38, 48, 49, 67, 38, 63, 19, 33, 8, 25, 13, 60, 30, 71, 43, 56, 40, 27,
  14, 15, 40, 24, 70, 16, 77, 13, 56, 17, 17, 13, 35, 39, 52, 62, 46, 64, 27, 40, 10, 17, 9, 55, 22,
  73, 37, 63, 39, 35, 20, 11, 31,
];

function HistoryPage() {
  const rt = useRuntime();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  useEffect(() => {
    setRecords(
      rt.history.map((h, i) => {
        const mergedFile = (h as any).merged_file;
        const hasMerged = !!mergedFile && !mergedFile.error && !!mergedFile.url;
        const primaryFile = hasMerged ? mergedFile : h.files?.[0];
        const seconds = estimateAudioSeconds(primaryFile, h.output_format);
        return {
          id: Number(h.id) || i + 1,
          text: h.text || "",
          voice: h.voice_name || h.voice_id || "—",
          model: h.model_id || "",
          duration: formatAudioTime(seconds),
          durationSeconds: seconds,
          createdAt: (h.time || "").slice(5, 16),
          characters: h.total_chars || 0,
          filename: primaryFile?.name || "audio.mp3",
          files: h.files || [],
          merged_file: mergedFile,
        };
      }),
    );
  }, [rt.history]);
  const [query, setQuery] = useState("");
  const [voice, setVoice] = useState("all");
  const [selectedId, setSelectedId] = useState(historyRows[0].id);
  const [playingId, setPlayingId] = useState<number | null>(null);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const [durations, setDurations] = useState<Record<number, number>>({});
  const [notice, setNotice] = useState("");
  const voices = [...new Set(records.map((record) => record.voice))];
  const totalSeconds = records.reduce((sum, record) => sum + Number(record.durationSeconds || 0), 0);
  const visibleRecords = records.filter(
    (record) =>
      (voice === "all" || record.voice === voice) &&
      `${record.text} ${record.voice} ${record.filename}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const selected =
    records.find((record) => record.id === selectedId) ?? visibleRecords[0] ?? records[0];
  const selectedDownloadable = selected
    ? selected.merged_file && selected.merged_file.url && !selected.merged_file.error
      ? selected.merged_file
      : selected.files?.[0]
    : undefined;
  const fmtDuration = (seconds: number) =>
    `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(
      Math.floor(seconds % 60),
    ).padStart(2, "0")}`;
  // 真实时长优先：音频加载后记录的 duration；加载前退回记录里的占位值
  const selectedDuration = selected
    ? durations[selected.id] ??
      selected.duration
        .split(":")
        .map(Number)
        .reduce((minutes, seconds) => minutes * 60 + seconds)
    : 0;
  const progressRatio = selectedDuration ? Math.min(playbackProgress / selectedDuration, 1) : 0;
  const elapsedBars = Math.round(progressRatio * waveformHeights.length);

  const showDemoNotice = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2400);
  };

  const togglePlayback = (record: HistoryRecord) => {
    const audio = audioRef.current;
    if (!audio) return;
    const m = record.merged_file;
    const file = m && m.url && !m.error ? m : record.files?.[0];
    if (!file) {
      showDemoNotice("这条记录没有可播放的音频");
      return;
    }
    setSelectedId(record.id);
    if (playingId === record.id) {
      audio.pause();
      setPlayingId(null);
      return;
    }
    // 同一条记录：从上次暂停的位置继续播，不重置进度；换一条才重置
    const absolute = new URL(rt.urlOf(file), window.location.href).href;
    if (audio.src !== absolute) {
      audio.src = rt.urlOf(file);
      setPlaybackProgress(0);
    }
    void audio
      .play()
      .then(() => setPlayingId(record.id))
      .catch(() => showDemoNotice("播放失败"));
  };

  const clearHistory = async () => {
    const r = await call("clear_history");
    if (r?.ok) {
      await rt.refreshHistory();
      setQuery("");
      setVoice("all");
      setPlayingId(null);
      setPlaybackProgress(0);
      showDemoNotice("历史已清空");
    } else showDemoNotice(r?.error || "清空失败");
  };

  return (
    <section className="history-page">
      <audio
        ref={audioRef}
        onEnded={() => setPlayingId(null)}
        onTimeUpdate={(event) => setPlaybackProgress(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => {
          const d = event.currentTarget.duration;
          if (selected && Number.isFinite(d) && d > 0) {
            setDurations((prev) => ({ ...prev, [selected.id]: d }));
          }
        }}
      />
      <div className="history-stats">
        <article className="history-stat history-stat-purple">
          <span>生成记录</span>
          <strong>{String(records.length).padStart(2, "0")}</strong>
          <small>条生成记录</small>
        </article>
        <article className="history-stat history-stat-cyan">
          <span>音频总时长</span>
          <strong>{formatAudioTime(totalSeconds)}</strong>
          <small>累计时长</small>
        </article>
        <article className="history-stat">
          <span>本月剩余额度</span>
          <strong>{rt.quota?.unlimited ? "不限额" : `${Number(rt.quota?.remaining ?? 0).toLocaleString("zh-CN")}`}</strong>
          <small>点 · 当前账号 {rt.user?.username || "本地"}</small>
        </article>
      </div>

      <div className="history-body">
        <section className="history-library" aria-labelledby="history-library-title">
          <header className="history-library-header">
            <div>
              <h1 id="history-library-title">全部作品</h1>
              <span>实时数据</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const r = await call("admin_export_csv", { month: "" });
                if (!r?.ok) { showDemoNotice(r?.error || "导出失败"); return; }
                const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" }));
                const a = document.createElement("a");
                a.href = url; a.download = r.filename || "工作量统计.csv"; a.click();
                URL.revokeObjectURL(url);
                showDemoNotice("统计表已导出");
              }}
            >
              <img className="icon" src="/assets/5aa16.svg" width={18} height={18} alt="" />
              导出记录
            </button>
          </header>

          <div className="history-filters">
            <label className="history-search">
              <Icon name="search" size={18} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索脚本内容或音色"
              />
            </label>
            <label className="history-voice-filter">
              <span className="history-chevron" style={{ top: 12 }} aria-hidden="true">
                <img src="/assets/79194.svg" width={18} height={18} alt="" />
              </span>
              <select value={voice} onChange={(event) => setVoice(event.target.value)}>
                <option value="all">全部音色</option>
                {voices.map((item) => (
                  <option value={item} key={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="history-clear"
              type="button"
              onClick={clearHistory}
              disabled={!records.length}
            >
              清空历史
            </button>
          </div>

          <div className="history-records">
            {visibleRecords.map((record) => {
              const isSelected = selected?.id === record.id;
              const isPlaying = playingId === record.id;
              const mergedFile = record.merged_file;
              const hasMerged = !!mergedFile && !mergedFile.error && !!mergedFile.url;
              const downloadable = hasMerged ? mergedFile : record.files?.[0];
              return (
                <article className={isSelected ? "selected" : ""} key={record.id}>
                  <button
                    className="history-row-play"
                    type="button"
                    aria-label={isPlaying ? `暂停 ${record.filename}` : `播放 ${record.filename}`}
                    onClick={() => togglePlayback(record)}
                  >
                    {isPlaying ? (
                      <img src="/assets-cut/pause-white.svg" width={8} height={13} alt="" />
                    ) : (
                      <Icon name={isSelected ? "play" : "playPurple"} size={18} />
                    )}
                  </button>
                  <button
                    className="history-record-copy"
                    type="button"
                    onClick={() => {
                      audioRef.current?.pause();
                      if (selectedId !== record.id) setPlaybackProgress(0);
                      setSelectedId(record.id);
                      setPlayingId(null);
                    }}
                  >
                    <strong>{hasMerged ? record.filename : record.text}</strong>
                    <span>
                      {hasMerged
                        ? `${record.files?.length || 0} 段合并`
                        : `${record.voice} · ${record.model}`}
                    </span>
                    <small>
                      {hasMerged
                        ? record.createdAt
                        : `${record.characters} 字符 · ${record.createdAt}`}
                    </small>
                  </button>
                  <div className="history-record-actions">
                    <time>
                      {durations[record.id]
                        ? fmtDuration(durations[record.id])
                        : record.duration}
                    </time>
                    <button
                      type="button"
                      disabled={!downloadable}
                      onClick={() => downloadable && rt.download(downloadable)}
                    >
                      ↓ {hasMerged ? "下载整篇" : "下载"}
                    </button>
                  </div>
                </article>
              );
            })}
            {!visibleRecords.length && (
              <div className="history-empty">
                <strong>{records.length ? "没有匹配的作品" : "暂无生成历史"}</strong>
                <span>{records.length ? "试试其他关键词或音色" : "新生成的音频会显示在这里"}</span>
              </div>
            )}
          </div>

          <footer className="history-pagination">
            <span>共 {visibleRecords.length} 条记录</span>
          </footer>
        </section>

        <aside className="history-preview" aria-label="音频预览">
          <header>
            <h2>音频预览</h2>
            <span>示例作品</span>
          </header>
          {selected ? (
            <>
              <h3>{selected.filename}</h3>
              <p>
                {selected.voice} · {selected.model}
              </p>
              <div
                className={
                  playingId === selected.id ? "history-waveform playing" : "history-waveform"
                }
                role="slider"
                tabIndex={0}
                aria-label="音频播放进度"
                aria-valuemin={0}
                aria-valuemax={selectedDuration}
                aria-valuenow={Math.floor(playbackProgress)}
                style={{ cursor: "pointer" }}
                onClick={(event) => {
                  const waveform = event.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(
                    0,
                    Math.min(1, (event.clientX - waveform.left) / waveform.width),
                  );
                  const audio = audioRef.current;
                  if (audio && selectedDuration) {
                    audio.currentTime = ratio * selectedDuration;
                    setPlaybackProgress(audio.currentTime);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  event.preventDefault();
                  const step = event.key === "ArrowRight" ? 1 : -1;
                  const next = Math.max(0, Math.min(selectedDuration, playbackProgress + step));
                  const audio = audioRef.current;
                  if (audio) audio.currentTime = next;
                  setPlaybackProgress(next);
                }}
              >
                {waveformHeights.map((height, index) => (
                  <i
                    className={`${index < elapsedBars ? "elapsed" : ""} ${
                      index === elapsedBars && playingId === selected.id ? "current" : ""
                    }`}
                    style={{ height: `${height}px` }}
                    key={`${height}-${index}`}
                  />
                ))}
              </div>
              <div className="history-timeline">
                <span>
                  {`${String(Math.floor(playbackProgress / 60)).padStart(2, "0")}:${String(
                    Math.floor(playbackProgress % 60),
                  ).padStart(2, "0")}`}
                </span>
                <span>{fmtDuration(selectedDuration)}</span>
              </div>
              <button
                className="history-preview-play"
                type="button"
                aria-label={playingId === selected.id ? "暂停音频" : "播放音频"}
                onClick={() => togglePlayback(selected)}
              >
                {playingId === selected.id ? (
                  <img src="/assets-cut/pause-navy.svg" width={10} height={15} alt="" />
                ) : (
                  <Icon name="playDark" size={22} />
                )}
              </button>
              <div className="history-excerpt">
                <span>脚本摘录</span>
                <p>{selected.text}</p>
              </div>
              <div className="history-preview-actions">
                <button
                  type="button"
                  disabled={!selectedDownloadable}
                  onClick={() => selectedDownloadable && rt.download(selectedDownloadable)}
                >
                  <img className="icon" src="/assets/b9716.svg" width={18} height={18} alt="" />
                  下载{selected.merged_file?.url && !selected.merged_file?.error ? "整篇" : "音频"}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    // 半本地壳：打开最近一次下载保存的本地文件夹并选中文件
                    const wv = (window as any).pywebview;
                    if (wv?.api?.open_folder) {
                      const fr = await wv.api.open_folder(
                        selected.files?.[0]?.name || selected.filename || "",
                      );
                      if (!fr?.ok) showDemoNotice(fr?.error || "打开文件夹失败");
                      return;
                    }
                    const r = await call("open_output_folder");
                    if (!r?.ok) showDemoNotice(r?.error || "打开输出文件夹失败");
                  }}
                >
                  <Icon name="folder" size={18} />
                  打开文件夹
                </button>
              </div>
              <small>MP3 · 44.1 kHz · 示例音频信息</small>
            </>
          ) : (
            <div className="history-preview-empty">选择一条作品以查看音频详情</div>
          )}
        </aside>
      </div>
      <div className={notice ? "history-notice visible" : "history-notice"} role="status">
        {notice}
      </div>
    </section>
  );
}

function ConnectionField({
  label,
  value,
  placeholder,
  hint,
  secret,
  trailing,
  options,
  onChange,
}: {
  label: string;
  value?: string;
  placeholder?: string;
  hint?: string;
  secret?: boolean;
  trailing?: "eye" | "folder";
  options?: string[];
  onChange?: (value: string) => void;
}) {
  return (
    <label className="connection-field">
      <span>{label}</span>
      <div className="connection-input">
        {options ? (
          <select value={value} onChange={(event) => onChange?.(event.target.value)}>
            {options.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        ) : (
          <input
            type={secret ? "password" : "text"}
            value={value}
            placeholder={placeholder}
            aria-label={label}
            onChange={(event) => onChange?.(event.target.value)}
          />
        )}
        {trailing === "eye" && <Icon name="eye" size={18} />}
        {trailing === "folder" && (
          <img className="icon" src="/assets/f9af4.svg" width={18} height={18} alt="" />
        )}
        {options && <img src="/assets/aba8d.svg" width={18} height={18} alt="" />}
      </div>
      {hint && <small>{hint}</small>}
    </label>
  );
}

function ConnectionsPage() {
  const rt = useRuntime();
  const cfg = rt.cfg || {};
  const canSeeKeys = !rt.isHttp || rt.isAdmin;
  const [form, setForm] = useState({
    api_key: "",
    proxy: cfg.proxy || "",
    output_dir: cfg.output_dir || "",
    llm_provider: cfg.llm_provider || "openai",
    llm_base_url: cfg.llm_base_url || "",
    llm_model: cfg.llm_model || "",
    llm_api_key: "",
  });
  const [elevenStatus, setElevenStatus] = useState<"idle" | "testing" | "ready">("idle");
  const [llmStatus, setLlmStatus] = useState<"idle" | "testing" | "ready">("idle");
  const [saveStatus, setSaveStatus] = useState("连接测试与保存状态会显示在此；当前尚未测试。");
  const set = (key: string) => (value: string) => setForm((prev) => ({ ...prev, [key]: value }));
  const providers = Object.keys(cfg.llm_presets || {});
  // 表单初始值取的是挂载时的 cfg，而 cfg 是异步加载的；cfg 到达后把真实配置同步进表单，
  // 否则会显示 openai 等默认值，保存时还会把真实配置覆盖掉。
  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      proxy: cfg.proxy ?? prev.proxy,
      output_dir: cfg.output_dir ?? prev.output_dir,
      llm_provider: cfg.llm_provider ?? prev.llm_provider,
      llm_base_url: cfg.llm_base_url ?? prev.llm_base_url,
      llm_model: cfg.llm_model ?? prev.llm_model,
    }));
  }, [cfg]);

  const testConnection = async (type: "eleven" | "llm") => {
    const setStatus = type === "eleven" ? setElevenStatus : setLlmStatus;
    setStatus("testing");
    const r = await call(type === "eleven" ? "check_key" : "test_llm");
    setStatus(r?.ok ? "ready" : "idle");
    setSaveStatus(
      r?.ok
        ? `${type === "eleven" ? "ElevenLabs" : "LLM"} 连接正常，可以保存设置。`
        : r?.error || "连接测试失败",
    );
  };

  const saveSettings = async () => {
    const patch: any = {
      proxy: form.proxy,
      output_dir: form.output_dir,
      llm_provider: form.llm_provider,
      llm_base_url: form.llm_base_url,
      llm_model: form.llm_model,
    };
    if (form.api_key) patch.api_key = form.api_key;
    if (form.llm_api_key) patch.llm_api_key = form.llm_api_key;
    const r = await rt.saveConfig(patch);
    setSaveStatus(r?.ok ? "设置已保存并应用到当前工作台。" : r?.error || "保存失败");
  };

  const statusText = (status: "idle" | "testing" | "ready") => {
    if (status === "testing") return "测试中…";
    if (status === "ready") return "连接正常";
    return "未测试 · 点击测试检查连接";
  };

  return (
    <div className="connection-page">
      <section className="connection-card">
        <header className="connection-card-header">
          <div className="connection-service-icon purple">
            <img src="/assets/8d7f8.svg" width={22} height={22} alt="" />
          </div>
          <div>
            <h1>ElevenLabs</h1>
            <p>服务器连接 · 仅管理员配置密钥</p>
          </div>
          <span
            className={elevenStatus === "ready" ? "connection-badge ready" : "connection-badge"}
          >
            {elevenStatus === "ready" ? "已连接" : "待测试"}
          </span>
        </header>

        <div className="connection-fields">
          {canSeeKeys ? (
            <ConnectionField
              label="ElevenLabs API Key（仅管理员可见）"
              value={form.api_key}
              placeholder={cfg.api_key ? "已配置，留空表示不修改" : "请输入 ElevenLabs API Key"}
              hint="前往 ElevenLabs → 头像 → API Keys 获取"
              secret
              trailing="eye"
              onChange={set("api_key")}
            />
          ) : (
            <div className="connection-field">
              <span>ElevenLabs API Key</span>
              <div className="connection-input"><input value="由管理员统一配置" readOnly aria-label="ElevenLabs API Key" /></div>
              <small>普通账号不可查看密钥</small>
            </div>
          )}
          <ConnectionField
            label="网络代理（可选）"
            value={form.proxy}
            placeholder="http://127.0.0.1:7890"
            hint="不使用代理时留空"
            onChange={set("proxy")}
          />
          <ConnectionField
            label="音频输出目录"
            value={form.output_dir}
            placeholder="D:\\tts_output"
            hint="生成的音频会保存到此目录"
            trailing="folder"
            onChange={set("output_dir")}
          />
        </div>

        <div className="connection-security">
          <img src="/assets/8fcdc.svg" width={22} height={22} alt="" />
          <div>
            <strong>API Key 由管理员统一配置</strong>
            <span>普通账号不可查看密钥；请勿分享服务凭据。</span>
          </div>
        </div>

        <div className="connection-test">
          <button type="button" onClick={() => testConnection("eleven")}>
            <Icon name="link" size={18} />
            测试连接
          </button>
          <span>{statusText(elevenStatus)}</span>
        </div>
      </section>

      <section className="connection-card">
        <header className="connection-card-header">
          <div className="connection-service-icon cyan">
            <img src="/assets/bd97b.svg" width={22} height={22} alt="" />
          </div>
          <div>
            <h1>LLM 配置 · AI 标签</h1>
            <p>用于 AI 自动添加音频标签</p>
          </div>
        </header>

        <div className="connection-fields ai-fields">
          <ConnectionField
            label="服务提供商"
            value={form.llm_provider}
            options={providers.length ? providers : [form.llm_provider || "openai"]}
            onChange={set("llm_provider")}
          />
          <ConnectionField label="接口地址" value={form.llm_base_url} placeholder="https://api.openai.com/v1" onChange={set("llm_base_url")} />
          <ConnectionField label="模型" value={form.llm_model} placeholder="gpt-4o-mini" onChange={set("llm_model")} />
          {canSeeKeys ? (
            <ConnectionField
              label="API Key"
              value={form.llm_api_key}
              placeholder={cfg.llm_api_key ? "已配置，留空表示不修改" : "请输入 AI 服务 API Key"}
              secret
              trailing="eye"
              onChange={set("llm_api_key")}
            />
          ) : (
            <div className="connection-field">
              <span>API Key</span>
              <div className="connection-input"><input value="仅管理员可见" readOnly aria-label="LLM API Key" /></div>
            </div>
          )}
        </div>
        <p className="connection-key-note">密钥仅管理员可见；使用 OpenAI 兼容接口。</p>

        <div className="connection-test cyan">
          <button type="button" onClick={() => testConnection("llm")}>
            <img src="/assets/f7bc2.svg" width={18} height={18} alt="" />
            测试 LLM
          </button>
          <span>{statusText(llmStatus)}</span>
        </div>
      </section>

      <section className="connection-footer">
        <img src="/assets/9aac4.svg" width={24} height={24} alt="" />
        <div className="connection-footer-copy">
          <strong>保存连接与服务器设置</strong>
          <small>{saveStatus}</small>
        </div>
        <span className="connection-admin-badge">
          <img src="/assets/74f99.svg" width={18} height={18} alt="" />
          管理员配置
        </span>
        <button
          type="button"
          onClick={() => {
            setElevenStatus("idle");
            setLlmStatus("idle");
            setSaveStatus("已取消未保存的测试状态。");
          }}
        >
          取消
        </button>
        <button
          className="primary"
          type="button"
          onClick={saveSettings}
        >
          <img src="/assets/1d291.svg" width={18} height={18} alt="" />
          保存设置
        </button>
      </section>
    </div>
  );
}

// 账号管理表格的单行：权限标签 + 点数/新密码双输入 + 三按钮（保存更改/停用启用/删除）。
// 权限是账号级的两个可点「多选标签」（设计 14:2251），管理员行锁定全开不可改；
// 保存更改在「点数 / 密码 / 权限」任一改动时可点（未修改置灰）；
// 删除仅全期用量为 0 可点，有用量置灰只能停用（大萌 2026-11-21 定）。
function VoicePermChip({
  label, on, locked, onToggle,
}: {
  label: string; on: boolean; locked?: boolean; onToggle?: () => void;
}) {
  return (
    <button
      type="button"
      className={"voice-perm-chip" + (on ? " on" : "") + (locked ? " locked" : "")}
      disabled={!!locked}
      title={locked ? "管理员默认拥有全部音色权限，不可修改" : on ? "点击取消" + label + "权限" : "点击开启" + label + "权限"}
      aria-pressed={on}
      onClick={onToggle}
    >
      {(on || locked) && <span className="vpc-check">✓</span>}
      {label}
    </button>
  );
}

function AdminAccountRow({
  account,
  onChanged,
  onToggle,
  setNotice,
}: {
  account: {
    id: number; name: string; enabled: boolean; role: string; points: string;
    usage: number; voiceIvc: boolean; voiceDesign: boolean;
  };
  onChanged: () => Promise<void> | void;
  onToggle: (account: any) => Promise<void> | void;
  setNotice: (text: string, ok?: boolean) => void;
}) {
  const isAdmin = account.role === "管理员";
  const [points, setPoints] = useState(account.points);
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [ivc, setIvc] = useState(account.voiceIvc);
  const [design, setDesign] = useState(account.voiceDesign);
  const permsChanged = !isAdmin && (ivc !== account.voiceIvc || design !== account.voiceDesign);
  const dirty = points.trim() !== account.points || pw.length > 0 || permsChanged;

  const save = async () => {
    if (!dirty) return;
    if (pw && pw.length < 6) {
      setNotice("新密码至少 6 位，或者留空不改密码");
      return;
    }
    const patch: Record<string, unknown> = {
      id: account.id,
      monthly_limit: Number(points) || 0,
    };
    if (pw) patch.password = pw;
    if (permsChanged) {
      patch.voice_ivc = ivc;
      patch.voice_design = design;
    }
    const r = await call("admin_update_user", patch);
    setNotice(
      r?.ok
        ? permsChanged
          ? `已保存 @${account.name} 的权限，对方刷新页面生效`
          : `已保存 @${account.name} 的更改${pw ? "，新密码下次登录生效" : ""}`
        : r?.error || "保存失败",
      !!r?.ok,
    );
    if (r?.ok) {
      setPw("");
      await onChanged();
    }
  };

  const remove = async () => {
    if (account.usage > 0) return;
    if (!window.confirm(`确定删除账号 @${account.name}？删除后无法恢复。`)) return;
    const r = await call("admin_delete_user", { id: account.id });
    setNotice(r?.ok ? `已删除账号 @${r.username}` : r?.error || "删除失败", !!r?.ok);
    if (r?.ok) await onChanged();
  };

  return (
    <div className="admin-account-row">
      <div className="admin-account-name">
        <strong>{account.name}</strong>
        <span className={account.enabled ? "enabled" : ""}>
          {account.enabled ? "启用" : "停用"}
        </span>
      </div>
      <span>{account.role}</span>
      <div className="admin-perm-cell">
        <VoicePermChip label="即时克隆" on={isAdmin ? true : ivc} locked={isAdmin}
                       onToggle={isAdmin ? undefined : () => setIvc((v) => !v)} />
        <VoicePermChip label="声音设计" on={isAdmin ? true : design} locked={isAdmin}
                       onToggle={isAdmin ? undefined : () => setDesign((v) => !v)} />
      </div>
      <input
        value={points}
        inputMode="numeric"
        aria-label={`${account.name} 每月点数`}
        onChange={(event) => setPoints(event.target.value.replace(/[^0-9]/g, ""))}
      />
      <div className="admin-pw-field">
        <input
          type={showPw ? "text" : "password"}
          value={pw}
          placeholder="留空则不修改"
          aria-label={`${account.name} 新密码`}
          onChange={(event) => setPw(event.target.value)}
        />
        <button
          type="button"
          className="pw-eye"
          title={showPw ? "隐藏密码" : "显示密码"}
          aria-label={showPw ? "隐藏新密码" : "显示新密码"}
          onClick={() => setShowPw((v) => !v)}
        >
          <img
            src={showPw ? "/assets-cut/eye.svg" : "/assets-cut/eye-closed.svg"}
            width={18}
            alt=""
          />
        </button>
      </div>
      <div className="admin-row-actions">
        <button
          type="button"
          className={dirty ? "save-btn" : "save-btn disabled"}
          disabled={!dirty}
          title={dirty ? "保存点数/密码/权限修改" : "没有修改，不用保存"}
          onClick={() => void save()}
        >
          保存更改
        </button>
        <button
          type="button"
          className={account.enabled ? "warn-btn" : ""}
          onClick={() => void onToggle(account)}
        >
          {account.enabled ? "停用" : "启用"}
        </button>
        <button
          type="button"
          className={account.usage > 0 ? "danger disabled" : "danger"}
          disabled={account.usage > 0}
          title={
            account.usage > 0
              ? `该账号有 ${account.usage} 条生成记录，只能停用不能删除`
              : "删除该账号"
          }
          onClick={() => void remove()}
        >
          删除
        </button>
      </div>
    </div>
  );
}

// 音频时长格式化：设计 14:2251 用「12m 30s」，不用小数分钟
function fmtAudio(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function AdminPage() {
  const rt = useRuntime();
  const [accounts, setAccounts] = useState<any[]>([]);
  const [usage, setUsage] = useState<any[]>([]);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [settings, setSettings] = useState<any>({ points_rate: 1, monthly_default_limit: 0 });
  const [draft, setDraft] = useState({
    name: "",
    note: "",
    password: "",
    points: "20000",
    voiceIvc: false,
    voiceDesign: false,
  });
  const [adminNotice, setAdminNotice] = useState("");
  const [noticeOk, setNoticeOk] = useState(false);
  const notice = (text: string, ok = false) => { setAdminNotice(text); setNoticeOk(ok); };

  const load = async () => {
    const [u, st, g] = await Promise.all([
      call("admin_list_users"),
      call("admin_stats", { month }),
      call("admin_get_settings"),
    ]);
    if (u?.ok)
      setAccounts(
        (u.users || []).map((x: any) => ({
          id: x.id,
          name: x.username,
          enabled: !!x.active,
          role: x.role === "admin" ? "管理员" : "兼职",
          points: String(x.monthly_limit ?? 0),
          // 全期成功生成次数：>0 则只能停用不能删除
          usage: x.total_count ?? 0,
          voiceIvc: !!x.voice_ivc,
          voiceDesign: !!x.voice_design,
        })),
      );
    if (st?.ok) setUsage(st.items || []);
    if (g?.ok) setSettings(g.settings || {});
  };
  useEffect(() => {
    void load();
  }, [month]);

  const addAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim()) {
      notice("请输入账号后再创建");
      return;
    }
    const r = await call("admin_create_user", {
      username: draft.name.trim(),
      display_name: draft.note.trim(),
      password: draft.password,
      monthly_limit: Number(draft.points) || 0,
      voice_ivc: draft.voiceIvc,
      voice_design: draft.voiceDesign,
    });
    notice(
      r?.ok ? `账号 @${r.username} 已创建，把账号密码发给兼职就行` : r?.error || "创建失败",
      !!r?.ok,
    );
    if (r?.ok) {
      setDraft({ name: "", note: "", password: "", points: "20000", voiceIvc: false, voiceDesign: false });
      await load();
    }
  };

  const toggleAccount = async (account: any) => {
    const r = await call("admin_update_user", { id: account.id, active: !account.enabled });
    notice(r?.ok ? `已${account.enabled ? "停用" : "启用"} @${account.name}` : r?.error || "操作失败", !!r?.ok);
    if (r?.ok) await load();
  };

  return (
    <div className="admin-page">
      <section className="admin-accounts-card">
        <header className="admin-card-title">
          <h1>账号管理</h1>
          <span>仅管理员</span>
        </header>

        <h2>新建账号</h2>
        <form className="admin-create-form" onSubmit={addAccount}>
          <label>
            <span>账号（小写字母 / 数字）</span>
            <input
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder="输入账号"
            />
          </label>
          <label>
            <span>姓名 / 备注</span>
            <input
              value={draft.note}
              onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              placeholder="输入姓名或备注"
            />
          </label>
          <label>
            <span>初始密码（至少 6 位）</span>
            <input
              type="password"
              value={draft.password}
              onChange={(event) => setDraft({ ...draft, password: event.target.value })}
              placeholder="设置初始密码"
            />
          </label>
          <label>
            <span>每月点数（0 = 不限）</span>
            <input
              value={draft.points}
              onChange={(event) => setDraft({ ...draft, points: event.target.value })}
              inputMode="numeric"
            />
          </label>
          <label className="admin-create-perm">
            <span>创建音色权限</span>
            <div className="admin-create-perm-box">
              <VoicePermChip label="即时克隆" on={draft.voiceIvc}
                             onToggle={() => setDraft({ ...draft, voiceIvc: !draft.voiceIvc })} />
              <VoicePermChip label="声音设计" on={draft.voiceDesign}
                             onToggle={() => setDraft({ ...draft, voiceDesign: !draft.voiceDesign })} />
            </div>
          </label>
          <button type="submit">新建账号</button>
        </form>

        <div className="admin-account-table">
          <div className="admin-account-head">
            <span>账号 / 状态</span>
            <span>角色</span>
            <span>创建音色权限</span>
            <span>每月点数</span>
            <span>新密码（留空不修改）</span>
            <span>操作</span>
          </div>
          <div
            className="admin-account-rows"
            style={{ maxHeight: 300, overflowY: "auto", scrollbarGutter: "stable" }}
          >
            {accounts.map((account) => (
              <AdminAccountRow
                key={account.id || account.name}
                account={account}
                onChanged={load}
                onToggle={toggleAccount}
                setNotice={notice}
              />
            ))}
          </div>
        </div>
        <p className={"admin-account-note" + (noticeOk && adminNotice ? " ok" : "")}>
          {adminNotice ||
            "点数、密码或权限修改后，点击本行「保存更改」生效；未修改时不可用。新密码留空则不修改。\n" +
            "两项音色权限可独立选择；管理员默认拥有全部音色权限，不可修改。权限修改后，对方刷新页面生效。\n" +
            "把账号与初始密码发给兼职即可；停用后立即无法生成，修改密码后需重新登录。"}
        </p>
      </section>

      <section className="admin-usage-card">
        <header>
          <h2>用量统计</h2>
          <select value={month} onChange={(event) => setMonth(event.target.value)}>
            <option>{new Date().toISOString().slice(0, 7)}</option>
            <option>{new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 7)}</option>
          </select>
          <button type="button" onClick={() => void load()}>
            刷新
          </button>
          <button
            type="button"
            onClick={async () => {
              const r = await call("admin_export_csv", { month });
              if (!r?.ok) { notice(r?.error || "导出失败"); return; }
              const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" }));
              const a = document.createElement("a");
              a.href = url; a.download = r.filename || "工作量统计.csv"; a.click();
              URL.revokeObjectURL(url);
              notice("统计表已导出（Excel 可直接打开）", true);
            }}
          >
            导出 CSV
          </button>
          <small style={{ left: 384, right: "auto", top: 41 }}>可切换 2026-10</small>
        </header>
        <div className="admin-usage-table">
          <div className="admin-usage-head">
            <span>账号</span>
            <span>次数</span>
            <span>配音点数</span>
            <span>字符</span>
            <span>声音设计次数</span>
            <span>声音设计点数</span>
            <span>总点数</span>
            <span>音频时长</span>
          </div>
          <div className="admin-usage-body">
            {usage.map((row: any) => (
              <div className="admin-usage-row" key={row.username}>
                <strong>{row.username}</strong>
                <span>{row.count}</span>
                <span>{Number(row.tts_points || 0).toLocaleString("zh-CN")}</span>
                <span>{Number(row.total_chars || 0).toLocaleString("zh-CN")}</span>
                <span>{row.voice_count || "—"}</span>
                <span>{row.voice_points ? Number(row.voice_points).toLocaleString("zh-CN") : "—"}</span>
                <span>{Number(row.points || 0).toLocaleString("zh-CN")}</span>
                <span>{fmtAudio(row.audio_seconds || 0)}</span>
              </div>
            ))}
          </div>
          <div className="admin-usage-total">
            合计　{usage.reduce((n, x) => n + (x.count || 0), 0)} 次　·　
            总点数 {usage.reduce((n, x) => n + (x.points || 0), 0).toLocaleString("zh-CN")} 点　·　
            {usage.reduce((n, x) => n + (x.total_chars || 0), 0).toLocaleString("zh-CN")} 字符　·　
            {fmtAudio(usage.reduce((n, x) => n + (x.audio_seconds || 0), 0))}
          </div>
        </div>
        <p className="admin-usage-note">
          点数 = 实际提交给 11labs 的字符数 × 倍率（含声音设计预览文本；声音设计不计入音频时长）
          <br />
          总点数 = 配音点数 + 声音设计点数；IVC 克隆不扣点，CSV 导出同步包含各项点数。
        </p>
        <div className="admin-usage-detail">
          <span>悬停详情示例 · jianzhi01</span>
          <p>配音：4,864 字符 · 耗时 46.2 秒　｜　声音设计：2 次 · 预览文本 620 字符 · 620 点<br />最后生成 2026-11-20 13:42</p>
        </div>
      </section>

      <section className="admin-settings-card">
        <h2>全局设置</h2>
        <label>
          点数倍率（1 字符 = N 点）
          <input
            value={settings.points_rate ?? 1}
            inputMode="decimal"
            onChange={(event) => setSettings((prev: any) => ({ ...prev, points_rate: event.target.value }))}
          />
        </label>
        <label>
          新账号默认每月点数
          <input
            value={settings.monthly_default_limit ?? 0}
            inputMode="numeric"
            onChange={(event) => setSettings((prev: any) => ({ ...prev, monthly_default_limit: event.target.value }))}
          />
          <small>0 表示不限</small>
        </label>
        <button
          type="button"
          onClick={async () => {
            const r = await call("admin_save_settings", {
              points_rate: Number(settings.points_rate) || 1,
              monthly_default_limit: Number(settings.monthly_default_limit) || 0,
            });
            notice(r?.ok ? "全局设置已保存" : r?.error || "保存失败", !!r?.ok);
          }}
        >
          保存全局设置
        </button>
        <div>
          <p>额度按自然月计算，每月 1 号自动归零。</p>
          <p>API Key 在连接设置中修改，仅管理员可见。</p>
        </div>
      </section>
    </div>
  );
}

function LoginPage({ setPage }: { setPage: (page: Page) => void }) {
  const rt = useRuntime();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const r = await rt.login(username.trim(), password);
    setBusy(false);
    if (r?.ok) setPage("studio");
    else setError(r?.error || "账号或密码不正确，请重新输入");
  };
  return (
    <main className="login-page">
      <Brand />
      <form className="login-card" onSubmit={submit}>
        <h1>欢迎回来</h1>
        <p>登录后继续使用配音工作台</p>
        <label>
          账号
          <input value={username} onChange={(event) => setUsername(event.target.value)} autoFocus />
        </label>
        <label>
          密码
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="primary full" type="submit" disabled={busy}>
          {busy ? "登录中…" : "登录"}
        </button>
        <small>Eleven v4 · 安全连接 · 记录按账号隔离 · 额度按月重置</small>
      </form>
      <div className="login-help">
        忘记密码请联系管理员 ·{" "}
        <button type="button" onClick={() => rt.notify("外观主题后续提供")}>切换外观</button>
      </div>
    </main>
  );
}

function Modal({
  title,
  children,
  close,
  wide = false,
  variant,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
  wide?: boolean;
  variant?: "role-manager" | "password" | "quick-create" | "import-choice";
}) {
  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <section
        className={`modal${wide ? " wide" : ""}${variant ? ` ${variant}` : ""}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <h2>{title}</h2>
          <button onClick={close}>×</button>
        </header>
        {children}
      </section>
    </div>
  );
}

function OverlayContent({
  overlay,
  close,
  onInsertTone,
  onRemoveAllTags,
  onUndoEnhancement,
  onApplyTags,
  aiTagMode,
  setAiTagMode,
  managerRoles,
  setManagerRoles,
}: {
  overlay: Exclude<Overlay, null>;
  close: () => void;
  onInsertTone: (tone: string) => void;
  onRemoveAllTags: () => boolean;
  onUndoEnhancement: () => boolean;
  onApplyTags: (mode: AiTagMode) => Promise<boolean>;
  aiTagMode: AiTagMode;
  setAiTagMode: React.Dispatch<React.SetStateAction<AiTagMode>>;
  managerRoles: RoleConfig[];
  setManagerRoles: React.Dispatch<React.SetStateAction<RoleConfig[]>>;
}) {
  const rt = useRuntime();
  const voiceOptions = rt.voiceOptions;
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const quickTags: string[] = (() => {
    const groups = rt.cfg?.audio_tags || {};
    const all = Object.values(groups).flat() as string[];
    return all.length ? all : ["whispers", "laughs", "sighs", "long pause", "fearful"];
  })();
  const [customTone, setCustomTone] = useState("");
  const [roleSearch, setRoleSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "used">("all");
  const [previewingRole, setPreviewingRole] = useState<string | null>(null);
  const [voiceMenu, setVoiceMenu] = useState<{
    roleName: string;
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const [voiceSearch, setVoiceSearch] = useState("");
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const [favoriteVoices, setFavoriteVoices] = useState<Set<string>>(
    new Set<string>((rt.cfg?.favorites || []) as string[]),
  );
  const [selectedVoice, setSelectedVoice] = useState("");
  const [voicePreviewProgress, setVoicePreviewProgress] = useState(0);
  const [voicesRefreshing, setVoicesRefreshing] = useState(false);

  useEffect(() => {
    const v = rt.voices.find((x) => x.voice_id === rt.selectedVoiceId);
    if (v) setSelectedVoice(v.name);
  }, [rt.selectedVoiceId, rt.voices]);

  const selectVoice = (name: string) => {
    setSelectedVoice(name);
    const v: any = rt.voices.find((x) => x.name === name) || voiceOptions.find((o) => o.name === name);
    if (v) rt.setSelectedVoiceId(v.voice_id || v.id || "");
  };

  const stopPreview = () => {
    previewAudioRef.current?.pause();
    previewAudioRef.current = null;
  };

  const previewVoice = async (name: string) => {
    if (previewingVoice === name) {
      stopPreview();
      setPreviewingVoice(null);
      return;
    }
    stopPreview();
    const v = rt.voices.find((x) => x.name === name);
    if (!v?.preview_url) {
      rt.notify("这个音色没有试听音频");
      return;
    }
    setPreviewingVoice(name);
    const r = await call("fetch_preview", v.preview_url);
    if (!r?.ok) {
      rt.notify(r?.error || "试听音频获取失败");
      setPreviewingVoice(null);
      return;
    }
    const audio = new Audio(rt.urlOf(r.url || r.name || r.file || ""));
    previewAudioRef.current = audio;
    audio.onended = () => {
      setPreviewingVoice(null);
      previewAudioRef.current = null;
    };
    void audio.play().catch(() => rt.notify("试听播放失败"));
  };
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [selectedTheme, setSelectedTheme] = useState<"dark" | "light">("light");
  const [aiActionFeedback, setAiActionFeedback] = useState("");
  const passwordsMismatch = newPassword !== confirmPassword;
  const canChangePassword =
    Boolean(currentPassword && newPassword && confirmPassword) &&
    !passwordsMismatch &&
    newPassword.length >= 6;
  const filteredManagerRoles = managerRoles.filter(
    (role) =>
      (roleFilter === "all" || role.used) &&
      `${role.name} ${role.voice}`.toLocaleLowerCase().includes(roleSearch.toLocaleLowerCase()),
  );
  const filteredVoiceOptions = voiceOptions.filter((voice) =>
    `${voice.name} ${voice.meta} ${voice.id}`
      .toLocaleLowerCase()
      .includes(voiceSearch.toLocaleLowerCase()),
  );

  useEffect(() => {
    if (!previewingVoice) return;
    const timer = window.setInterval(() => {
      setVoicePreviewProgress((current) => Math.min(current + 0.1, 12));
    }, 100);
    return () => window.clearInterval(timer);
  }, [previewingVoice]);

  useEffect(() => {
    if (previewingVoice && voicePreviewProgress >= 12) setPreviewingVoice(null);
  }, [previewingVoice, voicePreviewProgress]);

  useEffect(() => {
    if (!voiceMenu) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setVoiceMenu(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [voiceMenu]);

  if (overlay === "roles")
    return (
      <Modal title="集中配置角色与音色" close={close} wide variant="role-manager">
        <div className="role-manager-tools">
          <input
            placeholder="搜索角色名称或音色"
            value={roleSearch}
            onChange={(event) => setRoleSearch(event.target.value)}
          />
          <button
            type="button"
            onClick={() => setRoleFilter((value) => (value === "all" ? "used" : "all"))}
          >
            {roleFilter === "all" ? `全部 ${managerRoles.length}` : "已使用"}⌄
          </button>
          <button
            className="primary"
            type="button"
            onClick={() =>
              setManagerRoles((current) => [
                ...current,
                {
                  id: `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
                  name: `角色${String(current.length + 1).padStart(2, "0")}`,
                  voice: "未设置",
                  used: false,
                },
              ])
            }
          >
            ＋ 添加角色
          </button>
        </div>
        <div className="role-table-head">
          <span>角色名称</span>
          <span>状态</span>
          <span>默认音色</span>
          <span>试听</span>
          <span>操作</span>
        </div>
        <div className="role-manager-list">
          {filteredManagerRoles.map((role) => (
            <div className="role-manager-row" key={role.id}>
              <input
                value={role.name}
                onFocus={(event) => {
                  event.currentTarget.dataset.prevName = role.name;
                }}
                onBlur={(event) => {
                  const prev = event.currentTarget.dataset.prevName || "";
                  delete event.currentTarget.dataset.prevName;
                  // 改名后把脚本编辑器里同名角色胶囊一起改名；
                  // 纯文本兑底：改名过程中胶囊若被同步 effect 摘成文本，也能改到
                  if (prev && prev !== role.name) {
                    const editor = document.querySelector(".script-editor");
                    document
                      .querySelectorAll<HTMLElement>(".script-editor .speaker-token")
                      .forEach((token) => {
                        if (token.textContent === `${prev}:`) token.textContent = `${role.name}:`;
                      });
                    if (editor) {
                      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
                      const hits: Text[] = [];
                      while (walker.nextNode()) {
                        const node = walker.currentNode as Text;
                        if (node.nodeValue?.includes(`${prev}:`)) hits.push(node);
                      }
                      hits.forEach((node) => {
                        if (node.nodeValue)
                          node.nodeValue = node.nodeValue
                            .split(`${prev}:`)
                            .join(`${role.name}:`);
                      });
                      editor.dispatchEvent(new Event("input", { bubbles: true }));
                    }
                  }
                }}
                onChange={(event) =>
                  // 用稳定 id 匹配；key 不再随 name 变化，输入框不会打一个字就失焦
                  setManagerRoles((current) =>
                    current.map((item) =>
                      item.id === role.id ? { ...item, name: event.target.value } : item,
                    ),
                  )
                }
              />
              <span className={role.used ? "role-used" : "role-unused"}>
                {role.used ? "已使用" : "未使用"}
              </span>
              <button
                className="role-voice-select"
                type="button"
                aria-expanded={voiceMenu?.roleName === role.name}
                onClick={(event) => {
                  const trigger = event.currentTarget.getBoundingClientRect();
                  const modal = event.currentTarget
                    .closest(".role-manager")
                    ?.getBoundingClientRect();
                  if (!modal) return;
                  const menuHeight = 326;
                  const openAbove = trigger.bottom + menuHeight > modal.bottom - 12;
                  setVoiceSearch("");
                  setVoiceMenu((current) =>
                    current?.roleName === role.name
                      ? null
                      : {
                          roleName: role.name,
                          top: openAbove
                            ? trigger.top - modal.top - menuHeight - 6
                            : trigger.bottom - modal.top + 6,
                          left: Math.min(trigger.left - modal.left, modal.width - 380),
                          width: Math.max(340, trigger.width),
                        },
                  );
                }}
              >
                <span>{role.voice}</span>
                <b>⌄</b>
              </button>
              <button
                className={previewingRole === role.name ? "role-preview playing" : "role-preview"}
                type="button"
                onClick={() => {
                  if (previewingRole === role.name) {
                    stopPreview();
                    setPreviewingRole(null);
                  } else {
                    setPreviewingRole(role.name);
                    void previewVoice(role.voice.split(" · ")[0]);
                  }
                }}
              >
                <Icon name={previewingRole === role.name ? "playDark" : "playPurple"} size={17} />
                {previewingRole === role.name ? "停止" : "试听"}
              </button>
              <button
                className="role-delete"
                type="button"
                aria-label={`删除${role.name}`}
                onClick={() => {
                  // 保底机制：浮层草稿里也至少保留一个角色
                  if (managerRoles.length <= 1) {
                    rt.notify("至少保留一个角色，删光了就没有音色可用来生成了");
                    return;
                  }
                  // 按稳定 id 删除；删除后编辑器同步 effect 会移除对应角色胶囊
                  setManagerRoles((current) => current.filter((item) => item.id !== role.id));
                  if (previewingRole === role.name) setPreviewingRole(null);
                  if (voiceMenu?.roleName === role.name) setVoiceMenu(null);
                }}
              >
                删除
              </button>
            </div>
          ))}
          {!filteredManagerRoles.length && <p className="role-empty">没有匹配的角色</p>}
        </div>
        <footer className="role-manager-footer">
          <span>
            共 {managerRoles.length} 个角色
            <small>角色名称与音色设置会应用到脚本编辑器</small>
          </span>
          <button className="primary" onClick={close}>
            完成
          </button>
        </footer>
        {voiceMenu && (
          <>
            <button
              className="voice-menu-scrim"
              type="button"
              aria-label="关闭音色选择"
              onClick={() => setVoiceMenu(null)}
            />
            <aside
              className="voice-dropdown"
              style={{
                top: voiceMenu.top,
                left: voiceMenu.left,
                width: voiceMenu.width,
              }}
            >
              <header>
                <strong>选择音色</strong>
                <span>为 {voiceMenu.roleName} 设置默认音色</span>
              </header>
              <label>
                <Icon name="search" size={17} />
                <input
                  autoFocus
                  placeholder="搜索名称、标签或 voice_id"
                  value={voiceSearch}
                  onChange={(event) => setVoiceSearch(event.target.value)}
                />
              </label>
              <div className="voice-dropdown-list">
                {filteredVoiceOptions.map((voice) => {
                  const currentVoice = managerRoles.find(
                    (role) => role.name === voiceMenu.roleName,
                  )?.voice;
                  const selected = currentVoice?.startsWith(voice.name);
                  return (
                    <div
                      className={selected ? "voice-option selected" : "voice-option"}
                      key={voice.id}
                    >
                      <button
                        className="voice-option-main"
                        type="button"
                        onClick={() => {
                          setManagerRoles((current) =>
                            current.map((role) =>
                              role.name === voiceMenu.roleName
                                ? {
                                    ...role,
                                    voice: `${voice.name} · ${voice.meta.split(" · ")[1]}`,
                                  }
                                : role,
                            ),
                          );
                          setVoiceMenu(null);
                        }}
                      >
                        <span>
                          <b>{voice.name}</b>
                          <small>{voice.meta}</small>
                        </span>
                        {selected && <em>✓</em>}
                      </button>
                      <button
                        className={
                          favoriteVoices.has(voice.name)
                            ? "voice-favorite active"
                            : "voice-favorite"
                        }
                        type="button"
                        aria-label={`${favoriteVoices.has(voice.name) ? "取消收藏" : "收藏"}${voice.name}`}
                        onClick={() =>
                          setFavoriteVoices((current) => {
                            const next = new Set(current);
                            if (next.has(voice.name)) next.delete(voice.name);
                            else next.add(voice.name);
                            return next;
                          })
                        }
                      >
                        ☆
                      </button>
                      <button
                        className="voice-option-preview"
                        type="button"
                        onClick={() => void previewVoice(voice.name)}
                      >
                        {previewingVoice === voice.name ? "停止" : "试听"}
                      </button>
                    </div>
                  );
                })}
                {!filteredVoiceOptions.length && (
                  <div className="voice-empty-load">
                    <p>
                      {voicesRefreshing
                        ? "正在从 11labs 加载音色库…"
                        : rt.voices.length
                          ? "没有找到匹配的音色"
                          : "音色库还没有加载"}
                    </p>
                    {!voicesRefreshing && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoicesRefreshing(true);
                          void rt.refreshVoices(true).finally(() => setVoicesRefreshing(false));
                        }}
                      >
                        从 11labs 加载音色库
                      </button>
                    )}
                  </div>
                )}
              </div>
            </aside>
          </>
        )}
      </Modal>
    );
  if (overlay === "password")
    return (
      <Modal title="修改密码" close={close} variant="password">
        <form
          className="password-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!canChangePassword) return;
            const r = await rt.changePassword({
              old_password: currentPassword,
              new_password: newPassword,
            });
            if (r?.ok) {
              rt.notify("密码修改成功，请重新登录");
              close();
            } else rt.notify(r?.error || "密码修改失败");
          }}
        >
          <p className="password-subtitle">
            当前账号 {rt.user?.username || "本地"} · 管理员与兼职均可使用
          </p>
          <label className="password-field current">
            当前密码
            <input
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </label>
          <label className="password-field new">
            新密码
            <input
              type="password"
              className={passwordsMismatch ? "invalid" : ""}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              aria-invalid={passwordsMismatch}
            />
          </label>
          <label className="password-field confirm">
            确认新密码
            <input
              type="password"
              className={passwordsMismatch ? "invalid" : ""}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              aria-invalid={passwordsMismatch}
            />
          </label>
          {passwordsMismatch && (
            <div className="password-error" role="alert">
              两次输入的新密码不一致，请重新输入。
            </div>
          )}
          <footer>
            <button type="button" onClick={close}>
              取消
            </button>
            <button className="primary" type="submit" disabled={!canChangePassword}>
              确认修改
            </button>
          </footer>
        </form>
      </Modal>
    );
  if (overlay === "theme")
    return (
      <Modal title="外观主题" close={close}>
        <div className="choice-list">
          <button
            type="button"
            className={selectedTheme === "dark" ? "selected" : ""}
            aria-pressed={selectedTheme === "dark"}
            onClick={() => rt.notify("深色主题后续提供，当前固定默认浅色")}
          >
            <i className="theme-dark" />
            <span>
              <b>深色 · Luminal</b>
              <small>深海军蓝 · 光晕 · 点阵</small>
            </span>
            {selectedTheme === "dark" && <em>✓</em>}
          </button>
          <button
            type="button"
            className={selectedTheme === "light" ? "selected" : ""}
            aria-pressed={selectedTheme === "light"}
            onClick={() => setSelectedTheme("light")}
          >
            <i className="theme-light" />
            <span>
              <b>默认配色</b>
              <small>浅色 · 原版风格</small>
            </span>
            {selectedTheme === "light" && <em>✓</em>}
          </button>
        </div>
      </Modal>
    );
  if (overlay === "ai")
    return (
      <Modal title="AI 标签增强" close={close}>
        <p className="modal-subtitle">{aiActionFeedback || "点按钮使用当前方式，并记住选择"}</p>
        <div className="choice-list">
          <button
            type="button"
            className={aiTagMode === "ai" ? "selected" : ""}
            aria-pressed={aiTagMode === "ai"}
            onClick={() => {
              setAiTagMode("ai");
              void call("save_config", { enhance_mode: "ai" });
              setAiActionFeedback("已切换为 AI 标签方式");
            }}
          >
            <span>
              <b>AI 标签</b>
              <small>ElevenLabs 官方提示词 · 需配置模型</small>
            </span>
            {aiTagMode === "ai" && <em>✓</em>}
          </button>
          <button
            type="button"
            className={aiTagMode === "local" ? "selected" : ""}
            aria-pressed={aiTagMode === "local"}
            onClick={() => {
              setAiTagMode("local");
              void call("save_config", { enhance_mode: "local" });
              setAiActionFeedback("已切换为本地标签方式");
            }}
          >
            <span>
              <b>本地标签</b>
              <small>免配置 · 按本地规则添加，偏模板化</small>
            </span>
            {aiTagMode === "local" && <em>✓</em>}
          </button>
          <button
            type="button"
            onClick={() =>
              setAiActionFeedback(
                onRemoveAllTags() ? "已移除正文中的所有标签" : "正文中没有可移除的标签",
              )
            }
          >
            <span>
              <b>移除所有标签</b>
              <small>只保留正文，不改文字</small>
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              setAiActionFeedback(
                onUndoEnhancement() ? "已撤销上次标签操作" : "当前没有可撤销的标签操作",
              )
            }
          >
            <span>
              <b>撤销上次增强</b>
              <small>回到处理前的文本</small>
            </span>
          </button>
        </div>
      </Modal>
    );
  if (overlay === "voices") {
    const visibleVoices = filteredVoiceOptions.slice(0, 3);
    const activeVoice =
      voiceOptions.find((voice) => voice.name === selectedVoice) ??
      voiceOptions[0] ?? { name: "—", meta: "", id: "" };
    const toggleVoicePreview = (voiceName: string) => {
      selectVoice(voiceName);
      void previewVoice(voiceName);
    };

    return (
      <Modal title="选择音色" close={close}>
        <div className="voice-search">
          <input
            placeholder="搜索名称、标签，或填入 voice_id"
            value={voiceSearch}
            onChange={(event) => setVoiceSearch(event.target.value)}
          />
          <button
            className="soft"
            type="button"
            disabled={voicesRefreshing}
            onClick={async () => {
              setVoicesRefreshing(true);
              setVoiceSearch("");
              await rt.refreshVoices(true);
              setVoicesRefreshing(false);
            }}
          >
            {voicesRefreshing ? "刷新中…" : "刷新"}
          </button>
        </div>
        <div className="choice-list voices">
          {visibleVoices.map((voice) => (
            <div
              className={selectedVoice === voice.name ? "voice-choice selected" : "voice-choice"}
              key={voice.name}
              role="button"
              tabIndex={0}
              onClick={() => selectVoice(voice.name)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") selectVoice(voice.name);
              }}
            >
              <span>
                <b>{voice.name}</b>
                <small>{voice.meta}</small>
              </span>
              {selectedVoice === voice.name && <em>✓</em>}
              <button
                type="button"
                className={favoriteVoices.has(voice.name) ? "favorite" : ""}
                onClick={(event) => {
                  event.stopPropagation();
                  setFavoriteVoices((current) => {
                    const next = new Set(current);
                    if (next.has(voice.name)) next.delete(voice.name);
                    else next.add(voice.name);
                    return next;
                  });
                }}
              >
                {favoriteVoices.has(voice.name) ? "已收藏" : "收藏"}
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  toggleVoicePreview(voice.name);
                }}
              >
                {previewingVoice === voice.name ? "停止" : "试听"}
              </button>
            </div>
          ))}
          {!visibleVoices.length && <p className="voice-picker-empty">没有匹配的音色</p>}
        </div>
        <div className="voice-player">
          <b>{activeVoice.name} · 音色试听</b>
          <button type="button" onClick={() => toggleVoicePreview(activeVoice.name)}>
            {previewingVoice === activeVoice.name ? "暂停" : "播放"}
          </button>
          <i>
            <span style={{ width: `${(voicePreviewProgress / 12) * 100}%` }} />
          </i>
          <small>00:{String(Math.floor(voicePreviewProgress)).padStart(2, "0")} / 00:12</small>
        </div>
      </Modal>
    );
  }
  if (overlay === "tags")
    return (
      <Modal title="快捷标签" close={close}>
        <p className="modal-subtitle">点选标签插入光标处，可在正文中间添加</p>
        <div className="tag-list">
          {quickTags.map((tag) => (
            <button
              key={tag}
              onClick={() => {
                onInsertTone(tag);
                close();
              }}
            >
              {tag}
            </button>
          ))}
        </div>
        <div className="tag-input">
          <input
            placeholder="自定义标签…"
            value={customTone}
            onChange={(event) => setCustomTone(event.target.value)}
          />
          <button
            className="primary"
            onClick={() => {
              if (!customTone.trim()) return;
              onInsertTone(customTone.trim());
              close();
            }}
          >
            插入
          </button>
        </div>
        <p className="modal-note">标签会以 [标签名] 形式插入，保留原有正文。</p>
      </Modal>
    );
  return null;
}

function ToastStack() {
  const rt = useRuntime();
  return (
    <div className="toast-stack" aria-live="polite">
      {rt.toasts.map((t) => (
        <button
          key={t.id}
          className={`toast toast-${t.kind}`}
          title="点击关闭"
          onClick={() => rt.dismissToast(t.id)}
        >
          <span>{t.text}</span>
        </button>
      ))}
    </div>
  );
}

const showcases: { number: string; label: string; page: Page; overlay?: Exclude<Overlay, null> }[] =
  [
    { number: "01", label: "工作台", page: "studio" },
    { number: "02", label: "参数展开", page: "studio" },
    { number: "03", label: "批量标注", page: "studio" },
    { number: "04", label: "角色编辑", page: "studio", overlay: "voices" },
    { number: "05", label: "角色管理", page: "studio", overlay: "roles" },
    { number: "06", label: "登录", page: "login" },
    { number: "07", label: "生成历史", page: "history" },
    { number: "08", label: "连接设置", page: "connections" },
    { number: "09", label: "账号管理", page: "admin" },
    { number: "10", label: "修改密码", page: "studio", overlay: "password" },
    { number: "11", label: "普通账号设置", page: "connections" },
    { number: "12", label: "外观主题", page: "studio", overlay: "theme" },
    { number: "13", label: "AI 标签", page: "studio", overlay: "ai" },
    { number: "14", label: "音色选择", page: "studio", overlay: "voices" },
    { number: "15", label: "快捷标签", page: "studio", overlay: "tags" },
  ];

export default function App() {
  const rt = useRuntime();
  const [page, setPage] = useState<Page>("studio");
  const [overlay, setOverlay] = useState<Overlay>(null);
  /** none → notice（轻量上线提醒）→ demo（5 步全屏演示） */
  const [onboardPhase, setOnboardPhase] = useState<"none" | "notice" | "demo">("none");
  const onboardCheckedRef = useRef(false);
  const toneInserterRef = useRef<(tone: string) => void>(() => undefined);
  const tagActionsRef = useRef<{
    apply: (mode: AiTagMode) => Promise<boolean>;
    removeAll: () => boolean;
    undo: () => boolean;
  }>({
    apply: async () => false,
    removeAll: () => false,
    undo: () => false,
  });
  const content = useMemo(() => {
    if (page === "history") return <HistoryPage />;
    if (page === "connections") {
      // 防止非管理员通过状态残留进入连接页
      if (rt.isHttp && !rt.isAdmin) return <HistoryPage />;
      return <ConnectionsPage />;
    }
    if (page === "voice-lab") return rt.canCreateVoice ? <CreateVoicePage /> : <HistoryPage />;
    // 说明：CreateVoicePage 内部按 canUseIvc / canUseDesign 决定显示哪些 tab
    if (page === "admin") return rt.isAdmin ? <AdminPage /> : <HistoryPage />;
    return (
      <Studio
        onOverlay={setOverlay}
        registerToneInserter={(inserter) => {
          toneInserterRef.current = inserter;
        }}
        registerTagActions={(actions) => {
          tagActionsRef.current = actions;
        }}
        onApplyTags={(mode) => tagActionsRef.current.apply(mode)}
        aiTagMode={rt.aiTagMode}
        availableRoles={rt.roles.map((role) => role.name)}
      />
    );
  }, [page, rt.roles, rt.aiTagMode, rt.isAdmin, rt.canCreateVoice]);

  // 首次进入配音页先弹「新功能上线」小提醒，由用户决定要不要看演示；
  // 看过的（localStorage）或本次会话说过「稍后再说」的都不再打扰。
  useEffect(() => {
    // 用 ref 记录“已检查过”，避免 setState 触发本 effect 的 cleanup 把自己排的定时器清掉
    if (onboardCheckedRef.current) return;
    if (!rt.ready) return;
    if (rt.isHttp && !rt.loggedIn) return;
    if (page !== "studio") return;
    onboardCheckedRef.current = true;
    if (hasSeenOnboarding() || hasDeferredOnboarding()) return;
    const timer = window.setTimeout(() => setOnboardPhase("notice"), 1100);
    return () => window.clearTimeout(timer);
  }, [rt.ready, rt.loggedIn, rt.isHttp, page]);

  if (rt.isHttp && !rt.loggedIn) return <LoginPage setPage={setPage} />;

  return (
    <div className="app-shell">
      <Header onOverlay={setOverlay} onTour={() => setOnboardPhase("demo")} />
      <div className="workspace">
        <Sidebar page={page} setPage={setPage} />
        <main className="content">{content}</main>
      </div>
      <ToastStack />
      {onboardPhase === "notice" && (
        <UpdateNotice
          onStart={() => setOnboardPhase("demo")}
          onLater={() => {
            markOnboardingDeferred();
            setOnboardPhase("none");
          }}
        />
      )}
      {onboardPhase === "demo" && (
        <Onboarding
          onFinish={() => {
            markOnboardingSeen();
            setOnboardPhase("none");
          }}
        />
      )}
      {overlay && (
        <OverlayContent
          overlay={overlay}
          close={() => setOverlay(null)}
          onInsertTone={(tone) => toneInserterRef.current(tone)}
          onRemoveAllTags={() => tagActionsRef.current.removeAll()}
          onUndoEnhancement={() => tagActionsRef.current.undo()}
          onApplyTags={(mode) => tagActionsRef.current.apply(mode)}
          aiTagMode={rt.aiTagMode}
          setAiTagMode={rt.setAiTagMode}
          managerRoles={rt.roles}
          setManagerRoles={rt.setRoles}
        />
      )}
    </div>
  );
}
