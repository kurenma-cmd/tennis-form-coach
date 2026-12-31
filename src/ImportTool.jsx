import { useMemo, useRef, useState } from "react";
import { PHASE_LABELS, SWING_LABELS, buildReport } from "./analysis.js";
import { PHASE_ORDER, PLAYERS } from "./pro.js";
import { extractKeys, mergeClips } from "./proImport.js";
import { createLandmarker, sampleVideo } from "./pipeline.js";

function openVideo(file) {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.style.cssText = "position:fixed;left:-9999px;width:1px;height:1px";
    video.onloadedmetadata = () => resolve(video);
    video.onerror = () => reject(new Error("영상을 열지 못했어요."));
    video.src = URL.createObjectURL(file);
    document.body.appendChild(video);
  });
}

export default function ImportTool() {
  const landmarkerRef = useRef(null);
  const [playerId, setPlayerId] = useState(PLAYERS[0].id);
  const [swing, setSwing] = useState("forehand");
  const [files, setFiles] = useState([]);
  const [clips, setClips] = useState([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ label: "", percent: 0 });
  const [error, setError] = useState("");

  const good = clips.filter((clip) => !clip.error);
  const merged = useMemo(() => {
    if (!good.length) return null;
    try {
      return { ...mergeClips(good.map((clip) => clip.extracted)), player: playerId, swing };
    } catch (mergeError) {
      return { error: mergeError.message };
    }
  }, [good, playerId, swing]);

  const run = async () => {
    setBusy(true);
    setError("");
    setClips([]);
    const results = [];
    try {
      landmarkerRef.current ??= await createLandmarker();
      for (const [n, file] of files.entries()) {
        const label = `${n + 1}/${files.length} ${file.name}`;
        setProgress({ label, percent: 0 });
        const video = await openVideo(file);
        try {
          const data = await sampleVideo(video, landmarkerRef.current, {
            duration: video.duration,
            onProgress: (percent) => setProgress({ label, percent }),
          });
          const report = buildReport(data, swing);
          if (report.error) {
            results.push({ name: file.name, error: report.error });
            continue;
          }
          const extracted = extractKeys(data, report);
          const warnings = [...extracted.warnings];
          if (report.guess.confident && report.guess.type !== swing) {
            warnings.push(`자동 감지는 ${SWING_LABELS[report.guess.type]}로 보여요. 선택한 스윙과 맞는지 확인해 주세요.`);
          }
          results.push({
            name: file.name,
            extracted,
            warnings,
            hand: report.hand,
            thumbs: PHASE_ORDER.map((phase) => data.frames[report.phases[phase]]),
          });
        } finally {
          URL.revokeObjectURL(video.src);
          video.remove();
        }
      }
      setClips(results);
    } catch (runError) {
      console.error(runError);
      setError(runError instanceof Error ? runError.message : String(runError));
      setClips(results);
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    const blob = new Blob([JSON.stringify(merged)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${swing}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <main className="app-shell">
      <div className="content">
        <section className="intro">
          <div className="eyebrow">DEV TOOL</div>
          <h1 style={{ fontSize: 28 }}>선수 데이터 변환</h1>
          <p>선수 스윙 영상에서 그림자용 자세 데이터(JSON)를 만들어요. 같은 선수·스윙 영상을 여러 개 올리면 평균을 내요.</p>
        </section>

        <section className="upload-card">
          <div className="import-form">
            <label>
              선수
              <select value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
                {PLAYERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>
              스윙
              <select value={swing} onChange={(e) => setSwing(e.target.value)}>
                {Object.entries(SWING_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>
              영상 (여러 개 선택 가능)
              <input type="file" accept="video/*" multiple onChange={(e) => setFiles([...e.target.files])} />
            </label>
          </div>
          <button className="primary-button" onClick={run} disabled={busy || !files.length}>
            {busy ? `분석 중… ${progress.label} ${progress.percent}%` : `영상 ${files.length}개 분석`}
          </button>
          {error && <p className="error-message" role="alert">{error}</p>}
          <p className="picker-note">
            각 영상에는 스윙이 한 번 담겨 있고, 전신이 보이며 카메라가 고정된 짧은 영상(10초 이내)이 좋아요. 영상은 서버로 전송되지 않고 이 브라우저에서만 처리돼요.
          </p>
        </section>

        {clips.length > 0 && (
          <section className="results">
            <div className="result-heading"><h2>변환 결과</h2></div>
            {clips.map((clip) => (
              <article className="import-clip" key={clip.name}>
                <strong>{clip.name}</strong>
                {clip.error ? (
                  <p className="error-message">{clip.error}</p>
                ) : (
                  <>
                    <div className="import-thumbs">
                      {clip.thumbs.map((src, i) => (
                        <figure key={PHASE_ORDER[i]}>
                          <img src={src} alt={PHASE_LABELS[PHASE_ORDER[i]]} />
                          <figcaption>{PHASE_LABELS[PHASE_ORDER[i]]}</figcaption>
                        </figure>
                      ))}
                    </div>
                    <p className="picker-note">
                      라켓 손: {clip.hand === "left" ? "왼손" : "오른손"} · 최소 관절 가시성 {Math.round(clip.extracted.minVisibility * 100)}%
                    </p>
                    {clip.warnings.map((w) => <p className="hint-message" key={w}>{w}</p>)}
                  </>
                )}
              </article>
            ))}

            {merged && !merged.error && (
              <div className="import-merged">
                <p>
                  {merged.clips}개 영상을 합쳤어요. 위 4개 장면이 각 구간(준비·백스윙·임팩트·팔로스루)에 맞는지 확인한 뒤 저장하세요.
                </p>
                <button className="primary-button" onClick={download}>{swing}.json 내려받기</button>
                <p className="picker-note">
                  내려받은 파일을 <code>public/pros/{playerId}/{swing}.json</code> 위치에 넣으면 앱이 자동으로 사용해요.
                </p>
              </div>
            )}
            {merged?.error && <p className="error-message">{merged.error}</p>}
          </section>
        )}
      </div>
    </main>
  );
}
