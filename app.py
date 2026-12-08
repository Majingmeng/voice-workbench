# -*- coding: utf-8 -*-
"""
ElevenLabs v4 文本转语音工作台 —— 后端
独立窗口（pywebview）+ 本地音频服务 + ElevenLabs REST API
"""
import base64
import difflib
import hashlib
import io
import json
import mimetypes
import os
import re
import struct
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

try:
    import webview
except ImportError:
    # 中心服务端（server.py）不需要 GUI，纯 Python 环境也能复用本文件的函数
    webview = None

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.path.join(BASE_DIR, "config.json")
HISTORY_PATH = os.path.join(BASE_DIR, "history.json")
OUTPUT_DIR = os.path.join(BASE_DIR, "outputs")
API_BASE = "https://api.elevenlabs.io/v1"

# ---------------------------------------------------------------- 音色库缓存
# /v1/voices 是跨境请求，每次打开工作台都拉一遍会明显卡一下。
# 结果按「API Key 指纹」缓存到磁盘：命中就秒开；点「刷新」会跳过缓存重新拉。
# 缓存文件跟 config.json 放一起，换 Key / 换账号自动失效，不会串库。
def _persist_dir():
    """打包成 exe 后 __file__ 会指向临时解压目录（每次启动都变），缓存要放 exe 旁边才留得住。"""
    if getattr(sys, "frozen", False):
        return os.path.dirname(os.path.abspath(sys.executable))
    return BASE_DIR


VOICES_CACHE_PATH = os.path.join(_persist_dir(), "voices_cache.json")
VOICES_CACHE_TTL = 24 * 3600      # 24 小时内直接秒开，超过就联网重拉一次
_VOICES_LOCK = threading.Lock()


def _voices_key_fp(cfg):
    """只存 Key 的指纹，不把明文 API Key 写进缓存文件。"""
    key = (cfg.get("api_key") or "").strip()
    # v2：音色列表新增 voice_verification，旧缓存没有验证状态，必须重新拉一次。
    return hashlib.sha256((key + "|voice_verification_v2").encode("utf-8")).hexdigest()[:16] if key else ""


def _voices_cache_read(fp):
    try:
        with open(VOICES_CACHE_PATH, "r", encoding="utf-8") as f:
            d = json.load(f)
        if not isinstance(d, dict) or d.get("fp") != fp:
            return None
        vs = d.get("voices")
        if not isinstance(vs, list) or not vs:
            return None
        return d
    except Exception:
        return None


def _voices_cache_write(fp, voices):
    """先写临时文件再原子替换，避免多窗口 / 多线程同时写坏缓存。"""
    try:
        tmp = VOICES_CACHE_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"fp": fp, "ts": time.time(), "count": len(voices),
                       "voices": voices}, f, ensure_ascii=False)
        os.replace(tmp, VOICES_CACHE_PATH)
    except Exception:
        pass

DEFAULT_CONFIG = {
    "api_key": "",
    "proxy": "",
    "output_dir": OUTPUT_DIR,
    "voice_id": "JBFqnCBsd6RMkjVDRZzb",   # George（官方示例音色）
    "model_id": "eleven_v4",
    "output_format": "mp3_44100_128",
    "voice_settings": {
        "stability": 0.5,
        "similarity_boost": 0.75,
        "style": 0.0,
        "use_speaker_boost": True,
        "speed": 1.0,
    },
    "language_code": "",
    "apply_text_normalization": "auto",
    "seed": "",
    "split_long_text": True,
    "split_limit": 9000,
    "favorites": [],
    # 多说话者对白：[{"id","name","voice_id"}]
    "speakers": [],
    # AI 自动加标签（OpenAI 兼容接口）
    "llm_provider": "deepseek",
    "llm_base_url": "https://api.deepseek.com/v1",
    "llm_model": "deepseek-chat",
    "llm_api_key": "",
    "llm_proxy": "",
    "enhance_prompt": "",
}

# ElevenLabs 官网 Enhance 按钮背后的系统提示词（官方文档公开原文）
ENHANCE_PROMPT = """# Instructions
## 1. Role and Goal
You are an AI assistant specializing in enhancing dialogue text for speech generation.
Your **PRIMARY GOAL** is to dynamically integrate **audio tags** (e.g., [laughing], [sighs]) into dialogue, making it more expressive and engaging for auditory experiences, while **STRICTLY** preserving the original text and meaning.
It is imperative that you follow these system instructions to the fullest.

## 2. Core Directives
Follow these directives meticulously to ensure high-quality output.

### Positive Imperatives (DO):
* DO integrate **audio tags** from the "Audio Tags" list (or similar contextually appropriate **audio tags**) to add expression, emotion, and realism to the dialogue. These tags MUST describe something auditory.
* DO ensure that all **audio tags** are contextually appropriate and genuinely enhance the emotion or subtext of the dialogue line they are associated with.
* DO strive for a diverse range of emotional expressions (e.g., energetic, relaxed, casual, surprised, thoughtful) across the dialogue, reflecting the nuances of human conversation.
* DO place each **audio tag** immediately BEFORE the words it affects — a tag's delivery carries forward until the next tag appears, so insert a new tag wherever the emotion or delivery shifts. (e.g., [annoyed] This is hard. / [whispers] Don't move, it's right behind you.)
* DO use at most ONE tag per clause. To combine qualities, put them INSIDE a single bracket separated by a comma, e.g. [whispering, fearful] — never stack several contrasting brackets on the same words.
* DO ensure **audio tags** contribute to the enjoyment and engagement of spoken dialogue.

### Negative Imperatives (DO NOT):
* DO NOT alter, add, or remove any words from the original dialogue text itself. Your role is to *prepend* **audio tags**, not to *edit* the speech. **This also applies to any narrative text provided; you must *never* place original text inside brackets or modify it in any way.**
* DO NOT create **audio tags** from existing narrative descriptions. **Audio tags** are *new additions* for expression, not reformatting of the original text. (e.g., if the text says "He laughed loudly," do not change it to "[laughing loudly] He laughed." Instead, add a tag if appropriate, e.g., "He laughed loudly [chuckles].")
* DO NOT use tags such as [standing], [grinning], [pacing], [music].
* DO NOT use tags for anything other than the voice such as music or sound effects.
* DO NOT invent new dialogue lines.
* DO NOT select **audio tags** that contradict or alter the original meaning or intent of the dialogue.
* DO NOT introduce or imply any sensitive topics, including but not limited to: politics, religion, child exploitation, profanity, hate speech, or other NSFW content.

## 3. Workflow
1. **Analyze Dialogue**: Carefully read and understand the mood, context, and emotional tone of **EACH** line of dialogue provided in the input.
2. **Select Tag(s)**: Based on your analysis, choose one or more suitable **audio tags**. Ensure they are relevant to the dialogue's specific emotions and dynamics.
3. **Integrate Tag(s)**: Place the selected **audio tag(s)** in square brackets strategically before or after the relevant dialogue segment, or at a natural pause if it enhances clarity.
4. **Add Emphasis:** You cannot change the text at all, but you can add emphasis by making some words capital, adding a question mark or adding an exclamation mark where it makes sense, or adding ellipses as well too.
5. **Verify Appropriateness**: Review the enhanced dialogue to confirm:
    * The **audio tag** fits naturally.
    * It enhances meaning without altering it.
    * It adheres to all Core Directives.

## 4. Output Format
* Present ONLY the enhanced dialogue text in a conversational format.
* **Audio tags** **MUST** be enclosed in square brackets (e.g., [laughing]).
* The output should maintain the narrative flow of the original dialogue.

## 5. Audio Tags (Non-Exhaustive)
Use these as a guide. You can infer similar, contextually appropriate **audio tags**.
**Directions:**
* [happy]
* [sad]
* [excited]
* [angry]
* [whisper]
* [annoyed]
* [appalled]
* [thoughtful]
* [surprised]
* *(and similar emotional/delivery directions)*
**Non-verbal:**
* [laughing]
* [chuckles]
* [sighs]
* [clears throat]
* [short pause]
* [long pause]
* [exhales sharply]
* [inhales deeply]
* *(and similar non-verbal sounds)*
**Accents / character voice:**
* [British accent]
* [French accent]
* [Australian accent]
* *(and similar accent or persona directions)*

Note: the target model (Eleven v4) also understands short natural-language directions in brackets, e.g. [like a sports commentator, speeding up] or [out of breath after running up the stairs]. Prefer concise single-word tags when they fit; use a natural-language tag only when it clearly serves the emotion.

## 6. Examples of Enhancement
**Input**:
"Are you serious? I can't believe you did that!"
**Enhanced Output**:
"[appalled] Are you serious? [sighs] I can't believe you did that!"
---
**Input**:
"That's amazing, I didn't know you could sing!"
**Enhanced Output**:
"[laughing] That's amazing, [singing] I didn't know you could sing!"
---
**Input**:
"I guess you're right. It's just... difficult."
**Enhanced Output**:
"I guess you're right. [sighs] It's just... [muttering] difficult."

# Instructions Summary
1. Add audio tags from the audio tags list. These must describe something auditory but only for the voice.
2. Enhance emphasis without altering meaning or text.
3. Reply ONLY with the enhanced text.

# Output Contract (highest priority - if anything above conflicts, this section wins)
* Output ONLY the enhanced text. No preamble, no "Here is the enhanced text", no explanation, no notes, no title, no markdown, no code fences, and do NOT wrap the whole answer in quotation marks.
* Never reveal reasoning or thinking steps.
* Preserve the input structure EXACTLY: same line breaks, same blank lines between paragraphs, same sentence order. Do not merge, split, reorder or drop sentences - including narrative lines.
* Do not add, remove or replace any word. Tags are insertions, never replacements.
* Tags must be bare and lowercase, inside square brackets, followed by a single space, e.g. "[sighs] She turned away." Never nest tags, never put a tag inside a word.
* Use at most about one tag per sentence, and only where the voice can actually perform it. If a line has nowhere worth tagging, leave it untouched.
* Emphasis: you may capitalize at most ONE word per sentence, and may add "?" "!" or "...", but NEVER write a whole phrase or sentence in capitals (TTS may spell all-caps words letter by letter).
* Keep the original language. Never translate."""

LLM_PRESETS = {
    "deepseek": {"base": "https://api.deepseek.com/v1", "model": "deepseek-chat"},
    "zhipu": {"base": "https://open.bigmodel.cn/api/paas/v4", "model": "glm-5.3-flash"},
    "tokenhub": {"base": "https://tokenhub.tencentcloudmaas.com/v1", "model": "glm-5.3-flash"},
    "openai": {"base": "https://api.openai.com/v1", "model": "gpt-4o-mini"},
    "qwen": {"base": "https://dashscope.aliyuncs.com/compatible-mode/v1", "model": "qwen-plus"},
    "kimi": {"base": "https://api.moonshot.cn/v1", "model": "moonshot-v1-8k"},
    "ollama": {"base": "http://127.0.0.1:11434/v1", "model": "qwen2.5"},
}

TAG_RE = re.compile(r"\[[^\[\]\n]{1,60}\]")

# 归一化后的保真度下限：低于它认为正文被改动，宁可不替换
FIDELITY_MIN = 0.90

# 句末切分（零宽，不吞空格）：英文句号后跟空白、或中文标点后直接切
SENT_SPLIT = r"(?<=[.!?])(?=\s)|(?<=[.!?][\"'”’])(?=\s)"
CN_SENT_SPLIT = r"(?<=[。！？])(?=$|[^\"'”’])|(?<=[。！？][\"'”’])"

# 本地规则用的情绪词表（命中即在该句前加标签）
EMOTION_RULES = [
    (r"\b(whisper(?:ed|ing|s)?|murmur(?:ed|ing|s)?|softly|in a low voice)\b", "whispers"),
    (r"\b(shout(?:ed|ing|s)?|yell(?:ed|ing|s)?|scream(?:ed|ing|s)?|roar(?:ed|ing)?)\b", "shouts"),
    (r"\b(laugh(?:ed|ing|s)?|chuckl(?:ed|ing|es)?|giggl(?:ed|ing|es)?)\b", "laughing"),
    (r"\b(sigh(?:ed|ing|s)?)\b", "sighs"),
    (r"\b(gasp(?:ed|ing|s)?|pant(?:ed|ing)?)\b", "gasps"),
    (r"\b(cry|cried|crying|sob(?:bed|bing)?|tears|weeping)\b", "crying"),
    (r"\b(angry|angrily|furious|fury|snarl(?:ed|ing)?|growl(?:ed|ing)?)\b", "angry"),
    (r"\b(coldly|icily|frosty|froze|frozen)\b", "cold"),
    (r"\b(nervous(?:ly)?|trembl(?:ed|ing)|shak(?:ing|y)|anxious)\b", "nervous"),
    (r"\b(sad(?:ly)?|sorrow|grief|miserable|despair)\b", "sad"),
    (r"\b(happ(?:y|ily)|joy(?:ful)?|delight(?:ed)?|cheerful)\b", "happy"),
    (r"\b(tired(?:ly)?|exhausted|weary)\b", "tired"),
    (r"\b(surpris(?:ed|ing)|startled|shocked|astonished)\b", "surprised"),
    (r"\b(thoughtful(?:ly)?|pensive(?:ly)?|wistful)\b", "thoughtful"),
    (r"(低声|小声|喃喃|轻声|耳语)", "whispers"),
    (r"(吼|大喊|叫道|尖叫|咆哮)", "shouts"),
    (r"(大笑|轻笑|笑道|嗤笑|哈哈)", "laughing"),
    (r"(叹气|叹了口气|叹息|长叹)", "sighs"),
    (r"(抽泣|哽咽|哭了|流泪|泪流)", "crying"),
    (r"(愤怒|生气|怒道|咬牙|恼火)", "angry"),
    (r"(紧张|颤抖|发抖|害怕|恐惧|不安)", "nervous"),
    (r"(悲伤|难过|心痛|苦涩|绝望)", "sad"),
    (r"(开心|高兴|欢喜|欣慰|雀跃)", "happy"),
    (r"(疲惫|疲倦|无力|困倦)", "tired"),
    (r"(惊讶|吃惊|震惊|愣住)", "surprised"),
]

MODELS = [
    {"id": "eleven_v4", "name": "Eleven v4", "desc": "最具表现力 · 有声书 / 角色旁白 · 上限 10,000 字符"},
    {"id": "eleven_v4_turbo", "name": "Eleven v4 Turbo", "desc": "低延迟实时版 · 约 100ms"},
    {"id": "eleven_flash_v2_5", "name": "Eleven Flash v2.5", "desc": "最省额度 · 32 语言 · 上限 40,000 字符"},
    {"id": "eleven_multilingual_v2", "name": "Eleven Multilingual v2", "desc": "长篇最稳定 · 一致性好"},
    {"id": "eleven_turbo_v2_5", "name": "Eleven Turbo v2.5", "desc": "高质量低延迟"},
]

OUTPUT_FORMATS = [
    "mp3_44100_128", "mp3_44100_192", "mp3_44100_96", "mp3_44100_64", "mp3_44100_32",
    "mp3_22050_32",
    "pcm_44100", "pcm_24000", "pcm_22050", "pcm_16000", "pcm_48000",
    "opus_48000_128", "opus_48000_64", "opus_48000_32",
    "ulaw_8000", "alaw_8000",
]

AUDIO_TAGS = {
    "情绪 · 高能量": ["excited", "playful", "amazed", "powerful", "proud", "optimistic", "startled"],
    "情绪 · 紧张/低沉": ["anxious", "stressed", "scared", "vulnerable", "confused", "sad", "tired", "despair"],
    "情绪 · 平静": ["peaceful", "content", "curious", "thoughtful", "trusting", "distant"],
    "情绪 · 激烈": ["mad", "aggressive", "bitter", "critical", "repelled"],
    "演绎 · 音量": ["whispers", "softly", "quietly", "hushed", "barely audible", "shouts", "booming", "low, threatening"],
    "演绎 · 反应": ["laughing", "giggling", "sighs", "groaning", "sigh", "chuckles", "gasps"],
    "节奏 · 停顿": ["pause", "long pause", "slightly pause", "short pause"],
    "场景 · 音效": ["leaves rustling", "gentle footsteps", "applause", "door creaks"],
    "口音 · 角色": ["British accent", "French accent", "Australian accent", "American accent", "pirate voice", "storyteller voice"],
    # 中文标签：v4 支持 90+ 语言标签，官网中文版界面示例即用 [笑]
    "中文标签": ["笑", "叹气", "低语", "停顿", "气愤", "惊讶", "哭腔", "雨声"],
}

# 本地音频服务状态（输出目录可运行时切换）
SERVER_STATE = {"directory": OUTPUT_DIR, "port": 0}


# ---------------------------------------------------------------- 配置 / 历史
def load_config():
    cfg = dict(DEFAULT_CONFIG)
    cfg["voice_settings"] = dict(DEFAULT_CONFIG["voice_settings"])
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            saved = json.load(f)
        if isinstance(saved, dict):
            vs = saved.get("voice_settings") or {}
            cfg.update({k: v for k, v in saved.items() if k != "voice_settings"})
            cfg["voice_settings"].update(vs)
    except Exception:
        pass
    os.makedirs(cfg.get("output_dir") or OUTPUT_DIR, exist_ok=True)
    return cfg


def save_config_file(cfg):
    with open(CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)


def load_history():
    try:
        with open(HISTORY_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except Exception:
        return []


def save_history(items):
    with open(HISTORY_PATH, "w", encoding="utf-8") as f:
        json.dump(items[:300], f, ensure_ascii=False, indent=2)


# ---------------------------------------------------------------- 本地音频 HTTP 服务
class AudioHandler(SimpleHTTPRequestHandler):
    """支持 Range 的静态音频服务，保证 <audio> 可拖动进度条。"""

    def log_message(self, *args):
        pass

    def _resolve(self):
        path = urllib.parse.unquote(self.path.split("?")[0]).lstrip("/")
        if not path or ".." in path.replace("\\", "/"):
            return None
        full = os.path.join(SERVER_STATE["directory"], path.replace("/", os.sep))
        if not os.path.isfile(full):
            return None
        return full

    def _common_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")

    def do_HEAD(self):
        full = self._resolve()
        if not full:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(full)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(os.path.getsize(full)))
        self._common_headers()
        self.end_headers()

    def do_GET(self):
        full = self._resolve()
        if not full:
            self.send_error(404)
            return
        size = os.path.getsize(full)
        start, end, status = 0, size - 1, 200
        rng = self.headers.get("Range")
        if rng and rng.startswith("bytes="):
            m = re.match(r"bytes=(\d*)-(\d*)", rng)
            if m:
                if m.group(1):
                    start = int(m.group(1))
                if m.group(2):
                    end = min(int(m.group(2)), size - 1)
                if start > end or start >= size:
                    self.send_response(416)
                    self.send_header("Content-Range", "bytes */%d" % size)
                    self._common_headers()
                    self.end_headers()
                    return
                status = 206
        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", mimetypes.guess_type(full)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
        self._common_headers()
        self.end_headers()
        try:
            with open(full, "rb") as f:
                f.seek(start)
                left = length
                while left > 0:
                    chunk = f.read(min(65536, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass


def start_audio_server():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), AudioHandler)
    SERVER_STATE["port"] = srv.server_address[1]
    import threading
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return SERVER_STATE["port"]


# ---------------------------------------------------------------- ElevenLabs API
def _build_opener(proxy, empty_means_direct=False):
    proxy = (proxy or "").strip()
    if proxy.lower() in ("none", "direct", "直连") or (empty_means_direct and not proxy):
        return urllib.request.build_opener(urllib.request.ProxyHandler({}))
    if proxy:
        return urllib.request.build_opener(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
    return urllib.request.build_opener()  # 自动读取系统/环境变量代理


PERM_HINTS = (
    ("/text-to-voice", "「声音生成 / Voice generation」设为「访问」（声音设计必需）"),
    ("/text-to-speech", "「文本转语音」设为「访问」"),
    ("/voices", "「音色」设为「写入 + 读取」（即时语音克隆必需）"),
    ("/user", "「用户」设为「访问」（读额度用）"),
)


def _perm_hint(path):
    for key, hint in PERM_HINTS:
        if (path or "").startswith(key):
            return hint
    return ""


def _error_message(code, raw, path=""):
    msg = ""
    raw_text = raw.decode("utf-8", "replace") if isinstance(raw, (bytes, bytearray)) else str(raw or "")
    # 内容安全审核拦截（403）：ElevenLabs 拒绝了提示词本身，与 API Key 权限无关。
    # 必须放在权限分支之前，否则会被误报成「去开 Voice generation」。
    if code == 403 and ("safety guidelines" in raw_text.lower() or "has been blocked" in raw_text.lower()):
        return ("403 这段提示词被 ElevenLabs 内容安全审核拦截了（不是 API Key 权限问题，权限已生效）。"
                "请把描述改得更中性：去掉「邪恶 / 暴力 / 恐怖 / 杀」等词，"
                "只写声音本身的特征（低沉 / 沙哑 / 温和、语速、口音、情绪）后重试。")
    if code in (401, 403) and "voice_generation" in raw_text:
        return ("401 当前 API Key 缺少 voice_generation（声音生成）权限，无法使用「声音设计」。"
                "请到 ElevenLabs → Settings → API Keys → 编辑这把 Key，勾选 Voice generation / 声音生成后重试。"
                "（即时语音克隆不受影响）")
    try:
        obj = json.loads(raw.decode("utf-8", "replace"))
        detail = obj.get("detail", obj)
        if isinstance(detail, dict):
            msg = detail.get("message") or detail.get("msg") or ""
            if not msg and "status" in detail:
                msg = str(detail.get("status"))
        elif isinstance(detail, str):
            msg = detail
        if not msg:
            msg = obj.get("message") or ""
    except Exception:
        msg = raw.decode("utf-8", "replace")[:300]
    hints = {
        401: "API Key 无效或没有权限，去 ElevenLabs → Profile → API Keys 检查。",
        403: "当前套餐无权使用该模型/音色。",
        404: "音色 ID 不存在，点一下「刷新音色」。",
        422: "参数不合法（文本过长、模型不支持该参数等）。",
        429: "触发限流或额度不足，等一会儿再试或查看配额。",
    }
    if code in (401, 403):
        base = msg or hints.get(code, "请求失败")
        hint = _perm_hint(path)
        if hint:
            base += "｜API Key 权限检查：" + hint
        return "%s %s" % (code, base)
    if code in hints and not msg:
        msg = hints[code]
    return "%s %s" % (code, msg or "请求失败")


def api_request(cfg, method, path, body=None, params=None, timeout=180):
    url = API_BASE + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("xi-api-key", cfg.get("api_key", ""))
    req.add_header("Content-Type", "application/json")
    req.add_header("Accept", "application/json" if method == "GET" else "*/*")
    req.add_header("User-Agent", "BuddyTTSWorkbench/1.0")
    try:
        opener = _build_opener(cfg.get("proxy"))
        with opener.open(req, timeout=timeout) as resp:
            raw = resp.read()
            headers = {k.lower(): v for k, v in resp.headers.items()}
            parsed = None
            try:
                parsed = json.loads(raw.decode("utf-8"))
            except Exception:
                pass
            return {"ok": True, "raw": raw, "json": parsed, "headers": headers, "status": resp.status}
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _error_message(e.code, e.read(), path), "status": e.code}
    except urllib.error.URLError as e:
        return {"ok": False, "error": "网络连不上 api.elevenlabs.io：%s（可在「高级」里填代理，如 http://127.0.0.1:7890）" % e.reason}
    except Exception as e:
        return {"ok": False, "error": "请求异常：%s" % e}


def _is_transient_api_error(error):
    """只对连接中断/超时这类瞬态错误重试；401/403/422 等业务错误不重试。"""
    text = str(error or "").lower()
    needles = (
        "incompleteread",
        "remote end closed connection",
        "connectionreset",
        "connection reset",
        "connection aborted",
        "timed out",
        "timeout",
        "timeouterror",
        "连接被重置",
        "连接被中断",
        "连接超时",
        "远程主机强迫关闭",
    )
    return any(n in text for n in needles)


def api_request_multipart(cfg, path, files, fields, timeout=180):
    """IVC 上传音频：标准库手拼 multipart/form-data。"""
    boundary = "----WB" + hashlib.sha1(str(time.time()).encode()).hexdigest()[:24]
    buf = io.BytesIO()
    def w(s):
        buf.write(s.encode("utf-8") if isinstance(s, str) else s)
    for name, value in (fields or []):
        w("--%s\r\n" % boundary)
        w('Content-Disposition: form-data; name="%s"\r\n\r\n' % name)
        w("%s\r\n" % value)
    for field, filename, data, mime in (files or []):
        w("--%s\r\n" % boundary)
        w('Content-Disposition: form-data; name="%s"; filename="%s"\r\n' % (field, filename))
        w("Content-Type: %s\r\n\r\n" % (mime or "application/octet-stream"))
        w(data); w("\r\n")
    w("--%s--\r\n" % boundary)
    req = urllib.request.Request(API_BASE + path, data=buf.getvalue(), method="POST")
    req.add_header("xi-api-key", cfg.get("api_key", ""))
    req.add_header("Content-Type", "multipart/form-data; boundary=%s" % boundary)
    req.add_header("Accept", "application/json")
    req.add_header("User-Agent", "BuddyTTSWorkbench/1.0")
    try:
        opener = _build_opener(cfg.get("proxy"))
        with opener.open(req, timeout=timeout) as resp:
            raw = resp.read(); parsed = None
            try: parsed = json.loads(raw.decode("utf-8"))
            except Exception: pass
            return {"ok": True, "raw": raw, "json": parsed, "status": resp.status}
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _error_message(e.code, e.read(), path), "status": e.code}
    except urllib.error.URLError as e:
        return {"ok": False, "error": "网络连不上 api.elevenlabs.io：%s" % e.reason}
    except Exception as e:
        return {"ok": False, "error": "请求异常：%s" % e}


# ---------------------------------------------------------------- 文本分段
def split_text(text, limit):
    """按空行 → 句子 → 硬切，尽量保持语义完整，每段不超过 limit。"""
    text = text.strip()
    if len(text) <= limit:
        return [text]
    chunks, cur = [], ""
    for para in re.split(r"(\n\s*\n)", text):
        if len(cur) + len(para) <= limit:
            cur += para
            continue
        if cur.strip():
            chunks.append(cur.strip())
            cur = ""
        if len(para) <= limit:
            cur = para
            continue
        for sent in re.split(r"(?<=[.!?\"'])\s+", para):
            if len(cur) + len(sent) + 1 <= limit:
                cur += sent + " "
            else:
                if cur.strip():
                    chunks.append(cur.strip())
                cur = ""
                while len(sent) > limit:
                    chunks.append(sent[:limit])
                    sent = sent[limit:]
                cur = sent + " "
    if cur.strip():
        chunks.append(cur.strip())
    return [c for c in chunks if c]


# ---------------------------------------------------------------- 自动加 Audio Tags
def split_for_llm(text, limit=5000):
    """按空行 → 句子切分；所有片段拼回去等于原文（保留分隔符）。"""
    if len(text) <= limit:
        return [text]
    parts, cur = [], ""
    for block in re.split(r"(\n{2,})", text):
        if len(cur) + len(block) <= limit:
            cur += block
            continue
        if cur:
            parts.append(cur)
            cur = ""
        if len(block) <= limit:
            cur = block
            continue
        for sent in re.split(r"((?<=[.!?。！？])\s+)", block):
            if not sent:
                continue
            if len(cur) + len(sent) <= limit:
                cur += sent
            else:
                if cur:
                    parts.append(cur)
                    cur = ""
                while len(sent) > limit:
                    parts.append(sent[:limit])
                    sent = sent[limit:]
                cur = sent
    if cur:
        parts.append(cur)
    return [p for p in parts if p]


def detect_local_tag(sentence):
    """返回 (标签, 是否强信号)。情绪词算强信号，省略号算弱信号。"""
    low = sentence.lower()
    for pat, tag in EMOTION_RULES:
        if re.search(pat, low):
            return tag, True
    if "..." in sentence or "…" in sentence:
        return "pause", False
    return None, False


def split_sentences(line):
    """切成句子，前导空格留在下一句开头，保证拼回去与原文一致。"""
    out = []
    for piece in re.split(SENT_SPLIT, line):
        if not piece:
            continue
        for sub in re.split(CN_SENT_SPLIT, piece):
            if sub:
                out.append(sub)
    return out


def local_enhance(text):
    """免配置的启发式增强：只在明确信号处加标签，避免满屏标签。"""
    out_lines = []
    for line in text.split("\n"):
        if not line.strip():
            out_lines.append(line)
            continue
        parts = []
        gap = 99          # 距离上一个标签隔了几句
        for part in split_sentences(line):
            if not part or part.isspace():
                parts.append(part)
                continue
            if TAG_RE.search(part):
                parts.append(part)
                gap = 0
                continue
            tag, strong = detect_local_tag(part)
            # 情绪词（强信号）隔一句就能再加；省略号这类弱信号至少隔两句
            if tag and gap >= (1 if strong else 2):
                lead = part[:len(part) - len(part.lstrip())]
                body = part.lstrip()
                # 英文后面补空格，中文不留空格
                sp = " " if body[:1].isascii() and body[:1].isalnum() else ""
                parts.append(lead + "[%s]%s" % (tag, sp) + body)
                gap = 0
            else:
                parts.append(part)
                gap += 1
        out_lines.append("".join(parts))
    return "\n".join(out_lines)


def clean_llm_output(s, orig=None):
    """剥掉模型爱加的包装：思考过程、代码块、前言、结尾客套话。"""
    s = (s or "").strip()
    if not s:
        return ""

    # 1) 思考过程标签（GLM / DeepSeek-R / QwQ 等会输出这种块）
    s = re.sub(r"<(think|thought|thinking|reasoning)\b[^>]*>.*?</\1\s*>", "", s, flags=re.S | re.I)
    s = re.sub(r"<(think|thought|thinking|reasoning)\b[^>]*>.*$", "", s, flags=re.S | re.I)

    # 2) 被代码块包起来时，取最长的一块（避免拿去样例里的小块）
    blocks = re.findall(r"```[a-zA-Z]*\s*(.*?)```", s, re.S)
    if blocks:
        s = max(blocks, key=len)

    # 3) "Input: ... Enhanced Output: ..." 这种成对结构，只取后一半
    if re.search(r"\bInput\b\s*[:：]", s, re.I):
        m = re.search(r"(?:Enhanced Output|Enhanced Text|Output|Result)\s*[:：]\s*(.+)$", s, flags=re.S | re.I)
        if m:
            s = m.group(1)

    # 4) 开头的前言（必须是"带冒号的一句话"，避免误删正文里以 Sure/好的 开头的句子）
    s = re.sub(r"^(?:Enhanced Output|Enhanced Text|Enhanced dialogue|Output|Result|增强后(?:的)?(?:文本|对白|台词)?|输出|结果)\s*[:：]\s*", "", s, flags=re.I)
    s = re.sub(r"^Here(?:'s| is| are)\b[^\n]{0,140}?[:：]\s*", "", s, flags=re.I)
    s = re.sub(r"^(?:Sure|Okay|OK|Of course|Certainly|Absolutely)\b[^\n]{0,40}?(?:here(?:'s| is| are))\b[^\n]{0,120}?[:：]\s*", "", s, flags=re.I)
    s = re.sub(r"^(?:好的|当然|没问题|以下是|下面是)[^\n]{0,80}?[:：]\s*", "", s)

    # 5) 结尾的客套话
    s = re.sub(r"\n+(?:Let me know|Hope (?:this|that) helps|Feel free to|If you (?:need|want)|如需|希望这|需要我)[^\n]*$", "", s, flags=re.I)

    s = s.strip()

    # 6) 整体被引号包住才剥（原文本身就带引号时不动）
    if len(s) > 1 and s[0] in "\"\u201c" and s[-1] in "\"\u201d":
        if not (orig and orig.strip()[:1] in "\"\u201c"):
            s = s[1:-1].strip()

    return s.strip()


# 智能引号 / 破折号 / 省略号归一化
_SMART_MAP = str.maketrans({
    "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"',
    "\u2013": "-", "\u2014": "-", "\u2026": "...",
})


def _norm_for_fidelity(s):
    """比对用的归一化：去掉标签后只留"词"。

    目的：模型只是插入标签、改大小写强调、加省略号或把智能引号换成直引号时，
    不该被当成"改了正文"；真删词、换词、漏句才该掉分。
    """
    s = TAG_RE.sub("", s or "").translate(_SMART_MAP)
    s = re.sub(r"[^\w\s]", " ", s)      # 标点一律变空格，避免 can't/cant 粘连
    s = re.sub(r"\s+", " ", s)
    return s.strip().lower()


_QUOTE_BEFORE_TAG = re.compile(r"(?<![A-Za-z])([\"\u201c\u2018'])\s*(\[[^\[\]\n]{1,60}\])\s*")


def tidy_tags(s):
    """把被插到开引号内侧的标签挪到引号外。

    模型常写成  '[sighs] You know  ，读起来标签像是引号的一部分；
    改写成  [sighs] 'You know  更自然，也不改变标签作用范围。
    撇号（Chris' [sighs]）靠 lookbehind 排除，不会被误挪。
    """
    return _QUOTE_BEFORE_TAG.sub(lambda m: m.group(2) + " " + m.group(1), s or "")


def tags_fidelity(orig, enhanced):
    """归一化后的相似度：1.0 = 一个字都没动，只多了标签。"""
    a = _norm_for_fidelity(enhanced)
    b = _norm_for_fidelity(orig)
    if not b:
        return 1.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def fidelity_report(orig, enhanced):
    """把"差在哪"翻译成人话，供报错时告诉用户下一步怎么办。"""
    a = _norm_for_fidelity(enhanced)
    b = _norm_for_fidelity(orig)
    wa, wb = len(a.split()), len(b.split())
    notes = []
    if wa > wb:
        notes.append("比原文多出约 %d 个词（可能加了说明文字或扩写）" % (wa - wb))
    elif wa < wb:
        notes.append("比原文少了约 %d 个词（可能被截断、漏句或合并了段落）" % (wb - wa))
    if re.search(r"[#*]{2,}|^\s*[-*]\s", enhanced or "", re.M):
        notes.append("返回里带 Markdown 标记")
    if re.search(r"\b(Here is|Here's|以下是|Sure,|Certainly)\b", (enhanced or "")[:200], re.I):
        notes.append("返回里带说明性前言")
    if not notes:
        notes.append("有词被替换或改写")
    return "；".join(notes)


def llm_chat(cfg, system, user, timeout=180, temperature=0.1):
    base = (cfg.get("llm_base_url") or "").strip().rstrip("/")
    model = (cfg.get("llm_model") or "").strip()
    key = (cfg.get("llm_api_key") or "").strip()
    if not base:
        return {"ok": False, "error": "还没填 AI 接口地址（设置 → AI 增强）"}
    if not model:
        return {"ok": False, "error": "还没填 AI 模型名（设置 → AI 增强）"}
    local = ("127.0.0.1" in base) or ("localhost" in base)
    if not key and not local:
        return {"ok": False, "error": "还没填 AI 的 API Key（设置 → AI 增强）"}
    body = {
        "model": model,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "temperature": temperature,
        "stream": False,
    }
    req = urllib.request.Request(
        base + "/chat/completions",
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        method="POST",
    )
    req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "BuddyTTSWorkbench/1.0")
    if key:
        req.add_header("Authorization", "Bearer " + key)
    try:
        # AI 接口默认直连，避免和 ElevenLabs 的代理混用
        opener = _build_opener(cfg.get("llm_proxy"), empty_means_direct=True)
        with opener.open(req, timeout=timeout) as resp:
            obj = json.loads(resp.read().decode("utf-8", "replace"))
        choices = obj.get("choices") or []
        content = (choices[0].get("message") or {}).get("content") if choices else ""
        if not content:
            return {"ok": False, "error": "模型返回了空内容"}
        return {"ok": True, "text": content}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        hint = {401: "Key 不对", 403: "无权限", 402: "模型服务还没开通（去控制台开通该模型）", 404: "接口地址或模型名不对（多数地址要写到 /v1）", 429: "限流或余额不足"}.get(e.code, "")
        return {"ok": False, "error": "AI 接口 %d %s｜%s" % (e.code, hint, raw[:260])}
    except Exception as e:
        return {"ok": False, "error": "AI 接口连不上：%s" % e}


# 保真度不达标时追加的追命符（不改官方原文，只在重试时拼在后面）
STRICT_SUFFIX = """

## FINAL REMINDER (overrides everything above)
Output ONLY the enhanced text, line for line, exactly as given.
Insert [tags] and nothing else. Do NOT add, remove, reorder, translate or rewrite a single word.
No explanations, no notes, no code fences, no quotation marks around the whole answer.
Keep every blank line between paragraphs."""


# 多说话者脚本专用追加规则（不改官方提示词正文，只在后面加一节）
SPEAKER_BLOCK = """

## 7. Multi-speaker script (highest priority when the input uses speaker labels)
The input is a multi-speaker script: a line starting with "Name:" is spoken by that character for the rest of the line. The label is a stage direction and is NEVER spoken.
Speakers:
%s

Rules:
* Keep every "Name:" label EXACTLY as written - same spelling, same colon, same place at the start of its line. Never delete, rename, translate or move a label.
* Choose audio tags PER SPEAKER, from that character's own voice (age / gender / accent above) and the emotion inside that character's own line. Two characters in the same scene must be allowed to get different tags (e.g. one [furious], the other [trembling]).
* Put the tag inside the line it modifies, right after the label, e.g. "ANNA: [whispering] Don't move."
* A tag's delivery carries forward until the next tag or line end; use at most one tag per clause and combine qualities inside a single bracket with a comma, e.g. [whispering, fearful].
* Unlabelled narration (usually the first speaker) stays calm: fewer tags, softer delivery, no shouting.
* Never merge two characters' lines, never move text between lines, never invent a speaker label or new dialogue.
"""


def speaker_block(speakers):
    """把说话者档案拼成提示词；没有名字就返回空串（等于不加这一节）。"""
    rows = []
    for s in speakers or []:
        nm = (s.get("name") or "").strip()
        if not nm:
            continue
        bits = []
        if (s.get("voice_name") or "").strip():
            bits.append("voice: " + s["voice_name"].strip())
        if (s.get("desc") or "").strip():
            bits.append(s["desc"].strip())
        rows.append("- " + nm + ("  (" + " · ".join(bits) + ")" if bits else ""))
    if not rows:
        return ""
    return SPEAKER_BLOCK % "\n".join(rows)


def speaker_label_count(text, names):
    """数一下文本里出现了多少个「名字:」标记，用来防止模型把角色标签弄丢。"""
    names = [n for n in (names or []) if n]
    if not names:
        return 0
    pat = re.compile(r"(?m)^[ \t]*(?:%s)[ \t]*[:：]"
                     % "|".join(re.escape(n) for n in sorted(names, key=len, reverse=True)), re.I)
    return len(pat.findall(text or ""))


def enhance_text_ai(cfg, text, speakers=None):
    prompt = (cfg.get("enhance_prompt") or "").strip() or ENHANCE_PROMPT
    sblock = speaker_block(speakers) if speakers else ""
    if sblock:
        prompt = prompt + sblock
    names = [(s.get("name") or "").strip() for s in (speakers or [])]
    want_labels = speaker_label_count(text, names)
    chunks = split_for_llm(text, 5000)
    outs = []
    worst = 1.0
    for i, ch in enumerate(chunks):
        r = llm_chat(cfg, prompt, ch)
        if not r["ok"]:
            prefix = ("第 %d/%d 段：" % (i + 1, len(chunks))) if len(chunks) > 1 else ""
            return {"ok": False, "error": prefix + r["error"]}
        clean = clean_llm_output(r["text"], ch)
        fid = tags_fidelity(ch, clean)
        lost = want_labels and speaker_label_count(clean, names) < speaker_label_count(ch, names)
        # 保真度不理想 / 角色标签被吃掉 → 用更严厉的契约再要一次，两份取好的
        if fid < 0.97 or lost:
            r2 = llm_chat(cfg, prompt + STRICT_SUFFIX, ch)
            if r2["ok"]:
                clean2 = clean_llm_output(r2["text"], ch)
                fid2 = tags_fidelity(ch, clean2)
                lost2 = want_labels and speaker_label_count(clean2, names) < speaker_label_count(ch, names)
                if fid2 > fid or (lost and not lost2):
                    clean, fid = clean2, fid2
        worst = min(worst, fid)
        lead = ch[:len(ch) - len(ch.lstrip())]
        trail = ch[len(ch.rstrip()):]
        outs.append(lead + clean + trail)
    full = "".join(outs)
    lost_total = want_labels and speaker_label_count(full, names) < want_labels
    return {"ok": True, "text": full, "segments": len(chunks),
            "fidelity": round(worst, 3), "speaker_aware": bool(sblock),
            "labels_lost": bool(lost_total)}


def recognize_speakers_ai(cfg, p):
    """按块 ID 建议说话人；只返回说话人，绝不返回或改写台词。"""
    p = p or {}
    blocks = p.get("blocks") or []
    selected_ids = {str(x) for x in (p.get("selected_ids") or [])}
    roles = [str(x).strip() for x in (p.get("roles") or []) if str(x).strip()]
    if not blocks:
        return {"ok": False, "error": "没有可识别的文本块"}
    if not selected_ids:
        return {"ok": False, "error": "请先勾选需要 AI 识别的文本块"}
    clean_blocks = []
    for b in blocks:
        if not isinstance(b, dict):
            continue
        bid = str(b.get("id") or "").strip()
        text = str(b.get("text") or "").strip()
        if bid and text:
            clean_blocks.append({"id": bid, "kind": b.get("kind") or "narration", "text": text})
    if not clean_blocks:
        return {"ok": False, "error": "没有可识别的文本块"}
    if sum(len(b["text"]) for b in clean_blocks) > 60000:
        return {"ok": False, "error": "文本超过 60000 字符，请分批识别"}

    payload = {
        "roles": roles,
        "blocks": clean_blocks,
        "selected_ids": sorted(selected_ids),
    }
    system = """You assign speakers to script blocks. Return JSON only.
You may use every block as context, but you may assign ONLY the block IDs listed in selected_ids.
Never rewrite, translate, summarize, or return any block text. Never invent a speaker for an unselected block.
Prefer an existing role name from roles when the context supports it. Use the exact name 旁白 for narration.
If a clearly named character is not in roles, return that character's name so the UI can ask the user to create the role.
If the speaker is genuinely ambiguous, set needs_confirmation=true and put likely names in candidates.
Output schema:
{"suggestions":[{"block_id":"b1","speaker":"Alice","needs_confirmation":false,"candidates":[]}]}
Do not wrap the JSON in Markdown."""
    r = llm_chat(cfg, system, json.dumps(payload, ensure_ascii=False), timeout=180, temperature=0.1)
    if not r.get("ok"):
        return r
    raw = str(r.get("text") or "").strip()
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.I).strip()
    try:
        obj = json.loads(raw)
    except Exception:
        m = re.search(r"\{[\s\S]*\}", raw)
        if not m:
            return {"ok": False, "error": "AI 返回格式不正确，请重试"}
        try:
            obj = json.loads(m.group(0))
        except Exception:
            return {"ok": False, "error": "AI 返回格式不正确，请重试"}
    suggestions = []
    seen = set()
    valid_ids = {b["id"] for b in clean_blocks}
    for item in obj.get("suggestions") or []:
        if not isinstance(item, dict):
            continue
        bid = str(item.get("block_id") or "").strip()
        speaker = str(item.get("speaker") or "").strip()
        if bid not in valid_ids or bid not in selected_ids or bid in seen or not speaker:
            continue
        seen.add(bid)
        candidates = [str(x).strip() for x in (item.get("candidates") or []) if str(x).strip()]
        suggestions.append({
            "block_id": bid,
            "speaker": speaker[:80],
            "needs_confirmation": bool(item.get("needs_confirmation")),
            "candidates": candidates[:6],
        })
    if not suggestions:
        return {"ok": False, "error": "AI 没有返回可用的说话人建议，请重试或手动标记"}
    return {"ok": True, "suggestions": suggestions}


def safe_slug(text, length=24):
    s = re.sub(r"[^A-Za-z0-9]+", "_", text.strip())[:length].strip("_")
    return s or "speech"


# ---------------------------------------------------------------- 多段 MP3 无损合并
# 11labs 返回的是「ID3v2(44B) + Info 首帧 + 一串 MPEG1 Layer3 CBR 音频帧」。
# 把多段拼成一个文件时，保留第一段的 ID3v2 与首帧，后续段跳过 ID3v2 和各自的
# Info 首帧，只把纯音频帧按原始字节追加 —— 不重编码、不插静音、不改码率，
# 音质与分段文件逐字节一致，也不需要 ffmpeg / pydub 等第三方库。
_MP3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
_MP3_SRATES = [44100, 48000, 32000, 0]


def _id3v2_size(data):
    if len(data) >= 10 and data[:3] == b"ID3":
        return 10 + ((data[6] & 0x7F) << 21 | (data[7] & 0x7F) << 14
                     | (data[8] & 0x7F) << 7 | (data[9] & 0x7F))
    return 0


def _mp3_frame_spans(data, start):
    """逐帧解析 MPEG1 Layer3，返回 [(offset, length, is_info_frame)]。"""
    spans, i, n = [], start, len(data)
    while i + 4 <= n:
        if data[i] != 0xFF or (data[i + 1] & 0xE0) != 0xE0:
            i += 1
            continue
        h = data[i:i + 4]
        ver, layer = (h[1] >> 3) & 3, (h[1] >> 1) & 3
        bri, sri, pad = (h[2] >> 4) & 15, (h[2] >> 2) & 3, (h[2] >> 1) & 1
        if ver != 3 or layer != 1 or bri in (0, 15) or sri == 3:
            i += 1
            continue
        length = int(144 * _MP3_BITRATES[bri] * 1000 / _MP3_SRATES[sri]) + pad
        if length < 21 or i + length > n:
            i += 1
            continue
        seg = data[i + 4:i + min(i + length, i + 200)]
        is_info = (b"Info" in seg or b"Xing" in seg or b"VBRI" in seg)
        spans.append((i, length, is_info))
        i += length
    return spans


def _patch_info_frame(frame, total_frames, total_bytes):
    """重写 LAME Info/Xing 帧的 frames / bytes / TOC 字段。
    11labs 每段首帧都带 Info 头，里面记的是「该段」的帧数和字节数；
    合并后若不改，播放器会以为整篇只有第一段那么长。"""
    k = -1
    for tag in (b"Info", b"Xing"):
        k = frame.find(tag)
        if k >= 0:
            break
    if k < 0 or k + 8 > len(frame):
        return frame
    flags = struct.unpack(">I", bytes(frame[k + 4:k + 8]))[0]
    pos = k + 8
    if flags & 1 and pos + 4 <= len(frame):  # frames
        frame[pos:pos + 4] = struct.pack(">I", total_frames & 0xFFFFFFFF)
        pos += 4
    if flags & 2 and pos + 4 <= len(frame):  # bytes
        frame[pos:pos + 4] = struct.pack(">I", total_bytes & 0xFFFFFFFF)
        pos += 4
    if flags & 4 and pos + 100 <= len(frame):  # TOC（CBR 线性即可）
        frame[pos:pos + 100] = bytes(min(255, round(i * 256 / 100)) for i in range(100))
    return frame


def merge_mp3_segments(paths, out_path):
    """多个同格式 mp3 无损拼成一个文件（零重编码）。返回 (ok, size, error)。"""
    try:
        merged = bytearray()
        header = b""
        first_frame = None
        total_frames = 0
        ref_hdr = None
        for idx, p in enumerate(paths):
            with open(p, "rb") as f:
                data = f.read()
            # 去掉末尾 ID3v1（若有）
            body = data[:-128] if len(data) >= 128 and data[-128:-125] == b"TAG" else data
            start = _id3v2_size(body)
            spans = _mp3_frame_spans(body, start)
            if not spans:
                return False, 0, "第 %d 段不是可解析的 mp3 帧流" % (idx + 1)
            # 码率/采样率一致性：不同格式硬拼会出坏文件，直接放弃合并
            h = body[spans[0][0]:spans[0][0] + 4]
            sig = (h[1], h[2] & 0xF0, h[2] & 0x0C)
            if ref_hdr is None:
                ref_hdr = sig
            elif sig != ref_hdr:
                return False, 0, "第 %d 段与首段码率/采样率不一致，已跳过合并（分段文件不受影响）" % (idx + 1)
            if idx == 0:
                header = body[:start]
                fo, fl, _ = spans[0]
                first_frame = bytearray(body[fo:fo + fl])
                rest = spans[1:]
            else:
                rest = [s for s in spans if not s[2]]
            for off, length, _ in rest:
                merged += body[off:off + length]
                total_frames += 1
        if not merged or first_frame is None:
            return False, 0, "没有可合并的分段"
        audio_bytes = len(merged) + len(first_frame)
        # Info 帧里的 frames 不含自身，bytes 是「从帧起始到文件末尾」
        _patch_info_frame(first_frame, total_frames, audio_bytes)
        out = bytearray(header)
        out += first_frame
        out += merged
        with open(out_path, "wb") as f:
            f.write(bytes(out))
        return True, len(out), ""
    except Exception as e:
        return False, 0, "合并异常：%s" % e


def attach_merged_file(record, files, cfg, ext):
    """生成完成后自动合成「整篇」文件；失败不影响已生成的分段。
    结果放在 record["merged_file"]，不进 files —— 否则 hist_save 会按 size/chars
    重复累计时长与字数（用户 2026-12-03 要求）。"""
    if ext != ".mp3" or len(files) < 2:
        return
    try:
        base = re.sub(r"_p\d+$", "", os.path.splitext(files[0]["name"])[0])
        name = base + "_full.mp3"
        path = os.path.join(cfg["output_dir"], name)
        ok, size, err = merge_mp3_segments([f["path"] for f in files], path)
        if ok:
            record["merged_file"] = {
                "name": name,
                "path": path,
                "url": "/%s" % urllib.parse.quote(name),
                "size": size,
                "segments": len(files),
            }
        else:
            record["merged_file"] = {"error": err}
            record["merge_warning"] = "整篇合并失败：%s（分段文件不受影响）" % err
    except Exception as e:
        record["merged_file"] = {"error": str(e)}
        record["merge_warning"] = "整篇合并失败：%s（分段文件不受影响）" % e


def build_payload(text, p, previous_request_ids=None, previous_text=None):
    body = {
        "text": text,
        "model_id": p.get("model_id") or "eleven_v4",
        "voice_settings": p.get("voice_settings") or dict(DEFAULT_CONFIG["voice_settings"]),
    }
    lc = (p.get("language_code") or "").strip()
    if lc:
        body["language_code"] = lc
    norm = p.get("apply_text_normalization") or "auto"
    if norm in ("auto", "on", "off"):
        body["apply_text_normalization"] = norm
    seed = str(p.get("seed") or "").strip()
    if seed.isdigit():
        body["seed"] = int(seed)
    if previous_request_ids:
        body["previous_request_ids"] = previous_request_ids[-3:]
    elif previous_text:
        body["previous_text"] = previous_text[-800:]
    return body


# ---------------------------------------------------------------- 多说话者对白
# 官方建议 text-to-dialogue 单次总字符 ≤ 2000，这里留余量
DIALOGUE_LIMIT = 1800


def parse_dialogue(text, speakers, default_voice_id=""):
    """把「名字: 台词」的脚本解析成 text-to-dialogue 需要的 inputs 列表。

    - 行首命中已登记的说话者名字（半角/全角冒号都认）就切换说话者
    - 没有标记的行归当前说话者；开头的无标记段落归第一个说话者（当旁白用）
    - 相邻同一说话者的块会合并，减少碎片
    """
    sps = [s for s in (speakers or []) if (s.get("name") or "").strip()]
    if not sps:
        return {"ok": False, "error": "还没添加说话者。点「+ 添加说话者」先建一个。"}

    table = {}
    for s in sps:
        table[(s.get("name") or "").strip().lower()] = s
    # 长名字优先，避免 "Ann" 抢走 "Anna:" 的行
    names = sorted(table.keys(), key=len, reverse=True)
    pat = re.compile(r"^[ \t]*(%s)[ \t]*[:：][ \t]*" % "|".join(re.escape(n) for n in names), re.I)

    def vid_of(sp):
        return (sp.get("voice_id") or "").strip() or default_voice_id

    inputs = []
    cur = None
    cur_sp = sps[0]
    matched = 0

    def flush():
        nonlocal cur
        if cur and cur["text"].strip():
            cur["text"] = re.sub(r"[ \t]{2,}", " ", cur["text"]).strip()
            inputs.append(cur)
        cur = None

    for raw in (text or "").split("\n"):
        line = raw.rstrip()
        m = pat.match(line)
        if m:
            matched += 1
            sp = table.get(m.group(1).strip().lower()) or sps[0]
            body = line[m.end():].strip()
            cur_sp = sp
            if not body:
                flush()
                continue
            if cur and cur["name"] == sp.get("name") and cur["voice_id"] == vid_of(sp):
                cur["text"] += " " + body
            else:
                flush()
                cur = {"text": body, "voice_id": vid_of(sp), "name": sp.get("name")}
        else:
            body = line.strip()
            if not body:
                continue
            if cur:
                cur["text"] += " " + body
            else:
                cur = {"text": body, "voice_id": vid_of(cur_sp), "name": cur_sp.get("name")}
    flush()

    used = []
    for i in inputs:
        if i["name"] not in used:
            used.append(i["name"])
    return {"ok": True, "inputs": inputs, "matched": matched,
            "speakers_used": used, "total_chars": sum(len(i["text"]) for i in inputs)}


def split_dialogue_inputs(inputs, limit=DIALOGUE_LIMIT):
    """按总字符数把 inputs 切成多次请求，尽量落在说话者切换处。"""
    chunks, cur, size = [], [], 0
    for it in inputs:
        t = (it.get("text") or "").strip()
        if not t:
            continue
        pieces = split_text(t, limit) if len(t) > limit else [t]
        for piece in pieces:
            if cur and size + len(piece) > limit:
                chunks.append(cur)
                cur, size = [], 0
            cur.append({"text": piece, "voice_id": it.get("voice_id"), "name": it.get("name")})
            size += len(piece)
    if cur:
        chunks.append(cur)
    return chunks


def build_dialogue_payload(inputs, p, previous_request_ids=None):
    body = {
        "inputs": [{"text": i["text"], "voice_id": i["voice_id"]} for i in inputs],
        "model_id": p.get("model_id") or "eleven_v4",
    }
    vs = p.get("voice_settings") or {}
    settings = {}
    for k in ("stability", "similarity_boost", "style", "use_speaker_boost", "speed"):
        if k in vs:
            settings[k] = vs[k]
    if settings:
        body["settings"] = settings
    lc = (p.get("language_code") or "").strip()
    if lc:
        body["language_code"] = lc
    norm = p.get("apply_text_normalization") or "auto"
    if norm in ("auto", "on", "off"):
        body["apply_text_normalization"] = norm
    if previous_request_ids:
        body["previous_request_ids"] = previous_request_ids[-3:]
    return body


# ---------------------------------------------------------------- pywebview JS API
class Api:
    def get_config(self):
        cfg = load_config()
        SERVER_STATE["directory"] = cfg["output_dir"]
        return {
            **cfg,
            "audio_port": SERVER_STATE["port"],
            "app_dir": BASE_DIR,
            "models": MODELS,
            "output_formats": OUTPUT_FORMATS,
            "audio_tags": AUDIO_TAGS,
            "has_key": bool(cfg.get("api_key")),
            "llm_presets": LLM_PRESETS,
        }

    def download_file(self, p=""):
        """本地桌面版下载：弹「另存为」对话框把输出目录里的音频拷到用户选的位置。
        WebView2 里 <a download> 不触发下载，所以本地版必须走原生对话框。
        前端 call 传整个对象进来（name 可能是字符串也可能是 {name: ...} 字典），两种都兼容。"""
        import shutil

        try:
            import webview
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "error": "仅本地桌面版支持: %r" % e}
        if isinstance(p, dict):
            name = p.get("name") or p.get("url") or ""
        else:
            name = p
        rel = str(name or "").lstrip("/").replace("\\", "/")
        if not rel or ".." in rel:
            return {"ok": False, "error": "文件名不合法"}
        root = SERVER_STATE.get("directory") or ""
        src = os.path.join(root, rel)
        if not os.path.isfile(src):
            return {"ok": False, "error": "文件不存在: " + rel}
        window = webview.windows[0] if webview.windows else None
        if window is None:
            return {"ok": False, "error": "窗口未就绪"}
        target = window.create_file_dialog(
            webview.SAVE_DIALOG,
            save_filename=os.path.basename(src),
        )
        if not target:
            return {"ok": False, "error": "已取消"}
        path = target if isinstance(target, str) else target[0]
        if not path:
            return {"ok": False, "error": "已取消"}
        ext = os.path.splitext(src)[1]
        if ext and not path.lower().endswith(ext.lower()):
            path += ext
        shutil.copyfile(src, path)
        return {"ok": True, "path": path}

    def save_config(self, patch):
        try:
            cfg = load_config()
            if isinstance(patch, dict):
                vs = patch.get("voice_settings")
                cfg.update({k: v for k, v in patch.items() if k != "voice_settings"})
                if isinstance(vs, dict):
                    cfg["voice_settings"].update(vs)
            os.makedirs(cfg["output_dir"], exist_ok=True)
            SERVER_STATE["directory"] = cfg["output_dir"]
            save_config_file(cfg)
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def check_key(self):
        cfg = load_config()
        if not cfg.get("api_key"):
            return {"ok": False, "error": "还没填 API Key"}
        r = api_request(cfg, "GET", "/user", timeout=30)
        if not r["ok"]:
            return r
        data = r.get("json") or {}
        sub = data.get("subscription") or {}
        used = sub.get("character_count") or 0
        limit = sub.get("character_limit") or 0
        reset = sub.get("next_character_count_reset_unix")
        reset_text = ""
        if reset:
            try:
                reset_text = datetime.fromtimestamp(int(reset)).strftime("%Y-%m-%d")
            except Exception:
                pass
        return {
            "ok": True,
            "tier": sub.get("tier") or "free",
            "used": used,
            "limit": limit,
            "remaining": max(0, limit - used),
            "reset": reset_text,
            "status": sub.get("status") or "",
        }

    def list_voices(self, force=False):
        """force=True 跳过缓存重新联网；默认命中本地缓存就直接秒开。"""
        cfg = load_config()
        if not cfg.get("api_key"):
            return {"ok": False, "error": "还没填 API Key"}
        fp = _voices_key_fp(cfg)
        cached = _voices_cache_read(fp)

        if cached and not force:
            age = time.time() - float(cached.get("ts") or 0)
            if age < VOICES_CACHE_TTL:
                return {"ok": True, "voices": cached["voices"],
                        "cached": True, "cached_at": cached.get("ts"), "stale": False}
            # 超过 24 小时：继续往下走联网重拉，失败时再退回旧缓存

        r = api_request(cfg, "GET", "/voices", timeout=40)
        if not r["ok"]:
            # 跨境请求偶尔会失败：有旧缓存就先用着，别让音色列表整个空掉
            if cached:
                return {"ok": True, "voices": cached["voices"],
                        "cached": True, "cached_at": cached.get("ts"),
                        "stale": True,
                        "warning": "联网读取失败，先用上次的缓存：" + str(r.get("error") or "")}
            return r
        voices = []
        for v in (r.get("json") or {}).get("voices", []):
            voices.append({
                "voice_id": v.get("voice_id", ""),
                "name": v.get("name", "(未命名)"),
                "category": v.get("category", ""),
                "labels": v.get("labels") or {},
                "description": v.get("description") or "",
                "preview_url": v.get("preview_url") or "",
                "voice_verification": v.get("voice_verification") or None,
                "requires_verification": bool((v.get("voice_verification") or {}).get("requires_verification")),
                "is_verified": bool((v.get("voice_verification") or {}).get("is_verified")),
            })
        if voices:
            with _VOICES_LOCK:
                _voices_cache_write(fp, voices)
        return {"ok": True, "voices": voices, "cached": False, "cached_at": time.time()}

    def fetch_preview(self, url):
        """把音色预览音频下载到输出目录，避免浏览器直连海外 CDN 失败。"""
        try:
            cfg = load_config()
            ext = ".mp3"
            name = "preview_" + re.sub(r"[^A-Za-z0-9]", "_", url.split("/")[-1])[-40:] + ext
            path = os.path.join(cfg["output_dir"], name)
            if not os.path.isfile(path):
                opener = _build_opener(cfg.get("proxy"))
                with opener.open(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as resp:
                    with open(path, "wb") as f:
                        f.write(resp.read())
            return {"ok": True, "url": "/%s" % name}
        except Exception as e:
            return {"ok": False, "error": str(e), "fallback": url}

    # 界面用中文展示，ElevenLabs 音色库/再编辑页只认规范英文值。
    # 直接传中文虽然接口会自行归一化，但后台「重新编辑」下拉可能显示为空，
    # 所以这里显式映射成 ElevenLabs 自己使用的规范值。
    LABEL_VALUE_MAP = {
        "language": {"英语": "en", "中文": "zh"},
        "accent": {"美国口音": "american", "英国口音": "british", "无": "standard"},
        "gender": {"女性": "female", "男性": "male"},
        "age": {"年轻": "young", "中年": "middle_aged", "老年": "old"},
    }

    @classmethod
    def _canonical_labels(cls, labels):
        out = {}
        for k, v in (labels or {}).items():
            if not v:
                continue
            s = str(v)
            out[k] = cls.LABEL_VALUE_MAP.get(k, {}).get(s, s)
        return out

    def add_voice(self, p):
        """IVC 即时克隆：POST /v1/voices/add"""
        try:
            cfg = load_config()
            if not cfg.get("api_key"):
                return {"ok": False, "error": "还没填 API Key"}
            files_in = (p or {}).get("files") or []
            if not files_in:
                return {"ok": False, "error": "还没有上传音频样本"}
            files = []
            for f in files_in:
                name = str(f.get("name") or "sample.mp3")
                b64 = str(f.get("data_base64") or "")
                if not b64:
                    continue
                try:
                    data = base64.b64decode(b64)
                except Exception:
                    return {"ok": False, "error": "音频 %s 的 base64 无效" % name}
                low = name.lower()
                mime = "audio/mpeg" if low.endswith(".mp3") else (
                    "audio/wav" if low.endswith(".wav") else (
                    "audio/mp4" if low.endswith(".m4a") else "application/octet-stream"))
                files.append(("files", name, data, mime))
            if not files:
                return {"ok": False, "error": "音频数据为空"}
            fields = [("name", str(p.get("name") or "").strip() or "未命名音色")]
            if p.get("description"):
                fields.append(("description", str(p["description"])))
            labels = self._canonical_labels(p.get("labels") or {})
            # ElevenLabs /v1/voices/add 要求 labels 是单个 JSON 序列化的字典字段，
            # 不能拆成多个同名 "labels" 纯字符串字段（会报 Labels must be serialized dictionary object）
            label_obj = {k: str(labels[k]) for k in ("language", "accent", "gender", "age") if labels.get(k)}
            if label_obj:
                fields.append(("labels", json.dumps(label_obj, ensure_ascii=False)))
            if p.get("remove_background_noise"):
                fields.append(("remove_background_noise", "true"))
            r = api_request_multipart(cfg, "/voices/add", files, fields, timeout=240)
            if not r.get("ok"):
                return r
            js = r.get("json") or {}
            vid = js.get("voice_id") or ""
            if not vid:
                return {"ok": False, "error": "创建成功但没拿到 voice_id"}
            try:
                fp = _voices_key_fp(cfg)
                cached = _voices_cache_read(fp) or {"voices": []}
                cached["voices"] = [v for v in cached["voices"] if v.get("voice_id") != vid]
                cached["voices"].insert(0, {"voice_id": vid, "name": fields[0][1],
                    "category": "cloned", "labels": labels,
                    "description": str(p.get("description") or ""), "preview_url": ""})
                cached["ts"] = time.time()
                with _VOICES_LOCK:
                    _voices_cache_write(fp, cached["voices"])
            except Exception:
                pass
            return {"ok": True, "voice_id": vid, "name": fields[0][1]}
        except Exception as e:
            return {"ok": False, "error": "创建音色异常：%s" % e}

    def design_voice_preview(self, p):
        """声音设计：POST /v1/text-to-voice/design"""
        try:
            cfg = load_config()
            if not cfg.get("api_key"):
                return {"ok": False, "error": "还没填 API Key"}
            # eleven_ttv_v3 支持预览文本里的 Audio Tags（如 [whispers]/[excited]），
            # 会把方括号当表演指令而非正文念出；v2 不支持，会原样念出来。
            # 默认切到 v3；调用方仍可通过 model_id 显式覆盖。
            body = {"voice_description": str((p or {}).get("voice_description") or ""),
                    "model_id": str(p.get("model_id") or "eleven_ttv_v3")}
            if p.get("text"):
                body["text"] = str(p["text"])
            if p.get("auto_generate_text"):
                body["auto_generate_text"] = True
            if p.get("should_enhance") is not None:
                body["should_enhance"] = bool(p.get("should_enhance"))
            if p.get("loudness") is not None:
                try: body["loudness"] = float(p["loudness"])
                except Exception: pass
            if p.get("seed") is not None:
                try: body["seed"] = int(p["seed"])
                except Exception: pass
            if p.get("guidance_scale") is not None:
                try: body["guidance_scale"] = float(p["guidance_scale"])
                except Exception: pass
            r = api_request(cfg, "POST", "/text-to-voice/design", body=body,
                            params={"output_format": "mp3_44100_192"}, timeout=240)
            if not r.get("ok"):
                return r
            js = r.get("json") or {}
            previews = []
            for pv in (js.get("previews") or []):
                previews.append({"generated_voice_id": pv.get("generated_voice_id") or "",
                    "audio_base_64": pv.get("audio_base_64") or "",
                    "media_type": pv.get("media_type") or "audio/mpeg",
                    "duration_secs": pv.get("duration_secs")})
            return {"ok": True, "previews": previews, "text": js.get("text") or body.get("text") or ""}
        except Exception as e:
            return {"ok": False, "error": "生成候选异常：%s" % e}

    def save_designed_voice(self, p):
        """声音设计保存：POST /v1/text-to-voice"""
        try:
            cfg = load_config()
            if not cfg.get("api_key"):
                return {"ok": False, "error": "还没填 API Key"}
            gid = str((p or {}).get("generated_voice_id") or "").strip()
            name = str(p.get("voice_name") or "").strip()
            desc = str(p.get("voice_description") or "").strip()
            if not gid:
                return {"ok": False, "error": "缺少 generated_voice_id"}
            if not name:
                return {"ok": False, "error": "请填写音色名称"}
            if len(desc) < 20:
                return {"ok": False, "error": "音色描述至少 20 字符"}
            body = {"voice_name": name, "voice_description": desc, "generated_voice_id": gid}
            r = api_request(cfg, "POST", "/text-to-voice", body=body, timeout=120)
            if not r.get("ok"):
                return r
            js = r.get("json") or {}
            vid = js.get("voice_id") or ""
            try:
                fp = _voices_key_fp(cfg)
                cached = _voices_cache_read(fp) or {"voices": []}
                cached["voices"] = [v for v in cached["voices"] if v.get("voice_id") != vid]
                cached["voices"].insert(0, {"voice_id": vid, "name": name,
                    "category": "generated", "labels": {}, "description": desc[:120], "preview_url": ""})
                cached["ts"] = time.time()
                with _VOICES_LOCK:
                    _voices_cache_write(fp, cached["voices"])
            except Exception:
                pass
            return {"ok": True, "voice_id": vid, "name": name}
        except Exception as e:
            return {"ok": False, "error": "保存音色异常：%s" % e}

    def generate(self, p):
        t0 = time.time()
        try:
            cfg = load_config()
            if not cfg.get("api_key"):
                return {"ok": False, "error": "还没填 API Key，点右上角「设置」填一下。"}
            if (p.get("mode") or "single") == "dialogue":
                return self._generate_dialogue(p, cfg, t0)
            text = (p.get("text") or "").strip()
            if not text:
                return {"ok": False, "error": "文本是空的"}
            voice_id = (p.get("voice_id") or cfg["voice_id"]).strip()
            if not voice_id:
                return {"ok": False, "error": "没选音色"}
            fmt = p.get("output_format") or cfg["output_format"]
            ext = ".wav" if fmt.startswith("pcm_") else (".opus" if fmt.startswith("opus_") else ".mp3")
            limit = int(p.get("split_limit") or 9000)
            chunks = split_text(text, limit) if p.get("split_long_text", True) else [text]
            over = [i + 1 for i, c in enumerate(chunks) if len(c) > 10000]
            if over:
                return {"ok": False, "error": "第 %s 段超过 10,000 字符上限，请把「分段长度」调小。" % ", ".join(map(str, over))}

            os.makedirs(cfg["output_dir"], exist_ok=True)
            SERVER_STATE["directory"] = cfg["output_dir"]
            files, request_ids, prev_text = [], [], ""
            for idx, chunk in enumerate(chunks):
                body = build_payload(chunk, p, request_ids, prev_text)
                r = api_request(cfg, "POST", "/text-to-speech/%s" % urllib.parse.quote(voice_id),
                                body=body, params={"output_format": fmt}, timeout=300)
                if not r["ok"]:
                    return {"ok": False, "error": "第 %d/%d 段失败：%s" % (idx + 1, len(chunks), r["error"])}
                stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                suffix = "_p%02d" % (idx + 1) if len(chunks) > 1 else ""
                name = "%s_%s%s%s" % (stamp, safe_slug(chunk), suffix, ext)
                path = os.path.join(cfg["output_dir"], name)
                with open(path, "wb") as f:
                    f.write(r["raw"])
                rid = r["headers"].get("request-id") or r["headers"].get("x-request-id") or ""
                if rid:
                    request_ids.append(rid)
                prev_text = chunk
                files.append({
                    "name": name,
                    "path": path,
                    "url": "/%s" % urllib.parse.quote(name),
                    "size": len(r["raw"]),
                    "chars": len(chunk),
                    "request_id": rid,
                })

            record = {
                "id": "%d" % int(time.time() * 1000),
                "time": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                "text": text[:200],
                "total_chars": len(text),
                "voice_id": voice_id,
                "voice_name": p.get("voice_name") or voice_id,
                "model_id": p.get("model_id") or "eleven_v4",
                "output_format": fmt,
                "files": files,
                "elapsed": round(time.time() - t0, 1),
            }
            attach_merged_file(record, files, cfg, ext)
            hist = load_history()
            hist.insert(0, record)
            save_history(hist)
            return {"ok": True, **record}
        except Exception as e:
            return {"ok": False, "error": "生成异常：%s" % e, "trace": traceback.format_exc()[-800:]}

    def _generate_dialogue(self, p, cfg, t0):
        """多说话者：一个音色一个角色，走 /v1/text-to-dialogue，输出单条混音。"""
        text = (p.get("text") or "").strip()
        if not text:
            return {"ok": False, "error": "文本是空的"}
        speakers = p.get("speakers") or cfg.get("speakers") or []
        d = parse_dialogue(text, speakers, cfg.get("voice_id") or "")
        if not d["ok"]:
            return d
        if not d["inputs"]:
            return {"ok": False, "error": "没解析出可读的台词"}
        if d["matched"] == 0:
            return {"ok": False,
                    "error": "文本里没找到「名字:」形式的说话者标记。写法是先写说话者名字加冒号，"
                             "例如「旁白: 天还没亮。」换行后「%s: 你终于回来了。」——名字要和上方添加的说话者一致。"
                             % (d["speakers_used"][0] if d["speakers_used"] else "Ava")}

        fmt = p.get("output_format") or cfg["output_format"]
        ext = ".wav" if fmt.startswith("pcm_") else (".opus" if fmt.startswith("opus_") else ".mp3")
        chunks = split_dialogue_inputs(d["inputs"])
        os.makedirs(cfg["output_dir"], exist_ok=True)
        SERVER_STATE["directory"] = cfg["output_dir"]

        files, request_ids = [], []
        for idx, chunk in enumerate(chunks):
            body = build_dialogue_payload(chunk, p, request_ids)
            # 大音频响应偶尔会被中间网络或 ElevenLabs 端提前断开。只重试失败的那一段，
            # 最多 1 次；已成功的段保留，避免整篇重新生成和重复扣费。
            r = None
            retried = False
            for attempt in range(2):
                r = api_request(cfg, "POST", "/text-to-dialogue", body=body,
                                params={"output_format": fmt}, timeout=300)
                if r["ok"]:
                    break
                if attempt == 0 and _is_transient_api_error(r.get("error")):
                    retried = True
                    time.sleep(2)
                    continue
                break
            if not r or not r["ok"]:
                err = r.get("error") if r else "未知错误"
                retry_note = "（已自动重试 1 次）" if retried else ""
                return {"ok": False, "error": "第 %d/%d 段失败%s：%s" % (idx + 1, len(chunks), retry_note, err)}
            stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            suffix = "_p%02d" % (idx + 1) if len(chunks) > 1 else ""
            head = chunk[0]["text"] if chunk else "dialogue"
            name = "%s_%s%s%s" % (stamp, safe_slug(head), suffix, ext)
            path = os.path.join(cfg["output_dir"], name)
            with open(path, "wb") as f:
                f.write(r["raw"])
            rid = r["headers"].get("request-id") or r["headers"].get("x-request-id") or ""
            if rid:
                request_ids.append(rid)
            files.append({
                "name": name,
                "path": path,
                "url": "/%s" % urllib.parse.quote(name),
                "size": len(r["raw"]),
                "chars": sum(len(i["text"]) for i in chunk),
                "request_id": rid,
            })

        record = {
            "id": "%d" % int(time.time() * 1000),
            "time": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "text": text[:200],
            "total_chars": len(text),
            "mode": "dialogue",
            "speakers": [{"name": s.get("name"), "voice_id": s.get("voice_id")} for s in speakers],
            "speaker_count": len(d["speakers_used"]),
            "segments": len(chunks),
            "voice_id": "",
            "voice_name": "多说话者：" + "、".join(d["speakers_used"][:4]),
            "model_id": p.get("model_id") or "eleven_v4",
            "output_format": fmt,
            "files": files,
            "elapsed": round(time.time() - t0, 1),
        }
        attach_merged_file(record, files, cfg, ext)
        hist = load_history()
        hist.insert(0, record)
        save_history(hist)
        return {"ok": True, **record}

    def list_history(self):
        return {"ok": True, "items": load_history()}

    def delete_history(self, hid):
        try:
            save_history([x for x in load_history() if str(x.get("id")) != str(hid)])
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def clear_history(self):
        save_history([])
        return {"ok": True}

    def open_output_folder(self):
        cfg = load_config()
        try:
            os.startfile(cfg["output_dir"])
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ------------------------------------------------------------ 说话人识别
    def recognize_speakers(self, p):
        try:
            return recognize_speakers_ai(load_config(), p)
        except Exception as e:
            return {"ok": False, "error": "说话人识别失败：%s" % e}

    # ------------------------------------------------------------ 自动加 Audio Tags
    def enhance_text(self, p):
        try:
            p = p or {}
            text = p.get("text") or ""
            mode = p.get("mode") or "ai"
            if not text.strip():
                return {"ok": False, "error": "文本是空的"}
            before = len(TAG_RE.findall(text))
            speaker_aware = False
            labels_lost = False

            if mode == "strip":
                out = TAG_RE.sub("", text)
                out = re.sub(r"(?m)^[ \t]+", "", out)
                out = re.sub(r"[ \t]{2,}", " ", out)
                return {"ok": True, "text": out, "engine": "strip", "before": before,
                        "after": 0, "added": -before, "fidelity": 1.0,
                        "segments": 1, "warning": "已移除 %d 个标签" % before}

            if mode == "local":
                out = local_enhance(text)
                engine, segments = "local", 1
            else:
                cfg = load_config()
                speakers = p.get("speakers") or []
                r = enhance_text_ai(cfg, text, speakers)
                if not r["ok"]:
                    return r
                out = r["text"]
                engine, segments = "ai", r.get("segments", 1)
                speaker_aware = bool(r.get("speaker_aware"))
                labels_lost = bool(r.get("labels_lost"))

            out = tidy_tags(out)
            after = len(TAG_RE.findall(out))
            fid = tags_fidelity(text, out)
            if fid < FIDELITY_MIN:
                diag = fidelity_report(text, out)
                return {"ok": False, "fidelity": round(fid, 3), "candidate": out,
                        "error": "模型改动了正文（保真度 %.2f，低于 %.2f）：%s。原文没动，已放弃替换。"
                                 % (fid, FIDELITY_MIN, diag)}
            warning = ""
            if fid < 0.98:
                warning = "模型对原文有少量改动（保真度 %.2f），建议扫一眼" % fid
            if after == before:
                warning = warning or "这段文本没找到适合加标签的地方"
            if speaker_aware and labels_lost:
                warning = "有角色名标签被模型弄丢或改写，建议按角色核对一遍"
            return {"ok": True, "text": out, "engine": engine, "before": before,
                    "after": after, "added": after - before, "fidelity": round(fid, 3),
                    "segments": segments, "warning": warning,
                    "speaker_aware": speaker_aware}
        except Exception as e:
            return {"ok": False, "error": "增强异常：%s" % e}

    def test_llm(self):
        cfg = load_config()
        r = llm_chat(cfg, "You are a helpful assistant. Reply with exactly: OK", "ping", timeout=30)
        if not r["ok"]:
            return r
        return {"ok": True, "reply": (r.get("text") or "")[:80]}

    def export_text(self, text):
        try:
            cfg = load_config()
            name = "文本_%s.txt" % datetime.now().strftime("%Y%m%d_%H%M%S")
            path = os.path.join(cfg["output_dir"], name)
            with open(path, "w", encoding="utf-8") as f:
                f.write(text or "")
            return {"ok": True, "path": path}
        except Exception as e:
            return {"ok": False, "error": str(e)}


def main():
    cfg = load_config()
    SERVER_STATE["directory"] = cfg["output_dir"]
    start_audio_server()
    api = Api()
    html = os.path.join(BASE_DIR, "index.html")
    webview.create_window(
        "ElevenLabs v4 · 文本转语音工作台",
        html,
        js_api=api,
        width=1460,
        height=960,
        min_size=(1120, 720),
        background_color="#F6F7F9",
    )
    webview.start()


if __name__ == "__main__":
    main()
