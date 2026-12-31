import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Download,
  Eye,
  EyeOff,
  FileVideo2,
  Link2,
  LockKeyhole,
  RotateCw,
  ScanLine,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { PHASE_LABELS, SWING_LABELS } from "./analysis.js";
import { compareSwings, keyFrameIndices, referenceOverlay } from "./compare.js";
import { createLandmarker, describeFailure, sampleVideo } from "./pipeline.js";
import CorrectionDiagram from "./CorrectionDiagram.jsx";
import SkeletonOverlay from "./SkeletonOverlay.jsx";
import SceneSection from "./SceneSection.jsx";

const SWING_CHOICES = [["auto", "자동"], ["forehand", "포핸드"], ["backhand", "백핸드"], ["serve", "서브"]];
const ICONS = {
  knee: ArrowDown,
  turn: RotateCw,
  elbow: Activity,
  lean: UserRound,
  contact: Target,
  follow: TrendingUp,
  tempo: Timer,
};

// 기준 영상의 자세를 내 프레임 위에 겹쳐 그린다
function ReferenceOverlay({ lines }) {
  if (!lines) return null;
  return (
    <svg className="skeleton" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      {lines.map((line) => (
        <line
          key={line.key}
          x1={line.from[0]} y1={line.from[1]}
          x2={line.to[0]} y2={line.to[1]}
          className="ref-bone"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

function FramePane({ label, data, index, hand, overlay, compact = false }) {
  const sample = data.samples[index];
  return (
    <figure className="compare-pane">
      <figcaption>{compact ? `${label} · ${sample.t.toFixed(2)}초` : label}</figcaption>
      <div className="frame-stage" style={{ aspectRatio: `${data.width} / ${data.height}`, width: "100%" }}>
        <img src={data.frames[index]} alt={`${label} ${sample.t.toFixed(1)}초 프레임`} />
        {sample.landmarks && <SkeletonOverlay landmarks={sample.landmarks} hand={hand} />}
        <ReferenceOverlay lines={overlay} />
        {!compact && <span className="frame-time">{sample.t.toFixed(2)}초</span>}
      </div>
    </figure>
  );
}

const MAX_PICKS = 3;
const MAX_CAPTURE_SIDE = 640;

// 영상의 현재 화면을 이미지로 담는다 (AI 시각 분석 전송용으로 긴 변 640px로 줄임)
function captureFrame(video) {
  const scale = Math.min(1, MAX_CAPTURE_SIDE / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  return { t: video.currentTime, url: canvas.toDataURL("image/jpeg", 0.8) };
}

// 분석된 장면 목록에서 눌러 고르기 (영상을 멈추고 찾는 것보다 쉬운 방법)
function FrameStrip({ label, data, picks, onToggle }) {
  const pickedIndexes = new Set(picks.filter((p) => p.index !== undefined).map((p) => p.index));
  return (
    <div className="strip-row">
      <span className="strip-label">{label} <em>({picks.length}/{MAX_PICKS})</em></span>
      <div className="strip">
        {data.frames.map((frame, index) => (
          <button
            key={index}
            type="button"
            className={pickedIndexes.has(index) ? "picked" : ""}
            onClick={() => onToggle(index)}
            aria-pressed={pickedIndexes.has(index)}
            aria-label={`${data.samples[index].t.toFixed(2)}초 장면 ${pickedIndexes.has(index) ? "빼기" : "담기"}`}
          >
            <img src={frame} alt="" loading="lazy" />
            <span>{data.samples[index].t.toFixed(1)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// AI 시각 분석: 핵심 장면(5~10장) + 직접 고른 장면(영상별 최대 3장)을 AI에 보내 눈으로 본 차이를 듣는다
function VisionPanel({ data, result, picks, onTogglePick, metrics, level, onResult }) {
  const [keyCount, setKeyCount] = useState(6);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");

  const images = useMemo(() => {
    const list = [];
    for (const [side, who] of [["ref", "기준 영상"], ["mine", "내 영상"]]) {
      const d = data[side];
      const phases = result[side].phases;
      for (const index of keyFrameIndices(d, phases, keyCount)) {
        const phase = Object.entries(phases).find(([, v]) => v === index)?.[0];
        list.push({
          label: `${who} · ${phase ? PHASE_LABELS[phase] : "중간 장면"} · ${d.samples[index].t.toFixed(2)}초`,
          dataUrl: d.frames[index],
          thumb: d.frames[index],
          kind: "key",
        });
      }
      for (const pick of picks[side]) {
        list.push({ label: `${who} · 사용자 선택 · ${pick.t.toFixed(2)}초`, dataUrl: pick.url, thumb: pick.url, kind: "pick" });
      }
    }
    return list;
  }, [data, result, picks, keyCount]);

  const run = async () => {
    if (loading || !consent) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/coach/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          swingLabel: SWING_LABELS[result.type],
          level,
          metrics,
          images: images.map(({ label, dataUrl }) => ({ label, dataUrl })),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "AI 시각 분석에 실패했어요.");
      setText(body.text);
      onResult(body.text);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  };

  const approxTokens = Math.round((images.length * 500) / 1000);
  return (
    <div className="vision-card">
      <h3><Eye size={15} /> AI 시각 분석</h3>
      <p className="coach-desc">
        핵심 장면과 직접 고른 장면을 AI가 눈으로 보고, 관절 수치로는 알 수 없는 라켓·그립·발 위치·리듬의 차이를 알려줘요.
      </p>

      <label className="range-row">
        <span>영상별 핵심 장면 <b>{keyCount}장</b> (5~10)</span>
        <input type="range" min={5} max={10} value={keyCount} onChange={(event) => setKeyCount(Number(event.target.value))} />
      </label>

      <details className="strip-details">
        <summary>장면 목록에서 직접 고르기 (기준 {picks.ref.length}/{MAX_PICKS} · 내 영상 {picks.mine.length}/{MAX_PICKS})</summary>
        <p className="settings-note">눌러서 담고, 다시 누르면 뺄 수 있어요. 영상 카드에서 멈춘 장면을 담은 것도 여기에 같이 표시돼요.</p>
        <FrameStrip label="기준 영상" data={data.ref} picks={picks.ref} onToggle={(index) => onTogglePick("ref", index)} />
        <FrameStrip label="내 영상" data={data.mine} picks={picks.mine} onToggle={(index) => onTogglePick("mine", index)} />
      </details>

      <div className="send-preview" aria-label="AI에게 보낼 장면">
        {images.map((image, i) => (
          <figure key={i} className={image.kind}>
            <img src={image.thumb} alt="" />
            <figcaption>{image.label.replace(" · ", "\n").replace(" · ", " ")}</figcaption>
          </figure>
        ))}
      </div>

      <p className="settings-note">
        보낼 이미지 <b>{images.length}장</b> · 약 <b>{approxTokens}천 토큰</b>(추정, 서비스마다 달라요). 이미지는 설정한 AI 서비스로 전송돼요.
      </p>
      <label className="consent">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
        위 장면 이미지(사람의 모습 포함)가 AI 서비스로 전송되는 데 동의해요.
      </label>
      {error && <p className="error-message" role="alert">{error}</p>}
      {text && <p className="coach-text">{text}</p>}
      <button className="primary-button first" onClick={run} disabled={!consent || loading}>
        <Eye size={17} /> {loading ? "AI가 장면을 보는 중…" : text ? "다시 분석하기" : "AI 시각 분석 시작"}
      </button>
    </div>
  );
}

// 항목 카드 안에 보여줄 장면: 해당 동작이 일어나는 프레임을 두 영상에서 꺼내 나란히, 차이가 있으면 수정 그림도
function MetricShots({ data, result, item, showOverlay }) {
  const refIndex = result.ref.phases[item.phase];
  const myIndex = result.mine.phases[item.phase];
  const overlay = useMemo(
    () => (showOverlay ? referenceOverlay(data.ref, refIndex, data.mine, myIndex, result.mirrored) : null),
    [data, result, refIndex, myIndex, showOverlay],
  );
  return (
    <div className="metric-shots">
      <div className="compare-grid">
        <FramePane compact label={`기준 ${PHASE_LABELS[item.phase]}`} data={data.ref} index={refIndex} hand={result.ref.hand} />
        <FramePane compact label={`내 ${PHASE_LABELS[item.phase]}`} data={data.mine} index={myIndex} hand={result.mine.hand} overlay={overlay} />
      </div>
      {!item.close && <CorrectionDiagram data={data} result={result} metric={item} />}
    </div>
  );
}

// 영상 한 개를 고르는 카드 (기준 영상 / 내 영상)
function SourceCard({ step, title, desc, src, videoRef, onFile, onClear, onDuration, duration, children, picks, onCapture, onRemovePick, maxPicks }) {
  const inputRef = useRef(null);
  const stepFrame = (seconds) => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    video.currentTime = Math.min(Math.max(0, video.currentTime + seconds), video.duration || 0);
  };
  // 화면(영상 트랙)을 풀지 못하는 코덱(스마트폰 HEVC 등)이면 안내를 보여준다
  const [codecProblem, setCodecProblem] = useState(false);
  useEffect(() => { setCodecProblem(false); }, [src.url]);
  const checkPlayable = (video) => {
    if (!video.videoWidth || !video.videoHeight) {
      setCodecProblem(true);
      onDuration(0); // 분석 버튼을 막는다
      return;
    }
    setCodecProblem(false);
    onDuration(video.duration);
  };
  return (
    <section className="upload-card" aria-label={title}>
      <div className="section-heading">
        <div className="step-number">{step}</div>
        <div>
          <h2>{title}</h2>
          <p>{desc}</p>
        </div>
      </div>

      {!src.url ? (
        <>
          {children}
          <button className="dropzone" onClick={() => inputRef.current?.click()}>
            <span className="upload-icon"><Upload size={23} /></span>
            <strong>저장된 영상 불러오기</strong>
            <span>갤러리나 파일에서 선택</span>
            <span className="format-hint">MP4 · MOV · 10초 이내 권장</span>
          </button>
          <input
            ref={inputRef}
            className="visually-hidden"
            type="file"
            accept="video/*"
            onChange={(event) => { onFile(event.target.files?.[0]); event.target.value = ""; }}
          />
        </>
      ) : (
        <div className="video-preview">
          <video
            ref={videoRef}
            src={src.url}
            controls
            muted
            playsInline
            onLoadedMetadata={(event) => checkPlayable(event.currentTarget)}
            onError={() => { setCodecProblem(true); onDuration(0); }}
          />
          <div className="video-file">
            <FileVideo2 size={17} />
            <span title={src.name}>{src.name}</span>
            {!src.url.startsWith("blob:") && (
              <a href={`${src.url}?download`} download aria-label="이 기기에 영상 저장" title="이 기기에 저장">
                <Download size={16} />
              </a>
            )}
            <button onClick={onClear} aria-label="영상 바꾸기"><X size={16} /></button>
          </div>
        </div>
      )}
      {src.url && !codecProblem && picks && (
        <div className="pick-box">
          <div className="pick-head">
            <strong>AI 시각 분석에 쓸 장면 직접 담기 ({picks.length}/{maxPicks})</strong>
            <span>영상을 멈춘 뒤 버튼을 누르세요. 화살표로 한 프레임씩 이동할 수 있어요.</span>
          </div>
          <div className="pick-controls">
            <button type="button" onClick={() => stepFrame(-0.05)} aria-label="한 프레임 뒤로"><ChevronLeft size={16} /></button>
            <button type="button" onClick={() => stepFrame(0.05)} aria-label="한 프레임 앞으로"><ChevronRight size={16} /></button>
            <button type="button" className="pick-add" onClick={onCapture} disabled={picks.length >= maxPicks || !duration}>
              <Camera size={15} /> 이 장면 담기
            </button>
          </div>
          {picks.length > 0 && (
            <div className="pick-thumbs">
              {picks.map((pick) => (
                <div key={pick.id} className="pick-thumb">
                  <img src={pick.url} alt={`담은 장면 ${pick.t.toFixed(2)}초`} />
                  <span>{pick.t.toFixed(2)}초</span>
                  <button type="button" onClick={() => onRemovePick(pick.id)} aria-label="담은 장면 빼기"><X size={12} /></button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {src.url && codecProblem && (
        <div className="codec-notice" role="alert">
          <strong>이 영상은 브라우저가 화면을 재생하지 못해요.</strong>
          <p>
            스마트폰 기본 형식(HEVC/H.265)일 가능성이 커요. 폴더의 <b>영상 변환.bat</b> 위로 이 영상 파일을 끌어다 놓으면
            같은 폴더에 <b>원본이름_h264.mp4</b>가 만들어져요. 그 파일을 다시 선택해 주세요.
          </p>
          <p className="codec-sub">(또는 Microsoft Store의 'HEVC 비디오 확장'을 설치하고 브라우저를 다시 시작해도 돼요.)</p>
        </div>
      )}
      {duration > 12 && <p className="hint-message">영상이 길면 프레임 간격이 넓어져 정확도가 떨어져요. 스윙 한 번만 담은 짧은 영상을 추천해요.</p>}
    </section>
  );
}

// 자주 쓰는 서비스 (고르면 형식·주소·모델이 채워지고, 모두 직접 고칠 수 있다)
const PRESETS = [
  { id: "anthropic", label: "Anthropic (Claude)", provider: "anthropic", url: "https://api.anthropic.com/v1/messages", model: "claude-sonnet-5-5" },
  { id: "openai", label: "OpenAI", provider: "openai", url: "https://api.openai.com/v1/chat/completions", model: "" },
  { id: "gemini", label: "Google Gemini (OpenAI 호환)", provider: "openai", url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", model: "" },
  { id: "openrouter", label: "OpenRouter", provider: "openai", url: "https://openrouter.ai/api/v1/chat/completions", model: "" },
  { id: "groq", label: "Groq", provider: "openai", url: "https://api.groq.com/openai/v1/chat/completions", model: "" },
  { id: "ollama", label: "Ollama (내 PC)", provider: "openai", url: "http://localhost:11434/v1/chat/completions", model: "" },
  { id: "lmstudio", label: "LM Studio (내 PC)", provider: "openai", url: "http://localhost:1234/v1/chat/completions", model: "" },
];

// AI 코치가 쓸 LLM API 정보(주소·모델·키) 입력. 키는 서버에만 저장되고 다시 표시되지 않는다.
function CoachSettings({ onChanged }) {
  const [info, setInfo] = useState(null);
  const [provider, setProvider] = useState("anthropic");
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const load = () =>
    fetch("/api/coach/settings")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((s) => {
        setInfo(s);
        setProvider(s.provider);
        setUrl(s.url);
        setModel(s.model);
      })
      .catch(() => setInfo(null));
  useEffect(() => { load(); }, []);

  if (!info) return null;

  const presetId = PRESETS.find((item) => item.url === url && item.provider === provider)?.id ?? "custom";
  const choosePreset = (id) => {
    const preset = PRESETS.find((item) => item.id === id);
    if (!preset) return; // "직접 입력"은 지금 입력한 값을 그대로 둔다
    setProvider(preset.provider);
    setUrl(preset.url);
    setModel(preset.model);
  };

  const save = async (extra = {}) => {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/coach/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, url, model, apiKey, ...extra }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "저장하지 못했어요.");
      setApiKey("");
      setMessage(extra.clearKey ? "키를 삭제했어요." : "저장했어요.");
      await load();
      onChanged?.();
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className="upload-card settings-card">
      <summary><Settings size={16} /> AI 코치 설정 <em>{info.enabled ? "사용 가능" : "설정 필요"}</em></summary>
      {!info.canEdit ? (
        <p className="hint-message">설정은 서버를 실행한 노트북에서만 바꿀 수 있어요.</p>
      ) : (
        <form
          className="settings-form"
          onSubmit={(event) => { event.preventDefault(); save(); }}
        >
          <label>
            자주 쓰는 서비스 (선택하면 아래가 채워져요)
            <select value={presetId} onChange={(event) => choosePreset(event.target.value)}>
              {PRESETS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              <option value="custom">직접 입력</option>
            </select>
          </label>
          <label>
            API 형식
            <select value={provider} onChange={(event) => setProvider(event.target.value)}>
              <option value="openai">OpenAI 호환 (chat/completions) — 대부분의 서비스</option>
              <option value="anthropic">Anthropic (messages)</option>
            </select>
          </label>
          <label>
            API 주소 (URL)
            <input type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://서비스주소/v1/chat/completions" required />
          </label>
          <label>
            모델 이름
            <input value={model} onChange={(event) => setModel(event.target.value)} placeholder="서비스에서 안내하는 모델 이름을 그대로 입력" />
          </label>
          <label>
            API 키
            <input
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={info.hasKey ? `저장됨 (${info.keyHint}) — 바꾸려면 새 키 입력` : "키를 붙여 넣으세요 (로컬 모델은 비워도 돼요)"}
            />
          </label>
          <p className="settings-note">
            키는 이 노트북의 coach-settings.json 에만 저장되고 화면에 다시 표시되지 않아요. 비교 수치와 문구(영상 제외)만 입력한 주소로 전송돼요. 주소를 바꾸면 키를 다시 입력해야 해요.
          </p>
          <div className="settings-actions">
            <button className="primary-button first" type="submit" disabled={saving}>{saving ? "저장 중…" : "저장"}</button>
            {info.hasKey && (
              <button type="button" className="secondary-button" disabled={saving} onClick={() => save({ clearKey: true })}>키 삭제</button>
            )}
          </div>
          {message && <p className="settings-message" role="status">{message}</p>}
        </form>
      )}
    </details>
  );
}

const EMPTY = { url: "", name: "" };

export default function App() {
  const landmarkerRef = useRef(null);
  const refVideoRef = useRef(null);
  const myVideoRef = useRef(null);

  const [refSrc, setRefSrc] = useState(EMPTY);
  const [mySrc, setMySrc] = useState(EMPTY);
  const [refDuration, setRefDuration] = useState(0);
  const [myDuration, setMyDuration] = useState(0);

  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [saved, setSaved] = useState([]);
  const [serverOn, setServerOn] = useState(false);

  const [status, setStatus] = useState("ready");
  const [stage, setStage] = useState("");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  const [data, setData] = useState(null); // { ref, mine }
  const [swingChoice, setSwingChoice] = useState("auto");
  const [phase, setPhase] = useState("impact");
  const [showOverlay, setShowOverlay] = useState(true);

  // AI 코치 총평 (노트북 서버의 /api/coach 사용)
  const [coachEnabled, setCoachEnabled] = useState(false);
  const [coachLevel, setCoachLevel] = useState("intermediate");
  const [coachText, setCoachText] = useState("");
  const [coachError, setCoachError] = useState("");
  const [coachLoading, setCoachLoading] = useState(false);
  const [chat, setChat] = useState([]); // { role: "user" | "assistant", content }
  const [picks, setPicks] = useState({ ref: [], mine: [] }); // 직접 담은 장면 { id, t, url, index? }
  const [visionText, setVisionText] = useState("");
  const [runId, setRunId] = useState(0); // 새 비교 결과마다 증가
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState("");

  const result = useMemo(
    () => (data ? compareSwings(data.ref, data.mine, swingChoice) : null),
    [data, swingChoice],
  );
  const ok = result && !result.error;

  // 노트북 서버(유튜브 다운로드)에 연결된 경우에만 주소 입력을 보여준다
  const refreshSaved = () =>
    fetch("/api/videos")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((list) => { if (Array.isArray(list)) { setSaved(list); setServerOn(true); } })
      .catch(() => setServerOn(false));
  useEffect(() => { refreshSaved(); }, []);
  const refreshCoachStatus = () =>
    fetch("/api/coach/status")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((s) => setCoachEnabled(Boolean(s.enabled)))
      .catch(() => setCoachEnabled(false));
  useEffect(() => { refreshCoachStatus(); }, []);
  // 비교 결과가 바뀌면 이전 총평은 지운다
  useEffect(() => { setCoachText(""); setCoachError(""); setChat([]); setChatError(""); setVisionText(""); }, [data, swingChoice]);

  // 영상·이미지는 보내지 않고 비교 수치와 문구만 보낸다
  const coachMetrics = () =>
    result.metrics.map(({ key, title, refText, mineText, close, advice }) => ({
      key, title, refText, mineText, close, advice,
    }));

  // AI 코치와 대화
  const sendChat = async (text) => {
    const question = text.trim();
    if (!ok || !question || chatLoading) return;
    const next = [...chat, { role: "user", content: question }];
    setChat(next);
    setChatInput("");
    setChatLoading(true);
    setChatError("");
    try {
      const response = await fetch("/api/coach/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          swingLabel: SWING_LABELS[result.type],
          level: coachLevel,
          metrics: coachMetrics(),
          summary: [coachText, visionText && `[AI 시각 분석]\n${visionText}`].filter(Boolean).join("\n\n"),
          messages: next,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "AI 코치 호출에 실패했어요.");
      setChat([...next, { role: "assistant", content: body.text }]);
    } catch (failure) {
      setChatError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setChatLoading(false);
    }
  };

  const askCoach = async () => {
    if (!ok || coachLoading) return;
    setCoachLoading(true);
    setCoachError("");
    try {
      const response = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          swingLabel: SWING_LABELS[result.type],
          level: coachLevel,
          // 영상·이미지는 보내지 않고 비교 수치와 문구만 보낸다
          metrics: coachMetrics(),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "AI 코치 호출에 실패했어요.");
      setCoachText(body.text);
    } catch (coachFailure) {
      setCoachError(coachFailure instanceof Error ? coachFailure.message : String(coachFailure));
    } finally {
      setCoachLoading(false);
    }
  };

  // 파일 선택으로 만든 임시 주소는 바뀔 때 해제
  useEffect(() => () => { if (refSrc.url.startsWith("blob:")) URL.revokeObjectURL(refSrc.url); }, [refSrc.url]);
  useEffect(() => () => { if (mySrc.url.startsWith("blob:")) URL.revokeObjectURL(mySrc.url); }, [mySrc.url]);
  useEffect(() => () => landmarkerRef.current?.close(), []);

  const clearResult = () => {
    setData(null);
    setError("");
    setStatus("ready");
    setProgress(0);
  };

  const sideVideo = (side) => (side === "ref" ? refVideoRef.current : myVideoRef.current);
  const capturePick = (side) => {
    const video = sideVideo(side);
    if (!video || !video.videoWidth || picks[side].length >= MAX_PICKS) return;
    video.pause();
    const shot = captureFrame(video);
    setPicks((p) => ({ ...p, [side]: [...p[side], { id: `c${Date.now()}`, ...shot }] }));
  };
  const removePick = (side, id) => setPicks((p) => ({ ...p, [side]: p[side].filter((x) => x.id !== id) }));
  // 분석된 장면 목록에서 담기/빼기 (이미 담았으면 뺀다)
  const togglePick = (side, index) => {
    const d = data?.[side];
    if (!d) return;
    setPicks((p) => {
      const exists = p[side].find((x) => x.index === index);
      if (exists) return { ...p, [side]: p[side].filter((x) => x !== exists) };
      if (p[side].length >= MAX_PICKS) return p;
      return { ...p, [side]: [...p[side], { id: `s${index}`, t: d.samples[index].t, url: d.frames[index], index }] };
    });
  };

  const pickFile = (side) => (file) => {
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setError("동영상 파일을 선택해 주세요.");
      return;
    }
    const src = { url: URL.createObjectURL(file), name: file.name };
    if (side === "ref") { setRefSrc(src); setRefDuration(0); } else { setMySrc(src); setMyDuration(0); }
    setPicks((p) => ({ ...p, [side]: [] }));
    clearResult();
  };
  const clearSide = (side) => () => {
    if (side === "ref") { setRefSrc(EMPTY); setRefDuration(0); } else { setMySrc(EMPTY); setMyDuration(0); }
    setPicks((p) => ({ ...p, [side]: [] }));
    clearResult();
  };

  const openSaved = (file) => {
    setRefSrc({ url: `/downloads/${encodeURIComponent(file)}`, name: file });
    setRefDuration(0);
    setPicks((p) => ({ ...p, ref: [] }));
    clearResult();
  };

  // 유튜브 주소를 노트북 서버로 보내 영상을 저장한 뒤 기준 영상으로 불러온다
  const downloadYoutube = async (event) => {
    event.preventDefault();
    if (!youtubeUrl.trim() || downloading) return;
    setDownloading(true);
    setError("");
    try {
      const response = await fetch("/api/youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: youtubeUrl }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "다운로드에 실패했어요.");
      setYoutubeUrl("");
      openSaved(body.file);
      refreshSaved();
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : String(downloadError));
    } finally {
      setDownloading(false);
    }
  };

  // 인식기는 한 번만 만들어 재사용한다. IMAGE 모드라 프레임마다 독립적으로 분석하므로
  // 영상이 바뀌어도 이전 영상의 상태가 남지 않는다.
  const getLandmarker = useCallback(async () => {
    landmarkerRef.current ??= await createLandmarker();
    return landmarkerRef.current;
  }, []);
  const analyzeOne = async (video, duration, onProgress) => {
    const landmarker = await getLandmarker();
    return sampleVideo(video, landmarker, { duration, onProgress });
  };

  const analyze = async () => {
    const refVideo = refVideoRef.current;
    const myVideo = myVideoRef.current;
    if (!refVideo || !myVideo || !refDuration || !myDuration) return;
    setStatus("analyzing");
    setError("");
    setProgress(0);
    setData(null);

    let where = "기준 영상";
    try {
      setStage("기준 영상 분석 중");
      const ref = await analyzeOne(refVideo, refDuration, (p) => setProgress(Math.round(p / 2)));
      const refProblem = describeFailure("기준 영상", ref);
      if (refProblem) { setStatus("ready"); setError(refProblem); return; }
      where = "내 영상";
      setStage("내 영상 분석 중");
      const mine = await analyzeOne(myVideo, myDuration, (p) => setProgress(50 + Math.round(p / 2)));
      const myProblem = describeFailure("내 영상", mine);
      if (myProblem) { setStatus("ready"); setError(myProblem); return; }

      const check = compareSwings(ref, mine, "auto");
      if (check.error) {
        setStatus("ready");
        setError(check.error);
        return;
      }
      setSwingChoice("auto");
      setPhase("impact");
      setData({ ref, mine });
      setRunId((n) => n + 1);
      setStatus("complete");
    } catch (analysisError) {
      console.error(analysisError);
      setStatus("ready");
      const detail = analysisError instanceof Error ? analysisError.message : String(analysisError);
      setError(`분석 중 문제가 발생했어요 (${where}): ${detail}`);
    }
  };

  const refIndex = ok ? result.ref.phases[phase] : 0;
  const myIndex = ok ? result.mine.phases[phase] : 0;
  const overlay = useMemo(
    () => (ok && showOverlay
      ? referenceOverlay(data.ref, refIndex, data.mine, myIndex, result.mirrored)
      : null),
    [ok, showOverlay, data, refIndex, myIndex, result],
  );

  const bothReady = refSrc.url && mySrc.url && refDuration && myDuration;

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="폼메이트 홈">
          <span className="brand-mark"><span /></span>
          <span>폼메이트</span>
        </a>
        <button className="icon-button" aria-label="도움말">
          <CircleHelp size={21} />
        </button>
      </header>

      <div className="content">
        <section className="intro">
          <div className="eyebrow"><Sparkles size={14} /> COPY THE PRO'S SWING</div>
          <h1>따라 하고 싶은 스윙과<br /><span>내 스윙을 비교해요.</span></h1>
          <p>유튜브 영상(기준)과 내 영상을 넣으면 자세 차이를 찾아, 어떻게 움직이면 기준에 가까워지는지 알려드릴게요.</p>
        </section>

        <SourceCard
          step="01"
          title="기준 영상 (따라 하고 싶은 스윙)"
          desc="유튜브 영상을 받거나 저장해 둔 영상을 골라요. 스윙 1회, 전신이 보이는 장면이 좋아요."
          src={refSrc}
          videoRef={refVideoRef}
          duration={refDuration}
          onDuration={setRefDuration}
          onFile={pickFile("ref")}
          onClear={clearSide("ref")}
          picks={serverOn ? picks.ref : undefined}
          maxPicks={MAX_PICKS}
          onCapture={() => capturePick("ref")}
          onRemovePick={(id) => removePick("ref", id)}
        >
          {serverOn ? (
            <>
              <form className="youtube-form" onSubmit={downloadYoutube}>
                <label htmlFor="youtube-url"><Link2 size={15} /> 유튜브 영상 주소</label>
                <input
                  id="youtube-url"
                  type="url"
                  inputMode="url"
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={youtubeUrl}
                  onChange={(event) => setYoutubeUrl(event.target.value)}
                  disabled={downloading}
                />
                <button className="primary-button" type="submit" disabled={downloading || !youtubeUrl.trim()}>
                  <Download size={18} /> {downloading ? "내려받는 중… (잠시만요)" : "영상 가져오기"}
                </button>
              </form>
              {saved.length > 0 && (
                <div className="saved-list">
                  <span className="saved-title">이 노트북에 저장된 영상</span>
                  {saved.map((item) => (
                    <div className="saved-row" key={item.file}>
                      <button onClick={() => openSaved(item.file)}>
                        <FileVideo2 size={15} />
                        <span title={item.file}>{item.file}</span>
                        <em>{(item.size / 1048576).toFixed(1)}MB</em>
                      </button>
                      <a href={`/downloads/${encodeURIComponent(item.file)}?download`} download aria-label="이 기기에 저장" title="이 기기에 저장">
                        <Download size={16} />
                      </a>
                    </div>
                  ))}
                </div>
              )}
              <p className="or-divider">또는</p>
            </>
          ) : (
            <p className="hint-message">
              유튜브 주소로 바로 받으려면 노트북에서 <b>npm run dev</b> 로 실행해 접속하세요. 이 화면에서는 저장해 둔 영상 파일을 골라 주세요.
            </p>
          )}
        </SourceCard>

        <SourceCard
          step="02"
          title="내 영상"
          desc="기준 영상과 비슷한 각도(정면·측면)에서, 같은 종류의 스윙을 한 번 담아 주세요."
          src={mySrc}
          videoRef={myVideoRef}
          duration={myDuration}
          onDuration={setMyDuration}
          onFile={pickFile("mine")}
          onClear={clearSide("mine")}
          picks={serverOn ? picks.mine : undefined}
          maxPicks={MAX_PICKS}
          onCapture={() => capturePick("mine")}
          onRemovePick={(id) => removePick("mine", id)}
        />

        <section className="upload-card" aria-label="비교 분석">
          {error && <p className="error-message" role="alert">{error}</p>}
          {status === "analyzing" ? (
            <div className="analysis-progress">
              <div className="progress-copy">
                <span><ScanLine size={17} /> {stage}</span>
                <strong>{progress}%</strong>
              </div>
              <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
              <p>영상은 이 기기 안에서만 분석돼요.</p>
            </div>
          ) : (
            <button className="primary-button first" onClick={analyze} disabled={!bothReady}>
              <ScanLine size={18} /> 두 영상 비교하기
            </button>
          )}
          {!bothReady && status !== "analyzing" && (
            <p className="hint-message">기준 영상과 내 영상을 모두 불러오면 비교할 수 있어요.</p>
          )}
          <div className="privacy-note"><LockKeyhole size={14} /> 내 영상은 서버로 업로드되지 않고, 분석은 이 기기에서 이뤄져요.</div>
        </section>

        {status === "complete" && result?.error && (
          <p className="error-message" role="alert">{result.error}</p>
        )}

        {status === "complete" && ok && (
          <section className="results" aria-live="polite">
            <div className="result-heading">
              <div>
                <div className="eyebrow">COMPARISON REPORT</div>
                <h2>기준 스윙과의 차이</h2>
              </div>
              <span className="success-badge"><Check size={14} /> 비교 완료</span>
            </div>

            <div className="swing-type" role="group" aria-label="스윙 종류">
              {SWING_CHOICES.map(([value, label]) => (
                <button
                  key={value}
                  className={swingChoice === value ? "active" : ""}
                  onClick={() => setSwingChoice(value)}
                >
                  {value === "auto" ? `${label} · ${SWING_LABELS[result.guess.type]}` : label}
                </button>
              ))}
            </div>
            {swingChoice === "auto" && !result.guess.confident && (
              <p className="hint-message">촬영 각도 때문에 스윙 종류가 정확하지 않을 수 있어요. 직접 선택해 주세요.</p>
            )}

            <div className="viewer">
              <div className="compare-grid">
                <FramePane label="기준 영상" data={data.ref} index={refIndex} hand={result.ref.hand} />
                <FramePane label="내 영상" data={data.mine} index={myIndex} hand={result.mine.hand} overlay={overlay} />
              </div>
              <div className="ghost-bar">
                <button className="chip" aria-pressed={showOverlay} onClick={() => setShowOverlay((v) => !v)}>
                  {showOverlay ? <Eye size={14} /> : <EyeOff size={14} />} 기준 자세 겹쳐 보기 {showOverlay ? "끄기" : "켜기"}
                </button>
              </div>
              <div className="ghost-legend">
                <span className="swatch" /> 보라색 선이 기준 영상의 자세예요. 내 몸과 같은 크기·위치로 맞춰 겹쳤어요.
                {result.mirrored ? " (라켓 든 손이 달라 좌우를 뒤집었어요)" : ""}
              </div>
              <div className="phase-tabs">
                {Object.keys(PHASE_LABELS).map((key) => (
                  <button key={key} className={phase === key ? "active" : ""} onClick={() => setPhase(key)}>
                    {PHASE_LABELS[key]}
                  </button>
                ))}
              </div>
            </div>

            <div className="result-summary">
              <div className="summary-icon"><Target size={16} /></div>
              <div>
                <strong>{SWING_LABELS[result.type]} · {result.metrics.length}개 항목 중 {result.closeCount}개가 기준과 비슷해요</strong>
                <span>카드를 누르면 해당 장면으로 이동해요.</span>
              </div>
            </div>

            {result.priorities.length > 0 && (
              <div className="priority-card">
                <h3>가장 먼저 고칠 점</h3>
                <ol>
                  {result.priorities.map((item) => (
                    <li key={item.key}>
                      <strong>{item.title}</strong> {item.advice}
                      <CorrectionDiagram data={data} result={result} metric={item} />
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {serverOn && (
              <VisionPanel
                key={`${runId}-${swingChoice}`}
                data={data}
                result={result}
                picks={picks}
                onTogglePick={togglePick}
                metrics={coachMetrics()}
                level={coachLevel}
                onResult={setVisionText}
              />
            )}

            {serverOn && (
              <SceneSection
                key={`scenes-${runId}-${swingChoice}`}
                picks={picks}
                result={result}
                getLandmarker={getLandmarker}
                metrics={coachMetrics()}
                level={coachLevel}
                onAiResult={(text) => setVisionText((prev) => [prev, `[장면별 상세]\n${text}`].filter(Boolean).join("\n\n"))}
              />
            )}
            {serverOn && (
              <div className="coach-card">
                <h3><Sparkles size={15} /> AI 코치 총평</h3>
                {coachText ? (
                  <p className="coach-text">{coachText}</p>
                ) : (
                  <p className="coach-desc">
                    비교 수치를 바탕으로 원인과 연습 방법을 문장으로 정리해 줘요. 영상은 보내지 않고 수치와 문구만 AI 서비스로 전송돼요.
                  </p>
                )}
                {coachError && <p className="error-message" role="alert">{coachError}</p>}
                {!coachEnabled && !coachText && (
                  <p className="hint-message">사용하려면 화면 맨 아래 <b>AI 코치 설정</b>에서 API 주소·모델·키를 입력해 저장하세요.</p>
                )}
                <div className="swing-type coach-level" role="group" aria-label="내 수준">
                  {[["beginner", "초급"], ["intermediate", "중급"], ["advanced", "상급"]].map(([value, label]) => (
                    <button key={value} className={coachLevel === value ? "active" : ""} onClick={() => setCoachLevel(value)}>
                      {label}
                    </button>
                  ))}
                </div>
                <button className="primary-button first" onClick={askCoach} disabled={!coachEnabled || coachLoading}>
                  <Sparkles size={17} /> {coachLoading ? "코치가 정리하는 중…" : coachText ? "다시 받기" : "AI 코치 총평 받기"}
                </button>

                <div className="chat">
                  <h4>AI 코치에게 물어보기</h4>
                  {chat.length === 0 && (
                    <div className="chat-suggest">
                      {["가장 먼저 뭘 고치면 좋을까요?", "혼자 연습할 수 있는 방법을 알려 주세요", "무릎 굽히는 법을 그림으로 보여 주세요"].map((q) => (
                        <button key={q} disabled={!coachEnabled || chatLoading} onClick={() => sendChat(q)}>{q}</button>
                      ))}
                    </div>
                  )}
                  <div className="chat-log" aria-live="polite">
                    {chat.map((message, index) => {
                      const keys = [...message.content.matchAll(/\[그림:(\w+)\]/g)].map((m) => m[1]);
                      const text = message.content.replace(/\[그림:\w+\]/g, "").trim();
                      const shown = [...new Set(keys)]
                        .map((key) => result.metrics.find((metric) => metric.key === key))
                        .filter(Boolean)
                        .slice(0, 2);
                      return (
                        <div key={index} className={`chat-msg ${message.role}`}>
                          <p>{text}</p>
                          {message.role === "assistant" && shown.map((metric) => (
                            <CorrectionDiagram key={metric.key} data={data} result={result} metric={metric} />
                          ))}
                        </div>
                      );
                    })}
                    {chatLoading && <div className="chat-msg assistant"><p>생각하는 중…</p></div>}
                  </div>
                  {chatError && <p className="error-message" role="alert">{chatError}</p>}
                  <form className="chat-form" onSubmit={(event) => { event.preventDefault(); sendChat(chatInput); }}>
                    <input
                      value={chatInput}
                      onChange={(event) => setChatInput(event.target.value)}
                      placeholder={coachEnabled ? "궁금한 점을 입력하세요" : "AI 코치 설정 후 사용할 수 있어요"}
                      disabled={!coachEnabled || chatLoading}
                    />
                    <button type="submit" disabled={!coachEnabled || chatLoading || !chatInput.trim()}>보내기</button>
                  </form>
                </div>
              </div>
            )}

            <div className="feedback-list">
              {result.metrics.map((item) => {
                const Icon = ICONS[item.key];
                return (
                  <div
                    className={`feedback-card ${phase === item.phase ? "selected" : ""}`}
                    key={item.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => setPhase(item.phase)}
                    onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setPhase(item.phase); } }}
                  >
                    <div className={`feedback-icon ${item.close ? "good" : ""}`}><Icon size={19} /></div>
                    <div className="feedback-main">
                      <div className="feedback-title">
                        <h3>{item.title}</h3>
                        <span className={item.close ? "" : "warn"}>{item.close ? "비슷해요" : "차이 있음"}</span>
                      </div>
                      <div className="compare-values">
                        <span>기준 <b>{item.refText}</b></span>
                        <span>내 영상 <b>{item.mineText}</b></span>
                      </div>
                      <p>{item.advice}</p>
                      {item.note && !item.close && <div className="coach-tip"><Sparkles size={13} /> {item.note}</div>}
                      <MetricShots data={data} result={result} item={item} showOverlay={showOverlay} />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="result-disclaimer">
              자세 추정 기반의 참고용 비교이며, 촬영 각도·가림·슬로모션 여부에 따라 달라질 수 있어요. 전문 코칭이나 의료적 조언을 대신하지 않아요.
            </p>
          </section>
        )}

        {serverOn && <CoachSettings onChanged={refreshCoachStatus} />}

        <section className="tips-card">
          <div className="tips-top">
            <span className="tips-icon"><ShieldCheck size={19} /></span>
            <div><strong>정확하게 비교하려면</strong><p>두 영상 모두 카메라를 고정하고, 전신이 나오게, 비슷한 각도에서 같은 종류의 스윙을 담아 주세요.</p></div>
          </div>
        </section>
        <footer>작은 자세의 변화가 코트를 바꿔요. <span>폼메이트</span></footer>
      </div>
    </main>
  );
}
