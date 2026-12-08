/* ------------------------------------------------------------------ *
 * 结构化脚本模型（A 方案）
 *
 * 旧架构：整篇一个 contenteditable，DOM 是唯一真相源。插入/删除角色时
 * 「读文本」会过滤空行、清洗字符，而「定位光标」按原始 DOM 行号算，
 * 两套坐标对不上 → 标签跑行、顶字、切错字符。
 *
 * 新架构：脚本 = {role, text}[] 纯数据模型，是唯一真相源。每一行有自己
 * 独立的小 contenteditable，原生打字只在该行文本里发生，永远改不了行数；
 * 插入/删除/粘贴/回车/退格这些「结构操作」全部在数组上做，再按数组重建
 * DOM。行号 = 数组下标，处处一致，从结构上杜绝跑行/顶字/错位。
 * ------------------------------------------------------------------ */

export type ScriptLine = { role: string | null; text: string };
export type Caret = { line: number; offset: number };

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const escapeHtml = (s: string) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Word / 网页粘贴常见的不可见字符统一成半角空格；零宽字符直接删 */
export const cleanInlineText = (value: string) =>
  String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, " ")
    .replace(/[\u200b\u200c\u200d\u2060\ufeff\u00ad]/g, "")
    .replace(/[ \t]{2,}/g, " ");

/** 任意来源文本 → 规范文本行：丢空行、行首尾去空格 */
export const normalizeScriptText = (text: string): string[] =>
  cleanInlineText(text)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** 行首「名字:」拆成角色 + 台词；必须在角色表里，长名字优先 */
export const parseLine = (line: string, roles: string[]): ScriptLine => {
  const text = line.trim();
  for (const name of [...roles].sort((a, b) => b.length - a.length)) {
    const match = text.match(new RegExp(`^${escapeRe(name)}\\s*[:：]\\s*`, "i"));
    if (match) return { role: name, text: text.slice(match[0].length) };
  }
  return { role: null, text };
};

/** 把行中任意位置的「角色:」拆成独立行，覆盖存量脚本 / 手打 / 粘贴 */
export const splitInlineRoles = (lines: string[], roles: string[]): string[] => {
  const names = [...roles].sort((a, b) => b.length - a.length).map(escapeRe);
  if (!names.length) return lines;
  const markRe = new RegExp(`(${names.join("|")})\\s*[:：]\\s*`, "gi");
  const out: string[] = [];
  lines.forEach((line) => {
    const text = line.trim();
    if (!text) return;
    const marks = Array.from(text.matchAll(markRe));
    if (!marks.length) {
      out.push(text);
      return;
    }
    if (marks.length === 1 && (marks[0].index ?? 0) === 0) {
      out.push(text);
      return;
    }
    const head = text.slice(0, marks[0].index ?? 0).trim();
    if (head) out.push(head);
    marks.forEach((mark, i) => {
      const bodyStart = (mark.index ?? 0) + mark[0].length;
      const bodyEnd = i + 1 < marks.length ? marks[i + 1].index ?? text.length : text.length;
      const body = text.slice(bodyStart, bodyEnd).trim();
      out.push(`${mark[1]}: ${body}`.trim());
    });
  });
  return out.filter(Boolean);
};

/** 任意来源文本 → 结构化模型 */
export const textToLines = (text: string, roles: string[]): ScriptLine[] =>
  splitInlineRoles(normalizeScriptText(text), roles).map((line) => parseLine(line, roles));

/** 模型 → 发给 11labs / 导出的纯文本（空行丢弃，角色补成 "名字:"） */
export const linesToText = (lines: ScriptLine[]): string =>
  lines
    .map((line) => {
      const text = cleanInlineText(line.text).trim();
      if (!text && !line.role) return "";
      return line.role ? `${line.role}: ${text}`.trim() : text;
    })
    .filter(Boolean)
    .join("\n");

/** 统计字数：不含角色名、不含换行、不含语气括号外的结构 */
export const countChars = (lines: ScriptLine[]): number =>
  lines.reduce((sum, line) => sum + line.text.replace(/\s/g, "").length, 0);

/** 一行文本 → HTML：转义后把 [语气] 包成绿色胶囊 */
export const renderLineHtml = (text: string): string =>
  escapeHtml(text).replace(/(\[[^\]\n]{1,48}\])/g, '<span class="tone-token">$1</span>');

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
const trimSide = (s: string) => cleanInlineText(s).trim();

/** 在光标行插入角色标签：光标前留原行，光标后跟到新角色行；空行就地变成角色行 */
export const insertRole = (
  lines: ScriptLine[],
  line: number,
  offset: number,
  role: string,
): { lines: ScriptLine[]; caret: Caret } => {
  const next = lines.map((l) => ({ ...l }));
  const li = clamp(line, 0, next.length);
  if (li >= next.length) {
    next.push({ role, text: "" });
    return { lines: next, caret: { line: next.length - 1, offset: 0 } };
  }
  const cur = next[li];
  const before = trimSide(cur.text.slice(0, offset));
  const after = trimSide(cur.text.slice(offset));
  if (!before && !after) {
    // 空行：就地变成角色行，绝不碰相邻行
    next[li] = { role, text: "" };
    return { lines: next, caret: { line: li, offset: 0 } };
  }
  const replacement: ScriptLine[] = [];
  if (before) replacement.push({ role: cur.role, text: before });
  replacement.push({ role, text: after });
  next.splice(li, 1, ...replacement);
  return { lines: next, caret: { line: li + (before ? 1 : 0), offset: 0 } };
};

/** 删除某行的角色标签（台词保留） */
export const removeRole = (lines: ScriptLine[], line: number): ScriptLine[] => {
  const next = lines.map((l) => ({ ...l }));
  if (!next[line]) return next;
  next[line] = { ...next[line], role: null };
  return next;
};

/** 回车：在当前行光标处拆成两行 */
export const splitEnter = (
  lines: ScriptLine[],
  line: number,
  offset: number,
): { lines: ScriptLine[]; caret: Caret } => {
  const next = lines.map((l) => ({ ...l }));
  const li = clamp(line, 0, next.length - 1);
  const cur = next[li] ?? { role: null, text: "" };
  const before = trimSide(cur.text.slice(0, offset));
  const after = trimSide(cur.text.slice(offset));
  next[li] = { role: cur.role, text: before };
  next.splice(li + 1, 0, { role: null, text: after });
  return { lines: next, caret: { line: li + 1, offset: 0 } };
};

/** 行首退格：有角色先删角色；否则并入上一行 */
export const mergeBackspace = (
  lines: ScriptLine[],
  line: number,
  offset: number,
): { lines: ScriptLine[]; caret: Caret; changed: boolean } => {
  const next = lines.map((l) => ({ ...l }));
  const li = clamp(line, 0, next.length - 1);
  const cur = next[li];
  if (!cur) return { lines: next, caret: { line: li, offset: 0 }, changed: false };
  if (offset !== 0) return { lines: next, caret: { line: li, offset }, changed: false };
  if (cur.role) {
    next[li] = { role: null, text: cur.text };
    return { lines: next, caret: { line: li, offset: 0 }, changed: true };
  }
  if (li === 0) return { lines: next, caret: { line: li, offset: 0 }, changed: false };
  const prev = next[li - 1];
  const joined = cleanInlineText(prev.text.trimEnd() + cur.text).trim();
  next[li - 1] = { role: prev.role, text: joined };
  next.splice(li, 1);
  return { lines: next, caret: { line: li - 1, offset: prev.text.trimEnd().length }, changed: true };
};

/** 粘贴：单行纯文本就地插入光标处；带角色或多行则按行插入 */
export const pasteLines = (
  lines: ScriptLine[],
  line: number,
  offset: number,
  pasted: ScriptLine[],
): { lines: ScriptLine[]; caret: Caret } => {
  if (!pasted.length) return { lines: lines.map((l) => ({ ...l })), caret: { line, offset } };
  const next = lines.map((l) => ({ ...l }));
  const li = clamp(line, 0, next.length);
  if (li >= next.length) {
    next.push(...pasted);
    return { lines: next, caret: { line: next.length - 1, offset: next[next.length - 1].text.length } };
  }
  const cur = next[li];
  const before = trimSide(cur.text.slice(0, offset));
  const after = trimSide(cur.text.slice(offset));
  // 单行无角色片段：就地并入当前行，体感与原来一致
  if (pasted.length === 1 && !pasted[0].role) {
    const merged = cleanInlineText(before + pasted[0].text + after).trim();
    next[li] = { role: cur.role, text: merged };
    return {
      lines: next,
      caret: { line: li, offset: (before + pasted[0].text).trim().length },
    };
  }
  const replacement: ScriptLine[] = [];
  if (before) replacement.push({ role: cur.role, text: before });
  replacement.push(...pasted);
  if (after) replacement.push({ role: cur.role, text: after });
  next.splice(li, 1, ...replacement);
  const caretLine = li + (before ? 1 : 0) + pasted.length - 1;
  return { lines: next, caret: { line: caretLine, offset: next[caretLine]?.text.length ?? 0 } };
};

/** 把一组完整脚本行插入到光标处：光标前行/后行保留，插入内容始终独立成行。 */
export const insertLinesAtCaret = (
  lines: ScriptLine[],
  line: number,
  offset: number,
  inserted: ScriptLine[],
): { lines: ScriptLine[]; caret: Caret } => {
  const next = lines.map((l) => ({ ...l }));
  if (!inserted.length) return { lines: next, caret: { line, offset } };
  const li = clamp(line, 0, next.length);
  if (li >= next.length) {
    next.push(...inserted.map((l) => ({ ...l })));
    const last = next.length - 1;
    return { lines: next, caret: { line: last, offset: next[last].text.length } };
  }
  const cur = next[li];
  const before = trimSide(cur.text.slice(0, offset));
  const after = trimSide(cur.text.slice(offset));
  const replacement: ScriptLine[] = [];
  if (before) replacement.push({ role: cur.role, text: before });
  replacement.push(...inserted.map((l) => ({ ...l })));
  if (after || !before) replacement.push({ role: cur.role, text: after });
  next.splice(li, 1, ...replacement);
  const caretLine = li + (before ? 1 : 0) + inserted.length - 1;
  return {
    lines: next,
    caret: { line: caretLine, offset: next[caretLine]?.text.length ?? 0 },
  };
};

/** 取舍：去掉全部 [语气] 胶囊（只删字面量，不动台词） */
export const removeAllTones = (lines: ScriptLine[]): ScriptLine[] =>
  lines.map((l) => ({ ...l, text: cleanInlineText(l.text.replace(/\[[^\]\n]{1,48}\]\s*/g, "")).trim() }));

/** 发送前规范化：把行文本里手打的「角色:」也拆成胶囊行，返回最终文本 */
export const normalizeForSend = (lines: ScriptLine[], roles: string[]): string =>
  linesToText(textToLines(linesToText(lines), roles));

/** 模型快照撤销栈（替代旧的 HTML 快照栈；DOM 重建不会让快照失效） */
export const createModelHistory = () => {
  let past: ScriptLine[][] = [];
  let future: ScriptLine[][] = [];
  let current: ScriptLine[] = [];
  let groupedAt = 0;
  const copy = (ls: ScriptLine[]) => ls.map((l) => ({ ...l }));
  const LIMIT = 120;
  return {
    init(lines: ScriptLine[]) {
      past = [];
      future = [];
      current = copy(lines);
      groupedAt = 0;
    },
    record(lines: ScriptLine[], force = false) {
      const next = copy(lines);
      if (JSON.stringify(next) === JSON.stringify(current)) return;
      const now = Date.now();
      if (!force && groupedAt && now - groupedAt < 700) {
        current = next;
        groupedAt = now;
        return;
      }
      past.push(copy(current));
      if (past.length > LIMIT) past.shift();
      current = next;
      future = [];
      groupedAt = force ? 0 : now;
    },
    back(): ScriptLine[] | null {
      if (!past.length) return null;
      const prev = past.pop()!;
      future.push(copy(current));
      current = copy(prev);
      groupedAt = 0;
      return copy(current);
    },
    forward(): ScriptLine[] | null {
      if (!future.length) return null;
      const next = future.pop()!;
      past.push(copy(current));
      current = copy(next);
      groupedAt = 0;
      return copy(current);
    },
  };
};

/** 从 DOM 读取模型：每个 .script-line = 一个模型行，严格 1:1，不过滤、不跳行 */
export const readModel = (editor: HTMLElement): ScriptLine[] => {
  const rows = Array.from(editor.querySelectorAll<HTMLElement>(":scope > .script-line"));
  return rows.map((row) => {
    const token = row.querySelector<HTMLElement>(":scope > .speaker-token");
    const role = token ? token.textContent!.replace(/:$/, "") : null;
    const body = row.querySelector<HTMLElement>(":scope > .line-text");
    const text = cleanInlineText(body?.textContent ?? "").trim();
    return { role, text };
  });
};

/** 角色标签统一配色：按角色名稳定取色，正文 / 快捷区 / 确认页同色。 */
export const ROLE_TONES = [
  { background: "#F0EAFF", color: "#6132DC" },
  { background: "#E4F7F2", color: "#0F826C" },
  { background: "#FFF3DD", color: "#B87400" },
  { background: "#FDEAF1", color: "#C43C67" },
  { background: "#E7F0FF", color: "#2C63C8" },
  { background: "#E5F7FA", color: "#087D92" },
] as const;

// 按角色名固定分配：同名角色在正文、快捷区、确认页永远是同一颜色，
// 且不受角色列表何时更新影响（新角色刚写回、React 状态还没刷新时也一致）。
const toneAssignments = new Map<string, number>();
let toneCursor = 0;

export const roleTone = (name: string) => {
  let idx = toneAssignments.get(name);
  if (idx === undefined) {
    idx = toneCursor % ROLE_TONES.length;
    toneCursor += 1;
    toneAssignments.set(name, idx);
  }
  return ROLE_TONES[idx];
};

/** 按模型重建 DOM：每行一个独立 contenteditable，行数恒等于数组长度 */
export const renderModel = (editor: HTMLElement, lines: ScriptLine[], _roles: string[]) => {
  const frag = document.createDocumentFragment();
  lines.forEach((line) => {
    const row = document.createElement("div");
    row.className = "script-line";
    if (line.role) {
      const token = document.createElement("span");
      token.className = "speaker-token";
      Object.assign(token.style, roleTone(line.role));
      token.contentEditable = "false";
      token.textContent = `${line.role}:`;
      row.append(token);
    }
    const body = document.createElement("span");
    body.className = "line-text";
    body.contentEditable = "true";
    body.innerHTML = renderLineHtml(line.text);
    row.append(body);
    frag.append(row);
  });
  editor.replaceChildren(frag);
};

/** 光标在某行 editable 文本里的字符偏移（胶囊不计入） */
export const caretOffsetIn = (body: HTMLElement, container: Node, offset: number): number => {
  const range = document.createRange();
  range.selectNodeContents(body);
  try {
    range.setEnd(container, offset);
  } catch {
    return 0;
  }
  return range.toString().replace(/[\u200b\u200c\u200d\u2060\ufeff]/g, "").length;
};

/** 把光标放到指定行的指定字符偏移处 */
export const setCaret = (editor: HTMLElement, line: number, offset: number): boolean => {
  const rows = editor.querySelectorAll<HTMLElement>(":scope > .script-line");
  const row = rows[line];
  const body = row?.querySelector<HTMLElement>(":scope > .line-text");
  if (!body) return false;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, offset);
  let node = walker.nextNode() as Text | null;
  let caretNode: Node = body;
  let caretOffset = 0;
  while (node) {
    const len = node.textContent?.length ?? 0;
    if (remaining <= len) {
      caretNode = node;
      caretOffset = remaining;
      break;
    }
    remaining -= len;
    node = walker.nextNode() as Text | null;
  }
  if (node && remaining <= (node.textContent?.length ?? 0)) {
    caretNode = node;
    caretOffset = remaining;
  } else {
    caretNode = body;
    caretOffset = body.childNodes.length;
  }
  const range = document.createRange();
  try {
    range.setStart(caretNode, caretOffset);
  } catch {
    range.selectNodeContents(body);
    range.collapse(false);
  }
  range.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  return true;
};
