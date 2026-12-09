/* 新功能上线提醒 + 说话人识别功能演示（真实界面截图 + 高亮分步）验证与截图 */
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
const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true,
  args: ["--no-sandbox", "--no-proxy-server"],
});

const log = [];
const shot = async (page, name) => {
  await page.screenshot({ path: path.join(__dir, name) });
  log.push("shot " + name);
};

const stub = () => {
  const voices = [{ voice_id: "v1", name: "Alice Voice", category: "cloned", labels: { accent: "american" }, is_verified: true }];
  const resp = (method) => {
    if (method === "get_config") return { ok: true, user: { username: "jianzhi01", display_name: "兼职01", role: "user" }, speakers: [{ name: "Alice", voice_id: "v1" }], voices, voice_id: "v1", enhance_mode: "ai", is_admin: false, can_create_voice: false };
    if (method === "list_voices") return { ok: true, voices };
    if (method === "list_history") return { ok: true, items: [] };
    if (method === "quota_status") return { ok: true, quota: { used: 0, limit: 100000 } };
    return { ok: true };
  };
  window.pywebview = { api: new Proxy({}, { get: (_t, m) => async (...a) => resp(String(m), a) }) };
};

const state = (page) =>
  page.evaluate(() => {
    const win = document.querySelector(".od-window")?.getBoundingClientRect();
    const spot = document.querySelector(".onb-hot")?.getBoundingClientRect();
    const tip = document.querySelector(".onb-tip")?.getBoundingClientRect();
    const title = document.querySelector(".onb-tip h4")?.textContent;
    return {
      step: document.querySelector(".onb-step-count")?.textContent?.trim(),
      title,
      spots: document.querySelectorAll(".onb-hot").length,
      spot: spot ? { x: Math.round(spot.left), y: Math.round(spot.top), w: Math.round(spot.width), h: Math.round(spot.height) } : null,
      win: win ? { y: Math.round(win.top), h: Math.round(win.height) } : null,
      tipBottom: tip ? Math.round(tip.bottom) : null,
      vh: innerHeight,
      vw: innerWidth,
      winW: win ? Math.round(win.width) : null,
      hasShot: !!document.querySelector(".onb-shot img"),
      shotComplete: (() => { const im = document.querySelector(".onb-shot img"); return im ? im.complete && im.naturalWidth > 0 : false; })(),
      pasteAnim: document.querySelectorAll(".onb-paste-line").length,
      clickHere: document.body.innerText.includes("点这里"),
    };
  });

async function clearStorage() {
  const p = await browser.newPage();
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.evaluate(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
  await p.close();
}

async function checkNotice(page, prefix) {
  await page.waitForSelector(".upd-card", { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 600));
  const notice = await page.evaluate(() => {
    const c = document.querySelector(".upd-card");
    const r = c.getBoundingClientRect();
    return {
      title: c.querySelector("h3")?.textContent?.trim(),
      inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      hasStart: !!c.querySelector(".upd-actions .onb-primary"),
      hasLater: !!c.querySelector(".upd-actions .onb-ghost"),
      noDemoYet: !document.querySelector(".onb-stage"),
      clickHere: document.body.innerText.includes("点这里"),
    };
  });
  log.push(`${prefix} notice ${JSON.stringify(notice)}`);
  if (notice.title !== "说话人识别上线了") throw new Error("提醒卡标题不对");
  if (!notice.inView) throw new Error("提醒卡超出视口");
  if (!notice.hasStart || !notice.hasLater) throw new Error("提醒卡按钮缺失");
  if (!notice.noDemoYet) throw new Error("还没点看演示就弹了全屏");
  if (notice.clickHere) throw new Error("出现「点这里」");
  await shot(page, `${prefix}-notice.png`);
}

async function run(width, height, prefix) {
  await clearStorage();
  const page = await browser.newPage();
  page.on("pageerror", (e) => log.push("PAGEERROR " + e.message));
  await page.setViewport({ width, height });
  await page.evaluateOnNewDocument(stub);

  await page.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
  await checkNotice(page, prefix);

  await page.click(".upd-actions .onb-primary");
  await page.waitForSelector(".onb-stage", { timeout: 5000 });
  await new Promise((r) => setTimeout(r, 1300));

  for (let i = 1; i <= 5; i++) {
    const st = await state(page);
    log.push(`${prefix} step${i} ${JSON.stringify(st)}`);
    if (st.step !== `${i} / 5`) throw new Error(`期望第 ${i} 步，实际 ${st.step}`);
    if (st.spots !== 1) throw new Error(`第 ${i} 步高亮元素数量 ${st.spots}`);
    if (!st.spot || st.spot.w < 20 || st.spot.h < 14) throw new Error(`第 ${i} 步高亮框异常`);
    if (st.tipBottom && st.tipBottom > st.vh) throw new Error(`第 ${i} 步说明卡超出视口 ${st.tipBottom}/${st.vh}`);
    if (st.winW && st.winW > st.vw) throw new Error(`第 ${i} 步演示窗口超出视口`);
    await shot(page, `${prefix}-step${i}.png`);
    if (i < 5) {
      await page.click(".onb-tip-actions .onb-primary");
      await new Promise((r) => setTimeout(r, 700));
    }
  }

  await page.click(".onb-tip-actions .onb-primary");
  await new Promise((r) => setTimeout(r, 350));
  const gone = await page.evaluate(() => !document.querySelector(".onb-stage"));
  const flag = await page.evaluate(() => window.localStorage.getItem("wb_onboard_speaker-v4"));
  log.push(`closed=${gone} flag=${flag}`);
  if (!gone || flag !== "done") throw new Error("关闭或标记写入失败");

  await page.reload({ waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 2200));
  const again = await page.evaluate(() => !!document.querySelector(".onb-stage") || !!document.querySelector(".upd-card"));
  log.push("auto popup after reload = " + again);
  if (again) throw new Error("已看过的用户不该再自动弹");

  await page.click(".header .tour-entry");
  await page.waitForSelector(".onb-stage", { timeout: 5000 });
  log.push("header entry reopens demo directly ok");
  await page.close();
}

/** 「稍后再说」：本次会话不再提醒，但不写永久标记，右上角入口仍可看 */
async function runLater() {
  await clearStorage();
  const page = await browser.newPage();
  page.on("pageerror", (e) => log.push("PAGEERROR " + e.message));
  await page.setViewport({ width: 1280, height: 860 });
  await page.evaluateOnNewDocument(stub);
  await page.goto(base, { waitUntil: "networkidle2", timeout: 30000 });
  await checkNotice(page, "later");
  await page.click(".upd-actions .onb-ghost");
  await new Promise((r) => setTimeout(r, 350));
  const afterLater = await page.evaluate(() => ({
    notice: !!document.querySelector(".upd-card"),
    demo: !!document.querySelector(".onb-stage"),
    flag: sessionStorage.getItem("wb_onboard_speaker-v4_later"),
    done: localStorage.getItem("wb_onboard_speaker-v4"),
  }));
  log.push("later " + JSON.stringify(afterLater));
  if (afterLater.notice || afterLater.demo) throw new Error("点稍后再说后仍在弹");
  if (afterLater.flag !== "1" || afterLater.done === "done") throw new Error("稍后再说不该写永久标记");

  await page.reload({ waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 2200));
  const afterReload = await page.evaluate(() => !!document.querySelector(".upd-card") || !!document.querySelector(".onb-stage"));
  log.push("later reload auto popup = " + afterReload);
  if (afterReload) throw new Error("本次会话稍后再说后不该再自动弹");

  await page.click(".header .tour-entry");
  await page.waitForSelector(".onb-stage", { timeout: 5000 });
  log.push("later -> header entry still opens demo ok");
  await page.close();
}

await run(1440, 1000, "onb-wide");
await run(1024, 700, "onb-small");
await runLater();
console.log(log.join("\n"));
await browser.close();
server.close();
