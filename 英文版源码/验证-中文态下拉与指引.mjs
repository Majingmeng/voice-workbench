/* 本地验收：中文态补齐的新功能演示下拉 + 两个指引，且英文态不受影响。 */
import path from "node:path";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import(
  "file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
);
const __dir = path.dirname(fileURLToPath(import.meta.url));
const base = "http://127.0.0.1:8899/";
const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true,
  args: ["--no-sandbox", "--no-proxy-server"],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const bad = [];
const log = [];

async function open(lang) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => bad.push("PAGEERROR " + e.message));
  page.on("response", (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await page.goto(base + "?lang=" + lang, { waitUntil: "networkidle2", timeout: 30000 });
  await page.waitForSelector(".header-actions", { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
  await wait(2200);
  return page;
}

/* ---------- ZH ---------- */
const zh = await open("zh");
const pre = await zh.evaluate(() => ({
  title: document.title,
  wrap: !!document.querySelector(".header-actions .tour-wrap[data-zh-tour-wrap]"),
  origHidden: document.querySelector(".header-actions > .tour-entry[data-zh-tour-orig]")?.style.display === "none",
  btnText: document.querySelector(".tour-wrap .tour-entry")?.innerText.trim(),
  menuBefore: getComputedStyle(document.querySelector(".tour-menu")).display,
  hasLangSwitch: !!document.querySelector(".lang-switch"),
}));
log.push("ZH pre " + JSON.stringify(pre));
if (!pre.wrap) throw new Error("中文态没有挂载下拉菜单容器");
if (!pre.origHidden) throw new Error("中文态原单按钮没被隐藏");
if (pre.menuBefore !== "none") throw new Error("下拉菜单不该默认展开");
if (!pre.hasLangSwitch) throw new Error("中文态缺少语言切换按钮");

await zh.click(".tour-wrap .tour-entry");
await wait(300);
const menu = await zh.evaluate(() => {
  const m = document.querySelector(".tour-menu");
  return {
    title: m.querySelector(".tour-menu-title")?.textContent.trim(),
    items: [...m.querySelectorAll(".tour-menu-item")].map((b) => ({
      title: b.querySelector(".tour-menu-item-title")?.textContent.trim(),
      desc: b.querySelector(".tour-menu-item-desc")?.textContent.trim(),
    })),
    width: Math.round(m.getBoundingClientRect().width),
    display: getComputedStyle(m).display,
    expanded: document.querySelector(".tour-wrap .tour-entry")?.getAttribute("aria-expanded"),
  };
});
log.push("ZH menu " + JSON.stringify(menu));
if (menu.title !== "选择要演示的功能") throw new Error("中文菜单标题不对");
if (menu.items.length !== 2) throw new Error("中文菜单项不是 2 个: " + menu.items.length);
if (menu.items.map((i) => i.title).join("|") !== "说话人识别|界面语言切换")
  throw new Error("中文菜单项不对");
if (menu.width !== 320) throw new Error("菜单宽度不是 320: " + menu.width);
if (menu.expanded !== "true") throw new Error("aria-expanded 没更新");
await zh.screenshot({ path: path.join(__dir, "截图-验证-ZH下拉菜单.png") });

/* 说话人识别 -> 中文 bundle 原有的 5 步演示 */
await zh.evaluate(() => {
  [...document.querySelectorAll(".tour-menu-item")]
    .find((b) => b.querySelector(".tour-menu-item-title")?.textContent.trim() === "说话人识别")?.click();
});
await zh.waitForSelector(".onb-stage:not(.lang-tour-zh)", { timeout: 8000 });
await wait(700);
const speaker = await zh.evaluate(() => ({
  badge: document.querySelector(".onb-stage .onb-badge")?.textContent.trim(),
  count: document.querySelector(".onb-stage .onb-step-count")?.textContent.trim(),
  title: document.querySelector(".onb-stage .onb-tip h4")?.textContent.trim(),
  imgOK: (() => { const im = document.querySelector(".onb-stage .onb-shot img"); return !!im && im.complete && im.naturalWidth > 0; })(),
}));
log.push("ZH speaker tour " + JSON.stringify(speaker));
if (speaker.count !== "1 / 5") throw new Error("中文说话人识别演示步数不对: " + speaker.count);
if (!speaker.imgOK) throw new Error("中文说话人识别演示图没加载");
await zh.screenshot({ path: path.join(__dir, "截图-验证-ZH说话人识别演示.png") });

/* Esc 关掉 React 演示，再打开语言切换指引 */
await zh.keyboard.press("Escape");
await wait(500);
if (await zh.$(".onb-stage:not(.lang-tour-zh)")) throw new Error("中文演示没关掉");
await zh.click(".tour-wrap .tour-entry");
await wait(250);
await zh.evaluate(() => {
  [...document.querySelectorAll(".tour-menu-item")]
    .find((b) => b.querySelector(".tour-menu-item-title")?.textContent.trim() === "界面语言切换")?.click();
});
await zh.waitForSelector(".lang-tour-zh", { timeout: 8000 });
await wait(600);
const langTour = await zh.evaluate(() => {
  const s = document.querySelector(".lang-tour-zh");
  return {
    badge: s.querySelector(".onb-badge")?.textContent.trim(),
    count: s.querySelector(".onb-step-count")?.textContent.trim(),
    title: s.querySelector(".onb-tip h4")?.textContent.trim(),
    body: s.querySelector(".onb-tip p")?.textContent.trim(),
    imgOK: (() => { const im = s.querySelector(".onb-shot img"); return !!im && im.complete && im.naturalWidth > 0; })(),
    hot: !!s.querySelector(".onb-hot"),
    primary: s.querySelector(".onb-tip-actions .onb-primary")?.textContent.trim(),
  };
});
log.push("ZH lang tour " + JSON.stringify(langTour));
if (langTour.count !== "1 / 1") throw new Error("中文语言切换指引步数不对: " + langTour.count);
if (!langTour.imgOK) throw new Error("中文语言切换指引图没加载");
if (!langTour.hot) throw new Error("中文语言切换指引缺少高亮框");
if (langTour.primary !== "知道了") throw new Error("中文语言切换指引结束按钮不对");
await zh.screenshot({ path: path.join(__dir, "截图-验证-ZH语言切换指引.png") });

/* 关闭后不留残留 */
await zh.click(".lang-tour-zh .onb-primary");
await wait(300);
if (await zh.$(".lang-tour-zh")) throw new Error("中文语言切换指引没关掉");
await zh.close();

/* ---------- EN：注入逻辑不应生效 ---------- */
const en = await open("en");
const enState = await en.evaluate(() => ({
  zhWrap: !!document.querySelector("[data-zh-tour-wrap]"),
  langTour: !!document.querySelector(".lang-tour-zh"),
  origHidden: !!document.querySelector(".header-actions > .tour-entry[data-zh-tour-orig]"),
}));
log.push("EN " + JSON.stringify(enState));
if (enState.zhWrap || enState.langTour || enState.origHidden)
  throw new Error("英文态被中文注入逻辑污染");
await en.click(".tour-entry");
await en.waitForSelector(".tour-menu", { timeout: 5000 });
await wait(250);
const enMenuTitle = await en.evaluate(() => document.querySelector(".tour-menu-title")?.textContent.trim());
log.push("EN menu title " + enMenuTitle);
if (enMenuTitle !== "Choose a feature to tour") throw new Error("英文态菜单标题不对");
await en.close();

await browser.close();
console.log(log.join("\n"));
if (bad.length) { console.log("ISSUES:\n" + bad.join("\n")); process.exit(2); }
console.log("VERIFY_OK");
