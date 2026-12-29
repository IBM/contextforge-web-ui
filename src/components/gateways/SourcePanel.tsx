/** The collapsible panel that holds the connected-source list. The caller owns the open state. */
import type { ReactNode } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";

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
    <div className="rounded-2xl border border-border">
      <Button
        type="button"
        variant="ghost"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex h-auto w-full items-center gap-3 rounded-2xl p-5 text-left hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
          <Plus className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-xsm font-semibold text-muted-foreground">{label}</span>
        <Chevron className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Button>

      {open && children}
    </div>
  );
}
