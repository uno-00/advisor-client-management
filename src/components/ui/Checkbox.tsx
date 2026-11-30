import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Visually indeterminate (e.g. "select all" with partial selection). */
  indeterminate?: boolean;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(({ className, indeterminate, ...props }, ref) => (
  <input
    ref={(el) => {
      if (el) el.indeterminate = !!indeterminate;
      if (typeof ref === 'function') ref(el);
      else if (ref) ref.current = el;
    }}
    type="checkbox"
    className={cn('h-4 w-4 rounded border-slate-300 accent-gold-500 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400', className)}
    {...props}
  />
));
Checkbox.displayName = 'Checkbox';
