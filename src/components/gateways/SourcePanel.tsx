/** Collapsible panel for the source list. Lists longer than about 10 rows scroll. */
import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function SourcePanel({
  label,
  open,
  onToggle,
  panelId,
  summary,
  elevated = false,
  children,
}: {
  label: string;
  summary?: ReactNode;
  /** Page-level surface: same border, shadow and radius as a form panel. */
  elevated?: boolean;
  open: boolean;
  onToggle: () => void;
  panelId: string;
  children: ReactNode;
}) {
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <div
      className={cn(
        "border border-border",
        elevated
          ? "rounded-xl bg-card shadow-xs dark:border-floating-border dark:inset-shadow-highlight"
          : "rounded-lg",
      )}
    >
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2 p-4 text-left text-xsm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            elevated ? "rounded-xl" : "rounded-lg",
          )}
        >
          <Chevron className="size-3.5 shrink-0" aria-hidden="true" />
          {label}
        </button>
        {summary && (
          <span
            className="min-w-0 max-w-1/2 truncate pr-4 text-xs text-muted-foreground"
            onMouseEnter={(event) => {
              const element = event.currentTarget;
              const truncated = element.scrollWidth > element.clientWidth;
              element.title = truncated ? (element.textContent ?? "") : "";
            }}
          >
            {summary}
          </span>
        )}
      </div>

      {open && (
        <div id={panelId} role="region" aria-label={label} className="pb-4 pl-4 pr-2">
          <div className="scrollbar-thin max-h-120 overflow-y-auto pr-2">{children}</div>
        </div>
      )}
    </div>
  );
}
