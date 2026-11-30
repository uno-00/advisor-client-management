import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins class names; when two classes conflict (e.g. `w-full` and `w-48`), the later one wins. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Business-date helpers live in ./manila (Asia/Manila aware). Re-exported under their short names for convenience.
export { dayOffset, daysFromToday, formatManilaDate as formatDate, relativeDayLabel as relativeDay } from './manila';

export const formatNumber = (n: number) => n.toLocaleString('en-PH');

/** "14:30" → "2:30 PM" */
export function formatTime(hhmm?: string) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 3_600_000).toISOString();
}

export function timeAgo(isoDateTime: string): string {
  const s = Math.floor((Date.now() - new Date(isoDateTime).getTime()) / 1000);
  if (s < 60) return 'Just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'Yesterday' : `${d}d ago`;
}

/** First and last name initials: "Danina Roselle Matulac" → "DM", "Maria Santos" → "MS", "Maria" → "M". */
export function initials(name: string) {
  const parts = name.split(' ').filter(Boolean);
  const picked = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return picked.map((p) => p[0]?.toUpperCase()).join('');
}

export const uid = (prefix = 'id') => `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
