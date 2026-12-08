/* 历史页去翻页 + 历史页/连接页高度自适应修复截图验证 */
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

const histItems = Array.from({ length: 15 }, (_, i) => ({
  id: i + 1,
  text: ["你好，我是 Luna。很高兴认识你，让我们一起用声音，把每一个故事讲得更动听。", "夜幕降临，城市的灯火一盏盏亮起。故事，就从这里开始。", "你好，我是 Lillis。很高兴认识你，让我们用声音，把每一个故事讲更动听。"][i % 3],
  voice_name: "VgmuicQF8elChLaVttb",
  model_id: "eleven_v4",
  time: `2026-11-23 1${i % 10}:2${i % 6}:00`,
  total_chars: 26 + i,
  files: [{ name: `20261124_002816_Hi_I_m_Luna_${i + 1}.mp3` }],
}));

const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true, args: ["--no-sandbox", "--no-proxy-server"],
});
const page = await browser.newPage();
await page.evaluateOnNewDocument((items) => {
  const resp = (method) => {
    if (method === "get_config") return {
      ok: true,
      user: { username: "dameng", display_name: "管理员", role: "admin" },
      speakers: [{ name: "旁白", voice_id: "v1" }], voices: [{ voice_id: "v1", name: "Rachel" }],
      voice_id: "v1", enhance_mode: "ai", is_admin: true,
      can_create_voice: true, can_use_ivc: true, can_use_design: true,
    };
    if (method === "list_history") return { ok: true, items };
    if (method === "get_settings") return { ok: true, settings: { api_key_set: true, proxy: "", output_dir: "D:\\tts_output", llm_provider: "deepseek", llm_base_url: "https://api.openai.com/v1", llm_model: "gpt-4o-mini", llm_api_key_set: true } };
    if (method === "quota_status") return { ok: true, quota: { used: 0, limit: 100 } };
    return { ok: true };
  };
  window.pywebview = { api: new Proxy({}, { get: (_t, method) => async () => resp(String(method)) }) };
}, histItems);
await page.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
await new Promise((r) => setTimeout(r, 600));

const clickNav = async (label) => {
  await page.evaluate((l) => {
    const b = [...document.querySelectorAll(".sidebar button")].find((x) => x.textContent.trim() === l);
    if (b) b.click(); else console.log("WARN 未找到", l);
  }, label);
  await new Promise((r) => setTimeout(r, 800));
};
const scrollContent = async () => {
  await page.evaluate(() => { const c = document.querySelector(".content"); if (c) c.scrollTop = c.scrollHeight; });
  await new Promise((r) => setTimeout(r, 300));
};

for (const h of [950, 620]) {
  await page.setViewport({ width: 1440, height: h });

  // 历史页
  await clickNav("历史");
  const hist = await page.evaluate(() => {
    const c = document.querySelector(".content");
    return {
      pagerButtons: [...document.querySelectorAll(".history-pagination button")].length,
      count: document.querySelector(".history-pagination span")?.textContent,
      contentScroll: c ? { sh: c.scrollHeight, ch: c.clientHeight } : null,
    };
  });
  console.log(`历史页@${h}:`, JSON.stringify(hist));
  await page.screenshot({ path: path.join(__dir, `截图-历史页-${h}高.png`) });
  await scrollContent();
  await page.screenshot({ path: path.join(__dir, `截图-历史页-${h}高-底部.png`) });

  // 连接页
  await clickNav("连接");
  const conn = await page.evaluate(() => {
    const c = document.querySelector(".content");
    return {
      contentScroll: c ? { sh: c.scrollHeight, ch: c.clientHeight } : null,
      footerVisible: !!document.querySelector(".connection-footer"),
    };
  });
  console.log(`连接页@${h}:`, JSON.stringify(conn));
  await page.screenshot({ path: path.join(__dir, `截图-连接页-${h}高.png`) });
  await scrollContent();
  await page.screenshot({ path: path.join(__dir, `截图-连接页-${h}高-底部.png`) });
}

await browser.close();
server.close();
process.exit(0);
