export default function LeafPulseLogo({ size = 84, animated = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 88 88"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="KrishiPulse leaf pulse emblem"
    >
      {/* Tonal MD3 surface circle */}
      <rect x="4" y="4" width="80" height="80" rx="24" fill="#E8F5E9" stroke="#C8E6C9" strokeWidth="1.5" />

      {/* Minimalist leaf silhouette */}
      <path
        d="M22 60C22 36 39 20 66 20C66 47 50 64 26 64C24.5 64 23 63.8 22 63.5V60Z"
        fill="#1B5E20"
      />

      {/* Stem */}
      <path
        d="M19 67L27 59"
        stroke="#1B5E20"
        strokeWidth="3.5"
        strokeLinecap="round"
      />

      {/* Pulse / heartbeat line across the leaf */}
      <path
        d="M24 46H35L39.5 34L45.5 54L50 42L53.5 46H64"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={animated ? 'animate-pulse-trace' : ''}
      />
    </svg>
  );
}
