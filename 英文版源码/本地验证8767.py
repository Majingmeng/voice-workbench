# -*- coding: utf-8 -*-
"""一次性本地验证 8767 部署产物：起临时静态服务（8901）+ 无头 Edge 断言，跑完即关。

不触碰 8899 本地预览服务，不连外网，不改任何线上文件。
"""
import http.server
import os
import re
import socketserver
import subprocess
import sys
import threading

WS = r"D:\workbuddy存储\2026-12-09-19-10-21"
ROOT = os.path.join(WS, "部署-8767")
sys.path.insert(0, os.path.join(WS, "英文版预览"))
import preview_server as ps  # 只借它的 mock API 注入，用来渲染完整界面

EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
PORT = 8901


class H(http.server.SimpleHTTPRequestHandler):
    missing = []

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def send_error(self, code, *a, **kw):
        if code == 404:
            H.missing.append(self.path)
        return super().send_error(code, *a, **kw)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path in ("/", "/index.html", "/assets/index-zh.html"):
            fn = "index.html" if path in ("/", "/index.html") else os.path.join("assets", "index-zh.html")
            html = open(os.path.join(ROOT, fn), encoding="utf-8").read()
            # ?nologin=1 模拟真实 8767 的未登录首屏（不注入 mock admin 会话）
            if "nologin" not in self.path:
                html = html.replace("</head>", ps.INJECT + "</head>", 1)
            data = html.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        return super().do_GET()

    def log_message(self, *a):
        pass


class S(socketserver.TCPServer):
    allow_reuse_address = True


srv = S(("127.0.0.1", PORT), H)
t = threading.Thread(target=srv.serve_forever, daemon=True)
t.start()
print("临时验证服务 127.0.0.1:%d 已起" % PORT, flush=True)


def dump(url, tag):
    udd = os.path.join(WS, ".edge-verify-" + tag)
    out = subprocess.run(
        [EDGE, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run",
         "--disable-extensions", "--disable-background-networking",
         "--user-data-dir=" + udd, "--virtual-time-budget=7000", "--dump-dom", url],
        capture_output=True, timeout=90).stdout.decode("utf-8", "replace")
    return out


def check(name, cond, extra=""):
    print(("  [OK] " if cond else "  [FAIL] ") + name + (" " + extra if extra else ""), flush=True)
    return cond


ok = True
print("\n=== 英文态 / ===")
en = dump("http://127.0.0.1:%d/" % PORT, "en")
ok &= check("主界面渲染（Voice Script）", "Voice Script" in en)
ok &= check("admin 会话（Administrator）", "Administrator" in en)
ok &= check("顶栏语言按钮挂载（DOM 节点）", 'class="lang-switch"' in en)
ok &= check("主界面不显示浮动入口", 'class="wb-lang-float"' not in en)
ok &= check("English 为选中态", 'data-lang="en" aria-checked="true"' in en or
            re.search(r'class="ls-opt is-active" data-lang="en"', en) is not None)
ok &= check("Figma 五态色值注入", "#EAE3FF" in en and "#DFD3FF" in en and "#7139FF" in en)
ok &= check("顶栏演示按钮紫描边", "#BCA7F2" in en)
ok &= check("无预览专用 mock 中文化残留", "Keep mock data" not in en)

print("\n=== 中文态 /index-zh.html ===")
zh = dump("http://127.0.0.1:%d/assets/index-zh.html" % PORT, "zh")
ok &= check("中文界面渲染（配音脚本）", "配音脚本" in zh)
ok &= check("顶栏语言按钮挂载（DOM 节点）", 'class="lang-switch"' in zh)
ok &= check("主界面不显示浮动入口", 'class="wb-lang-float"' not in zh)
ok &= check("中文为选中态", re.search(r'class="ls-opt is-active" data-lang="zh"', zh) is not None)
ok &= check("无英文界面文案残留（Voice Script）", "Voice Script" not in zh)
ok &= check("中文页 bundle 可加载", "index-DcjdjkNc.js" in zh or "管理员" in zh or "账号管理" in zh)

print("\n=== 未登录首屏（模拟真实 8767 登录页）===")
lg = dump("http://127.0.0.1:%d/?nologin=1" % PORT, "login")
ok &= check("登录页渲染（Welcome back / Sign in）", "Welcome back" in lg or "Sign in" in lg)
ok &= check("浮动语言入口挂载", 'class="wb-lang-float"' in lg)
ok &= check("登录页语言按钮存在（DOM 节点）", 'class="lang-switch"' in lg)
ok &= check("English 为选中态", 'class="ls-opt is-active" data-lang="en"' in lg or
            'data-lang="en" aria-checked="true"' in lg)

print("\n=== 切换 URL 构造（静态断言）===")
for fn in ("index.html", os.path.join("assets", "index-zh.html")):
    t2 = open(os.path.join(ROOT, fn), encoding="utf-8").read()
    hit = 'to === "zh" ? "/assets/index-zh.html" : "/index.html"' in t2
    ok &= check(fn + " 含白名单内互跳逻辑", hit)
    ok &= check(fn + " 含 cookie 逻辑", "wb_lang" in t2)
    ok &= check(fn + " 无根目录 index-zh.html 残留", '"./index-zh.html"' not in t2)

ok &= check("根目录不再有 index-zh.html", not os.path.isfile(os.path.join(ROOT, "index-zh.html")))
ok &= check("中文入口在 assets/ 内", os.path.isfile(os.path.join(ROOT, "assets", "index-zh.html")))

print("\n=== 资源 404 检查 ===")
f404 = [p for p in H.missing if "favicon" not in p]
ok &= check("无静态资源 404", len(f404) == 0, str(f404[:8]) if f404 else "")

srv.shutdown()
srv.server_close()
print("\n=== 临时服务已关闭，未留后台进程 ===")
print("总结果:", "全部通过" if ok else "有失败项")
sys.exit(0 if ok else 1)
