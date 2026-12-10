//
//
//
//
//
//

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
  /* */
}

//
//
//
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

//
//
//
//
export const isLocalApp =
  !API_BASE &&
  (!!(window as any).__WB_TTS_LOCAL__ || !!window.pywebview?.api);

//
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

//
//
export function isDesktopShell() {
  return !!window.pywebview?.api;
}

//
//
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
        //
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
            `Server returned an error (HTTP ${resp.status})` +
            (brief ? "— response body:" + brief.slice(0, 140) : ""),
        };
      }
      if (r?.code === "AUTH") {
        setToken("");
        authLostHandler?.();
      }
      return r as T;
    } catch (e: any) {
      return { ok: false, error: "Cannot reach server:" + (e?.message || e) } as T;
    }
  }
  if (m === "local") {
    if (!(await ensureLocalApi(method))) {
      return { ok: false, error: "Local backend not ready. Close and reopen the workbench." } as T;
    }
    const api = window.pywebview?.api as any;
    if (!api) {
      return { ok: false, error: "Preview mode: double-click 'Launch Workbench.bat' to open the full workbench." } as T;
    }
    if (typeof api[method] !== "function") {
      return { ok: false, error: `Backend method ${method} is unavailable. Close and reopen the workbench.` } as T;
    }
    try {
      return (await api[method](...args)) as T;
    } catch (e: any) {
      return { ok: false, error: String(e?.message || e) } as T;
    }
  }
  return { ok: false, error: "UI preview mode, no backend connected. Open 'Launch Workbench.bat'." } as T;
}

//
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
  //
  //
  if (mode() === "local") return "/__wb_audio/" + clean;
  const port = cfg?.audio_port;
  return port ? `http://127.0.0.1:${port}/${clean}` : clean;
}

export async function downloadAudio(file: any, cfg: any) {
  const url = audioUrl(file, cfg);
  if (!url) return;
  const name = file?.name || "audio.mp3";
  //
  //
  const wv = (window as any).pywebview;
  if (wv?.api?.save_audio) {
    try {
      const r = await wv.api.save_audio(url, name);
      if (r?.ok) window.dispatchEvent(new CustomEvent("wb-saved", { detail: r.path }));
      return;
    } catch {
      return; // Shell channel error; stop here to avoid a swallowed web download
    }
  }
  //
  //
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
      //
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

/*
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
      } catch { /* fall back to web download */ }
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
