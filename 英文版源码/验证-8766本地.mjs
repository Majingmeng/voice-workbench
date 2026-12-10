/* 8766 专用产物本地验证：起临时静态服务（模拟 8766 server.py 路由白名单）+ 无头浏览器。
   验证：中文默认首页、英文入口、登录页浮动入口、互跳、cookie 隔离、两态下拉菜单、0 个 404。
   不连外网、不碰 8899 预览服务、不写任何线上文件。 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const { default: puppeteer } = await import(
  "file:///D:/workbuddy-data/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
);
const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, "..", "部署-8766");
const INJECT = fs.readFileSync(path.join(__dir, "_inject_snippet.html"), "utf-8");
const PORT = 8902;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const missing = [];
const check2 = (name, cond, extra = "") => {
  console.log(`  ${cond ? "[OK]" : "[FAIL]"} ${name}${extra ? " " + extra : ""}`);
  if (!cond) ok = false;
};

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".webp": "image/webp", ".ico": "image/x-icon" };

/* 模拟 8766 server.py：只放行 /、/index.html、/assets/*、/assets-cut/*、/favicon.* */
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  let p = decodeURIComponent(u.pathname);
  /* 真实 8766 有后端处理 /api/*；未登录首屏这里应返回未登录，
     本地静态服务直接用 404 近似（React 会保持登录页），该路径不计入资源 404。 */
  if (p.startsWith("/api/")) {
    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end('{"ok":false,"error":"Not Found"}');
    return;
  }
  let file = null;
  if (p === "/" || p === "/index.html") file = path.join(ROOT, "index.html");
  else if (p === "/assets/index-en.html") file = path.join(ROOT, "assets", "index-en.html");
  else if (p.startsWith("/assets/") || p.startsWith("/assets-cut/") || /^\/favicon\.(png|ico)$/.test(p))
    file = path.join(ROOT, p.slice(1));
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    if (!/favicon/.test(p)) missing.push(p);
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end('{"ok":false,"error":"Not Found"}');
    return;
  }
  let data = fs.readFileSync(file);
  if (file.endsWith(".html")) {
    let html = data.toString("utf-8");
    if (!u.searchParams.has("nologin")) html = html.replace("</head>", INJECT + "</head>");
    data = Buffer.from(html, "utf-8");
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
                        "Cache-Control": "no-cache", "Content-Length": data.length });
  res.end(data);
});
await new Promise((r) => srv.listen(PORT, "127.0.0.1", r));
console.log("临时验证服务 127.0.0.1:%d 已起（模拟 8766 白名单）\n", PORT);

const browser = await puppeteer.launch({
  executablePath: "C:/Users/38113/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe",
  headless: true,
  args: ["--no-sandbox", "--no-proxy-server"],
});
const base = "http://127.0.0.1:" + PORT;

async function open(pathname, tag, opts = {}) {
  const page = await browser.newPage();
  const bad = [];
  page.on("pageerror", (e) => bad.push("PAGEERROR " + e.message));
  page.on("response", (r) => { if (r.status() >= 400 && !/favicon/.test(r.url()) && !/\/api\//.test(r.url())) bad.push(`${r.status()} ${r.url()}`); });
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  if (opts.clearCookie) {
    await page.goto(base + "/", { waitUntil: "domcontentloaded" });
    await page.deleteCookie(...(await page.cookies()).map((c) => ({ name: c.name })));
  }
  await page.goto(base + pathname, { waitUntil: "networkidle2", timeout: 30000 });
  try { await page.evaluate(() => document.fonts.ready); } catch (_) {}
  await wait(1800);
  return { page, bad, tag };
}

try {
  console.log("=== 中文默认首页 /（现有用户无 cookie，应保持中文）===");
  {
    const { page, bad } = await open("/", "zh", { clearCookie: true });
    const d = await page.evaluate(() => ({
      title: document.title,
      url: location.pathname,
      hasLang: !!document.querySelector(".lang-switch"),
      hasFloat: !!document.querySelector(".wb-lang-float"),
      zhActive: !!document.querySelector('.ls-opt.is-active[data-lang="zh"]'),
      enActive: !!document.querySelector('.ls-opt.is-active[data-lang="en"]'),
      langVar: (document.documentElement.outerHTML.match(/var LANG = "(en|zh)";/) || [])[1],
      hasZhMenu: document.documentElement.outerHTML.includes("选择要演示的功能"),
      menuItems: (document.documentElement.outerHTML.match(/说话人识别|界面语言切换/g) || []).length,
      staleThree: ["Upload audio to create your own voice", "Describe a voice in words, then preview it",
                   "Combine multiple clips into one track"].some((k) =>
                     document.documentElement.outerHTML.includes(k)),
      hasMountZhTour: document.documentElement.outerHTML.includes("function mountZhTour"),
      hasTourImg: document.documentElement.outerHTML.includes("data:image/webp;base64"),
      cookieName: (document.documentElement.outerHTML.match(/wb_lang_?\w*/g) || [])[0],
      hasIndexZh: document.documentElement.outerHTML.includes("index-zh.html"),
      jump: (document.documentElement.outerHTML.match(/u\.pathname = [^;]+;/) || [])[0],
      bundle: [...document.querySelectorAll("script[src]")].map((s) => s.getAttribute("src")),
    }));
    check2("首页未被 cookie 重定向，仍是中文", d.title.includes("配音工作台") && d.url === "/", d.title + " " + d.url);
    check2("LANG = zh", d.langVar === "zh", String(d.langVar));
    check2("中文为选中态 / English 非选中", d.zhActive && !d.enActive);
    check2("顶栏语言按钮挂载", d.hasLang);
    check2("主界面不显示浮动入口", !d.hasFloat);
    check2("中文态下拉菜单两项", d.hasZhMenu && d.menuItems >= 2, "匹配数 " + d.menuItems);
    check2("无误加的三项", !d.staleThree);
    check2("中文态注入 + 语言指引图", d.hasMountZhTour && d.hasTourImg);
    check2("cookie 名为独立 wb_lang_8766", d.cookieName === "wb_lang_8766", String(d.cookieName));
    check2("无 8767 的 index-zh.html 残留", !d.hasIndexZh);
    check2("互跳指向英文入口", /to === "en" \? "\/assets\/index-en\.html" : "\/index\.html"/.test(d.jump || ""), String(d.jump));
    check2("中文 bundle 已加载", d.bundle.some((s) => s && s.includes("index-DcjdjkNc.js")), JSON.stringify(d.bundle));
    check2("无 JS 报错 / 无资源 404", bad.length === 0, bad.slice(0, 4).join(" | "));
    await page.close();
  }

  console.log("\n=== 英文入口 /assets/index-en.html ===");
  {
    const { page, bad } = await open("/assets/index-en.html", "en", { clearCookie: true });
    const d = await page.evaluate(() => ({
      title: document.title,
      url: location.pathname,
      hasLang: !!document.querySelector(".lang-switch"),
      hasFloat: !!document.querySelector(".wb-lang-float"),
      enActive: !!document.querySelector('.ls-opt.is-active[data-lang="en"]'),
      langVar: (document.documentElement.outerHTML.match(/var LANG = "(en|zh)";/) || [])[1],
      hasCookieGuide: /location\.replace\("\/assets\/index-en\.html"\)/.test(document.documentElement.outerHTML),
      bundle: [...document.querySelectorAll("script[src]")].map((s) => s.getAttribute("src")),
      favicon: (document.querySelector('link[rel="icon"]') || {}).href,
    }));
    check2("英文入口可独立访问（不被 cookie 踢回）", d.title.includes("Voice Studio") && d.url === "/assets/index-en.html", d.title + " " + d.url);
    check2("LANG = en", d.langVar === "en", String(d.langVar));
    check2("English 为选中态", d.enActive);
    check2("顶栏语言按钮挂载", d.hasLang);
    check2("主界面不显示浮动入口", !d.hasFloat);
    check2("英文入口无 cookie 引导（稳定）", !d.hasCookieGuide);
    check2("英文 bundle 路径为同目录 ./", d.bundle.some((s) => s && s.startsWith("./index-BlK3yuaX.js")), JSON.stringify(d.bundle));
    check2("favicon 为绝对路径", d.favicon === undefined || d.favicon.endsWith("/favicon.png"), String(d.favicon));
    check2("无 JS 报错 / 无资源 404", bad.length === 0, bad.slice(0, 4).join(" | "));
    await page.close();
  }

  console.log("\n=== 中文首页点 English -> 互跳 ===");
  {
    const { page } = await open("/", "switch", { clearCookie: true });
    await page.evaluate(() => document.querySelector('[data-lang="en"]').click());
    await wait(2200);
    const u = page.url();
    const cookie = (await page.cookies()).find((c) => c.name === "wb_lang_8766");
    check2("跳到 /assets/index-en.html", u.endsWith("/assets/index-en.html"), u);
    check2("写入独立 cookie wb_lang_8766=en", !!cookie && cookie.value === "en", JSON.stringify(cookie));
    check2("落地页为英文界面", (await page.title()).includes("Voice Studio"));
    await page.close();
  }

  console.log("\n=== 英文页点 中文 -> 回首页 ===");
  {
    const { page } = await open("/assets/index-en.html", "back", { clearCookie: true });
    await page.evaluate(() => document.querySelector('[data-lang="zh"]').click());
    await wait(2200);
    const u = page.url();
    check2("跳回 /index.html", /\/(index\.html)?$/.test(new URL(u).pathname), u);
    check2("落地页为中文界面", (await page.title()).includes("配音工作台"));
    await page.close();
  }

  console.log("\n=== 未登录首屏（模拟真实 8766 登录页）===");
  {
    const { page, bad } = await open("/?nologin=1", "login", { clearCookie: true });
    const d = await page.evaluate(() => ({
      hasFloat: !!document.querySelector(".wb-lang-float"),
      hasLang: !!document.querySelector(".lang-switch"),
      zhActive: !!document.querySelector('.ls-opt.is-active[data-lang="zh"]'),
    }));
    check2("浮动语言入口挂载", d.hasFloat);
    check2("登录页语言按钮存在", d.hasLang);
    check2("中文为选中态（正式服默认）", d.zhActive);
    check2("无 JS 报错 / 无资源 404", bad.length === 0, bad.slice(0, 4).join(" | "));
    await page.close();
  }

  console.log("\n=== 静态产物断言 ===");
  {
    const zh = fs.readFileSync(path.join(ROOT, "index.html"), "utf-8");
    const en = fs.readFileSync(path.join(ROOT, "assets", "index-en.html"), "utf-8");
    check2("中文首页含 cookie 引导（记住英文选择）", /wb_lang_8766=\(en\|zh\)/.test(zh) || /wb_lang_8766=en/.test(zh));
    check2("英文入口不含 cookie 引导", !/location\.replace\("\/assets\/index-en\.html"\)/.test(en));
    check2("两份 HTML 均不含 wb_lang（旧 cookie 名）", !/["']wb_lang["'=]/.test(zh) && !/["']wb_lang["'=]/.test(en));
    check2("两份 HTML 互跳逻辑一致", zh.includes('/assets/index-en.html') && en.includes('/assets/index-en.html'));
    check2("根目录无 index-en.html / index-zh.html", !fs.existsSync(path.join(ROOT, "index-en.html")) && !fs.existsSync(path.join(ROOT, "index-zh.html")));
    check2("英文入口在 assets/ 内", fs.existsSync(path.join(ROOT, "assets", "index-en.html")));
  }
} finally {
  await browser.close();
  srv.close();
}

console.log("\n=== 资源 404 ===");
check2("无静态资源 404", missing.length === 0, missing.slice(0, 6).join(" | "));
console.log("\n=== 临时服务已关闭 ===");
console.log("总结果:", ok ? "全部通过" : "有失败项");
process.exit(ok ? 0 : 1);
