type ChartKind = 'wheel' | 'pharmacosex' | 'interactions' | 'consent';

/** Navigation thumbnails show each tool's structure, never clinical ratings. */
export function HealthChartPreview({ kind }: { kind: ChartKind }) {
  const points = Array.from({ length: kind === 'wheel' ? 7 : 6 }, (_, index) => {
    const angle = (index * Math.PI * 2) / (kind === 'wheel' ? 7 : 6) - Math.PI / 2;
    return { x: 140 + Math.cos(angle) * 52, y: 72 + Math.sin(angle) * 52 };
  });

  return (
    <svg
      viewBox="0 0 280 144"
      aria-hidden="true"
      className="h-full w-full text-foreground"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      {kind === 'wheel' && (
        <>
          <circle cx="140" cy="72" r="58" strokeWidth="2" />
          <circle cx="140" cy="72" r="38" opacity="0.35" />
          <circle cx="140" cy="72" r="18" />
          {points.map((point, index) => (
            <path
              key={index}
              d={`M ${140 + (point.x - 140) * 0.35} ${72 + (point.y - 72) * 0.35} L ${140 + (point.x - 140) * 1.1} ${72 + (point.y - 72) * 1.1}`}
            />
          ))}
        </>
      )}
      {kind === 'pharmacosex' && (
        <>
          <polygon
            points={points.map((point) => `${point.x},${point.y}`).join(' ')}
            strokeWidth="2"
          />
          <polygon
            points={points
              .filter((_, index) => index % 2 === 0)
              .map((point) => `${point.x},${point.y}`)
              .join(' ')}
            opacity="0.35"
          />
          <polygon
            points={points
              .filter((_, index) => index % 2 === 1)
              .map((point) => `${point.x},${point.y}`)
              .join(' ')}
            opacity="0.35"
          />
          {points.map((point, index) => (
            <circle
              key={index}
              cx={point.x}
              cy={point.y}
              r="7"
              fill={index % 2 === 0 ? 'currentColor' : 'none'}
              className={index % 2 === 1 ? 'fill-card' : undefined}
              strokeWidth="2"
            />
          ))}
        </>
      )}
      {kind === 'interactions' && (
        <>
          {Array.from({ length: 6 }, (_, row) => (
            <g key={row}>
              <path d={`M 52 ${27 + row * 18} h 17`} opacity="0.5" />
              {Array.from({ length: 6 }, (_, column) => (
                <rect
                  key={column}
                  x={79 + column * 21}
                  y={20 + row * 18}
                  width="18"
                  height="15"
                  rx="2"
                  strokeOpacity="0.2"
                  fill="currentColor"
                  fillOpacity={row === column ? 0.16 : 0.03}
                />
              ))}
            </g>
          ))}
          {Array.from({ length: 6 }, (_, column) => (
            <path key={column} d={`M ${83 + column * 21} 12 h 10`} opacity="0.5" />
          ))}
        </>
      )}
      {kind === 'consent' && (
        <>
          <path
            d="M 104 29 H 176 Q 210 29 210 60 V 87 Q 210 115 176 115 H 104 Q 70 115 70 87 V 60 Q 70 29 104 29 Z"
            strokeWidth="2"
          />
          <path d="M 104 29 L 140 72 L 176 29 M 104 115 L 140 72 L 176 115" opacity="0.35" />
          {[
            [83, 17],
            [163, 17],
            [83, 103],
            [163, 103],
          ].map(([x, y], index) => (
            <rect
              key={index}
              x={x}
              y={y}
              width="34"
              height="24"
              rx="8"
              className="fill-card"
              strokeWidth="2"
            />
          ))}
          <rect x="125" y="61" width="30" height="22" rx="7" fill="currentColor" />
        </>
      )}
    </svg>
  );
}
