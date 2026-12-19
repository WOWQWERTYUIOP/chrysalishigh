import { cn } from "@/lib/utils";

/** Understated platform attribution rendered unobtrusively at the bottom of layouts. */
export function ScholisaFooter({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "px-4 py-2 text-center text-[11px] leading-none tracking-[0.02em] text-[color:var(--ink-soft)]/75",
        className,
      )}
    >
      Powered by{" "}
      <span className="font-semibold tracking-[0.04em] text-[color:var(--ink-soft)]">SCHOLISA</span>
    </div>
  );
}
