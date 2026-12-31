// 수정할 동작 그림: 내 자세(회색)와 목표 자세(초록, 기준 자세를 내 몸 비율로 맞춤), 고칠 관절은 주황 화살표
import { useMemo } from "react";
import { correctionPose, focusJoints } from "./compare.js";

const BONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
];
const MINE = "#8d968f";
const TARGET = "#2f9e5b";
const ARROW = "#e8590c";

const head = (pose) => {
  const { P, S } = pose;
  const l = Math.hypot(S.x - P.x, S.y - P.y) || 1;
  return { x: S.x + ((S.x - P.x) / l) * pose.torso * 0.55, y: S.y + ((S.y - P.y) / l) * pose.torso * 0.55 };
};

export default function CorrectionDiagram({ data, result, metric }) {
  const pose = useMemo(() => {
    const refIndex = result.ref.phases[metric.phase];
    const myIndex = result.mine.phases[metric.phase];
    return correctionPose(data.ref, refIndex, data.mine, myIndex, result.mirrored);
  }, [data, result, metric.phase]);

  if (!pose) return null;
  const { mine, target, torso, visible } = pose;
  const target2 = { ...target, torso, P: target.P, S: target.S };
  const mine2 = { ...mine, torso };
  const sw = torso * 0.055;
  const joints = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].filter(visible);

  // 그림 영역: 두 자세를 모두 담는 상자
  const points = [];
  for (const i of joints) { points.push(mine[i], target[i]); }
  points.push(head(mine2), head(target2));
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const pad = torso * 0.55;
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  const w = Math.max(...xs) + pad - x0;
  const h = Math.max(...ys) + pad - y0;

  const bone = (pts, color, key, opacity = 1) =>
    BONES.filter(([a, b]) => visible(a) && visible(b)).map(([a, b]) => (
      <line key={`${key}${a}-${b}`} x1={pts[a].x} y1={pts[a].y} x2={pts[b].x} y2={pts[b].y}
        stroke={color} strokeWidth={sw} strokeLinecap="round" opacity={opacity} />
    ));

  const arrows = focusJoints(metric.key, result.mine.hand)
    .filter((j) => visible(j))
    .map((j) => {
      const from = mine[j];
      const to = target[j];
      const d = Math.hypot(to.x - from.x, to.y - from.y);
      if (d < torso * 0.12) return null; // 이미 비슷하면 화살표 생략
      const ux = (to.x - from.x) / d;
      const uy = (to.y - from.y) / d;
      const tip = torso * 0.2;
      const baseX = to.x - ux * tip;
      const baseY = to.y - uy * tip;
      return (
        <g key={`arrow${j}`}>
          <line x1={from.x} y1={from.y} x2={baseX} y2={baseY} stroke={ARROW} strokeWidth={sw * 0.8} strokeLinecap="round" strokeDasharray={`${sw * 1.6} ${sw * 1.2}`} />
          <polygon
            points={`${to.x},${to.y} ${baseX - uy * tip * 0.45},${baseY + ux * tip * 0.45} ${baseX + uy * tip * 0.45},${baseY - ux * tip * 0.45}`}
            fill={ARROW}
          />
        </g>
      );
    });

  return (
    <figure className="diagram">
      <svg viewBox={`${x0} ${y0} ${w} ${h}`} style={{ aspectRatio: `${w} / ${h}` }} role="img" aria-label={`${metric.title} 수정 그림`}>
        <rect x={x0} y={y0} width={w} height={h} fill="#f6f8f3" />
        {bone(mine, MINE, "m", 0.9)}
        <circle cx={head(mine2).x} cy={head(mine2).y} r={torso * 0.2} fill="none" stroke={MINE} strokeWidth={sw} opacity="0.9" />
        {bone(target, TARGET, "t")}
        <circle cx={head(target2).x} cy={head(target2).y} r={torso * 0.2} fill="none" stroke={TARGET} strokeWidth={sw} />
        {arrows}
      </svg>
      <figcaption>
        <b>{metric.title}</b>
        <span className="legend"><i style={{ background: MINE }} /> 내 자세 <i style={{ background: TARGET }} /> 목표 자세 <i style={{ background: ARROW }} /> 움직일 방향</span>
      </figcaption>
    </figure>
  );
}
