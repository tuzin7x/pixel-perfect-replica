import { useState, type ReactNode } from "react";

/** <details> that mounts its content only after the first open, so a closed technical view fetches nothing. */
export function LazyDetails({ summary, children, className }: { summary: ReactNode; children: ReactNode; className?: string }) {
  const [opened, setOpened] = useState(false);
  return (
    <details className={className} onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) setOpened(true); }}>
      <summary className="cursor-pointer text-sm font-semibold text-muted-foreground">{summary}</summary>
      {opened && <div className="mt-4">{children}</div>}
    </details>
  );
}
