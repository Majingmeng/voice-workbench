# -*- coding: utf-8 -*-
"""
兼职版独立窗口客户端（薄壳）：只负责用独立窗口打开中心服务地址。
界面、账号、历史、额度全在服务端，本机不保存任何 API Key。

服务器地址来源（按优先级）：
  1) 命令行第一个参数，例如  客户端.exe https://xxx.example.com/
  2) exe 同目录的 server.txt
  3) 下面写死的 DEFAULT_URL
"""
import os
import sys
import urllib.request

# 让内嵌的 WebView2 强制直连、不走系统代理。
# 有些网络软件/安全软件按进程分流：Edge 浏览器放行，但 msedgewebview2.exe
# 的 POST 被拦（表现为「网页能登录、exe 登录报 405 / 服务器返回异常」）。
# 服务器是国内固定地址，直连即可。若确实需要走代理，设 WB_TTS_USE_PROXY=1 关闭本行为。
if os.environ.get("WB_TTS_USE_PROXY") != "1":
    _prev = os.environ.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "")
    if "--no-proxy-server" not in _prev:
        os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (_prev + " --no-proxy-server").strip()

import webview

DEFAULT_URL = "http://127.0.0.1:8766/"
BASE_DIR = os.path.dirname(os.path.abspath(
    sys.executable if getattr(sys, "frozen", False) else __file__))
CONF_PATH = os.path.join(BASE_DIR, "server.txt")


def get_url():
    if len(sys.argv) > 1 and sys.argv[1].strip().startswith("http"):
        return sys.argv[1].strip().rstrip("/") + "/"
    try:
        with open(CONF_PATH, "r", encoding="utf-8") as f:
            s = f.read().strip().splitlines()[0].strip()
        if s.startswith("http"):
            return s.rstrip("/") + "/"
    except Exception:
        pass
    return DEFAULT_URL


def reachable(url):
    try:
        urllib.request.urlopen(url + "api/ping", timeout=6)
        return True
    except Exception:
        return False


OFFLINE_HTML = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>连不上工作台服务</title>
<style>body{margin:0;font-family:"Microsoft YaHei",sans-serif;background:#F6F7F9;color:#071A24;
display:flex;align-items:center;justify-content:center;height:100vh}
.c{background:#fff;border:1px solid rgba(7,26,36,.1);border-radius:14px;padding:32px 36px;max-width:520px;
box-shadow:0 12px 40px rgba(16,24,40,.08);line-height:1.8}
h2{margin:0 0 12px;font-size:20px}p{margin:8px 0;color:#4A5A66;font-size:14px}
code{background:#F3F0FF;color:#5B45D6;padding:2px 7px;border-radius:5px;font-size:13px}
b{color:#071A24}</style></head><body><div class="c">
<h2>暂时连不上工作台服务</h2>
<p>当前地址：<code>%s</code></p>
<p>常见原因：管理员那台服务电脑没开机 / 没联网，或者地址填错了。</p>
<p>把这一屏截图发给管理员就行；如果地址变了，让他给你一份新的 <b>server.txt</b>，
放在这个 exe 同一个文件夹里，再重新双击打开。</p></div></body></html>"""


def main():
    url = get_url()
    if reachable(url):
        target = url
    else:
        tmp = os.path.join(BASE_DIR, "_offline.html")
        try:
            with open(tmp, "w", encoding="utf-8") as f:
                f.write(OFFLINE_HTML % url)
            target = tmp
        except Exception:
            target = url
    webview.create_window(
        "ElevenLabs v4 · 文本转语音工作台",
        target, width=1460, height=960, min_size=(1120, 720),
        background_color="#F6F7F9")
    webview.start()


if __name__ == "__main__":
    # 打包后自检：只检查运行环境依赖，不开窗口，结果写到 exe 同目录
    if len(sys.argv) > 1 and sys.argv[1] == "--self-test":
        rep = []
        try:
            import webview  # noqa: F401
            rep.append("webview OK")
            try:
                import clr  # noqa: F401
                rep.append("clr OK")
            except Exception as e:
                rep.append("clr FAIL %r" % (e,))
            try:
                import webview.platforms.edgechromium  # noqa: F401
                rep.append("edgechromium OK")
            except Exception as e:
                rep.append("edgechromium FAIL %r" % (e,))
        except Exception as e:
            rep.append("webview FAIL %r" % (e,))
        try:
            rep.append("url=" + get_url())
        except Exception as e:
            rep.append("url FAIL %r" % (e,))
        try:
            with open(os.path.join(BASE_DIR, "_client_selftest.txt"), "w", encoding="utf-8") as f:
                f.write("\n".join(rep))
        except Exception:
            pass
        sys.exit(0)
    main()
