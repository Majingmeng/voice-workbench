# -*- coding: utf-8 -*-
"""从「线上新版」源码还原预览副本 src，并清空含中文的注释。
每次重跑替换前先执行本脚本，保证结果可复现、不会被上一轮替换污染。
"""
import os
import re
import shutil

SOURCE = r"D:\workbuddy存储\2026-11-19-17-51-28\elevenlabs-tts\新UI源码"
ROOT = r"D:\workbuddy存储\2026-12-09-19-10-21\英文版预览"
SRC_SRC = os.path.join(SOURCE, "src")
DST_SRC = os.path.join(ROOT, "src")

han = re.compile(r"[\u4e00-\u9fa5]")

# 1. 还原 src（只搬源码，不碰 node_modules / dist / 其他资产）
for f in os.listdir(SRC_SRC):
    if f.endswith((".ts", ".tsx", ".css")):
        shutil.copy2(os.path.join(SRC_SRC, f), os.path.join(DST_SRC, f))

# 2. 清空含中文的注释（只处理「行首就是注释标记」的行，绝不跨行匹配，
#    避免把字符串里碰巧出现的 /* 误当成注释 —— 例如 accept="audio/*"）
for f in os.listdir(DST_SRC):
    if not f.endswith((".ts", ".tsx", ".css")):
        continue
    p = os.path.join(DST_SRC, f)
    lines = open(p, encoding="utf-8").read().splitlines()
    out, in_block = [], False
    for line in lines:
        s = line.lstrip()
        indent = line[: len(line) - len(s)]
        if in_block:
            if "*/" in line:
                out.append(line[: line.index("*/") + 2])
                in_block = False
            else:
                out.append(indent + "*")
            continue
        if s.startswith("//") and han.search(line):
            out.append(indent + "//")
        elif s.startswith("/*") and han.search(line):
            if "*/" in line:
                out.append(indent + "/* */")
            else:
                in_block = True
                out.append(indent + "/*")
        else:
            out.append(line)
    open(p, "w", encoding="utf-8", newline="").write("\n".join(out) + "\n")

# 3. 页面级元信息：英文标题 / lang
site = os.path.join(ROOT, ".figma", "make", "site.json")
if os.path.exists(site):
    s = open(site, encoding="utf-8").read()
    s = s.replace('"title": "配音工作台"', '"title": "Voice Studio"')
    s = s.replace('"language": "zh-CN"', '"language": "en"')
    open(site, "w", encoding="utf-8", newline="").write(s)

print("准备完成：src 已还原自线上新版，中文注释已清空，title/lang 已英文化。")
