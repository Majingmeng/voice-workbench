import path from "node:path";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import(
  "file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const browser = await puppeteer.launch({
  headless: "new",
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  args: ["--no-proxy-server"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
await page.goto("file:///" + path.join(__dirname, "..", "创建音色-后台队列-原型参考.html").replace(/\\/g, "/"));
await new Promise((r) => setTimeout(r, 500));
await page.evaluate(() => go("queue"));
await new Promise((r) => setTimeout(r, 300));
await page.screenshot({ path: path.join(__dirname, "截图-批量队列-待验证与删除按钮.png") });
console.log("done");
process.exit(0);
