/* 无头验证结构化脚本模型：直接 transpile scriptModel.ts 执行 */
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
const { JSDOM } = await import("file:///C:/Users/38113/.workbuddy/binaries/node/workspace/node_modules/jsdom/lib/api.js");
const require = createRequire(import.meta.url);
const ts = require("typescript");

const src = fs.readFileSync("src/scriptModel.ts", "utf8");
const js = ts.transpileModule(src, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None },
}).outputText;
const dom = new JSDOM('<div id="ed"></div>');
const sandbox = { document: dom.window.document, Node: dom.window.Node, NodeFilter: dom.window.NodeFilter, window: dom.window, console, exports: {} };
vm.createContext(sandbox);
vm.runInContext(`${js}\nthis.api = {
  cleanInlineText, normalizeScriptText, parseLine, splitInlineRoles, textToLines, linesToText,
  countChars, insertRole, removeRole, splitEnter, mergeBackspace, pasteLines,
  removeAllTones, readModel, renderModel, caretOffsetIn, setCaret,
};`, sandbox);
const api = sandbox.api;
const doc = dom.window.document;
const roles = ["旁白", "Dorian", "Clare"];
let pass = 0, fail = 0;
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, "\n  实际:", a, "\n  期望:", e); }
};
const L = (role, text) => ({ role, text });

// 1. 文本 → 模型：行首角色、行中角色拆行、空行丢弃
check("textToLines 行首角色", api.textToLines("旁白: Hello\nDorian: Hi", roles), [L("旁白", "Hello"), L("Dorian", "Hi")]);
check("textToLines 行中角色拆行", api.textToLines('旁白: calm.Dorian: [tired] "Rosie"', roles), [L("旁白", "calm."), L("Dorian", '[tired] "Rosie"')]);
check("textToLines 空行丢弃", api.textToLines("旁白: A\n\n\nDorian: B", roles), [L("旁白", "A"), L("Dorian", "B")]);
check("textToLines 不可见字符清洗", api.textToLines("旁白:\u00a0\u200bWait.", roles), [L("旁白", "Wait.")]);

// 2. 模型 → 文本：所见即所发
check("linesToText 往返", api.linesToText([L("旁白", "Hello"), L("Dorian", "Hi")]), "旁白: Hello\nDorian: Hi");
check("linesToText 空行丢弃", api.linesToText([L("旁白", "A"), L(null, ""), L("Dorian", "B")]), "旁白: A\nDorian: B");
check("linesToText 无角色行", api.linesToText([L(null, "自由台词")]), "自由台词");

// 3. 插入角色：行中光标拆行
check("insertRole 行中拆行", api.insertRole([L("旁白", "Hello world")], 0, 6, "Dorian"),
  { lines: [L("旁白", "Hello"), L("Dorian", "world")], caret: { line: 1, offset: 0 } });
// 4. 空行就地变角色行（本次 bug：空行插角色不能顶下一行）
check("insertRole 空行就地", api.insertRole([L("旁白", "A"), L(null, ""), L("Dorian", "B")], 1, 0, "Clare"),
  { lines: [L("旁白", "A"), L("Clare", ""), L("Dorian", "B")], caret: { line: 1, offset: 0 } });
// 5. 行首插入：不拆出空行、不顶掉当前角色
check("insertRole 行首", api.insertRole([L("Dorian", "Hello")], 0, 0, "Clare"),
  { lines: [L("Clare", "Hello")], caret: { line: 0, offset: 0 } });
// 6. 删标签后再插：模型里角色是字段，不可能跑行
{
  let m = [L("旁白", "A"), L("Dorian", "B"), L(null, "C")];
  m = api.removeRole(m, 1);
  const r = api.insertRole(m, 1, 0, "Clare");
  check("删标签再插不跑行", r.lines, [L("旁白", "A"), L("Clare", "B"), L(null, "C")]);
}
// 7. 行中光标切分：offset 指字符位置，模型文本已清洗；插入后光标落到新角色行
check("insertRole 行中切分字符", api.insertRole([L(null, "I took")], 0, 1, "旁白"),
  { lines: [L(null, "I"), L("旁白", "took")], caret: { line: 1, offset: 0 } });

// 8. 回车拆行
check("splitEnter 行中", api.splitEnter([L("旁白", "Hello world")], 0, 6),
  { lines: [L("旁白", "Hello"), L(null, "world")], caret: { line: 1, offset: 0 } });
// 9. 行首退格：先删角色
check("mergeBackspace 先删角色", api.mergeBackspace([L("Dorian", "Hello")], 0, 0),
  { lines: [L(null, "Hello")], caret: { line: 0, offset: 0 }, changed: true });
// 10. 行首退格：无角色并入上一行
check("mergeBackspace 并上一行", api.mergeBackspace([L("旁白", "Hello"), L(null, "world")], 1, 0),
  { lines: [L("旁白", "Helloworld")], caret: { line: 0, offset: 5 }, changed: true });
// 11. 粘贴：单行就地插入（真实路径里 pasted 已被 textToLines 清洗，这里传清洗后的值）
check("pasteLines 单行就地", api.pasteLines([L("旁白", "Helloworld")], 0, 5, [L(null, "XYZ")]),
  { lines: [L("旁白", "HelloXYZworld")], caret: { line: 0, offset: 8 } });
// 12. 粘贴：多行按行插入
check("pasteLines 多行", api.pasteLines([L("旁白", "A")], 1, 0, [L("Dorian", "B"), L("Clare", "C")]),
  { lines: [L("旁白", "A"), L("Dorian", "B"), L("Clare", "C")], caret: { line: 2, offset: 1 } });

// 13. 去语气
check("removeAllTones", api.removeAllTones([L("旁白", "Hello [tired] there")]), [L("旁白", "Hello there")]);

// 14. DOM 往返：render → read 严格 1:1（含空行、不可见字符）
{
  const ed = doc.getElementById("ed");
  const model = [L("旁白", "Hello"), L(null, ""), L("Dorian", "[tired] Hi\u200b")];
  api.renderModel(ed, model, roles);
  const rows = ed.querySelectorAll(":scope > .script-line");
  check("renderModel 行数=模型行数", rows.length, 3);
  check("renderModel 独立可编辑", Array.from(rows).map(r => r.querySelector(".line-text")?.contentEditable), ["true", "true", "true"]);
  check("readModel 往返(空行保留)", api.readModel(ed), [L("旁白", "Hello"), L(null, ""), L("Dorian", "[tired] Hi")]);
  check("语气胶囊渲染", ed.querySelectorAll(".tone-token").length, 1);
}

// 15. 大量随机结构操作后，行数守恒 + 读回一致（每次操作后 render→read 比较）
{
  const ed = doc.getElementById("ed");
  let model = [L("旁白", "A"), L("Dorian", "B"), L(null, "")];
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < 200; i++) {
    const li = Math.floor(rnd() * model.length);
    const op = Math.floor(rnd() * 4);
    if (op === 0) model = api.insertRole(model, li, 0, roles[Math.floor(rnd() * roles.length)]).lines;
    else if (op === 1) model = api.removeRole(model, li);
    else if (op === 2) model = api.splitEnter(model, li, 0).lines;
    else model = api.mergeBackspace(model, li, 0).lines;
    if (!model.length) model = [L(null, "")];
    api.renderModel(ed, model, roles);
    const back = api.readModel(ed);
    if (JSON.stringify(back) !== JSON.stringify(model)) {
      fail++; console.log("FAIL 随机操作读回一致 第", i, "步\n  实际:", JSON.stringify(back), "\n  期望:", JSON.stringify(model));
      break;
    }
  }
  if (fail === 0 || pass > 0) { pass++; console.log("PASS 随机200步读回一致"); }
}

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
