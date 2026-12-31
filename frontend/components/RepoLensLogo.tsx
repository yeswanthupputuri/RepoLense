import { useId } from 'react';

interface RepoLensLogoProps {
  size?: number;
  className?: string;
  animated?: boolean;
}

export function RepoLensLogo({ size = 28, className = '', animated = false }: RepoLensLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `rl-bg-${uid}`;
  const ringId = `rl-ring-${uid}`;
  const glowId = `rl-glow-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={bgId} x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E3A8A" />
          <stop offset="52%" stopColor="#1D4ED8" />
          <stop offset="100%" stopColor="#0F172A" />
        </linearGradient>
        <linearGradient id={ringId} x1="9" y1="9" x2="31" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#93C5FD" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="35%" r="60%">
          <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#60A5FA" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Rounded optical squircle housing */}
      <rect x="1" y="1" width="38" height="38" rx="10.5" fill={`url(#${bgId})`} />
      <rect
        x="1.5"
        y="1.5"
        width="37"
        height="37"
        rx="10"
        stroke="white"
        strokeOpacity="0.22"
        strokeWidth="1"
      />
      <rect x="1" y="1" width="38" height="38" rx="10.5" fill={`url(#${glowId})`} />

      {/* Precision calibration ticks around aperture */}
      <g
        stroke="white"
        strokeOpacity="0.32"
        strokeWidth="1.25"
        strokeLinecap="round"
        className={animated ? 'logo-aperture-spin' : undefined}
        style={animated ? { transformOrigin: '20px 20px' } : undefined}
      >
        <path d="M20 5.5V7.5" />
        <path d="M20 32.5V34.5" />
        <path d="M5.5 20H7.5" />
        <path d="M32.5 20H34.5" />
      </g>

      {/* Optical lens outer ring */}
      <circle
        cx="20"
        cy="20"
        r="11.2"
        stroke={`url(#${ringId})`}
        strokeWidth="2.1"
        strokeOpacity="0.95"
      />

      {/* Focused repository graph inside the lens */}
      <path
        d="M14.2 15.8L20 12.6L25.8 15.8M14.2 15.8L14.2 22.8L20 26.2L25.8 22.8L25.8 15.8M20 12.6V19.6M14.2 15.8L20 19.6L25.8 15.8"
        stroke="white"
        strokeOpacity="0.88"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Center prism focal node */}
      <circle cx="20" cy="19.6" r="2.2" fill="#FFFFFF" />
      <circle cx="14.2" cy="15.8" r="1.45" fill="#BFDBFE" />
      <circle cx="25.8" cy="15.8" r="1.45" fill="#BFDBFE" />
      <circle cx="20" cy="26.2" r="1.45" fill="#7DD3FC" />

      {/* Subtle lens handle / magnifier glint notch */}
      <path
        d="M28.4 28.4L32.6 32.6"
        stroke={`url(#${ringId})`}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
