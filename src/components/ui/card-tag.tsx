import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const cardTagVariants = cva(
  "inline-flex items-center rounded px-1.5 py-1 text-[10px] font-medium leading-none",
  {
    variants: {
      variant: {
        default: "bg-chip text-chip-foreground",
        neutral: "bg-chip-subtle text-chip-subtle-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface CardTagProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof cardTagVariants> {
  /** Optional text shown in an accessible tooltip on hover/focus. */
  tooltip?: string | null;
}

/**
 * A compact tag chip, the one chip style for cards, toolbars and labels. Matches the
 * Figma card-tag style (a small squared chip, not the pill-shaped `Badge`).
 * When `tooltip` is provided the chip becomes an accessible tooltip trigger, so
 * the hint works for keyboard and touch users instead of relying on native
 * `title`.
 */
export function CardTag({ className, variant, tooltip, children, ...props }: CardTagProps) {
  const tag = (
    <span className={cn(cardTagVariants({ variant }), className)} {...props}>
      {children}
    </span>
  );

  if (!tooltip) {
    return tag;
  }

  return (
    <Tooltip>
      <TooltipTrigger className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {tag}
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

export { cardTagVariants };
