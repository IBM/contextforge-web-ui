import type { Ref } from "react";
import type { LucideIcon } from "lucide-react";
import { useIntl } from "react-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface ComponentTestHeaderProps {
  title: string;
  icon: LucideIcon;
  label: string;
  onClear: () => void;
  clearAccessibleLabel: string;
  headingRef?: Ref<HTMLHeadingElement>;
}

export function ComponentTestHeader({
  title,
  icon: Icon,
  label,
  onClear,
  clearAccessibleLabel,
  headingRef,
}: ComponentTestHeaderProps) {
  const intl = useIntl();
  return (
    <div className="border-t border-border pt-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-4">
          <h3
            ref={headingRef}
            tabIndex={-1}
            className="rounded-sm text-sm font-semibold text-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
          >
            {title}
          </h3>
          <Button
            type="button"
            variant="outline"
            size="xs"
            aria-label={clearAccessibleLabel}
            onClick={onClear}
          >
            {intl.formatMessage({ id: "common.button.clear" })}
          </Button>
        </div>
        <Badge
          variant="secondary"
          className="inline-flex max-w-full items-center gap-1.5 rounded-sm px-2 py-0.5 text-xs text-muted-foreground"
        >
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate" title={label}>
            {label}
          </span>
        </Badge>
      </div>
    </div>
  );
}
