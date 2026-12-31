// 기준 영상(유튜브 등)과 내 영상의 스윙을 비교하고, 기준에 가까워지는 방법을 만든다 (UI 의존 없음)
import {
  SKELETON,
  angleDiff,
  detectSwing,
  elbowAngle,
  kneeBend,
  shoulderYaw,
  torsoLength,
  trunkLean,
} from "./analysis.js";

const L_SHOULDER = 11;
const L_HIP = 23;
const R_HIP = 24;
const MIN_VISIBILITY = 0.3;

const px = (p, w, h) => ({ x: p.x * w, y: p.y * h });
const round = (n) => Math.round(n);

// ---------- 영상 하나에서 비교용 수치 뽑기 ----------
function measure(data, type) {
  const detected = detectSwing(data.samples, data.width, data.height);
  if (detected.error) return { error: detected.error };

  const { samples, width, height } = data;
  const { hand, hitWrist, hitShoulder, phases, guess } = detected;
  const { ready, back, impact, follow } = phases;
  const values = {};

  values.knee = kneeBend(samples[type === "serve" ? back : ready]);
  values.turn =
    type !== "serve" && ready !== back
      ? angleDiff(shoulderYaw(samples[ready]), shoulderYaw(samples[back]))
      : null;
  values.elbow = elbowAngle(samples[impact], hand);
  values.lean = trunkLean(samples[impact]);

  if (type !== "serve") {
    const lm = samples[impact].landmarks;
    const wrist = px(lm[hitWrist], width, height);
    const shoulder = px(lm[hitShoulder], width, height);
    const hip = px(lm[hitShoulder === L_SHOULDER ? L_HIP : R_HIP], width, height);
    const span = hip.y - shoulder.y;
    values.contact = span > 0 ? (wrist.y - shoulder.y) / span : null;

    const torso = torsoLength(lm, width, height);
    const followLm = samples[follow].landmarks;
    values.follow =
      torso && follow !== impact
        ? (px(followLm[hitWrist], width, height).y - px(followLm[hitShoulder], width, height).y) / torso
        : null;
  }
  values.tempo = samples[impact].t - samples[back].t;

  return { hand, guess, phases, values };
}

// ---------- 비교 항목 정의 ----------
const contactLabel = (r) => (r < 0.35 ? "높음" : r <= 1.15 ? "적정" : "낮음");

// diff = 내 값 - 기준 값. 허용 오차(tol) 안이면 "비슷함"
const METRICS = [
  {
    key: "knee",
    title: (type) => (type === "serve" ? "무릎 굽힘 (트로피 자세)" : "무릎 준비 자세"),
    phase: (type) => (type === "serve" ? "back" : "ready"),
    tol: 8,
    text: (v) => `${round(v)}°`,
    advice: (d, type) =>
      d < 0
        ? `기준 영상보다 무릎이 약 ${round(-d)}° 덜 굽혀져 있어요. ${
            type === "serve" ? "토스 전에" : "스플릿 스텝 후"
          } 무릎을 더 낮춰 하체 힘을 모아 보세요.`
        : `기준 영상보다 무릎을 약 ${round(d)}° 더 깊게 굽히고 있어요. 너무 낮으면 일어서며 치기 어려우니 조금 높여 보세요.`,
  },
  {
    key: "turn",
    title: () => "어깨 회전 (준비 → 백스윙)",
    phase: () => "back",
    tol: 10,
    text: (v) => `${round(v)}°`,
    advice: (d) =>
      d < 0
        ? `어깨가 기준보다 약 ${round(-d)}° 덜 돌아가요. 공이 오면 팔보다 어깨를 먼저 옆으로 돌려 백스윙을 시작해 보세요.`
        : `어깨를 기준보다 약 ${round(d)}° 더 돌리고 있어요. 회전이 크면 타이밍이 늦어질 수 있으니 기준 영상의 크기에 맞춰 보세요.`,
  },
  {
    key: "elbow",
    title: () => "임팩트 팔꿈치 각도",
    phase: () => "impact",
    tol: 10,
    text: (v) => `${round(v)}°`,
    advice: (d) =>
      d < 0
        ? `임팩트에서 팔꿈치가 기준보다 약 ${round(-d)}° 더 접혀 있어요. 공과 몸 사이 거리를 조금 벌려 팔을 더 펴서 맞혀 보세요.`
        : `임팩트에서 팔이 기준보다 약 ${round(d)}° 더 뻗어 있어요. 팔꿈치에 여유를 주고 몸 가까이에서 맞혀 보세요.`,
  },
  {
    key: "lean",
    title: () => "임팩트 몸통 기울기",
    phase: () => "impact",
    tol: 6,
    text: (v) => `${round(v)}°`,
    advice: (d) =>
      d > 0
        ? `상체가 기준보다 약 ${round(d)}° 더 기울어요. 무릎을 굽혀 높이를 맞추고 상체를 곧게 세워 중심을 잡아 보세요.`
        : `기준 영상은 임팩트에서 몸통을 약 ${round(-d)}° 더 기울여 힘을 싣고 있어요. 공 쪽으로 체중을 조금 더 실어 보세요.`,
  },
  {
    key: "contact",
    title: () => "타점 높이",
    phase: () => "impact",
    tol: 0.2,
    text: (v) => contactLabel(v),
    advice: (d) =>
      d > 0
        ? "기준 영상보다 낮은 곳에서 공을 맞히고 있어요. 무릎을 굽혀 라켓 높이를 공에 맞추고, 공이 너무 떨어지기 전에 맞혀 보세요."
        : "기준 영상보다 높은 곳에서 맞히고 있어요. 한 걸음 물러서 공이 허리~가슴 높이로 내려올 때까지 기다려 보세요.",
  },
  {
    key: "follow",
    title: () => "팔로스루 높이",
    phase: () => "follow",
    tol: 0.25,
    text: (v) => (v <= 0.25 ? "어깨 이상" : "낮음"),
    advice: (d) =>
      d > 0
        ? "기준 영상보다 스윙이 일찍 끝나요. 임팩트 후에도 라켓을 반대쪽 어깨 위까지 던지듯 끝까지 가져가 보세요."
        : "기준 영상보다 팔로스루가 더 높아요. 기준처럼 몸 앞에서 자연스럽게 감아 마무리해 보세요.",
  },
  {
    key: "tempo",
    title: () => "백스윙 → 임팩트 시간",
    phase: () => "impact",
    tol: 0.1,
    text: (v) => `${v.toFixed(2)}초`,
    advice: (d) =>
      d > 0
        ? `백스윙에서 임팩트까지 기준보다 ${d.toFixed(2)}초 더 걸려요. 백스윙을 간결하게 하고 하체·몸통 회전으로 빠르게 이어 보세요.`
        : `기준보다 ${(-d).toFixed(2)}초 빠르게 휘두르고 있어요. 서두르지 말고 기준처럼 백스윙을 충분히 한 뒤 가속해 보세요.`,
    note: "기준 영상이 슬로모션이면 이 항목은 참고만 하세요.",
  },
];

// ---------- 두 영상 비교 ----------
export function compareSwings(refData, myData, choice = "auto") {
  const refGuess = detectSwing(refData.samples, refData.width, refData.height);
  if (refGuess.error) return { error: `기준 영상: ${refGuess.error}` };
  const type = choice === "auto" ? refGuess.guess.type : choice;

  const ref = measure(refData, type);
  const mine = measure(myData, type);
  if (mine.error) return { error: `내 영상: ${mine.error}` };

  const metrics = [];
  for (const def of METRICS) {
    const a = ref.values[def.key];
    const b = mine.values[def.key];
    if (a == null || b == null) continue;
    const diff = b - a;
    const severity = Math.abs(diff) / def.tol;
    const close = severity <= 1;
    metrics.push({
      key: def.key,
      title: def.title(type),
      phase: def.phase(type),
      refText: def.text(a),
      mineText: def.text(b),
      diff,
      severity,
      close,
      note: def.note,
      advice: close ? "기준 영상과 비슷해요. 지금 움직임을 유지하세요." : def.advice(diff, type),
    });
  }

  // 차이가 큰 순서로 가장 먼저 고칠 점
  const priorities = metrics
    .filter((m) => !m.close)
    .sort((x, y) => y.severity - x.severity)
    .slice(0, 3);

  return {
    type,
    guess: refGuess.guess,
    ref: { hand: ref.hand, phases: ref.phases },
    mine: { hand: mine.hand, phases: mine.phases },
    mirrored: ref.hand !== mine.hand, // 라켓 잡는 손이 다르면 기준 자세를 좌우 반전해서 겹친다
    metrics,
    priorities,
    closeCount: metrics.filter((m) => m.close).length,
  };
}

// ---------- 내 프레임 위에 기준 자세를 겹치기 ----------
// 골반 중심을 맞추고 몸통 길이로 크기를 맞춘 기준 영상의 뼈대 선분(내 프레임 0~1 좌표)을 돌려준다.
export function referenceOverlay(refData, refIndex, myData, myIndex, mirrored) {
  const a = refData.samples[refIndex]?.landmarks;
  const b = myData.samples[myIndex]?.landmarks;
  if (!a || !b) return null;

  const refTorso = torsoLength(a, refData.width, refData.height);
  const myTorso = torsoLength(b, myData.width, myData.height);
  if (!refTorso || !myTorso) return null;

  const hipCenter = (lm, w, h) => ({
    x: ((lm[L_HIP].x + lm[R_HIP].x) / 2) * w,
    y: ((lm[L_HIP].y + lm[R_HIP].y) / 2) * h,
  });
  const refHip = hipCenter(a, refData.width, refData.height);
  const myHip = hipCenter(b, myData.width, myData.height);
  const scale = myTorso / refTorso;

  const map = (point) => {
    const dx = (point.x * refData.width - refHip.x) * scale * (mirrored ? -1 : 1);
    const dy = (point.y * refData.height - refHip.y) * scale;
    return [(myHip.x + dx) / myData.width, (myHip.y + dy) / myData.height];
  };
  const visible = (i) => (a[i].visibility ?? 0) > MIN_VISIBILITY;

  return SKELETON.filter(([i, j]) => visible(i) && visible(j)).map(([i, j]) => ({
    key: `${i}-${j}`,
    from: map(a[i]),
    to: map(a[j]),
  }));
}

// ---------- 수정 그림: 내 자세 vs 목표 자세(기준 자세를 내 몸 비율로 맞춤) ----------
const swapSide = (i) => (i % 2 === 1 ? i + 1 : i - 1); // 왼쪽(홀수)↔오른쪽(짝수)
const LIMBS = [
  [11, 13, 15], [12, 14, 16], // 어깨 → 팔꿈치 → 손목
  [23, 25, 27], [24, 26, 28], // 엉덩이 → 무릎 → 발목
];

// 기준 자세의 각 뼈 방향을 그대로 쓰고, 뼈 길이는 내 몸 것을 써서 "내가 이렇게 움직이면"의 모습을 만든다.
export function correctionPose(refData, refIndex, myData, myIndex, mirrored) {
  const a = refData.samples[refIndex]?.landmarks;
  const b = myData.samples[myIndex]?.landmarks;
  if (!a || !b) return null;

  const A = (i) => ({ x: a[mirrored ? swapSide(i) : i].x * refData.width, y: a[mirrored ? swapSide(i) : i].y * refData.height });
  const B = (i) => ({ x: b[i].x * myData.width, y: b[i].y * myData.height });
  const mid = (f, i, j) => ({ x: (f(i).x + f(j).x) / 2, y: (f(i).y + f(j).y) / 2 });
  const sign = mirrored ? -1 : 1;
  const dir = (p, q) => {
    const dx = (q.x - p.x) * sign;
    const dy = q.y - p.y;
    const l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  };
  const len = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
  const place = (from, d, l) => ({ x: from.x + d.x * l, y: from.y + d.y * l });

  const refP = mid(A, 23, 24);
  const refS = mid(A, 11, 12);
  const myP = mid(B, 23, 24);
  const myS = mid(B, 11, 12);

  const target = { P: myP };
  target.S = place(myP, dir(refP, refS), len(myP, myS));
  for (const i of [11, 12]) target[i] = place(target.S, dir(refS, A(i)), len(myS, B(i)));
  for (const i of [23, 24]) target[i] = place(myP, dir(refP, A(i)), len(myP, B(i)));
  for (const [root, mid1, end] of LIMBS) {
    target[mid1] = place(target[root], dir(A(root), A(mid1)), len(B(root), B(mid1)));
    target[end] = place(target[mid1], dir(A(mid1), A(end)), len(B(mid1), B(end)));
  }

  const mine = { P: myP, S: myS };
  for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) mine[i] = B(i);
  const torso = len(myP, myS);
  const visible = (i) => (b[i].visibility ?? 0) > MIN_VISIBILITY;
  return { mine, target, torso, visible };
}

// 항목별로 화살표를 그릴 관절(라켓 든 쪽 기준)
export function focusJoints(key, hand) {
  const [shoulder, elbow, wrist] = hand === "left" ? [11, 13, 15] : [12, 14, 16];
  switch (key) {
    case "knee": return [25, 26];
    case "turn": return [11, 12];
    case "lean": return [11, 12];
    case "elbow": return [elbow, wrist];
    case "contact": return [wrist];
    case "follow": return [wrist];
    default: return [shoulder];
  }
}

// ---------- AI 시각 분석용 핵심 장면 고르기 ----------
// 4개 구간(준비·백스윙·임팩트·팔로스루)을 반드시 포함하고, 남는 자리는 이미 고른 장면에서 가장 먼 프레임으로 채워
// 스윙 전체를 고르게 훑는다. count 는 5~10.
export function keyFrameIndices(data, phases, count) {
  const base = [phases.ready, phases.back, phases.impact, phases.follow];
  const picked = new Set(base);
  const lo = Math.min(...base);
  const hi = Math.max(...base);
  const target = Math.min(count, hi - lo + 1);
  while (picked.size < target) {
    let best = -1;
    let bestDist = -1;
    for (let i = lo; i <= hi; i += 1) {
      if (picked.has(i) || !data.samples[i]) continue;
      let dist = Infinity;
      for (const p of picked) dist = Math.min(dist, Math.abs(i - p));
      if (dist > bestDist) { bestDist = dist; best = i; }
    }
    if (best < 0) break;
    picked.add(best);
  }
  return [...picked].sort((a, b) => a - b);
}
