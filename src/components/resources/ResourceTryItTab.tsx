import { useMemo, useState } from "react";
import { useIntl } from "react-intl";

import { Button } from "@/components/ui/button";
import { ListSearch } from "@/components/ui/list-search";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { ResourceRead } from "@/generated/types";

import { ResourcePreviewPane } from "./ResourcePreviewPane";

/** Maximum number of resource chips shown before the picker truncates and relies on search. */
const MAX_VISIBLE_RESOURCE_CHIPS = 10;

export interface ResourceTryItTabProps {
  resources: NonNullable<ResourceRead>[];
  selectedResourceId?: string;
  onSelectResource: (resource: NonNullable<ResourceRead>) => void;
}

/**
 * "Try it" tab content for the resource details drawer: chip picker →
 * (conditional) args form → snippet tabs → Preview, mirroring the Prompts
 * preview pattern. Duplicated into `components/resources/` rather than
 * sharing primitives with `PromptDetailsPanel` up front.
 */
export function ResourceTryItTab({
  resources,
  selectedResourceId,
  onSelectResource,
}: ResourceTryItTabProps) {
  const intl = useIntl();
  const [searchQuery, setSearchQuery] = useState("");
  const selected = useMemo(
    () => resources.find((r) => r.id === selectedResourceId) ?? resources[0] ?? null,
    [resources, selectedResourceId],
  );

  const filteredResources = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return resources;
    return resources.filter((resource) =>
      (resource.title || resource.name).toLowerCase().includes(query),
    );
  }, [resources, searchQuery]);

  // Cap the chip picker at MAX_VISIBLE_RESOURCE_CHIPS so a gateway with
  // hundreds of resources doesn't push the preview pane out of view — the
  // currently selected resource is pinned into the visible set even when it
  // would otherwise fall past the cap (e.g. selected from the Definition tab).
  const visibleResources = useMemo(() => {
    const base = filteredResources.slice(0, MAX_VISIBLE_RESOURCE_CHIPS);
    if (selected && !base.some((r) => r.id === selected.id)) {
      const selectedStillMatches = filteredResources.some((r) => r.id === selected.id);
      if (selectedStillMatches) {
        return [...base.slice(0, MAX_VISIBLE_RESOURCE_CHIPS - 1), selected];
      }
    }
    return base;
  }, [filteredResources, selected]);

  const hiddenCount = filteredResources.length - visibleResources.length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-sm font-semibold text-foreground">
          {intl.formatMessage({ id: "resources.details.resourcePreview" })}
        </h3>
        {resources.length > MAX_VISIBLE_RESOURCE_CHIPS && (
          <ListSearch
            value={searchQuery}
            onChange={setSearchQuery}
            ariaLabel={intl.formatMessage({ id: "resources.details.searchResources.label" })}
            placeholder={intl.formatMessage({
              id: "resources.details.searchResources.placeholder",
            })}
            expandedWidthClassName="w-48"
          />
        )}
      </div>

      {resources.length > 1 && (
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={intl.formatMessage({ id: "resources.details.selectResource" })}
        >
          {visibleResources.map((resource) => {
            const isSelected = resource.id === selected?.id;
            return (
              <Button
                key={resource.id}
                type="button"
                variant={isSelected ? "outline" : "secondary"}
                size="sm"
                aria-pressed={isSelected}
                title={resource.uriTemplate || resource.uri}
                onClick={() => onSelectResource(resource)}
                className={cn(
                  "rounded-full font-mono text-[12px]",
                  isSelected
                    ? "bg-background text-foreground shadow-xs hover:bg-background"
                    : "border-transparent bg-muted text-muted-foreground hover:bg-muted hover:text-foreground dark:bg-muted/50 dark:hover:bg-muted/50",
                )}
              >
                {resource.title || resource.name}
              </Button>
            );
          })}
          {hiddenCount > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  tabIndex={0}
                  role="img"
                  aria-label={intl.formatMessage(
                    { id: "resources.details.selectResource.moreCount" },
                    { count: hiddenCount },
                  )}
                  className="inline-flex cursor-default items-center rounded-full border border-transparent bg-chip px-3 py-1.5 font-mono text-[12px] text-chip-foreground"
                >
                  +{hiddenCount}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {intl.formatMessage(
                  { id: "resources.details.selectResource.moreCount" },
                  { count: hiddenCount },
                )}
              </TooltipContent>
            </Tooltip>
          )}
          {filteredResources.length === 0 && (
            <p className="text-[13px] text-muted-foreground">
              {intl.formatMessage(
                { id: "resources.details.searchResources.noResults" },
                { query: searchQuery },
              )}
            </p>
          )}
        </div>
      )}

      {selected?.description && (
        <p className="max-w-4xl whitespace-normal break-words text-[13px] leading-4 text-muted-foreground">
          {selected.description}
        </p>
      )}

      {selected && <ResourcePreviewPane key={selected.id} resource={selected} />}
    </div>
  );
}
