/* 管理页滚动修复截图验证：mock 接口，900/700 两个视口 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import(
  "file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
);
const __dir = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dir, "dist");

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain" };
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
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

const names = ["yuanjiamiao", "lisinyi", "louhuiju", "xujiayi", "wengyiyan", "dameng",
  "jiaoyuding", "jiangzhiying", "heyun", "liuxingyu", "zhangwenjing", "zhoudehai"];
const users = names.map((n, i) => ({
  id: i + 1, username: n, active: i % 4 !== 3,
  role: i === 5 ? "admin" : "user",
  monthly_limit: [600000, 300000, 60000, 10000, 10000, 0, 60000, 10000, 20000, 30000, 10000, 20000][i],
  total_count: i * 2, voice_ivc: i % 3 === 0, voice_design: i % 3 === 1,
}));
const stats = names.map((n, i) => ({
  username: n, count: [3, 82, 0, 0, 0, 40, 0, 0, 28, 0, 0, 12][i],
  tts_points: [68, 29687, 0, 0, 0, 7049, 0, 0, 33534, 0, 0, 9542][i],
  total_chars: [70, 31498, 0, 0, 0, 7547, 0, 0, 35007, 0, 0, 9988][i],
  voice_count: i < 4 ? [null, null, 2, 1][i] : null,
  voice_points: i < 4 ? [null, null, 832, 416][i] : null,
  points: [68, 29687, 832, 416, 0, 7049, 0, 0, 33534, 0, 0, 9542][i],
  audio_seconds: [65, 36248, 0, 0, 0, 5219, 0, 0, 21553, 0, 0, 5446][i],
}));

const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true, args: ["--no-sandbox", "--no-proxy-server"],
});
const page = await browser.newPage();
await page.evaluateOnNewDocument(() => {
  const resp = (method) => {
    if (method === "get_config") return {
      ok: true,
      user: { username: "dameng", display_name: "管理员", role: "admin" },
      speakers: [{ name: "旁白", voice_id: "v1" }], voices: [{ voice_id: "v1", name: "Rachel" }],
      voice_id: "v1", enhance_mode: "ai", is_admin: true,
      can_create_voice: true, can_use_ivc: true, can_use_design: true,
    };
    if (method === "admin_list_users") return { ok: true, users: globalThis.__users };
    if (method === "admin_stats") return { ok: true, items: globalThis.__stats };
    if (method === "admin_get_settings") return { ok: true, settings: { points_rate: 1, monthly_default_limit: 20000 } };
    if (method === "list_history") return { ok: true, items: [] };
    if (method === "quota_status") return { ok: true, quota: { used: 0, limit: 100 } };
    return { ok: true };
  };
  window.pywebview = { api: new Proxy({}, { get: (_t, method) => async () => resp(String(method)) }) };
});
await page.evaluateOnNewDocument((u, s) => { globalThis.__users = u; globalThis.__stats = s; }, users, stats);
await page.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
await new Promise((r) => setTimeout(r, 600));
await page.evaluate(() => {
  const b = [...document.querySelectorAll(".sidebar button")].find((x) => x.textContent.trim() === "管理");
  if (b) b.click(); else console.log("WARN 未找到管理按钮");
});
await new Promise((r) => setTimeout(r, 800));

const info = await page.evaluate(() => {
  const c = document.querySelector(".content");
  const body = document.querySelector(".admin-usage-body");
  return {
    contentScroll: c ? { sh: c.scrollHeight, ch: c.clientHeight } : null,
    usageBodyScroll: body ? { sh: body.scrollHeight, ch: body.clientHeight } : null,
    totalVisible: !!document.querySelector(".admin-usage-total"),
  };
});
console.log("检查:", JSON.stringify(info, null, 1));

for (const h of [900, 700]) {
  await page.setViewport({ width: 1440, height: h });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: path.join(__dir, `截图-管理页滚动-${h}高.png`) });
  console.log("已截图", h);
  await page.evaluate(() => {
    const c = document.querySelector(".content");
    if (c) c.scrollTop = c.scrollHeight;
  });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: path.join(__dir, `截图-管理页滚动-${h}高-底部.png`) });
  console.log("已截图", h, "底部");
}
await page.evaluate(() => {
  const b = document.querySelector(".admin-usage-body");
  if (b) b.scrollTop = b.scrollHeight;
});
await new Promise((r) => setTimeout(r, 300));
await page.screenshot({ path: path.join(__dir, "截图-管理页滚动-用量表滚到底.png") });
console.log("已截图 用量表滚到底");
await browser.close();
server.close();
process.exit(0);
