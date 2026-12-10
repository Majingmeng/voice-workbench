import { useEffect, useMemo, useRef, useState } from "react";
import { useRuntime } from "./runtime";
import { call } from "./api";
import CreateVoicePage from "./CreateVoicePage";
import SpeakerRecognitionModal, { type SpeakerRecognitionMode } from "./SpeakerRecognitionModal";
import {
  Onboarding,
  UpdateNotice,
  type TourVariant,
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

/* */
let normalizeEditorNow: (() => string) | null = null;

const voiceOptions = [
  { name: "Rachel", meta: "Natural · narration", id: "21m00Tcm4TlvDq8ikWAM" },
  { name: "Adam", meta: "Deep · male", id: "pNInz6obpgDQGcFmaJgB" },
  { name: "Domi", meta: "Gentle · female", id: "AZnzlk1XvdvUeBnXmlld" },
  { name: "Antoni", meta: "Clear · male", id: "ErXwobaYiN019PkySvjV" },
  { name: "Bella", meta: "Soft · female", id: "EXAVITQu4vr4xnSDxMaL" },
  { name: "Josh", meta: "Steady · male", id: "TxGEqnHWrfWFTfGW9XjX" },
  { name: "Elli", meta: "Young · clear", id: "MF3mGyEYCl7XYWbV9V6O" },
  { name: "Arnold", meta: "Narrative · mature", id: "VR6AewLTigWG4xSOukaG" },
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
        <strong>Voice Studio</strong>
        <small>Eleven v4 · Team</small>
      </span>
    </div>
  );
}

/* Figma #354:14 — "新功能演示" 下拉列表的英文版。
   这里只放真正有指引的新功能，目前是两个：说话人识别、界面语言切换。 */
type TourItem = { key: string; title: string; desc: string; tour: TourVariant };
const TOUR_ITEMS: TourItem[] = [
  { key: "speaker", title: "Speaker Recognition", desc: "Split a script and match blocks to characters", tour: "speaker" },
  { key: "language", title: "Interface Language", desc: "Switch the whole UI between Chinese and English", tour: "language" },
];

function Header({
  onOverlay,
  onTour,
}: {
  onOverlay: (value: Overlay) => void;
  onTour: (variant: TourVariant) => void;
}) {
  const rt = useRuntime();
  const [tourOpen, setTourOpen] = useState(false);
  const tourRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!tourOpen) return;
    const onDown = (event: MouseEvent) => {
      if (tourRef.current && !tourRef.current.contains(event.target as Node)) setTourOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTourOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [tourOpen]);

  const pickTour = (item: TourItem) => {
    setTourOpen(false);
    onTour(item.tour);
  };

  return (
    <header className="header">
      <Brand />
      <div className="header-actions">
        <div className="tour-wrap" ref={tourRef}>
          <button
            className={`soft tour-entry${tourOpen ? " is-open" : ""}`}
            onClick={() => setTourOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={tourOpen}
            title="Choose a feature to tour"
          >
            <b>?</b>
            <span>Feature Tour</span>
            <svg className="tour-chev" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M3.5 5.25 7 8.75l3.5-3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          {tourOpen && (
            <div className="tour-menu" role="menu" aria-label="Choose a feature to tour">
              <div className="tour-menu-title">Choose a feature to tour</div>
              <div className="tour-menu-sep" />
              <div className="tour-menu-items">
                {TOUR_ITEMS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    role="menuitem"
                    className="tour-menu-item"
                    onClick={() => pickTour(item)}
                  >
                    <span className="tour-menu-item-body">
                      <span className="tour-menu-item-title">{item.title}</span>
                      <span className="tour-menu-item-desc">{item.desc}</span>
                    </span>
                    <svg className="tour-menu-item-arrow" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <path d="M5.25 3.5 8.75 7l-3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <button className="soft" onClick={() => onOverlay("password")}>
          Change Password
        </button>
        <button className="soft" onClick={() => onOverlay("theme")}>
          Appearance
        </button>
        <span className="user">
          <i />
          {rt.user?.display_name || rt.user?.username || (rt.isHttp ? "Not signed in" : "Local Workbench")}
          {rt.isAdmin ? "(Admin)" : ""}
        </span>
      </div>
    </header>
  );
}

function Sidebar({ page, setPage }: { page: Page; setPage: (page: Page) => void }) {
  const rt = useRuntime();
  const links: { page: Page; label: string; icon: keyof typeof icons }[] = [
    { page: "studio", label: "Studio", icon: "edit" },
    { page: "history", label: "History", icon: "clock" },
    //
    ...(rt.isHttp && !rt.isAdmin
      ? []
      : [{ page: "connections" as Page, label: "Connections", icon: "sliders" as const }]),
    //
    ...(rt.canCreateVoice
      ? [{ page: "voice-lab" as Page, label: "Create Voice", icon: "voice" as const }]
      : []),
  ];
  return (
    <nav className="sidebar" aria-label="Main navigation">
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
          <span>Admin</span>
        </button>
      )}
      <button
        onClick={() => {
          if (!rt.isHttp) {
            rt.notify("Local mode needs no sign-in. Just close the window to exit.");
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
        <span>{rt.isHttp && rt.loggedIn ? "Sign out" : "Sign in"}</span>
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
  /*
     *
     *
     Rebuild the DOM from the array so line numbers stay in sync. */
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

  //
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
    `${voice.name} · ${voice.labels?.accent || voice.category || "Default"}`;
  const openQuickCreate = () => {
    setQuickName(`Character${String(rt.roles.length + 1).padStart(2, "0")}`);
    const fallback = rt.voices.find((v) => v.name === "Rachel") || rt.voices[0];
    setQuickVoice(fallback ? voiceLabel(fallback) : "");
    setQuickCreateOpen(true);
  };
  const confirmQuickCreate = () => {
    const name = quickName.trim();
    if (!name) {
      rt.notify("Enter a character name first");
      return;
    }
    if (rt.roles.some((role) => role.name === name)) {
      rt.notify(`A character named ${name} already exists`);
      return;
    }
    rt.setRoles((current) => [
      ...current,
      {
        id: `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        name,
        voice: quickVoice || "Not set",
        used: false,
      },
    ]);
    rt.notify(`Created character ${name}`);
    setQuickCreateOpen(false);
  };

  const invalidateEnhancementUndo = () => {
    previousEnhancementRef.current = null;
  };
  const updateCount = () => {
    setCharacterCount(countChars(modelRef.current));
    setScriptRef.current(linesToText(modelRef.current));
  };

  //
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

  //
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
          rt.notify(isRedo ? "Nothing to redo" : "Nothing to undo", "info");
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
      //
      //
      //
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
      if (editor && !raw) rt.notify("The script editor accepts text only; images cannot be pasted", "info");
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

  //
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
        rt.notify("Script is empty. Add text before generating tags.");
        return false;
      }
      previousEnhancementRef.current = modelRef.current.map((l) => ({ ...l }));
      rt.notify(mode === "ai" ? "Generating tone tags with AI…" : "Generating tags with local rules…");
      const r = await rt.enhance({ mode, text: textBefore });
      if (!r?.ok) {
        previousEnhancementRef.current = null;
        rt.notify(r?.error || "Tag enhancement failed");
        return false;
      }
      const next = textToLines(String(r.text || ""), allRoleNames);
      applyModel(next);
      historyRef.current?.record(next, true);
      if (linesToText(next) === textBefore) {
        previousEnhancementRef.current = null;
        rt.notify(
          mode === "local"
            ? "Local rules found no good spot for a tag (they only match clear cues like sigh / whisper / pause). Try AI Tags or type [xxx] manually."
            : "AI added no tags; the original text was restored.",
          "info",
        );
      } else {
        rt.notify(`Tone tags written in ${mode === "ai" ? "AI" : "Local"} mode. Use "Undo last enhancement" to revert.`);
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

  //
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
    rt.notify("Script imported");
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
      rt.notify("Speaker recognition result imported");
    } else {
      const caret = speakerRecognize.savedCaret || caretRef.current;
      const result = insertLinesAtCaret(modelRef.current, caret.line, caret.offset, lines);
      commit(result.lines, result.caret);
      rt.notify("Speaker recognition result inserted at the saved cursor");
    }
    setSpeakerFeedback({ mode: speakerRecognize.mode, count: lines.length });
    setSpeakerRecognize(null);
  };
  const undoSpeakerRecognition = () => {
    const previous = historyRef.current?.back();
    if (!previous) {
      rt.notify("No speaker recognition action to undo", "info");
      return;
    }
    applyModel(previous);
    setSpeakerFeedback(null);
  };
  const handleExport = async () => {
    const text = normalizeEditorNow?.() ?? linesToText(modelRef.current);
    if (!text) {
      rt.notify("Script is empty");
      return;
    }
    const r = await call("export_text", text);
    if (r?.ok) {
      rt.notify("Script exported to output folder");
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "voice_script.txt";
    a.click();
    URL.revokeObjectURL(url);
    rt.notify("Script downloaded through the browser");
  };

  return (
    <section className="card script-card" data-tour="script-editor">
      <div className="card-title">
        <h2>Voice Script</h2>
        <button className="manage-roles" data-tour="manage-roles" onClick={() => onOverlay("roles")}>
          <img src="/assets-cut/gear.svg" width={16} height={16} alt="" />
          Manage Characters
          <span className="manage-count">{allRoleNames.length}</span>
        </button>
        <span className="grow" />
        <small>{characterCount} characters</small>
        <button className="ghost compact" onClick={clearEditor}>
          Clear
        </button>
        <input ref={fileRef} type="file" accept=".txt,.md,.text" hidden onChange={handleImport} />
        <button className="ghost compact speaker-recognition-entry" type="button" data-tour="speaker-entry" title="Place the cursor first, then click to insert recognized text" onClick={() => openSpeakerRecognition("insert")}>
          <span>＋</span> Insert Recognized Text
        </button>
        <button className="ghost compact" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" size={17} />
          Import
        </button>
        <button className="ghost compact" onClick={handleExport}>
          <Icon name="download" size={17} />
          Export
        </button>
        {!paramsOpen && (
          <button className="ghost compact params-toggle" onClick={onToggleParams}>
            Parameters ›
          </button>
        )}
      </div>
      <div className={rolesExpanded ? "editor-tools expanded" : "editor-tools"}>
        <span>Insert Character</span>
        <div className="quick-role-buttons">
          <button className="quick-create-role" type="button" data-tour="create-role" onClick={openQuickCreate}>
            <b>+</b>New Character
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
                title={`Delete character ${role}`}
                aria-label={`Delete character ${role}`}
                onClick={() => {
                  if (rt.roles.length <= 1) {
                    rt.notify("Keep at least one character; without one there is no voice to generate with");
                    return;
                  }
                  rt.setRoles((current) => current.filter((item) => item.name !== role));
                  rt.notify(`Deleted character ${role}`);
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
          title={rolesExpanded ? "Collapse characters" : `Expand all ${allRoleNames.length} characters`}
          onClick={() => setRolesExpanded((value) => !value)}
        >
          <img
            src={rolesExpanded ? "/assets-cut/chevrons-up.svg" : "/assets-cut/chevrons-down.svg"}
            width={32}
            height={32}
            alt=""
          />
        </button>
        <span className="tools-hint">Insert at cursor · auto wrap</span>
      </div>
      {pendingImportText !== null && (
        <Modal title="Identify speakers in the imported file?" close={() => setPendingImportText(null)} variant="import-choice">
          <div className="quick-create-body">
            <p className="quick-create-hint">File loaded. Identify speakers first, or import it as-is?</p>
            <div className="import-choice-actions">
              <button type="button" onClick={() => setPendingImportText(null)}>Cancel</button>
              <button
                type="button"
                onClick={() => {
                  const pending = pendingImportText;
                  setPendingImportText(null);
                  importDirectly(pending.text);
                }}
              >
                Import directly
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
                Identify Speakers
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
        <Modal title="New Character" close={() => setQuickCreateOpen(false)} variant="quick-create">
          <div className="quick-create-body">
            <label htmlFor="quick-role-name">Character Name</label>
            <input
              id="quick-role-name"
              value={quickName}
              onChange={(event) => setQuickName(event.target.value)}
            />
            <label htmlFor="quick-role-voice">Voice</label>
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
            <p className="quick-create-hint">Quick-create a character with a default name and voice.</p>
            <button className="quick-create-confirm" type="button" onClick={confirmQuickCreate}>
              Add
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
          rt.notify("The script editor accepts text only; files cannot be dropped", "info");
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
              ? `Imported ${speakerFeedback.count} text blocks`
              : "Inserted at the saved cursor; existing text unchanged"}
          </span>
          <button type="button" onClick={undoSpeakerRecognition}>Undo</button>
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
  /* */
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
      void audio.play().then(() => setPlaying(true)).catch(() => rt.notify("Audio playback failed"));
    } else {
      audio.pause();
      setPlaying(false);
    }
  };

  const downloadLabel = multi
    ? activeSeg === 0
      ? "Download"
      : `Download part ${activeSeg}`
    : "Download";

  return (
    <section className={`card result-card${multi ? " is-multi" : ""}${multi && !hasMerged ? " is-merge-failed" : ""}`}>
      <div className="result-heading">
        <strong>Generation Result</strong>
        {multi ? (
          <span className="result-summary">
            {hasMerged ? `${files.length} parts · merged into one` : `${files.length} parts`}
          </span>
        ) : (
          <span className="result-filename">{file?.name || "No output yet"}</span>
        )}
      </div>

      {multi && !hasMerged && (
        <div className="result-merge-warning">
          <b>!</b>
          <span>Full merge failed; {files.length} parts kept. Play or download them individually.</span>
        </div>
      )}

      {multi && (
        <div className="result-segments" role="group" aria-label="Audio segments">
          {hasMerged && (
            <button
              type="button"
              className={activeSeg === 0 ? "active" : ""}
              aria-pressed={activeSeg === 0}
              onClick={() => setSeg(0)}
            >
              <b>Full</b>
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
              <b>Part {index + 1}</b>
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
        <button className="play" type="button" aria-label={playing ? "Pause audio" : "Play audio"} onClick={toggle}>
          {playing ? "Ⅱ" : "▷"}
        </button>
        <span className="player-time">{formatAudioTime(progressSeconds)} / {formatAudioTime(durationSeconds)}</span>
        <button
          className="player-track"
          type="button"
          aria-label="Playback position, click to seek"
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
          <span>Volume</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            aria-label="Volume"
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
          if (!r?.ok) rt.notify(r?.error || "Could not open output folder");
        }}
      >
        <Icon name="folder" size={17} />
        Open Output Folder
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
    ? `${used.toLocaleString("en-US")} · Unlimited`
    : `${used.toLocaleString("en-US")} / ${limit.toLocaleString("en-US")} characters`;
  const pct = q.unlimited || !limit ? 0 : Math.min(100, (used / limit) * 100);
  return (
    <>
      {rt.result && <ResultCard />}
      {rt.busy && <div className="gen-status">Generating audio, please wait…</div>}
      {error && <div className="gen-status error">{error}</div>}
      <section className="generate-bar">
        <div>
          <strong>{model?.name || rt.params.model_id} · Speed {Number(rt.params.voice_settings.speed).toFixed(2)}</strong>
          <small>{charCount} characters · {speakerCount} speakers</small>
        </div>
        <button onClick={() => onOverlay("tags")}>Quick Tags</button>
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
              ? aiTagMode === "local" ? "Processing locally…" : "AI generating…"
              : aiTagMode === "local" ? "Local Tags" : "AI Tags"}
          </button>
          <button
            className="cyan ai-tag-menu"
            type="button"
            aria-label="Select tag generation type"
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
            //
            const cleanText = normalizeEditorNow?.();
            const r = await rt.generate(cleanText === undefined ? {} : { text: cleanText });
            if (!r?.ok) setError(r?.error || "Generation failed");
          }}
        >
          <Icon name="wave" size={18} />
          {rt.busy ? "Generating…" : "Generate Voice"}
        </button>
        <div className="usage">
          This month's usage <b>{quotaText}</b>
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
    { label: "Stability", value: Math.round(vs.stability * 100), display: (v: number) => (v / 100).toFixed(2), set: (v: number) => setVS({ stability: v / 100 }) },
    { label: "Similarity", value: Math.round(vs.similarity_boost * 100), display: (v: number) => (v / 100).toFixed(2), set: (v: number) => setVS({ similarity_boost: v / 100 }) },
    { label: "Style Exaggeration", value: Math.round(vs.style * 100), display: (v: number) => (v / 100).toFixed(2), set: (v: number) => setVS({ style: v / 100 }) },
    { label: "Speed", value: Math.round((vs.speed - 0.5) * 100), display: (v: number) => (0.5 + v / 100).toFixed(2), set: (v: number) => setVS({ speed: 0.5 + v / 100 }) },
  ];
  const resetParams = () =>
    rt.setParams((prev) => ({
      ...prev,
      voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 },
    }));
  return (
    <aside className="params card">
      <h3>
        Generation Parameters
        <button className="params-collapse" type="button" aria-label="Collapse generation parameters" onClick={onCollapse}>›</button>
      </h3>
      <small>Global settings · Does not change per-character voice settings</small>
      <label className="model-field">
        Model
        <select value={p.model_id} onChange={(event) => rt.setParams((prev) => ({ ...prev, model_id: event.target.value }))}>
          {models.map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}
        </select>
        <em>{models.find((m) => m.id === p.model_id)?.desc || "Generation model"}</em>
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
        <span>Speaker Boost</span>
        <button className={vs.use_speaker_boost ? "param-switch on" : "param-switch"} type="button" role="switch" aria-checked={vs.use_speaker_boost} onClick={() => setVS({ use_speaker_boost: !vs.use_speaker_boost })}><i /></button>
      </div>
      <div className="params-divider" />
      <button className="advanced-heading" type="button" onClick={() => setAdvancedOpen((value) => !value)}>
        Advanced options <span>{advancedOpen ? "⌃" : "⌄"}</span>
      </button>
      {advancedOpen && (
        <div className="advanced-grid">
          <label>Language code<input placeholder="en (optional)" value={p.language_code} onChange={(event) => rt.setParams((prev) => ({ ...prev, language_code: event.target.value }))} /></label>
          <label>Text normalization<select value={p.apply_text_normalization} onChange={(event) => rt.setParams((prev) => ({ ...prev, apply_text_normalization: event.target.value }))}><option value="auto">auto</option><option value="on">on</option><option value="off">off</option></select></label>
          <label>Random seed<input placeholder="Leave blank for random" value={p.seed} onChange={(event) => rt.setParams((prev) => ({ ...prev, seed: event.target.value }))} /></label>
        </div>
      )}
      <button className="reset-params" type="button" onClick={resetParams}>Reset to defaults</button>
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
    text: "The hallway was empty; she finally let out the breath she had been holding.",
    voice: "Rachel",
    model: "Eleven v3",
    duration: "00:28",
    createdAt: "11-20 13:42",
    characters: 128,
    filename: "output_01.mp3",
  },
  {
    id: 2,
    text: "Welcome to this episode. Today we are talking about voice and imagination.",
    voice: "Adam",
    model: "Eleven v3",
    duration: "00:18",
    createdAt: "11-20 13:35",
    characters: 96,
    filename: "output_02.mp3",
  },
  {
    id: 3,
    text: "As the city woke, the first light fell on the clock tower of the old station.",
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
  //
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
      showDemoNotice("This record has no playable audio");
      return;
    }
    setSelectedId(record.id);
    if (playingId === record.id) {
      audio.pause();
      setPlayingId(null);
      return;
    }
    //
    const absolute = new URL(rt.urlOf(file), window.location.href).href;
    if (audio.src !== absolute) {
      audio.src = rt.urlOf(file);
      setPlaybackProgress(0);
    }
    void audio
      .play()
      .then(() => setPlayingId(record.id))
      .catch(() => showDemoNotice("Playback failed"));
  };

  const clearHistory = async () => {
    const r = await call("clear_history");
    if (r?.ok) {
      await rt.refreshHistory();
      setQuery("");
      setVoice("all");
      setPlayingId(null);
      setPlaybackProgress(0);
      showDemoNotice("History cleared");
    } else showDemoNotice(r?.error || "Could not clear history");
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
          <span>Generations</span>
          <strong>{String(records.length).padStart(2, "0")}</strong>
          <small>generation records</small>
        </article>
        <article className="history-stat history-stat-cyan">
          <span>Total Audio Duration</span>
          <strong>{formatAudioTime(totalSeconds)}</strong>
          <small>Total duration</small>
        </article>
        <article className="history-stat">
          <span>Credits Left This Month</span>
          <strong>{rt.quota?.unlimited ? "Unlimited" : `${Number(rt.quota?.remaining ?? 0).toLocaleString("en-US")}`}</strong>
          <small>pts · Current account {rt.user?.username || "Local"}</small>
        </article>
      </div>

      <div className="history-body">
        <section className="history-library" aria-labelledby="history-library-title">
          <header className="history-library-header">
            <div>
              <h1 id="history-library-title">All Works</h1>
              <span>Live data</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const r = await call("admin_export_csv", { month: "" });
                if (!r?.ok) { showDemoNotice(r?.error || "Export failed"); return; }
                const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" }));
                const a = document.createElement("a");
                a.href = url; a.download = r.filename || "usage_report.csv"; a.click();
                URL.revokeObjectURL(url);
                showDemoNotice("Report exported");
              }}
            >
              <img className="icon" src="/assets/5aa16.svg" width={18} height={18} alt="" />
              Export Records
            </button>
          </header>

          <div className="history-filters">
            <label className="history-search">
              <Icon name="search" size={18} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search script text or voice"
              />
            </label>
            <label className="history-voice-filter">
              <span className="history-chevron" style={{ top: 12 }} aria-hidden="true">
                <img src="/assets/79194.svg" width={18} height={18} alt="" />
              </span>
              <select value={voice} onChange={(event) => setVoice(event.target.value)}>
                <option value="all">All Voices</option>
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
              Clear History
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
                    aria-label={isPlaying ? `Pause ${record.filename}` : `Play ${record.filename}`}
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
                        ? `${record.files?.length || 0} parts merged`
                        : `${record.voice} · ${record.model}`}
                    </span>
                    <small>
                      {hasMerged
                        ? record.createdAt
                        : `${record.characters} characters · ${record.createdAt}`}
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
                      ↓ Download
                    </button>
                  </div>
                </article>
              );
            })}
            {!visibleRecords.length && (
              <div className="history-empty">
                <strong>{records.length ? "No matching works" : "No generation history yet"}</strong>
                <span>{records.length ? "Try another keyword or voice" : "New audio will appear here"}</span>
              </div>
            )}
          </div>

          <footer className="history-pagination">
            <span>{visibleRecords.length} records</span>
          </footer>
        </section>

        <aside className="history-preview" aria-label="Audio Preview">
          <header>
            <h2>Audio Preview</h2>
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
                aria-label="Audio playback position"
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
                aria-label={playingId === selected.id ? "Pause audio" : "Play audio"}
                onClick={() => togglePlayback(selected)}
              >
                {playingId === selected.id ? (
                  <img src="/assets-cut/pause-navy.svg" width={10} height={15} alt="" />
                ) : (
                  <Icon name="playDark" size={22} />
                )}
              </button>
              <div className="history-excerpt">
                <span>Script Excerpt</span>
                <p>{selected.text}</p>
              </div>
              <div className="history-preview-actions">
                <button
                  type="button"
                  disabled={!selectedDownloadable}
                  onClick={() => selectedDownloadable && rt.download(selectedDownloadable)}
                >
                  <img className="icon" src="/assets/b9716.svg" width={18} height={18} alt="" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    //
                    const wv = (window as any).pywebview;
                    if (wv?.api?.open_folder) {
                      const fr = await wv.api.open_folder(
                        selected.files?.[0]?.name || selected.filename || "",
                      );
                      if (!fr?.ok) showDemoNotice(fr?.error || "Could not open the folder");
                      return;
                    }
                    const r = await call("open_output_folder");
                    if (!r?.ok) showDemoNotice(r?.error || "Could not open output folder");
                  }}
                >
                  <Icon name="folder" size={18} />
                  Open Folder
                </button>
              </div>
            </>
          ) : (
            <div className="history-preview-empty">Select a work to see audio details</div>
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
  const [saveStatus, setSaveStatus] = useState("Connection test and save status appear here. Not tested yet.");
  const set = (key: string) => (value: string) => setForm((prev) => ({ ...prev, [key]: value }));
  const providers = Object.keys(cfg.llm_presets || {});
  //
  //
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
        ? `${type === "eleven" ? "ElevenLabs" : "LLM"} connected. You can save the settings.`
        : r?.error || "Connection test failed",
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
    setSaveStatus(r?.ok ? "Settings saved and applied to this workbench." : r?.error || "Could not save");
  };

  const statusText = (status: "idle" | "testing" | "ready") => {
    if (status === "testing") return "Testing…";
    if (status === "ready") return "Connected";
    return "Not tested · Click Test to check";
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
            <p>Server connections · Admin-only API keys</p>
          </div>
          <span
            className={elevenStatus === "ready" ? "connection-badge ready" : "connection-badge"}
          >
            {elevenStatus === "ready" ? "Connected" : "Not tested"}
          </span>
        </header>

        <div className="connection-fields">
          {canSeeKeys ? (
            <ConnectionField
              label="ElevenLabs API Key (admin only)"
              value={form.api_key}
              placeholder={cfg.api_key ? "Configured · leave blank to keep unchanged" : "Enter ElevenLabs API Key"}
              hint="Get it from ElevenLabs → Profile → API Keys"
              secret
              trailing="eye"
              onChange={set("api_key")}
            />
          ) : (
            <div className="connection-field">
              <span>ElevenLabs API Key</span>
              <div className="connection-input"><input value="Configured by administrator" readOnly aria-label="ElevenLabs API Key" /></div>
              <small>Standard accounts cannot view keys</small>
            </div>
          )}
          <ConnectionField
            label="Network proxy (optional)"
            value={form.proxy}
            placeholder="http://127.0.0.1:7890"
            hint="Leave blank if not using a proxy"
            onChange={set("proxy")}
          />
          <ConnectionField
            label="Audio output folder"
            value={form.output_dir}
            placeholder="D:\\tts_output"
            hint="Generated audio is saved here"
            trailing="folder"
            onChange={set("output_dir")}
          />
        </div>

        <div className="connection-security">
          <img src="/assets/8fcdc.svg" width={22} height={22} alt="" />
          <div>
            <strong>API keys are managed by an administrator</strong>
            <span>Standard accounts cannot view keys. Do not share credentials.</span>
          </div>
        </div>

        <div className="connection-test">
          <button type="button" onClick={() => testConnection("eleven")}>
            <Icon name="link" size={18} />
            Test Connection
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
            <h1>LLM Settings · AI Tags</h1>
            <p>Used by AI to add audio tags automatically</p>
          </div>
        </header>

        <div className="connection-fields ai-fields">
          <ConnectionField
            label="Provider"
            value={form.llm_provider}
            options={providers.length ? providers : [form.llm_provider || "openai"]}
            onChange={set("llm_provider")}
          />
          <ConnectionField label="API Base URL" value={form.llm_base_url} placeholder="https://api.openai.com/v1" onChange={set("llm_base_url")} />
          <ConnectionField label="Model" value={form.llm_model} placeholder="gpt-4o-mini" onChange={set("llm_model")} />
          {canSeeKeys ? (
            <ConnectionField
              label="API Key"
              value={form.llm_api_key}
              placeholder={cfg.llm_api_key ? "Configured · leave blank to keep unchanged" : "Enter AI service API Key"}
              secret
              trailing="eye"
              onChange={set("llm_api_key")}
            />
          ) : (
            <div className="connection-field">
              <span>API Key</span>
              <div className="connection-input"><input value="Admin only" readOnly aria-label="LLM API Key" /></div>
            </div>
          )}
        </div>
        <p className="connection-key-note">Keys are admin-only; uses an OpenAI-compatible API.</p>

        <div className="connection-test cyan">
          <button type="button" onClick={() => testConnection("llm")}>
            <img src="/assets/f7bc2.svg" width={18} height={18} alt="" />
            Test LLM
          </button>
          <span>{statusText(llmStatus)}</span>
        </div>
      </section>

      <section className="connection-footer">
        <img src="/assets/9aac4.svg" width={24} height={24} alt="" />
        <div className="connection-footer-copy">
          <strong>Save Connection & Server Settings</strong>
          <small>{saveStatus}</small>
        </div>
        <span className="connection-admin-badge">
          <img src="/assets/74f99.svg" width={18} height={18} alt="" />
          Admin configuration
        </span>
        <button
          type="button"
          onClick={() => {
            setElevenStatus("idle");
            setLlmStatus("idle");
            setSaveStatus("Discarded unsaved test state.");
          }}
        >
          Cancel
        </button>
        <button
          className="primary"
          type="button"
          onClick={saveSettings}
        >
          <img src="/assets/1d291.svg" width={18} height={18} alt="" />
          Save Settings
        </button>
      </section>
    </div>
  );
}

//
//
//
//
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
    else setError(r?.error || "Incorrect account or password. Please try again.");
  };
  return (
    <main className="login-page">
      <Brand />
      <form className="login-card" onSubmit={submit}>
        <h1>Welcome back</h1>
        <p>Sign in to continue to Voice Studio</p>
        <label>
          Account
          <input value={username} onChange={(event) => setUsername(event.target.value)} autoFocus />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="primary full" type="submit" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <small>Eleven v4 · Secure connection · Per-account history · Monthly quota reset</small>
      </form>
      <div className="login-help">
        Forgot your password? Contact an admin ·{" "}
        <button type="button" onClick={() => rt.notify("Theme options coming soon")}>Switch Theme</button>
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
      rt.notify("This voice has no preview audio");
      return;
    }
    setPreviewingVoice(name);
    const r = await call("fetch_preview", v.preview_url);
    if (!r?.ok) {
      rt.notify(r?.error || "Could not load preview audio");
      setPreviewingVoice(null);
      return;
    }
    const audio = new Audio(rt.urlOf(r.url || r.name || r.file || ""));
    previewAudioRef.current = audio;
    audio.onended = () => {
      setPreviewingVoice(null);
      previewAudioRef.current = null;
    };
    void audio.play().catch(() => rt.notify("Preview playback failed"));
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
      <Modal title="Configure Characters & Voices" close={close} wide variant="role-manager">
        <div className="role-manager-tools">
          <input
            placeholder="Search character name or voice"
            value={roleSearch}
            onChange={(event) => setRoleSearch(event.target.value)}
          />
          <button
            type="button"
            onClick={() => setRoleFilter((value) => (value === "all" ? "used" : "all"))}
          >
            {roleFilter === "all" ? `All ${managerRoles.length}` : "Used"}⌄
          </button>
          <button
            className="primary"
            type="button"
            onClick={() =>
              setManagerRoles((current) => [
                ...current,
                {
                  id: `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
                  name: `Character${String(current.length + 1).padStart(2, "0")}`,
                  voice: "Not set",
                  used: false,
                },
              ])
            }
          >
            + Add Character
          </button>
        </div>
        <div className="role-table-head">
          <span>Character Name</span>
          <span>Status</span>
          <span>Default Voice</span>
          <span>Preview</span>
          <span>Actions</span>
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
                  //
                  //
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
                  //
                  setManagerRoles((current) =>
                    current.map((item) =>
                      item.id === role.id ? { ...item, name: event.target.value } : item,
                    ),
                  )
                }
              />
              <span className={role.used ? "role-used" : "role-unused"}>
                {role.used ? "Used" : "Unused"}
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
                {previewingRole === role.name ? "Stop" : "Preview"}
              </button>
              <button
                className="role-delete"
                type="button"
                aria-label={`Delete ${role.name}`}
                onClick={() => {
                  //
                  if (managerRoles.length <= 1) {
                    rt.notify("Keep at least one character; without one there is no voice to generate with");
                    return;
                  }
                  //
                  setManagerRoles((current) => current.filter((item) => item.id !== role.id));
                  if (previewingRole === role.name) setPreviewingRole(null);
                  if (voiceMenu?.roleName === role.name) setVoiceMenu(null);
                }}
              >
                Delete
              </button>
            </div>
          ))}
          {!filteredManagerRoles.length && <p className="role-empty">No matching characters</p>}
        </div>
        <footer className="role-manager-footer">
          <span>
            {managerRoles.length} characters total
            <small>Character names and voice settings apply to the script editor</small>
          </span>
          <button className="primary" onClick={close}>
            Done
          </button>
        </footer>
        {voiceMenu && (
          <>
            <button
              className="voice-menu-scrim"
              type="button"
              aria-label="Close voice picker"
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
                <strong>Select Voice</strong>
                <span>Assign a default voice for {voiceMenu.roleName}</span>
              </header>
              <label>
                <Icon name="search" size={17} />
                <input
                  autoFocus
                  placeholder="Search name, label or voice_id"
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
                        aria-label={`${favoriteVoices.has(voice.name) ? "Unfavorite" : "Favorite"} ${voice.name}`}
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
                        {previewingVoice === voice.name ? "Stop" : "Preview"}
                      </button>
                    </div>
                  );
                })}
                {!filteredVoiceOptions.length && (
                  <div className="voice-empty-load">
                    <p>
                      {voicesRefreshing
                        ? "Loading voice library from 11labs…"
                        : rt.voices.length
                          ? "No voices found"
                          : "Voice library not loaded yet"}
                    </p>
                    {!voicesRefreshing && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoicesRefreshing(true);
                          void rt.refreshVoices(true).finally(() => setVoicesRefreshing(false));
                        }}
                      >
                        Load voice library from 11labs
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
      <Modal title="Change Password" close={close} variant="password">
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
              rt.notify("Password changed. Please sign in again.");
              close();
            } else rt.notify(r?.error || "Could not change password");
          }}
        >
          <p className="password-subtitle">
            Current account {rt.user?.username || "Local"} · Available to admins and contributors
          </p>
          <label className="password-field current">
            Current password
            <input
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </label>
          <label className="password-field new">
            New password
            <input
              type="password"
              className={passwordsMismatch ? "invalid" : ""}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              aria-invalid={passwordsMismatch}
            />
          </label>
          <label className="password-field confirm">
            Confirm new password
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
              The new passwords do not match. Please try again.
            </div>
          )}
          <footer>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button className="primary" type="submit" disabled={!canChangePassword}>
              Confirm
            </button>
          </footer>
        </form>
      </Modal>
    );
  if (overlay === "theme")
    return (
      <Modal title="Appearance Theme" close={close}>
        <div className="choice-list">
          <button
            type="button"
            className={selectedTheme === "dark" ? "selected" : ""}
            aria-pressed={selectedTheme === "dark"}
            onClick={() => rt.notify("Dark theme coming soon; light theme is currently fixed")}
          >
            <i className="theme-dark" />
            <span>
              <b>Dark · Luminal</b>
              <small>Deep navy · Glow · Dot grid</small>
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
              <b>Default palette</b>
              <small>Light · Original style</small>
            </span>
            {selectedTheme === "light" && <em>✓</em>}
          </button>
        </div>
      </Modal>
    );
  if (overlay === "ai")
    return (
      <Modal title="AI Tag Enhancement" close={close}>
        <p className="modal-subtitle">{aiActionFeedback || "Use the current method and remember the choice"}</p>
        <div className="choice-list">
          <button
            type="button"
            className={aiTagMode === "ai" ? "selected" : ""}
            aria-pressed={aiTagMode === "ai"}
            onClick={() => {
              setAiTagMode("ai");
              void call("save_config", { enhance_mode: "ai" });
              setAiActionFeedback("Switched to AI tags");
            }}
          >
            <span>
              <b>AI Tags</b>
              <small>ElevenLabs official prompt · Requires a model</small>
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
              setAiActionFeedback("Switched to local tags");
            }}
          >
            <span>
              <b>Local Tags</b>
              <small>No setup · Rule-based, template-like</small>
            </span>
            {aiTagMode === "local" && <em>✓</em>}
          </button>
          <button
            type="button"
            onClick={() =>
              setAiActionFeedback(
                onRemoveAllTags() ? "Removed all tags from the text" : "No tags to remove",
              )
            }
          >
            <span>
              <b>Remove All Tags</b>
              <small>Keep the text only, no wording changes</small>
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              setAiActionFeedback(
                onUndoEnhancement() ? "Undid the last tag operation" : "Nothing to undo",
              )
            }
          >
            <span>
              <b>Undo Last Enhancement</b>
              <small>Back to the pre-processing text</small>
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
      <Modal title="Select Voice" close={close}>
        <div className="voice-search">
          <input
            placeholder="Search name, label, or enter a voice_id"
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
            {voicesRefreshing ? "Refreshing…" : "Refresh"}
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
                {favoriteVoices.has(voice.name) ? "Favorited" : "Favorite"}
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  toggleVoicePreview(voice.name);
                }}
              >
                {previewingVoice === voice.name ? "Stop" : "Preview"}
              </button>
            </div>
          ))}
          {!visibleVoices.length && <p className="voice-picker-empty">No matching voices</p>}
        </div>
        <div className="voice-player">
          <b>{activeVoice.name} · Voice Preview</b>
          <button type="button" onClick={() => toggleVoicePreview(activeVoice.name)}>
            {previewingVoice === activeVoice.name ? "Pause" : "Play"}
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
      <Modal title="Quick Tags" close={close}>
        <p className="modal-subtitle">Click a tag to insert it at the cursor, even mid-text</p>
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
            placeholder="Custom tag…"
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
            Insert
          </button>
        </div>
        <p className="modal-note">Tags are inserted as [tag name]; the original text is preserved.</p>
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
          title="Close"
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
    { number: "01", label: "Workbench", page: "studio" },
    { number: "02", label: "Parameters Expanded", page: "studio" },
    { number: "03", label: "Batch Tagging", page: "studio" },
    { number: "04", label: "Character Editing", page: "studio", overlay: "voices" },
    { number: "05", label: "Character Management", page: "studio", overlay: "roles" },
    { number: "06", label: "Sign in", page: "login" },
    { number: "07", label: "Generation History", page: "history" },
    { number: "08", label: "Connection Settings", page: "connections" },
    { number: "09", label: "Account Management", page: "admin" },
    { number: "10", label: "Change Password", page: "studio", overlay: "password" },
    { number: "11", label: "Standard Account Settings", page: "connections" },
    { number: "12", label: "Appearance Theme", page: "studio", overlay: "theme" },
    { number: "13", label: "AI Tags", page: "studio", overlay: "ai" },
    { number: "14", label: "Voice Selection", page: "studio", overlay: "voices" },
    { number: "15", label: "Quick Tags", page: "studio", overlay: "tags" },
  ];

export default function App() {
  const rt = useRuntime();
  const [page, setPage] = useState<Page>("studio");
  const [overlay, setOverlay] = useState<Overlay>(null);
  /* */
  const [onboardPhase, setOnboardPhase] = useState<"none" | "notice" | "demo">("none");
  const [tourVariant, setTourVariant] = useState<TourVariant>("speaker");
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
      //
      if (rt.isHttp && !rt.isAdmin) return <HistoryPage />;
      return <ConnectionsPage />;
    }
    if (page === "voice-lab") return rt.canCreateVoice ? <CreateVoicePage /> : <HistoryPage />;
    //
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

  //
  //
  useEffect(() => {
    //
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
      <Header
        onOverlay={setOverlay}
        onTour={(variant) => {
          setTourVariant(variant);
          setOnboardPhase("demo");
        }}
      />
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
          variant={tourVariant}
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
