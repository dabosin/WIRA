import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'min-h-9 w-full resize-y rounded-control border border-stroke-strong bg-surface-raised px-3 py-2 text-sm text-label-primary',
        'outline-none placeholder:text-label-tertiary focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/20 disabled:opacity-50',
        'aria-invalid:border-danger aria-invalid:focus-visible:border-danger aria-invalid:focus-visible:ring-danger/20',
        className,
      )}
      {...props}
    />
  );
}
