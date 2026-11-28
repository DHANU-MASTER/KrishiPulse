export default function CropSparkline({ points, positive = true }) {
  if (!Array.isArray(points) || points.length < 2) {
    return null;
  }

  const numericPoints = points.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (numericPoints.length < 2) {
    return null;
  }

  const width = 104;
  const height = 32;
  const pad = 3;

  const min = Math.min(...numericPoints);
  const max = Math.max(...numericPoints);
  const range = max - min || 1;

  const coords = numericPoints.map((val, idx) => {
    const x = pad + (idx / (numericPoints.length - 1)) * (width - pad * 2);
    const y = height - pad - ((val - min) / range) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const strokeColor = positive ? '#1B5E20' : '#D84315';

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible"
      role="img"
      aria-label="Mandi price trend sparkline"
    >
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords.join(' ')}
      />
      <circle
        cx={coords[coords.length - 1].split(',')[0]}
        cy={coords[coords.length - 1].split(',')[1]}
        r="3"
        fill={strokeColor}
      />
    </svg>
  );
}
