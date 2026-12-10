# -*- coding: utf-8 -*-
"""把「引导底图-英文/」里的英文版真实界面截图压成 webp、
   统一到 1400x900 白底画布，并按 spots.json 的实测元素位置换算高亮框，
   内嵌进 src/onbShots.ts。可重复执行。

   前置：node shot-onb-en.mjs  （说话人识别 5 个状态）
         node shot-onb-lang.mjs（界面语言切换顶栏）
   备份：原中文底图版见 src/onbShots.zh.ts.bak
"""
from PIL import Image, ImageDraw
import base64, io, os, json

BASE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(BASE, "引导底图-英文")
OUT = os.path.join(BASE, "src", "onbShots.ts")
CW, CH = 1400, 900

PLAN = {
    "paste":       ("1-粘贴.png",       None,  "1-粘贴.png"),
    "paste_blank": ("1-粘贴.png",       None,  "1-粘贴.png"),
    "mark":        ("2-标记.png",        None,  "2-标记.png"),
    "discover":    ("4-发现新角色.png",  None,  "4-发现新角色.png"),
    "confirm":     ("5-确认写回.png",    None,  "5-确认写回.png"),
    "lang":        ("6-语言切换.png",    None,  "6-语言切换.png"),
}
# 每步用到哪个高亮目标（spots.json / spots-lang.json 里的键）
SPOT_KEYS = {
    "paste":       {"text": ("1-粘贴.png", "text"), "split": ("1-粘贴.png", "split")},
    "mark":        {"ai": ("2-标记.png", "ai")},
    "discover":    {"panel": ("4-发现新角色.png", "panel")},
    "confirm":     {"apply": ("5-确认写回.png", "apply")},
    "lang":        {"lang": ("6-语言切换.png", "lang")},
}
SPOTS = json.load(open(os.path.join(SRC, "spots.json"), encoding="utf-8"))
SPOTS.update(json.load(open(os.path.join(SRC, "spots-lang.json"), encoding="utf-8")))


def to_quad(box):
    """[x%, y%, w%, h%] -> (x0%, y0%, x1%, y1%)"""
    x, y, w, h = box
    return (x, y, x + w, y + h)


def blank_textarea(im, quad):
    """把粘贴页文本框内的示例文字抹掉，保留边框，供第 1 步做「粘贴进来」动画。"""
    W, H = im.size
    x0, y0, x1, y1 = quad
    bx0, by0 = int(W * x0 / 100) + 3, int(H * y0 / 100) + 3
    bx1, by1 = int(W * x1 / 100) - 3, int(H * y1 / 100) - 3
    bg = im.getpixel((int(W * 0.12), int(H * 0.60)))
    im.paste(bg, (bx0, by0, bx1, by1))
    return im


def build(key, name, box, spot_file):
    im = Image.open(os.path.join(SRC, name))
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        flat = Image.new("RGB", im.size, (255, 255, 255))
        flat.paste(im, mask=im.split()[-1])
        im = flat
    else:
        im = im.convert("RGB")
    if box:
        im = im.crop(box)
    if key == "paste_blank":
        im = blank_textarea(im, to_quad(SPOTS["1-粘贴.png"]["text"]))
    W, H = im.size
    scale = min(CW / W, CH / H)
    nw, nh = round(W * scale), round(H * scale)
    im = im.resize((nw, nh), Image.LANCZOS).convert("RGB")
    # 弹窗截图自带圆角 + 投影：contain 到纯白画布后，四角「圆外」刷白，边界无缝。
    # 顶栏截图是矩形 UI 裁切，不需要这一步。
    if key != "lang":
        r = max(30, round(min(nw, nh) * 0.06))
        corner = Image.new("L", (r, r), 255)
        ImageDraw.Draw(corner).ellipse((0, 0, 2 * r, 2 * r), fill=0)
        lr = corner.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        tb = corner.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        lr_tb = lr.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        white = (255, 255, 255)
        im.paste(white, (0, 0), corner)
        im.paste(white, (nw - r, 0), lr)
        im.paste(white, (0, nh - r), tb)
        im.paste(white, (nw - r, nh - r), lr_tb)
    canvas = Image.new("RGB", (CW, CH), (255, 255, 255))
    px, py = (CW - nw) // 2, (CH - nh) // 2
    canvas.paste(im, (px, py))
    buf = io.BytesIO()
    canvas.save(buf, "WEBP", quality=84, method=6)
    raw = buf.getvalue()
    print("  %-12s %-22s -> %dx%d pad=(%d,%d) %6.1f KB" %
          (key, name, nw, nh, px, py, len(raw) / 1024))
    return "data:image/webp;base64," + base64.b64encode(raw).decode("ascii"), (px, py, nw, nh)


def conv(quad, geom):
    px, py, nw, nh = geom
    x0, y0, x1, y1 = quad
    return [round((px + x0 / 100 * nw) / CW * 100, 2),
            round((py + y0 / 100 * nh) / CH * 100, 2),
            round((x1 - x0) / 100 * nw / CW * 100, 2),
            round((y1 - y0) / 100 * nh / CH * 100, 2)]


def main():
    lines = [
        "// 由 英文版预览-生成onbShots.py 生成，勿手改。底图 = 英文版真实界面截图（1400x900 画布内嵌 webp）。",
        "// 重新生成：node shot-onb-en.mjs && python 英文版预览-生成onbShots.py",
        "// 原中文底图版本备份见 src/onbShots.zh.ts.bak",
        "// spot 为画布百分比 [x%, y%, w%, h%]",
        "",
        "export type OnbShot = { src: string; spots: Record<string, [number, number, number, number]> };",
        "",
    ]
    total = 0
    for key, (name, box, spot_file) in PLAN.items():
        uri, geom = build(key, name, box, spot_file)
        total += len(uri)
        base_key = "paste" if key == "paste_blank" else key
        body = ", ".join(
            '%s: [%s]' % (k, ", ".join(str(v) for v in conv(to_quad(SPOTS[f][s]), geom)))
            for k, (f, s) in SPOT_KEYS.get(base_key, {}).items()
        )
        lines.append("export const SHOT_%s: OnbShot = {" % key.upper())
        lines.append('  src: "%s",' % uri)
        lines.append("  spots: { %s }," % body)
        lines.append("};")
        lines.append("")
    open(OUT, "w", encoding="utf-8", newline="\n").write("\n".join(lines))
    print("--- 内嵌合计 %.0f KB ; TS %.0f KB" % (total / 1024, os.path.getsize(OUT) / 1024))


if __name__ == "__main__":
    main()
