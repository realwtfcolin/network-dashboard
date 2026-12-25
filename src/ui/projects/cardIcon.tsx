// V1.5.112: the icon in each Projects tab card circle, by card name; a project added later gets FolderKanban.
import { Bug, FolderKanban, ListChecks, ShieldCheck, type LucideIcon } from 'lucide-react';
import { useId, type ComponentType } from 'react';
import appIcon from '../../../assets/app-icon.svg';

type IconProps = { size?: number; 'aria-hidden'?: 'true' };

// V1.6.19-1: the dashboard's own app icon, in its own colours.
function DashboardLogo({ size = 24, ...rest }: IconProps) {
  return <img src={appIcon} width={size} height={size} alt="" {...rest} />;
}

// The Hive's own honeycomb logo, copied from Projects/The Hive/app/build/icon.svg.
function HiveLogo({ size = 24, ...rest }: IconProps) {
  const id = useId().replace(/:/g, '');
  const rim = `url(#${id}rim)`;
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" fill="none" {...rest}>
      <defs>
        <linearGradient id={`${id}rim`} x1="0.15" y1="0.05" x2="0.8" y2="1">
          <stop offset="0" stopColor="#FFE438" />
          <stop offset="0.45" stopColor="#F5A800" />
          <stop offset="1" stopColor="#C67A0C" />
        </linearGradient>
        <linearGradient id={`${id}wall`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2A1402" />
          <stop offset="1" stopColor="#5A2E04" />
        </linearGradient>
        <linearGradient id={`${id}honey`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFC21A" />
          <stop offset="1" stopColor="#FFEE8C" />
        </linearGradient>
        <clipPath id={`${id}cell`}><path d="M256 126 368.6 191V321L256 386 143.4 321V191Z" /></clipPath>
      </defs>
      <path d="M256 20 460.4 138V374L256 492 51.6 374V138Z" fill="#462200" stroke="#462200" strokeWidth="24" strokeLinejoin="round" />
      <path d="M256 40 443.1 148V364L256 472 68.9 364V148Z" fill={rim} stroke={rim} strokeWidth="12" strokeLinejoin="round" />
      <path d="M83 350V156L256 56" stroke="#FFF0BE" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M256 102 389.4 179V333L256 410 122.6 333V179Z" fill={`url(#${id}wall)`} stroke="#462200" strokeWidth="8" strokeLinejoin="round" />
      <g clipPath={`url(#${id}cell)`}>
        <path d="M130 214C176 176 216 190 256 220S338 254 382 214V400H130Z" fill={`url(#${id}honey)`} />
        <path d="M130 214C176 176 216 190 256 220S338 254 382 214" stroke="#FFFBE8" strokeWidth="12" />
        <circle cx="306" cy="296" r="13" stroke="#C67A0C" strokeWidth="6" />
        <circle cx="272" cy="334" r="8" fill="#C67A0C" />
      </g>
    </svg>
  );
}

// Clip N Farm's own logo, copied from Projects/Clip N Farm/public/favicon.svg.
function FarmLogo({ size = 24, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" {...rest}>
      <g stroke="#2b1d14" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round">
        <path d="M16 12C16 9 16 7.5 16 5.5" fill="none" strokeWidth="2.6" />
        <path d="M16 8.5C11.5 8.8 8.6 5.6 9 2.4C12.6 2.2 15.8 4.6 16 8.5Z" fill="#5fb84a" />
        <path d="M16 7.2C19.8 7.6 23 5 23 1.8C19.4 1.6 16.4 3.6 16 7.2Z" fill="#7fd36a" />
        <rect x="2.5" y="11" width="27" height="19" rx="4.5" fill="#e53935" />
        <path d="M2.5 16.5H29.5" fill="none" />
      </g>
      <path d="M6 11.6L9 11.6L6.6 15.9L3.6 15.9ZM12.5 11.6L15.5 11.6L13.1 15.9L10.1 15.9ZM19 11.6L22 11.6L19.6 15.9L16.6 15.9ZM25.5 11.6L28.5 11.6L26.1 15.9L23.1 15.9Z" fill="#fff3d6" />
      <path d="M13.2 19.2L20.6 23.2L13.2 27.2Z" fill="#fff" stroke="#2b1d14" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

const ICONS: Record<string, LucideIcon | ComponentType<IconProps>> = {
  'network dashboard': DashboardLogo,'clip n farm': FarmLogo, 'the hive': HiveLogo,
  'general tasks': ListChecks, 'vault check': ShieldCheck, 'debugging tasks': Bug,
};

export function CardIcon({ name }: { name: string }) {
  const Icon = ICONS[name.toLowerCase()] ?? FolderKanban;
  return <Icon size={Icon === HiveLogo || Icon === FarmLogo || Icon === DashboardLogo ? 28 : 20} aria-hidden="true" />;
}
