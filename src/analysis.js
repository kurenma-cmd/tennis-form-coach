// 스윙 구간 감지와 자세 지표 계산 (순수 로직, UI 의존 없음)

export const SWING_LABELS = {
  forehand: "포핸드",
  backhand: "백핸드",
  serve: "서브",
};

export const PHASE_LABELS = {
  ready: "준비",
  back: "백스윙",
  impact: "임팩트",
  follow: "팔로스루",
};

// MediaPipe Pose 랜드마크 번호
const NOSE = 0;
const L_SHOULDER = 11;
const R_SHOULDER = 12;
const L_WRIST = 15;
const R_WRIST = 16;
const L_HIP = 23;
const R_HIP = 24;

export const SKELETON = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
];
// 스켈레톤에서 팔 연결 (치는 손 강조용)
export const ARM_LEFT = [[11, 13], [13, 15]];
export const ARM_RIGHT = [[12, 14], [14, 16]];

const REQUIRED = [11, 12, 13, 14, 15, 16, 23, 24];
const KNEES = [25, 26, 27, 28];
const MIN_VISIBILITY = 0.3;
const MIN_PEAK_SPEED = 2.0; // 몸통 길이/초

// 어깨·골반은 확실히 보여야 하고, 팔(팔꿈치·손목)은 일부 가려져도 추정값을 허용한다
const CORE = [11, 12, 23, 24];
const ARMS = [13, 14, 15, 16];
const MIN_ARM_VISIBILITY = 0.15;

export function isUsable(landmarks) {
  return (
    !!landmarks &&
    CORE.every((i) => (landmarks[i].visibility ?? 0) > MIN_VISIBILITY) &&
    ARMS.every((i) => (landmarks[i].visibility ?? 0) > MIN_ARM_VISIBILITY)
  );
}

function kneesVisible(landmarks) {
  return KNEES.every((i) => (landmarks[i].visibility ?? 0) > MIN_VISIBILITY);
}

// ---------- 기하 도우미 ----------
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const norm = (a) => Math.hypot(a.x, a.y, a.z);
const deg = (rad) => (rad * 180) / Math.PI;

function angle3(a, b, c) {
  const u = sub(a, b);
  const v = sub(c, b);
  const denom = norm(u) * norm(v);
  if (!denom) return 0;
  return deg(Math.acos(Math.min(1, Math.max(-1, dot(u, v) / denom))));
}

// 수평면(x, z)에서 a→b 선의 방향각
function yaw(a, b) {
  return deg(Math.atan2(b.z - a.z, b.x - a.x));
}

export function angleDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function px(point, width, height) {
  return { x: point.x * width, y: point.y * height };
}

function dist2d(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function torsoLength(lm, width, height) {
  const sh = {
    x: ((lm[L_SHOULDER].x + lm[R_SHOULDER].x) / 2) * width,
    y: ((lm[L_SHOULDER].y + lm[R_SHOULDER].y) / 2) * height,
  };
  const hip = {
    x: ((lm[L_HIP].x + lm[R_HIP].x) / 2) * width,
    y: ((lm[L_HIP].y + lm[R_HIP].y) / 2) * height,
  };
  return dist2d(sh, hip);
}

// ---------- 스윙 구간 감지 ----------
function smooth(values) {
  return values.map((v, i) => {
    const prev = values[i - 1] ?? v;
    const next = values[i + 1] ?? v;
    return (prev + 2 * v + next) / 4;
  });
}

function wristSpeeds(samples, wristIndex, width, height) {
  const raw = samples.map((sample, i) => {
    if (!sample.ok) return 0;
    let j = i - 1;
    while (j >= 0 && !samples[j].ok) j -= 1;
    if (j < 0) return 0;
    const dt = sample.t - samples[j].t;
    if (dt <= 0) return 0;
    const torso = torsoLength(sample.landmarks, width, height);
    if (!torso) return 0;
    const a = px(sample.landmarks[wristIndex], width, height);
    const b = px(samples[j].landmarks[wristIndex], width, height);
    return dist2d(a, b) / torso / dt;
  });
  return smooth(raw);
}

function farthestFrame(samples, indices, from, wristIndex, width, height) {
  let best = -1;
  let bestDist = -1;
  const origin = px(from.landmarks[wristIndex], width, height);
  for (const i of indices) {
    if (!samples[i].ok) continue;
    const d = dist2d(px(samples[i].landmarks[wristIndex], width, height), origin);
    if (d > bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

function detectSwingType(sample, hitWrist, hitShoulder, oppShoulder, width, height) {
  const lm = sample.landmarks;
  const wrist = px(lm[hitWrist], width, height);
  const nose = px(lm[NOSE], width, height);
  if (wrist.y < nose.y) return { type: "serve", confident: true };

  const a = px(lm[hitShoulder], width, height);
  const b = px(lm[oppShoulder], width, height);
  const shoulderSpan = dist2d(a, b);
  const torso = torsoLength(lm, width, height);
  // 옆에서 찍으면 어깨 폭이 좁아져 포핸드/백핸드를 가르기 어렵다
  if (!torso || shoulderSpan < torso * 0.45) return { type: "forehand", confident: false };
  const axis = { x: b.x - a.x, y: b.y - a.y };
  const along =
    ((wrist.x - a.x) * axis.x + (wrist.y - a.y) * axis.y) / (shoulderSpan * shoulderSpan);
  return { type: along > 0.55 ? "backhand" : "forehand", confident: true };
}

export function detectSwing(samples, width, height) {
  const usableCount = samples.filter((s) => s.ok).length;
  if (usableCount < 6) {
    return { error: "자세를 충분히 찾지 못했어요. 전신이 잘 보이는 영상을 다시 선택해 주세요." };
  }

  const left = wristSpeeds(samples, L_WRIST, width, height);
  const right = wristSpeeds(samples, R_WRIST, width, height);
  const leftPeak = Math.max(...left);
  const rightPeak = Math.max(...right);
  const hand = leftPeak > rightPeak ? "left" : "right";
  const speeds = hand === "left" ? left : right;
  const peak = Math.max(leftPeak, rightPeak);
  if (peak < MIN_PEAK_SPEED) {
    return { error: "스윙 동작을 찾지 못했어요. 스윙이 한 번 이상 담긴 영상을 선택해 주세요." };
  }

  const hitWrist = hand === "left" ? L_WRIST : R_WRIST;
  const hitShoulder = hand === "left" ? L_SHOULDER : R_SHOULDER;
  const oppShoulder = hand === "left" ? R_SHOULDER : L_SHOULDER;

  let impact = speeds.indexOf(peak);
  while (impact >= 0 && !samples[impact].ok) impact -= 1; // 안전장치
  if (impact < 0) return { error: "스윙 동작을 찾지 못했어요." };

  const tImpact = samples[impact].t;
  const indices = samples.map((_, i) => i);

  const before = indices.filter(
    (i) => i < impact && samples[i].t >= tImpact - 1.2 && samples[i].ok,
  );
  const back = before.length
    ? farthestFrame(samples, before, samples[impact], hitWrist, width, height)
    : -1;

  const readyCandidates = indices.filter(
    (i) => (back < 0 || i < back) && samples[i].t >= tImpact - 1.8 && samples[i].ok,
  );
  const ready = readyCandidates.length ? readyCandidates[0] : back;

  const after = indices.filter(
    (i) => i > impact && samples[i].t <= tImpact + 0.6 && samples[i].ok,
  );
  const follow = after.length
    ? farthestFrame(samples, after, samples[impact], hitWrist, width, height)
    : impact;

  if (back < 0) {
    return { error: "백스윙 구간을 찾지 못했어요. 스윙 전 준비 동작부터 담아 주세요." };
  }

  const guess = detectSwingType(samples[impact], hitWrist, hitShoulder, oppShoulder, width, height);

  return {
    hand,
    hitWrist,
    hitShoulder,
    guess,
    phases: { ready, back, impact, follow },
  };
}

// ---------- 지표와 피드백 ----------
function world(sample) {
  return sample.world ?? sample.landmarks;
}

export function kneeBend(sample) {
  if (!sample?.ok || !kneesVisible(sample.landmarks)) return null;
  const w = world(sample);
  const left = angle3(w[23], w[25], w[27]);
  const right = angle3(w[24], w[26], w[28]);
  return 180 - (left + right) / 2;
}

export function elbowAngle(sample, hand) {
  const w = world(sample);
  return hand === "left" ? angle3(w[11], w[13], w[15]) : angle3(w[12], w[14], w[16]);
}

export function trunkLean(sample) {
  const w = world(sample);
  const midShoulder = {
    x: (w[11].x + w[12].x) / 2,
    y: (w[11].y + w[12].y) / 2,
    z: ((w[11].z ?? 0) + (w[12].z ?? 0)) / 2,
  };
  const midHip = {
    x: (w[23].x + w[24].x) / 2,
    y: (w[23].y + w[24].y) / 2,
    z: ((w[23].z ?? 0) + (w[24].z ?? 0)) / 2,
  };
  const v = sub(midShoulder, midHip);
  const length = norm(v);
  if (!length) return 0;
  return deg(Math.acos(Math.min(1, Math.abs(v.y) / length)));
}

export function shoulderYaw(sample) {
  const w = world(sample);
  return yaw(w[L_SHOULDER], w[R_SHOULDER]);
}

const round = (n) => Math.round(n);

export function buildReport(data, choice = "auto") {
  const { samples, width, height } = data;
  const detected = detectSwing(samples, width, height);
  if (detected.error) return { error: detected.error };

  const { hand, hitWrist, hitShoulder, guess, phases } = detected;
  const type = choice === "auto" ? guess.type : choice;
  const { ready, back, impact, follow } = phases;
  const items = [];

  // 1) 무릎 굽힘 — 준비 자세(서브는 트로피 자세)
  const kneeFrame = type === "serve" ? back : ready;
  const knee = kneeBend(samples[kneeFrame]);
  if (knee !== null) {
    const good = knee >= 15;
    items.push({
      key: "knee",
      title: type === "serve" ? "무릎 굽힘 (트로피 자세)" : "무릎 준비 자세",
      phase: type === "serve" ? "back" : "ready",
      frame: kneeFrame,
      value: `${round(knee)}°`,
      good,
      detail: good
        ? "무릎을 충분히 굽혀 힘을 모을 준비가 돼 있어요."
        : "무릎이 많이 펴져 있어서 하체 힘을 쓰기 어려워요.",
      cue: good
        ? "이 낮은 자세를 샷마다 유지해 보세요."
        : type === "serve"
          ? "토스 전에 무릎을 더 굽혔다가 밀어 올리며 쳐 보세요."
          : "스플릿 스텝 후 무릎을 살짝 더 굽혀 보세요.",
    });
  }

  // 2) 어깨 턴 — 그라운드 스트로크
  if (type !== "serve" && ready !== back) {
    const turn = angleDiff(shoulderYaw(samples[ready]), shoulderYaw(samples[back]));
    const good = turn >= 30;
    items.push({
      key: "turn",
      title: "어깨 회전",
      phase: "back",
      frame: back,
      value: `${round(turn)}°`,
      good,
      detail: good
        ? "백스윙에서 어깨를 충분히 돌려 주고 있어요."
        : "백스윙에서 어깨 회전이 부족해 팔로만 치기 쉬워요.",
      cue: good
        ? "회전한 어깨의 힘을 임팩트까지 이어 보세요."
        : "공이 오면 바로 어깨부터 옆으로 돌려 보세요.",
    });
  }

  // 3) 임팩트 팔꿈치 각도
  const elbow = elbowAngle(samples[impact], hand);
  const elbowRange = type === "serve" ? [155, 181] : type === "backhand" ? [120, 176] : [130, 171];
  const elbowGood = elbow >= elbowRange[0] && elbow <= elbowRange[1];
  items.push({
    key: "elbow",
    title: "임팩트 팔꿈치",
    phase: "impact",
    frame: impact,
    value: `${round(elbow)}°`,
    good: elbowGood,
    detail: elbowGood
      ? "임팩트 때 팔이 알맞게 펴져 있어요."
      : elbow < elbowRange[0]
        ? type === "serve"
          ? "임팩트 때 팔이 덜 펴져서 타점이 낮아져요."
          : "임팩트 때 팔꿈치가 많이 접혀 있어요."
        : "임팩트 때 팔이 너무 뻣뻣하게 펴져 있어요.",
    cue: elbowGood
      ? "지금의 팔 모양을 기억해 두세요."
      : elbow < elbowRange[0]
        ? type === "serve"
          ? "공을 최대한 높은 곳에서 팔을 뻗어 맞혀 보세요."
          : "공과 몸 사이 거리를 벌려 팔을 조금 더 펴 보세요."
        : "팔꿈치를 살짝 여유 있게 굽혀 충격을 흡수해 보세요.",
  });

  // 4) 임팩트 몸통 기울기
  const lean = trunkLean(samples[impact]);
  const leanLimit = type === "serve" ? 25 : 15;
  const leanGood = lean < leanLimit;
  items.push({
    key: "lean",
    title: "임팩트 몸통 기울기",
    phase: "impact",
    frame: impact,
    value: `${round(lean)}°`,
    good: leanGood,
    detail: leanGood
      ? "몸통이 안정적으로 서 있어서 중심이 잘 잡혀요."
      : "몸통이 많이 기울어 균형이 흔들릴 수 있어요.",
    cue: leanGood
      ? "이 균형을 팔로스루까지 유지해 보세요."
      : "무릎을 굽혀 높이를 맞추고 상체는 곧게 세워 보세요.",
  });

  // 5) 타점 높이, 6) 팔로스루 — 그라운드 스트로크
  if (type !== "serve") {
    const lm = samples[impact].landmarks;
    const wrist = px(lm[hitWrist], width, height);
    const shoulder = px(lm[hitShoulder], width, height);
    const hipSide = hitShoulder === L_SHOULDER ? L_HIP : R_HIP;
    const hip = px(lm[hipSide], width, height);
    const span = hip.y - shoulder.y;
    if (span > 0) {
      const r = (wrist.y - shoulder.y) / span;
      const label = r < 0.35 ? "높음" : r <= 1.15 ? "적정" : "낮음";
      items.push({
        key: "contact",
        title: "타점 높이",
        phase: "impact",
        frame: impact,
        value: label,
        good: label === "적정",
        detail:
          label === "적정"
            ? "허리~가슴 사이의 안정적인 높이에서 맞히고 있어요."
            : label === "높음"
              ? "타점이 어깨 근처로 높아서 힘을 싣기 어려워요."
              : "타점이 무릎 가까이로 낮아 공을 퍼 올리게 돼요.",
        cue:
          label === "적정"
            ? "같은 높이에서 맞히도록 발 위치를 맞춰 보세요."
            : label === "높음"
              ? "공이 떨어질 때까지 한 걸음 물러서 기다려 보세요."
              : "무릎을 굽혀 라켓 높이를 공에 맞춰 보세요.",
      });
    }

    const torso = torsoLength(lm, width, height);
    const followLm = samples[follow].landmarks;
    const followWrist = px(followLm[hitWrist], width, height);
    const followShoulder = px(followLm[hitShoulder], width, height);
    if (torso && follow !== impact) {
      const f = (followWrist.y - followShoulder.y) / torso;
      const good = f <= 0.25;
      items.push({
        key: "follow",
        title: "팔로스루 높이",
        phase: "follow",
        frame: follow,
        value: good ? "어깨 이상" : "낮음",
        good,
        detail: good
          ? "스윙을 어깨 높이 이상까지 끝까지 가져가고 있어요."
          : "스윙이 일찍 끝나서 공에 힘이 덜 실려요.",
        cue: good
          ? "반대편 어깨 위까지 부드럽게 마무리해 보세요."
          : "임팩트 후에도 라켓을 반대쪽 어깨 위까지 던지듯 끝내 보세요.",
      });
    }
  }

  const goodCount = items.filter((item) => item.good).length;
  const headline =
    goodCount === items.length
      ? "자세가 아주 좋아요!"
      : goodCount >= items.length / 2
        ? "좋은 흐름이에요!"
        : "고칠 포인트를 찾았어요.";

  return {
    type,
    guess,
    hand,
    phases,
    items,
    goodCount,
    headline,
  };
}
