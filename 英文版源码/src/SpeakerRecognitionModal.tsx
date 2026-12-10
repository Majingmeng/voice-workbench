import { useMemo, useRef, useState } from "react";
import { call } from "./api";
import type { RoleConfig, Voice } from "./runtime";
import { useRuntime } from "./runtime";
import type { Caret, ScriptLine } from "./scriptModel";
import { roleTone } from "./scriptModel";
import {
  splitSpeakerBlocks,
  speakerBlocksToLines,
  type SpeakerBlock,
  type SpeakerSuggestion,
} from "./speakerRecognition";

export type SpeakerRecognitionMode = "import" | "insert";

type Props = {
  mode: SpeakerRecognitionMode;
  initialText?: string;
  fileName?: string;
  savedCaret?: Caret;
  roles: RoleConfig[];
  voices: Voice[];
  onClose: () => void;
  onApply: (lines: ScriptLine[], newRoles: RoleConfig[], updatedRoles: RoleConfig[]) => void;
};

const plural = (n: number, singular: string, irregular?: string) =>
  `${n} ${n === 1 ? singular : (irregular || singular + "s")}`;

const voiceLabel = (voice: Voice) =>
  `${voice.name} · ${voice.labels?.accent || voice.category || "Default"}`;

const voiceUnverified = (voice: Voice) =>
  !!voice.requires_verification && !voice.is_verified;

export default function SpeakerRecognitionModal({
  mode,
  initialText = "",
  fileName,
  savedCaret,
  roles,
  voices,
  onClose,
  onApply,
}: Props) {
  const rt = useRuntime();
  const [step, setStep] = useState<"paste" | "mark" | "confirm">("paste");
  const [source, setSource] = useState(initialText);
  const [blocks, setBlocks] = useState<SpeakerBlock[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const lastSelectedRef = useRef<number | null>(null);
  const [newRoles, setNewRoles] = useState<RoleConfig[]>([]);
  const [discovered, setDiscovered] = useState<string[]>([]);
  const [createName, setCreateName] = useState<string | null>(null);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleVoiceOverrides, setRoleVoiceOverrides] = useState<Record<string, string>>({});
  const [pendingAssignIds, setPendingAssignIds] = useState<string[]>([]);
  const [voiceSearch, setVoiceSearch] = useState("");
  const [createVoiceId, setCreateVoiceId] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSummary, setAiSummary] = useState<{ total: number; filled: number; pending: number; newRoles: number } | null>(null);
  const [error, setError] = useState("");
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  const allRoles = useMemo(
    () =>
      [...roles, ...newRoles].map((role) =>
        roleVoiceOverrides[role.id] ? { ...role, voice: roleVoiceOverrides[role.id] } : role,
      ),
    [roles, newRoles, roleVoiceOverrides],
  );
  const roleNames = allRoles.map((role) => role.name);
  //
  const selectableRoles = allRoles.filter(
    (role, index) =>
      role.name !== "Narration" && allRoles.findIndex((item) => item.name === role.name) === index,
  );
  const editingRole = editingRoleId ? allRoles.find((role) => role.id === editingRoleId) || null : null;
  const selectedBlocks = blocks.filter((block) => selected.has(block.id));
  const markedCount = blocks.filter((block) => block.speaker).length;
  const pendingCount = blocks.filter((block) => block.ai?.needs_confirmation).length;

  const requestClose = () => {
    if (step === "paste") onClose();
    else setShowCancelConfirm(true);
  };

  const filteredVoices = voices.filter((voice) => {
    const q = voiceSearch.trim().toLowerCase();
    if (!q) return true;
    return `${voice.name} ${voice.category || ""} ${voice.labels?.accent || ""} ${voice.labels?.gender || ""}`
      .toLowerCase()
      .includes(q);
  });

  const updateBlock = (id: string, patch: Partial<SpeakerBlock>) => {
    setBlocks((current) => current.map((block) => (block.id === id ? { ...block, ...patch } : block)));
  };

  const beginCreate = (name: string, assignIds: string[] = []) => {
    const clean = name.trim();
    if (!clean) return;
    if (roleNames.includes(clean)) {
      rt.notify(`Character ${clean} already exists`, "info");
      return;
    }
    setCreateName(clean);
    setEditingRoleId(null);
    setPendingAssignIds(assignIds);
    setVoiceSearch("");
    const first = voices.find((voice) => !voiceUnverified(voice));
    setCreateVoiceId(first?.voice_id || "");
    setError("");
  };

  const beginEditVoice = (role: RoleConfig) => {
    const currentName = (role.voice || "").split("·")[0].trim();
    const currentVoice = voices.find((voice) => voice.name.trim() === currentName);
    setCreateName(role.name);
    setEditingRoleId(role.id);
    setPendingAssignIds([]);
    setVoiceSearch("");
    setCreateVoiceId(currentVoice?.voice_id || "");
    setError("");
  };

  const confirmCreate = () => {
    const name = (createName || "").trim();
    const voice = voices.find((item) => item.voice_id === createVoiceId);
    if (!name) return;
    if (!voice) {
      setError("Please choose an available voice");
      return;
    }
    if (voiceUnverified(voice)) {
      setError("Unverified voices cannot be assigned. Choose another one.");
      return;
    }
    if (editingRoleId) {
      const nextVoice = voiceLabel(voice);
      if (newRoles.some((role) => role.id === editingRoleId)) {
        setNewRoles((current) =>
          current.map((role) => (role.id === editingRoleId ? { ...role, voice: nextVoice } : role)),
        );
      } else {
        setRoleVoiceOverrides((current) => ({ ...current, [editingRoleId]: nextVoice }));
      }
      setCreateName(null);
      setEditingRoleId(null);
      setPendingAssignIds([]);
      rt.notify(`Changed the voice for ${name}; takes effect when you confirm the write-back`);
      return;
    }
    if (roleNames.includes(name)) {
      setCreateName(null);
      return;
    }
    const role: RoleConfig = {
      id: `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name,
      voice: voiceLabel(voice),
      used: false,
    };
    setNewRoles((current) => [...current, role]);
    setDiscovered((current) => current.filter((item) => item !== name));
    setBlocks((current) =>
      current.map((block) =>
        pendingAssignIds.includes(block.id) ||
        (block.ai && !block.ai.needs_confirmation && block.ai.speaker === name)
          ? { ...block, speaker: name }
          : block,
      ),
    );
    setPendingAssignIds([]);
    setCreateName(null);
    rt.notify(`Added character ${name}; takes effect when you confirm the write-back`);
  };

  const assignSpeaker = (id: string, speaker: string) => {
    if (speaker === "__new__") {
      beginCreate(`Character${String(allRoles.length + 1).padStart(2, "0")}`);
      return;
    }
    if (speaker === "Narration" && !roleNames.includes("Narration")) {
      beginCreate("Narration", [id]);
      return;
    }
    updateBlock(id, { speaker: speaker || null, ai: undefined });
  };

  const toggleSelected = (index: number, checked: boolean) => {
    const id = blocks[index]?.id;
    if (!id) return;
    setSelected((current) => {
      const next = new Set(current);
      if (checked && lastSelectedRef.current !== null && index > lastSelectedRef.current) {
        for (let i = lastSelectedRef.current; i <= index; i += 1) next.add(blocks[i].id);
      } else if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
    lastSelectedRef.current = index;
  };

  const selectQuick = (kind: "none" | "all" | "unmarked" | "dialogue" | "narration") => {
    const next = new Set<string>();
    blocks.forEach((block) => {
      if (
        kind === "all" ||
        (kind === "unmarked" && !block.speaker) ||
        (kind === "dialogue" && block.kind === "dialogue") ||
        (kind === "narration" && block.kind === "narration")
      ) {
        next.add(block.id);
      }
    });
    setSelected(next);
    lastSelectedRef.current = null;
  };

  const bulkAssign = (speaker: string) => {
    if (!speaker) return;
    if (speaker === "__new__") {
      beginCreate(`Character${String(allRoles.length + 1).padStart(2, "0")}`);
      return;
    }
    if (speaker === "Narration" && !roleNames.includes("Narration")) {
      beginCreate("Narration", selectedBlocks.map((block) => block.id));
      return;
    }
    setBlocks((current) =>
      current.map((block) =>
        selected.has(block.id) ? { ...block, speaker, ai: undefined } : block,
      ),
    );
  };

  const runAi = async () => {
    if (!selectedBlocks.length || aiBusy) return;
    const selectedChars = selectedBlocks.reduce((sum, block) => sum + block.text.length, 0);
    if (selectedChars > 60000) {
      setError(`The selected text is ${selectedChars} characters, over the 60,000-character limit for one AI call. Deselect some blocks or run recognition in batches.`);
      return;
    }
    setAiBusy(true);
    setError("");
    setAiSummary(null);
    const result = await call<{
      ok: boolean;
      error?: string;
      suggestions?: SpeakerSuggestion[];
    }>("recognize_speakers", {
      blocks: blocks.map(({ id, kind, text }) => ({ id, kind, text })),
      selected_ids: selectedBlocks.map((block) => block.id),
      roles: roleNames,
    });
    setAiBusy(false);
    if (!result?.ok) {
      setError("Recognition failed; your pasted text is kept. Retry, or keep labeling manually.");
      return;
    }
    const suggestions = result.suggestions || [];
    const byId = new Map(suggestions.map((item) => [item.block_id, item]));
    setBlocks((current) =>
      current.map((block) => {
        const suggestion = byId.get(block.id);
        if (!suggestion) return block;
        //
        //
        const assignable =
          !suggestion.needs_confirmation && roleNames.includes(suggestion.speaker);
        return { ...block, ai: suggestion, speaker: assignable ? suggestion.speaker : block.speaker };
      }),
    );
    const names = suggestions
      .map((item) => item.speaker)
      .filter((name) => name && !roleNames.includes(name));
    setDiscovered((current) => Array.from(new Set([...current, ...names])));
    if (!suggestions.length) {
      setError("AI returned no usable suggestions. Retry or label manually.");
      return;
    }
    const filled = suggestions.filter(
      (item) => !item.needs_confirmation && roleNames.includes(item.speaker),
    ).length;
    const pending = suggestions.filter((item) => item.needs_confirmation).length;
    const summary = {
      total: suggestions.length,
      filled,
      pending,
      newRoles: new Set(names).size,
    };
    setAiSummary(summary);
    rt.notify(
      `AI recognition done: ${plural(summary.total, "suggestion")} generated, ${plural(summary.filled, "block")} auto-assigned to speakers`,
    );
  };

  const acceptAllAi = (goConfirm = false) => {
    const nextDiscovered = new Set(discovered);
    const next = blocks.map((block) => {
      const suggestion = block.ai;
      if (!suggestion || suggestion.needs_confirmation) return block;
      if (suggestion.speaker === "Narration" && !roleNames.includes("Narration")) {
        nextDiscovered.add("Narration");
        return block;
      }
      if (!roleNames.includes(suggestion.speaker)) {
        nextDiscovered.add(suggestion.speaker);
        return block;
      }
      return { ...block, speaker: suggestion.speaker };
    });
    setBlocks(next);
    setDiscovered(Array.from(nextDiscovered));
    if (goConfirm) {
      setStep("confirm");
      setError("");
    }
  };

  const clearAi = () => {
    setBlocks((current) => current.map((block) => ({ ...block, ai: undefined })));
    setDiscovered([]);
    setAiSummary(null);
  };

  const goConfirm = () => {
    if (!selected.size) return;
    setStep("confirm");
    setError("");
  };

  const confirmApply = () => {
    const lines = speakerBlocksToLines(blocks);
    const updatedRoles = roles
      .filter((role) => roleVoiceOverrides[role.id])
      .map((role) => ({ ...role, voice: roleVoiceOverrides[role.id] }));
    onApply(lines, newRoles, updatedRoles);
  };

  return (
    <div className="speaker-recognition-backdrop" onMouseDown={requestClose}>
      <section
        className={`speaker-recognition-modal sr-mode-${step}`}
        role="dialog"
        aria-modal="true"
        aria-label="Identify Speakers"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="sr-header">
          <div>
            <span className="sr-kicker">SCRIPT TOOLS</span>
            <h2>
              {step === "paste" && "Identify Speakers"}
              {step === "mark" && (blocks.some((block) => block.ai) ? "Identify Speakers · AI suggestions" : "Identify Speakers · Split & label")}
              {step === "confirm" && (mode === "import" ? "Identify Speakers · Confirm import" : "Identify Speakers · Confirm insert")}
            </h2>
            <p>
              {step === "paste" && "Paste plain text in this window; it is split into dialogue and narration blocks by quotation marks."}
              {step === "mark" && `Split into ${blocks.length} blocks by quotes. Assign speakers manually or let AI suggest them.`}
              {step === "confirm" && "Confirm characters and text, then write back standard character tags. The original text and quotes stay unchanged."}
            </p>
            {mode === "insert" && <span className="sr-caret-saved"><i />Insert position saved</span>}
          </div>
          <div className="sr-header-actions">
            <button type="button" onClick={requestClose} aria-label="Close">×</button>
          </div>
        </header>

        <div className="sr-steps">
          <span className={step === "paste" ? "active" : "done"}>1 Paste text</span>
          <i />
          <span className={step === "mark" ? "active" : step === "confirm" ? "done" : ""}>2 Split & label</span>
          <i />
          <span className={step === "confirm" ? "active" : ""}>3 Confirm & write back</span>
        </div>

        {error && <div className="sr-error">{error}</div>}

        {step === "paste" ? (
          <div className="sr-paste-step">
            <label htmlFor="sr-source">Text to identify</label>
            {fileName && <div className="sr-file-filled">{fileName} · Filled in</div>}
            <textarea
              id="sr-source"
              data-tour="sr-source"
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder="Paste the text whose speakers you want to identify here.&#10;Both curly and straight quotes (Chinese and English) are supported; quotes spanning lines are paired first."
              autoFocus
            />
            <div className="sr-paste-meta">
              <span className={source.length > 60000 ? "over" : ""}>
                {source.length} characters · original text and quotes are kept
                {source.length > 60000 ? "(Over the 60,000-character single-call AI limit; run recognition in batches)" : ""}
              </span>
              <span>{mode === "insert" ? "Does not read or pre-fill the editor selection" : "Only the plain text of the chosen file is filled in"}</span>
            </div>
            <footer className="sr-footer">
              <button type="button" className="sr-button ghost" onClick={requestClose}>Cancel</button>
              <button
                type="button"
                className="sr-button primary"
                data-tour="sr-split"
                disabled={!source.trim()}
                onClick={() => {
                  const next = splitSpeakerBlocks(source);
                  if (!next.length) {
                    setError("No text to split");
                    return;
                  }
                  setBlocks(next);
                  setSelected(new Set(next.map((block) => block.id)));
                  setStep("mark");
                  setError("");
                }}
              >
                Split and continue
              </button>
            </footer>
          </div>
        ) : step === "mark" ? (
          <div className="sr-mark-step">
            <div className="sr-mark-main">
              <div className="sr-toolbar">
                <div className="sr-quick-select">
                  <button type="button" onClick={() => selectQuick("all")}>Select all</button>
                  <button type="button" onClick={() => selectQuick("none")}>Deselect all</button>
                  <button type="button" className="sr-quick-accent" onClick={() => selectQuick("unmarked")}>Select unmarked only</button>
                  <button type="button" onClick={() => selectQuick("dialogue")}>Select dialogue only</button>
                  <button type="button" onClick={() => selectQuick("narration")}>Select narration only</button>
                </div>
                <label className="sr-bulk">
                  Bulk assign
                  <select value="" onChange={(event) => bulkAssign(event.target.value)}>
                    <option value="">Choose a character…</option>
                    <option value="Narration">Narration</option>
                    {selectableRoles.map((role) => <option key={role.id} value={role.name}>{role.name}</option>)}
                    <option value="__new__">New Character…</option>
                  </select>
                </label>
              </div>

              {aiSummary && (
                <div className="sr-success" role="status">
                  <span className="sr-success-icon" aria-hidden="true">✓</span>
                  <span>
                    AI recognition done: {plural(aiSummary.total, "block")} suggested
                    {aiSummary.filled > 0 && `, ${plural(aiSummary.filled, "block")} auto-assigned to speakers`}
                    {aiSummary.pending > 0 && `, ${plural(aiSummary.pending, "block")} ${aiSummary.pending === 1 ? "needs" : "need"} your confirmation`}
                    {aiSummary.newRoles > 0 && `, ${plural(aiSummary.newRoles, "new character")} to create and bind`}
                  </span>
                  <button
                    type="button"
                    className="sr-success-close"
                    aria-label="Collapse notice"
                    onClick={() => setAiSummary(null)}
                  >
                    ×
                  </button>
                </div>
              )}

              {!selected.size && (
                <div className="sr-warning">Select the text blocks to process first, or click 'Select all'.</div>
              )}
              <div className="sr-list-head" aria-hidden="true">
                <span>Pick</span><span>Type</span><span>Original & AI suggestion</span><span>Speaker</span>
              </div>
              <div className="sr-block-list">
                {blocks.map((block, index) => (
                  <article
                    key={block.id}
                    className={`sr-block${selected.has(block.id) ? " selected" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(block.id)}
                      onChange={(event) => toggleSelected(index, event.target.checked)}
                      aria-label={`Select block ${index + 1}`}
                    />
                    <div className="sr-block-body">
                      <div className="sr-block-top">
                        <span className={`sr-kind ${block.kind}`}>
                          {block.kind === "dialogue" ? "Dialogue" : "Narration"}
                        </span>
                        <span className="sr-block-id">{block.id}</span>
                      </div>
                      <p>
                        {block.ai && (block.ai.needs_confirmation || roleNames.includes(block.ai.speaker)) && (
                          <span className={`sr-ai-badge${block.ai.needs_confirmation ? " pending" : ""}`}>
                            {block.ai.needs_confirmation ? "To confirm" : "AI suggestion"}
                          </span>
                        )}
                        {block.ai && !block.ai.needs_confirmation && !roleNames.includes(block.ai.speaker) && (
                          <span className="sr-new-badge">New character</span>
                        )}
                        {block.text}
                      </p>
                      {block.ai && !block.ai.needs_confirmation && !roleNames.includes(block.ai.speaker) && (
                        <div className="sr-ai-hint">
                          AI suggestion: {block.ai.speaker} · available after creating and binding a voice
                        </div>
                      )}
                      {block.ai?.needs_confirmation && (
                        <div className="sr-candidates">
                          <span>{(block.ai.candidates || []).length ? "Could be:" : "AI is unsure; pick one from the dropdown manually."}</span>
                          {(block.ai.candidates || []).map((name) => (
                            <button key={name} type="button" onClick={() => assignSpeaker(block.id, name)}>{name}</button>
                          ))}
                        </div>
                      )}
                    </div>
                    <select
                      className={`sr-speaker-select${block.speaker ? " bound" : ""}`}
                      value={block.speaker || ""}
                      onChange={(event) => assignSpeaker(block.id, event.target.value)}
                      aria-label={`Speaker for block ${index + 1}`}
                    >
                      <option value="">Unassigned</option>
                      <option value="Narration">Narration</option>
                      {selectableRoles.map((role) => <option key={role.id} value={role.name}>{role.name}</option>)}
                      <option value="__new__">New Character…</option>
                    </select>
                  </article>
                ))}
              </div>
            </div>

            <aside className="sr-role-panel">
              <div className="sr-role-panel-title">
                <div>
                  <h3>Existing characters</h3>
                  <p>Narration is an ordinary character</p>
                </div>
              </div>
              {!roleNames.includes("Narration") && (
                <div className="sr-narrator-create">
                  <span className="sr-role-dot narrator" />
                  <span><b>Narration not created yet</b><small>Add it as an ordinary character and give it its own voice.</small></span>
                  <button type="button" onClick={() => beginCreate("Narration")}>＋ Add narration</button>
                </div>
              )}
              <div className="sr-role-list">
                {allRoles.map((role, index) => (
                  <div className="sr-role-item" key={role.id}>
                    <span className={`sr-role-dot role-${index % 4}`} />
                    <span><b>{role.name}</b><small>{role.voice}</small></span>
                    <button
                      type="button"
                      className="sr-role-edit"
                      title={`Change voice for ${role.name}`}
                      aria-label={`Change voice for ${role.name}`}
                      onClick={() => beginEditVoice(role)}
                    >
                      Change voice
                    </button>
                  </div>
                ))}
                {!allRoles.length && <p className="sr-empty">No characters yet. Create one from the dropdown on the left.</p>}
              </div>
              {!!discovered.length && (
                <div className="sr-discovered">
                  <h4>New characters found</h4>
                  {discovered.map((name) => (
                    <button key={name} type="button" onClick={() => beginCreate(name)}>
                      <span>{name}<small>{plural(blocks.filter((block) => block.ai?.speaker === name).length, "text block")}</small></span>
                      <em>Create and assign voice</em>
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="sr-new-role-button" data-tour="sr-new-role" onClick={() => beginCreate(`Character${String(allRoles.length + 1).padStart(2, "0")}`)}>＋ New Character</button>
            </aside>

            <footer className="sr-footer mark-footer">
              <div className="sr-stats">
                {blocks.length} blocks · {selected.size} selected · {markedCount} labeled
                {pendingCount > 0 && ` · To confirm ${pendingCount}`}
              </div>
              <div className="sr-footer-actions">
                <button type="button" className="sr-button ghost" onClick={requestClose}>Cancel</button>
                <button type="button" className="sr-button ghost" data-tour="sr-ai" disabled={aiBusy || !selected.size} onClick={runAi}>
                  {aiBusy ? "Recognizing…" : error ? "Retry AI Recognize" : `AI Recognize ${selected.size} selected blocks`}
                </button>
                {blocks.some((block) => block.ai) && (
                  <button type="button" className="sr-button ghost" onClick={clearAi}>Clear suggestions</button>
                )}
                <button
                  type="button"
                  className="sr-button primary"
                  data-tour="sr-apply"
                  disabled={!selected.size}
                  onClick={() => (blocks.some((block) => block.ai) ? acceptAllAi(true) : goConfirm())}
                >
                  {blocks.some((block) => block.ai)
                    ? "Accept all & continue"
                    : mode === "import" ? "Import to editor" : "Insert at cursor"}
                </button>
              </div>
            </footer>
          </div>
        ) : (
          <div className="sr-confirm-step">
            <div className="sr-confirm-summary">
              <span>{mode === "import" ? "First import" : "Insert at saved cursor"}</span>
              <strong>{plural(blocks.length, "text block")} · {markedCount} labeled</strong>
            </div>
            {blocks.length - markedCount > 0 && (
              <div className="sr-confirm-warning">
                <b>{blocks.length - markedCount}</b> blocks have no character assigned. Lines written back without a character tag will continue under the previous character. Go 'Back to labeling' to fill them in.
              </div>
            )}
            <div className="sr-preview-list">
              {blocks.map((block) => (
                <div key={block.id} className="sr-preview-line">
                  <span
                    className={block.speaker ? "" : "unassigned"}
                    style={block.speaker ? roleTone(block.speaker) : undefined}
                  >
                    {block.speaker || "Unassigned"}:
                  </span>
                  <p>{block.text}</p>
                </div>
              ))}
            </div>
            <p className="sr-confirm-note">
              {mode === "import"
                ? `${plural(blocks.length, "text block")} will be imported into the empty editor; this import can be undone in one step.`
                : `${plural(blocks.length, "text block")} will be inserted at the saved cursor; existing text is kept and this insert can be undone in one step.`}
            </p>
            <footer className="sr-footer">
              <button type="button" className="sr-button ghost" onClick={requestClose}>Cancel</button>
              <button type="button" className="sr-button ghost" onClick={() => setStep("mark")}>Back to labeling</button>
              <button type="button" className="sr-button primary" onClick={confirmApply}>
                {mode === "import" ? "Import to editor" : "Insert at cursor"}
              </button>
            </footer>
          </div>
        )}
      </section>

      {createName && (
        <div className="sr-create-backdrop" onMouseDown={() => setCreateName(null)}>
          <section className="sr-create-modal" onMouseDown={(event) => event.stopPropagation()}>
            <header>
              <div>
                <h2>{editingRoleId ? "Change character voice" : "Create character & choose voice"}</h2>
                <p>
                  {editingRoleId
                    ? `Current voice: ${editingRole?.voice || "Unbound"}. Takes effect after you confirm the write-back.`
                    : createName === "Narration"
                      ? "Narration, like any other character, gets its own voice."
                      : "Choose a voice for the new character; it joins the character list only after you confirm."}
                </p>
              </div>
              <button type="button" onClick={() => { setCreateName(null); setEditingRoleId(null); }}>×</button>
            </header>
            <div className="sr-create-name-bar">
              <span><small>Character Name</small><b>{createName}</b></span>
              <em>{editingRoleId ? "Change voice" : "Ordinary character"}</em>
            </div>
            <label htmlFor="sr-voice-search">Select Voice</label>
            <input
              id="sr-voice-search"
              value={voiceSearch}
              onChange={(event) => setVoiceSearch(event.target.value)}
              placeholder="Search voice name or label…"
            />
            <div className="sr-voice-list">
              {filteredVoices.map((voice) => {
                const disabled = voiceUnverified(voice);
                const selectedVoice = createVoiceId === voice.voice_id;
                return (
                  <button
                    key={voice.voice_id}
                    type="button"
                    disabled={disabled}
                    className={selectedVoice ? "selected" : ""}
                    onClick={() => setCreateVoiceId(voice.voice_id)}
                  >
                    <span><b>{voice.name}</b><small>{[voice.labels?.language, voice.labels?.gender, voice.labels?.age, voice.labels?.accent].filter(Boolean).join(" · ") || voice.category || "Default"}</small></span>
                    {disabled ? <em>Unverified</em> : <strong>{selectedVoice ? "✓ Selected" : "Choose"}</strong>}
                  </button>
                );
              })}
              {!filteredVoices.length && <p className="sr-empty">No matching voices</p>}
            </div>
            <footer>
              <span>Selected voice: {voices.find((voice) => voice.voice_id === createVoiceId)?.name || "None"}</span>
              <div>
                <button type="button" onClick={() => { setCreateName(null); setEditingRoleId(null); }}>Back</button>
                <button type="button" className="primary" onClick={confirmCreate}>
                  {editingRoleId ? "Confirm voice change" : createName === "Narration" ? "Confirm narration" : "Confirm character"}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {showCancelConfirm && (
        <div className="sr-cancel-backdrop" onMouseDown={() => setShowCancelConfirm(false)}>
          <section className="sr-cancel-modal" onMouseDown={(event) => event.stopPropagation()}>
            <header><h2>Cancel speaker recognition?</h2></header>
            <p>Nothing is written to the editor, and the characters pending confirmation are not created.</p>
            {mode === "insert" && <div className="sr-cancel-saved">Insert position saved; it stays put when you resume recognition.</div>}
            <footer>
              <span>Editor content stays unchanged</span>
              <div>
                <button type="button" onClick={() => setShowCancelConfirm(false)}>Continue recognition</button>
                <button type="button" className="primary" onClick={onClose}>Cancel recognition</button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
