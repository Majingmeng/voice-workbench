# -*- coding: utf-8 -*-
"""
ElevenLabs v4 文本转语音工作台 —— 中心服务端

给外包兼职共用的那一台机器（本机 / 云 Windows / 云 Linux 都能跑）上执行：
    python server.py          或双击  启动服务端.bat

只依赖 Python 标准库 + 同目录的 app.py / index.html。
两个 API Key 只存放在本机的 server_config.json，永远不会下发给客户端。
账号、历史、统计、月度额度都在 users.db（SQLite），按账号隔离。
"""
import csv
import hashlib
import hmac
import io
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
import traceback
import types
import urllib.parse
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SERVER_CFG_PATH = os.path.join(BASE_DIR, "server_config.json")
LEGACY_CFG_PATH = os.path.join(BASE_DIR, "config.json")
DB_PATH = os.path.join(BASE_DIR, "users.db")
OUTPUT_ROOT = os.path.join(BASE_DIR, "outputs")
INDEX_HTML = os.path.join(BASE_DIR, "index.html")
INIT_PW_FILE = os.path.join(BASE_DIR, "管理员初始密码.txt")

# 让 app.py 在没有 pywebview 的纯服务器环境里也能 import
try:
    import webview  # noqa: F401
except ImportError:
    if "webview" not in sys.modules:
        sys.modules["webview"] = types.ModuleType("webview")
import app  # noqa: E402  —— 复用全部生成 / 加标签 / 对话解析逻辑

DB_LOCK = threading.RLock()
CFG_LOCK = threading.RLock()
TLS = threading.local()          # 每个请求线程独立的 cfg / uid，避免并发串号

# ------------------------------------------------------------------ 服务端配置
# 这些字段只有管理员能看到和改；普通账号一律拿不到
DEFAULT_SERVER_CONFIG = {
    "api_key": "",                 # ElevenLabs
    "proxy": "",
    "output_format": "mp3_44100_128",
    "model_id": "eleven_v4",
    "llm_provider": "zhipu",      # 智谱
    "llm_base_url": "https://open.bigmodel.cn/api/paas/v4",
    "llm_model": "glm-5.3-flash",
    "llm_api_key": "",
    "llm_proxy": "",
    "enhance_prompt": "",
    "points_rate": 1.0,            # 点数倍率：1 字符 = 1 点（与 11labs credits 口径一致）
    "port": 8766,
    "monthly_default_limit": 100000,   # 新建账号默认每月点数，0 = 不限
    "session_days": 7,
    "voice_creators": [],              # 旧的总白名单（兼容用）：允许使用「创建音色」的用户名
    "ivc_creators": [],                # 允许「即时语音克隆」的白名单用户名（管理员天然可用）
    "design_creators": [],             # 允许「声音设计」的白名单用户名（管理员天然可用）
    # 说明：ivc_creators / design_creators 若为空列表，则回退到旧的 voice_creators；
    # 这样老配置不丢权限，管理员想拆分时分别填这两组即可。
}

# 客户端可以自己保存的「个人偏好」（不含任何密钥、不含服务端设置）
PREF_FIELDS = {
    "voice_id", "voice_name", "model_id", "output_format", "voice_settings",
    "language_code", "apply_text_normalization", "seed", "split_long_text",
    "split_limit", "enhance_mode", "favorites", "speakers",
}
# 下发给客户端时一律抹掉的字段
SECRET_FIELDS = {
    "api_key", "proxy", "output_dir", "llm_provider", "llm_base_url", "llm_model",
    "llm_api_key", "llm_proxy", "enhance_prompt", "points_rate", "port",
    "monthly_default_limit", "session_days", "app_dir",
    "voice_creators", "ivc_creators", "design_creators",
}


def load_server_config():
    with CFG_LOCK:
        cfg = dict(DEFAULT_SERVER_CONFIG)
        try:
            with open(SERVER_CFG_PATH, "r", encoding="utf-8") as f:
                saved = json.load(f)
            if isinstance(saved, dict):
                cfg.update({k: v for k, v in saved.items() if k in DEFAULT_SERVER_CONFIG})
        except Exception:
            pass
        return cfg


def save_server_config(cfg):
    with CFG_LOCK:
        clean = {k: v for k, v in cfg.items() if k in DEFAULT_SERVER_CONFIG}
        tmp = SERVER_CFG_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(clean, f, ensure_ascii=False, indent=2)
        os.replace(tmp, SERVER_CFG_PATH)


def init_server_config():
    """首次启动时，把本机单机版 config.json 里已填好的两个 Key 自动搬过来，免得重填。"""
    if os.path.exists(SERVER_CFG_PATH):
        return
    cfg = dict(DEFAULT_SERVER_CONFIG)
    try:
        with open(LEGACY_CFG_PATH, "r", encoding="utf-8") as f:
            old = json.load(f)
        for k in ("api_key", "proxy", "output_format", "model_id", "llm_provider",
                  "llm_base_url", "llm_model", "llm_api_key", "llm_proxy", "enhance_prompt"):
            if old.get(k):
                cfg[k] = old[k]
    except Exception:
        pass
    save_server_config(cfg)


# ------------------------------------------------------------------ 数据库
SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  pw_hash TEXT NOT NULL,
  pw_salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  active INTEGER NOT NULL DEFAULT 1,
  monthly_limit INTEGER NOT NULL DEFAULT 0,
  prefs TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  last_login TEXT
);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS history(
  id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  ts TEXT NOT NULL,
  ym TEXT NOT NULL,
  rec_json TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  chars_sent INTEGER NOT NULL DEFAULT 0,
  total_chars INTEGER NOT NULL DEFAULT 0,
  audio_seconds REAL NOT NULL DEFAULT 0,
  elapsed REAL NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_hist_ym ON history(user_id, ym);
CREATE TABLE IF NOT EXISTS usage(
  user_id INTEGER NOT NULL,
  ym TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  chars INTEGER NOT NULL DEFAULT 0,
  chars_sent INTEGER NOT NULL DEFAULT 0,
  seconds REAL NOT NULL DEFAULT 0,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(user_id, ym)
);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires);
-- 创建音色（声音设计）按预览文本扣的字符点数，独立于 usage/history
CREATE TABLE IF NOT EXISTS voice_credits(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  ts TEXT NOT NULL,
  ym TEXT NOT NULL,
  kind TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  chars_sent INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_vc_ym ON voice_credits(user_id, ym);
"""


def db():
    con = sqlite3.connect(DB_PATH, timeout=20)
    con.row_factory = sqlite3.Row
    return con


def init_db():
    with DB_LOCK, db() as con:
        con.executescript(SCHEMA)
    migrate_usage()


def migrate_usage():
    """一次性把存量 history 汇总进 usage 表。只在 usage 为空且 history 有数据时执行：
    之后 usage 独立累计，用户清空历史不影响用量统计（大萌 2026-11-22 定）。"""
    with DB_LOCK, db() as con:
        if con.execute("SELECT COUNT(*) AS n FROM usage").fetchone()["n"]:
            return
        if not con.execute("SELECT COUNT(*) AS n FROM history").fetchone()["n"]:
            return
        con.execute(
            "INSERT INTO usage(user_id, ym, points, chars, chars_sent, seconds, count) "
            "SELECT user_id, ym, SUM(points), SUM(total_chars), SUM(chars_sent), "
            "SUM(audio_seconds), COUNT(*) FROM history WHERE ok=1 GROUP BY user_id, ym")


def hash_password(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", str(pw).encode("utf-8"),
                            bytes.fromhex(salt), 120000).hex()
    return h, salt


def verify_password(pw, row):
    try:
        h, _ = hash_password(pw, row["pw_salt"])
        return hmac.compare_digest(h, row["pw_hash"])
    except Exception:
        return False


def ensure_admin():
    """第一次启动自动建管理员，随机初始密码写到 管理员初始密码.txt。"""
    with DB_LOCK, db() as con:
        n = con.execute("SELECT COUNT(*) AS n FROM users").fetchone()["n"]
        if n:
            return
        pw = secrets.token_urlsafe(10)
        h, salt = hash_password(pw)
        con.execute(
            "INSERT INTO users(username,display_name,pw_hash,pw_salt,role,active,monthly_limit,prefs,created_at) "
            "VALUES(?,?,?,?,?,?,?,?,?)",
            ("admin", "管理员", h, salt, "admin", 1, 0, "{}", now_str()))
    try:
        with open(INIT_PW_FILE, "w", encoding="utf-8") as f:
            f.write("管理员初始账号：admin\n初始密码：%s\n\n"
                    "登录后请到右侧「管理」→ 账号列表里改掉这个密码。\n"
                    "此文件确认已保存后可以删除。\n" % pw)
    except Exception:
        pass
    print("  [首次启动] 已创建管理员 admin，初始密码：%s" % pw)
    print("             也已写入：%s" % INIT_PW_FILE)


def now_str():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def this_month():
    return datetime.now().strftime("%Y-%m")


def new_session(uid):
    cfg = load_server_config()
    days = int(cfg.get("session_days") or 7)
    tok = secrets.token_urlsafe(32)
    exp = int(time.time()) + days * 86400
    with DB_LOCK, db() as con:
        con.execute("DELETE FROM sessions WHERE expires < ?", (int(time.time()),))
        con.execute("INSERT INTO sessions(token,user_id,expires,created) VALUES(?,?,?,?)",
                    (tok, uid, exp, int(time.time())))
        con.execute("UPDATE users SET last_login=? WHERE id=?", (now_str(), uid))
    return tok, exp


def auth(token):
    if not token:
        return None
    with DB_LOCK, db() as con:
        row = con.execute(
            "SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id "
            "WHERE s.token=? AND s.expires>? AND u.active=1",
            (token, int(time.time()))).fetchone()
    return dict(row) if row else None


# 账号级「创建音色」权限，存在 users.prefs 里（设计 14:2251：管理页每行勾选，随保存更改生效）。
# 不在 PREF_FIELDS 中——普通账号不能自己改权限，只能由管理员通过 admin_create_user /
# admin_update_user 写入。管理员天然拥有两项权限，界面锁定不可改。
VOICE_PREF_KEYS = ("voice_ivc", "voice_design")


def voice_perms_of(row):
    """读账号级权限，返回 (ivc, design, configured)。
    configured=False 表示 prefs 里没写过（老账号）→ 权限判断回退全局白名单。"""
    if not row:
        return False, False, False
    try:
        prefs = json.loads(row.get("prefs") or "{}") or {}
    except Exception:
        prefs = {}
    if not isinstance(prefs, dict):
        prefs = {}
    if not any(k in prefs for k in VOICE_PREF_KEYS):
        return False, False, False
    return bool(prefs.get("voice_ivc")), bool(prefs.get("voice_design")), True


def public_user(row):
    ivc, design, _ = voice_perms_of(row)
    is_admin = row["role"] == "admin"
    return {
        "id": row["id"], "username": row["username"],
        "display_name": row["display_name"], "role": row["role"],
        "active": bool(row["active"]), "monthly_limit": row["monthly_limit"],
        "created_at": row["created_at"], "last_login": row["last_login"],
        # 管理员强制全开；普通账号按 prefs（未配置的显示未勾选）
        "voice_ivc": True if is_admin else ivc,
        "voice_design": True if is_admin else design,
    }


# ------------------------------------------------------------------ 点数 / 时长 / 记账
def bitrate_of(fmt):
    fmt = str(fmt or "")
    if fmt.startswith("pcm_"):
        return 44100 * 16
    if fmt.startswith("ulaw_") or fmt.startswith("alaw_"):
        return 8000 * 8
    m = re.search(r"_(\d{2,3})$", fmt)
    return int(m.group(1)) * 1000 if m else 128000


def audio_seconds_of(files, fmt):
    """mp3/opus 是 CBR，用文件大小 / 码率算时长，不需要第三方库。"""
    total = 0
    for f in files or []:
        try:
            total += int(f.get("size") or 0)
        except Exception:
            pass
    return round(total * 8.0 / bitrate_of(fmt), 1)


def points_of(chars_sent):
    try:
        rate = float(load_server_config().get("points_rate") or 1.0)
    except Exception:
        rate = 1.0
    return int(round(chars_sent * rate))


def estimate_chars(p):
    """生成前预估这次要发给 11labs 多少字符，用于额度预检。"""
    p = p or {}
    text = (p.get("text") or "").strip()
    if not text:
        return 0
    if (p.get("mode") or "single") == "dialogue":
        try:
            d = app.parse_dialogue(text, p.get("speakers") or [], "")
            if d.get("ok") and d.get("inputs"):
                chunks = app.split_dialogue_inputs(d["inputs"])
                return sum(len(i.get("text") or "") for c in chunks for i in c)
        except Exception:
            pass
        return len(text)
    try:
        limit = int(p.get("split_limit") or 9000)
        chunks = app.split_text(text, limit) if p.get("split_long_text", True) else [text]
        return sum(len(c) for c in chunks)
    except Exception:
        return len(text)


def month_used(uid, ym=None):
    ym = ym or this_month()
    with DB_LOCK, db() as con:
        # 用量从独立的 usage 表取：累计值，清空历史不影响（历史表只是最近 300 条的展示窗口）
        row = con.execute(
            "SELECT COALESCE(SUM(points),0) AS p, COALESCE(SUM(chars),0) AS c, "
            "COALESCE(SUM(seconds),0) AS s, COALESCE(SUM(count),0) AS n "
            "FROM usage WHERE user_id=? AND ym=?", (uid, ym)).fetchone()
        vc = con.execute(
            "SELECT COALESCE(SUM(points),0) AS p, COALESCE(SUM(chars_sent),0) AS c, "
            "COUNT(*) AS n FROM voice_credits WHERE user_id=? AND ym=?", (uid, ym)).fetchone()
    return {"points": row["p"] + vc["p"], "chars": row["c"] + vc["c"],
            "seconds": round(row["s"], 1), "count": row["n"] + vc["n"]}


def quota_of(row, ym=None):
    used = month_used(row["id"], ym)
    limit = int(row["monthly_limit"] or 0)
    return {"used": used["points"], "limit": limit,
            "remaining": (max(0, limit - used["points"]) if limit else None),
            "unlimited": limit == 0, "month": ym or this_month(),
            "chars": used["chars"], "seconds": used["seconds"], "count": used["count"]}


# ---------------- 把 app.Api 的「读配置 / 读历史 / 写历史」接到当前请求线程上
def hist_load(uid):
    with DB_LOCK, db() as con:
        rows = con.execute(
            "SELECT rec_json FROM history WHERE user_id=? ORDER BY ts DESC, rowid DESC LIMIT 300",
            (uid,)).fetchall()
    out = []
    for r in rows:
        try:
            out.append(json.loads(r["rec_json"]))
        except Exception:
            pass
    return out


def hist_save(uid, items):
    """app.Api.generate 成功后会调用它；在这里顺便把点数、字数、时长算清楚入库。"""
    rows = []
    for rec in (items or [])[:300]:
        if not isinstance(rec, dict):
            continue
        rid = str(rec.get("id") or ("%d" % int(time.time() * 1000)))
        files = rec.get("files") or []
        try:
            chars_sent = sum(int(f.get("chars") or 0) for f in files)
        except Exception:
            chars_sent = 0
        try:
            total_chars = int(rec.get("total_chars") or 0)
        except Exception:
            total_chars = 0
        try:
            elapsed = float(rec.get("elapsed") or 0)
        except Exception:
            elapsed = 0.0
        ts = str(rec.get("time") or now_str())
        ym = ts[:7] if re.match(r"^\d{4}-\d{2}", ts) else this_month()
        rows.append((rid, uid, ts, ym, json.dumps(rec, ensure_ascii=False),
                     points_of(chars_sent), chars_sent, total_chars,
                     audio_seconds_of(files, rec.get("output_format")), elapsed, 1))
    with DB_LOCK, db() as con:
        # usage 累计：只把这次新出现的记录加进去（hist_save 是全量重写，旧的 id 不重复计）
        existing = {r["id"] for r in con.execute(
            "SELECT id FROM history WHERE user_id=?", (uid,)).fetchall()}
        delta = {}
        for row in rows:
            rid, _uid, _ts, ym, _rec, pts, csent, tchars, secs, _el, _ok = row
            if rid in existing:
                continue
            d = delta.setdefault(ym, [0, 0, 0, 0.0, 0])
            d[0] += pts
            d[1] += tchars
            d[2] += csent
            d[3] += secs
            d[4] += 1
        for ym, (pts, tchars, csent, secs, cnt) in delta.items():
            con.execute(
                "INSERT INTO usage(user_id, ym, points, chars, chars_sent, seconds, count) "
                "VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id, ym) DO UPDATE SET "
                "points=points+excluded.points, chars=chars+excluded.chars, "
                "chars_sent=chars_sent+excluded.chars_sent, seconds=seconds+excluded.seconds, "
                "count=count+excluded.count", (uid, ym, pts, tchars, csent, secs, cnt))
        con.execute("DELETE FROM history WHERE user_id=?", (uid,))
        con.executemany(
            "INSERT OR REPLACE INTO history"
            "(id,user_id,ts,ym,rec_json,points,chars_sent,total_chars,audio_seconds,elapsed,ok) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?)", rows)
    return {"ok": True}


def build_cfg(user):
    """给当前请求线程用的完整配置：服务端密钥 + 该账号自己的偏好 + 独立输出目录。"""
    scfg = load_server_config()
    cfg = dict(scfg)
    # app.py 里需要的常规默认值
    for k, v in app.DEFAULT_CONFIG.items():
        cfg.setdefault(k, v)
    try:
        prefs = json.loads(user.get("prefs") or "{}")
        if isinstance(prefs, dict):
            for k, v in prefs.items():
                if k in PREF_FIELDS:
                    cfg[k] = v
    except Exception:
        pass
    cfg["output_dir"] = user_output_dir(user["id"])
    return cfg


def user_output_dir(uid):
    d = os.path.join(OUTPUT_ROOT, "u%s" % int(uid))
    os.makedirs(d, exist_ok=True)
    return d


def install_app_hooks():
    """把 app.py 里读配置 / 读历史的全局函数改成「按当前请求线程」取，支持并发多账号。"""
    def _load_config():
        c = getattr(TLS, "cfg", None)
        return dict(c) if c else build_cfg({"id": 0, "prefs": "{}"})
    app.load_config = _load_config
    app.load_history = lambda: hist_load(getattr(TLS, "uid", 0))
    app.save_history = lambda items: hist_save(getattr(TLS, "uid", 0), items)


install_app_hooks()


# ------------------------------------------------------------------ 返回结果处理
def rewrite_urls(obj, uid):
    """把 app.py 产生的本地相对音频路径 /xxx.mp3 换成带账号隔离的 /audio/<uid>/xxx.mp3。"""
    if isinstance(obj, dict):
        for k, v in list(obj.items()):
            if k == "url" and isinstance(v, str) and v.startswith("/") and not v.startswith("/audio/"):
                obj[k] = "/audio/%s/%s" % (uid, v.lstrip("/"))
            elif isinstance(v, (dict, list)):
                rewrite_urls(v, uid)
    elif isinstance(obj, list):
        for x in obj:
            rewrite_urls(x, uid)
    return obj


def _in_voice_allowlist(user, cfg, *keys):
    """管理员全通过；普通账号依次检查给定的白名单键，任一命中即可。
    每个键若为空则跳过；全部为空时回退到旧的 voice_creators。"""
    if not user:
        return False
    if user.get("role") == "admin":
        return True
    uname = str(user.get("username") or "").lower()
    matched_any_configured = False
    for key in keys:
        names = cfg.get(key) or []
        if isinstance(names, str):
            names = [x.strip() for x in names.split(",") if x.strip()]
        if not names:
            continue
        matched_any_configured = True
        if uname in [str(x).lower() for x in names]:
            return True
    if matched_any_configured:
        return False
    # 所有新白名单都没配 → 回退到旧总白名单，老配置不丢权限
    names = cfg.get("voice_creators") or []
    if isinstance(names, str):
        names = [x.strip() for x in names.split(",") if x.strip()]
    return uname in [str(x).lower() for x in names]


def can_create_voice(user, cfg=None):
    """是否有任一创建音色权限（IVC 或声音设计）。兼容旧调用。"""
    return can_use_ivc(user, cfg) or can_use_design(user, cfg)


def _can_use(user, key, allowlist_key, cfg=None):
    """账号级权限优先（设计 14:2251）：管理员全开；prefs 显式配置过就按账号值；
    老账号未配置则回退全局白名单，保证升级后不丢权限。"""
    if not user:
        return False
    if user.get("role") == "admin":
        return True
    ivc, design, configured = voice_perms_of(user)
    if configured:
        return ivc if key == "ivc" else design
    return _in_voice_allowlist(user, cfg or load_server_config(), allowlist_key)


def can_use_ivc(user, cfg=None):
    """即时语音克隆权限：管理员 + 账号勾选（未配置回退 ivc_creators 白名单）。"""
    return _can_use(user, "ivc", "ivc_creators", cfg)


def can_use_design(user, cfg=None):
    """声音设计权限：管理员 + 账号勾选（未配置回退 design_creators 白名单）。"""
    return _can_use(user, "design", "design_creators", cfg)


def public_config(user, row=None):
    scfg = load_server_config()
    c = dict(app.DEFAULT_CONFIG)
    c["voice_settings"] = dict(app.DEFAULT_CONFIG["voice_settings"])
    for k in ("output_format", "model_id"):
        c[k] = scfg.get(k) or c[k]
    try:
        prefs = json.loads(user.get("prefs") or "{}") or {}
        for k, v in prefs.items():
            if k in PREF_FIELDS:
                if k == "voice_settings" and isinstance(v, dict):
                    c["voice_settings"].update(v)
                else:
                    c[k] = v
    except Exception:
        pass
    # 密钥相关字段一律清空，绝不出现在返回给客户端的 JSON 里
    for k in SECRET_FIELDS:
        if k in c:
            c[k] = ""
    c.update({
        "audio_port": 0,
        "audio_base": "/",
        "app_dir": "",
        "models": app.MODELS,
        "output_formats": app.OUTPUT_FORMATS,
        "audio_tags": app.AUDIO_TAGS,
        "llm_presets": app.LLM_PRESETS,
        "has_key": bool(scfg.get("api_key")),
        "has_llm_key": bool(scfg.get("llm_api_key")),
        "user": public_user(user),
        "role": user["role"],
        "is_admin": user["role"] == "admin",
        "can_create_voice": can_create_voice(user, scfg),
        "can_use_ivc": can_use_ivc(user, scfg),
        "can_use_design": can_use_design(user, scfg),
        "quota": quota_of(user),
        "points_rate": float(scfg.get("points_rate") or 1.0),
        "server_mode": True,
    })
    return {"ok": True, **c}


def save_prefs(user, patch):
    if not isinstance(patch, dict):
        return {"ok": False, "error": "参数不对"}
    clean = {k: v for k, v in patch.items() if k in PREF_FIELDS}
    try:
        old = json.loads(user.get("prefs") or "{}") or {}
    except Exception:
        old = {}
    old.update(clean)
    with DB_LOCK, db() as con:
        con.execute("UPDATE users SET prefs=? WHERE id=?",
                    (json.dumps(old, ensure_ascii=False), user["id"]))
    return {"ok": True}


def do_generate(user, p):
    p = p or {}
    # 服务端强制使用自己的 Key，忽略客户端传来的任何密钥字段
    for k in ("api_key", "llm_api_key", "proxy", "llm_proxy", "output_dir"):
        p.pop(k, None)
    scfg = load_server_config()
    if not scfg.get("api_key"):
        return {"ok": False, "error": "管理员还没在服务端填 ElevenLabs API Key，请联系管理员。"}

    used = month_used(user["id"])
    limit = int(user["monthly_limit"] or 0)
    est = points_of(estimate_chars(p))
    if limit and used["points"] + est > limit:
        return {"ok": False, "error":
                "本月点数额度不够了：已用 %s 点 / 额度 %s 点，这次大约要 %s 点。"
                "联系管理员加额度，或等下月 1 号自动重置。" %
                (format(used["points"], ","), format(limit, ","), format(est, ",")),
                "quota": quota_of(user)}

    r = app.Api().generate(p)
    if isinstance(r, dict) and r.get("ok"):
        r["quota"] = quota_of(user)
    return rewrite_urls(r, user["id"])


def _voice_quota_gate(user, est_points):
    used = month_used(user["id"])
    limit = int(user["monthly_limit"] or 0)
    if limit and used["points"] + est_points > limit:
        return False, {"ok": False, "error":
            "本月点数额度不够了：已用 %s 点 / 额度 %s 点，这次大约要 %s 点。"
            "联系管理员加额度，或等下月 1 号自动重置。" %
            (format(used["points"], ","), format(limit, ","), format(est_points, ",")),
            "quota": quota_of(user)}
    return True, None


def _voice_key_gate():
    scfg = load_server_config()
    if not scfg.get("api_key"):
        return {"ok": False, "error": "管理员还没在服务端填 ElevenLabs API Key，请联系管理员。"}
    return None


def do_add_voice(user, p):
    err = _voice_key_gate()
    if err:
        return err
    p = p or {}
    for k in ("api_key", "llm_api_key", "proxy", "llm_proxy", "output_dir"):
        p.pop(k, None)
    r = app.Api().add_voice(p)
    if isinstance(r, dict) and r.get("ok"):
        r["quota"] = quota_of(user)
    return r


def do_design_voice(user, p):
    err = _voice_key_gate()
    if err:
        return err
    p = p or {}
    for k in ("api_key", "llm_api_key", "proxy", "llm_proxy", "output_dir"):
        p.pop(k, None)
    text = str(p.get("text") or "")
    auto = bool(p.get("auto_generate_text"))
    est_chars = 0 if auto else len(text.strip())
    ok, gate_err = _voice_quota_gate(user, points_of(est_chars))
    if not ok:
        return gate_err
    r = app.Api().design_voice_preview(p)
    if isinstance(r, dict) and r.get("ok"):
        used_chars = est_chars or len(str(r.get("text") or "").strip())
        with DB_LOCK, db() as con:
            con.execute(
                "INSERT INTO voice_credits(user_id,ts,ym,kind,points,chars_sent) VALUES(?,?,?,?,?,?)",
                (user["id"], now_str(), this_month(), "design", points_of(used_chars), used_chars))
        r["quota"] = quota_of(user)
    return r


def do_save_designed_voice(user, p):
    err = _voice_key_gate()
    if err:
        return err
    p = p or {}
    for k in ("api_key", "llm_api_key", "proxy", "llm_proxy", "output_dir"):
        p.pop(k, None)
    r = app.Api().save_designed_voice(p)
    if isinstance(r, dict) and r.get("ok"):
        r["quota"] = quota_of(user)
    return r


# ------------------------------------------------------------------ 管理员接口
def admin_get_settings(user, _=None):
    cfg = load_server_config()
    return {"ok": True, "settings": dict(cfg), "presets": app.LLM_PRESETS}


def admin_save_settings(user, patch):
    patch = patch or {}
    if not isinstance(patch, dict):
        return {"ok": False, "error": "参数不对"}
    cfg = load_server_config()
    for k, v in patch.items():
        if k in DEFAULT_SERVER_CONFIG:
            cfg[k] = v
    try:
        cfg["points_rate"] = max(0.01, min(100.0, float(cfg.get("points_rate") or 1.0)))
    except Exception:
        cfg["points_rate"] = 1.0
    try:
        cfg["monthly_default_limit"] = max(0, int(cfg.get("monthly_default_limit") or 0))
    except Exception:
        cfg["monthly_default_limit"] = 0
    try:
        cfg["port"] = int(cfg.get("port") or 8765)
    except Exception:
        cfg["port"] = 8765
    save_server_config(cfg)
    # 同一个弹窗里也可能带了个人偏好，顺手存到管理员自己账号
    save_prefs(user, patch)
    return {"ok": True, "settings": dict(cfg)}


def admin_list_users(user, _=None):
    ym = this_month()
    with DB_LOCK, db() as con:
        rows = con.execute(
            "SELECT u.*, COALESCE(h.p,0) AS m_points, COALESCE(h.c,0) AS m_chars, "
            "COALESCE(h.s,0) AS m_seconds, COALESCE(h.n,0) AS m_count, "
            "COALESCE(ha.n,0) AS a_count, "
            "COALESCE(vm.p,0) AS vm_points, COALESCE(vm.n,0) AS vm_count, "
            "COALESCE(va.n,0) AS va_count "
            "FROM users u LEFT JOIN ("
            "  SELECT user_id, SUM(points) p, SUM(chars) c, SUM(seconds) s, SUM(count) n "
            "  FROM usage WHERE ym=? GROUP BY user_id"
            ") h ON h.user_id=u.id LEFT JOIN ("
            "  SELECT user_id, SUM(count) n FROM usage GROUP BY user_id"
            ") ha ON ha.user_id=u.id LEFT JOIN ("
            "  SELECT user_id, SUM(points) p, COUNT(*) n FROM voice_credits "
            "  WHERE ym=? GROUP BY user_id"
            ") vm ON vm.user_id=u.id LEFT JOIN ("
            "  SELECT user_id, COUNT(*) n FROM voice_credits GROUP BY user_id"
            ") va ON va.user_id=u.id ORDER BY u.id", (ym, ym)).fetchall()
    out = []
    for r in rows:
        d = public_user(dict(r))
        d.update({"month_points": r["m_points"] + r["vm_points"],
                  "month_chars": r["m_chars"],
                  "month_seconds": round(r["m_seconds"], 1),
                  "month_count": r["m_count"] + r["vm_count"],
                  # 全期成功生成次数：TTS + 声音设计，>0 则只能停用不能删除
                  "total_count": r["a_count"] + r["va_count"]})
        out.append(d)
    return {"ok": True, "users": out, "month": ym,
            "default_limit": load_server_config().get("monthly_default_limit")}


def admin_create_user(user, p):
    p = p or {}
    username = str(p.get("username") or "").strip().lower()
    password = str(p.get("password") or "")
    if not re.fullmatch(r"[a-z0-9_.\-]{2,32}", username):
        return {"ok": False, "error": "账号只能是 2–32 位小写字母 / 数字 / _ . -"}
    if len(password) < 6:
        return {"ok": False, "error": "密码至少 6 位"}
    limit = int(p.get("monthly_limit") or load_server_config().get("monthly_default_limit") or 0)
    h, salt = hash_password(password)
    # 新建账号：两项权限默认未勾选（设计 14:2251「默认未选」），显式写进 prefs
    prefs = {k: bool(p.get(k)) for k in VOICE_PREF_KEYS}
    try:
        with DB_LOCK, db() as con:
            con.execute(
                "INSERT INTO users(username,display_name,pw_hash,pw_salt,role,active,monthly_limit,prefs,created_at) "
                "VALUES(?,?,?,?,?,?,?,?,?)",
                (username, str(p.get("display_name") or username)[:40], h, salt,
                 "user", 1, limit, json.dumps(prefs, ensure_ascii=False), now_str()))
        return {"ok": True, "username": username}
    except sqlite3.IntegrityError:
        return {"ok": False, "error": "账号「%s」已经存在" % username}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def admin_update_user(user, p):
    p = p or {}
    uid = p.get("id")
    sets, vals = [], []
    if "display_name" in p:
        sets.append("display_name=?"); vals.append(str(p["display_name"] or "")[:40])
    if "active" in p:
        sets.append("active=?"); vals.append(1 if p["active"] else 0)
    if "monthly_limit" in p:
        try:
            lim = max(0, int(p["monthly_limit"] or 0))
        except Exception:
            return {"ok": False, "error": "额度要填整数，0 表示不限"}
        sets.append("monthly_limit=?"); vals.append(lim)
    if p.get("password"):
        if len(str(p["password"])) < 6:
            return {"ok": False, "error": "新密码至少 6 位"}
        h, salt = hash_password(p["password"])
        sets.append("pw_hash=?"); vals.append(h)
        sets.append("pw_salt=?"); vals.append(salt)
        with DB_LOCK, db() as con:
            con.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    if "role" in p and p["role"] in ("admin", "user"):
        sets.append("role=?"); vals.append(p["role"])
    # 账号级创建音色权限（设计 14:2251）：合并进 prefs，不影响用户自己的偏好键
    if any(k in p for k in VOICE_PREF_KEYS):
        with DB_LOCK, db() as con:
            row = con.execute("SELECT prefs, role FROM users WHERE id=?", (uid,)).fetchone()
        if not row:
            return {"ok": False, "error": "找不到这个账号"}
        if row["role"] == "admin":
            return {"ok": False, "error": "管理员默认拥有全部音色权限，不用修改"}
        try:
            prefs = json.loads(row["prefs"] or "{}") or {}
        except Exception:
            prefs = {}
        if not isinstance(prefs, dict):
            prefs = {}
        for k in VOICE_PREF_KEYS:
            if k in p:
                prefs[k] = bool(p[k])
        sets.append("prefs=?"); vals.append(json.dumps(prefs, ensure_ascii=False))
    if not sets:
        return {"ok": False, "error": "没有要改的内容"}
    vals.append(uid)
    with DB_LOCK, db() as con:
        cur = con.execute("UPDATE users SET %s WHERE id=?" % ",".join(sets), vals)
    if cur.rowcount == 0:
        return {"ok": False, "error": "找不到这个账号"}
    return {"ok": True}


def admin_delete_user(user, p):
    """删除账号。规则（大萌 2026-11-21 定）：
    有历史用量的账号只能停用不能删除；全期用量为 0 才允许删。
    另外不允许删自己，也不允许删掉最后一个管理员。"""
    p = p or {}
    uid = p.get("id")
    if not uid:
        return {"ok": False, "error": "缺少账号 id"}
    if uid == user["id"]:
        return {"ok": False, "error": "不能删除自己当前登录的账号"}
    with DB_LOCK, db() as con:
        row = con.execute("SELECT id, username, role FROM users WHERE id=?", (uid,)).fetchone()
        if not row:
            return {"ok": False, "error": "找不到这个账号"}
        if row["role"] == "admin":
            admins = con.execute(
                "SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1").fetchone()["n"]
            if admins <= 1:
                return {"ok": False, "error": "这是最后一个管理员账号，不能删除"}
        used = con.execute(
            # 用量看累计表：就算用户清空了历史，只要生成过就不能删（大萌 2026-11-22 定）
            "SELECT COALESCE(SUM(count),0) AS n FROM usage WHERE user_id=?", (uid,)).fetchone()["n"]
        if used > 0:
            return {"ok": False,
                    "error": "@%s 有 %d 条生成记录，只能停用不能删除" % (row["username"], used)}
        con.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
        con.execute("DELETE FROM users WHERE id=?", (uid,))
    return {"ok": True, "username": row["username"]}


def change_own_password(user, p, token=""):
    """登录用户改自己的密码：校验当前密码 → 换新 → 踢掉其他设备（当前会话保留）。

    和管理员在「管理」tab 里改别人密码的区别：
      - 这里必须知道当前密码，管理员不需要；
      - 这里保留当前这台设备的登录态，只把别的设备挤下线；
      - 管理员改密码会把该账号所有会话全部清掉。
    """
    p = p or {}
    old = str(p.get("old_password") or "")
    new = str(p.get("new_password") or "")
    if not old:
        return {"ok": False, "error": "请先填当前密码"}
    if len(new) < 6:
        return {"ok": False, "error": "新密码至少 6 位"}
    if not verify_password(old, user):
        return {"ok": False, "error": "当前密码不对"}
    if old == new:
        return {"ok": False, "error": "新密码不能和当前密码一样"}
    h, salt = hash_password(new)
    with DB_LOCK, db() as con:
        con.execute("UPDATE users SET pw_hash=?, pw_salt=? WHERE id=?",
                    (h, salt, user["id"]))
        if token:
            cur = con.execute("DELETE FROM sessions WHERE user_id=? AND token<>?",
                              (user["id"], token))
        else:
            cur = con.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
        kicked = cur.rowcount
    return {"ok": True, "kicked": kicked,
            "message": "密码已改好" + ("，其他 %d 台设备需要重新登录" % kicked if kicked else "")}


def admin_stats(user, p):
    p = p or {}
    ym = p.get("month") or ""        # 空 = 全部时间
    where, args = "", []
    if ym:
        where = "AND us.ym=?"; args.append(ym)
    with DB_LOCK, db() as con:
        # 用量从独立的 usage 表取（累计值），清空历史不影响统计（大萌 2026-11-22 定）
        rows = con.execute(
            "SELECT u.id, u.username, u.display_name, u.role, u.active, u.monthly_limit, "
            "COALESCE(SUM(us.count),0) AS n, COALESCE(SUM(us.points),0) AS points, "
            "COALESCE(SUM(us.chars),0) AS total_chars, "
            "COALESCE(SUM(us.chars_sent),0) AS chars_sent, "
            "COALESCE(SUM(us.seconds),0) AS audio_seconds "
            "FROM users u LEFT JOIN usage us ON us.user_id=u.id %s "
            "GROUP BY u.id ORDER BY u.id" % where, args).fetchall()
        # 声音设计消耗写在 voice_credits（独立于 usage/history），这里按同口径合并进来
        vwhere, vargs = "", []
        if ym:
            vwhere = " AND ym=?"; vargs.append(ym)
        vc = {r["user_id"]: r for r in con.execute(
            "SELECT user_id, COUNT(*) AS n, COALESCE(SUM(points),0) AS points, "
            "COALESCE(SUM(chars_sent),0) AS chars_sent "
            "FROM voice_credits WHERE 1=1%s GROUP BY user_id" % vwhere, vargs).fetchall()}
        # 最近生成时间 / 生成耗时仍取自历史（清空后为空，不影响点数/次数/时长统计）
        hwhere, hargs = "", []
        if ym:
            hwhere = " AND ym=?"; hargs.append(ym)
        extra = {r["user_id"]: r for r in con.execute(
            "SELECT user_id, COALESCE(SUM(elapsed),0) AS elapsed, MAX(ts) AS last_ts "
            "FROM history WHERE ok=1%s GROUP BY user_id" % hwhere, hargs).fetchall()}
        months = [r[0] for r in con.execute(
            "SELECT DISTINCT ym FROM usage UNION SELECT DISTINCT ym FROM voice_credits "
            "UNION SELECT DISTINCT ym FROM history ORDER BY ym DESC").fetchall()]
    items = []
    for r in rows:
        ex = extra.get(r["id"])
        v = vc.get(r["id"])
        vn = v["n"] if v else 0          # 声音设计次数
        vp = v["points"] if v else 0     # 声音设计点数
        vcs = v["chars_sent"] if v else 0
        tts_points = r["points"]         # 配音点数（不含设计）
        items.append({
            "id": r["id"], "username": r["username"], "display_name": r["display_name"],
            "role": r["role"], "active": bool(r["active"]), "monthly_limit": r["monthly_limit"],
            # 设计 14:2251 用量表 8 列：次数 / 配音点数 / 字符 / 声音设计次数 /
            # 声音设计点数 / 总点数 / 音频时长。次数只算配音生成，不含设计。
            "count": r["n"], "tts_points": tts_points,
            "total_chars": r["total_chars"] + vcs,
            "chars_sent": r["chars_sent"] + vcs,
            "voice_count": vn, "voice_points": vp, "voice_chars": vcs,
            "points": tts_points + vp,          # 总点数 = 配音点数 + 声音设计点数
            "audio_seconds": round(r["audio_seconds"], 1),
            "audio_minutes": round(r["audio_seconds"] / 60.0, 2),
            "elapsed": round(ex["elapsed"], 1) if ex else 0.0,
            "last_ts": ((ex["last_ts"] if ex else "") or ""),
        })
    return {"ok": True, "month": ym or "全部", "months": months, "items": items}


def admin_export_csv(user, p):
    p = p or {}
    r = admin_stats(user, p)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["账号", "姓名", "角色", "状态", "每月额度(点)", "统计范围",
                "配音次数", "配音点数", "字符", "提交字符数",
                "声音设计次数", "声音设计点数", "总点数",
                "音频时长(秒)", "音频时长(分钟)", "生成耗时(秒)", "最后生成"])
    for x in r["items"]:
        w.writerow([x["username"], x["display_name"],
                    "管理员" if x["role"] == "admin" else "兼职",
                    "启用" if x["active"] else "停用", x["monthly_limit"], r["month"],
                    x["count"], x["tts_points"], x["total_chars"], x["chars_sent"],
                    x["voice_count"], x["voice_points"], x["points"],
                    x["audio_seconds"], x["audio_minutes"], x["elapsed"], x["last_ts"]])
    return {"ok": True, "csv": "\ufeff" + buf.getvalue(),
            "filename": "工作量统计_%s.csv" % (re.sub(r"[^\d\-]", "_", r["month"]))}


# ------------------------------------------------------------------ 接口分派
NO_LOGIN = {"ping", "login"}
ADMIN_ONLY = {
    "admin_get_settings", "admin_save_settings", "admin_list_users",
    "admin_create_user", "admin_update_user", "admin_delete_user",
    "admin_stats", "admin_export_csv", "test_llm",
}
BLOCKED = {"open_output_folder"}
VOICE_FUNCS = {
    "add_voice": do_add_voice,
    "design_voice": do_design_voice,
    "save_designed_voice": do_save_designed_voice,
}

ADMIN_FUNCS = {
    "admin_get_settings": admin_get_settings,
    "admin_save_settings": admin_save_settings,
    "admin_list_users": admin_list_users,
    "admin_create_user": admin_create_user,
    "admin_update_user": admin_update_user,
    "admin_delete_user": admin_delete_user,
    "admin_stats": admin_stats,
    "admin_export_csv": admin_export_csv,
}


def login(p):
    p = p or {}
    username = str(p.get("username") or "").strip().lower()
    password = str(p.get("password") or "")
    with DB_LOCK, db() as con:
        row = con.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
    if not row or not verify_password(password, row):
        return {"ok": False, "error": "账号或密码不对"}
    if not row["active"]:
        return {"ok": False, "error": "这个账号已被停用，联系管理员"}
    tok, exp = new_session(row["id"])
    u = dict(row)
    return {"ok": True, "token": tok, "expires": exp, "user": public_user(u)}


def dispatch(method, args, user, token=""):
    args = args if isinstance(args, list) else []
    if method == "ping":
        return {"ok": True, "app": "ElevenLabs v4 工作台 · 中心服务", "server_mode": True}
    if method == "login":
        return login(args[0] if args else {})
    if not user:
        return {"ok": False, "error": "登录已过期，请重新登录", "code": "AUTH"}
    if method in ADMIN_ONLY and user["role"] != "admin":
        return {"ok": False, "error": "只有管理员能用这个功能"}
    if method in BLOCKED:
        return {"ok": False, "error": "网页 / 客户端模式下音频在线播放，点「下载音频」保存到自己电脑就行。"}
    if method == "add_voice" and not can_use_ivc(user):
        return {"ok": False, "error": "当前账号没有「即时语音克隆」权限，联系管理员开通。"}
    if method in ("design_voice", "save_designed_voice") and not can_use_design(user):
        return {"ok": False, "error": "当前账号没有「声音设计」权限，联系管理员开通。"}

    try:
        # 每个请求线程绑定自己的账号配置和目录
        TLS.uid = user["id"]
        TLS.cfg = build_cfg(user)

        if method == "get_config":
            return public_config(user)
        if method == "save_config":
            return save_prefs(user, args[0] if args else {})
        if method == "generate":
            return do_generate(user, args[0] if args else {})
        if method == "recognize_speakers":
            # 中心服务必须使用当前请求线程绑定的账号配置；app.Api 的 load_config()
            # 只适用于本地客户端模式，直接调用会漏读 server_config / 用户 prefs。
            return app.recognize_speakers_ai(TLS.cfg, args[0] if args else {})
        if method in VOICE_FUNCS:
            return VOICE_FUNCS[method](user, args[0] if args else {})
        if method == "quota_status":
            return {"ok": True, "quota": quota_of(user)}
        if method == "change_own_password":
            return change_own_password(user, args[0] if args else {}, token)
        if method in ADMIN_FUNCS:
            return ADMIN_FUNCS[method](user, args[0] if args else {})

        fn = getattr(app.Api(), method, None)
        if not fn or not callable(fn):
            return {"ok": False, "error": "未知接口 %s（服务端可能要更新）" % method}
        r = fn(*args)
        if method == "check_key" and user["role"] != "admin" and isinstance(r, dict) and r.get("ok"):
            r = {"ok": True, "tier": "", "used": None, "limit": None,
                 "remaining": None, "reset": "", "status": "",
                 "note": "账户总量只有管理员可见"}
        if method == "list_history" and isinstance(r, dict) and r.get("ok"):
            r["quota"] = quota_of(user)
        return rewrite_urls(r, user["id"])
    except TypeError as e:
        return {"ok": False, "error": "接口参数不对：%s" % e}
    except Exception as e:
        traceback.print_exc()
        return {"ok": False, "error": "服务端异常：%s" % e}
    finally:
        try:
            del TLS.uid
            del TLS.cfg
        except Exception:
            pass


# ------------------------------------------------------------------ HTTP
class Handler(BaseHTTPRequestHandler):
    server_version = "BuddyTTS/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *a):
        pass

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Token")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Cache-Control", "no-store")

    def _json(self, obj, status=200, extra_headers=None):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self._cors()
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(raw)

    def _token(self, query=None):
        h = self.headers.get("Authorization") or ""
        if h.lower().startswith("bearer "):
            return h[7:].strip()
        if self.headers.get("X-Token"):
            return self.headers.get("X-Token").strip()
        ck = self.headers.get("Cookie") or ""
        m = re.search(r"wb_session=([^;\s]+)", ck)
        if m:
            return m.group(1)
        if query and query.get("t"):
            return query["t"][0]
        return None

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        path = urllib.parse.unquote(u.path)

        if path in ("/", "/index.html"):
            try:
                with open(INDEX_HTML, "rb") as f:
                    raw = f.read()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Content-Length", str(len(raw)))
                self._cors()
                self.end_headers()
                self.wfile.write(raw)
            except Exception as e:
                self._json({"ok": False, "error": "读不到 index.html：%s" % e}, 500)
            return

        if path == "/api/ping":
            self._json({"ok": True, "app": "ElevenLabs v4 工作台 · 中心服务", "server_mode": True})
            return

        if path in ("/favicon.ico", "/favicon.png"):
            self.send_response(204)
            self._cors()
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        if path.startswith("/api/"):
            method = path[5:].strip("/")
            tok = self._token(q)
            self._json(dispatch(method, q.get("args", [None]), auth(tok), tok))
            return

        if path.startswith("/audio/"):
            self._serve_audio(path, q)
            return

        # 新版界面（React 构建产物）的静态资源：只允许 assets / assets-cut / favicon
        if path.startswith("/assets/") or path.startswith("/assets-cut/") \
                or re.fullmatch(r"/favicon\.(png|ico)", path):
            self._serve_static(path)
            return

        self._json({"ok": False, "error": "Not Found"}, 404)

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(u.path)
        if not path.startswith("/api/"):
            self._json({"ok": False, "error": "Not Found"}, 404)
            return
        try:
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n).decode("utf-8")) if n else {}
        except Exception as e:
            self._json({"ok": False, "error": "请求格式不对：%s" % e}, 400)
            return
        method = path[5:].strip("/")
        args = body.get("args") if isinstance(body, dict) else []
        if args is None:
            args = []
        if not isinstance(args, list):
            args = [args]

        tok = self._token()
        result = dispatch(method, args, auth(tok), tok)
        extra = {}
        if method == "login" and isinstance(result, dict) and result.get("ok"):
            extra["Set-Cookie"] = ("wb_session=%s; Path=/; HttpOnly; SameSite=Lax; Max-Age=%d"
                                  % (result["token"], int(result["expires"] - time.time())))
        self._json(result, 200, extra)

    def _serve_static(self, path):
        """只服务界面静态资源（assets / assets-cut / favicon），其他一切拒绝。
        目录白名单 + 拼接校验双重防护，不会碰到 users.db / outputs / server_config。"""
        fname = path.lstrip("/")
        if ".." in fname or "\\" in fname or not fname:
            self._json({"ok": False, "error": "文件名不对"}, 400)
            return
        full = os.path.abspath(os.path.join(BASE_DIR, fname))
        root = os.path.abspath(BASE_DIR)
        if not full.startswith(root + os.sep):
            self._json({"ok": False, "error": "文件名不对"}, 400)
            return
        if not os.path.isfile(full):
            self._json({"ok": False, "error": "Not Found"}, 404)
            return
        try:
            with open(full, "rb") as f:
                raw = f.read()
        except Exception as e:
            self._json({"ok": False, "error": "读不到文件：%s" % e}, 500)
            return
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(raw)))
        self._cors()
        self.end_headers()
        try:
            self.wfile.write(raw)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _serve_audio(self, path, q):
        tok = self._token(q)
        user = auth(tok)
        if not user:
            self._json({"ok": False, "error": "请先登录", "code": "AUTH"}, 401)
            return
        parts = path.split("/")           # ['', 'audio', '<uid>', '<file>']
        if len(parts) < 4 or not re.fullmatch(r"\d+", parts[2]):
            self._json({"ok": False, "error": "路径不对"}, 400)
            return
        uid = int(parts[2])
        fname = "/".join(parts[3:])
        if uid != user["id"] and user["role"] != "admin":
            self._json({"ok": False, "error": "不能访问别人的音频"}, 403)
            return
        if not fname or ".." in fname or "\\" in fname:
            self._json({"ok": False, "error": "文件名不对"}, 400)
            return
        full = os.path.join(user_output_dir(uid), fname)
        if not os.path.isfile(full):
            self._json({"ok": False, "error": "文件不存在"}, 404)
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
                    self._cors(); self.end_headers()
                    return
                status = 206
        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", mimetypes.guess_type(full)[0] or "audio/mpeg")
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        if status == 206:
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
        self._cors()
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


def main():
    init_server_config()
    init_db()
    ensure_admin()
    os.makedirs(OUTPUT_ROOT, exist_ok=True)
    cfg = load_server_config()
    # 端口可用环境变量临时覆盖（一台机器跑多个实例 / 端口被别的程序占了）
    port = int(os.environ.get("WB_TTS_PORT") or cfg.get("port") or 8766)
    srv = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    srv.daemon_threads = True
    print("=" * 62)
    print("  ElevenLabs v4 工作台 · 中心服务已启动")
    print("  本机访问：http://127.0.0.1:%d/" % port)
    print("  局域网   ：http://<本机IP>:%d/" % port)
    print("  兼职端   ：把上面这个地址（或穿透/域名给的 https 地址）填给客户端")
    print("  管理员   ：同目录「管理员初始密码.txt」")
    print("  两个 API Key 只在 server_config.json 里，不会发给任何客户端")
    print("  按 Ctrl+C 停止")
    print("=" * 62)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
