/* 重截「新功能演示」底图：在英文版真实 UI 上截 5 个状态，
   并顺便把每步高亮目标的实际位置（相对截图的百分比）写成 spots.json。
   产出目录：引导底图-英文/  （由 英文版预览-生成onbShots.py 压成 webp 内嵌进 src/onbShots.ts） */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import("file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js");
const __dir = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dir, "dist");
const OUT = path.join(__dir, "引导底图-英文");
fs.mkdirSync(OUT, { recursive: true });

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp" };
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
const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true,
  args: ["--no-sandbox", "--no-proxy-server"],
});

/* 必须自包含：evaluateOnNewDocument 会把函数体序列化后注入，引用不到模块作用域 */
const stub = () => {
  const voices = [
    { voice_id: "v1", name: "Alice Voice", category: "cloned", labels: { accent: "american" }, is_verified: true, requires_verification: true },
    { voice_id: "v2", name: "Bob Voice", category: "cloned", labels: { accent: "british" }, is_verified: true, requires_verification: true },
    { voice_id: "v3", name: "Narrator Voice", category: "premade", labels: { accent: "american" }, is_verified: true, requires_verification: false },
    { voice_id: "v5", name: "Victoria Voice", category: "cloned", labels: { accent: "Mature, Reassuring" }, is_verified: true, requires_verification: true },
  ];
  const resp = (method, args) => {
    if (method === "get_config") return { ok: true, user: { username: "jianzhi01", display_name: "Jian Zhi", role: "user" }, speakers: [{ name: "Alice", voice_id: "v1" }, { name: "Victoria", voice_id: "v5" }], voices, voice_id: "v1", enhance_mode: "ai", is_admin: false, can_create_voice: false, can_use_ivc: false, can_use_design: false };
    if (method === "list_voices") return { ok: true, voices };
    if (method === "list_history") return { ok: true, items: [] };
    if (method === "quota_status") return { ok: true, quota: { used: 0, limit: 100000 } };
    if (method === "recognize_speakers") {
      const ids = (args && args[0] && args[0].selected_ids) || [];
      const table = {
        b1: { block_id: "b1", speaker: "Alice", needs_confirmation: false, candidates: [] },
        b2: { block_id: "b2", speaker: "Freya", needs_confirmation: false, candidates: [] },
        b3: { block_id: "b3", speaker: "Eli", needs_confirmation: true, candidates: ["Eli", "Marcus"] },
      };
      return { ok: true, suggestions: ids.map((id) => table[id]).filter(Boolean) };
    }
    return { ok: true };
  };
  window.pywebview = { api: new Proxy({}, { get: (_t, m) => async (...a) => resp(String(m), a) }) };
  try { localStorage.setItem("wb_onboard_speaker-v4", "done"); } catch (e) {}
};

const page = await browser.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR " + e.message));
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 2 });
await page.evaluateOnNewDocument(stub);
await page.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
await new Promise((r) => setTimeout(r, 500));

/* 截图专用：遮罩改纯色（原 backdrop 半透明会透出底下页面）、隐藏更新提示卡、
   修掉一处英文化拼接 bug「CancelSelect all」。只在截图期间生效，不改产物。 */
await page.addStyleTag({ content: ".upd-card,.onb-stage{display:none!important}" });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const click = async (sel) => { await page.evaluate((s) => document.querySelector(s)?.click(), sel); await wait(300); };
const clickText = async (needle) => {
  await page.evaluate((n) => {
    const b = [...document.querySelectorAll(".speaker-recognition-backdrop button, .modal button")]
      .find((x) => (x.textContent || "").trim().includes(n));
    if (!b) throw new Error("button not found: " + n);
    b.click();
  }, needle);
  await wait(350);
};
const patchText = () => page.evaluate(() => {
  document.querySelectorAll(".speaker-recognition-backdrop button").forEach((b) => {
    if ((b.textContent || "").trim() === "CancelSelect all") b.textContent = "Deselect all";
  });
  const bd = document.querySelector(".speaker-recognition-backdrop");
  if (!bd) return;
  bd.style.background = "#F4F2FF";
  /* 这几处英文单复数已在源码修好，但截图跑在旧 dist 上，截图期间同步一下，
     免得底图里留下 "1 blocks" / "1 text blocks"。 */
  const fixes = [
    [/\b1 text blocks\b/g, "1 text block"],
    [/\b1 blocks auto-assigned\b/g, "1 block auto-assigned"],
    [/\b1 blocks need your confirmation\b/g, "1 block needs your confirmation"],
  ];
  const walker = document.createTreeWalker(bd, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    let v = node.nodeValue || "";
    fixes.forEach(([re, to]) => { v = v.replace(re, to); });
    if (v !== node.nodeValue) node.nodeValue = v;
  }
});

/* 1) 走「导入文件 → 识别说话人」流程，拿到 paste 态（带 fileName） */
await page.evaluate(() => {
  const input = document.querySelector('input[type="file"]');
  const dt = new DataTransfer();
  dt.items.add(new File(['"Watch out!" she shouted. "It\'s coming!"'], "chapter.txt", { type: "text/plain" }));
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await wait(350);
await clickText("Identify Speakers");
await page.waitForSelector(".speaker-recognition-modal #sr-source", { timeout: 10000 });
await wait(300);

const spots = {};
async function capture(file, targets) {
  await patchText();
  await wait(120);
  const clip = await page.evaluate(() => {
    const m = document.querySelector(".speaker-recognition-modal").getBoundingClientRect();
    const pad = 20;
    return { x: Math.max(0, m.left - pad), y: Math.max(0, m.top - pad), width: m.width + pad * 2, height: m.height + pad * 2 };
  });
  const pct = await page.evaluate(({ clip, targets }) => {
    const out = {};
    for (const [key, sel] of Object.entries(targets)) {
      const el = document.querySelector(sel);
      if (!el) { out[key] = null; continue; }
      const r = el.getBoundingClientRect();
      out[key] = [
        +(((r.left - clip.x) / clip.width) * 100).toFixed(2),
        +(((r.top - clip.y) / clip.height) * 100).toFixed(2),
        +((r.width / clip.width) * 100).toFixed(2),
        +((r.height / clip.height) * 100).toFixed(2),
      ];
    }
    return out;
  }, { clip, targets });
  await page.screenshot({ path: path.join(OUT, file), clip });
  console.log("shot", file, "clip", JSON.stringify(clip), "spots", JSON.stringify(pct));
  return pct;
}

/* 1-粘贴：文本框 + 切分按钮 */
spots["1-粘贴.png"] = await capture("1-粘贴.png", {
  text: "#sr-source",
  split: '[data-tour="sr-split"]',
});

/* 2-标记：切分后的列表 + AI 按钮 */
await click('[data-tour="sr-split"]');
await page.waitForSelector(".sr-block-list .sr-block", { timeout: 5000 });
await wait(350);
spots["2-标记.png"] = await capture("2-标记.png", {
  ai: '[data-tour="sr-ai"]',
  list: ".sr-block-list",
});

/* 3-AI建议 / 4-发现新角色：跑一次 AI，右侧出现「New characters found」 */
await click('[data-tour="sr-ai"]');
await page.waitForFunction(() => !!document.querySelector(".sr-ai-badge, .sr-new-badge, .sr-success"), { timeout: 10000 });
await wait(500);
spots["3-AI建议.png"] = await capture("3-AI建议.png", {
  panel: ".sr-role-panel",
  discovered: ".sr-discovered",
});
spots["4-发现新角色.png"] = await capture("4-发现新角色.png", {
  panel: ".sr-role-panel",
  discovered: ".sr-discovered",
});

/* 5-确认写回：接受建议进确认页 */
await click('[data-tour="sr-apply"]');
await page.waitForSelector(".sr-confirm-step", { timeout: 8000 });
await wait(350);
spots["5-确认写回.png"] = await capture("5-确认写回.png", {
  apply: ".sr-confirm-step .sr-footer .primary",
  preview: ".sr-preview-list",
});

fs.writeFileSync(path.join(OUT, "spots.json"), JSON.stringify(spots, null, 2), "utf-8");
await browser.close();
server.close();
console.log("ONB_EN_SHOTS_OK");
process.exit(0);
