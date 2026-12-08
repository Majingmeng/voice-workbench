// 与旧工作台 app.py / server.py 的接口桥接层。
// - 本地版：pywebview 注入 window.pywebview.api，直接调 Api 类方法
// - 云端版：POST /api/<method> {args:[...]}，Authorization: Bearer <token>
// - 预览版：浏览器直接打开构建产物、无 pywebview 也无同源服务时，明确报错
//
// 接口名与旧 index.html 的 call('xxx') 完全一致，后端无需改动。

export type Mode = "local" | "http" | "preview";

declare global {
  interface Window {
    pywebview?: { api?: Record<string, (...args: any[]) => any> };
  }
}

const TOKEN_KEY = "wb_tts_token";
let token = "";
try {
  token = localStorage.getItem(TOKEN_KEY) || "";
} catch {
  /* localStorage 不可用时退化为内存态 */
}

// —— 半本地壳支持（大萌 2026-11-22 方案A）——
// 界面从 exe 内嵌的本地静态服务加载（毫秒级），业务请求打到 ?api= 指定的云端地址。
// 线上版/本地完整版 URL 没有这个参数，API_BASE 为空串 → 一切行为与原来完全一致。
const QUERY_API = (() => {
  try {
    return (new URLSearchParams(location.search).get("api") || "").trim();
  } catch {
    return "";
  }
})();
export const API_BASE = ((window as any).__WB_API_BASE__ || QUERY_API).replace(
  /\/+$/,
  "",
);

// 本地桌面版为了加载 ES module，必须用 http://127.0.0.1:<port>/ 打开页面；
// 由 app_shell.py 在返回 index.html 时注入 __WB_TTS_LOCAL__ 标记，
// 与云端中心服务（同样是 http，但无此标记）区分开。
// 不能只用 location.protocol 判断，否则本地版会被误判成云端、弹登录页并且所有接口走错。
export const isLocalApp =
  !API_BASE &&
  (!!(window as any).__WB_TTS_LOCAL__ || !!window.pywebview?.api);

// 带 ?api= 的半本地壳也视为 http 模式：界面本地加载，接口走云端
export const isHttp =
  !!API_BASE ||
  ((location.protocol === "http:" || location.protocol === "https:") && !isLocalApp);

export function getToken() {
  return token;
}

export function setToken(next: string) {
  token = next || "";
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

export function mode(): Mode {
  if (API_BASE) return "http";
  if (isLocalApp) return "local";
  if (isHttp) return "http";
  return "preview";
}

// 半本地壳（exe）：界面本地加载，业务请求带 ?api= 走云端。
// 虽然后端是同一套账号，但角色这类个人数据要落在各台机器本地，不写云端。
export function isDesktopShell() {
  return !!window.pywebview?.api;
}

// pywebview 的 js_api 分两步注入：先造空壳 api 对象，函数列表稍后才挂上。
// 所以必须等到「目标方法真的存在」才算就绪，只看 pywebviewready 事件或 api 对象会撞上空壳窗口期。
async function ensureLocalApi(method: string, timeoutMs = 8000): Promise<boolean> {
  const ready = () => {
    const api: any = (window as any).pywebview?.api;
    return !!api && typeof api[method] === "function";
  };
  if (ready()) return true;
  let timer: any = null;
  let deadline: any = null;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (timer) clearInterval(timer);
      if (deadline) clearTimeout(deadline);
      resolve();
    };
    window.addEventListener(
      "pywebviewready",
      () => {
        if (ready()) finish();
      },
      { once: true },
    );
    timer = setInterval(() => {
      if (ready()) finish();
    }, 50);
    deadline = setTimeout(finish, timeoutMs);
  });
  return ready();
}

let authLostHandler: (() => void) | null = null;
export function onAuthLost(fn: () => void) {
  authLostHandler = fn;
}

export type Result = {
  ok: boolean;
  error?: string;
  code?: string;
  [key: string]: any;
};

export async function call<T extends Result = Result>(
  method: string,
  ...args: any[]
): Promise<T> {
  const m = mode();
  if (m === "http") {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers.Authorization = "Bearer " + token;
      const resp = await fetch(API_BASE + "/api/" + encodeURIComponent(method), {
        method: "POST",
        headers,
        body: JSON.stringify({ args }),
        // 鉴权靠 Bearer 头，不依赖 cookie；跨域时明确不带凭证，服务器端 CORS 已放开
        credentials: API_BASE ? "omit" : "same-origin",
      });
      const raw = await resp.text();
      let r: any;
      try {
        r = JSON.parse(raw);
      } catch {
        const brief = raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        r = {
          ok: false,
          error:
            `服务器返回异常（HTTP ${resp.status}）` +
            (brief ? "，它回的内容是：" + brief.slice(0, 140) : ""),
        };
      }
      if (r?.code === "AUTH") {
        setToken("");
        authLostHandler?.();
      }
      return r as T;
    } catch (e: any) {
      return { ok: false, error: "连不上服务器：" + (e?.message || e) } as T;
    }
  }
  if (m === "local") {
    if (!(await ensureLocalApi(method))) {
      return { ok: false, error: "本地后端未就绪，请关掉窗口重新打开工作台" } as T;
    }
    const api = window.pywebview?.api as any;
    if (!api) {
      return { ok: false, error: "预览模式：请双击「启动工作台.bat」打开完整工作台" } as T;
    }
    if (typeof api[method] !== "function") {
      return { ok: false, error: `后端接口 ${method} 不可用，关掉窗口重新打开工作台即可` } as T;
    }
    try {
      return (await api[method](...args)) as T;
    } catch (e: any) {
      return { ok: false, error: String(e?.message || e) } as T;
    }
  }
  return { ok: false, error: "当前是界面预览模式，未连接后端。请用「启动工作台.bat」打开。" } as T;
}

// 音频地址：本地版走 127.0.0.1:<audio_port>；云端版 server.py 已把 url 改写成 /audio/<uid>/<file>
export function audioUrl(
  file: { url?: string; name?: string } | string,
  cfg: any,
): string {
  const p = typeof file === "string" ? file : file?.url || file?.name || "";
  if (!p) return "";
  if (/^https?:\/\//i.test(p)) return p;
  const clean = p.replace(/^\/+/, "");
  if (isHttp) {
    if (clean.startsWith("audio/")) {
      const sep = p.includes("?") ? "&" : "?";
      return (
        API_BASE +
        "/" +
        clean +
        (token ? sep + "t=" + encodeURIComponent(token) : "")
      );
    }
    return API_BASE ? API_BASE + "/" + clean : "/" + clean;
  }
  // 本地版走同源音频路由（app_shell 静态服务转发到输出目录）：
  // 跨端口的 127.0.0.1 请求在系统代理 / WebView2 环境下可能被拦，同源最稳。
  if (mode() === "local") return "/__wb_audio/" + clean;
  const port = cfg?.audio_port;
  return port ? `http://127.0.0.1:${port}/${clean}` : clean;
}

export async function downloadAudio(file: any, cfg: any) {
  const url = audioUrl(file, cfg);
  if (!url) return;
  const name = file?.name || "audio.mp3";
  // 半本地壳：WebView2 内嵌窗口不响应 <a download>（会被静默吞掉），
  // 交给壳的 Python 原生「另存为」对话框下载。
  const wv = (window as any).pywebview;
  if (wv?.api?.save_audio) {
    try {
      const r = await wv.api.save_audio(url, name);
      if (r?.ok) window.dispatchEvent(new CustomEvent("wb-saved", { detail: r.path }));
      return;
    } catch {
      return; // 壳通道异常就到此为止，避免再触发被吞的网页下载
    }
  }
  // 浏览器/云端版：跨域时 <a download> 属性失效（会整窗跳到音频页），
  // 先 fetch 成 blob（服务器 CORS 全放开）转成本地对象再触发下载。
  if (API_BASE) {
    try {
      const resp = await fetch(url, { credentials: "omit" });
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      const blob = await resp.blob();
      const obj = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = obj;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(obj), 10000);
      return;
    } catch {
      // blob 拉取失败时退回旧行为（新开窗口），至少音频还能拿到
      window.open(url, "_blank");
      return;
    }
  }
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** 把 base64 编码的 mp3 存成本地文件（声音设计三候选试听下载用）。
 *  浏览器/云端：Blob + <a download>；半本地壳：优先走 Python 原生另存为。 */
export async function downloadBase64Audio(b64: string, name: string) {
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: "audio/mpeg" });
    const wv = (window as any).pywebview;
    if (wv?.api?.save_audio_bytes) {
      try {
        const arr = Array.from(bytes);
        const r = await wv.api.save_audio_bytes(arr, name);
        if (r?.ok) return { ok: true, path: r.path };
      } catch { /* 落到网页下载 */ }
    }
    const obj = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = obj;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(obj), 10000);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  }
}
