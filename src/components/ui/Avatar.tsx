import { cn, initials } from '@/lib/utils';

const palettes = [
  'bg-navy-100 text-navy-700',
  'bg-gold-100 text-gold-600',
  'bg-emerald-100 text-emerald-700',
  'bg-sky-100 text-sky-700',
  'bg-red-100 text-red-700',
  'bg-amber-100 text-amber-700',
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Initials in a soft colour, or a photo when `src` is given. */
export function Avatar({ name, size = 'md', className, src }: { name: string; size?: 'sm' | 'md' | 'lg'; className?: string; src?: string }) {
  const s = { sm: 'h-7 w-7 text-[11px]', md: 'h-9 w-9 text-xs', lg: 'h-11 w-11 text-sm' }[size];
  if (src) {
    return <img src={src} alt="" aria-hidden className={cn('shrink-0 rounded-full object-cover ring-1 ring-line', s, className)} />;
  }
  return (
    <div className={cn('flex shrink-0 items-center justify-center rounded-full font-semibold', s, palettes[hash(name) % palettes.length], className)} aria-hidden>
      {initials(name)}
    </div>
  );
}
