import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      className={cn(
        'h-9 w-full rounded-control border border-stroke-strong bg-surface-raised px-3 text-sm text-label-primary',
        'outline-none placeholder:text-label-tertiary focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/20',
        'aria-invalid:border-danger aria-invalid:focus-visible:border-danger aria-invalid:focus-visible:ring-danger/20',
        className,
      )}
      {...props}
    />
  );
}
