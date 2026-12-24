/**
 * ActivityView (#5531) — the active-state main content of the Activity feed
 * home view: filter tabs, search, and the list of recent activity.
 *
 * Permission gating lives at the page, not here. `HOME_STATES.activity` declares
 * `requiredPermission: "audit:read"`, so `NonDefaultState` renders a skeleton
 * while permissions load and `PermissionDenied` when the caller lacks it — this
 * component only mounts once the gate is open. That is also why the hook is
 * called without `enabled`: by the time we render, the permission is held.
 *
 * The error path below is therefore not the ordinary denied case. It covers the
 * stale/coarser-permission edge (client says yes, server says 403 — e.g. a
 * team-switch race), which is why it still checks `isPermissionDenied`.
 *
 * Search and severity filters apply to loaded activity.
 *
 * The result count is announced from an always-mounted `role="status"` region,
 * as in `CatalogResults` and `PluginResults`.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useRecentActivity } from "@/hooks/useRecentActivity";
import { cn } from "@/lib/utils";
import type { ActivityItem } from "@/types/activity";
import { isPermissionDenied } from "@/utils/errors";

import { ACTIVITY_FILTERS, ActivityFilters, type ActivityFilter } from "./ActivityFilters";
import { ActivityRow } from "./ActivityRow";
import { EmptyStatePlaceholder } from "./EmptyStatePlaceholder";
import { PermissionDenied } from "./PermissionDenied";

const ACTIVITY_FEED_LIMIT = 100;

function matchesFilter(item: ActivityItem, filter: ActivityFilter): boolean {
  return filter === "all" || item.status === filter;
}

function matchesSearch(item: ActivityItem, needle: string): boolean {
  if (!needle) return true;
  const haystack = [item.title, item.description, item.resource_name, item.actor];
  return haystack.some((field) => field?.toLowerCase().includes(needle));
}

export function ActivityView({ contextKey }: { contextKey?: string }) {
  const intl = useIntl();
  const {
    items,
    isLoading,
    isRefreshing,
    error,
    hasMore,
    isLoadingMore,
    loadMoreError,
    loadMore,
    refresh,
  } = useRecentActivity({ limit: ACTIVITY_FEED_LIMIT, contextKey });
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [search, setSearch] = useState("");
  const refreshRef = useRef<HTMLButtonElement>(null);
  const viewMoreRef = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => {
      if (document.activeElement === button) refreshRef.current?.focus();
    };
  }, []);

  // Counts reflect the fetched feed, not the search results: the tabs are a
  // severity breakdown of what is loaded, so they stay stable while typing.
  const counts = useMemo(() => {
    const byFilter = Object.fromEntries(ACTIVITY_FILTERS.map((id) => [id, 0])) as Record<
      ActivityFilter,
      number
    >;
    for (const item of items) {
      byFilter.all += 1;
      if (item.status === "error") byFilter.error += 1;
      if (item.status === "warning") byFilter.warning += 1;
    }
    return byFilter;
  }, [items]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter((item) => matchesFilter(item, filter) && matchesSearch(item, needle));
  }, [items, filter, search]);

  const announcedCount = useDebouncedValue(visible.length, 300);

  if (isLoading) return <Skeleton className="h-40 w-full rounded-lg" />;

  if (isPermissionDenied(error)) {
    return <PermissionDenied />;
  }

  const hasItems = items.length > 0;
  const loadMoreDisabled = isLoadingMore || isRefreshing;
  return (
    <Tabs
      value={filter}
      onValueChange={(value) => setFilter(value as ActivityFilter)}
      className={hasItems ? "gap-0 rounded-lg border border-border bg-card" : "gap-2"}
    >
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {intl.formatMessage(
          { id: "dashboard.home.activity.resultCount" },
          { count: announcedCount },
        )}
      </p>
      <div className={hasItems ? "px-4 py-3" : undefined}>
        {hasItems && <ActivityFilters counts={counts} search={search} onSearchChange={setSearch} />}
        <div className={cn("flex items-center gap-2", hasItems && "mt-2 justify-end")}>
          {hasMore && (
            <p className="mr-auto text-xs text-muted-foreground">
              {intl.formatMessage({ id: "dashboard.home.activity.loadedCounts" })}
            </p>
          )}
          <Button
            ref={refreshRef}
            type="button"
            variant="outline"
            size="sm"
            aria-disabled={isRefreshing}
            onClick={() => {
              if (!isRefreshing) void refresh();
            }}
          >
            {intl.formatMessage({ id: "dashboard.home.activity.refresh" })}
          </Button>
        </div>
      </div>
      {hasItems ? (
        ACTIVITY_FILTERS.map((id) => (
          <TabsContent key={id} value={id}>
            {id === filter &&
              (visible.length === 0 ? (
                <div
                  aria-busy={isRefreshing}
                  className="border-t border-border px-4 py-8 text-sm text-muted-foreground"
                >
                  {intl.formatMessage({ id: "dashboard.home.activity.noMatches" })}
                </div>
              ) : (
                <ul
                  className={cn(
                    "divide-y divide-border border-t border-border",
                    isRefreshing && "opacity-60",
                  )}
                  aria-busy={isRefreshing}
                  aria-label={intl.formatMessage({ id: "dashboard.home.card.activity" })}
                >
                  {visible.map((item) => (
                    <ActivityRow key={item.id} item={item} />
                  ))}
                </ul>
              ))}
          </TabsContent>
        ))
      ) : (
        <div aria-busy={isRefreshing}>
          <EmptyStatePlaceholder
            messageId={error ? "dashboard.home.activity.error" : "dashboard.home.activity.empty"}
          />
        </div>
      )}
      {hasMore && (
        <div className="flex flex-col items-center gap-2 border-t border-border px-4 py-3">
          {loadMoreError && (
            <p role="alert" className="text-sm text-muted-foreground">
              {intl.formatMessage({ id: "dashboard.home.activity.loadMoreError" })}
            </p>
          )}
          <Button
            ref={viewMoreRef}
            type="button"
            variant="outline"
            size="sm"
            aria-disabled={loadMoreDisabled}
            className="aria-disabled:opacity-50"
            onClick={() => {
              if (!loadMoreDisabled) void loadMore();
            }}
          >
            {intl.formatMessage({
              id: isLoadingMore
                ? "dashboard.home.activity.loadingMore"
                : "dashboard.home.activity.viewMore",
            })}
          </Button>
        </div>
      )}
    </Tabs>
  );
}
