# -*- coding: utf-8 -*-
"""生成 8767 纯静态双语部署产物（不依赖后端路由、不改 React 源码/CSS）。

产物目录：部署-8767/
  index.html      英文（默认），内联静态版语言切换脚本
  index-zh.html  中文（1:1 现有中文正式版），内联同一脚本、语言态为 zh
  assets/        英文版全套 + 中文版两个 bundle（保证中文页自包含）
  assets-cut/    8 个图标
  favicon.png

与本地预览版的区别（只删预览专用逻辑）：
  - 删掉 mock 数据中文化 / fetch 改写（那是本地预览服务注入的假数据）
  - 删掉强制把新手引导标记为已看（不能抑制线上真实引导）
  - 切换方式从 ?lang= 服务端路由改为 cookie + 静态文件名互跳
  - 保留 Figma #350:5 五态 CSS、#350:4 演示按钮样式、radiogroup 语义、编辑器内容保留
"""
import os
import re
import shutil

WS = r"D:\workbuddy存储\2026-12-09-19-10-21"
P = os.path.join(WS, "英文版预览")
OUT = os.path.join(WS, "部署-8767")

src_js = open(os.path.join(P, "preview_lang.js"), encoding="utf-8").read()
en_html = open(os.path.join(P, "dist", "index.html"), encoding="utf-8").read()
zh_html = open(os.path.join(P, "dist-zh", "index.html"), encoding="utf-8").read()

# 1. 去掉 <script> 外壳，内联进 HTML
body = src_js.replace("<script>", "").replace("</script>", "").strip()

# 2. 预览专用：强制隐藏新手引导 —— 线上必须去掉
body = body.replace('  var KEY_ONBOARD = "wb_onboard_speaker-v4";\n', "")
body = body.replace('  try { localStorage.setItem(KEY_ONBOARD, "done"); } catch (e) {}\n\n', "")

# 3. 预览专用：mock 数据的中文化 + fetch 改写 —— 线上必须去掉
start = body.find("  /* ---------- Keep mock data readable in Chinese mode ---------- */")
end = body.find("  /* ---------- Auto-open a page for screenshots", start)
assert start != -1 and end != -1, "找不到 mock 数据段边界"
body = body[:start] + body[end:]

# 4. 切换逻辑：?lang= 服务端路由 -> cookie + 静态文件名互跳
old_click = '''      var u = new URL(location.href);
      u.searchParams.set("lang", to);
      location.href = u.toString();'''
new_click = '''      var u = new URL(location.href);
      u.searchParams.delete("lang");
      /* 8767 的 server.py 只放行 /、/index.html、/assets/*，中文入口必须放在 /assets/ 下。
         用绝对路径互跳，避免 <base> 或相对路径受当前目录影响。 */
      u.pathname = to === "zh" ? "/assets/index-zh.html" : "/index.html";
      location.href = u.toString();'''
assert old_click in body, "找不到点击切换逻辑"
body = body.replace(old_click, new_click)

# 4.5 登录页没有 .header-actions，语言按钮必须能独立挂载
#     8767 走真实后端，首屏是登录页；本地预览默认 admin 直接进主界面，不会暴露这个缺口。
mstart = body.find("  function mountLang() {")
mend = body.find("  function tick()", mstart)
assert mstart != -1 and mend != -1, "找不到 mountLang 段边界"
NEW_MOUNT = '''  function buildWrap(bar, intoHeader) {
    var wrap = document.createElement("div");
    wrap.className = "lang-switch";
    wrap.setAttribute("role", "radiogroup");
    wrap.setAttribute("aria-label", LANG === "zh" ? "界面语言" : "Interface language");
    wrap.innerHTML = GLOBE +
      '<button type="button" role="radio" aria-checked="' + (LANG === "zh") +
      '" class="ls-opt' + (LANG === "zh" ? " is-active" : "") + '" data-lang="zh">中文</button>' +
      '<button type="button" role="radio" aria-checked="' + (LANG === "en") +
      '" class="ls-opt' + (LANG === "en" ? " is-active" : "") + '" data-lang="en">English</button>';
    if (DISABLED) wrap.classList.add("is-disabled");
    wrap.addEventListener("click", function (ev) {
      if (wrap.classList.contains("is-disabled")) return;
      var b = ev.target.closest ? ev.target.closest(".ls-opt") : null;
      if (!b) return;
      var to = b.getAttribute("data-lang");
      if (to === LANG) return;
      saveEditor();
      try { document.cookie = "wb_lang=" + to + "; path=/; max-age=31536000"; } catch (e) {}
      var u = new URL(location.href);
      u.searchParams.delete("lang");
      u.pathname = to === "zh" ? "/assets/index-zh.html" : "/index.html";
      location.href = u.toString();
    });
    wrap.addEventListener("keydown", function (ev) {
      var keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
      if (keys.indexOf(ev.key) === -1) return;
      ev.preventDefault();
      var opts = Array.prototype.slice.call(wrap.querySelectorAll(".ls-opt"));
      var i = opts.indexOf(document.activeElement);
      var n = ev.key === "Home" ? 0 : ev.key === "End" ? opts.length - 1
            : (i + (ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : opts.length - 1)) % opts.length;
      if (n >= 0 && opts[n]) opts[n].focus();
    });
    if (intoHeader) {
      var user = bar.querySelector(".user");
      if (user) bar.insertBefore(wrap, user); else bar.appendChild(wrap);
    } else {
      bar.appendChild(wrap);
    }
    return wrap;
  }

  function mountLang() {
    var bar = document.querySelector(".header-actions");
    var float = document.querySelector(".wb-lang-float");
    if (!bar) {
      /* 登录页：右上角浮动入口，样式与顶栏完全一致；登录后浮动层自动移除 */
      if (!float) {
        float = document.createElement("div");
        float.className = "wb-lang-float";
        float.style.cssText = "position:fixed;top:20px;right:24px;z-index:9999";
        (document.body || document.documentElement).appendChild(float);
      }
      if (float.querySelector(".lang-switch")) return false;
      float.innerHTML = "";
      buildWrap(float, false);
      return true;
    }
    if (float) float.remove();
    if (bar.querySelector(".lang-switch")) return false;
    buildWrap(bar, true);
    return true;
  }

'''
body = body[:mstart] + NEW_MOUNT + body[mend:]

# 5. LANG 由每份 HTML 写死
assert 'var LANG = "__LANG__";' in body, "找不到 LANG 占位符"


def build_script(lang):
    return '<script>\n' + body.replace('var LANG = "__LANG__";',
                                       'var LANG = "%s";' % lang) + '\n</script>'


def build_guide(lang):
    """只在英文入口做 cookie 引导：上次选了中文就跳中文页。

    中文入口必须保持稳定 —— 否则直接打开 /index-zh.html（或按钮刚切过去、
    cookie 尚未写入的瞬间）会被踢回英文，且无法独立访问。
    """
    if lang == "zh":
        return '<script>/* Chinese entry is stable: no cookie redirect here. */</script>'
    return ('<script>(function(){var m=document.cookie.match(/(?:^|;\\s*)wb_lang=(en|zh)/);'
            'if(m&&m[1]==="zh"){location.replace("/assets/index-zh.html");}})();</script>')


def inject(html, lang):
    assert "</head>" in html
    if lang == "zh":
        # 中文入口放进 /assets/，与 bundle 同目录；bundle 内的图标是绝对路径 /assets/…，不受影响
        html = html.replace("./assets/", "./")
    # guide 必须在 React bundle 之前执行
    html = html.replace("<head>", "<head>\n    " + build_guide(lang), 1)
    html = html.replace("</head>", "    " + build_script(lang) + "\n  </head>", 1)
    return html


os.makedirs(OUT, exist_ok=True)
en_out = inject(en_html, "en")
zh_out = inject(zh_html, "zh")
open(os.path.join(OUT, "index.html"), "w", encoding="utf-8", newline="").write(en_out)
# 根目录不再放 index-zh.html（server.py 会 404）
old_root_zh = os.path.join(OUT, "index-zh.html")
if os.path.isfile(old_root_zh):
    os.remove(old_root_zh)

# 6. 静态资源：只带「当前两套 HTML 实际引用」的文件
#    本地 dist/assets 里堆了 140+ 个历史 build 的旧 bundle，绝不能整包传上服务器。
def bundles(html_path):
    t = open(html_path, encoding="utf-8").read()
    return (re.search(r"\./assets/(index-[\w-]+\.js)", t).group(1),
            re.search(r"\./assets/(index-[\w-]+\.css)", t).group(1))


en_en = bundles(os.path.join(P, "dist", "index.html"))
zh_zh = bundles(os.path.join(P, "dist-zh", "index.html"))
keep = set(en_en) | set(zh_zh)
src_assets = os.path.join(P, "dist", "assets")
for name in os.listdir(src_assets):
    if name.endswith((".svg", ".png", ".webp")):
        keep.add(name)

assets = os.path.join(OUT, "assets")
shutil.rmtree(assets, ignore_errors=True)
os.makedirs(assets, exist_ok=True)
for name in sorted(keep):
    s = os.path.join(src_assets, name)
    if not os.path.isfile(s):
        s = os.path.join(P, "dist-zh", "assets", name)
    if os.path.isfile(s):
        shutil.copy2(s, os.path.join(assets, name))
print("  收敛后 assets 保留:", len(os.listdir(assets)), "个文件（4 个当前 bundle + 图标）")

cut = os.path.join(OUT, "assets-cut")
os.makedirs(cut, exist_ok=True)
src_cut = os.path.join(P, "dist", "assets-cut")
if os.path.isdir(src_cut):
    for name in os.listdir(src_cut):
        s = os.path.join(src_cut, name)
        if os.path.isfile(s):
            shutil.copy2(s, os.path.join(cut, name))

for name in ("favicon.png",):
    s = os.path.join(P, "dist", name)
    if os.path.isfile(s):
        shutil.copy2(s, os.path.join(OUT, name))

# 中文入口必须在 assets/ 清空、重建之后写入
open(os.path.join(assets, "index-zh.html"), "w", encoding="utf-8", newline="").write(zh_out)
print("  中文入口已写入 assets/index-zh.html（在 server.py 白名单内）")

# 7. 语法自检：抽出内联 JS 给 node --check
for lang, fn in (("en", "index.html"), ("zh", "assets/index-zh.html")):
    t = open(os.path.join(OUT, fn), encoding="utf-8").read()
    blocks = re.findall(r"<script>(.*?)</script>", t, re.S)
    assert len(blocks) == 2, "%s 应有 2 个内联脚本，实际 %d" % (fn, len(blocks))
    js = blocks[1].replace('var LANG = "%s";' % lang, 'var LANG = "%s";' % lang)
    open(os.path.join(WS, "_deploy_check_%s.js" % lang), "w", encoding="utf-8").write(js)

print("=== 部署产物 ===")
for root, dirs, files in os.walk(OUT):
    rel = os.path.relpath(root, OUT)
    print("  %-14s %d 个文件" % (rel, len(files)))
print("index.html               :", os.path.getsize(os.path.join(OUT, "index.html")), "B")
print("assets/index-zh.html    :", os.path.getsize(os.path.join(OUT, "assets", "index-zh.html")), "B")
print("内联 JS 已导出供 node --check")
