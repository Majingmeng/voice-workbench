/* 说话人识别交互与截图验证 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import("file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js");
const __dir = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dir, "dist");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const server = http.createServer((req, res) => {
  let url = decodeURIComponent((req.url || "/").split("?")[0]);
  if (url === "/") url = "/index.html";
  const file = path.join(dist, url);
  if (!file.startsWith(dist) || !fs.existsSync(file)) {
    if (url.endsWith(".svg")) { res.writeHead(200, { "Content-Type": "image/svg+xml" }); res.end("<svg/>"); return; }
    res.writeHead(404); res.end("nope"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe", headless: true, args: ["--no-sandbox", "--no-proxy-server"] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
await page.evaluateOnNewDocument(() => {
  globalThis.__aiCalls = [];
  const voices = [
    { voice_id: "v1", name: "Alice Voice", category: "cloned", labels: { accent: "american" }, is_verified: true, requires_verification: true },
    { voice_id: "v2", name: "Bob Voice", category: "cloned", labels: { accent: "british" }, is_verified: true, requires_verification: true },
    { voice_id: "v3", name: "Narrator Voice", category: "premade", labels: { accent: "american" }, is_verified: true, requires_verification: false },
    { voice_id: "v4", name: "Unverified Voice", category: "cloned", labels: { accent: "american" }, is_verified: false, requires_verification: true },
    { voice_id: "v5", name: "Victoria Voice With A Very Long Descriptive Name", category: "cloned", labels: { accent: "Mature, Reassuring, Confident and Extremely Detailed" }, is_verified: true, requires_verification: true },
  ];
  const resp = (method, args) => {
    if (method === "get_config") return { ok: true, user: { username: "jianzhi01", display_name: "兼职01", role: "user" }, speakers: [{ name: "Alice", voice_id: "v1" }, { name: "Victoria", voice_id: "v5" }], voices, voice_id: "v1", enhance_mode: "ai", is_admin: false, can_create_voice: false, can_use_ivc: false, can_use_design: false };
    if (method === "list_voices") return { ok: true, voices };
    if (method === "list_history") return { ok: true, items: [] };
    if (method === "quota_status") return { ok: true, quota: { used: 0, limit: 100000 } };
    if (method === "enhance_text") return new Promise((resolve) => setTimeout(() => resolve({ ok: true, text: "" }), 500));
    if (method === "recognize_speakers") {
      globalThis.__aiCalls.push(args?.[0]);
      const ids = args?.[0]?.selected_ids || [];
      const suggestions = [];
      if (ids.includes("b1")) suggestions.push({ block_id: "b1", speaker: "Alice", needs_confirmation: false, candidates: [] });
      if (ids.includes("b3")) suggestions.push({ block_id: "b3", speaker: "Bob", needs_confirmation: false, candidates: [] });
      return { ok: true, suggestions };
    }
    return { ok: true };
  };
  window.pywebview = { api: new Proxy({}, { get: (_t, m) => async (...args) => resp(String(m), args) }) };
});
await page.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
await new Promise((r) => setTimeout(r, 500));

await page.waitForFunction(() => document.querySelectorAll(".quick-role-buttons .role-chip-name").length >= 2, { timeout: 10000 });
await new Promise((r) => setTimeout(r, 300));
const chipColors = await page.evaluate(() =>
  [...document.querySelectorAll(".quick-role-buttons .role-chip-name")].map((x) => getComputedStyle(x).backgroundColor),
);
if (chipColors.length < 2 || new Set(chipColors).size < 2) throw new Error("角色胶囊仍是同一颜色: " + chipColors.join(","));
await page.screenshot({ path: path.join(__dir, "截图-角色标签-彩色.png") });

async function setEditor(rows, caretLine = 0, caretOffset = 0) {
  await page.evaluate(({ rows, caretLine, caretOffset }) => {
    const ed = document.querySelector(".script-editor");
    ed.replaceChildren(...rows.map((row) => {
      const div = document.createElement("div"); div.className = "script-line";
      if (row.role) { const token = document.createElement("span"); token.className = "speaker-token speaker-1"; token.contentEditable = "false"; token.textContent = row.role + ":"; div.append(token); }
      const body = document.createElement("span"); body.className = "line-text"; body.contentEditable = "true"; body.textContent = row.text; div.append(body); return div;
    }));
    ed.dispatchEvent(new InputEvent("input", { bubbles: true }));
    const body = ed.children[caretLine]?.querySelector(".line-text");
    if (body) {
      const range = document.createRange(); const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT); const node = walker.nextNode();
      if (node) { range.setStart(node, Math.min(caretOffset, node.textContent.length)); range.collapse(true); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range); }
    }
    ed.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  }, { rows, caretLine, caretOffset });
  await new Promise((r) => setTimeout(r, 100));
}

async function openInsert() {
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("插入识别文本"))?.click());
  await new Promise((r) => setTimeout(r, 100));
}
async function fillSource(text) {
  await page.evaluate((value) => { const el = document.querySelector("#sr-source"); const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set; setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); }, text);
}
async function clickText(text) {
  await page.evaluate((needle) => [...document.querySelectorAll(".speaker-recognition-backdrop button")].find((b) => b.textContent.trim() === needle)?.click(), text);
  await new Promise((r) => setTimeout(r, 120));
}

// 1) 首次导入询问 + 粘贴态
await page.evaluate(() => {
  const input = document.querySelector('input[type="file"]');
  const dt = new DataTransfer(); dt.items.add(new File(['"Watch out!" she shouted. "It\'s coming!"'], "chapter.txt", { type: "text/plain" }));
  input.files = dt.files; input.dispatchEvent(new Event("change", { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 250));
const importPrompt = await page.evaluate(() => document.querySelector(".modal")?.innerText.includes("要先识别说话人"));
if (!importPrompt) throw new Error("首次导入没有出现识别询问");
await page.evaluate(() => [...document.querySelectorAll(".modal button")].find((b) => b.textContent.trim() === "识别说话人")?.click());
await new Promise((r) => setTimeout(r, 150));
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-粘贴文本.png") });

// 2) 引号切块
await clickText("切分并继续");
const split = await page.evaluate(() => [...document.querySelectorAll(".sr-block")].map((x) => ({ kind: x.querySelector(".sr-kind")?.textContent.trim(), text: x.querySelector("p")?.textContent })));
console.log("切块:", JSON.stringify(split));
if (split.length !== 3 || split[0].kind !== "对话" || split[1].kind !== "旁白" || split[2].kind !== "对话") throw new Error("引号切块不正确");
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-切分标记.png") });

const roleOverflow = await page.evaluate(() =>
  [...document.querySelectorAll(".sr-role-item")].map((item) => ({
    text: item.innerText,
    overflow: item.scrollWidth > item.clientWidth + 1,
  })),
);
console.log("角色卡溢出:", JSON.stringify(roleOverflow));
if (roleOverflow.some((item) => item.overflow)) throw new Error("角色卡仍有横向溢出");

// 2.0) 修改已有角色音色
await page.evaluate(() => document.querySelector(".sr-role-edit")?.click());
await new Promise((r) => setTimeout(r, 100));
const editTitle = await page.evaluate(() => document.querySelector(".sr-create-modal h2")?.textContent);
if (editTitle !== "修改角色音色") throw new Error("没有打开修改音色窗口");
await page.evaluate(() => [...document.querySelectorAll(".sr-voice-list button")].find((b) => b.textContent.includes("Bob Voice"))?.click());
await clickText("确认修改音色");
const changedVoice = await page.evaluate(() => document.querySelector(".sr-role-item small")?.textContent || "");
console.log("修改音色:", changedVoice);
if (!changedVoice.includes("Bob Voice")) throw new Error("角色音色没有更新");
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-修改音色.png") });

// 2.1) 取消全选 / 恢复全选
await clickText("取消全选");
await new Promise((r) => setTimeout(r, 80));
const cleared = await page.evaluate(() => ({
  checked: document.querySelectorAll(".sr-block input[type=checkbox]:checked").length,
  aiDisabled: [...document.querySelectorAll(".sr-footer-actions button")].find((b) => b.textContent.includes("识别选中的"))?.disabled,
}));
console.log("取消全选:", JSON.stringify(cleared));
if (cleared.checked !== 0 || !cleared.aiDisabled) throw new Error("取消全选没有清空勾选或未禁用 AI 按钮");
await clickText("全选");
await new Promise((r) => setTimeout(r, 80));
const reselected = await page.evaluate(() => document.querySelectorAll(".sr-block input[type=checkbox]:checked").length);
if (reselected !== 3) throw new Error("取消全选后无法恢复全选");

// 3) 未勾选边界 + Shift 部分勾选 + AI 只改勾选块
await page.evaluate(() => [...document.querySelectorAll('.sr-block input[type=checkbox]:checked')].forEach((x) => x.click()));
await new Promise((r) => setTimeout(r, 100));
const emptySelection = await page.evaluate(() => ({ warning: document.querySelector(".sr-warning")?.textContent, primaryDisabled: [...document.querySelectorAll(".mark-footer .primary")].some((b) => b.disabled) }));
if (!emptySelection.warning || !emptySelection.primaryDisabled) throw new Error("未勾选边界状态不正确");
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-未勾选.png") });
await page.click(".sr-block:nth-child(1) input[type=checkbox]");
await page.keyboard.down("Shift");
await page.click(".sr-block:nth-child(3) input[type=checkbox]");
await page.keyboard.up("Shift");
await clickText("AI 识别选中的 2 块");
await new Promise((r) => setTimeout(r, 200));
const ai = await page.evaluate(() => ({ calls: globalThis.__aiCalls, badges: [...document.querySelectorAll(".sr-block")].map((x) => !!x.querySelector(".sr-ai-badge")), texts: [...document.querySelectorAll(".sr-block p")].map((x) => x.textContent) }));
console.log("AI:", JSON.stringify(ai));
if (ai.calls[0].selected_ids.join(",") !== "b1,b3" || ai.badges.join(",") !== "true,false,true") throw new Error("AI 勾选范围不正确");
if (ai.texts[1] !== "she shouted.") throw new Error("AI 改动了未勾选文本");
// AI 建议已有角色要立刻回填下拉；建议新角色时保持未指定并给出提示
const aiApplied = await page.evaluate(() => ({
  assigned: [...document.querySelectorAll(".sr-speaker-select")].map((x) => x.value),
  hint: document.querySelector(".sr-ai-hint")?.textContent || "",
}));
console.log("AI 回填:", JSON.stringify(aiApplied));
if (aiApplied.assigned[0] !== "Alice") throw new Error("AI 建议的已有角色没有回填下拉: " + aiApplied.assigned.join(","));
if (aiApplied.assigned[2] !== "") throw new Error("AI 建议的新角色不应直接绑定");
if (!aiApplied.hint.includes("Bob") || !aiApplied.hint.includes("新角色")) throw new Error("新角色建议提示缺失");
// 识别完成要有可见反馈（顶部绿色条）
const aiSuccess = await page.evaluate(() => document.querySelector(".sr-success")?.textContent || "");
console.log("AI 完成提示:", aiSuccess);
if (!aiSuccess.includes("AI 识别完成") || !aiSuccess.includes("2 块已给出建议")) {
  throw new Error("AI 识别完成缺少可见提示: " + aiSuccess);
}
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-AI建议.png") });

// 4) 新角色 Bob + 旁白绑定，再接受建议并进入确认页
await page.evaluate(() => [...document.querySelectorAll(".sr-discovered button")].find((b) => b.textContent.includes("Bob"))?.click());
await new Promise((r) => setTimeout(r, 100));
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-创建角色.png") });
const unverifiedDisabled = await page.evaluate(() => [...document.querySelectorAll(".sr-voice-list button")].find((b) => b.textContent.includes("Unverified"))?.disabled);
if (!unverifiedDisabled) throw new Error("未验证音色没有禁用");
await page.evaluate(() => [...document.querySelectorAll(".sr-voice-list button")].find((b) => b.textContent.includes("Bob Voice"))?.click());
await clickText("确认创建角色");
await page.select(".sr-block:nth-child(2) .sr-speaker-select", "旁白");
await new Promise((r) => setTimeout(r, 100));
await page.evaluate(() => [...document.querySelectorAll(".sr-voice-list button")].find((b) => b.textContent.includes("Narrator Voice"))?.click());
await clickText("确认创建旁白");
const assigned = await page.evaluate(() => [...document.querySelectorAll(".sr-speaker-select")].map((x) => x.value));
console.log("角色归属:", JSON.stringify(assigned));
if (assigned.join(",") !== "Alice,旁白,Bob") throw new Error("角色绑定结果不正确:" + assigned.join(","));
// 旁白创建后，批量指定和行内下拉都只能出现一个「旁白」
const narratorOptions = await page.evaluate(() => {
  const count = (sel) =>
    [...document.querySelectorAll(sel)].map(
      (s) => [...s.querySelectorAll("option")].filter((o) => o.textContent.trim() === "旁白").length,
    );
  return { bulk: count(".sr-bulk select"), rows: count(".sr-speaker-select") };
});
console.log("旁白选项数量:", JSON.stringify(narratorOptions));
if (narratorOptions.bulk.some((n) => n !== 1)) throw new Error("批量指定出现重复旁白: " + JSON.stringify(narratorOptions.bulk));
if (narratorOptions.rows.some((n) => n !== 1)) throw new Error("说话人下拉出现重复旁白: " + JSON.stringify(narratorOptions.rows));
await clickText("全部接受并继续");
const previewRoles = await page.evaluate(() => [...document.querySelectorAll(".sr-preview-line > span")].map((x) => x.textContent.replace(/:$/, "")));
if (previewRoles.join(",") !== "Alice,旁白,Bob") throw new Error("确认页角色不正确:" + previewRoles.join(","));
// 确认页角色标签也要彩色，且同一角色与顶部快捷区同色
const previewTones = await page.evaluate(() => {
  const chips = [...document.querySelectorAll(".quick-role-buttons .role-chip-name")];
  const byName = Object.fromEntries(chips.map((x) => [x.textContent.trim(), getComputedStyle(x).backgroundColor]));
  const spans = [...document.querySelectorAll(".sr-preview-line > span")];
  return {
    colors: spans.map((x) => getComputedStyle(x).backgroundColor),
    match: spans.map((x) => {
      const name = x.textContent.replace(/:$/, "").trim();
      return byName[name] ? byName[name] === getComputedStyle(x).backgroundColor : "no-chip";
    }),
  };
});
console.log("确认页标签配色:", JSON.stringify(previewTones));
if (new Set(previewTones.colors).size < 2) throw new Error("确认页标签仍是同一颜色: " + previewTones.colors.join(","));
if (previewTones.match.includes(false)) throw new Error("确认页标签与快捷区配色不一致");
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-确认写回.png") });
await clickText("导入到编辑器");
const imported = await page.evaluate(() => [...document.querySelectorAll(".script-line")].map((x) => ({ role: x.querySelector(".speaker-token")?.textContent.replace(/:$/, "") || null, text: x.querySelector(".line-text")?.textContent })));
console.log("导入写回:", JSON.stringify(imported));
if (imported.map((x) => x.role).join(",") !== "Alice,旁白,Bob") throw new Error("写回角色不正确");
// 正文行首角色标签必须与顶部快捷区同色，且不能全紫
const bodyTones = await page.evaluate(() => {
  const chips = [...document.querySelectorAll(".quick-role-buttons .role-chip-name")];
  const byName = Object.fromEntries(chips.map((x) => [x.textContent.trim(), getComputedStyle(x).backgroundColor]));
  const tokens = [...document.querySelectorAll(".script-editor .speaker-token")];
  return tokens.map((x) => {
    const name = x.textContent.replace(/:$/, "").trim();
    const bg = getComputedStyle(x).backgroundColor;
    return { name, bg, chip: byName[name] || null, same: byName[name] === bg };
  });
});
console.log("正文标签配色:", JSON.stringify(bodyTones));
if (new Set(bodyTones.map((x) => x.bg)).size < 2) throw new Error("正文角色标签仍是同一颜色: " + bodyTones.map((x) => x.bg).join(","));
if (bodyTones.some((x) => !x.same)) throw new Error("正文角色标签与快捷区配色不一致");
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-写回结果.png") });

// 5) 一次撤销
await page.focus(".script-editor");
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control");
await new Promise((r) => setTimeout(r, 150));
const undone = await page.evaluate(() => [...document.querySelectorAll(".script-line")].map((x) => x.querySelector(".line-text")?.textContent).join("|"));
if (undone !== "") throw new Error("整批写回未能一次撤销:" + undone);

// 6) 插入位置保持
await setEditor([{ role: null, text: "Hello world" }, { role: null, text: "Second line" }], 0, 5);
await openInsert();
await fillSource('"Inserted." he said.');
await clickText("切分并继续");
await page.select(".sr-block:nth-child(1) .sr-speaker-select", "Alice");
await clickText("插入到光标处");
await clickText("插入到光标处");
const inserted = await page.evaluate(() => [...document.querySelectorAll(".script-line")].map((x) => ({ role: x.querySelector(".speaker-token")?.textContent.replace(/:$/, "") || null, text: x.querySelector(".line-text")?.textContent })));
console.log("光标插入:", JSON.stringify(inserted));
if (inserted[0].text !== "Hello" || inserted[1].role !== "Alice" || inserted[3].text !== "world" || inserted[4].text !== "Second line") throw new Error("没有插入到保存的光标处");

// 7) 取消不创建角色、不写脚本
const beforeCancel = await page.evaluate(() => ({ lines: document.querySelectorAll(".script-line").length, roles: document.querySelectorAll(".role-chip-name").length }));
await openInsert();
await fillSource("Cancel test.");
await clickText("切分并继续");
await page.evaluate(() => document.querySelector(".sr-role-panel-title > button")?.click());
await new Promise((r) => setTimeout(r, 80));
await page.evaluate(() => [...document.querySelectorAll(".sr-voice-list button")].find((b) => b.textContent.includes("Narrator Voice"))?.click());
await clickText("确认创建角色");
await clickText("取消");
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-取消确认.png") });
await clickText("取消识别");
const afterCancel = await page.evaluate(() => ({ lines: document.querySelectorAll(".script-line").length, roles: document.querySelectorAll(".role-chip-name").length }));
console.log("取消检查:", JSON.stringify({ beforeCancel, afterCancel }));
if (JSON.stringify(beforeCancel) !== JSON.stringify(afterCancel)) throw new Error("取消写入了数据");

await page.evaluate(() => window.scrollTo(0, 0));
await new Promise((r) => setTimeout(r, 300));
await page.screenshot({ path: path.join(__dir, "截图-角色标签-彩色.png") });

// 8) AI 标签按钮加载态
await setEditor([{ role: null, text: "Hello world" }], 0, 0);
await page.evaluate(() => document.querySelector(".ai-tag-main")?.click());
await new Promise((r) => setTimeout(r, 100));
const tagLoading = await page.evaluate(() => {
  const button = document.querySelector(".ai-tag-main");
  return { busy: button?.getAttribute("aria-busy"), disabled: button?.disabled, spinner: !!button?.querySelector(".ai-tag-spinner"), text: button?.textContent || "" };
});
console.log("AI 标签加载态:", JSON.stringify(tagLoading));
if (tagLoading.busy !== "true" || !tagLoading.disabled || !tagLoading.spinner) throw new Error("AI 标签按钮没有进入加载态");
await page.screenshot({ path: path.join(__dir, "截图-AI标签-加载中.png") });
await new Promise((r) => setTimeout(r, 600));
const tagDone = await page.evaluate(() => document.querySelector(".ai-tag-main")?.getAttribute("aria-busy"));
if (tagDone === "true") throw new Error("AI 标签按钮加载态没有结束");

// 9) 小窗口（非全屏）下模态框不再裁切底部内容
await page.setViewport({ width: 1100, height: 640 });
await page.reload({ waitUntil: "networkidle2", timeout: 30000 });
await new Promise((r) => setTimeout(r, 400));
await openInsert();
await fillSource(Array.from({ length: 12 }, (_, i) => `"Line ${i + 1}," she said. He nodded.`).join("\n"));
await clickText("切分并继续");
await new Promise((r) => setTimeout(r, 200));
const small = await page.evaluate(() => {
  const modal = document.querySelector(".speaker-recognition-modal");
  const list = document.querySelector(".sr-block-list");
  const footer = document.querySelector(".mark-footer");
  const m = modal.getBoundingClientRect();
  return {
    viewport: innerHeight,
    viewportWidth: innerWidth,
    modalLeft: Math.round(m.left),
    modalRight: Math.round(m.right),
    modalBottom: Math.round(m.bottom),
    footerBottom: Math.round(footer.getBoundingClientRect().bottom),
    listClient: list.clientHeight,
    listScroll: list.scrollHeight - list.clientHeight,
  };
});
console.log("小窗口布局:", JSON.stringify(small));
if (small.modalLeft < -2 || small.modalRight > small.viewportWidth + 2) throw new Error("模态框横向溢出视口: " + JSON.stringify(small));
if (small.modalBottom > small.viewport + 2) throw new Error("模态框超出视口底部: " + JSON.stringify(small));
if (small.footerBottom > small.viewport + 2) throw new Error("底部按钮被裁出视口: " + JSON.stringify(small));
if (small.listClient < 120 || small.listScroll < 60) throw new Error("列表没有可滚动空间: " + JSON.stringify(small));
const lastBlockVisible = await page.evaluate(() => {
  const list = document.querySelector(".sr-block-list");
  list.scrollTop = list.scrollHeight;
  const last = list.querySelector(".sr-block:last-child").getBoundingClientRect();
  const box = list.getBoundingClientRect();
  return last.bottom <= box.bottom + 2;
});
if (!lastBlockVisible) throw new Error("滚动到底后最后一块仍被裁切");
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-小窗口.png") });

// 10) 有未标记块时，确认页必须给出橙色提示
await page.setViewport({ width: 1440, height: 1000 });
await page.reload({ waitUntil: "networkidle2", timeout: 30000 });
await new Promise((r) => setTimeout(r, 400));
await openInsert();
await fillSource('"Only one line." and some narration here.');
await clickText("切分并继续");
await clickText("插入到光标处");
await new Promise((r) => setTimeout(r, 150));
const confirmWarn = await page.evaluate(() => document.querySelector(".sr-confirm-warning")?.textContent?.trim() || "");
console.log("未标记提示:", JSON.stringify(confirmWarn));
if (!confirmWarn || !confirmWarn.includes("2")) throw new Error("确认页没有未指定角色的提示: " + confirmWarn);
await page.screenshot({ path: path.join(__dir, "截图-说话人识别-未标记提示.png") });

await browser.close(); server.close();
console.log("SPEAKER_RECOGNITION_TEST_OK");
process.exit(0);
