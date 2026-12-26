import { Zap } from 'lucide-react';

export function Logo({ className = 'text-2xl' }: { className?: string }) {
  return <span className={`inline-flex items-center gap-2 font-semibold italic ${className}`}><Zap className="size-[1.1em]" strokeWidth={1.75} aria-hidden />MIRA</span>;
}
