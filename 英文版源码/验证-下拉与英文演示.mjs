/* 本地验收：Figma 354:14 下拉菜单 + 英文版新功能演示 5 张图 */
import path from "node:path";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import("file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js");
const __dir = path.dirname(fileURLToPath(import.meta.url));
const base = "http://127.0.0.1:8899/";
const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true,
  args: ["--no-sandbox", "--no-proxy-server"],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const bad = [];

async function open(lang) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => bad.push("PAGEERROR " + e.message));
  page.on("response", (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await page.goto(base + "?lang=" + lang, { waitUntil: "networkidle2", timeout: 30000 });
  await page.waitForSelector(".header-actions", { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
  await wait(2200);
  const dbg = await page.evaluate(() => {
    const t = document.querySelector(".tour-entry span");
    const cs = t ? getComputedStyle(t) : null;
    return {
      fonts: document.fonts.status,
      color: cs?.color, size: cs?.fontSize, opacity: cs?.opacity,
      visibility: cs?.visibility, fontFamily: cs?.fontFamily, text: t?.textContent,
      theme: document.documentElement.getAttribute("data-theme"), cls: document.body.className,
    };
  });
  console.log("DBG " + lang + " " + JSON.stringify(dbg));
  return page;
}

/* ---------- EN ---------- */
const en = await open("en");
const ui = await en.evaluate(() => ({
  title: document.title,
  hasLang: !!document.querySelector(".lang-switch"),
  tourText: document.querySelector(".tour-entry")?.innerText.trim(),
  menuBefore: !!document.querySelector(".tour-menu"),
}));
log.push("EN ui " + JSON.stringify(ui));
if (!ui.hasLang) throw new Error("EN 缺少语言切换按钮");
if (ui.menuBefore) throw new Error("下拉菜单不该默认展开");
await en.screenshot({ path: path.join(__dir, "截图-验证-EN主界面.png") });

await en.click(".tour-entry");
await en.waitForSelector(".tour-menu", { timeout: 5000 });
await wait(300);
const menu = await en.evaluate(() => {
  const m = document.querySelector(".tour-menu");
  const cs = getComputedStyle(m);
  return {
    title: m.querySelector(".tour-menu-title")?.textContent.trim(),
    items: [...m.querySelectorAll(".tour-menu-item")].map((b) => ({
      title: b.querySelector(".tour-menu-item-title")?.textContent.trim(),
      desc: b.querySelector(".tour-menu-item-desc")?.textContent.trim(),
    })),
    width: Math.round(m.getBoundingClientRect().width),
    bg: cs.backgroundColor, border: cs.borderColor, radius: cs.borderRadius,
    shadow: cs.boxShadow,
    expanded: document.querySelector(".tour-entry")?.getAttribute("aria-expanded"),
  };
});
log.push("EN menu " + JSON.stringify(menu));
if (menu.title !== "Choose a feature to tour") throw new Error("菜单标题不对");
if (menu.items.length !== 2) throw new Error("菜单项不是 2 个: " + menu.items.length);
const itemTitles = menu.items.map((i) => i.title);
if (itemTitles.join("|") !== "Speaker Recognition|Interface Language")
  throw new Error("菜单项不对: " + itemTitles.join("|"));
if (menu.width !== 320) throw new Error("菜单宽度不是 320: " + menu.width);
if (menu.expanded !== "true") throw new Error("aria-expanded 没更新");
await en.screenshot({ path: path.join(__dir, "截图-验证-EN下拉菜单.png") });

/* 点击 Speaker Recognition -> 5 步演示 */
await en.evaluate(() => {
  [...document.querySelectorAll(".tour-menu-item")]
    .find((b) => b.querySelector(".tour-menu-item-title")?.textContent.trim() === "Speaker Recognition")?.click();
});
await en.waitForSelector(".onb-stage", { timeout: 8000 });
await wait(900);
const shotInfo = [];
for (let i = 1; i <= 5; i++) {
  const st = await en.evaluate(() => ({
    step: document.querySelector(".onb-step-count")?.textContent.trim(),
    title: document.querySelector(".onb-tip h4")?.textContent.trim(),
    imgSrc: (document.querySelector(".onb-shot img")?.getAttribute("src") || "").slice(0, 40),
    imgOK: (() => { const im = document.querySelector(".onb-shot img"); return !!im && im.complete && im.naturalWidth > 0; })(),
  }));
  shotInfo.push(st);
  if (st.step !== `${i} / 5`) throw new Error(`第 ${i} 步序号不对: ${st.step}`);
  if (!st.imgOK) throw new Error(`第 ${i} 步演示图没加载`);
  await en.screenshot({ path: path.join(__dir, `截图-验证-EN演示第${i}步.png`) });
  if (i < 5) { await en.click(".onb-tip-actions .onb-primary"); await wait(450); }
}
log.push("EN shots " + JSON.stringify(shotInfo));

/* 走完 5 步后关掉弹窗，再打开下拉测「界面语言切换」指引（1 步） */
await en.click(".onb-tip-actions .onb-primary");
await wait(500);
await en.click(".tour-entry");
await en.waitForSelector(".tour-menu", { timeout: 5000 });
await en.evaluate(() => {
  [...document.querySelectorAll(".tour-menu-item")]
    .find((b) => b.querySelector(".tour-menu-item-title")?.textContent.trim() === "Interface Language")?.click();
});
await en.waitForSelector(".onb-stage", { timeout: 8000 });
await wait(700);
const langTour = await en.evaluate(() => ({
  badge: document.querySelector(".onb-stage-head .onb-badge")?.textContent.trim(),
  count: document.querySelector(".onb-step-count")?.textContent.trim(),
  title: document.querySelector(".onb-tip h4")?.textContent.trim(),
  body: document.querySelector(".onb-tip p")?.textContent.trim(),
  imgOK: (() => { const im = document.querySelector(".onb-shot img"); return !!im && im.complete && im.naturalWidth > 0; })(),
  hot: !!document.querySelector(".onb-hot"),
  primary: document.querySelector(".onb-tip-actions .onb-primary")?.textContent.trim(),
}));
log.push("EN lang tour " + JSON.stringify(langTour));
if (langTour.count !== "1 / 1") throw new Error("语言切换指引步数不对: " + langTour.count);
if (!langTour.imgOK) throw new Error("语言切换指引图没加载");
if (!langTour.hot) throw new Error("语言切换指引缺少高亮框");
if (langTour.primary !== "Got it") throw new Error("语言切换指引结束按钮不对");
await en.screenshot({ path: path.join(__dir, "截图-验证-EN语言切换指引.png") });
await en.close();

/* ---------- ZH：中文正式版不受影响 ---------- */
const zh = await open("zh");
const zhUI = await zh.evaluate(() => ({
  title: document.title,
  hasLang: !!document.querySelector(".lang-switch"),
  tourText: document.querySelector(".tour-wrap .tour-entry")?.innerText.trim(),
  /* 中文态现在也有下拉，但默认必须是收起的 */
  menuBefore: (() => {
    const m = document.querySelector(".tour-menu");
    return !!m && getComputedStyle(m).display !== "none";
  })(),
  hasChinese: document.body.innerText.includes("配音脚本"),
}));
log.push("ZH ui " + JSON.stringify(zhUI));
if (!zhUI.hasLang) throw new Error("ZH 缺少语言切换按钮");
if (zhUI.menuBefore) throw new Error("ZH 下拉菜单不该默认展开");
if (!zhUI.hasChinese) throw new Error("ZH 不是中文界面");
await zh.screenshot({ path: path.join(__dir, "截图-验证-ZH主界面.png") });
await zh.close();

await browser.close();
console.log(log.join("\n"));
if (bad.length) { console.log("ISSUES:\n" + bad.join("\n")); process.exit(2); }
console.log("VERIFY_OK");
