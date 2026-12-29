/** Source type cards. Enabled cards keep a focusable Connect button, shown on the active card. */
import { useState } from "react";
import { useIntl } from "react-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActionCard } from "@/components/gateways/types";
import { cn } from "@/lib/utils";

export function SourceTypeCards({
  actionCards,
  showSelection = true,
}: {
  actionCards: ActionCard[];
  showSelection?: boolean;
}) {
  const intl = useIntl();
  const firstEnabledIndex = actionCards.findIndex((card) => !card.disabled);
  const [chosenIndex, setChosenIndex] = useState<number | null>(null);
  const selectedIndex =
    chosenIndex !== null && !actionCards[chosenIndex]?.disabled ? chosenIndex : firstEnabledIndex;
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);

  return (
    <div className="flex w-full flex-wrap justify-center gap-3">
      {actionCards.map((card, index) => {
        const IconComponent = card.icon;
        const isDisabled = Boolean(card.disabled);
        const isSelected = showSelection && index === selectedIndex && !isDisabled;
        const isActive = (hoveredIndex === index || focusedIndex === index) && !isDisabled;
        const isEmphasized = isSelected || isActive;

        return (
          <div
            key={card.title}
            role="group"
            aria-disabled={isDisabled || undefined}
            aria-label={
              isDisabled && card.disabledReason
                ? intl.formatMessage(
                    { id: "gateways.source.disabledActionLabel" },
                    {
                      buttonText: card.buttonText,
                      title: card.title,
                      reason: card.disabledReason,
                    },
                  )
                : undefined
            }
            data-testid={`action-card-${card.title}`}
            className={cn(
              "flex h-[172px] w-[190px] shrink-0 flex-col rounded-lg bg-transparent px-5 pt-4 pb-5",
              isDisabled ? "cursor-not-allowed" : "cursor-pointer",
              isEmphasized ? "border border-selection" : "border border-border",
            )}
            onMouseEnter={() => {
              if (!isDisabled) setHoveredIndex(index);
            }}
            onMouseLeave={() => setHoveredIndex(null)}
            onFocusCapture={() => {
              if (isDisabled) return;
              setChosenIndex(index);
              setFocusedIndex(index);
            }}
            onBlurCapture={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setFocusedIndex(null);
              }
            }}
            onClick={() => {
              if (!isDisabled) setChosenIndex(index);
            }}
          >
            <div
              className={cn(
                "flex items-center gap-1.5 text-base leading-6 font-medium",
                isEmphasized ? "text-foreground" : "text-muted-foreground",
              )}
            >
              <IconComponent
                className={cn(
                  "size-5 shrink-0",
                  isEmphasized ? "text-foreground" : "text-muted-foreground",
                )}
              />
              {card.title}
            </div>
            <p
              className={cn(
                "mt-2.5 text-xs leading-4",
                isEmphasized ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {card.description}
            </p>
            {!isDisabled && (
              <Button
                variant="default"
                size="sm"
                onClick={(event) => {
                  event.stopPropagation();
                  card.onAction();
                }}
                className={cn(
                  "mt-auto h-8 w-full shrink-0 gap-2 rounded-sm px-2 hover:bg-primary/85",
                  !isEmphasized && "pointer-events-none opacity-0",
                )}
              >
                <Plus className="size-3" aria-hidden="true" />
                {card.buttonText}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
