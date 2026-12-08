/* Figma 合并结果卡 / 参数常驻 / 历史页截图验证 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import(
  "file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
);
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
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

const files = [1, 2, 3, 4, 5].map((i) => ({
  name: `20261203_145031_VOF_Chapter_215_Revenge_p0${i}.mp3`,
  url: `/audio/10/20261203_145031_VOF_Chapter_215_Revenge_p0${i}.mp3`,
  size: [1970000, 1280000, 1630000, 2110000, 280000][i - 1],
  chars: 1800,
}));
const genResult = {
  ok: true, id: "1795693952076", time: "2026-12-03 14:50:31",
  text: "VOF Chapter 215 Revenge",
  total_chars: 9000, mode: "dialogue", segments: 5,
  model_id: "eleven_v3", output_format: "mp3_44100_192",
  files,
  merged_file: {
    name: "20261203_145031_VOF_Chapter_215_Revenge_full.mp3",
    url: "/audio/10/20261203_145031_VOF_Chapter_215_Revenge_full.mp3",
    size: 7270000, segments: 5,
  },
  elapsed: 42.6,
};

const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true, args: ["--no-sandbox", "--no-proxy-server"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
await page.evaluateOnNewDocument((gr) => {
  globalThis.__gen = gr;
  const resp = (method) => {
    if (method === "get_config") return {
      ok: true, user: { username: "jianzhi01", display_name: "兼职01", role: "user" },
      speakers: [{ name: "VOF", voice_id: "v1" }],
      voices: [{ voice_id: "v1", name: "Freya" }],
      voice_id: "v1", enhance_mode: "ai", is_admin: false,
      can_create_voice: false, can_use_ivc: false, can_use_design: false,
      split_long_text: true, split_limit: 9000,
    };
    if (method === "generate") return globalThis.__gen;
    if (method === "list_voices") return { ok: true, voices: [{ voice_id: "v1", name: "Freya", category: "cloned", labels: {} }] };
    if (method === "list_history") return { ok: true, items: [globalThis.__gen] };
    if (method === "quota_status") return { ok: true, quota: { used: 0, limit: 100000 } };
    return { ok: true };
  };
  window.pywebview = { api: new Proxy({}, { get: (_t, m) => async () => resp(String(m)) }) };
}, genResult);
await page.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
await new Promise((r) => setTimeout(r, 700));

const initial = await page.evaluate(() => ({
  paramsOpen: !!document.querySelector(".params"),
  hasLongSplit: document.body.innerText.includes("长文本分割"),
  hasSplitLimit: document.body.innerText.includes("分割上限"),
}));
console.log("参数面板:", JSON.stringify(initial));

await page.evaluate(() => {
  const ed = document.querySelector(".script-editor");
  if (ed) {
    const row = document.createElement("div");
    row.className = "script-line";
    const tok = document.createElement("span");
    tok.className = "speaker-token speaker-1";
    tok.contentEditable = "false";
    tok.textContent = "VOF:";
    const body = document.createElement("span");
    body.className = "line-text";
    body.contentEditable = "true";
    body.textContent = "Chapter 215 Revenge. ".repeat(30);
    row.append(tok, body);
    ed.replaceChildren(row);
    ed.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }
});
await new Promise((r) => setTimeout(r, 250));
await page.evaluate(() => {
  const b = [...document.querySelectorAll("button.primary")].find((x) => x.textContent.includes("生成语音"));
  if (b) b.click();
});
await new Promise((r) => setTimeout(r, 900));

const check = await page.evaluate(() => {
  const card = document.querySelector(".result-card");
  const chips = [...document.querySelectorAll(".result-segments button")].map((b) => b.textContent.trim());
  const active = document.querySelector(".result-segments button.active")?.textContent.trim();
  const audio = document.querySelector(".result-card audio");
  return {
    cardClass: card?.className,
    summary: document.querySelector(".result-summary")?.textContent.trim(),
    chips,
    active,
    audioSrc: audio?.getAttribute("src") || "",
    downloadLabel: [...document.querySelectorAll(".result-card > button")].find((b) => b.textContent.includes("下载"))?.textContent.trim(),
  };
});
console.log("默认整篇:", JSON.stringify(check, null, 1));
await page.screenshot({ path: path.join(__dir, "截图-Figma合并结果-默认整篇.png") });

await page.evaluate(() => {
  const chips = [...document.querySelectorAll(".result-segments button")];
  const second = chips.find((b) => b.textContent.includes("第 2 段"));
  if (second) second.click();
});
await new Promise((r) => setTimeout(r, 400));
const check2 = await page.evaluate(() => ({
  active: document.querySelector(".result-segments button.active")?.textContent.trim(),
  audioSrc: document.querySelector(".result-card audio")?.getAttribute("src") || "",
  downloadLabel: [...document.querySelectorAll(".result-card > button")].find((b) => b.textContent.includes("下载"))?.textContent.trim(),
}));
console.log("切到第2段:", JSON.stringify(check2, null, 1));
await page.screenshot({ path: path.join(__dir, "截图-Figma合并结果-选中分段.png") });

await page.evaluate(() => {
  const b = [...document.querySelectorAll(".sidebar button")].find((x) => x.textContent.includes("历史"));
  if (b) b.click();
});
await new Promise((r) => setTimeout(r, 700));
const hist = await page.evaluate(() => ({
  rows: [...document.querySelectorAll(".history-records article")].slice(0, 2).map((row) => row.innerText),
  downloadButtons: [...document.querySelectorAll(".history-record-actions button")].map((b) => ({ text: b.textContent.trim(), disabled: b.disabled })),
  totalDuration: document.querySelector(".history-stat-cyan strong")?.textContent.trim(),
}));
console.log("历史页:", JSON.stringify(hist, null, 1));
await page.screenshot({ path: path.join(__dir, "截图-Figma合并结果-历史页.png") });

const failureResult = {
  ...genResult,
  id: "1795693952077",
  merged_file: { error: "merge failed" },
};
const failurePage = await browser.newPage();
await failurePage.setViewport({ width: 1440, height: 1000 });
await failurePage.evaluateOnNewDocument((gr) => {
  globalThis.__gen = gr;
  const resp = (method) => {
    if (method === "get_config") return {
      ok: true, user: { username: "jianzhi01", display_name: "兼职01", role: "user" },
      speakers: [{ name: "VOF", voice_id: "v1" }],
      voices: [{ voice_id: "v1", name: "Freya" }],
      voice_id: "v1", enhance_mode: "ai", is_admin: false,
      can_create_voice: false, can_use_ivc: false, can_use_design: false,
      split_long_text: true, split_limit: 9000,
    };
    if (method === "generate") return globalThis.__gen;
    if (method === "list_voices") return { ok: true, voices: [{ voice_id: "v1", name: "Freya", category: "cloned", labels: {} }] };
    if (method === "list_history") return { ok: true, items: [globalThis.__gen] };
    if (method === "quota_status") return { ok: true, quota: { used: 0, limit: 100000 } };
    return { ok: true };
  };
  window.pywebview = { api: new Proxy({}, { get: (_t, m) => async () => resp(String(m)) }) };
}, failureResult);
await failurePage.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
await new Promise((r) => setTimeout(r, 700));
await failurePage.evaluate(() => {
  const ed = document.querySelector(".script-editor");
  if (ed) {
    const row = document.createElement("div");
    row.className = "script-line";
    const tok = document.createElement("span");
    tok.className = "speaker-token speaker-1";
    tok.contentEditable = "false";
    tok.textContent = "VOF:";
    const body = document.createElement("span");
    body.className = "line-text";
    body.contentEditable = "true";
    body.textContent = "Chapter 215 Revenge. ".repeat(30);
    row.append(tok, body);
    ed.replaceChildren(row);
    ed.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }
});
await new Promise((r) => setTimeout(r, 250));
await failurePage.evaluate(() => {
  const b = [...document.querySelectorAll("button.primary")].find((x) => x.textContent.includes("生成语音"));
  if (b) b.click();
});
await new Promise((r) => setTimeout(r, 900));
const failed = await failurePage.evaluate(() => ({
  cardClass: document.querySelector(".result-card")?.className,
  warning: document.querySelector(".result-merge-warning")?.textContent.trim(),
  active: document.querySelector(".result-segments button.active")?.textContent.trim(),
  hasWhole: [...document.querySelectorAll(".result-segments button")].some((b) => b.textContent.includes("整篇")),
  downloadLabel: [...document.querySelectorAll(".result-card > button")].find((b) => b.textContent.includes("下载"))?.textContent.trim(),
}));
console.log("合并失败:", JSON.stringify(failed, null, 1));
await failurePage.screenshot({ path: path.join(__dir, "截图-Figma合并结果-合并失败.png") });

await browser.close();
server.close();
console.log("DONE");
process.exit(0);
