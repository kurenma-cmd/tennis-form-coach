// 유명 선수 스윙폼 "그림자" 모델
//
// 실제 선수의 모션캡처 데이터가 아니라, 스윙 종류별 기준 자세(준비·백스윙·임팩트·팔로스루)에
// 선수별 스타일 특성(어깨 회전량, 무릎 굽힘, 피니시 높이, 백핸드 방식)을 반영한 참고용 모델이다.
// 사용자 영상에서 감지한 구간 시점과 몸 위치·크기·촬영 각도에 맞춰 영상 위에 덧씌운다.

import { shoulderYaw, torsoLength } from "./analysis.js";

export const PLAYERS = [
  { id: "djokovic", name: "노바크 조코비치", country: "세르비아", tour: "ATP", hand: "오른손", backhand: "two",
    style: "깊은 무릎 굽힘과 유연한 어깨 회전", traits: { turn: 1.05, knee: 1.2, finish: 1.0 } },
  { id: "sinner", name: "야닉 시너", country: "이탈리아", tour: "ATP", hand: "오른손", backhand: "two",
    style: "간결한 백스윙과 강한 몸통 회전", traits: { turn: 1.1, knee: 1.0, finish: 0.9 } },
  { id: "alcaraz", name: "카를로스 알카라스", country: "스페인", tour: "ATP", hand: "오른손", backhand: "two",
    style: "크게 휘두르는 스윙과 높은 피니시", traits: { turn: 1.1, knee: 1.1, finish: 1.15 } },
  { id: "federer", name: "로저 페더러", country: "스위스", tour: "ATP", hand: "오른손", backhand: "one",
    style: "부드러운 흐름과 한 손 백핸드", traits: { turn: 1.0, knee: 0.9, finish: 1.05 } },
  { id: "nadal", name: "라파엘 나달", country: "스페인", tour: "ATP", hand: "왼손", backhand: "two",
    style: "강한 탑스핀과 어깨 위로 감는 피니시", traits: { turn: 1.0, knee: 1.0, finish: 1.25 } },
  { id: "rybakina", name: "엘레나 리바키나", country: "카자흐스탄", tour: "WTA", hand: "오른손", backhand: "two",
    style: "큰 키를 살린 플랫하고 간결한 스윙", traits: { turn: 0.95, knee: 0.85, finish: 0.95 } },
  { id: "swiatek", name: "이가 시비옹테크", country: "폴란드", tour: "WTA", hand: "오른손", backhand: "two",
    style: "하체를 쓰는 강한 탑스핀", traits: { turn: 1.05, knee: 1.15, finish: 1.15 } },
  { id: "sabalenka", name: "아리나 사발렌카", country: "벨라루스", tour: "WTA", hand: "오른손", backhand: "two",
    style: "큰 회전을 쓰는 파워 스트로크", traits: { turn: 1.15, knee: 1.0, finish: 1.0 } },
  { id: "gauff", name: "코코 가우프", country: "미국", tour: "WTA", hand: "오른손", backhand: "two",
    style: "탄탄한 하체와 안정적인 밸런스", traits: { turn: 1.0, knee: 1.1, finish: 1.0 } },
  { id: "williams", name: "세리나 윌리엄스", country: "미국", tour: "WTA", hand: "오른손", backhand: "two",
    style: "폭발적인 하체 활용과 파워", traits: { turn: 1.1, knee: 1.15, finish: 1.0 } },
];

// ---------- 기준 자세 (오른손잡이 기준) ----------
// sy/hy: 어깨/골반 회전(°, +는 플레이어의 오른쪽으로 돌림, 0은 네트를 정면으로 봄)
// knee: 무릎 굽힘(°), stance: 다리 벌림, step: 왼발을 앞으로 내딛는 정도
// tilt: 어깨 기울기(°, +는 오른쪽 어깨가 낮음), lf/ls: 상체 앞/옆 기울기(°)
// rUA/rFA/lUA/lFA: 오른/왼팔 윗팔·아랫팔 방향 [옆(+왼쪽), 아래, 앞] — 어깨 기준 좌표
const DEFAULT = {
  sy: 0, hy: 0, knee: 28, stance: 0.32, step: 0, tilt: 0, lf: 6, ls: 0,
  rUA: [-0.25, 1, 0.15], rFA: [0.35, 0.2, 1],
  lUA: [0.25, 1, 0.15], lFA: [-0.3, 0.2, 1],
};
const pose = (o) => ({ ...DEFAULT, ...o });

const READY = pose({});

const FOREHAND = [
  READY,
  pose({ sy: 80, hy: 50, knee: 36, stance: 0.4, tilt: 6, lf: 4,
    rUA: [-1, 0.35, -0.15], rFA: [-0.2, -0.3, -0.9], lUA: [0.5, 0.6, 0.5], lFA: [1, 0.05, 0.2] }),
  pose({ sy: 25, hy: -10, knee: 30, stance: 0.42, tilt: 10, lf: 8,
    rUA: [-0.5, 0.75, 0.55], rFA: [0, 0.2, 1], lUA: [1, 0.45, -0.25], lFA: [1, 0.15, -0.3] }),
  pose({ sy: -70, hy: -45, knee: 22, stance: 0.4, tilt: -6, lf: 6,
    rUA: [0.55, -0.1, 0.75], rFA: [0.75, -0.55, 0.3], lUA: [0.9, 0.5, -0.4], lFA: [0.4, 0.4, 0.8] }),
];

const BACKHAND_TWO = [
  READY,
  pose({ sy: -80, hy: -50, knee: 36, stance: 0.4, tilt: -4, lf: 4,
    rUA: [0.45, 0.7, 0.2], rFA: [0.95, 0.1, -0.25], lUA: [0.75, 0.6, 0.1], lFA: [0.95, 0.1, -0.3] }),
  pose({ sy: -15, hy: 15, knee: 30, stance: 0.42, lf: 8,
    rUA: [0.05, 0.75, 0.65], rFA: [0.1, 0.1, 1], lUA: [0.25, 0.75, 0.6], lFA: [-0.1, 0.1, 1] }),
  pose({ sy: 60, hy: 40, knee: 22, stance: 0.4, lf: 6,
    rUA: [-0.45, 0.2, 0.85], rFA: [-0.35, -0.8, 0.35], lUA: [0.05, 0.5, 0.85], lFA: [-0.5, -0.7, 0.4] }),
];

const BACKHAND_ONE = [
  READY,
  pose({ sy: -85, hy: -50, knee: 36, stance: 0.4, lf: 4,
    rUA: [0.5, 0.65, 0.25], rFA: [0.95, 0.15, -0.3], lUA: [0.7, 0.5, 0.2], lFA: [0.8, 0.3, 0.4] }),
  pose({ sy: -25, hy: 10, knee: 30, stance: 0.45, lf: 8,
    rUA: [0.05, 0.55, 0.85], rFA: [0, 0.1, 1], lUA: [0.95, 0.2, -0.4], lFA: [1, 0.05, -0.2] }),
  pose({ sy: 35, hy: 25, knee: 22, stance: 0.4, lf: 6,
    rUA: [-0.3, 0, 0.95], rFA: [-0.1, -0.5, 0.85], lUA: [0.95, 0.2, -0.4], lFA: [1, 0.05, -0.2] }),
];

const SERVE = [
  pose({ sy: 70, hy: 70, knee: 14, stance: 0.42, step: 0.3, lf: 2,
    rUA: [-0.2, 1, 0.1], rFA: [0.1, 0.8, 0.55], lUA: [0.25, 0.6, 0.7], lFA: [0, 0, 1] }),
  pose({ sy: 90, hy: 70, knee: 55, stance: 0.42, step: 0.3, tilt: 25, lf: -8,
    rUA: [-1, 0.1, 0], rFA: [0.05, -1, -0.25], lUA: [0.2, -1, 0.15], lFA: [0, -1, 0.2] }),
  pose({ sy: 10, hy: 0, knee: 6, stance: 0.25, tilt: -25, lf: 12,
    rUA: [-0.15, -1, 0.3], rFA: [-0.1, -1, 0.4], lUA: [0.25, 0.85, 0.6], lFA: [-0.5, 0.15, 0.85] }),
  pose({ sy: -50, hy: -40, knee: 26, stance: 0.35, step: -0.2, lf: 18,
    rUA: [0.6, 0.8, 0.5], rFA: [0.8, 0.5, 0.3], lUA: [0.95, 0.3, -0.2], lFA: [0.8, 0.5, 0] }),
];

// ---------- 벡터 도우미 ----------
const RAD = Math.PI / 180;
const unit = (v) => {
  const n = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / n, y: v.y / n, z: v.z / n };
};
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
// 수직축 회전. 회전 후 어깨선(왼→오른) 방향각이 deg만큼 줄어든다.
export const rotY = (v, deg) => {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c };
};
// 좌표계: x=화면 오른쪽, y=아래, z=카메라에서 멀어지는 방향. 기본 자세는 카메라를 정면으로 본다.
const local = ([side, down, fwd]) => unit({ x: side, y: down, z: -fwd });

const NUM_KEYS = ["sy", "hy", "knee", "stance", "step", "tilt", "lf", "ls"];
const VEC_KEYS = ["rUA", "rFA", "lUA", "lFA"];

function mixPose(a, b, u) {
  const out = {};
  for (const k of NUM_KEYS) out[k] = a[k] + (b[k] - a[k]) * u;
  for (const k of VEC_KEYS) out[k] = a[k].map((v, i) => v + (b[k][i] - v) * u);
  return out;
}

const BONE = {
  shoulderHalf: 0.39, hipHalf: 0.25, upperArm: 0.62, foreArm: 0.58,
  thigh: 0.95, shin: 0.95, neck: 0.4,
};

// 몸통 길이(엉덩이 중심→어깨 중심)를 1로 한 3D 골격
export function buildBody(p) {
  const lean = (p.lf ?? 0) * RAD;
  const side = (p.ls ?? 0) * RAD;
  const up = rotY(
    unit({ x: Math.sin(side), y: -Math.cos(lean) * Math.cos(side), z: -Math.sin(lean) }),
    (p.sy + p.hy) / 2,
  );
  const tilt = p.tilt * RAD;
  const shoulderDir = unit({
    x: Math.cos(p.sy * RAD) * Math.cos(tilt),
    y: -Math.sin(tilt),
    z: -Math.sin(p.sy * RAD) * Math.cos(tilt),
  });
  const hipDir = { x: Math.cos(p.hy * RAD), y: 0, z: -Math.sin(p.hy * RAD) };

  const sm = up;
  const rSh = add(sm, mul(shoulderDir, -BONE.shoulderHalf));
  const lSh = add(sm, mul(shoulderDir, BONE.shoulderHalf));
  const rHip = mul(hipDir, -BONE.hipHalf);
  const lHip = mul(hipDir, BONE.hipHalf);

  const arm = (shoulder, ua, fa) => {
    const elbow = add(shoulder, mul(rotY(local(ua), p.sy), BONE.upperArm));
    const wrist = add(elbow, mul(rotY(local(fa), p.sy), BONE.foreArm));
    return [elbow, wrist];
  };
  const [rEl, rWr] = arm(rSh, p.rUA, p.rFA);
  const [lEl, lWr] = arm(lSh, p.lUA, p.lFA);

  const flex = (p.knee / 2) * RAD;
  const leg = (hip, sideSign, stepSign) => {
    const spread = sideSign * p.stance;
    const step = stepSign * p.step;
    const thigh = rotY(unit({ x: spread, y: Math.cos(flex), z: -(Math.sin(flex) + step) }), p.hy);
    const knee = add(hip, mul(thigh, BONE.thigh));
    const shin = rotY(
      unit({ x: spread * 0.9, y: Math.cos(flex), z: -(-Math.sin(flex) + step * 0.5) }),
      p.hy,
    );
    return [knee, add(knee, mul(shin, BONE.shin))];
  };
  const [rKn, rAn] = leg(rHip, -1, -1);
  const [lKn, lAn] = leg(lHip, 1, 1);

  return {
    rSh, lSh, rEl, lEl, rWr, lWr, rHip, lHip, rKn, lKn, rAn, lAn,
    head: add(sm, mul(up, BONE.neck)),
  };
}

// 좌우를 뒤집고 이름도 바꿔 왼손잡이용 자세를 만든다 (해부학적 좌/우 이름 유지)
function mirrorBody(body) {
  const out = {};
  for (const [name, v] of Object.entries(body)) {
    const swapped =
      name.startsWith("r") ? `l${name.slice(1)}` : name.startsWith("l") ? `r${name.slice(1)}` : name;
    out[swapped] = { x: -v.x, y: v.y, z: v.z };
  }
  return out;
}

export const yawOf = (body) =>
  Math.atan2(body.rSh.z - body.lSh.z, body.rSh.x - body.lSh.x) / RAD;

// ---------- 실제 선수 데이터 (public/pros/<선수>/<스윙>.json) ----------
export const JOINTS = [
  "rSh", "lSh", "rEl", "lEl", "rWr", "lWr", "rHip", "lHip", "rKn", "lKn", "rAn", "lAn", "head",
];
export const PHASE_ORDER = ["ready", "back", "impact", "follow"];
const SEGMENTS = [ // [끝 관절, 기준 관절] — 기준 관절이 먼저 계산돼야 한다
  ["rEl", "rSh"], ["rWr", "rEl"], ["lEl", "lSh"], ["lWr", "lEl"],
  ["rKn", "rHip"], ["rAn", "rKn"], ["lKn", "lHip"], ["lAn", "lKn"],
];

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const lerp3 = (a, b, u) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u });
const lengthOf = (v) => Math.hypot(v.x, v.y, v.z);
const midpoint = (a, b) => mul(add(a, b), 0.5);

export function bodyFromRecorded(joints) {
  const body = {};
  for (const name of JOINTS) {
    const [x, y, z] = joints[name];
    body[name] = { x, y, z };
  }
  return body;
}

// 어깨/골반선처럼 회전하는 한 쌍은 방향각을 보간해 길이가 줄어들지 않게 한다
function mixPair(a, b, u, rName, lName, out) {
  const centerA = midpoint(a[rName], a[lName]);
  const centerB = midpoint(b[rName], b[lName]);
  const center = lerp3(centerA, centerB, u);
  const halfA = mul(sub(a[lName], a[rName]), 0.5);
  const halfB = mul(sub(b[lName], b[rName]), 0.5);
  const horizA = Math.hypot(halfA.x, halfA.z);
  const horizB = Math.hypot(halfB.x, halfB.z);
  const yawA = Math.atan2(halfA.z, halfA.x);
  let delta = Math.atan2(halfB.z, halfB.x) - yawA;
  if (delta > Math.PI) delta -= 2 * Math.PI;
  if (delta < -Math.PI) delta += 2 * Math.PI;
  const yaw = yawA + delta * u;
  const horiz = horizA + (horizB - horizA) * u;
  const half = { x: Math.cos(yaw) * horiz, y: halfA.y + (halfB.y - halfA.y) * u, z: Math.sin(yaw) * horiz };
  out[rName] = sub(center, half);
  out[lName] = add(center, half);
}

// 관절 사이 뼈 길이를 유지하면서 두 자세 사이를 보간한다
function mixBody(a, b, u) {
  const out = {};
  mixPair(a, b, u, "rSh", "lSh", out);
  mixPair(a, b, u, "rHip", "lHip", out);
  for (const [child, parent] of SEGMENTS) {
    const va = sub(a[child], a[parent]);
    const vb = sub(b[child], b[parent]);
    const la = lengthOf(va);
    const lb = lengthOf(vb);
    const direction = unit(lerp3(unit(va), unit(vb), u));
    out[child] = add(out[parent], mul(direction, la + (lb - la) * u));
  }
  const headA = sub(a.head, midpoint(a.rSh, a.lSh));
  const headB = sub(b.head, midpoint(b.rSh, b.lSh));
  out.head = add(midpoint(out.rSh, out.lSh), lerp3(headA, headB, u));
  return out;
}

const recordedCache = new Map();

function validRecorded(json) {
  return (
    json?.version === 1 &&
    (json.hand === "left" || json.hand === "right") &&
    Array.isArray(json.keys) &&
    json.keys.length === 4 &&
    json.keys.every((key) => JOINTS.every((name) => Array.isArray(key.joints?.[name]) && key.joints[name].length === 3))
  );
}

// 데이터가 없으면 null (개발 서버는 없는 파일에 HTML을 돌려주므로 JSON 여부도 확인한다)
export function fetchRecorded(playerId, swing) {
  const key = `${playerId}/${swing}`;
  if (!recordedCache.has(key)) {
    recordedCache.set(
      key,
      fetch(`${import.meta.env.BASE_URL}pros/${playerId}/${swing}.json`)
        .then(async (response) => {
          if (!response.ok || !(response.headers.get("content-type") ?? "").includes("json")) return null;
          const json = await response.json();
          return validRecorded(json) ? json : null;
        })
        .catch(() => null),
    );
  }
  return recordedCache.get(key);
}

export function keyPoses(type, player) {
  const base =
    type === "serve" ? SERVE : type === "backhand"
      ? player.backhand === "one" ? BACKHAND_ONE : BACKHAND_TWO
      : FOREHAND;
  const t = player.traits;
  return base.map((key, i) => {
    const p = { ...key, rUA: [...key.rUA], rFA: [...key.rFA], lUA: [...key.lUA], lFA: [...key.lFA] };
    p.knee = key.knee * t.knee;
    if (i > 0) {
      p.sy = key.sy * t.turn;
      p.hy = key.hy * t.turn;
    }
    if (i === 3 && type !== "serve") p.rFA[1] = key.rFA[1] - (t.finish - 1) * 2;
    return p;
  });
}

const smoothstep = (u) => u * u * (3 - 2 * u);

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// 사용 불가 프레임은 가까운 프레임 값으로 보간하고 3점 평균으로 부드럽게 한다
function fillAndSmooth(values) {
  const n = values.length;
  const known = values.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  if (!known.length) return null;
  const filled = values.map((v, i) => {
    if (v) return v;
    const prev = [...known].reverse().find((k) => k < i);
    const next = known.find((k) => k > i);
    if (prev === undefined) return values[next];
    if (next === undefined) return values[prev];
    const u = (i - prev) / (next - prev);
    return { x: values[prev].x + (values[next].x - values[prev].x) * u, y: values[prev].y + (values[next].y - values[prev].y) * u };
  });
  return filled.map((v, i) => {
    const a = filled[Math.max(0, i - 1)];
    const b = filled[Math.min(n - 1, i + 1)];
    return { x: (a.x + 2 * v.x + b.x) / 4, y: (a.y + 2 * v.y + b.y) / 4 };
  });
}

// 프레임별 그림자 좌표(영상 픽셀 기준)를 계산한다
export function computeGhost(data, report, player, recorded = null) {
  const { samples, width, height } = data;
  const { phases, hand, type } = report;
  // 실제 데이터가 있으면 그 기록을, 없으면 스타일 모델을 쓴다
  const sourceHand = recorded ? recorded.hand : "right";
  const mirrored = hand !== sourceHand;
  const keys = recorded
    ? recorded.keys.map((key) => bodyFromRecorded(key.joints))
    : keyPoses(type, player);
  const mix = recorded ? mixBody : mixPose;
  const toBody = recorded ? (item) => item : buildBody;
  const bodyOf = (item) => {
    const body = toBody(item);
    return mirrored ? mirrorBody(body) : body;
  };

  const frameIdx = [phases.ready, phases.back, phases.impact, phases.follow];

  // 촬영 각도: 네 구간에서 사용자 어깨선 방향과 기준 자세의 어깨선 방향 차이를 평균한다
  let sumSin = 0;
  let sumCos = 0;
  keys.forEach((key, i) => {
    const d = (yawOf(bodyOf(key)) - shoulderYaw(samples[frameIdx[i]])) * RAD;
    sumSin += Math.sin(d);
    sumCos += Math.cos(d);
  });
  const cameraYaw = Math.atan2(sumSin, sumCos) / RAD;

  // 크기: 스윙 구간 몸통 길이의 중앙값
  const from = Math.min(...frameIdx);
  const to = Math.max(...frameIdx);
  const lengths = [];
  samples.forEach((s, i) => {
    if (s.ok && i >= from && i <= to) lengths.push(torsoLength(s.landmarks, width, height));
  });
  if (!lengths.length) {
    samples.forEach((s) => s.ok && lengths.push(torsoLength(s.landmarks, width, height)));
  }
  const size = median(lengths);

  // 위치: 프레임별 엉덩이 중심
  const anchors = fillAndSmooth(
    samples.map((s) =>
      s.ok
        ? {
            x: ((s.landmarks[23].x + s.landmarks[24].x) / 2) * width,
            y: ((s.landmarks[23].y + s.landmarks[24].y) / 2) * height,
          }
        : null,
    ),
  );
  if (!anchors || !size) return null;

  // 사용자 구간 시점에 맞춘 기준 자세 타임라인
  const timeline = [];
  keys.forEach((key, i) => {
    while (timeline.length && timeline[timeline.length - 1].idx >= frameIdx[i]) timeline.pop();
    timeline.push({ idx: frameIdx[i], pose: key });
  });
  const poseAt = (i) => {
    if (i <= timeline[0].idx) return timeline[0].pose;
    const last = timeline[timeline.length - 1];
    if (i >= last.idx) return last.pose;
    const k = timeline.findIndex((entry) => entry.idx > i);
    const a = timeline[k - 1];
    const b = timeline[k];
    return mix(a.pose, b.pose, smoothstep((i - a.idx) / (b.idx - a.idx)));
  };

  const frames = samples.map((_, i) => {
    const body = bodyOf(poseAt(i));
    const points = {};
    for (const [name, v] of Object.entries(body)) {
      const r = rotY(v, cameraYaw);
      points[name] = [anchors[i].x + r.x * size, anchors[i].y + r.y * size];
    }
    return points;
  });

  return {
    frames,
    size,
    hit: hand === "left" ? "l" : "r",
    cameraYaw,
    playerId: player.id,
    source: recorded ? "recorded" : "model",
  };
}
