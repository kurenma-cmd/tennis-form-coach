// 영상 → 프레임별 포즈 추정 (앱과 선수 데이터 변환 도구가 함께 사용)
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { isUsable } from "./analysis.js";

// public/mediapipe 아래에 직접 포함한 파일을 사용한다 (외부 CDN 불필요)
const MODEL_URL = `${import.meta.env.BASE_URL}mediapipe/models/pose_landmarker_lite.task`;
const WASM_URL = `${import.meta.env.BASE_URL}mediapipe/wasm`;

const FRAMES_PER_SECOND = 12;
const MIN_FRAMES = 12;
const MAX_FRAMES = 96;
const THUMB_WIDTH = 420;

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
    runningMode: "VIDEO",
    numPoses: 1,
  });
}

// 영상을 균등 간격으로 훑으며 포즈를 추정한다. 반환값은 buildReport가 쓰는 data 형식.
export async function sampleVideo(video, landmarker, { duration, onProgress } = {}) {
  const width = video.videoWidth;
  const height = video.videoHeight;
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

  video.pause();
  for (let index = 0; index < count; index += 1) {
    const time = Math.min((duration * (index + 0.5)) / count, duration - 0.01);
    await seekTo(video, time);

    const result = landmarker.detectForVideo(video, performance.now());
    const landmarks = result.landmarks?.[0] ?? null;
    samples.push({
      t: time,
      landmarks,
      world: result.worldLandmarks?.[0] ?? null,
      ok: isUsable(landmarks),
    });

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    frames.push(canvas.toDataURL("image/jpeg", 0.72));
    onProgress?.(Math.round(((index + 1) / count) * 100));
  }

  return { samples, frames, width, height, duration };
}
