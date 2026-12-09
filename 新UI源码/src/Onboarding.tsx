import { useEffect, useState } from "react";
import {
  SHOT_PASTE,
  SHOT_PASTE_BLANK,
  SHOT_MARK,
  SHOT_DISCOVER,
  SHOT_CONFIRM,
  type OnbShot,
} from "./onbShots";

/** 改这个版本号 = 所有已看过的用户会再看一次新引导 */
export const ONBOARD_VERSION = "speaker-v4";
export const ONBOARD_KEY = `wb_onboard_${ONBOARD_VERSION}`;

export const hasSeenOnboarding = () => {
  try {
    return window.localStorage.getItem(ONBOARD_KEY) === "done";
  } catch {
    return true;
  }
};
export const markOnboardingSeen = () => {
  try {
    window.localStorage.setItem(ONBOARD_KEY, "done");
  } catch {
    /* 隐私模式下忽略 */
  }
};

/** 「稍后再说」只记本次浏览器会话：不打扰当前这次，关掉浏览器后下次还会提醒 */
export const ONBOARD_LATER_KEY = `wb_onboard_${ONBOARD_VERSION}_later`;
export const hasDeferredOnboarding = () => {
  try {
    return window.sessionStorage.getItem(ONBOARD_LATER_KEY) === "1";
  } catch {
    return false;
  }
};
export const markOnboardingDeferred = () => {
  try {
    window.sessionStorage.setItem(ONBOARD_LATER_KEY, "1");
  } catch {
    /* 隐私模式下忽略 */
  }
};

/** 演示前先给一层轻量提醒，别让全屏演示一登录就糊脸上 */
export function UpdateNotice({ onStart, onLater }: { onStart: () => void; onLater: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onLater();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onLater]);

  return (
    <aside className="upd-card" role="dialog" aria-label="新功能上线提醒">
      <div className="upd-top">
        <span className="onb-badge">
          <i />
          本次更新 · 新功能
        </span>
        <button className="onb-x" onClick={onLater} aria-label="关闭">
          ×
        </button>
      </div>
      <h3>说话人识别上线了</h3>
      <p>贴进原文，AI 会按引号切分、认出每句话是谁说的；剧本里没建过的角色，可以就地创建并绑定音色。</p>
      <div className="upd-steps">
        <span>切分</span><i>→</i><span>AI 认人</span><i>→</i><span>补新角色</span><i>→</i><span>写回编辑器</span>
      </div>
      <div className="upd-actions">
        <button className="onb-ghost" onClick={onLater}>
          稍后再说
        </button>
        <button className="onb-primary" onClick={onStart}>
          看 1 分钟演示
        </button>
      </div>
      <div className="upd-foot">5 步演示 · 也可以随时点右上角「? 新功能演示」</div>
    </aside>
  );
}

type DemoStep = {
  shot: OnbShot;
  spot: string;
  title: string;
  body: string;
  /** 第 1 步：文本框里播放「把文本粘贴进来」的动画 */
  pasteAnim?: boolean;
};

/* 只演示「说话人识别」这一条线，五步讲完。底图全部是正式上线界面的真实截图。 */
const STEPS: DemoStep[] = [
  {
    shot: SHOT_PASTE_BLANK,
    spot: "text",
    title: "把原文贴进来",
    body: "小说原文、台词稿都行。粘贴后按引号自动切成一条条，原文和引号都会保留。",
    pasteAnim: true,
  },
  {
    shot: SHOT_PASTE,
    spot: "split",
    title: "按引号切成对白和旁白",
    body: "真实界面里这一步点「切分并继续」；演示中不用操作，点右下角「下一步」继续看就好。",
  },
  {
    shot: SHOT_MARK,
    spot: "ai",
    title: "勾选后让 AI 认人",
    body: "默认全选。真实界面点「AI 识别」，AI 按上下文把每句话分给对应角色，拿不准的会标成待确认。",
  },
  {
    shot: SHOT_DISCOVER,
    spot: "panel",
    title: "没建过的角色，一键添加",
    body: "AI 发现剧本里没有的角色，会列在右侧「发现新角色」。点「创建并选音色」就能建好并绑定音色，不用跳出去。",
  },
  {
    shot: SHOT_CONFIRM,
    spot: "apply",
    title: "确认写回",
    body: "确认页看一遍分配结果，点「导入到编辑器」（或「插入到光标处」），角色标签就写进编辑器，直接能生成语音。",
  },
];

/* 和真实界面底图里的示例原文一致（40 字符），第 1→2 步不会跳文本 */
const PASTE_LINES = [
  '"Watch out!" she shouted.',
  "\"It's coming!\"",
];

function DemoShot({ step }: { step: DemoStep }) {
  const spot = step.shot.spots[step.spot];
  const [sx, sy, sw, sh] = spot ?? [0, 0, 0, 0];
  return (
    <div className="od-window">
      <div className="onb-shot">
        <img src={step.shot.src} alt="识别说话人界面" draggable={false} />
        {spot && (
          <div
            className="onb-hot"
            style={{ left: `${sx}%`, top: `${sy}%`, width: `${sw}%`, height: `${sh}%` }}
          />
        )}
        {step.pasteAnim && spot && (
          <div
            className="onb-paste-layer"
            style={{ left: `${sx}%`, top: `${sy}%`, width: `${sw}%`, height: `${sh}%` }}
            aria-hidden="true"
          >
            {PASTE_LINES.map((line, i) => (
              <p className="onb-paste-line" key={line} style={{ animationDelay: `${0.08 + i * 0.14}s` }}>
                {line}
                {i === PASTE_LINES.length - 1 && <i className="onb-paste-caret" />}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function Onboarding({ onFinish }: { onFinish: () => void }) {
  const [step, setStep] = useState(0);
  const current = STEPS[step];
  const last = step === STEPS.length - 1;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onFinish();
      if (event.key === "ArrowRight") setStep((s) => Math.min(STEPS.length - 1, s + 1));
      if (event.key === "ArrowLeft") setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onFinish]);

  const next = () => (last ? onFinish() : setStep((s) => s + 1));

  return (
    <div className="onb-stage" role="dialog" aria-modal="true" aria-label="新功能演示">
      <div className="onb-stage-inner">
        <div className="onb-stage-head">
          <span className="onb-badge">
            <i />
            新功能 · 说话人识别
          </span>
          <button className="onb-x" onClick={onFinish} aria-label="关闭">
            ×
          </button>
        </div>

        <DemoShot key={step} step={current} />

        <div className="onb-tip">
          <div className="onb-tip-left">
            <div className="onb-tip-top">
              <span className="onb-step-dots">
                {STEPS.map((s, i) => (
                  <i key={s.title} className={i === step ? "on" : i < step ? "done" : ""} />
                ))}
              </span>
              <span className="onb-step-count">
                {step + 1} / {STEPS.length}
              </span>
            </div>
            <h4>{current.title}</h4>
            <p>{current.body}</p>
          </div>
          <div className="onb-tip-actions">
            <button className="onb-ghost" onClick={onFinish}>
              跳过
            </button>
            {step > 0 && (
              <button className="onb-nav" onClick={() => setStep((s) => s - 1)} aria-label="上一步">
                ‹
              </button>
            )}
            <button className="onb-primary" onClick={next}>
              {last ? "知道了" : "下一步"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
