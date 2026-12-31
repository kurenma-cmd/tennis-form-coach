// 선수 스윙 영상 → 그림자용 자세 데이터(JSON) 변환
import { JOINTS, PHASE_ORDER, rotY } from "./pro.js";

const LANDMARK = {
  rSh: 12, lSh: 11, rEl: 14, lEl: 13, rWr: 16, lWr: 15,
  rHip: 24, lHip: 23, rKn: 26, lKn: 25, rAn: 28, lAn: 27,
};
const MIN_VISIBILITY = 0.5;
const RAD = Math.PI / 180;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

// 한 영상에서 4개 구간의 3D 관절 위치를 뽑는다.
// 엉덩이 중심을 원점, 몸통 길이를 1로 맞춰 사람 크기와 거리 차이를 없앤다.
export function extractKeys(data, report) {
  const { samples } = data;
  if (!samples.some((s) => s.ok && s.world)) {
    throw new Error("3D 좌표(worldLandmarks)를 얻지 못했어요.");
  }
  const worldOf = (s) => s.world ?? s.landmarks;

  const torso = [];
  for (const s of samples) {
    if (!s.ok) continue;
    const w = worldOf(s);
    const shoulder = mid(w[11], w[12]);
    const hip = mid(w[23], w[24]);
    torso.push(Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y, (shoulder.z ?? 0) - (hip.z ?? 0)));
  }
  const scale = median(torso);
  if (!scale) throw new Error("몸통 길이를 계산하지 못했어요.");

  let minVisibility = 1;
  const keys = PHASE_ORDER.map((phase) => {
    const sample = samples[report.phases[phase]];
    const w = worldOf(sample);
    const hip = mid(w[23], w[24]);
    const toLocal = (p) => [
      Number(((p.x - hip.x) / scale).toFixed(3)),
      Number(((p.y - hip.y) / scale).toFixed(3)),
      Number((((p.z ?? 0) - (hip.z ?? 0)) / scale).toFixed(3)),
    ];
    const joints = {};
    for (const [name, index] of Object.entries(LANDMARK)) {
      joints[name] = toLocal(w[index]);
      minVisibility = Math.min(minVisibility, sample.landmarks[index].visibility ?? 0);
    }
    // 머리: 양쪽 귀의 중간 (보이지 않으면 코)
    const ears = [7, 8].map((i) => sample.landmarks[i]);
    const earsVisible = ears.every((e) => (e.visibility ?? 0) > 0.3);
    joints.head = toLocal(earsVisible ? mid(w[7], w[8]) : w[0]);
    return { phase, joints };
  });

  const warnings = [];
  if (minVisibility < MIN_VISIBILITY) {
    warnings.push("일부 구간에서 관절이 가려져 정확도가 떨어질 수 있어요.");
  }
  return { hand: report.hand, keys, minVisibility, warnings };
}

const yawDegrees = (joints) =>
  Math.atan2(joints.rSh[2] - joints.lSh[2], joints.rSh[0] - joints.lSh[0]) / RAD;

function rotateJoints(joints, deg) {
  const out = {};
  for (const name of JOINTS) {
    const r = rotY({ x: joints[name][0], y: joints[name][1], z: joints[name][2] }, deg);
    out[name] = [r.x, r.y, r.z];
  }
  return out;
}

// 여러 영상(카메라 각도가 달라도 됨)을 첫 영상 기준으로 회전해 맞춘 뒤 평균한다
export function mergeClips(clips) {
  if (!clips.length) throw new Error("합칠 영상이 없어요.");
  const hand = clips[0].hand;
  if (clips.some((clip) => clip.hand !== hand)) {
    throw new Error("라켓 손이 다른 영상이 섞여 있어요. 같은 손으로 치는 영상만 모아 주세요.");
  }

  const base = clips[0].keys;
  const aligned = clips.map((clip, clipIndex) => {
    if (clipIndex === 0) return clip.keys;
    let sumSin = 0;
    let sumCos = 0;
    clip.keys.forEach((key, i) => {
      const d = (yawDegrees(key.joints) - yawDegrees(base[i].joints)) * RAD;
      sumSin += Math.sin(d);
      sumCos += Math.cos(d);
    });
    const offset = Math.atan2(sumSin, sumCos) / RAD;
    return clip.keys.map((key) => ({ phase: key.phase, joints: rotateJoints(key.joints, offset) }));
  });

  const keys = PHASE_ORDER.map((phase, i) => {
    const joints = {};
    for (const name of JOINTS) {
      joints[name] = [0, 1, 2].map((axis) =>
        Number((aligned.reduce((sum, clip) => sum + clip[i].joints[name][axis], 0) / aligned.length).toFixed(3)),
      );
    }
    return { phase, joints };
  });

  return { version: 1, hand, clips: clips.length, keys };
}
