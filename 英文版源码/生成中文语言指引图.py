# -*- coding: utf-8 -*-
"""把中文态顶栏截图压成 1400x900 白底 webp，并把 base64 + 高亮框坐标
   写回 preview_lang.js 的两个占位符。可重复执行。

   前置：node shot-onb-lang-zh.mjs（截中文态顶栏 + spots-lang-zh.json）
"""
from PIL import Image
import base64, io, os, json, re

BASE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(BASE, "引导底图-英文")
NAME = "6-语言切换-ZH.png"
CW, CH = 1400, 900

SPOTS = json.load(open(os.path.join(SRC, "spots-lang-zh.json"), encoding="utf-8"))
box = SPOTS[NAME]["lang"]  # [x%, y%, w%, h%]

im = Image.open(os.path.join(SRC, NAME)).convert("RGB")
W, H = im.size
scale = min(CW / W, CH / H)
nw, nh = round(W * scale), round(H * scale)
im = im.resize((nw, nh), Image.LANCZOS)
canvas = Image.new("RGB", (CW, CH), (255, 255, 255))
px, py = (CW - nw) // 2, (CH - nh) // 2
canvas.paste(im, (px, py))
buf = io.BytesIO()
canvas.save(buf, "WEBP", quality=84, method=6)
uri = "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

# [x, y, w, h] -> 画布百分比，和英文版生成脚本同一套换算
x, y, w, h = box
x0, y0, x1, y1 = x, y, x + w, y + h
spot = [
    round((px + x0 / 100 * nw) / CW * 100, 2),
    round((py + y0 / 100 * nh) / CH * 100, 2),
    round((x1 - x0) / 100 * nw / CW * 100, 2),
    round((y1 - y0) / 100 * nh / CH * 100, 2),
]

p = os.path.join(BASE, "preview_lang.js")
s = open(p, encoding="utf-8").read()
new_img = '  var LANG_TOUR_IMG = "%s";' % uri
new_spot = "  var LANG_TOUR_SPOT = [%s];" % ", ".join(str(v) for v in spot)
s, n1 = re.subn(r'  var LANG_TOUR_IMG = "[^"]*";', lambda m: new_img, s, count=1)
s, n2 = re.subn(r"  var LANG_TOUR_SPOT = \[[^\]]*\];", lambda m: new_spot, s, count=1)
assert n1 == 1 and n2 == 1, "preview_lang.js 里找不到占位符"
open(p, "w", encoding="utf-8", newline="\n").write(s)

print("图片 %dx%d -> %dx%d pad=(%d,%d) %.1f KB" % (W, H, nw, nh, px, py, len(uri) * 0.75 / 1024))
print("spot[lang] =", spot)
print("preview_lang.js 已更新")
