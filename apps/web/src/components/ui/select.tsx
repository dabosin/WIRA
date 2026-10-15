import { CaretDown } from '@phosphor-icons/react';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

/** A native select: it behaves the same in every browser and in tests. */
export function Select({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <div className="relative">
      <select
        data-slot="select"
        className={cn(
          'h-9 w-full appearance-none rounded-control border border-stroke-strong bg-surface-raised pr-8 pl-3 text-sm text-label-primary',
          'outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/20 disabled:opacity-50',
          'aria-invalid:border-danger aria-invalid:focus-visible:border-danger aria-invalid:focus-visible:ring-danger/20',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <CaretDown
        className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-label-tertiary"
        aria-hidden="true"
      />
    </div>
  );
}
