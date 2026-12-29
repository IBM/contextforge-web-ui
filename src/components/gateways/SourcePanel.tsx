/** Collapsible panel for the source list. */
import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

export function SourcePanel({
  label,
  open,
  onToggle,
  panelId,
  summary,
  children,
}: {
  label: string;
  summary?: ReactNode;
  open: boolean;
  onToggle: () => void;
  panelId: string;
  children: ReactNode;
}) {
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <div className="rounded-lg border border-border">
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-4 text-left text-xsm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Chevron className="size-3.5 shrink-0" aria-hidden="true" />
          {label}
        </button>
        {summary && (
          <span className="shrink-0 whitespace-nowrap pr-4 text-xs text-muted-foreground">
            {summary}
          </span>
        )}
      </div>

      {open && (
        <div id={panelId} role="region" aria-label={label} className="px-4 pb-4">
          {children}
        </div>
      )}
    </div>
  );
}
