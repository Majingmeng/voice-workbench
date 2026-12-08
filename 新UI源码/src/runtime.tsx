import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  call,
  setToken,
  isHttp,
  mode,
  onAuthLost,
  audioUrl,
  downloadAudio,
  isDesktopShell,
} from "./api";

// 本地 exe 的角色列表按账号名分开存浏览器本地，避免同一账号线上线下互相覆盖
const localRolesKey = (username?: string) => `wb_tts_roles_${username || "default"}`;

export type Voice = {
  voice_id: string;
  name: string;
  category?: string;
  labels?: Record<string, string>;
  description?: string;
  preview_url?: string;
  voice_verification?: any;
  requires_verification?: boolean;
  is_verified?: boolean;
};
export type VoiceOption = { name: string; meta: string; id: string };
let roleSeq = 0;
const newRoleId = () => `r_${Date.now().toString(36)}_${(roleSeq++).toString(36)}`;

export type RoleConfig = { id: string; name: string; voice: string; used: boolean };
export type HistoryItem = {
  id: string;
  time: string;
  text: string;
  total_chars: number;
  voice_id: string;
  voice_name: string;
  model_id: string;
  output_format: string;
  files: any[];
  merged_file?: any;
  elapsed: number;
  mode?: string;
  speaker_count?: number;
};
export type Params = {
  voice_id: string;
  voice_name: string;
  model_id: string;
  output_format: string;
  voice_settings: {
    stability: number;
    similarity_boost: number;
    style: number;
    use_speaker_boost: boolean;
    speed: number;
  };
  language_code: string;
  apply_text_normalization: string;
  seed: string;
  split_long_text: boolean;
  split_limit: number;
  enhance_mode: "ai" | "local";
  favorites: string[];
  speakers: any[];
};

const DEFAULT_PARAMS: Params = {
  voice_id: "",
  voice_name: "",
  model_id: "eleven_v4",
  output_format: "mp3_44100_128",
  voice_settings: {
    stability: 0.5,
    similarity_boost: 0.75,
    style: 0,
    use_speaker_boost: true,
    speed: 1,
  },
  language_code: "",
  apply_text_normalization: "auto",
  seed: "",
  split_long_text: true,
  split_limit: 9000,
  enhance_mode: "ai",
  favorites: [],
  speakers: [],
};

// 启动时角色列表留空：角色由用户在「+ 新建角色」或「管理角色」里自己建
const FALLBACK_ROLES: RoleConfig[] = [];

type RuntimeValue = {
  ready: boolean;
  preview: boolean;
  isHttp: boolean;
  isAdmin: boolean;
  canCreateVoice: boolean;
  canUseIvc: boolean;
  canUseDesign: boolean;
  loggedIn: boolean;
  cfg: any;
  user: any;
  quota: any;
  voices: Voice[];
  voiceOptions: VoiceOption[];
  history: HistoryItem[];
  roles: RoleConfig[];
  setRoles: (
    next: RoleConfig[] | ((prev: RoleConfig[]) => RoleConfig[]),
  ) => void;
  selectedVoiceId: string;
  setSelectedVoiceId: (v: string) => void;
  script: string;
  setScript: (s: string) => void;
  params: Params;
  setParams: Dispatch<SetStateAction<Params>>;
  result: any;
  setResult: (r: any) => void;
  notice: string;
  toasts: Toast[];
  notify: (s: string, kind?: Toast["kind"]) => void;
  dismissToast: (id: number) => void;
  busy: boolean;
  aiTagMode: "ai" | "local";
  setAiTagMode: Dispatch<SetStateAction<"ai" | "local">>;
  boot: () => Promise<void>;
  login: (username: string, password: string) => Promise<any>;
  logout: () => void;
  refreshVoices: (force?: boolean) => Promise<any>;
  refreshHistory: () => Promise<any>;
  refreshQuota: () => Promise<any>;
  saveConfig: (patch: any) => Promise<any>;
  generate: (extra?: any) => Promise<any>;
  enhance: (p?: any) => Promise<any>;
  changePassword: (p: any) => Promise<any>;
  urlOf: (f: any) => string;
  download: (f: any) => void | Promise<any>;
};

export type Toast = { id: number; kind: "info" | "success" | "error"; text: string };

const Ctx = createContext<RuntimeValue | null>(null);

export function useRuntime() {
  const value = useContext(Ctx);
  if (!value) throw new Error("useRuntime 必须在 RuntimeProvider 内使用");
  return value;
}

function voiceMeta(v: Voice) {
  const first = v.description || v.labels?.description || v.category || "音色";
  const second = v.labels?.accent || v.labels?.age || v.category || "默认";
  return `${first} · ${second}`;
}

function rolesFromConfig(speakers: any[], voices: Voice[]): RoleConfig[] {
  if (!speakers?.length) return FALLBACK_ROLES.map((r) => ({ ...r }));
  return speakers.map((s) => {
    const v = voices.find((x) => x.voice_id === s.voice_id);
    return {
      id: newRoleId(),
      name: s.name || "角色",
      voice: v ? `${v.name} · ${v.labels?.accent || v.category || "默认"}` : s.voice_id || "未设置",
      used: false,
    };
  });
}

export function RuntimeProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [cfg, setCfg] = useState<any>({});
  const [user, setUser] = useState<any>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [canCreateVoice, setCanCreateVoice] = useState(false);
  const [canUseIvc, setCanUseIvc] = useState(false);
  const [canUseDesign, setCanUseDesign] = useState(false);
  const [loggedIn, setLoggedIn] = useState(!isHttp);
  const [quota, setQuota] = useState<any>(null);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [rolesState, setRolesState] = useState<RoleConfig[]>(FALLBACK_ROLES);
  // 角色列表是否已完成「从账号配置恢复」。恢复前绝不回写，否则空列表会把已保存的角色清掉。
  const rolesHydratedRef = useRef(false);
  const rolesSaveTimerRef = useRef<number | null>(null);
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [script, setScript] = useState("");
  const [params, setParams] = useState<Params>(DEFAULT_PARAMS);
  const [result, setResult] = useState<any>(null);
  const [notice, setNotice] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastIdRef = useRef(1);
  // 同一句提示只保留一条，重复触发时重置它的 10s 计时，避免反复触发导致提示一直不消失
  const toastByTextRef = useRef<Map<string, { id: number; timer: number }>>(new Map());
  const [busy, setBusy] = useState(false);
  const [aiTagMode, setAiTagMode] = useState<"ai" | "local">("ai");

  const preview = mode() === "preview";

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((t) => t.id !== id));
    // 同步清掉文本索引，避免旧计时器残留
    toastByTextRef.current.forEach((entry, text) => {
      if (entry.id === id) {
        window.clearTimeout(entry.timer);
        toastByTextRef.current.delete(text);
      }
    });
  }, []);

  const notify = useCallback(
    (message: string, kind?: Toast["kind"]) => {
      setNotice(message);
      if (!message) return;
      const guessed: Toast["kind"] = kind
        ? kind
        : /失败|错误|没有可|无法/.test(message)
          ? "error"
          : /成功|完成|已就绪|已导入|已保存|已写入|已导出|已应用|已下载/.test(message)
            ? "success"
            : "info";
      const index = toastByTextRef.current;
      const existing = index.get(message);
      if (existing) {
        // 同一句还在显示：取消旧计时、从现在重新数 10s，不新增一条
        window.clearTimeout(existing.timer);
      }
      const id = existing?.id ?? toastIdRef.current++;
      if (!existing) {
        setToasts((current) => [...current.slice(-3), { id, kind: guessed, text: message }]);
      }
      const timer = window.setTimeout(() => dismissToast(id), 10000);
      index.set(message, { id, timer });
    },
    [dismissToast],
  );

  const voiceOptions = useMemo<VoiceOption[]>(
    () =>
      voices.map((v) => ({
        name: v.name,
        meta: voiceMeta(v),
        id: v.voice_id,
      })),
    [voices],
  );

  // 角色表里每个角色的音色，按显示名反查回 voice_id，供 generate / enhance 使用
  const speakers = useMemo(
    () =>
      rolesState.map((role) => {
        const v = voices.find(
          (x) => role.voice === x.name || role.voice.startsWith(x.name + " ·"),
        );
        return { name: role.name, voice_id: v?.voice_id || "" };
      }),
    [rolesState, voices],
  );

  // 「已使用」由脚本里是否出现「名字:」实时派生
  const roles = useMemo<RoleConfig[]>(
    () =>
      rolesState.map((role) => ({
        ...role,
        // 已使用 = 脚本里任意位置出现「名字:」（含行中插入的标签），不再要求行首
        used: role.name
          ? new RegExp(`${role.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[:：]`).test(script)
          : false,
      })),
    [rolesState, script],
  );

  const setRoles = useCallback(
    (next: RoleConfig[] | ((prev: RoleConfig[]) => RoleConfig[])) => {
      setRolesState((prev) => (typeof next === "function" ? next(prev) : next));
    },
    [],
  );

  /* 角色列表按账号持久化：后端 users.prefs.speakers 本来就支持，
     但必须走 save_config（个人偏好）；管理员走 admin_save_settings 会写全局设置，
     所以这里直接 call("save_config")，不复用 saveConfig。 */
  const persistRoles = useCallback(
    async (list: RoleConfig[]) => {
      if (!isHttp || !loggedIn) return;
      // 本地 exe（半本地壳）：只写这台机器的浏览器本地存储，不写云端，
      // 这样同一个账号在线上网页和本地 exe 里的角色互不覆盖。
      if (isDesktopShell()) {
        try {
          window.localStorage.setItem(localRolesKey(user?.username), JSON.stringify(list));
        } catch {
          notify("角色保存失败：本地存储不可用");
        }
        return;
      }
      const rows = list
        .filter((r) => r.name?.trim())
        .map((r) => {
          const byName = voices.find(
            (v) => r.voice === v.name || r.voice.startsWith(v.name + " ·"),
          );
          const voiceId = byName?.voice_id
            || voices.find((v) => v.voice_id === r.voice)?.voice_id
            || "";
          return { name: r.name, voice_id: voiceId };
        });
      const r = await call("save_config", { speakers: rows });
      if (!r?.ok) notify(r?.error || "角色自动保存失败，下次刷新可能丢失");
    },
    [isHttp, loggedIn, voices, notify, user],
  );

  // 角色增删改后自动保存；连续操作合并成一步（600ms），恢复完成前不写。
  useEffect(() => {
    if (!rolesHydratedRef.current) return;
    if (rolesSaveTimerRef.current) window.clearTimeout(rolesSaveTimerRef.current);
    rolesSaveTimerRef.current = window.setTimeout(() => {
      void persistRoles(rolesState);
    }, 600);
    return () => {
      if (rolesSaveTimerRef.current) window.clearTimeout(rolesSaveTimerRef.current);
    };
  }, [rolesState, persistRoles]);

  const refreshVoices = useCallback(async (force = false) => {
    const r = await call("list_voices", !!force);
    if (r?.ok) setVoices(r.voices || []);
    else notify(r?.error || "音色列表读取失败");
    return r;
  }, [notify]);

  const refreshHistory = useCallback(async () => {
    const r = await call("list_history");
    if (r?.ok) setHistory(r.items || []);
    return r;
  }, []);

  const refreshQuota = useCallback(async () => {
    const r = isHttp ? await call("quota_status") : await call("check_key");
    if (r?.ok) setQuota(isHttp ? r.quota : r);
    return r;
  }, []);

  const boot = useCallback(async () => {
    if (mode() === "preview") {
      setReady(true);
      return;
    }
    const r = await call("get_config");
    if (isHttp && r?.code === "AUTH") {
      setLoggedIn(false);
      setReady(true);
      return;
    }
    if (!r?.ok && !r?.api_key && !r?.model_id) {
      notify(r?.error || "读取配置失败");
      setReady(true);
      return;
    }
    setCfg(r);
    setLoggedIn(true);
    setUser(r.user || null);
    setIsAdmin(!!r.is_admin);
    setCanCreateVoice(!isHttp || !!r.can_create_voice); // 本地单机版视为拥有者
    // 细粒度权限：本地单机版两项全开；线上按后端下发（后端未下发时回退到总开关）
    setCanUseIvc(!isHttp || (r.can_use_ivc !== undefined ? !!r.can_use_ivc : !!r.can_create_voice));
    setCanUseDesign(!isHttp || (r.can_use_design !== undefined ? !!r.can_use_design : !!r.can_create_voice));
    setQuota(r.quota || null);
    setSelectedVoiceId(r.voice_id || "");
    setAiTagMode(r.enhance_mode === "local" ? "local" : "ai");
    setParams((prev) => ({
      ...prev,
      voice_id: r.voice_id || "",
      voice_name: r.voice_name || "",
      model_id: r.model_id || "eleven_v4",
      output_format: r.output_format || "mp3_44100_128",
      voice_settings: { ...prev.voice_settings, ...(r.voice_settings || {}) },
      language_code: r.language_code || "",
      apply_text_normalization: r.apply_text_normalization || "auto",
      seed: r.seed || "",
      split_long_text: r.split_long_text ?? true,
      split_limit: Number(r.split_limit || 9000),
      favorites: r.favorites || [],
      speakers: r.speakers || [],
    }));
    const vr = await call("list_voices");
    const vs: Voice[] = vr?.ok ? vr.voices || [] : [];
    setVoices(vs);
    // 本地 exe：优先用本机保存的角色；本机没存过才拿云端那份当初始值。
    // 线上网页：始终读这个账号在云端的角色。
    let restoredRoles: RoleConfig[] | null = null;
    if (isDesktopShell()) {
      try {
        const raw = window.localStorage.getItem(localRolesKey(r.user?.username));
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) restoredRoles = parsed;
        }
      } catch {
        /* 本地存储异常时退回云端配置 */
      }
    }
    setRolesState(restoredRoles ?? rolesFromConfig(r.speakers || [], vs));
    // 恢复完成，之后的角色增删改才允许回写
    rolesHydratedRef.current = true;
    await Promise.all([refreshHistory(), refreshQuota()]);
    setReady(true);
  }, [notify, refreshHistory, refreshQuota]);

  const login = useCallback(
    async (username: string, password: string) => {
      const r = await call("login", { username, password });
      if (r?.ok) {
        setToken(r.token);
        setUser(r.user);
        setLoggedIn(true);
        await boot();
      }
      return r;
    },
    [boot],
  );

  const logout = useCallback(() => {
    // 换账号前停掉未落盘的保存，并清空角色，避免把上一个账号的角色写进新账号
    if (rolesSaveTimerRef.current) window.clearTimeout(rolesSaveTimerRef.current);
    rolesHydratedRef.current = false;
    setRolesState([]);
    setToken("");
    setLoggedIn(false);
    setUser(null);
    setIsAdmin(false);
    setCanCreateVoice(false);
    setCanUseIvc(false);
    setCanUseDesign(false);
    setHistory([]);
    setResult(null);
  }, []);

  useEffect(() => {
    onAuthLost(logout);
    void boot();
  }, [boot, logout]);

  const saveConfig = useCallback(
    async (patch: any) => {
      const method = isHttp && isAdmin ? "admin_save_settings" : "save_config";
      const r = await call(method, patch);
      if (r?.ok) {
        setCfg((prev: any) => ({ ...prev, ...patch }));
        notify("设置已保存并应用到当前工作台");
      } else notify(r?.error || "保存失败");
      return r;
    },
    [isAdmin, notify],
  );

  const generate = useCallback(
    async (extra: any = {}) => {
      const text = (extra.text ?? script ?? "").trim();
      if (!text) {
        notify("文本是空的，先写点台词再生成");
        return { ok: false, error: "文本是空的" };
      }
      // 多角色工作台：单人模式已下线，没配角色或文本没带角色标签一律拦截提醒
      const withVoice = speakers.filter((s) => s.name && s.voice_id);
      if (!withVoice.length) {
        notify("先生成角色并分配音色，再生成");
        return { ok: false, error: "未配置角色" };
      }
      const hasSpeakerMark = /(^|\n)\s*[^\n:：]{1,20}\s*[:：]/m.test(text);
      if (!hasSpeakerMark) {
        notify("没检测到角色标签：在句首插角色（或打「角色名:」），再生成");
        return { ok: false, error: "缺少角色标签" };
      }
      const isDialogue = true;
      const payload: any = {
        ...params,
        ...extra,
        text,
        voice_id: selectedVoiceId || params.voice_id,
        voice_name:
          voices.find((v) => v.voice_id === (selectedVoiceId || params.voice_id))?.name ||
          params.voice_name,
        enhance_mode: aiTagMode,
        speakers: withVoice,
        mode: isDialogue ? "dialogue" : "single",
      };
      if (!isDialogue) delete payload.speakers;
      setBusy(true);
      let r: any;
      try {
        r = await call("generate", payload);
      } finally {
        setBusy(false);
      }
      if (r?.ok) {
        setResult(r);
        await Promise.all([refreshHistory(), refreshQuota()]);
        notify(`生成完成 · ${(r.files || []).length} 个文件 · 耗时 ${r.elapsed}s`);
      } else notify(r?.error || "生成失败");
      return r;
    },
    [script, params, speakers, selectedVoiceId, voices, aiTagMode, notify, refreshHistory, refreshQuota],
  );

  const enhance = useCallback(
    async (p: any = {}) => {
      const text = (p.text ?? script ?? "").trim();
      if (!text) return { ok: false, error: "文本是空的" };
      const r = await call("enhance_text", {
        text,
        mode: p.mode ?? aiTagMode,
        speakers: speakers.filter((s) => s.name && s.voice_id),
      });
      if (!r?.ok) notify(r?.error || "文本增强失败");
      return r;
    },
    [script, aiTagMode, speakers, notify],
  );

  const changePassword = useCallback(async (p: any) => call("change_own_password", p), []);

  const urlOf = useCallback((f: any) => audioUrl(f, cfg), [cfg]);
  // 本地桌面版：WebView2 不响应 <a download>，改走 Python 原生「另存为」对话框；
  // 云端/浏览器版保留 <a download> 行为。
  const download = useCallback(
    async (f: any) => {
      if (mode() === "local") {
        const name = typeof f === "string" ? f : f?.name || f?.url || "";
        const r = await call("download_file", { name });
        if (r?.ok) notify("已保存到 " + r.path);
        else if (r?.error && !/取消/.test(r.error)) notify(r.error || "下载失败");
        return r;
      }
      downloadAudio(f, cfg);
    },
    [cfg, notify],
  );

  const value = useMemo<RuntimeValue>(
    () => ({
      ready, preview, isHttp, isAdmin, canCreateVoice, canUseIvc, canUseDesign, loggedIn, cfg, user, quota,
      voices, voiceOptions, history, roles, setRoles,
      selectedVoiceId, setSelectedVoiceId, script, setScript,
      params, setParams, result, setResult, notice, toasts, notify, dismissToast, busy,
      aiTagMode, setAiTagMode, boot, login, logout,
      refreshVoices, refreshHistory, refreshQuota, saveConfig,
      generate, enhance, changePassword, urlOf, download,
    }),
    [ready, preview, isAdmin, canCreateVoice, canUseIvc, canUseDesign, loggedIn, cfg, user, quota, voices, voiceOptions,
      history, roles, setRoles, selectedVoiceId, script, params, result, notice, toasts,
      notify, busy, aiTagMode, boot, login, logout, refreshVoices, refreshHistory,
      refreshQuota, saveConfig, generate, enhance, changePassword, urlOf, download],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
