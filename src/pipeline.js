// 영상 → 프레임별 포즈 추정 (앱과 선수 데이터 변환 도구가 함께 사용)
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { isUsable } from "./analysis.js";

// public/mediapipe 아래에 직접 포함한 파일을 사용한다 (외부 CDN 불필요)
const MODEL_URL = `${import.meta.env.BASE_URL}mediapipe/models/pose_landmarker_full.task`;
const WASM_URL = `${import.meta.env.BASE_URL}mediapipe/wasm`;

const FRAMES_PER_SECOND = 12;
const MIN_FRAMES = 12;
const MAX_FRAMES = 96;
const THUMB_WIDTH = 420;
const MAX_ANALYSIS_SIDE = 960; // 분석에 쓰는 프레임의 긴 변 최대 픽셀

export function seekTo(video, time) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    const onSeeked = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error("영상을 읽지 못했습니다.")); };
    const timer = setTimeout(() => { cleanup(); resolve(); }, 4000);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onError);
    video.currentTime = time;
  });
}

export async function createLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
  return PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
    // 프레임을 듬성듬성 건너뛰며 보므로 추적 상태가 필요 없는 IMAGE 모드를 쓴다 (영상 간 상태 오염 방지)
    runningMode: "IMAGE",
    numPoses: 1,
  });
}

// 영상을 균등 간격으로 훑으며 포즈를 추정한다. 반환값은 buildReport가 쓰는 data 형식.
export async function sampleVideo(video, landmarker, { duration, onProgress } = {}) {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) {
    throw new Error("영상 크기를 읽지 못했어요. 영상 형식(코덱, 예: 스마트폰 HEVC)을 브라우저가 지원하지 않는 것 같아요. 폴더의 [영상 변환.bat]으로 H.264 MP4로 변환한 뒤 다시 선택해 주세요.");
  }
  // 분석용 캔버스: 영상을 한 번 그려 평범한 이미지로 만든 뒤 넘긴다.
  // (스마트폰 HEVC·HDR 영상은 <video>를 그대로 넘기면 분석 오류가 날 수 있다)
  const scale = Math.min(1, MAX_ANALYSIS_SIDE / Math.max(width, height));
  const analysisCanvas = document.createElement("canvas");
  analysisCanvas.width = Math.max(2, Math.round(width * scale));
  analysisCanvas.height = Math.max(2, Math.round(height * scale));
  const analysisContext = analysisCanvas.getContext("2d");
  const canvas = document.createElement("canvas");
  canvas.width = THUMB_WIDTH;
  canvas.height = Math.round((THUMB_WIDTH * height) / width);
  const context = canvas.getContext("2d");

  const count = Math.min(
    MAX_FRAMES,
    Math.max(MIN_FRAMES, Math.round(duration * FRAMES_PER_SECOND)),
  );
  const samples = [];
  const frames = [];
  let detected = 0;
  let failed = 0;
  let lastFailure = "";

  video.pause();
  for (let index = 0; index < count; index += 1) {
    const time = Math.min((duration * (index + 0.5)) / count, duration - 0.01);
    await seekTo(video, time);
    await frameReady(video);

    // 프레임 하나가 실패해도 전체를 멈추지 않고 "사람을 못 찾음"으로 처리한다
    let result = null;
    try {
      analysisContext.drawImage(video, 0, 0, analysisCanvas.width, analysisCanvas.height);
      result = landmarker.detect(analysisCanvas);
    } catch (frameError) {
      failed += 1;
      if (!lastFailure) lastFailure = frameError instanceof Error ? frameError.message : String(frameError);
      console.warn("프레임 분석 실패", time, frameError);
    }
    const landmarks = result?.landmarks?.[0] ?? null;
    if (landmarks) detected += 1;
    samples.push({
      t: time,
      landmarks,
      world: result?.worldLandmarks?.[0] ?? null,
      ok: isUsable(landmarks),
    });

    context.drawImage(analysisCanvas, 0, 0, canvas.width, canvas.height);
    frames.push(canvas.toDataURL("image/jpeg", 0.72));
    onProgress?.(Math.round(((index + 1) / count) * 100));
  }

  const usable = samples.filter((sample) => sample.ok).length;
  return {
    samples, frames, width, height, duration,
    stats: { total: count, detected, usable, failed, lastFailure },
  };
}

// 탐색 직후 화면이 실제로 그려질 때까지 기다린다 (아직 안 그려진 프레임을 분석하면 오류가 난다)
async function frameReady(video) {
  if (video.readyState < 2) {
    await new Promise((resolve) => {
      const done = () => { clearTimeout(timer); video.removeEventListener("loadeddata", done); resolve(); };
      const timer = setTimeout(done, 1500);
      video.addEventListener("loadeddata", done);
    });
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

// 분석 결과가 쓸 만한지 확인하고, 아니면 원인을 알 수 있는 메시지를 만든다
export function describeFailure(label, data) {
  const { total, detected, usable, failed, lastFailure } = data.stats;
  if (usable >= 6) return null;
  const parts = [`${label}: 자세를 충분히 찾지 못했어요. (전체 ${total}프레임 중 사람 인식 ${detected}, 전신 확인 ${usable})`];
  if (failed > 0) parts.push(`분석 오류 ${failed}프레임${lastFailure ? ` — ${lastFailure.slice(0, 220)}` : ""}.`);
  else if (detected === 0) parts.push("사람이 거의 인식되지 않았어요. 사람이 화면에 더 크게 나오게 촬영해 주세요.");
  else parts.push("일부만 인식됐어요. 머리부터 발끝까지, 팔이 몸에 가려지지 않게 촬영해 주세요.");
  return parts.join(" ");
}
