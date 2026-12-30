/** Compact source type cards. The whole card starts the connect form. */
import { cn } from "@/lib/utils";
import type { ActionCard } from "@/components/gateways/types";

export function ConnectSourceCards({ actionCards }: { actionCards: ActionCard[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {actionCards.map((card) => {
        const IconComponent = card.icon;
        const disabled = Boolean(card.disabled);
        return (
          <button
            key={card.title}
            type="button"
            disabled={disabled}
            onClick={card.onAction}
            className={cn(
              "group flex min-h-24 flex-col gap-2 rounded-lg border border-border p-4 text-left transition-colors",
              "focus-visible:outline-none",
              disabled
                ? "cursor-not-allowed opacity-50"
                : "hover:border-selection focus-visible:border-selection",
            )}
          >
            <span className="flex items-center gap-3">
              <span className="flex size-5 items-center justify-center rounded-sm bg-muted">
                <IconComponent className="size-3" aria-hidden="true" />
              </span>
              <span className="text-xs text-secondary-foreground group-enabled:group-hover:text-foreground group-focus-visible:text-foreground">
                {card.title}
              </span>
            </span>
            <span className="text-xsm text-muted-foreground group-enabled:group-hover:text-foreground group-focus-visible:text-foreground">
              {card.description}
            </span>
          </button>
        );
      })}
    </div>
  );
}
