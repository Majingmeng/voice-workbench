import { useEffect, useState } from "react";
import {
  SHOT_PASTE,
  SHOT_PASTE_BLANK,
  SHOT_MARK,
  SHOT_DISCOVER,
  SHOT_CONFIRM,
  SHOT_LANG,
  type OnbShot,
} from "./onbShots";

/* 下拉菜单里的两个指引入口。 */
export type TourVariant = "speaker" | "language";

/* */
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
    /* */
  }
};

/* */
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
    /* */
  }
};

/* */
export function UpdateNotice({ onStart, onLater }: { onStart: () => void; onLater: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onLater();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onLater]);

  return (
    <aside className="upd-card" role="dialog" aria-label="New feature notice">
      <div className="upd-top">
        <span className="onb-badge">
          <i />
          This update · new feature
        </span>
        <button className="onb-x" onClick={onLater} aria-label="Close">
          ×
        </button>
      </div>
      <h3>Speaker recognition is here</h3>
      <p>Paste your text: AI splits it by quotation marks and works out who says each line. Characters not yet in the script can be created and assigned a voice on the spot.</p>
      <div className="upd-steps">
        <span>Split</span><i>→</i><span>AI identify</span><i>→</i><span>Add characters</span><i>→</i><span>Write back</span>
      </div>
      <div className="upd-actions">
        <button className="onb-ghost" onClick={onLater}>
          Later
        </button>
        <button className="onb-primary" onClick={onStart}>
          Watch the 1-minute tour
        </button>
      </div>
      <div className="upd-foot">Reopen anytime via '? Feature Tour' in the top right</div>
    </aside>
  );
}

type DemoStep = {
  shot: OnbShot;
  spot: string;
  title: string;
  body: string;
  /* */
  pasteAnim?: boolean;
};

/* */
const STEPS: DemoStep[] = [
  {
    shot: SHOT_PASTE_BLANK,
    spot: "text",
    title: "Paste your text",
    body: "Novel text or dialogue scripts both work. Pasting splits the text into blocks by quotation marks; both the original text and quotes are kept.",
    pasteAnim: true,
  },
  {
    shot: SHOT_PASTE,
    spot: "split",
    title: "Split into dialogue and narration by quotes",
    body: "In the real UI you click 'Split and continue' here. In this tour you don't need to do anything — just click 'Next' at the bottom right.",
  },
  {
    shot: SHOT_MARK,
    spot: "ai",
    title: "Select blocks to let AI identify speakers",
    body: "All blocks are selected by default. In the real UI, click 'AI Recognize': AI assigns each line to a character using context, and marks uncertain ones as To confirm.",
  },
  {
    shot: SHOT_DISCOVER,
    spot: "panel",
    title: "Add characters you haven't created yet",
    body: "Characters AI finds that aren't in the script are listed on the right under 'New characters found'. Click 'Create and assign voice' to create and bind one without leaving the page.",
  },
  {
    shot: SHOT_CONFIRM,
    spot: "apply",
    title: "Confirm and write back",
    body: "Review the assignments on the confirm page, then click 'Import to editor' (or 'Insert at cursor'). Character tags are written into the editor and you can generate audio right away.",
  },
];

/* 界面语言切换只有一步，和说话人识别共用同一个演示弹窗。 */
const LANG_STEPS: DemoStep[] = [
  {
    shot: SHOT_LANG,
    spot: "lang",
    title: "Switch the interface language",
    body: "The language switch is in the top right, next to your account name. Choose Chinese or English — the whole interface changes instantly, your choice is remembered next time, and the admin pages stay in Chinese.",
  },
];

/* */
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
        <img
          src={step.shot.src}
          alt={step.shot === SHOT_LANG ? "Interface language switch in the top bar" : "Speaker recognition screen"}
          draggable={false}
        />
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

export function Onboarding({
  onFinish,
  variant = "speaker",
}: {
  onFinish: () => void;
  variant?: TourVariant;
}) {
  const steps = variant === "language" ? LANG_STEPS : STEPS;
  const [step, setStep] = useState(0);
  const current = steps[step];
  const last = step === steps.length - 1;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onFinish();
      if (event.key === "ArrowRight") setStep((s) => Math.min(steps.length - 1, s + 1));
      if (event.key === "ArrowLeft") setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onFinish, steps.length]);

  const next = () => (last ? onFinish() : setStep((s) => s + 1));

  return (
    <div className="onb-stage" role="dialog" aria-modal="true" aria-label="Feature Tour">
      <div className="onb-stage-inner">
        <div className="onb-stage-head">
          <span className="onb-badge">
            <i />
            {variant === "language" ? "New feature · Interface language" : "New feature · Speaker recognition"}
          </span>
          <button className="onb-x" onClick={onFinish} aria-label="Close">
            ×
          </button>
        </div>

        <DemoShot key={step} step={current} />

        <div className="onb-tip">
          <div className="onb-tip-left">
            <div className="onb-tip-top">
              <span className="onb-step-dots">
                {steps.map((s, i) => (
                  <i key={s.title} className={i === step ? "on" : i < step ? "done" : ""} />
                ))}
              </span>
              <span className="onb-step-count">
                {step + 1} / {steps.length}
              </span>
            </div>
            <h4>{current.title}</h4>
            <p>{current.body}</p>
          </div>
          <div className="onb-tip-actions">
            <button className="onb-ghost" onClick={onFinish}>
              Skip
            </button>
            {step > 0 && (
              <button className="onb-nav" onClick={() => setStep((s) => s - 1)} aria-label="Previous">
                ‹
              </button>
            )}
            <button className="onb-primary" onClick={next}>
              {last ? "Got it" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
