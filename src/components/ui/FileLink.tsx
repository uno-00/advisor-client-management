// A file's name; a link that opens the stored file (in a new tab) when the backend kept the file itself.
import { cn } from '@/lib/utils';

export function FileLink({ name, url, className }: { name: string; url?: string; className?: string }) {
  if (!url) return <span className={className}>{name}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" title={`Open ${name}`} className={cn(className, 'text-navy-600 underline-offset-2 hover:underline')}>
      {name}
    </a>
  );
}
