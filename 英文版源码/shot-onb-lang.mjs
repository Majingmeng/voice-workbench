/* 为「界面语言切换」指引进一张英文版真实顶栏截图，
   并按实测位置算出语言切换控件的高亮框（spots-lang.json）。
   前置：本地预览服务 127.0.0.1:8899 在跑。 */
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import(
  "file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
);
const __dir = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dir, "引导底图-英文");

const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true,
  args: ["--no-sandbox", "--no-proxy-server"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
await page.goto("http://127.0.0.1:8899/?lang=en", { waitUntil: "networkidle2", timeout: 30000 });
await page.waitForSelector(".header-actions", { timeout: 15000 });
await page.evaluate(() => document.fonts.ready);
await page.waitForSelector(".lang-switch", { timeout: 15000 });
await new Promise((r) => setTimeout(r, 1600));

const geo = await page.evaluate(() => {
  const bar = document.querySelector(".header-actions").getBoundingClientRect();
  const sw = document.querySelector(".lang-switch").getBoundingClientRect();
  return {
    bar: { x: bar.x, y: bar.y, w: bar.width, h: bar.height },
    sw: { x: sw.x, y: sw.y, w: sw.width, h: sw.height },
  };
});

const clip = {
  x: Math.max(0, Math.floor(geo.bar.x - 26)),
  y: 0,
  width: Math.min(1440 - Math.max(0, Math.floor(geo.bar.x - 26)), Math.ceil(geo.bar.w + 52)),
  height: 300,
};

await page.screenshot({ path: path.join(OUT, "6-语言切换.png"), clip });

/* 高亮框在控件四周留一点余量，视觉上更好认。 */
const padX = 12, padY = 10;
const bx = geo.sw.x - padX;
const by = geo.sw.y - padY;
const bw = geo.sw.w + padX * 2;
const bh = geo.sw.h + padY * 2;
const spot = [
  +(((bx - clip.x) / clip.width) * 100).toFixed(2),
  +(((by - clip.y) / clip.height) * 100).toFixed(2),
  +((bw / clip.width) * 100).toFixed(2),
  +((bh / clip.height) * 100).toFixed(2),
];

fs.writeFileSync(
  path.join(OUT, "spots-lang.json"),
  JSON.stringify({ "6-语言切换.png": { lang: spot } }, null, 2),
  "utf-8"
);
console.log("clip", JSON.stringify(clip));
console.log("lang-switch", JSON.stringify(geo.sw));
console.log("spot[lang]", JSON.stringify(spot));
await browser.close();
