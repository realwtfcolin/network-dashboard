// V1.5.112: the icon in each Projects tab card circle, by card name; a project added later gets FolderKanban.
import { Bug, FolderKanban, ListChecks, Network, ShieldCheck, Sprout, type LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';

type IconProps = { size?: number; 'aria-hidden'?: 'true' };

// lucide has no beehive: a domed skep in the same 24x24 stroke style.
function Beehive({ size = 24, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...rest}>
      <path d="M4 21v-5c0-7.5 3.5-13 8-13s8 5.500 8 13v5z" />
      <path d="M6 9h12M4.5 14h15" />
      <path d="M10 21v-1.500a2 2 0 0 1 4 0V21" />
    </svg>
  );
}

const ICONS: Record<string, LucideIcon | ComponentType<IconProps>> = {
  'network dashboard': Network, 'clip n farm': Sprout, 'the hive': Beehive,
  'general tasks': ListChecks, 'vault check': ShieldCheck, 'debugging tasks': Bug,
};

export function CardIcon({ name }: { name: string }) {
  const Icon = ICONS[name.toLowerCase()] ?? FolderKanban;
  return <Icon size={20} aria-hidden="true" />;
}
