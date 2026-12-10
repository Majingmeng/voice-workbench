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

//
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

//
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
  if (!value) throw new Error("useRuntime must be used within RuntimeProvider");
  return value;
}

function voiceMeta(v: Voice) {
  const first = v.description || v.labels?.description || v.category || "Voice";
  const second = v.labels?.accent || v.labels?.age || v.category || "Default";
  return `${first} · ${second}`;
}

function rolesFromConfig(speakers: any[], voices: Voice[]): RoleConfig[] {
  if (!speakers?.length) return FALLBACK_ROLES.map((r) => ({ ...r }));
  return speakers.map((s) => {
    const v = voices.find((x) => x.voice_id === s.voice_id);
    return {
      id: newRoleId(),
      name: s.name || "Character",
      voice: v ? `${v.name} · ${v.labels?.accent || v.category || "Default"}` : s.voice_id || "Not set",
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
  //
  const rolesHydratedRef = useRef(false);
  const rolesSaveTimerRef = useRef<number | null>(null);
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [script, setScript] = useState("");
  const [params, setParams] = useState<Params>(DEFAULT_PARAMS);
  const [result, setResult] = useState<any>(null);
  const [notice, setNotice] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastIdRef = useRef(1);
  //
  const toastByTextRef = useRef<Map<string, { id: number; timer: number }>>(new Map());
  const [busy, setBusy] = useState(false);
  const [aiTagMode, setAiTagMode] = useState<"ai" | "local">("ai");

  const preview = mode() === "preview";

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((t) => t.id !== id));
    //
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
        : /fail|error|could not|nothing to|unable|invalid/i.test(message)
          ? "error"
          : /success|done|ready|imported|saved|written|exported|applied|downloaded|connected/i.test(message)
            ? "success"
            : "info";
      const index = toastByTextRef.current;
      const existing = index.get(message);
      if (existing) {
        //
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

  //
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

  //
  const roles = useMemo<RoleConfig[]>(
    () =>
      rolesState.map((role) => ({
        ...role,
        //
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

  /*
     *
     所以这里直接 call("save_config")，不复用 saveConfig。 */
  const persistRoles = useCallback(
    async (list: RoleConfig[]) => {
      if (!isHttp || !loggedIn) return;
      //
      //
      if (isDesktopShell()) {
        try {
          window.localStorage.setItem(localRolesKey(user?.username), JSON.stringify(list));
        } catch {
          notify("Could not save characters: local storage unavailable");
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
      if (!r?.ok) notify(r?.error || "Characters could not be auto-saved; changes may be lost on refresh");
    },
    [isHttp, loggedIn, voices, notify, user],
  );

  //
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
    else notify(r?.error || "Could not load voice list");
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
      notify(r?.error || "Could not load settings");
      setReady(true);
      return;
    }
    setCfg(r);
    setLoggedIn(true);
    setUser(r.user || null);
    setIsAdmin(!!r.is_admin);
    setCanCreateVoice(!isHttp || !!r.can_create_voice); // Local desktop build is treated as owner
    //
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
    //
    //
    let restoredRoles: RoleConfig[] | null = null;
    if (isDesktopShell()) {
      try {
        const raw = window.localStorage.getItem(localRolesKey(r.user?.username));
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) restoredRoles = parsed;
        }
      } catch {
        /* */
      }
    }
    setRolesState(restoredRoles ?? rolesFromConfig(r.speakers || [], vs));
    //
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
    //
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
        notify("Settings saved and applied to this workbench");
      } else notify(r?.error || "Could not save");
      return r;
    },
    [isAdmin, notify],
  );

  const generate = useCallback(
    async (extra: any = {}) => {
      const text = (extra.text ?? script ?? "").trim();
      if (!text) {
        notify("Text is empty. Write some dialogue first.");
        return { ok: false, error: "Text is empty" };
      }
      //
      const withVoice = speakers.filter((s) => s.name && s.voice_id);
      if (!withVoice.length) {
        notify("Generate characters and assign voices first");
        return { ok: false, error: "No characters configured" };
      }
      const hasSpeakerMark = /(^|\n)\s*[^\n:：]{1,20}\s*[:：]/m.test(text);
      if (!hasSpeakerMark) {
        notify("No character tag detected. Insert a character at line start (or type 'Name:') before generating.");
        return { ok: false, error: "Missing character tag" };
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
        notify(`Generation complete · ${(r.files || []).length} files · Elapsed ${r.elapsed}s`);
      } else notify(r?.error || "Generation failed");
      return r;
    },
    [script, params, speakers, selectedVoiceId, voices, aiTagMode, notify, refreshHistory, refreshQuota],
  );

  const enhance = useCallback(
    async (p: any = {}) => {
      const text = (p.text ?? script ?? "").trim();
      if (!text) return { ok: false, error: "Text is empty" };
      const r = await call("enhance_text", {
        text,
        mode: p.mode ?? aiTagMode,
        speakers: speakers.filter((s) => s.name && s.voice_id),
      });
      if (!r?.ok) notify(r?.error || "Text enhancement failed");
      return r;
    },
    [script, aiTagMode, speakers, notify],
  );

  const changePassword = useCallback(async (p: any) => call("change_own_password", p), []);

  const urlOf = useCallback((f: any) => audioUrl(f, cfg), [cfg]);
  //
  //
  const download = useCallback(
    async (f: any) => {
      if (mode() === "local") {
        const name = typeof f === "string" ? f : f?.name || f?.url || "";
        const r = await call("download_file", { name });
        if (r?.ok) notify("Saved to " + r.path);
        else if (r?.error && !/cancel/i.test(r.error)) notify(r.error || "Download failed");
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
