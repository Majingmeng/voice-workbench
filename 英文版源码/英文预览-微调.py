# -*- coding: utf-8 -*-
"""大萌 2026-12-10 看预览后给的定稿微调（在 准备.py + 替换.py 之后跑）。

只改文案与删除两处测试遗留 UI，不动布局 / 字体 / 样式。
每条都做存在性断言，源码结构一变就报错，避免静默漏改。
"""
import os, sys

ROOT = r"D:\workbuddy存储\2026-12-09-19-10-21\英文版预览"

EDITS = [
    # ---- App.tsx ----
    ("src/App.tsx", "1/3 下载按钮统一为 Download：生成结果卡",
     '''  const downloadLabel = multi
    ? activeSeg === 0
      ? "Download full audio"
      : `Download part ${activeSeg}`
    : "Download Audio";''',
     '''  const downloadLabel = multi
    ? activeSeg === 0
      ? "Download"
      : `Download part ${activeSeg}`
    : "Download";'''),

    ("src/App.tsx", "1/3 下载按钮统一为 Download：历史列表行",
     '''                      ↓ {hasMerged ? "Download full audio" : "Download"}''',
     '''                      ↓ Download'''),

    ("src/App.tsx", "3/3 下载按钮统一为 Download：音频预览卡底部主按钮",
     '''                  Download{selected.merged_file?.url && !selected.merged_file?.error ? "Full" : "Audio"}''',
     '''                  Download'''),

    ("src/App.tsx", "去掉测试遗留 UI：音频预览卡右上角「示例作品」徽标",
     '''            <h2>Audio Preview</h2>
            <span>Sample work</span>''',
     '''            <h2>Audio Preview</h2>'''),

    ("src/App.tsx", "去掉测试遗留 UI：下载按钮下方「示例音频信息」小字",
     '''              </div>
              <small>MP3 · 44.1 kHz · Sample audio info</small>
            </>''',
     '''              </div>
            </>'''),

    ("src/App.tsx", "4 Instant Voice Cloning → Voice Clone（管理页权限项，全局）",
     "Instant Voice Cloning", "Voice Clone"),

    # ---- CreateVoicePage.tsx ----
    ("src/CreateVoicePage.tsx", "4 Instant Voice Cloning → Voice Clone（Create Voice 页 tab）",
     "Instant Voice Cloning", "Voice Clone"),

    # 准备脚本漏网的一行中文开发注释（不渲染，清掉让残留报告干净）
    ("src/App.tsx", "清理剩余中文开发注释",
     '''     再按数组重建 DOM。行号 = 数组下标，处处一致，从结构上杜绝跑行/顶字/错位。 */''',
     '''     Rebuild the DOM from the array so line numbers stay in sync. */'''),
]

errors = []
for rel, desc, old, new in EDITS:
    p = os.path.join(ROOT, rel)
    if not os.path.exists(p):
        errors.append(f"[缺文件] {rel}")
        continue
    t = open(p, encoding="utf-8").read()
    n = t.count(old)
    if n == 0:
        errors.append(f"[未命中] {rel} :: {desc}")
        continue
    t = t.replace(old, new)
    open(p, "w", encoding="utf-8", newline="").write(t)
    print(f"OK  {rel}  x{n}  {desc}")

if errors:
    print("\n=== 有未命中项，请核对源码 ===", file=sys.stderr)
    for e in errors:
        print(e, file=sys.stderr)
    sys.exit(1)
print("\n微调完成，共", len(EDITS), "条规则全部命中")


# ---------------------------------------------------------------------------
# 3（大萌 2026-12-10）：管理页整页回退中文
# 用线上中文原始源码的 Admin 组件整段覆盖，文案/数字格式/注释全部原样复原。
# 范围：function VoicePermChip → function LoginPage 之前（含 AdminAccountRow、AdminPage）。
# ---------------------------------------------------------------------------
ZH_SRC = r"D:\workbuddy存储\2026-11-19-17-51-28\elevenlabs-tts\新UI源码\src\App.tsx"


def restore_admin():
    en_path = os.path.join(ROOT, "src", "App.tsx")
    en = open(en_path, encoding="utf-8").read().replace("\r\n", "\n")
    zh = open(ZH_SRC, encoding="utf-8").read().replace("\r\n", "\n")
    en_lines, zh_lines = en.split("\n"), zh.split("\n")

    def find(lines, marker):
        hits = [i for i, l in enumerate(lines) if l.startswith(marker)]
        if len(hits) != 1:
            raise RuntimeError(f"标记 {marker!r} 命中 {len(hits)} 次，应为 1 次")
        return hits[0]

    START, END = "function VoicePermChip(", "function LoginPage("
    en_s, en_e = find(en_lines, START), find(en_lines, END)
    zh_s, zh_e = find(zh_lines, START), find(zh_lines, END)

    n_en, n_zh = en_e - en_s, zh_e - zh_s
    if n_en != n_zh:
        raise RuntimeError(f"Admin 段行数不一致：英文版 {n_en} 行 / 中文原文 {n_zh} 行，拒绝覆盖")

    en_lines[en_s:en_e] = zh_lines[zh_s:zh_e]
    open(en_path, "w", encoding="utf-8", newline="").write("\n".join(en_lines))
    print(f"OK  管理页整段回退中文：英文版 {en_s+1}-{en_e} 行 ← 中文原文 {zh_s+1}-{zh_e} 行（{n_zh} 行）")
    return en_s + 1, en_e


admin_range = restore_admin()

# 最终中文残留报告：区分「管理页有意保留」与「其他页面漏翻」
import re
han = re.compile(r"[\u4e00-\u9fa5]")
p = os.path.join(ROOT, "src", "App.tsx")
lines = open(p, encoding="utf-8").read().split("\n")
a, b = admin_range
admin_hits = [i for i, l in enumerate(lines, 1) if han.search(l) and a <= i <= b]
other_hits = [i for i, l in enumerate(lines, 1) if han.search(l) and not (a <= i <= b)]
print(f"中文残留：管理页 {len(admin_hits)} 行（有意保留），其他页面 {len(other_hits)} 行")
if other_hits:
    print("!! 其他页面仍有中文，行号：", other_hits[:20], file=sys.stderr)

