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

const voiceLabel = (voice: Voice) =>
  `${voice.name} · ${voice.labels?.accent || voice.category || "默认"}`;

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
  // 下拉里「旁白」由固定选项提供，其余角色按名称去重，避免出现两个「旁白」。
  const selectableRoles = allRoles.filter(
    (role, index) =>
      role.name !== "旁白" && allRoles.findIndex((item) => item.name === role.name) === index,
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
      rt.notify(`角色 ${clean} 已存在`, "info");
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
      setError("请选择一个可用音色");
      return;
    }
    if (voiceUnverified(voice)) {
      setError("未验证音色不能绑定，请换一个");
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
      rt.notify(`已修改 ${name} 的音色，确认写回后生效`);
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
    rt.notify(`已添加角色 ${name}，确认写回后生效`);
  };

  const assignSpeaker = (id: string, speaker: string) => {
    if (speaker === "__new__") {
      beginCreate(`角色${String(allRoles.length + 1).padStart(2, "0")}`);
      return;
    }
    if (speaker === "旁白" && !roleNames.includes("旁白")) {
      beginCreate("旁白", [id]);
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
      beginCreate(`角色${String(allRoles.length + 1).padStart(2, "0")}`);
      return;
    }
    if (speaker === "旁白" && !roleNames.includes("旁白")) {
      beginCreate("旁白", selectedBlocks.map((block) => block.id));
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
      setError(`本次勾选的文本共 ${selectedChars} 字符，超过 AI 单次 60000 字符上限。请取消勾选部分块，或分批识别。`);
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
      setError("识别失败，粘贴的原文已保留。可重试，或继续手动标记。");
      return;
    }
    const suggestions = result.suggestions || [];
    const byId = new Map(suggestions.map((item) => [item.block_id, item]));
    setBlocks((current) =>
      current.map((block) => {
        const suggestion = byId.get(block.id);
        if (!suggestion) return block;
        // 建议指向已有角色时直接落到下拉里，用户能马上看到并可修改；
        // 新角色还没建，保持未指定，由右侧「发现新角色」创建并绑定音色。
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
      setError("AI 没有返回可用建议，请重试或手动标记");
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
      `AI 识别完成：${summary.total} 块建议已生成，其中 ${summary.filled} 块已自动填好说话人`,
    );
  };

  const acceptAllAi = (goConfirm = false) => {
    const nextDiscovered = new Set(discovered);
    const next = blocks.map((block) => {
      const suggestion = block.ai;
      if (!suggestion || suggestion.needs_confirmation) return block;
      if (suggestion.speaker === "旁白" && !roleNames.includes("旁白")) {
        nextDiscovered.add("旁白");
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
        aria-label="识别说话人"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="sr-header">
          <div>
            <span className="sr-kicker">SCRIPT TOOLS</span>
            <h2>
              {step === "paste" && "识别说话人"}
              {step === "mark" && (blocks.some((block) => block.ai) ? "识别说话人 · AI 建议" : "识别说话人 · 切分与标记")}
              {step === "confirm" && (mode === "import" ? "识别说话人 · 确认导入" : "识别说话人 · 确认插入")}
            </h2>
            <p>
              {step === "paste" && "在独立窗口内粘贴纯文本，按引号切成对话和旁白候选块。"}
              {step === "mark" && `已按引号切分为 ${blocks.length} 块，可手动指定，也可让 AI 建议。`}
              {step === "confirm" && "确认角色和文本后，写回标准角色标签；原文及引号保持不变。"}
            </p>
            {mode === "insert" && <span className="sr-caret-saved"><i />插入位置已保存</span>}
          </div>
          <div className="sr-header-actions">
            <button type="button" onClick={requestClose} aria-label="关闭">×</button>
          </div>
        </header>

        <div className="sr-steps">
          <span className={step === "paste" ? "active" : "done"}>1 粘贴文本</span>
          <i />
          <span className={step === "mark" ? "active" : step === "confirm" ? "done" : ""}>2 切分与标记</span>
          <i />
          <span className={step === "confirm" ? "active" : ""}>3 确认写回</span>
        </div>

        {error && <div className="sr-error">{error}</div>}

        {step === "paste" ? (
          <div className="sr-paste-step">
            <label htmlFor="sr-source">需要识别的文本</label>
            {fileName && <div className="sr-file-filled">{fileName} · 已填入</div>}
            <textarea
              id="sr-source"
              data-tour="sr-source"
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder="在这里粘贴需要识别说话人的文本。&#10;支持中英文弯引号、直引号；跨行引号会先配对。"
              autoFocus
            />
            <div className="sr-paste-meta">
              <span className={source.length > 60000 ? "over" : ""}>
                {source.length} 字符 · 原文和引号都会保留
                {source.length > 60000 ? "（已超过 AI 单次 6 万字符上限，建议分批识别）" : ""}
              </span>
              <span>{mode === "insert" ? "不会读取或预填编辑器选区" : "仅填入所选文件的纯文本"}</span>
            </div>
            <footer className="sr-footer">
              <button type="button" className="sr-button ghost" onClick={requestClose}>取消</button>
              <button
                type="button"
                className="sr-button primary"
                data-tour="sr-split"
                disabled={!source.trim()}
                onClick={() => {
                  const next = splitSpeakerBlocks(source);
                  if (!next.length) {
                    setError("没有可切分的文本");
                    return;
                  }
                  setBlocks(next);
                  setSelected(new Set(next.map((block) => block.id)));
                  setStep("mark");
                  setError("");
                }}
              >
                切分并继续
              </button>
            </footer>
          </div>
        ) : step === "mark" ? (
          <div className="sr-mark-step">
            <div className="sr-mark-main">
              <div className="sr-toolbar">
                <div className="sr-quick-select">
                  <button type="button" onClick={() => selectQuick("all")}>全选</button>
                  <button type="button" onClick={() => selectQuick("none")}>取消全选</button>
                  <button type="button" className="sr-quick-accent" onClick={() => selectQuick("unmarked")}>仅选未标记</button>
                  <button type="button" onClick={() => selectQuick("dialogue")}>仅选对话</button>
                  <button type="button" onClick={() => selectQuick("narration")}>仅选旁白</button>
                </div>
                <label className="sr-bulk">
                  批量指定
                  <select value="" onChange={(event) => bulkAssign(event.target.value)}>
                    <option value="">选择角色…</option>
                    <option value="旁白">旁白</option>
                    {selectableRoles.map((role) => <option key={role.id} value={role.name}>{role.name}</option>)}
                    <option value="__new__">新建角色…</option>
                  </select>
                </label>
              </div>

              {aiSummary && (
                <div className="sr-success" role="status">
                  <span className="sr-success-icon" aria-hidden="true">✓</span>
                  <span>
                    AI 识别完成：{aiSummary.total} 块已给出建议
                    {aiSummary.filled > 0 && `，${aiSummary.filled} 块已自动填好说话人`}
                    {aiSummary.pending > 0 && `，${aiSummary.pending} 块待你确认`}
                    {aiSummary.newRoles > 0 && `，${aiSummary.newRoles} 个新角色待创建并绑定音色`}
                  </span>
                  <button
                    type="button"
                    className="sr-success-close"
                    aria-label="收起提示"
                    onClick={() => setAiSummary(null)}
                  >
                    ×
                  </button>
                </div>
              )}

              {!selected.size && (
                <div className="sr-warning">请先勾选要处理的文本块，或点「全选」。</div>
              )}
              <div className="sr-list-head" aria-hidden="true">
                <span>选</span><span>类型</span><span>原文与 AI 建议</span><span>说话人</span>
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
                      aria-label={`选择第 ${index + 1} 块`}
                    />
                    <div className="sr-block-body">
                      <div className="sr-block-top">
                        <span className={`sr-kind ${block.kind}`}>
                          {block.kind === "dialogue" ? "对话" : "旁白"}
                        </span>
                        <span className="sr-block-id">{block.id}</span>
                      </div>
                      <p>
                        {block.ai && (block.ai.needs_confirmation || roleNames.includes(block.ai.speaker)) && (
                          <span className={`sr-ai-badge${block.ai.needs_confirmation ? " pending" : ""}`}>
                            {block.ai.needs_confirmation ? "待确认" : "AI 建议"}
                          </span>
                        )}
                        {block.ai && !block.ai.needs_confirmation && !roleNames.includes(block.ai.speaker) && (
                          <span className="sr-new-badge">新角色</span>
                        )}
                        {block.text}
                      </p>
                      {block.ai && !block.ai.needs_confirmation && !roleNames.includes(block.ai.speaker) && (
                        <div className="sr-ai-hint">
                          AI 建议：{block.ai.speaker} · 创建并绑定音色后可用
                        </div>
                      )}
                      {block.ai?.needs_confirmation && (
                        <div className="sr-candidates">
                          <span>{(block.ai.candidates || []).length ? "可能是：" : "AI 拿不准，请在下拉中手动指定。"}</span>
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
                      aria-label={`第 ${index + 1} 块说话人`}
                    >
                      <option value="">未指定</option>
                      <option value="旁白">旁白</option>
                      {selectableRoles.map((role) => <option key={role.id} value={role.name}>{role.name}</option>)}
                      <option value="__new__">新建角色…</option>
                    </select>
                  </article>
                ))}
              </div>
            </div>

            <aside className="sr-role-panel">
              <div className="sr-role-panel-title">
                <div>
                  <h3>已有角色</h3>
                  <p>旁白也是普通角色</p>
                </div>
              </div>
              {!roleNames.includes("旁白") && (
                <div className="sr-narrator-create">
                  <span className="sr-role-dot narrator" />
                  <span><b>旁白尚未创建</b><small>添加为普通角色，并单独绑定音色。</small></span>
                  <button type="button" onClick={() => beginCreate("旁白")}>＋ 添加旁白</button>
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
                      title={`修改 ${role.name} 的音色`}
                      aria-label={`修改 ${role.name} 的音色`}
                      onClick={() => beginEditVoice(role)}
                    >
                      改音色
                    </button>
                  </div>
                ))}
                {!allRoles.length && <p className="sr-empty">还没有角色，可从左侧下拉新建。</p>}
              </div>
              {!!discovered.length && (
                <div className="sr-discovered">
                  <h4>发现新角色</h4>
                  {discovered.map((name) => (
                    <button key={name} type="button" onClick={() => beginCreate(name)}>
                      <span>{name}<small>{blocks.filter((block) => block.ai?.speaker === name).length} 个文本块</small></span>
                      <em>创建并选音色</em>
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="sr-new-role-button" data-tour="sr-new-role" onClick={() => beginCreate(`角色${String(allRoles.length + 1).padStart(2, "0")}`)}>＋ 新建角色</button>
            </aside>

            <footer className="sr-footer mark-footer">
              <div className="sr-stats">
                共 {blocks.length} 块 · 已选 {selected.size} 块 · 已标记 {markedCount} 块
                {pendingCount > 0 && ` · 待确认 ${pendingCount}`}
              </div>
              <div className="sr-footer-actions">
                <button type="button" className="sr-button ghost" onClick={requestClose}>取消</button>
                <button type="button" className="sr-button ghost" data-tour="sr-ai" disabled={aiBusy || !selected.size} onClick={runAi}>
                  {aiBusy ? "识别中…" : error ? "重试 AI 识别" : `AI 识别选中的 ${selected.size} 块`}
                </button>
                {blocks.some((block) => block.ai) && (
                  <button type="button" className="sr-button ghost" onClick={clearAi}>清除建议</button>
                )}
                <button
                  type="button"
                  className="sr-button primary"
                  data-tour="sr-apply"
                  disabled={!selected.size}
                  onClick={() => (blocks.some((block) => block.ai) ? acceptAllAi(true) : goConfirm())}
                >
                  {blocks.some((block) => block.ai)
                    ? "全部接受并继续"
                    : mode === "import" ? "导入到编辑器" : "插入到光标处"}
                </button>
              </div>
            </footer>
          </div>
        ) : (
          <div className="sr-confirm-step">
            <div className="sr-confirm-summary">
              <span>{mode === "import" ? "首次导入" : "插入到已保存光标"}</span>
              <strong>{blocks.length} 个文本块 · {markedCount} 个已标记</strong>
            </div>
            {blocks.length - markedCount > 0 && (
              <div className="sr-confirm-warning">
                还有 <b>{blocks.length - markedCount}</b> 块没有指定角色。写回后这些行不带角色标签，会接在上一个角色后面继续生成。建议点「返回标记」补齐。
              </div>
            )}
            <div className="sr-preview-list">
              {blocks.map((block) => (
                <div key={block.id} className="sr-preview-line">
                  <span
                    className={block.speaker ? "" : "unassigned"}
                    style={block.speaker ? roleTone(block.speaker) : undefined}
                  >
                    {block.speaker || "未指定"}:
                  </span>
                  <p>{block.text}</p>
                </div>
              ))}
            </div>
            <p className="sr-confirm-note">
              {mode === "import"
                ? `${blocks.length} 个文本块将导入空编辑器；本次导入可一次撤销。`
                : `${blocks.length} 个文本块将插入到已保存的光标处；原有文本保留，本次插入可一次撤销。`}
            </p>
            <footer className="sr-footer">
              <button type="button" className="sr-button ghost" onClick={requestClose}>取消</button>
              <button type="button" className="sr-button ghost" onClick={() => setStep("mark")}>返回标记</button>
              <button type="button" className="sr-button primary" onClick={confirmApply}>
                {mode === "import" ? "导入到编辑器" : "插入到光标处"}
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
                <h2>{editingRoleId ? "修改角色音色" : "创建角色并选择音色"}</h2>
                <p>
                  {editingRoleId
                    ? `当前音色：${editingRole?.voice || "未绑定"}。选择新音色后，确认写回时生效。`
                    : createName === "旁白"
                      ? "旁白和其他角色一样，绑定自己的音色。"
                      : "为新角色选择音色，确认后才加入角色列表。"}
                </p>
              </div>
              <button type="button" onClick={() => { setCreateName(null); setEditingRoleId(null); }}>×</button>
            </header>
            <div className="sr-create-name-bar">
              <span><small>角色名称</small><b>{createName}</b></span>
              <em>{editingRoleId ? "修改音色" : "普通角色"}</em>
            </div>
            <label htmlFor="sr-voice-search">选择音色</label>
            <input
              id="sr-voice-search"
              value={voiceSearch}
              onChange={(event) => setVoiceSearch(event.target.value)}
              placeholder="搜索音色名称或标签…"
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
                    <span><b>{voice.name}</b><small>{[voice.labels?.language, voice.labels?.gender, voice.labels?.age, voice.labels?.accent].filter(Boolean).join(" · ") || voice.category || "默认"}</small></span>
                    {disabled ? <em>未验证</em> : <strong>{selectedVoice ? "✓ 已选择" : "选择"}</strong>}
                  </button>
                );
              })}
              {!filteredVoices.length && <p className="sr-empty">没有匹配的音色</p>}
            </div>
            <footer>
              <span>已选音色：{voices.find((voice) => voice.voice_id === createVoiceId)?.name || "未选择"}</span>
              <div>
                <button type="button" onClick={() => { setCreateName(null); setEditingRoleId(null); }}>返回</button>
                <button type="button" className="primary" onClick={confirmCreate}>
                  {editingRoleId ? "确认修改音色" : createName === "旁白" ? "确认创建旁白" : "确认创建角色"}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {showCancelConfirm && (
        <div className="sr-cancel-backdrop" onMouseDown={() => setShowCancelConfirm(false)}>
          <section className="sr-cancel-modal" onMouseDown={(event) => event.stopPropagation()}>
            <header><h2>要取消说话人识别吗？</h2></header>
            <p>取消后不会写入编辑器，也不会创建本次待确认的角色。</p>
            {mode === "insert" && <div className="sr-cancel-saved">插入位置已保存；继续识别时保持原位置。</div>}
            <footer>
              <span>编辑器内容保持不变</span>
              <div>
                <button type="button" onClick={() => setShowCancelConfirm(false)}>继续识别</button>
                <button type="button" className="primary" onClick={onClose}>取消识别</button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
