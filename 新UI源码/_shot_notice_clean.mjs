/* 重拍公告用的干净截图：只截模态框元素，避开 toast */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import("file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js");

const __dir = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dir, "dist");
const OUT = path.join(__dir, "公告图");
fs.mkdirSync(OUT, { recursive: true });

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
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true,
  args: ["--no-sandbox", "--no-proxy-server"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 2 });
await page.evaluateOnNewDocument(() => {
  const voices = [
    { voice_id: "v1", name: "Alice Voice", category: "cloned", labels: { accent: "american" }, is_verified: true, requires_verification: true },
    { voice_id: "v2", name: "Bob Voice", category: "cloned", labels: { accent: "british" }, is_verified: true, requires_verification: true },
    { voice_id: "v3", name: "Narrator Voice", category: "premade", labels: { accent: "american" }, is_verified: true, requires_verification: false },
    { voice_id: "v4", name: "Unverified Voice", category: "cloned", labels: { accent: "american" }, is_verified: false, requires_verification: true },
  ];
  const resp = (method, args) => {
    if (method === "get_config") return { ok: true, user: { username: "jianzhi01", display_name: "兼职01", role: "user" }, speakers: [{ name: "Alice", voice_id: "v1" }, { name: "Victoria", voice_id: "v2" }], voices, voice_id: "v1", enhance_mode: "ai", is_admin: false, can_create_voice: false, can_use_ivc: false, can_use_design: false };
    if (method === "list_voices") return { ok: true, voices };
    if (method === "list_history") return { ok: true, items: [] };
    if (method === "quota_status") return { ok: true, quota: { used: 0, limit: 100000 } };
    if (method === "recognize_speakers") {
      const ids = args?.[0]?.selected_ids || [];
      const suggestions = [];
      if (ids.includes("b1")) suggestions.push({ block_id: "b1", speaker: "Alice", needs_confirmation: false, candidates: [] });
      if (ids.includes("b2")) suggestions.push({ block_id: "b2", speaker: "旁白", needs_confirmation: false, candidates: [] });
      if (ids.includes("b3")) suggestions.push({ block_id: "b3", speaker: "Bob", needs_confirmation: false, candidates: [] });
      return { ok: true, suggestions };
    }
    return { ok: true };
  };
  window.pywebview = { api: new Proxy({}, { get: (_t, m) => async (...args) => resp(String(m), args) }) };
});
await page.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
await new Promise((r) => setTimeout(r, 600));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shotEl = async (sel, name) => {
  const el = await page.$(sel);
  if (!el) throw new Error("找不到元素 " + sel);
  await el.screenshot({ path: path.join(OUT, name) });
  console.log("shot", name);
};
const clickText = async (text, scope = ".speaker-recognition-backdrop") => {
  await page.evaluate(({ text, scope }) => [...document.querySelectorAll(scope + " button")].find((b) => b.textContent.trim() === text)?.click(), { text, scope });
  await wait(200);
};

// 1) 首次导入 → 识别说话人
await page.evaluate(() => {
  const input = document.querySelector('input[type="file"]');
  const dt = new DataTransfer();
  dt.items.add(new File(['"Watch out!" she shouted. "It\'s coming!"'], "chapter.txt", { type: "text/plain" }));
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await wait(300);
await page.evaluate(() => [...document.querySelectorAll(".modal button")].find((b) => b.textContent.trim() === "识别说话人")?.click());
await wait(300);
await shotEl(".speaker-recognition-modal", "1-粘贴文本.png");

// 2) 切分 → 标记页
await clickText("切分并继续");
await wait(400);
await shotEl(".speaker-recognition-modal", "2-切分标记.png");

// 3) AI 建议（干净，无 toast 遮挡时截）
await clickText("AI 识别选中的 3 块");
await wait(800);
await shotEl(".speaker-recognition-modal", "3-AI建议.png");

// 4) 创建角色窗（打开即截，不确认，避免 toast）
await page.evaluate(() => [...document.querySelectorAll(".sr-discovered button")].find((b) => b.textContent.includes("Bob"))?.click());
await wait(500);
await shotEl(".sr-create-modal", "4-创建角色.png");

// 确认创建 Bob
await page.evaluate(() => [...document.querySelectorAll(".sr-create-modal button")].find((b) => b.textContent.includes("确认创建"))?.click());
await wait(300);
// 再把旁白也建好，让确认页是满状态
await page.select(".sr-block:nth-child(2) .sr-speaker-select", "旁白");
await wait(200);
await page.evaluate(() => [...document.querySelectorAll(".sr-voice-list button")].find((b) => b.textContent.includes("Narrator Voice"))?.click());
await clickText("确认创建旁白");
await wait(200);

const cleanToast = () => page.evaluate(() => document.querySelectorAll(".toast").forEach((e) => e.remove()));
await cleanToast();
await clickText("全部接受并继续");
await wait(700);
await cleanToast();
await wait(150);
await shotEl(".speaker-recognition-modal", "5-确认写回.png");

await browser.close();
server.close();
console.log("NOTICE_SHOTS_OK");
