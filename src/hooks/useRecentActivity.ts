import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { activityApi } from "@/api/activity";
import type { ActivityItem, ActivityListResponse } from "@/types/activity";
import { apiErrorStatus } from "@/utils/errors";

export const RECENT_ACTIVITY_POLL_INTERVAL_MS = 30_000;

interface FeedView {
  items: ActivityItem[];
  isLoading: boolean;
  isRefreshing: boolean;
  error: Error | null;
  hasMore: boolean;
  isLoadingMore: boolean;
  loadMoreError: Error | null;
}

interface UseRecentActivityResult extends FeedView {
  refetch: () => Promise<void>;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
}

interface UseRecentActivityOptions {
  /** Defaults to 10. Server clamps to [1, 100]. */
  limit?: number;
  /** Polling cadence override. Pass 0 to disable. */
  pollIntervalMs?: number;
  /** When false, no request is made and the feed stays empty. */
  enabled?: boolean;
  /** Reset the feed when the identity, team, or permissions change. */
  contextKey?: string;
}

type Cursor = Pick<ActivityItem, "timestamp" | "id">;

interface ActivityRange {
  newest: Cursor;
  /** Null means this range reaches the end of the feed. */
  oldest: Cursor | null;
}

interface FeedRun {
  scope: object;
  controller: AbortController;
  refreshGeneration: number;
  headRequest: number;
  invalidatedHeadThrough: number;
  pageRequest: { checkedThrough?: Cursor } | null;
  ranges: ActivityRange[];
  keepHistory: boolean;
  visibility?: { scope: string | undefined };
  retainedVisibility?: { scope: string | undefined };
  pendingVisibility?: { scope: string | undefined; through: number };
  view: FeedView;
}

const EMPTY_FEED: FeedView = {
  items: [],
  isLoading: false,
  isRefreshing: false,
  error: null,
  hasMore: false,
  isLoadingMore: false,
  loadMoreError: null,
};
const LOADING_FEED: FeedView = { ...EMPTY_FEED, isLoading: true };

function discardHistory(run: FeedRun): void {
  run.pageRequest = null;
  run.ranges = [];
  run.keepHistory = false;
}

function isAccessDenied(error: unknown): boolean {
  const status = apiErrorStatus(error);
  return status === 401 || status === 403;
}

function compareNewestFirst(a: Cursor, b: Cursor): number {
  // The API emits UTC timestamps. Keep sub-millisecond precision for cursor order.
  const aTime = a.timestamp.replace(/(?:Z|\+00:00)$/, "");
  const bTime = b.timestamp.replace(/(?:Z|\+00:00)$/, "");
  if (aTime !== bTime) return aTime > bTime ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id > b.id ? -1 : 1;
}

function mergeItems(incoming: ActivityItem[], cached: ActivityItem[]): ActivityItem[] {
  const items = new Map(cached.map((item) => [item.id, item]));
  for (const item of incoming) items.set(item.id, item);
  return [...items.values()].sort(compareNewestFirst);
}

function mergeRanges(ranges: ActivityRange[], incoming: ActivityRange): ActivityRange[] {
  const sorted = [...ranges, incoming].sort((a, b) => compareNewestFirst(a.newest, b.newest));
  const merged: ActivityRange[] = [];
  for (const range of sorted) {
    const previous = merged[merged.length - 1];
    // Distinct ranges leave a gap after the older edge of the newer range.
    if (!previous || (previous.oldest && compareNewestFirst(previous.oldest, range.newest) < 0)) {
      merged.push(range);
    } else if (
      previous.oldest &&
      (!range.oldest || compareNewestFirst(previous.oldest, range.oldest) < 0)
    ) {
      merged[merged.length - 1] = { newest: previous.newest, oldest: range.oldest };
    }
  }
  return merged;
}

export function useRecentActivity(options: UseRecentActivityOptions = {}): UseRecentActivityResult {
  const {
    limit = 10,
    pollIntervalMs = RECENT_ACTIVITY_POLL_INTERVAL_MS,
    enabled = true,
    contextKey,
  } = options;
  const mock = import.meta.env.VITE_USE_MOCK_ACTIVITY === "true";
  const scope = useMemo(
    () => ({ contextKey, enabled, limit, mock }),
    [contextKey, enabled, limit, mock],
  );
  const [snapshot, setSnapshot] = useState<{ scope: object; view: FeedView } | null>(null);
  const active = useRef<FeedRun | null>(null);

  const publish = useCallback((run: FeedRun, view: FeedView) => {
    run.view = view;
    setSnapshot({ scope: run.scope, view });
  }, []);

  const invalidateCachedHistory = useCallback(
    (run: FeedRun, error = run.view.error) => {
      // In-flight heads can report errors. Only a fresh head can restore rows.
      run.invalidatedHeadThrough = run.headRequest;
      run.pendingVisibility = undefined;
      run.retainedVisibility = undefined;
      discardHistory(run);
      publish(run, { ...EMPTY_FEED, error });
    },
    [publish],
  );

  const list = useCallback(
    async (signal: AbortSignal, before?: Cursor): Promise<ActivityListResponse> => {
      if (!mock) return activityApi.list({ limit, signal, before });

      const { RECENT_ACTIVITY_FIXTURE } = await import("@/mocks/recentActivity");
      const start = before
        ? RECENT_ACTIVITY_FIXTURE.findIndex(
            (item) => item.id === before.id && item.timestamp === before.timestamp,
          ) + 1
        : 0;
      const end = start + Math.max(1, Math.min(100, Math.floor(limit)));
      return {
        items: RECENT_ACTIVITY_FIXTURE.slice(start, end),
        has_more: end < RECENT_ACTIVITY_FIXTURE.length,
      };
    },
    [limit, mock],
  );

  const handleFailure = useCallback(
    (run: FeedRun, err: unknown, page: boolean) => {
      const error = err instanceof Error ? err : new Error("Failed to load recent activity");
      if (isAccessDenied(error)) {
        invalidateCachedHistory(run, error);
        return;
      }
      publish(
        run,
        page
          ? { ...run.view, isLoadingMore: false, loadMoreError: error }
          : run.view.isRefreshing
            ? { ...EMPTY_FEED, error }
            : { ...run.view, isLoading: false, error },
      );
      if (!page) run.retainedVisibility = undefined;
    },
    [invalidateCachedHistory, publish],
  );

  const refetch = useCallback(async () => {
    const run = active.current;
    if (!enabled || run?.scope !== scope) return;

    const request = ++run.headRequest;
    const generation = run.refreshGeneration;
    const { signal } = run.controller;
    const isCurrentGeneration = () => !signal.aborted && generation === run.refreshGeneration;
    try {
      const response = await list(signal);
      const marker = response.visibility_scope;
      if (!isCurrentGeneration()) {
        if (!signal.aborted && run.retainedVisibility && marker !== run.retainedVisibility.scope) {
          invalidateCachedHistory(run);
        }
        return;
      }

      if (!run.visibility && request > run.invalidatedHeadThrough) {
        // The first stale head can establish evidence for overlapping heads without publishing.
        const pending = run.pendingVisibility;
        if (pending && request <= pending.through && marker !== pending.scope) {
          invalidateCachedHistory(run);
          return;
        }
        if (request !== run.headRequest) {
          if (run.retainedVisibility && marker !== run.retainedVisibility.scope) {
            run.retainedVisibility = undefined;
            publish(run, { ...EMPTY_FEED, isRefreshing: true });
          }
          run.pendingVisibility = { scope: marker, through: run.headRequest };
          return;
        }
      }

      const scopeChanged = marker !== run.visibility?.scope;
      if (request !== run.headRequest || request <= run.invalidatedHeadThrough) {
        if (run.visibility && scopeChanged) invalidateCachedHistory(run);
        return;
      }
      if (scopeChanged) discardHistory(run);
      run.visibility = { scope: marker };
      run.pendingVisibility = undefined;
      run.retainedVisibility = undefined;
      const first = response.items[0];
      const last = response.items[response.items.length - 1];
      const oldest = response.has_more === true && last ? last : null;
      if (!oldest) discardHistory(run);
      else if (!run.keepHistory) run.ranges = [];
      const page = run.pageRequest;
      if (
        page &&
        oldest &&
        (!page.checkedThrough || compareNewestFirst(oldest, page.checkedThrough) > 0)
      ) {
        page.checkedThrough = oldest;
      }
      if (first) {
        run.ranges = mergeRanges(run.ranges, {
          newest: first,
          oldest,
        });
      }
      // The head covers everything through its last cursor, or the entire feed
      // when exhausted. Cached rows below a partial head can still be valid.
      const history =
        run.keepHistory && oldest
          ? run.view.items.filter((item) => compareNewestFirst(item, oldest) > 0)
          : [];
      publish(run, {
        ...(scopeChanged || !oldest ? EMPTY_FEED : run.view),
        items: mergeItems(response.items, history),
        hasMore: !!run.ranges[0]?.oldest,
        isLoading: false,
        isRefreshing: false,
        error: null,
      });
    } catch (error) {
      if (!isCurrentGeneration()) {
        if (!signal.aborted && run.retainedVisibility && isAccessDenied(error)) {
          handleFailure(run, error, false);
        }
        return;
      }
      if (request === run.headRequest) handleFailure(run, error, false);
      else if (isAccessDenied(error)) invalidateCachedHistory(run);
    }
  }, [enabled, scope, list, publish, handleFailure, invalidateCachedHistory]);

  const refresh = useCallback(async () => {
    const run = active.current;
    if (!enabled || run?.scope !== scope || run.view.isRefreshing) return;

    run.refreshGeneration += 1;
    discardHistory(run);
    run.retainedVisibility = run.visibility;
    run.visibility = undefined;
    run.pendingVisibility = undefined;
    publish(run, {
      ...run.view,
      isRefreshing: true,
      isLoadingMore: false,
      loadMoreError: null,
    });
    await refetch();
  }, [enabled, scope, publish, refetch]);

  const loadMore = useCallback(async () => {
    const run = active.current;
    if (!enabled || run?.scope !== scope || run.pageRequest) return;
    const cursor = run.ranges[0]?.oldest;
    if (!cursor) return;

    const request: NonNullable<FeedRun["pageRequest"]> = {};
    const generation = run.refreshGeneration;
    const { signal } = run.controller;
    const isCurrentGeneration = () => !signal.aborted && generation === run.refreshGeneration;
    run.pageRequest = request;
    run.keepHistory = true;
    publish(run, { ...run.view, isLoadingMore: true, loadMoreError: null });

    try {
      const response = await list(signal, cursor);
      if (!isCurrentGeneration()) {
        if (
          !signal.aborted &&
          run.retainedVisibility &&
          response.visibility_scope !== run.retainedVisibility.scope
        ) {
          invalidateCachedHistory(run);
        }
        return;
      }
      if (response.visibility_scope !== run.visibility?.scope) {
        const currentPage = request === run.pageRequest;
        invalidateCachedHistory(run);
        if (currentPage) await refetch();
        return;
      }
      if (request !== run.pageRequest) return;

      const older = response.items.filter((item) => compareNewestFirst(item, cursor) > 0);
      const last = older[older.length - 1];
      // Anchor this range at the requested cursor, even if a poll opens a newer gap.
      run.ranges = mergeRanges(run.ranges, {
        newest: cursor,
        oldest: response.has_more === true && last ? last : null,
      });
      run.pageRequest = null;
      const checkedThrough = request.checkedThrough;
      publish(run, {
        ...run.view,
        // A pending page cannot overwrite windows checked by subsequent polls.
        items: mergeItems(
          checkedThrough
            ? older.filter((item) => compareNewestFirst(item, checkedThrough) > 0)
            : older,
          run.view.items,
        ),
        hasMore: !!run.ranges[0]?.oldest,
        isLoadingMore: false,
      });
    } catch (error) {
      if (!isCurrentGeneration()) {
        if (!signal.aborted && run.retainedVisibility && isAccessDenied(error)) {
          handleFailure(run, error, true);
        }
        return;
      }
      if (request !== run.pageRequest) {
        if (isAccessDenied(error)) invalidateCachedHistory(run);
        return;
      }
      run.pageRequest = null;
      handleFailure(run, error, true);
    }
  }, [enabled, scope, list, publish, handleFailure, invalidateCachedHistory, refetch]);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    active.current = {
      scope,
      controller,
      refreshGeneration: 0,
      headRequest: 0,
      invalidatedHeadThrough: 0,
      pageRequest: null,
      ranges: [],
      keepHistory: false,
      view: LOADING_FEED,
    };
    void refetch();
    return () => {
      controller.abort();
      active.current = null;
    };
  }, [enabled, scope, refetch]);

  useEffect(() => {
    if (!enabled || mock || pollIntervalMs <= 0) return;
    const timer = window.setInterval(() => void refetch(), pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [enabled, mock, pollIntervalMs, refetch]);

  const view = snapshot?.scope === scope ? snapshot.view : enabled ? LOADING_FEED : EMPTY_FEED;
  return { ...view, refetch, refresh, loadMore };
}
