import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowRight,
  Check,
  Download,
  Link2,
  ChevronLeft,
  Eye,
  EyeOff,
  Pause,
  ChevronRight,
  CircleHelp,
  FileVideo2,
  LockKeyhole,
  Play,
  RotateCcw,
  RotateCw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Upload,
  UserRound,
} from "lucide-react";
import {
  ARM_LEFT,
  ARM_RIGHT,
  PHASE_LABELS,
  SKELETON,
  SWING_LABELS,
  buildReport,
} from "./analysis.js";
import { PLAYERS, computeGhost, fetchRecorded } from "./pro.js";
import { createLandmarker, sampleVideo } from "./pipeline.js";
import GhostOverlay from "./GhostOverlay.jsx";

const SWING_CHOICES = [["auto", "자동"], ["forehand", "포핸드"], ["backhand", "백핸드"], ["serve", "서브"]];
const ICONS = {
  knee: ArrowDown,
  turn: RotateCw,
  elbow: Activity,
  lean: UserRound,
  contact: Target,
  follow: TrendingUp,
};

function SkeletonOverlay({ landmarks, hand }) {
  if (!landmarks) return null;
  const armSet = new Set(
    (hand === "left" ? ARM_LEFT : ARM_RIGHT).map(([a, b]) => `${a}-${b}`),
  );
  const visible = (i) => (landmarks[i].visibility ?? 0) > 0.3;
  const joints = [...new Set(SKELETON.flat())].filter(visible);
  return (
    <svg className="skeleton" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      {SKELETON.filter(([a, b]) => visible(a) && visible(b)).map(([a, b]) => (
        <line
          key={`${a}-${b}`}
          x1={landmarks[a].x} y1={landmarks[a].y}
          x2={landmarks[b].x} y2={landmarks[b].y}
          className={armSet.has(`${a}-${b}`) ? "bone arm" : "bone"}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {joints.map((i) => (
        <line
          key={i}
          x1={landmarks[i].x} y1={landmarks[i].y}
          x2={landmarks[i].x + 0.0001} y2={landmarks[i].y}
          className="joint"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

export default function App() {
  const videoRef = useRef(null);
  const landmarkerRef = useRef(null);
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [saved, setSaved] = useState([]);
  const [serverOn, setServerOn] = useState(false);
  const fileInputRef = useRef(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [videoName, setVideoName] = useState("");
  const [duration, setDuration] = useState(0);
  const [status, setStatus] = useState("ready");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [swingChoice, setSwingChoice] = useState("auto");
  const [data, setData] = useState(null); // { samples, frames, width, height }
  const [frameIndex, setFrameIndex] = useState(0);
  const [playerId, setPlayerId] = useState(PLAYERS[0].id);
  const [showGhost, setShowGhost] = useState(true);
  const [playing, setPlaying] = useState(false);

  const report = useMemo(
    () => (data ? buildReport(data, swingChoice) : null),
    [data, swingChoice],
  );
  const player = PLAYERS.find((item) => item.id === playerId) ?? PLAYERS[0];
  // 선수 실제 데이터(public/pros/<선수>/<스윙>.json)가 있으면 사용하고, 없으면 스타일 모델을 쓴다
  const swingType = report && !report.error ? report.type : null;
  const [recorded, setRecorded] = useState(null);
  useEffect(() => {
    setRecorded(null);
    if (!swingType) return undefined;
    let cancelled = false;
    fetchRecorded(playerId, swingType).then((value) => {
      if (!cancelled) setRecorded(value);
    });
    return () => { cancelled = true; };
  }, [playerId, swingType]);
  const ghost = useMemo(
    () => (data && report && !report.error ? computeGhost(data, report, player, recorded) : null),
    [data, report, player, recorded],
  );

  // 0.5배속으로 프레임을 이어서 재생
  const frameCount = data?.frames.length ?? 0;
  const frameInterval = data && data.samples.length > 1 ? data.samples[1].t - data.samples[0].t : 0.083;
  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(() => {
      setFrameIndex((current) => {
        if (current >= frameCount - 1) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, frameInterval * 2000);
    return () => clearInterval(timer);
  }, [playing, frameCount, frameInterval]);

  useEffect(() => () => landmarkerRef.current?.close(), []);

  // 노트북 서버(유튜브 다운로드)에 연결된 경우에만 주소 입력을 보여준다. 배포본에서는 파일 선택만 쓴다.
  const refreshSaved = () =>
    fetch("/api/videos")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((list) => { if (Array.isArray(list)) { setSaved(list); setServerOn(true); } })
      .catch(() => setServerOn(false));
  useEffect(() => { refreshSaved(); }, []);
  // 파일 선택으로 만든 임시 주소는 바꿀 때 해제
  useEffect(
    () => () => { if (videoUrl.startsWith("blob:")) URL.revokeObjectURL(videoUrl); },
    [videoUrl],
  );

  const clearResult = () => {
    setPlaying(false);
    setData(null);
    setError("");
    setStatus("ready");
    setProgress(0);
  };

  // 휴대폰 갤러리/파일에서 영상 선택 (서버 없이 사용 가능)
  const chooseVideo = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setError("동영상 파일을 선택해 주세요.");
      return;
    }
    setVideoUrl(URL.createObjectURL(file));
    setVideoName(file.name);
    setDuration(0);
    clearResult();
  };

  const openSaved = (file) => {
    setVideoUrl(`/downloads/${encodeURIComponent(file)}`);
    setVideoName(file);
    setDuration(0);
    clearResult();
  };

  // 유튜브 주소를 서버(내 노트북)로 보내 영상을 저장한 뒤 불러온다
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
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "다운로드에 실패했어요.");
      setYoutubeUrl("");
      openSaved(result.file);
      refreshSaved();
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : String(downloadError));
    } finally {
      setDownloading(false);
    }
  };

  const loadLandmarker = async () => {
    landmarkerRef.current ??= await createLandmarker();
    return landmarkerRef.current;
  };

  const analyzeVideo = async () => {
    const video = videoRef.current;
    if (!video || !duration) return;
    setStatus("analyzing");
    setError("");
    setProgress(0);
    setData(null);

    let stage = "모델 불러오기";
    try {
      const landmarker = await loadLandmarker();
      stage = "프레임 분석";
      const nextData = await sampleVideo(video, landmarker, {
        duration,
        onProgress: setProgress,
      });
      stage = "스윙 감지";
      const check = buildReport(nextData, "auto");
      if (check.error) {
        setStatus("ready");
        setError(check.error);
        return;
      }

      setSwingChoice("auto");
      setFrameIndex(check.phases.impact);
      setData(nextData);
      setStatus("complete");
    } catch (analysisError) {
      console.error(analysisError);
      setStatus("ready");
      const detail =
        analysisError instanceof Error ? analysisError.message : String(analysisError);
      setError(`분석 중 문제가 발생했어요 (${stage} 단계): ${detail}`);
    }
  };

  const reset = () => {
    setVideoUrl("");
    setVideoName("");
    setDuration(0);
    clearResult();
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const currentSample = data?.samples[frameIndex];
  const activePhase = report && !report.error
    ? Object.entries(report.phases).find(([, index]) => index === frameIndex)?.[0]
    : null;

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
          <div className="eyebrow"><Sparkles size={14} /> YOUR PERSONAL TENNIS COACH</div>
          <h1>좋은 자세가<br /><span>좋은 샷을 만들어요.</span></h1>
          <p>스윙 영상을 불러오면 스윙 구간을 찾아 자세 포인트를 알려드릴게요.</p>
        </section>

        <section className="upload-card picker-card" aria-label="따라 할 선수 선택">
          <div className="section-heading">
            <div className="step-number">01</div>
            <div>
              <h2>따라 할 선수 고르기</h2>
              <p>선택한 선수의 스윙폼이 내 영상 위에 투명한 그림자로 겹쳐져요.</p>
            </div>
          </div>
          <div className="player-grid" role="radiogroup" aria-label="선수">
            {PLAYERS.map((item) => (
              <button
                key={item.id}
                role="radio"
                aria-checked={item.id === playerId}
                className={`player-card ${item.id === playerId ? "selected" : ""}`}
                onClick={() => setPlayerId(item.id)}
              >
                <span className={`player-avatar ${item.tour === "WTA" ? "wta" : ""}`}>
                  {item.name.split(" ").pop().slice(0, 1)}
                </span>
                <span className="player-text">
                  <strong>{item.name}</strong>
                  <em>{item.tour} · {item.country} · {item.hand}</em>
                  <small>{item.style}</small>
                </span>
              </button>
            ))}
          </div>
          <p className="picker-note">
            실제 모션캡처가 아니라 선수별 스타일 특징(어깨 회전, 무릎 굽힘, 피니시, 백핸드 방식)을 반영한 참고용 모델이에요. 내 라켓 손에 맞춰 좌우가 자동으로 맞춰져요.
          </p>
        </section>

        <section className="upload-card" aria-label="테니스 영상 분석">
          <div className="section-heading">
            <div className="step-number">02</div>
            <div>
              <h2>스윙 영상 분석하기</h2>
              <p>전신이 보이고 카메라가 고정된, 스윙 한 번 분량(10초 이내)의 영상이 좋아요.</p>
            </div>
          </div>

          {!videoUrl ? (
            <>
              <button className="dropzone" onClick={() => fileInputRef.current?.click()}>
                <span className="upload-icon"><Upload size={23} /></span>
                <strong>휴대폰에 저장된 영상 불러오기</strong>
                <span>갤러리나 파일에서 선택</span>
                <span className="format-hint">MP4 · MOV · 10초 이내 권장</span>
              </button>
              <input
                ref={fileInputRef}
                className="visually-hidden"
                type="file"
                accept="video/*"
                onChange={chooseVideo}
              />
              {serverOn && (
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
              )}
              {serverOn && saved.length > 0 && (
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
            </>
          ) : (
            <div className="video-preview">
              <video
                ref={videoRef}
                src={videoUrl}
                controls
                muted
                playsInline
                onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
              />
              <div className="video-file">
                <FileVideo2 size={17} />
                <span title={videoName}>{videoName}</span>
                {!videoUrl.startsWith("blob:") && (
                  <a href={`${videoUrl}?download`} download aria-label="이 기기에 영상 저장" title="이 기기에 저장"><Download size={16} /></a>
                )}
                <button onClick={reset} aria-label="영상 바꾸기"><RotateCcw size={16} /></button>
              </div>
            </div>
          )}

          {duration > 12 && status !== "analyzing" && (
            <p className="hint-message">영상이 길면 프레임 간격이 넓어져 정확도가 떨어져요. 스윙 한 번만 담은 짧은 영상을 추천해요.</p>
          )}
          {error && <p className="error-message" role="alert">{error}</p>}

          {status === "analyzing" ? (
            <div className="analysis-progress">
              <div className="progress-copy">
                <span><ScanLine size={17} /> 자세 분석 중</span>
                <strong>{progress}%</strong>
              </div>
              <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
              <p>영상은 기기 안에서만 분석돼요.</p>
            </div>
          ) : videoUrl ? (
            <button className="primary-button" onClick={analyzeVideo} disabled={!duration}>
              <ScanLine size={18} /> 자세 분석 시작 <ArrowRight size={17} />
            </button>
          ) : null}
          <div className="privacy-note"><LockKeyhole size={14} /> 선택한 영상은 서버로 업로드되지 않고, 분석은 이 기기 안에서만 이뤄져요.</div>
        </section>

        {status === "complete" && report && !report.error && (
          <section className="results" aria-live="polite">
            <div className="result-heading">
              <div>
                <div className="eyebrow">YOUR FORM REPORT</div>
                <h2>자세 분석 결과</h2>
              </div>
              <span className="success-badge"><Check size={14} /> 분석 완료</span>
            </div>

            <div className="swing-type" role="group" aria-label="스윙 종류">
              {SWING_CHOICES.map(([value, label]) => (
                <button
                  key={value}
                  className={swingChoice === value ? "active" : ""}
                  onClick={() => setSwingChoice(value)}
                >
                  {value === "auto" ? `${label} · ${SWING_LABELS[report.guess.type]}` : label}
                </button>
              ))}
            </div>
            {swingChoice === "auto" && !report.guess.confident && (
              <p className="hint-message">촬영 각도 때문에 스윙 종류가 정확하지 않을 수 있어요. 직접 선택해 주세요.</p>
            )}

            <div className="viewer">
              <div
                className="frame-stage"
                style={{
                  aspectRatio: `${data.width} / ${data.height}`,
                  width: `min(100%, calc(68vh * ${data.width / data.height}))`,
                }}
              >
                <img src={data.frames[frameIndex]} alt={`${(data.samples[frameIndex].t).toFixed(1)}초 프레임`} />
                {showGhost && ghost && (
                  <GhostOverlay ghost={ghost} frame={frameIndex} width={data.width} height={data.height} />
                )}
                {currentSample?.landmarks && (
                  <SkeletonOverlay landmarks={currentSample.landmarks} hand={report.hand} />
                )}
                <span className="frame-time">{currentSample.t.toFixed(2)}초</span>
                {activePhase && <span className="frame-phase">{PHASE_LABELS[activePhase]}</span>}
              </div>
              <div className="ghost-bar">
                <button
                  className="chip"
                  onClick={() => {
                    if (!playing && frameIndex >= frameCount - 1) setFrameIndex(0);
                    setPlaying((value) => !value);
                  }}
                >
                  {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? "정지" : "0.5배속 재생"}
                </button>
                <button className="chip" aria-pressed={showGhost} onClick={() => setShowGhost((value) => !value)}>
                  {showGhost ? <Eye size={14} /> : <EyeOff size={14} />} 그림자 {showGhost ? "끄기" : "켜기"}
                </button>
              </div>
              <div className="ghost-legend">
                <span className="swatch" /> {player.name}의 {SWING_LABELS[report.type]} 그림자
                {report.hand === "left" ? " (왼손 기준)" : ""}
                {ghost && <em className="source-tag">{ghost.source === "recorded" ? "실제 데이터" : "스타일 모델"}</em>}
              </div>
              <div className="player-chips" role="radiogroup" aria-label="선수 바꾸기">
                {PLAYERS.map((item) => (
                  <button
                    key={item.id}
                    role="radio"
                    aria-checked={item.id === playerId}
                    className={item.id === playerId ? "active" : ""}
                    onClick={() => setPlayerId(item.id)}
                  >
                    {item.name.split(" ").pop()}
                  </button>
                ))}
              </div>
              <div className="phase-tabs">
                {Object.entries(report.phases).map(([phase, index]) => (
                  <button
                    key={phase}
                    className={frameIndex === index ? "active" : ""}
                    onClick={() => { setPlaying(false); setFrameIndex(index); }}
                  >
                    {PHASE_LABELS[phase]}
                  </button>
                ))}
              </div>
              <div className="scrubber">
                <button
                  aria-label="이전 프레임"
                  onClick={() => setFrameIndex((i) => Math.max(0, i - 1))}
                ><ChevronLeft size={18} /></button>
                <input
                  type="range"
                  min={0}
                  max={data.frames.length - 1}
                  value={frameIndex}
                  onChange={(event) => { setPlaying(false); setFrameIndex(Number(event.target.value)); }}
                  aria-label="프레임 탐색"
                />
                <button
                  aria-label="다음 프레임"
                  onClick={() => setFrameIndex((i) => Math.min(data.frames.length - 1, i + 1))}
                ><ChevronRight size={18} /></button>
              </div>
            </div>

            <div className="result-summary">
              <div className="summary-icon"><Play size={16} fill="currentColor" /></div>
              <div>
                <strong>{SWING_LABELS[report.type]} · {report.headline}</strong>
                <span>{report.items.length}개 항목 중 {report.goodCount}개가 좋아요. 카드를 누르면 해당 장면으로 이동해요.</span>
              </div>
            </div>
            <div className="feedback-list">
              {report.items.map((item) => {
                const Icon = ICONS[item.key];
                return (
                  <button
                    className={`feedback-card ${frameIndex === item.frame ? "selected" : ""}`}
                    key={item.key}
                    onClick={() => setFrameIndex(item.frame)}
                  >
                    <div className={`feedback-icon ${item.good ? "good" : ""}`}><Icon size={19} /></div>
                    <div className="feedback-main">
                      <div className="feedback-title">
                        <h3>{item.title}</h3>
                        <span className={item.good ? "" : "warn"}>{item.value}</span>
                      </div>
                      <p>{item.detail}</p>
                      <div className="coach-tip"><Sparkles size={13} /> {item.cue}</div>
                    </div>
                  </button>
                );
              })}
            </div>
            <button className="secondary-button" onClick={reset}><RotateCcw size={16} /> 다른 영상 분석하기</button>
            <p className="result-disclaimer">참고용 자세 피드백이며, 전문 코칭이나 의료적 조언을 대신하지 않아요.</p>
          </section>
        )}

        <section className="tips-card">
          <div className="tips-top">
            <span className="tips-icon"><ShieldCheck size={19} /></span>
            <div><strong>영상은 안전하게, 내 기기 안에서</strong><p>분석에 사용한 영상과 결과를 서버에 저장하지 않아요.</p></div>
          </div>
          <div className="tips-divider" />
          <div className="tips-bottom"><span>촬영 팁</span><p>밝은 곳에서 머리부터 발끝까지 담고, 카메라는 고정해 주세요.</p><ChevronRight size={16} /></div>
        </section>
        <footer>작은 자세의 변화가 코트를 바꿔요. <span>폼메이트</span></footer>
      </div>
    </main>
  );
}
