/* Figma 334 补设计回稿：A 默认建议 / C 未勾选 / D 窄矮窗 出图 + 关键样式断言 */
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
    if (url.endsWith(".svg")) { res.writeHead(200, { "Content-Type": "image/svg+xml" }); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" rx="4" fill="#8b8fb0"/></svg>'); return; }
    res.writeHead(404); res.end("nope"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe", headless: true, args: ["--no-sandbox", "--no-proxy-server"] });
const page = await browser.newPage();
const log = [];
page.on("pageerror", (e) => log.push("PAGEERROR " + e.message));
await page.setViewport({ width: 1440, height: 1000 });
await page.evaluateOnNewDocument(() => {
  // 不弹上线提醒 / 演示，避免挡住识别弹窗
  try { localStorage.setItem("wb_onboard_speaker-v4", "done"); sessionStorage.setItem("wb_onboard_speaker-v4_later", "1"); } catch {}
  const voices = [
    { voice_id: "v1", name: "Alice Voice", category: "cloned", labels: { accent: "american" }, is_verified: true, requires_verification: true },
    { voice_id: "v2", name: "Bob Voice", category: "cloned", labels: { accent: "british" }, is_verified: true, requires_verification: true },
    { voice_id: "v3", name: "Narrator Voice", category: "premade", labels: { accent: "american" }, is_verified: true, requires_verification: false },
  ];
  const resp = (method, args) => {
    if (method === "get_config") return { ok: true, user: { username: "jianzhi01", display_name: "兼职01", role: "user" }, speakers: [{ name: "Alice", voice_id: "v1" }, { name: "Victoria", voice_id: "v1" }], voices, voice_id: "v1", enhance_mode: "ai", is_admin: false, can_create_voice: false, can_use_ivc: false, can_use_design: false };
    if (method === "list_voices") return { ok: true, voices };
    if (method === "list_history") return { ok: true, items: [] };
    if (method === "quota_status") return { ok: true, quota: { used: 0, limit: 100000 } };
    if (method === "recognize_speakers") {
      const ids = args?.[0]?.selected_ids || [];
      const names = ["Alice", "Eli", "Freya", "小男孩", "Daddy", "旁白"];
      return { ok: true, suggestions: ids.map((id, i) => ({ block_id: id, speaker: names[i % names.length], needs_confirmation: i === 3, candidates: i === 3 ? ["Alice", "Eli"] : [] })) };
    }
    return { ok: true };
  };
  window.pywebview = { api: new Proxy({}, { get: (_t, m) => async (...a) => resp(String(m), a) }) };
});

const shot = async (name) => { await page.screenshot({ path: path.join(__dir, name) }); log.push("shot " + name); };
const clickText = async (needle) => {
  await page.evaluate((n) => [...document.querySelectorAll(".speaker-recognition-backdrop button")].find((b) => b.textContent.trim() === n)?.click(), needle);
  await new Promise((r) => setTimeout(r, 180));
};
const clickContains = async (needle, sel = ".speaker-recognition-backdrop button") => {
  await page.evaluate(({ n, s }) => [...document.querySelectorAll(s)].find((b) => b.textContent.includes(n))?.click(), { n: needle, s: sel });
  await new Promise((r) => setTimeout(r, 220));
};

await page.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
await page.waitForFunction(() => document.querySelectorAll(".quick-role-buttons .role-chip-name").length >= 2, { timeout: 12000 });
await page.evaluate(() => {
  document.querySelector(".upd-card")?.remove();
  document.querySelector(".onb-stage")?.remove();
  // toast 是真实功能反馈，但会浮在底部挡住按钮，出图时隐藏（用 CSS 隐藏，不动 React 的 DOM 树）
  const s = document.createElement("style");
  s.textContent = '[class*="toast"] { display: none !important; }';
  document.head.append(s);
});

// 走「插入识别文本」入口（insert 模式，能同时验证「插入位置已保存」小字）
await clickContains("插入识别文本", "button");
await page.waitForSelector("#sr-source", { timeout: 5000 });
await page.evaluate((value) => {
  const el = document.querySelector("#sr-source");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}, [
  '"Watch out!" she shouted. "It\'s coming!" he said.',
  '"Wait here," Alice whispered. "Daddy!" the boy cried.',
  '"I heard the door," Freya said. "We should go," Eli answered.',
  'her with any and every chance he got, and the long corridor felt smaller than she remembered, the clock louder, every step in the hallway as distinct as if the door had been left open.',
  '"Stay close." "Did anyone see you?" "I will explain everything."',
].join("\n"));
await clickText("切分并继续");
await page.waitForSelector(".sr-block", { timeout: 5000 });
await clickContains("识别选中的", ".mark-footer button");
await new Promise((r) => setTimeout(r, 400));

const A = await page.evaluate(() => {
  const cs = (s) => { const el = document.querySelector(s); return el ? getComputedStyle(el) : null; };
  const bg = (s) => cs(s)?.backgroundColor || null;
  return {
    blocks: document.querySelectorAll(".sr-block").length,
    discovered: document.querySelectorAll(".sr-discovered > button").length,
    successBg: bg(".sr-success"),
    rolePanelBg: bg(".sr-role-panel"),
    rolePanelBorderLeft: cs(".sr-role-panel")?.borderLeftWidth,
    stepBg: bg(".sr-steps span.active"),
    quickBorder: cs(".sr-quick-select button")?.borderTopWidth,
    primaryBg: bg(".mark-footer .sr-button.primary"),
    ghostBorder: cs(".mark-footer .sr-button.ghost")?.borderTopWidth,
    listHead: !!document.querySelector(".sr-list-head"),
    caretSmall: !!document.querySelector(".sr-caret-saved i"),
    discoveredNameFont: cs(".sr-discovered > button > span")?.fontSize,
    discoveredNameWeight: cs(".sr-discovered > button > span")?.fontWeight,
    discoveredSmallFont: cs(".sr-discovered small")?.fontSize,
    discoveredTitleFont: cs(".sr-discovered h4")?.fontSize,
    blockTextFont: cs(".sr-block-body p")?.fontSize,
    blockTextClamp: cs(".sr-block-body p")?.webkitLineClamp,
    blockTextDisplay: cs(".sr-block-body p")?.display,
    textNotClipped: (() => { const p = document.querySelector(".sr-block-body p"); return p ? p.scrollHeight <= p.clientHeight + 1 : false; })(),
    rowGap: cs(".sr-block")?.rowGap,
    blockRadius: cs(".sr-block")?.borderRadius,
    unselectedBgs: [...new Set([...document.querySelectorAll(".sr-block:not(.selected)")].map((r) => getComputedStyle(r).backgroundColor))],
    selectedBg: (() => { const s = document.querySelector(".sr-block.selected"); return s ? getComputedStyle(s).backgroundColor : null; })(),
    selectedBorderBottom: (() => { const s = document.querySelector(".sr-block.selected"); return s ? getComputedStyle(s).borderBottomColor : null; })(),
    selLine: (() => { const s = document.querySelector(".sr-block.selected"); if (!s) return null; const b = getComputedStyle(s, "::before"); return { width: b.width, top: b.top, bottom: b.bottom, radius: b.borderRadius, bg: b.backgroundColor }; })(),
    continuousSelection: (() => { const rows = [...document.querySelectorAll(".sr-block")]; for (let i = 0; i < rows.length - 1; i++) { if (rows[i].classList.contains("selected") && rows[i + 1].classList.contains("selected")) { const a = rows[i].getBoundingClientRect(), b = rows[i + 1].getBoundingClientRect(); return { found: true, gap: Math.round(b.top - a.bottom), sameBg: getComputedStyle(rows[i]).backgroundColor === getComputedStyle(rows[i + 1]).backgroundColor }; } } return { found: false }; })(),
    aiBadge: (() => { const b = document.querySelector(".sr-ai-badge:not(.pending)"); if (!b) return null; const s = getComputedStyle(b); return { text: b.textContent, display: s.display, bg: s.backgroundColor, color: s.color, font: s.fontSize }; })(),
    boundSelect: (() => { const b = document.querySelector(".sr-speaker-select.bound"); if (!b) return null; const s = getComputedStyle(b); return { bg: s.backgroundColor, border: s.borderTopColor, color: s.color, font: s.fontSize }; })(),
    maxBadgesPerRow: Math.max(0, ...[...document.querySelectorAll(".sr-block-body p")].map((p) => p.querySelectorAll(".sr-ai-badge, .sr-new-badge").length)),
    modal: (() => { const m = document.querySelector(".speaker-recognition-modal").getBoundingClientRect(); return [Math.round(m.width), Math.round(m.height)]; })(),
  };
});
log.push("A " + JSON.stringify(A));
if (A.successBg !== "rgb(240, 234, 255)") throw new Error("AI 完成条不是浅紫: " + A.successBg);
if (A.rolePanelBg !== "rgb(255, 255, 255)") throw new Error("右栏不是白底: " + A.rolePanelBg);
if (A.rolePanelBorderLeft !== "1px") throw new Error("右栏缺少左分隔线: " + A.rolePanelBorderLeft);
if (A.stepBg !== "rgba(0, 0, 0, 0)") throw new Error("步骤条还是胶囊底: " + A.stepBg);
if (A.quickBorder !== "0px") throw new Error("快捷选择还是边框按钮: " + A.quickBorder);
if (A.primaryBg !== "rgb(113, 57, 255)") throw new Error("主按钮不是紫色实心: " + A.primaryBg);
if (A.ghostBorder !== "0px") throw new Error("取消/清除建议不是文字按钮: " + A.ghostBorder);
if (!A.listHead || !A.caretSmall) throw new Error("列名行或保存状态点缺失");
if (A.blocks < 6) throw new Error("切块数量不足，列表看不出效果");
if (A.blockTextClamp !== "none") throw new Error("原文仍被折叠: " + A.blockTextClamp);
if (!A.textNotClipped) throw new Error("长段落仍被裁切（hover 才展开的旧行为）");
if (A.discoveredNameFont !== "13px" || A.discoveredNameWeight !== "700") throw new Error("新角色名字号/字重不是 13px Bold: " + A.discoveredNameFont + " / " + A.discoveredNameWeight);
if (A.discoveredSmallFont !== "10px") throw new Error("块数小字字号不对: " + A.discoveredSmallFont);
/* Figma 341:3152 连续表格行 / 连续选中 / 徽标 / 已绑定下拉 */
if (A.rowGap !== "3px") throw new Error("行内间距不是 3px: " + A.rowGap);
if (A.blockRadius !== "0px") throw new Error("列表行仍有圆角，会切断连续选中线: " + A.blockRadius);
if (A.selectedBg !== "rgb(251, 249, 255)") throw new Error("选中行底色不是 #FBF9FF: " + A.selectedBg);
if (!A.continuousSelection.found) throw new Error("没有连续选中行，无法验证连续效果");
if (Math.abs(A.continuousSelection.gap) > 0) throw new Error("连续选中行之间有间隙: " + A.continuousSelection.gap);
if (!A.continuousSelection.sameBg) throw new Error("连续选中行背景不连成一片");
if (A.selLine?.bottom !== "-1px" || A.selLine?.radius !== "0px" || A.selLine?.width !== "2px") throw new Error("连续选中强调线未跨过分隔线: " + JSON.stringify(A.selLine));
if (A.aiBadge?.text !== "AI 建议" || A.aiBadge?.bg !== "rgb(240, 234, 255)") throw new Error("AI 建议徽标未按 341:3161 还原: " + JSON.stringify(A.aiBadge));
if (A.boundSelect?.bg !== "rgb(240, 234, 255)" || A.boundSelect?.border !== "rgb(203, 184, 255)") throw new Error("已绑定说话人下拉未按 341:3165 还原: " + JSON.stringify(A.boundSelect));
if (A.maxBadgesPerRow > 1) throw new Error("单行仍显示多个状态徽标: " + A.maxBadgesPerRow);
await shot("figma-A-默认建议.png");

// B · 部分连续选中：直接对照用户图 3（Figma 连续选中）/ 图 4（旧版断续）
await clickText("取消全选");
await page.evaluate(() => {
  const boxes = [...document.querySelectorAll(".sr-block > input")];
  [3, 4, 5].forEach((i) => boxes[i] && boxes[i].click());
});
await new Promise((r) => setTimeout(r, 220));
const B = await page.evaluate(() => {
  const rows = [...document.querySelectorAll(".sr-block")];
  const sel = rows.map((r, i) => ({ r, i })).filter((x) => x.r.classList.contains("selected"));
  const gaps = sel.slice(1).map((x, k) => Math.round(x.r.getBoundingClientRect().top - sel[k].r.getBoundingClientRect().bottom));
  return {
    selectedIdx: sel.map((x) => x.i),
    consecutive: sel.every((x, k) => k === 0 || x.i === sel[k - 1].i + 1),
    gaps,
    sameBg: sel.every((x) => getComputedStyle(x.r).backgroundColor === getComputedStyle(sel[0].r).backgroundColor),
    unselectedBgs: [...new Set([...document.querySelectorAll(".sr-block:not(.selected)")].map((r) => getComputedStyle(r).backgroundColor))],
  };
});
log.push("B " + JSON.stringify(B));
console.log("B " + JSON.stringify(B));
if (B.selectedIdx.length < 2 || !B.consecutive) throw new Error("没有构造出连续选中行");
if (B.gaps.some((g) => Math.abs(g) > 0)) throw new Error("连续选中行之间有间隙: " + JSON.stringify(B.gaps));
if (!B.sameBg) throw new Error("连续选中行背景不连成一片");
if (B.unselectedBgs.length !== 1 || B.unselectedBgs[0] !== "rgb(255, 255, 255)") throw new Error("未选中行仍有隔行斑马纹: " + JSON.stringify(B.unselectedBgs));
await shot("figma-B-连续选中.png");

// C 未勾选：警告条 + 按钮禁用
await clickText("取消全选");
const C = await page.evaluate(() => ({
  warning: !!document.querySelector(".sr-warning"),
  primaryDisabled: !!document.querySelector(".mark-footer .sr-button.primary")?.disabled,
  aiDisabled: [...document.querySelectorAll(".mark-footer button")].find((b) => b.textContent.includes("识别选中的"))?.disabled,
  unselectedBgs: [...new Set([...document.querySelectorAll(".sr-block:not(.selected)")].map((r) => getComputedStyle(r).backgroundColor))],
}));
log.push("C " + JSON.stringify(C));
if (!C.warning || !C.primaryDisabled || !C.aiDisabled) throw new Error("未勾选状态不对");
if (C.unselectedBgs.length !== 1 || C.unselectedBgs[0] !== "rgb(255, 255, 255)") throw new Error("未选中行仍有隔行斑马纹: " + JSON.stringify(C.unselectedBgs));
await shot("figma-C-未勾选.png");

// D 960×740 窄矮窗
await clickText("全选");
await page.setViewport({ width: 960, height: 740 });
await new Promise((r) => setTimeout(r, 450));
const D = await page.evaluate(() => {
  const box = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height) }; };
  const list = document.querySelector(".sr-block-list");
  const footer = document.querySelector(".mark-footer");
  const modal = document.querySelector(".speaker-recognition-modal");
  return {
    vw: innerWidth, vh: innerHeight,
    modal: box(".speaker-recognition-modal"),
    list: box(".sr-block-list"),
    rolePanel: box(".sr-role-panel"),
    footer: box(".mark-footer"),
    listScroll: list ? list.scrollHeight - list.clientHeight : null,
    footerVisible: footer ? footer.getBoundingClientRect().bottom <= innerHeight + 2 : false,
    roleBelowList: (() => { const l = box(".sr-block-list"), r = box(".sr-role-panel"); return !!(l && r && r.top >= l.bottom - 2); })(),
    discoveredVisible: (() => { const b = document.querySelector(".sr-discovered > button"), p = document.querySelector(".sr-role-panel"); if (!b || !p) return false; const r = b.getBoundingClientRect(), q = p.getBoundingClientRect(); return r.top >= q.top - 2 && r.bottom <= q.bottom + 2 && r.width > 100; })(),
    discoveredCount: document.querySelectorAll(".sr-discovered > button").length,
    discoveredFirst: box(".sr-discovered > button"),
    panelScroll: (() => { const p = document.querySelector(".sr-role-panel"); return p ? { scrollHeight: p.scrollHeight, clientHeight: p.clientHeight, scrollTop: p.scrollTop } : null; })(),
    horizontalOverflow: modal ? modal.getBoundingClientRect().right > innerWidth + 2 : true,
  };
});
log.push("D " + JSON.stringify(D));
console.log("D " + JSON.stringify(D));
await shot("figma-D-窄矮窗.png");
if (D.horizontalOverflow) throw new Error("窄窗下弹窗横向溢出");
if (!D.footerVisible) throw new Error("窄矮窗底部按钮被裁掉");
if (!D.roleBelowList) throw new Error("窄窗下右栏没有移到列表下方");
if (!D.discoveredVisible) throw new Error("窄窗下发现新角色卡片被裁掉");

console.log(log.join("\n"));
await browser.close(); server.close();
console.log("FIGMA_334_SHOT_OK");
