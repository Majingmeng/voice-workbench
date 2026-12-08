/* 系统升级公告原型截图 */
import path from "node:path";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import(
  "file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
);
const __dir = path.dirname(fileURLToPath(import.meta.url));
const file = "file:///" + path.join(__dir, "..", "系统升级公告-原型参考.html").replace(/\\/g, "/");

const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true, args: ["--no-sandbox", "--no-proxy-server"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
await page.goto(file, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 400));

const shot = async (name) => {
  await page.screenshot({ path: path.join(__dir, `截图-升级公告-${name}.png`) });
  console.log("已截图", name);
};
const pick = async (st) => {
  await page.evaluate((s) => document.querySelector(`.demo [data-st="${s}"]`).click(), st);
  await new Promise((r) => setTimeout(r, 250));
};

await pick("plan");
await shot("预告态");
await pick("soon");
await shot("临近态");
await pick("down");
await shot("升级中");

// 管理页配置卡 + 恢复提示（滚到配置卡）
await pick("plan");
await page.evaluate(() => {
  const el = [...document.querySelectorAll(".card h2")].find((h) => h.textContent.includes("系统升级公告"));
  el?.scrollIntoView({ block: "start" });
});
await new Promise((r) => setTimeout(r, 300));
await page.evaluate(() => document.getElementById("btnDraft").click());
await new Promise((r) => setTimeout(r, 250));
await shot("管理页配置卡与恢复提示");

await browser.close();
process.exit(0);
