/** The collapsible panel that holds the connected-source list. The caller owns the open state. */
import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

export function SourcePanel({
  label,
  open,
  onToggle,
  panelId,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  panelId: string;
  children: ReactNode;
}) {
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <div className="rounded-lg border border-border">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center gap-2 rounded-lg p-4 text-left text-xsm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Chevron className="size-3.5 shrink-0" aria-hidden="true" />
        {label}
      </button>

      {open && (
        <div id={panelId} role="region" aria-label={label} className="px-4 pb-4">
          {children}
        </div>
      )}
    </div>
  );
}
