import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  Check,
  CircleHelp,
  Download,
  Eye,
  EyeOff,
  FileVideo2,
  Link2,
  LockKeyhole,
  RotateCw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { ARM_LEFT, ARM_RIGHT, PHASE_LABELS, SKELETON, SWING_LABELS } from "./analysis.js";
import { compareSwings, referenceOverlay } from "./compare.js";
import { createLandmarker, sampleVideo } from "./pipeline.js";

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

function SkeletonOverlay({ landmarks, hand }) {
  if (!landmarks) return null;
  const armSet = new Set((hand === "left" ? ARM_LEFT : ARM_RIGHT).map(([a, b]) => `${a}-${b}`));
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

function FramePane({ label, data, index, hand, overlay }) {
  const sample = data.samples[index];
  return (
    <figure className="compare-pane">
      <figcaption>{label}</figcaption>
      <div className="frame-stage" style={{ aspectRatio: `${data.width} / ${data.height}`, width: "100%" }}>
        <img src={data.frames[index]} alt={`${label} ${sample.t.toFixed(1)}초 프레임`} />
        {sample.landmarks && <SkeletonOverlay landmarks={sample.landmarks} hand={hand} />}
        <ReferenceOverlay lines={overlay} />
        <span className="frame-time">{sample.t.toFixed(2)}초</span>
      </div>
    </figure>
  );
}

// 영상 한 개를 고르는 카드 (기준 영상 / 내 영상)
function SourceCard({ step, title, desc, src, videoRef, onFile, onClear, onDuration, duration, children }) {
  const inputRef = useRef(null);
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
            onLoadedMetadata={(event) => onDuration(event.currentTarget.duration)}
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
      {duration > 12 && <p className="hint-message">영상이 길면 프레임 간격이 넓어져 정확도가 떨어져요. 스윙 한 번만 담은 짧은 영상을 추천해요.</p>}
    </section>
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

  const pickFile = (side) => (file) => {
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setError("동영상 파일을 선택해 주세요.");
      return;
    }
    const src = { url: URL.createObjectURL(file), name: file.name };
    if (side === "ref") { setRefSrc(src); setRefDuration(0); } else { setMySrc(src); setMyDuration(0); }
    clearResult();
  };
  const clearSide = (side) => () => {
    if (side === "ref") { setRefSrc(EMPTY); setRefDuration(0); } else { setMySrc(EMPTY); setMyDuration(0); }
    clearResult();
  };

  const openSaved = (file) => {
    setRefSrc({ url: `/downloads/${encodeURIComponent(file)}`, name: file });
    setRefDuration(0);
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

  const loadLandmarker = async () => {
    landmarkerRef.current ??= await createLandmarker();
    return landmarkerRef.current;
  };

  const analyze = async () => {
    const refVideo = refVideoRef.current;
    const myVideo = myVideoRef.current;
    if (!refVideo || !myVideo || !refDuration || !myDuration) return;
    setStatus("analyzing");
    setError("");
    setProgress(0);
    setData(null);

    let where = "모델 불러오기";
    try {
      setStage("모델 불러오는 중");
      const landmarker = await loadLandmarker();
      where = "기준 영상";
      setStage("기준 영상 분석 중");
      const ref = await sampleVideo(refVideo, landmarker, {
        duration: refDuration,
        onProgress: (p) => setProgress(Math.round(p / 2)),
      });
      where = "내 영상";
      setStage("내 영상 분석 중");
      const mine = await sampleVideo(myVideo, landmarker, {
        duration: myDuration,
        onProgress: (p) => setProgress(50 + Math.round(p / 2)),
      });

      const check = compareSwings(ref, mine, "auto");
      if (check.error) {
        setStatus("ready");
        setError(check.error);
        return;
      }
      setSwingChoice("auto");
      setPhase("impact");
      setData({ ref, mine });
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
                    <li key={item.key}><strong>{item.title}</strong> {item.advice}</li>
                  ))}
                </ol>
              </div>
            )}

            <div className="feedback-list">
              {result.metrics.map((item) => {
                const Icon = ICONS[item.key];
                return (
                  <button
                    className={`feedback-card ${phase === item.phase ? "selected" : ""}`}
                    key={item.key}
                    onClick={() => setPhase(item.phase)}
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
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="result-disclaimer">
              자세 추정 기반의 참고용 비교이며, 촬영 각도·가림·슬로모션 여부에 따라 달라질 수 있어요. 전문 코칭이나 의료적 조언을 대신하지 않아요.
            </p>
          </section>
        )}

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
