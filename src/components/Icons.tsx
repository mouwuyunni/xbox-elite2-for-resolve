import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

export function IconDashboard(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect x="3.5" y="3.5" width="7" height="8" rx="2.2" />
      <rect x="13.5" y="3.5" width="7" height="5" rx="2.2" />
      <rect x="13.5" y="11.5" width="7" height="9" rx="2.2" />
      <rect x="3.5" y="14.5" width="7" height="6" rx="2.2" />
    </svg>
  );
}

export function IconCrosshair(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <circle cx="12" cy="12" r="6.5" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
    </svg>
  );
}

export function IconCurve(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M4 19.5h16" />
      <path d="M4 4.5v15" />
      <path d="M4.5 19c5 0 6.5-1.5 9-6.5S17 5.5 20 5" />
      <circle cx="13.5" cy="12.5" r="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconGamepad(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M6.8 6.5h10.4a4.5 4.5 0 0 1 4.35 5.62l-1.1 4.2a2.9 2.9 0 0 1-5.13.94l-1.35-1.86a2.4 2.4 0 0 0-3.94 0l-1.35 1.86a2.9 2.9 0 0 1-5.13-.94l-1.1-4.2A4.5 4.5 0 0 1 6.8 6.5Z" />
      <path d="M8.5 10.2v3.6M6.7 12h3.6" />
      <circle cx="15.5" cy="10.8" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="12.8" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconMenuCollapse(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M4 7h16M4 12h11M4 17h16" />
    </svg>
  );
}

export function IconMinimize(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...props}>
      <path d="M6 12h12" />
    </svg>
  );
}

export function IconClose(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...props}>
      <path d="M7 7l10 10M17 7L7 17" />
    </svg>
  );
}

export function IconPause(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...props}>
      <path d="M9 6.5v11M15 6.5v11" />
    </svg>
  );
}

export function IconPlay(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M8.5 6.2a1 1 0 0 1 1.52-.85l8.3 5.2a1 1 0 0 1 0 1.7l-8.3 5.2a1 1 0 0 1-1.52-.85V6.2Z" />
    </svg>
  );
}

export function IconShieldAlert(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M12 3 5 6v5.5c0 4.6 3 8.4 7 9.5 4-1.1 7-4.9 7-9.5V6l-7-3Z" />
      <path d="M12 8.5v4.2" />
      <circle cx="12" cy="15.8" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconCursor(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M6.2 4.4 18.6 11l-5.4 1.8-2.2 5.4-4.8-13.8Z" />
    </svg>
  );
}

export function IconColorWheel(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5V9M19.36 16.25l-4.76-2.75M4.64 16.25l4.76-2.75" />
    </svg>
  );
}

export function IconLayers(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="m12 4 8.5 4.5L12 13 3.5 8.5 12 4Z" />
      <path d="m3.5 13 8.5 4.5 8.5-4.5" />
    </svg>
  );
}

export function IconFocus(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3" />
      <circle cx="12" cy="12" r="2.5" />
    </svg>
  );
}

export function IconFlask(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M9 3.5h6M10 3.5v5.1l-4.9 8.2A2 2 0 0 0 6.8 20h10.4a2 2 0 0 0 1.7-3.2L14 8.6V3.5" />
      <path d="M7.6 14.5h8.8" />
    </svg>
  );
}
