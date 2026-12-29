import { cn } from '../../lib/utils';

export function CatMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <g stroke="currentColor" strokeWidth="3.1" strokeLinejoin="round" strokeLinecap="round">
        <path d="M11 32Q8 27 12 20L12 6Q13 3 25 13Q32 11 39 13Q51 3 52 6L52 20Q56 27 53 32" />
        <path d="M19 25q3 4 6 0m14 0q3 4 6 0M31 29h2l-1 1zM5 35q15-1 27 7q12-8 27-7v18q-14 0-27 7q-13-7-27-7zM32 42v17"/>
        <path d="M5 26l8 2m38 0 8-2"/>
      </g>
    </svg>
  );
}

export function Logo({ className, light = false }: { className?: string; light?: boolean }) {
  return (
    <span className={cn('brand', light && 'brand-light', className)}>
      <span className="brand-mark">
        <CatMark />
      </span>
      <span className="brand-word">
        <span className="brand-name">PageCat</span>
      </span>
    </span>
  );
}
