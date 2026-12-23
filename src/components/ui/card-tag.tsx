import * as React from "react";

import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const CARD_TAG_CLASS =
  "inline-flex items-center rounded bg-chip px-1.5 py-1 text-xxs font-medium leading-none text-chip-foreground";

export interface CardTagProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** Optional text shown in an accessible tooltip on hover/focus. */
  tooltip?: string | null;
}

/** Compact tag chip. With `tooltip`, it becomes an accessible tooltip trigger. */
export function CardTag({ className, tooltip, children, ...props }: CardTagProps) {
  const tag = (
    <span className={cn(CARD_TAG_CLASS, className)} {...props}>
      {children}
    </span>
  );

  if (!tooltip) {
    return tag;
  }

  return (
    <Tooltip>
      <TooltipTrigger className="inline-flex rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {tag}
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}
