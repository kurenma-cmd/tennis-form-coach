// 영상 프레임 위에 인식된 뼈대를 그린다 (치는 팔은 강조)
import { ARM_LEFT, ARM_RIGHT, SKELETON } from "./analysis.js";

export default function SkeletonOverlay({ landmarks, hand }) {
  if (!landmarks) return null;
  const armSet = new Set((hand === "left" ? ARM_LEFT : ARM_RIGHT).map(([a, b]) => `${a}-${b}`));
  const visible = (i) => (landmarks[i].visibility ?? 0) > 0.3;
  const joints = [...new Set(SKELETON.flat())].filter(visible);
  return (
    <svg className="skeleton" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      {SKELETON.filter(([a, b]) => visible(a) && visible(b)).map(([a, b]) => (
        <line
          key={`${a}-${b}`}
          x1={landmarks[a].x} y1={landmarks[a].y}
          x2={landmarks[b].x} y2={landmarks[b].y}
          className={armSet.has(`${a}-${b}`) ? "bone arm" : "bone"}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {joints.map((i) => (
        <line
          key={i}
          x1={landmarks[i].x} y1={landmarks[i].y}
          x2={landmarks[i].x + 0.0001} y2={landmarks[i].y}
          className="joint"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}
