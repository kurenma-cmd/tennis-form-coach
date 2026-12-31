// 내가 고른 장면 상세 분석: 고른 장면마다 자세를 다시 인식해 수치를 비교하고, 원하면 AI가 장면별로 자세히 설명한다
import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Eye } from "lucide-react";
import SkeletonOverlay from "./SkeletonOverlay.jsx";
import { compareScene, describeValues, measureScene } from "./scene.js";
import { SWING_LABELS } from "./analysis.js";

// 담은 장면(data URL)을 이미지로 읽어 포즈를 추정한다
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("장면 이미지를 읽지 못했어요."));
    image.src = url;
  });
}

function ScenePane({ title, pick, analysis, hand }) {
  if (!pick) return <div className="scene-empty">{title}: 이 번호의 장면을 고르지 않았어요.</div>;
  const w = analysis?.width;
  const h = analysis?.height;
  return (
    <figure className="compare-pane">
      <figcaption>{title} · {pick.t.toFixed(2)}초</figcaption>
      <div className="frame-stage" style={{ aspectRatio: w && h ? `${w} / ${h}` : "3 / 4", width: "100%" }}>
        <img src={pick.url} alt={`${title} ${pick.t.toFixed(2)}초 장면`} />
        {analysis?.landmarks && <SkeletonOverlay landmarks={analysis.landmarks} hand={hand} />}
      </div>
      {!analysis && <p className="scene-note">자세를 분석하는 중…</p>}
      {analysis?.error && <p className="scene-note warn">{analysis.error}</p>}
    </figure>
  );
}

export default function SceneSection({ picks, result, getLandmarker, metrics, level, onAiResult }) {
  const [poses, setPoses] = useState({}); // pick.id → { landmarks, world, width, height } | { error }
  const requested = useRef(new Set());
  const [consent, setConsent] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiText, setAiText] = useState("");

  // 시간 순서대로 정렬해 "장면 1, 2, 3"으로 짝짓는다
  const sorted = useMemo(
    () => ({
      ref: [...picks.ref].sort((a, b) => a.t - b.t),
      mine: [...picks.mine].sort((a, b) => a.t - b.t),
    }),
    [picks],
  );
  const count = Math.max(sorted.ref.length, sorted.mine.length);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // 새로 담은 장면만 포즈 추정 (이미 한 것은 다시 하지 않는다)
  useEffect(() => {
    const todo = [...sorted.ref, ...sorted.mine].filter((p) => !requested.current.has(p.id));
    if (todo.length === 0) return;
    todo.forEach((p) => requested.current.add(p.id));
    (async () => {
      let landmarker;
      try {
        landmarker = await getLandmarker();
      } catch {
        if (alive.current) setPoses((s) => ({ ...s, ...Object.fromEntries(todo.map((p) => [p.id, { error: "분석 모델을 불러오지 못했어요." }])) }));
        return;
      }
      for (const pick of todo) {
        let entry;
        try {
          const image = await loadImage(pick.url);
          const found = landmarker.detect(image);
          const landmarks = found.landmarks?.[0] ?? null;
          entry = landmarks
            ? { landmarks, world: found.worldLandmarks?.[0] ?? null, width: image.naturalWidth, height: image.naturalHeight }
            : { width: image.naturalWidth, height: image.naturalHeight, error: "이 장면에서 사람을 찾지 못했어요. 다른 장면을 담아 보세요." };
        } catch (e) {
          entry = { error: e instanceof Error ? e.message : String(e) };
        }
        if (!alive.current) return;
        setPoses((s) => ({ ...s, [pick.id]: entry }));
      }
    })();
  }, [sorted, getLandmarker]);

  const scenes = useMemo(() => {
    const list = [];
    for (let i = 0; i < count; i += 1) {
      const ref = sorted.ref[i];
      const mine = sorted.mine[i];
      const refValues = ref && poses[ref.id]?.landmarks ? measureScene(poses[ref.id], result.ref.hand) : null;
      const myValues = mine && poses[mine.id]?.landmarks ? measureScene(poses[mine.id], result.mine.hand) : null;
      list.push({ index: i + 1, ref, mine, refValues, myValues, rows: compareScene(refValues, myValues) });
    }
    return list;
  }, [count, sorted, poses, result]);

  const imageCount = sorted.ref.length + sorted.mine.length;

  const askAi = async () => {
    if (aiLoading || !consent) return;
    setAiLoading(true);
    setAiError("");
    try {
      const images = [];
      const notes = [];
      for (const scene of scenes) {
        if (scene.ref) images.push({ label: `장면 ${scene.index} · 기준 영상 · ${scene.ref.t.toFixed(2)}초`, dataUrl: scene.ref.url });
        if (scene.mine) images.push({ label: `장면 ${scene.index} · 내 영상 · ${scene.mine.t.toFixed(2)}초`, dataUrl: scene.mine.url });
        notes.push(`장면 ${scene.index} 기준 수치: ${describeValues(scene.refValues)}\n장면 ${scene.index} 내 수치: ${describeValues(scene.myValues)}`);
      }
      const response = await fetch("/api/coach/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "scenes",
          swingLabel: SWING_LABELS[result.type],
          level,
          metrics,
          sceneText: notes.join("\n"),
          images,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "AI 상세 분석에 실패했어요.");
      setAiText(body.text);
      onAiResult?.(body.text);
    } catch (failure) {
      setAiError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <section className="scene-section" aria-label="내가 고른 장면 상세 분석">
      <div className="result-heading">
        <div>
          <div className="eyebrow"><Camera size={13} /> MY PICKED SCENES</div>
          <h2>내가 고른 장면 상세 분석</h2>
        </div>
      </div>
      {count === 0 ? (
        <p className="coach-desc">
          영상 카드에서 영상을 멈추고 <b>이 장면 담기</b>를 누르거나, 위 "AI 시각 분석"의 <b>장면 목록</b>에서 눌러 장면을 고르면(영상별 최대 3장)
          여기에 장면별 상세 비교가 나타나요. 기준 영상의 1번째 장면은 내 영상의 1번째 장면과 짝지어 비교해요(시간 순서).
        </p>
      ) : (
        <>
          <p className="coach-desc">고른 장면을 시간 순서대로 짝지어(장면 1, 2, 3) 그 순간의 관절 수치를 자세히 비교해요.</p>
          {scenes.map((scene) => (
            <article key={scene.index} className="scene-card">
              <h3>장면 {scene.index}</h3>
              <div className="compare-grid">
                <ScenePane title="기준 영상" pick={scene.ref} analysis={scene.ref ? poses[scene.ref.id] : null} hand={result.ref.hand} />
                <ScenePane title="내 영상" pick={scene.mine} analysis={scene.mine ? poses[scene.mine.id] : null} hand={result.mine.hand} />
              </div>
              {scene.rows.length > 0 ? (
                <table className="scene-table">
                  <thead><tr><th>항목</th><th>기준</th><th>내 영상</th><th>해석</th></tr></thead>
                  <tbody>
                    {[...scene.rows].sort((a, b) => b.severity - a.severity).map((row) => (
                      <tr key={row.key} className={row.close ? "" : "diff"}>
                        <td>{row.label}</td>
                        <td>{row.refText}</td>
                        <td>{row.mineText}</td>
                        <td>{row.text}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                scene.ref && scene.mine && poses[scene.ref.id] && poses[scene.mine.id] && (
                  <p className="scene-note warn">두 장면 모두에서 자세를 찾아야 수치를 비교할 수 있어요.</p>
                )
              )}
            </article>
          ))}

          <div className="vision-card">
            <h3><Eye size={15} /> AI 장면별 상세 설명</h3>
            <p className="coach-desc">고른 장면 이미지와 위 수치를 AI가 함께 보고, 장면마다 기준과 내 자세의 차이와 교정 동작을 자세히 설명해요.</p>
            <p className="settings-note">보낼 이미지 <b>{imageCount}장</b> · 약 <b>{Math.round((imageCount * 500) / 1000)}천 토큰</b>(추정)</p>
            <label className="consent">
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              고른 장면 이미지(사람의 모습 포함)가 AI 서비스로 전송되는 데 동의해요.
            </label>
            {aiError && <p className="error-message" role="alert">{aiError}</p>}
            {aiText && <p className="coach-text">{aiText}</p>}
            <button className="primary-button first" onClick={askAi} disabled={!consent || aiLoading}>
              <Eye size={17} /> {aiLoading ? "AI가 장면을 보는 중…" : aiText ? "다시 설명 받기" : "AI 장면별 상세 설명 받기"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
