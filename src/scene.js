// 사용자가 직접 고른 한 장면의 자세 수치를 계산하고, 기준 장면과 비교한다 (UI 의존 없음)
import { angleDiff, shoulderYaw, torsoLength, trunkLean } from "./analysis.js";

const MIN_VISIBILITY = 0.3;
const SIDES = {
  left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27 },
  right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28 },
};

const deg = (rad) => (rad * 180) / Math.PI;
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) });
const norm = (v) => Math.hypot(v.x, v.y, v.z);
function angle3(a, b, c) {
  const u = sub(a, b);
  const v = sub(c, b);
  const d = norm(u) * norm(v);
  if (!d) return 0;
  return deg(Math.acos(Math.min(1, Math.max(-1, (u.x * v.x + u.y * v.y + u.z * v.z) / d))));
}
const seen = (lm, ids) => ids.every((i) => (lm[i].visibility ?? 0) > MIN_VISIBILITY);

// 수평선 대비 기울기(0~90°). 두 점을 잇는 선이 얼마나 기울었는지.
function tilt(lm, i, j, width, height) {
  const dx = (lm[j].x - lm[i].x) * width;
  const dy = (lm[j].y - lm[i].y) * height;
  const a = Math.abs(deg(Math.atan2(dy, dx)));
  return a > 90 ? 180 - a : a;
}

// 한 장면(포즈 추정 결과) → 수치 모음. 보이지 않는 관절의 항목은 null.
// pose: { landmarks, world, width, height }
export function measureScene(pose, hand) {
  const { landmarks: lm, width, height } = pose;
  if (!lm) return null;
  const w = pose.world ?? lm;
  const mine = SIDES[hand === "left" ? "left" : "right"];
  const other = SIDES[hand === "left" ? "right" : "left"];
  const sample = { landmarks: lm, world: w, ok: true };
  const coreOk = seen(lm, [11, 12, 23, 24]);

  const knee = (s) => (seen(lm, [s.hip, s.knee, s.ankle]) ? 180 - angle3(w[s.hip], w[s.knee], w[s.ankle]) : null);
  const elbow = (s) => (seen(lm, [s.shoulder, s.elbow, s.wrist]) ? angle3(w[s.shoulder], w[s.elbow], w[s.wrist]) : null);

  const torso = coreOk ? torsoLength(lm, width, height) : 0;
  const shoulderWidth = coreOk ? Math.hypot((lm[11].x - lm[12].x) * width, (lm[11].y - lm[12].y) * height) : 0;
  const hipYaw = coreOk ? deg(Math.atan2(w[24].z - w[23].z, w[24].x - w[23].x)) : null;

  return {
    kneeRacket: knee(mine),
    kneeOther: knee(other),
    elbowRacket: elbow(mine),
    elbowOther: elbow(other),
    lean: coreOk ? trunkLean(sample) : null,
    shoulderTilt: coreOk ? tilt(lm, 11, 12, width, height) : null,
    hipTilt: coreOk ? tilt(lm, 23, 24, width, height) : null,
    twist: coreOk ? angleDiff(shoulderYaw(sample), hipYaw) : null,
    stance: coreOk && shoulderWidth && seen(lm, [27, 28])
      ? (Math.abs(lm[27].x - lm[28].x) * width) / shoulderWidth
      : null,
    wristHeight: coreOk && torso && seen(lm, [mine.wrist, mine.shoulder])
      ? ((lm[mine.wrist].y - lm[mine.shoulder].y) * height) / torso
      : null,
  };
}

const round = (n) => Math.round(n);
const degText = (v) => `${round(v)}°`;
const ratioText = (v) => v.toFixed(2);

// diff = 내 값 - 기준 값
const ROWS = [
  { key: "kneeRacket", label: "라켓 쪽 무릎 굽힘", tol: 8, fmt: degText,
    say: (d) => (d < 0 ? `무릎이 기준보다 ${round(-d)}° 덜 굽혀져(더 펴져) 있어요.` : `무릎을 기준보다 ${round(d)}° 더 깊게 굽히고 있어요.`) },
  { key: "kneeOther", label: "반대쪽 무릎 굽힘", tol: 8, fmt: degText,
    say: (d) => (d < 0 ? `반대쪽 무릎이 ${round(-d)}° 더 펴져 있어요. 체중이 덜 실렸을 수 있어요.` : `반대쪽 무릎이 ${round(d)}° 더 굽혀져 있어요.`) },
  { key: "elbowRacket", label: "라켓 팔꿈치 각도", tol: 10, fmt: degText,
    say: (d) => (d < 0 ? `라켓 팔이 ${round(-d)}° 더 접혀 있어요.` : `라켓 팔이 ${round(d)}° 더 펴져 있어요.`) },
  { key: "elbowOther", label: "반대 팔꿈치 각도", tol: 12, fmt: degText,
    say: (d) => (d < 0 ? `반대 팔이 ${round(-d)}° 더 접혀 있어요.` : `반대 팔이 ${round(d)}° 더 펴져 있어요(균형을 잡는 팔 모양이 달라요).`) },
  { key: "lean", label: "몸통 기울기", tol: 6, fmt: degText,
    say: (d) => (d > 0 ? `상체가 ${round(d)}° 더 기울어 있어요.` : `상체가 ${round(-d)}° 더 꼿꼿해요.`) },
  { key: "shoulderTilt", label: "어깨 선 기울기", tol: 8, fmt: degText,
    say: (d) => (d > 0 ? `어깨 선이 ${round(d)}° 더 기울어(한쪽이 처져) 있어요.` : `어깨 선이 기준보다 ${round(-d)}° 더 수평이에요.`) },
  { key: "hipTilt", label: "골반 선 기울기", tol: 8, fmt: degText,
    say: (d) => (d > 0 ? `골반이 ${round(d)}° 더 기울어 있어요.` : `골반이 ${round(-d)}° 더 수평이에요.`) },
  { key: "twist", label: "상체-골반 비틀림", tol: 12, fmt: degText,
    say: (d) => (d < 0 ? `상체와 골반의 비틀림이 ${round(-d)}° 작아요. 몸통 회전의 힘을 덜 모으고 있어요.` : `상체와 골반이 ${round(d)}° 더 비틀려 있어요.`) },
  { key: "stance", label: "발 간격 (어깨너비 대비)", tol: 0.25, fmt: ratioText,
    say: (d) => (d > 0 ? "발 간격이 기준보다 넓어요." : "발 간격이 기준보다 좁아요.") },
  { key: "wristHeight", label: "라켓 손 높이 (어깨 대비)", tol: 0.2, fmt: ratioText,
    say: (d) => (d > 0 ? "라켓 손이 기준보다 낮아요." : "라켓 손이 기준보다 높아요.") },
];

// 두 장면의 수치를 항목별로 비교한 표를 만든다. 한쪽이 null인 항목은 뺀다.
export function compareScene(refValues, myValues) {
  if (!refValues || !myValues) return [];
  const rows = [];
  for (const def of ROWS) {
    const a = refValues[def.key];
    const b = myValues[def.key];
    if (a == null || b == null) continue;
    const diff = b - a;
    const close = Math.abs(diff) <= def.tol;
    rows.push({
      key: def.key,
      label: def.label,
      refText: def.fmt(a),
      mineText: def.fmt(b),
      close,
      severity: Math.abs(diff) / def.tol,
      text: close ? "기준과 비슷해요." : def.say(diff),
    });
  }
  return rows;
}

// 한 장면의 수치를 글로 (AI에게 함께 보내는 용도)
export function describeValues(values) {
  if (!values) return "자세를 찾지 못함";
  return ROWS.filter((def) => values[def.key] != null)
    .map((def) => `${def.label} ${def.fmt(values[def.key])}`)
    .join(", ");
}
