/* 真实浏览器端到端：结构化编辑器全部关键操作 */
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
    // 图片资源缺失时给个空 svg，避免 404 干扰
    if (url.endsWith(".svg")) { res.writeHead(200, { "Content-Type": "image/svg+xml" }); res.end("<svg/>"); return; }
    res.writeHead(404); res.end("nope"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true,
  args: ["--no-sandbox", "--no-proxy-server"],
});
const page = await browser.newPage();
await page.evaluateOnNewDocument(() => {
  const speakers = [
    { name: "旁白", voice_id: "v1" },
    { name: "角色1", voice_id: "v2" },
    { name: "角色2", voice_id: "v3" },
    { name: "Dorian", voice_id: "v4" },
  ];
  const voices = [
    { voice_id: "v1", name: "Rachel" },
    { voice_id: "v2", name: "Adam" },
    { voice_id: "v3", name: "Domi" },
    { voice_id: "v4", name: "Dorian" },
  ];
  const resp = (method) => {
    if (method === "get_config") return { ok: true, user: { username: "e2e", display_name: "e2e" }, speakers, voices, voice_id: "v1", enhance_mode: "ai" };
    if (method === "list_voices") return { ok: true, voices };
    if (method === "list_history") return { ok: true, items: [] };
    if (method === "quota_status" || method === "check_key") return { ok: true, quota: { used: 0, limit: 100 } };
    return { ok: true };
  };
  window.pywebview = { api: new Proxy({}, { get: (_t, method) => async (...args) => resp(String(method), args) }) };
  localStorage.removeItem("wb_tts_roles_e2e");
});
await page.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
await new Promise((r) => setTimeout(r, 600));

let pass = 0, fail = 0;
const check = (name, ok, detail) => {
  if (ok) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, detail ?? ""); }
};
const lines = () => page.evaluate(() =>
  Array.from(document.querySelectorAll(".script-editor .script-line")).map((row) => ({
    role: row.querySelector(":scope > .speaker-token")?.textContent?.replace(/:$/, "") ?? null,
    text: row.querySelector(":scope > .line-text")?.textContent ?? "",
  }))
);
const setEditor = (model) => page.evaluate((m) => {
  const ed = document.querySelector(".script-editor");
  const frag = document.createDocumentFragment();
  m.forEach((item) => {
    const row = document.createElement("div");
    row.className = "script-line";
    if (item.role) {
      const t = document.createElement("span");
      t.className = "speaker-token speaker-1";
      t.contentEditable = "false";
      t.textContent = `${item.role}:`;
      row.append(t);
    }
    const b = document.createElement("span");
    b.className = "line-text";
    b.contentEditable = "true";
    b.textContent = item.text;
    row.append(b);
    frag.append(row);
  });
  ed.replaceChildren(frag);
  ed.dispatchEvent(new Event("input", { bubbles: true }));
}, model);
const caret = (line, offset) => page.evaluate(({ line, offset }) => {
  const ed = document.querySelector(".script-editor");
  const body = ed.querySelectorAll(":scope > .script-line")[line]?.querySelector(":scope > .line-text");
  if (!body) return false;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const node = walker.nextNode() || document.createTextNode("");
  if (!node.parentNode) body.append(node);
  const r = document.createRange();
  r.setStart(node, Math.min(offset, node.textContent.length));
  r.collapse(true);
  const s = window.getSelection();
  s.removeAllRanges(); s.addRange(r);
  body.dispatchEvent(new Event("keyup", { bubbles: true }));
  return true;
}, { line, offset });
const clickRole = (name) => page.evaluate((n) => {
  const btn = Array.from(document.querySelectorAll(".role-chip-name")).find((b) => b.textContent.trim() === n);
  if (!btn) return false;
  btn.click();
  return true;
}, name);

// 主界面是否加载
const hasEditor = await page.$(".script-editor");
check("主界面+编辑器加载", !!hasEditor);

// 1. 用户本次的 bug：第二行删标签后插入新角色，不能跑行、不能顶字
await setEditor([{ role: "旁白", text: "A" }, { role: null, text: "B" }, { role: "角色1", text: "C" }]);
await caret(1, 0);
await clickRole("角色2");
await new Promise((r) => setTimeout(r, 150));
let got = await lines();
check("删标签后再插角色不跑行", JSON.stringify(got) === JSON.stringify([
  { role: "旁白", text: "A" }, { role: "角色2", text: "B" }, { role: "角色1", text: "C" },
]), JSON.stringify(got));

// 2. 空行中间插入角色（之前的 bug）
await setEditor([{ role: "旁白", text: "A" }, { role: null, text: "" }, { role: "角色1", text: "B" }]);
await caret(1, 0);
await clickRole("角色2");
await new Promise((r) => setTimeout(r, 150));
got = await lines();
check("空行插角色就地变角色行", JSON.stringify(got) === JSON.stringify([
  { role: "旁白", text: "A" }, { role: "角色2", text: "" }, { role: "角色1", text: "B" },
]), JSON.stringify(got));

// 3. 行中插入角色：拆行
await setEditor([{ role: "旁白", text: "Hello world" }]);
await caret(0, 5);
await clickRole("角色1");
await new Promise((r) => setTimeout(r, 150));
got = await lines();
check("行中插角色拆行", JSON.stringify(got) === JSON.stringify([
  { role: "旁白", text: "Hello" }, { role: "角色1", text: "world" },
]), JSON.stringify(got));

// 4. 连续插入：DOM 重建后光标不失效（第二次必须插在正确行，而不是跑到文末）
await setEditor([{ role: "旁白", text: "A" }, { role: "角色1", text: "B" }, { role: "角色1", text: "C" }]);
await caret(1, 1);
await clickRole("角色2");
await new Promise((r) => setTimeout(r, 100));
// 第一次插入后：旁白A / 角色1:B / 角色2:"" / 角色1:C；把光标放回"角色1:C"行
await caret(3, 1);
await clickRole("Dorian");
await new Promise((r) => setTimeout(r, 150));
got = await lines();
check("连续插入光标不失效", got.length === 5 && got[3].text === "C" && got[4].role === "Dorian", JSON.stringify(got));

// 5. 每行独立可编辑：行数 = 模型行数
await setEditor([{ role: "旁白", text: "A" }, { role: null, text: "" }, { role: "角色1", text: "C" }]);
const editableCount = await page.evaluate(() =>
  document.querySelectorAll(".script-editor .script-line > .line-text[contenteditable=true]").length);
check("每行独立可编辑", editableCount === 3, String(editableCount));

// 6. 粘贴多行纯文本：按行拆 + 角色拆行（先清空到单一空行、光标置首）
await setEditor([{ role: null, text: "" }]);
await caret(0, 0);
await page.evaluate(() => {
  const dt = new DataTransfer();
  dt.setData("text/plain", "旁白: Hello\nDorian: [tired] Wait.\n角色2: Bye");
  const ed = document.querySelector(".script-editor");
  const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
  ed.dispatchEvent(ev);
});
await new Promise((r) => setTimeout(r, 150));
got = await lines();
check("粘贴多行拆角色行", JSON.stringify(got) === JSON.stringify([
  { role: "旁白", text: "Hello" }, { role: "Dorian", text: "[tired] Wait." }, { role: "角色2", text: "Bye" },
]), JSON.stringify(got));

// 7. 光标切分不切错字符：I took 的第1格插角色
await setEditor([{ role: null, text: "I took" }]);
await caret(0, 1);
await clickRole("旁白");
await new Promise((r) => setTimeout(r, 150));
got = await lines();
check("行中切分字符位置正确", JSON.stringify(got) === JSON.stringify([
  { role: null, text: "I" }, { role: "旁白", text: "took" },
]), JSON.stringify(got));

// 8. 退格行首先删角色
await setEditor([{ role: "旁白", text: "Hello" }, { role: "角色1", text: "World" }]);
await caret(1, 0);
await page.evaluate(() => {
  const body = document.querySelectorAll(".script-editor .line-text")[1];
  body.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
});
await new Promise((r) => setTimeout(r, 150));
got = await lines();
check("行首退格删角色", JSON.stringify(got) === JSON.stringify([
  { role: "旁白", text: "Hello" }, { role: null, text: "World" },
]), JSON.stringify(got));

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
