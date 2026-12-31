// 선수 스윙폼 그림자 (영상 픽셀 좌표 기준 SVG, 투명한 실루엣)
const COLOR = "#8b5cf6";

export default function GhostOverlay({ ghost, frame, width, height }) {
  const p = ghost?.frames[frame];
  if (!p) return null;
  const s = ghost.size;
  const hit = ghost.hit; // 라켓을 쥔 팔: "r" 또는 "l"
  const line = (a, b, w, key) => (
    <line key={key} x1={p[a][0]} y1={p[a][1]} x2={p[b][0]} y2={p[b][1]} strokeWidth={w * s} />
  );

  // 라켓: 라켓 쥔 손목에서 아랫팔 방향으로 연장
  const wrist = p[`${hit}Wr`];
  const elbow = p[`${hit}El`];
  const dx = wrist[0] - elbow[0];
  const dy = wrist[1] - elbow[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const tip = [wrist[0] + ux * 0.5 * s, wrist[1] + uy * 0.5 * s];
  const center = [wrist[0] + ux * 0.78 * s, wrist[1] + uy * 0.78 * s];
  const angle = (Math.atan2(uy, ux) * 180) / Math.PI - 90;

  return (
    <svg
      className="ghost"
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      <g opacity="0.5" stroke={COLOR} fill={COLOR} strokeLinecap="round" strokeLinejoin="round">
        {line("lHip", "lKn", 0.24, "ll1")}
        {line("lKn", "lAn", 0.2, "ll2")}
        {line("rHip", "rKn", 0.24, "rl1")}
        {line("rKn", "rAn", 0.2, "rl2")}
        <polygon
          points={[p.lSh, p.rSh, p.rHip, p.lHip].map((q) => q.join(",")).join(" ")}
          strokeWidth={0.22 * s}
        />
        {line("lSh", "lEl", 0.17, "la1")}
        {line("lEl", "lWr", 0.14, "la2")}
        {line("rSh", "rEl", 0.17, "ra1")}
        {line("rEl", "rWr", 0.14, "ra2")}
        <circle cx={p.head[0]} cy={p.head[1]} r={0.22 * s} stroke="none" />
        <line x1={wrist[0]} y1={wrist[1]} x2={tip[0]} y2={tip[1]} strokeWidth={0.05 * s} />
        <ellipse
          cx={center[0]}
          cy={center[1]}
          rx={0.16 * s}
          ry={0.27 * s}
          fill="none"
          strokeWidth={0.05 * s}
          transform={`rotate(${angle} ${center[0]} ${center[1]})`}
        />
      </g>
    </svg>
  );
}
