import type { ScriptLine } from "./scriptModel";

export type SpeakerBlockKind = "dialogue" | "narration";

export type SpeakerSuggestion = {
  block_id: string;
  speaker: string;
  needs_confirmation?: boolean;
  candidates?: string[];
};

export type SpeakerBlock = {
  id: string;
  kind: SpeakerBlockKind;
  text: string;
  speaker: string | null;
  ai?: SpeakerSuggestion;
};

const DOUBLE_QUOTES = new Set(['"', "“", "”", "«", "»"]);

//
//
//
const CLOSING_QUOTES = new Set(['"', "”", "»"]);

const isQuote = (ch: string) => DOUBLE_QUOTES.has(ch);

const matchingQuote = (open: string): string => {
  if (open === "“") return "”";
  if (open === "«") return "»";
  return open;
};

const pushBlock = (
  out: SpeakerBlock[],
  kind: SpeakerBlockKind,
  raw: string,
) => {
  const text = raw.trim();
  if (!text) return;
  out.push({
    id: `b${out.length + 1}`,
    kind,
    text,
    speaker: null,
  });
};

/**
 * 按成对双引号切块：引号内为对话候选，引号外为Narration候选。
 * - 支持英文直引号、中文弯引号、法式引号；跨行引号先配对。
 * - 直引号与弯引号混用（如 "Ah…”）按就近闭合处理，严格同族配对仍优先。
 * - 单引号和嵌套引号原样保留，不参与切分。
 * - 未闭合引号按Narration候选保留，绝不丢字。
 * - 只修剪块首尾空白，块内文字、引号和顺序完全保留。
 */
export const splitSpeakerBlocks = (source: string): SpeakerBlock[] => {
  const text = String(source || "").replace(/\r\n?/g, "\n");
  const out: SpeakerBlock[] = [];
  let cursor = 0;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (!isQuote(ch) || (ch === "”" && (i === 0 || !isQuote(text[i - 1])))) {
      i += 1;
      continue;
    }
    const close = matchingQuote(ch);
    let j = i + 1;
    let strictFound = -1;
    let looseFound = -1;
    while (j < text.length) {
      if (text[j] === "\\" && close === '"') {
        j += 2;
        continue;
      }
      if (text[j] === close && strictFound < 0) strictFound = j;
      if (CLOSING_QUOTES.has(text[j])) {
        looseFound = j;
        break;
      }
      j += 1;
    }
    //
    //
    //
    const found =
      looseFound >= 0 && (strictFound < 0 || looseFound <= strictFound)
        ? looseFound
        : strictFound;
    if (found < 0) {
      //
      break;
    }
    pushBlock(out, "narration", text.slice(cursor, i));
    pushBlock(out, "dialogue", text.slice(i, found + 1));
    cursor = found + 1;
    i = found + 1;
  }

  pushBlock(out, "narration", text.slice(cursor));
  return out;
};

export const speakerBlocksToLines = (blocks: SpeakerBlock[]): ScriptLine[] =>
  blocks.map((block) => ({
    role: block.speaker?.trim() || null,
    text: block.text,
  }));
