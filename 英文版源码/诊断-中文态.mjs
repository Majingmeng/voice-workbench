/* 诊断中文态顶栏按钮结构，以及点击「新功能演示」后 React 会打开什么。 */
const { default: puppeteer } = await import(
  "file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
);
const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true,
  args: ["--no-sandbox", "--no-proxy-server"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
await page.goto("http://127.0.0.1:8899/?lang=zh", { waitUntil: "networkidle2", timeout: 30000 });
await page.waitForSelector(".header-actions", { timeout: 15000 });
await page.evaluate(() => document.fonts.ready);
await new Promise((r) => setTimeout(r, 1800));

const before = await page.evaluate(() => {
  const bar = document.querySelector(".header-actions");
  const btn = [...bar.querySelectorAll("button")].find((b) =>
    (b.textContent || "").includes("新功能演示")
  );
  return {
    barHTML: bar.outerHTML.slice(0, 1200),
    btnClass: btn?.className,
    btnHTML: btn?.outerHTML,
    hasLang: !!document.querySelector(".lang-switch"),
    tourSel: !!document.querySelector(".header-actions .tour-entry"),
    stage: !!document.querySelector(".onb-stage"),
    card: !!document.querySelector(".upd-card"),
  };
});
console.log("BEFORE " + JSON.stringify(before, null, 2));

const sel = before.tourSel ? ".header-actions .tour-entry" : ".header-actions button";
await page.click(sel);
await new Promise((r) => setTimeout(r, 1000));
const after = await page.evaluate(() => ({
  stage: !!document.querySelector(".onb-stage"),
  card: !!document.querySelector(".upd-card"),
  badge: document.querySelector(".onb-badge")?.textContent.trim(),
  count: document.querySelector(".onb-step-count")?.textContent.trim(),
  title: document.querySelector(".onb-tip h4")?.textContent.trim(),
  imgOK: (() => { const im = document.querySelector(".onb-shot img"); return !!im && im.complete && im.naturalWidth > 0; })(),
  primary: document.querySelector(".onb-tip-actions .onb-primary")?.textContent.trim(),
}));
console.log("AFTER " + JSON.stringify(after, null, 2));
await browser.close();
