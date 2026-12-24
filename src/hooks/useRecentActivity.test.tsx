import { describe, it, expect, onTestFinished, vi } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { http, HttpResponse } from "msw";

import { activityApi } from "@/api/activity";
import { server } from "@/test/mocks/server";
import { RECENT_ACTIVITY_FIXTURE } from "@/mocks/recentActivity";

import { useRecentActivity } from "./useRecentActivity";

/**
 * Give a released-but-superseded response time to travel back through msw,
 * fetch and the hook. Without the guard under test it would land inside this
 * window and overwrite state, which is exactly what the assertions catch.
 */
async function flushStaleResponse(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("useRecentActivity", () => {
  it("fetches and returns the typed payload", async () => {
    const { result } = renderHook(() => useRecentActivity({ pollIntervalMs: 0 }));

    expect(result.current.isLoading).toBe(true);

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.error).toBeNull();
    expect(result.current.items).toHaveLength(RECENT_ACTIVITY_FIXTURE.length);
    expect(result.current.items[0].id).toBe(RECENT_ACTIVITY_FIXTURE[0].id);
  });

  it("respects the limit parameter", async () => {
    const { result } = renderHook(() => useRecentActivity({ limit: 3, pollIntervalMs: 0 }));

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.items).toHaveLength(3);
  });

  it("sets error state when the server fails", async () => {
    server.use(
      http.get("*/api/logs/activity", () => HttpResponse.json({ detail: "boom" }, { status: 500 })),
    );

    const { result } = renderHook(() => useRecentActivity({ pollIntervalMs: 0 }));

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.error).not.toBeNull();
    expect(result.current.items).toEqual([]);
  });

  it("makes no request while disabled and fetches once enabled", async () => {
    let callCount = 0;
    server.use(
      http.get("*/api/logs/activity", () => {
        callCount += 1;
        return HttpResponse.json({ items: RECENT_ACTIVITY_FIXTURE.slice(0, 2) });
      }),
    );

    const { result, rerender } = renderHook(
      ({ enabled }) => useRecentActivity({ pollIntervalMs: 0, enabled }),
      { initialProps: { enabled: false } },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(callCount).toBe(0);
    expect(result.current.items).toEqual([]);

    rerender({ enabled: true });

    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(callCount).toBe(1);
  });

  it("stays loading when a limit change aborts the first request", async () => {
    let callCount = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get("*/api/logs/activity", async () => {
        callCount += 1;
        await gate;
        return HttpResponse.json({ items: RECENT_ACTIVITY_FIXTURE.slice(0, 2) });
      }),
    );

    const { result, rerender } = renderHook(
      ({ limit }) => useRecentActivity({ limit, pollIntervalMs: 0 }),
      { initialProps: { limit: 10 } },
    );

    await waitFor(() => expect(callCount).toBe(1));
    rerender({ limit: 20 });
    await waitFor(() => expect(callCount).toBe(2));

    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      release?.();
      await gate;
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.items).toHaveLength(2);
  });

  it("ignores a slow poll that resolves after a newer request", async () => {
    let callCount = 0;
    let releaseFirst: (() => void) | undefined;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    server.use(
      http.get("*/api/logs/activity", async () => {
        callCount += 1;
        if (callCount === 1) {
          await firstGate;
          // The stale snapshot: older, and one item shorter than what the
          // newer request already returned.
          return HttpResponse.json({ items: RECENT_ACTIVITY_FIXTURE.slice(0, 1) });
        }
        return HttpResponse.json({ items: RECENT_ACTIVITY_FIXTURE.slice(0, 3) });
      }),
    );

    const { result } = renderHook(() => useRecentActivity({ pollIntervalMs: 0 }));

    await waitFor(() => expect(callCount).toBe(1));

    // A refetch overtakes the still-pending initial request.
    await act(async () => {
      await result.current.refetch();
    });

    expect(callCount).toBe(2);
    await waitFor(() => expect(result.current.items).toHaveLength(3));

    await act(async () => {
      releaseFirst?.();
      await flushStaleResponse();
    });

    expect(result.current.items).toHaveLength(3);
    expect(result.current.items[0].id).toBe(RECENT_ACTIVITY_FIXTURE[0].id);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("keeps the newer error when a stale request succeeds afterwards", async () => {
    let callCount = 0;
    let releaseFirst: (() => void) | undefined;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    server.use(
      http.get("*/api/logs/activity", async () => {
        callCount += 1;
        if (callCount === 1) {
          await firstGate;
          return HttpResponse.json({ items: RECENT_ACTIVITY_FIXTURE.slice(0, 2) });
        }
        return HttpResponse.json({ detail: "boom" }, { status: 500 });
      }),
    );

    const { result } = renderHook(() => useRecentActivity({ pollIntervalMs: 0 }));

    await waitFor(() => expect(callCount).toBe(1));

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => expect(result.current.error).not.toBeNull());

    await act(async () => {
      releaseFirst?.();
      await flushStaleResponse();
    });

    expect(result.current.error).not.toBeNull();
    expect(result.current.items).toEqual([]);
  });

  it("refetch re-hits the endpoint and clears the error", async () => {
    let callCount = 0;
    server.use(
      http.get("*/api/logs/activity", () => {
        callCount += 1;
        if (callCount === 1) {
          return HttpResponse.json({ detail: "boom" }, { status: 500 });
        }
        return HttpResponse.json({ items: RECENT_ACTIVITY_FIXTURE.slice(0, 2) });
      }),
    );

    const { result } = renderHook(() => useRecentActivity({ pollIntervalMs: 0 }));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).not.toBeNull();

    await act(async () => {
      await result.current.refetch();
    });

    expect(callCount).toBe(2);
    expect(result.current.error).toBeNull();
    expect(result.current.items).toHaveLength(2);
  });

  it("keeps the older cursor and results when a head poll overlaps loading more", async () => {
    const [newest, first, initialTail, older, oldest] = RECENT_ACTIVITY_FIXTURE;
    const tail = { ...initialTail, timestamp: "2026-06-08T16:12:20.123456Z" };
    const cursors: [string | null, string | null][] = [];
    let polled = false;
    let releasePage: () => void = () => {};
    const pageGate = new Promise<void>((resolve) => {
      releasePage = resolve;
    });
    server.use(
      http.get("*/api/logs/activity", async ({ request }) => {
        const query = new URL(request.url).searchParams;
        const before = query.get("before");
        if (before) {
          const page = cursors.push([before, query.get("before_id")]);
          if (page === 1) {
            await pageGate;
            return HttpResponse.json({ items: [tail, older], has_more: true });
          }
          return HttpResponse.json({ items: [oldest], has_more: false });
        }
        return HttpResponse.json({
          items: polled ? [newest, first] : [first, tail],
          has_more: true,
        });
      }),
    );

    const { result, rerender } = renderHook(
      ({ pollIntervalMs }) => useRecentActivity({ limit: 2, pollIntervalMs }),
      { initialProps: { pollIntervalMs: 0 } },
    );
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.loadMore();
      void result.current.loadMore();
    });
    await waitFor(() => expect(cursors).toEqual([[tail.timestamp, tail.id]]));
    expect(result.current.isLoadingMore).toBe(true);

    polled = true;
    rerender({ pollIntervalMs: 30 });
    await waitFor(() =>
      expect(result.current.items.map(({ id }) => id)).toEqual([newest.id, first.id, tail.id]),
    );
    rerender({ pollIntervalMs: 0 });

    await act(async () => {
      releasePage();
      await pending;
    });
    expect(result.current.items.map(({ id }) => id)).toEqual([
      newest.id,
      first.id,
      tail.id,
      older.id,
    ]);

    await act(() => result.current.loadMore());
    expect(cursors).toEqual([
      [tail.timestamp, tail.id],
      [older.timestamp, older.id],
    ]);
    expect(result.current.items.map(({ id }) => id)).toEqual([
      newest.id,
      first.id,
      tail.id,
      older.id,
      oldest.id,
    ]);
    expect(result.current.hasMore).toBe(false);
  });

  it("reconciles the current head window while preserving loaded older rows", async () => {
    const rows = Array.from({ length: 6 }, (_, index) => ({
      ...RECENT_ACTIVITY_FIXTURE[0],
      id: `audit:${6 - index}`,
    }));
    const [newest, reclassified, kept, removed, tail, older] = rows;
    let nextHead = [reclassified, kept, removed];
    server.use(
      http.get("*/api/logs/activity", ({ request }) =>
        HttpResponse.json({
          items: new URL(request.url).searchParams.has("before_id") ? [tail, older] : nextHead,
          has_more: !new URL(request.url).searchParams.has("before_id"),
          visibility_scope: "same",
        }),
      ),
    );
    const { result } = renderHook(() => useRecentActivity({ limit: 3, pollIntervalMs: 0 }));
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.loadMore());
    expect(result.current.items).toEqual(rows.slice(1));

    nextHead = [newest, kept, tail];
    await act(() => result.current.refetch());
    expect(result.current.items).toEqual([newest, kept, tail, older]);
    expect(result.current.hasMore).toBe(false);
  });

  it.each([false, true])(
    "evicts retained history when the head is exhausted (empty: %s)",
    async (empty) => {
      const [first, older] = RECENT_ACTIVITY_FIXTURE;
      let expired = false;
      server.use(
        http.get("*/api/logs/activity", ({ request }) => {
          if (expired) return HttpResponse.json({ items: empty ? [] : [first], has_more: false });
          if (new URL(request.url).searchParams.has("before_id")) {
            return HttpResponse.json({ items: [older], has_more: false });
          }
          return HttpResponse.json({ items: [first], has_more: true });
        }),
      );
      const { result } = renderHook(() => useRecentActivity({ limit: 1, pollIntervalMs: 0 }));
      await waitFor(() => expect(result.current.hasMore).toBe(true));
      await act(() => result.current.loadMore());
      expect(result.current.items).toEqual([first, older]);

      expired = true;
      await act(() => result.current.refetch());
      expect(result.current.items).toEqual(empty ? [] : [first]);
      expect(result.current.hasMore).toBe(false);
    },
  );

  it("does not bring back a hidden row from a page that overlaps a newer head", async () => {
    const [newest, first, hidden, tail, older] = RECENT_ACTIVITY_FIXTURE;
    let head = [first];
    let pageStarted = false;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get("*/api/logs/activity", async ({ request }) => {
        if (new URL(request.url).searchParams.has("before_id")) {
          pageStarted = true;
          await gate;
          return HttpResponse.json({ items: [hidden, tail, older], has_more: false });
        }
        return HttpResponse.json({ items: head, has_more: true });
      }),
    );
    const { result } = renderHook(() => useRecentActivity({ pollIntervalMs: 0 }));
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.loadMore();
    });
    await waitFor(() => expect(pageStarted).toBe(true));

    head = [first, tail];
    await act(() => result.current.refetch());
    head = [newest, first];
    await act(() => result.current.refetch());
    await act(async () => {
      release();
      await pending;
    });
    expect(result.current.items).toEqual([newest, first, tail, older]);
    expect(result.current.hasMore).toBe(false);
  });

  it("reopens View more after exhaustion and fills disjoint poll gaps in order", async () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({
      ...RECENT_ACTIVITY_FIXTURE[0],
      id: `audit:${String(12 - index).padStart(2, "0")}`,
      timestamp: "2026-06-08T16:12:21.123456Z",
    }));
    const headRequests: number[] = [];
    const cursors: (string | null)[] = [];
    let available = 4;
    let releasePage: () => void = () => {};
    const pageGate = new Promise<void>((resolve) => {
      releasePage = resolve;
    });
    server.use(
      http.get("*/api/logs/activity", async ({ request }) => {
        const query = new URL(request.url).searchParams;
        const beforeId = query.get("before_id");
        const visible = rows.slice(-available);
        const start = beforeId ? visible.findIndex((row) => row.id === beforeId) + 1 : 0;
        if (beforeId) {
          cursors.push(beforeId);
          expect(query.get("before")).toBe(rows[0].timestamp);
          if (beforeId === "audit:07") await pageGate;
        } else {
          headRequests.push(available);
        }
        return HttpResponse.json({
          items: visible.slice(start, start + 2),
          has_more: start + 2 < visible.length,
        });
      }),
    );

    const { result } = renderHook(() => useRecentActivity({ limit: 2, pollIntervalMs: 0 }));
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.loadMore());
    expect(result.current.items).toEqual(rows.slice(-4));
    expect(result.current.hasMore).toBe(false);

    available = 8;
    await act(() => result.current.refetch());
    expect(result.current.items).toEqual([...rows.slice(4, 6), ...rows.slice(-4)]);
    expect(result.current.hasMore).toBe(true);

    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.loadMore();
    });
    await waitFor(() => expect(cursors).toEqual(["audit:03", "audit:07"]));
    expect(result.current.isLoadingMore).toBe(true);

    available = 12;
    await act(() => result.current.refetch());
    expect(result.current.items).toEqual([
      ...rows.slice(0, 2),
      ...rows.slice(4, 6),
      ...rows.slice(-4),
    ]);
    expect(result.current.isLoadingMore).toBe(true);
    await act(async () => {
      releasePage();
      await pending;
    });
    expect(result.current.items).toEqual([...rows.slice(0, 2), ...rows.slice(4)]);

    for (const cursor of ["audit:11", "audit:09", "audit:05"]) {
      expect(result.current.hasMore).toBe(true);
      await act(() => result.current.loadMore());
      expect(cursors[cursors.length - 1]).toBe(cursor);
    }
    expect(result.current.items).toEqual(rows);
    expect(result.current.hasMore).toBe(false);
    expect(headRequests).toEqual([4, 8, 12]);
    expect(cursors).toEqual(["audit:03", "audit:07", "audit:11", "audit:09", "audit:05"]);
  });

  it.each(["head", "page"] as const)("resets history on a narrower %s response", async (change) => {
    const [first, older, allowed] = RECENT_ACTIVITY_FIXTURE;
    let reduced = false;
    let blockNext = false;
    let pendingStarted = false;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get("*/api/logs/activity", async ({ request }) => {
        const page = new URL(request.url).searchParams.has("before_id");
        const response = reduced
          ? { items: page ? [] : [allowed], has_more: false, visibility_scope: "narrow" }
          : { items: [page ? older : first], has_more: true, visibility_scope: "wide" };
        if (blockNext) {
          blockNext = false;
          pendingStarted = true;
          await gate;
        }
        return HttpResponse.json(response);
      }),
    );
    const { result } = renderHook(() => useRecentActivity({ limit: 1, pollIntervalMs: 0 }));
    await waitFor(() => expect(result.current.items).toEqual([first]));
    blockNext = true;
    let pending: Promise<void> | undefined;
    act(() => {
      pending = change === "head" ? result.current.loadMore() : result.current.refetch();
    });
    await waitFor(() => expect(pendingStarted).toBe(true));
    reduced = true;
    await act(() => (change === "head" ? result.current.refetch() : result.current.loadMore()));
    expect(result.current.items).toEqual([allowed]);
    expect(result.current.hasMore).toBe(false);

    await act(async () => {
      release();
      await pending;
    });
    expect(result.current.items).toEqual([]);
    expect(result.current.isLoadingMore).toBe(false);

    await act(() => result.current.refetch());
    expect(result.current.items).toEqual([allowed]);
  });

  it.each([
    ["head", 200],
    ["head", 403],
    ["page", 200],
    ["page", 403],
  ] as const)(
    "honors late %s access evidence (%i) after an established scope changes",
    async (kind, status) => {
      const [initial, broad, narrow] = RECENT_ACTIVITY_FIXTURE;
      let heads = 0;
      let pendingStarted = false;
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        http.get("*/api/logs/activity", async ({ request }) => {
          const page = new URL(request.url).searchParams.has("before_id");
          if (!page) heads += 1;
          if (page || (kind === "head" && heads === 2)) {
            pendingStarted = true;
            await gate;
            return status === 403
              ? new HttpResponse(null, { status })
              : HttpResponse.json({ items: [narrow], visibility_scope: "S2" });
          }
          switch (heads - (kind === "head" ? 1 : 0)) {
            case 0:
            case 1:
              return HttpResponse.json({
                items: [initial],
                has_more: true,
                visibility_scope: "S0",
              });
            case 2:
              return HttpResponse.json({ items: [broad], has_more: true, visibility_scope: "S1" });
            case 3:
              return new HttpResponse(null, { status: 500 });
            default:
              return HttpResponse.json({ items: [narrow], visibility_scope: "S2" });
          }
        }),
      );

      const { result } = renderHook(() => useRecentActivity({ limit: 1, pollIntervalMs: 0 }));
      await waitFor(() => expect(result.current.items).toEqual([initial]));
      let pending: Promise<void> | undefined;
      act(() => {
        pending = kind === "head" ? result.current.refetch() : result.current.loadMore();
      });
      await waitFor(() => expect(pendingStarted).toBe(true));

      await act(() => result.current.refetch());
      expect(result.current.items).toEqual([broad]);
      expect(result.current.hasMore).toBe(true);
      expect(result.current.isLoadingMore).toBe(false);
      await act(() => result.current.refetch());
      expect(result.current.error).toMatchObject({ status: 500 });

      await act(async () => {
        release();
        await pending;
      });
      expect(result.current.items).toEqual([]);
      expect(result.current.hasMore).toBe(false);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isLoadingMore).toBe(false);
      expect(result.current.error).toMatchObject({ status: 500 });

      await act(() => result.current.refetch());
      expect(result.current.items).toEqual([narrow]);
      expect(result.current.error).toBeNull();
    },
  );

  describe.each([200, 401, 403])("superseded access response %i", (status) => {
    const scenarios = [
      "older first",
      "newer first",
      "broader success",
      "broader success first",
    ] as const;
    it.each(scenarios)("clears history with %s", async (order) => {
      const [first, older, narrow, narrowOlder] = RECENT_ACTIVITY_FIXTURE;
      const newerSucceeds = order === "broader success" || order === "broader success first";
      let headCount = 0;
      let pageCount = 0;
      let releaseOlder: () => void = () => {};
      let releaseNewer: () => void = () => {};
      const olderGate = new Promise<void>((resolve) => {
        releaseOlder = resolve;
      });
      const newerGate = new Promise<void>((resolve) => {
        releaseNewer = resolve;
      });
      server.use(
        http.get("*/api/logs/activity", async ({ request }) => {
          const beforeId = new URL(request.url).searchParams.get("before_id");
          if (beforeId) {
            pageCount += 1;
            if (beforeId === narrow.id) {
              return HttpResponse.json({
                items: [narrowOlder],
                has_more: false,
                visibility_scope: "narrow",
              });
            }
            return HttpResponse.json({ items: [older], has_more: true, visibility_scope: "wide" });
          }
          headCount += 1;
          if (headCount === 1) {
            return HttpResponse.json({ items: [first], has_more: true, visibility_scope: "wide" });
          }
          if (headCount === 2) {
            await olderGate;
            if (status !== 200) return new HttpResponse(null, { status });
            return HttpResponse.json({
              items: [narrow],
              has_more: false,
              visibility_scope: "narrow",
            });
          }
          if (headCount === 3) {
            await newerGate;
            if (!newerSucceeds) return new HttpResponse(null, { status: 500 });
            return HttpResponse.json({ items: [first], has_more: true, visibility_scope: "wide" });
          }
          return HttpResponse.json({ items: [narrow], has_more: true, visibility_scope: "narrow" });
        }),
      );
      const { result } = renderHook(() => useRecentActivity({ limit: 1, pollIntervalMs: 0 }));
      await waitFor(() => expect(result.current.hasMore).toBe(true));
      await act(() => result.current.loadMore());
      expect(result.current.items).toEqual([first, older]);

      let olderPoll: Promise<void> | undefined;
      let newerPoll: Promise<void> | undefined;
      act(() => {
        olderPoll = result.current.refetch();
      });
      await waitFor(() => expect(headCount).toBe(2));
      act(() => {
        newerPoll = result.current.refetch();
      });
      await waitFor(() => expect(headCount).toBe(3));

      const finishOlder = () =>
        act(async () => {
          releaseOlder();
          await olderPoll;
        });
      const finishNewer = () =>
        act(async () => {
          releaseNewer();
          await newerPoll;
        });
      if (order === "older first" || order === "broader success") {
        await finishOlder();
        expect(result.current.items).toEqual([]);
        await finishNewer();
      } else {
        await finishNewer();
        if (newerSucceeds) expect(result.current.items).toEqual([first, older]);
        else expect(result.current.error).toMatchObject({ status: 500 });
        await finishOlder();
      }
      expect(result.current.items).toEqual([]);
      expect(result.current.hasMore).toBe(false);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isLoadingMore).toBe(false);
      await act(() => result.current.loadMore());
      expect(pageCount).toBe(1);
      if (!newerSucceeds) {
        expect(result.current.error).toMatchObject({ status: 500 });
        return;
      }

      expect(result.current.error).toBeNull();
      await act(() => result.current.refetch());
      expect(result.current.items).toEqual([narrow]);
      expect(result.current.hasMore).toBe(true);
      await act(() => result.current.loadMore());
      expect(result.current.items).toEqual([narrow, narrowOlder]);
      expect(result.current.hasMore).toBe(false);
    });
  });

  describe.each(["initial load", "explicit refresh"] as const)("first marker after %s", (phase) => {
    const duringRefresh = phase === "explicit refresh";

    it("publishes the newer head when both overlapping heads agree", async () => {
      const [old, fresh, prior] = RECENT_ACTIVITY_FIXTURE;
      const list = vi.spyOn(activityApi, "list");
      onTestFinished(() => {
        list.mockRestore();
      });
      let calls = phase === "initial load" ? 0 : -1;
      let releaseOlder: () => void = () => {};
      let releaseNewer: () => void = () => {};
      const olderGate = new Promise<void>((resolve) => {
        releaseOlder = resolve;
      });
      const newerGate = new Promise<void>((resolve) => {
        releaseNewer = resolve;
      });
      server.use(
        http.get("*/api/logs/activity", async () => {
          calls += 1;
          if (calls === 0) return HttpResponse.json({ items: [prior], visibility_scope: "S0" });
          if (calls === 1) {
            await olderGate;
            return HttpResponse.json({ items: [old], visibility_scope: "S0" });
          }
          await newerGate;
          return HttpResponse.json({ items: [fresh], has_more: true, visibility_scope: "S0" });
        }),
      );
      const { result } = renderHook(() => useRecentActivity({ pollIntervalMs: 0 }));
      let refresh: Promise<void> | undefined;
      if (duringRefresh) {
        await waitFor(() => expect(result.current.items).toEqual([prior]));
        act(() => {
          refresh = result.current.refresh();
        });
      }
      await waitFor(() => expect(calls).toBe(1));
      expect(result.current.isLoading).toBe(!duringRefresh);
      expect(result.current.isRefreshing).toBe(duringRefresh);
      expect(result.current.items).toEqual(duringRefresh ? [prior] : []);
      let newerPoll: Promise<void> | undefined;
      act(() => {
        newerPoll = result.current.refetch();
      });
      await waitFor(() => expect(calls).toBe(2));
      const olderResult = list.mock.results[phase === "initial load" ? 0 : 1];
      if (olderResult?.type !== "return") {
        throw new Error("Expected the older activity request to return a promise");
      }
      const olderResponse = olderResult.value;

      await act(async () => {
        releaseOlder();
        await olderResponse;
        await refresh;
      });
      expect(result.current.items).toEqual(duringRefresh ? [prior] : []);
      expect(result.current.isLoading).toBe(!duringRefresh);
      expect(result.current.isRefreshing).toBe(duringRefresh);
      await act(async () => {
        releaseNewer();
        await newerPoll;
      });
      expect(result.current.items).toEqual([fresh]);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isRefreshing).toBe(false);
      expect(result.current.hasMore).toBe(true);
      expect(result.current.error).toBeNull();
    });

    it.each([
      ["older first", 200],
      ["newer first", 200],
      ["older first", 403],
      ["newer first", 403],
    ] as const)(
      "honors overlapping access evidence with %s and status %i",
      async (order, status) => {
        const [broad, narrow, prior] = RECENT_ACTIVITY_FIXTURE;
        const list = vi.spyOn(activityApi, "list");
        onTestFinished(() => {
          list.mockRestore();
        });
        let calls = phase === "initial load" ? 0 : -1;
        let releaseOlder: () => void = () => {};
        let releaseNewer: () => void = () => {};
        const olderGate = new Promise<void>((resolve) => {
          releaseOlder = resolve;
        });
        const newerGate = new Promise<void>((resolve) => {
          releaseNewer = resolve;
        });
        server.use(
          http.get("*/api/logs/activity", async () => {
            calls += 1;
            if (calls === 0)
              return HttpResponse.json({ items: [prior], visibility_scope: "prior" });
            if (calls === 1) {
              await olderGate;
              return status === 403
                ? new HttpResponse(null, { status })
                : HttpResponse.json({ items: [narrow], visibility_scope: "narrow" });
            }
            if (calls === 2) {
              await newerGate;
              return HttpResponse.json({
                items: [broad],
                has_more: true,
                visibility_scope: "wide",
              });
            }
            return HttpResponse.json({ items: [narrow], visibility_scope: "narrow" });
          }),
        );

        const { result } = renderHook(() => useRecentActivity({ pollIntervalMs: 0 }));
        let refresh: Promise<void> | undefined;
        if (duringRefresh) {
          await waitFor(() => expect(result.current.items).toEqual([prior]));
          act(() => {
            refresh = result.current.refresh();
          });
        }
        await waitFor(() => expect(calls).toBe(1));
        expect(result.current.isLoading).toBe(!duringRefresh);
        expect(result.current.isRefreshing).toBe(duringRefresh);
        expect(result.current.items).toEqual(duringRefresh ? [prior] : []);
        let newerPoll: Promise<void> | undefined;
        act(() => {
          newerPoll = result.current.refetch();
        });
        await waitFor(() => expect(calls).toBe(2));
        const olderResult = list.mock.results[phase === "initial load" ? 0 : 1];
        if (olderResult?.type !== "return") {
          throw new Error("Expected the older activity request to return a promise");
        }
        const olderResponse = olderResult.value;

        if (order === "newer first") {
          await act(async () => {
            releaseNewer();
            await newerPoll;
          });
          expect(result.current.items).toEqual([broad]);
          expect(result.current.hasMore).toBe(true);
          expect(result.current.isLoading).toBe(false);
          expect(result.current.isRefreshing).toBe(false);
        }
        await act(async () => {
          releaseOlder();
          await olderResponse.catch(() => undefined);
          await refresh;
        });
        const newerHeadPending = order === "older first" && status === 200;
        await waitFor(() => {
          expect(result.current.items).toEqual([]);
          expect(result.current.hasMore).toBe(false);
          expect(result.current.isLoading).toBe(newerHeadPending && !duringRefresh);
          expect(result.current.isRefreshing).toBe(newerHeadPending && duringRefresh);
        });

        if (order === "older first") {
          await act(async () => {
            releaseNewer();
            await newerPoll;
          });
          expect(result.current.items).toEqual([]);
          expect(result.current.hasMore).toBe(false);
          expect(result.current.isLoading).toBe(false);
          expect(result.current.isRefreshing).toBe(false);
        }

        await act(() => result.current.refetch());
        expect(result.current.items).toEqual([narrow]);
        expect(result.current.error).toBeNull();
      },
    );
  });

  it("ignores a superseded visibility mismatch after explicit refresh", async () => {
    const [first, fresh] = RECENT_ACTIVITY_FIXTURE;
    let calls = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get("*/api/logs/activity", async () => {
        calls += 1;
        if (calls === 2) {
          await gate;
          return HttpResponse.json({ items: [], visibility_scope: "narrow" });
        }
        return HttpResponse.json({
          items: [calls === 1 ? first : fresh],
          visibility_scope: "wide",
        });
      }),
    );
    const { result } = renderHook(() => useRecentActivity({ pollIntervalMs: 0 }));
    await waitFor(() => expect(result.current.items).toEqual([first]));
    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.refetch();
    });
    await waitFor(() => expect(calls).toBe(2));
    await act(() => result.current.refresh());
    expect(result.current.items).toEqual([fresh]);
    await act(async () => {
      release();
      await pending;
    });
    expect(result.current.items).toEqual([fresh]);
  });

  it("clears rows retained during refresh if a superseded page returns 403", async () => {
    const [first, fresh] = RECENT_ACTIVITY_FIXTURE;
    let heads = 0;
    let pageStarted = false;
    let releasePage: () => void = () => {};
    let releaseHead: () => void = () => {};
    const pageGate = new Promise<void>((resolve) => {
      releasePage = resolve;
    });
    const headGate = new Promise<void>((resolve) => {
      releaseHead = resolve;
    });
    server.use(
      http.get("*/api/logs/activity", async ({ request }) => {
        if (new URL(request.url).searchParams.has("before_id")) {
          pageStarted = true;
          await pageGate;
          return new HttpResponse(null, { status: 403 });
        }
        if (++heads === 1) return HttpResponse.json({ items: [first], has_more: true });
        if (heads === 2) await headGate;
        return HttpResponse.json({ items: [fresh] });
      }),
    );
    const { result } = renderHook(() => useRecentActivity({ pollIntervalMs: 0 }));
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    let page: Promise<void> | undefined;
    act(() => {
      page = result.current.loadMore();
    });
    await waitFor(() => expect(pageStarted).toBe(true));
    let refresh: Promise<void> | undefined;
    act(() => {
      refresh = result.current.refresh();
    });
    await waitFor(() => expect(heads).toBe(2));
    expect(result.current.isRefreshing).toBe(true);
    expect(result.current.items).toEqual([first]);

    await act(async () => {
      releasePage();
      await page;
    });
    expect(result.current.items).toEqual([]);
    expect(result.current.error).toMatchObject({ status: 403 });
    await act(async () => {
      releaseHead();
      await refresh;
    });
    expect(result.current.items).toEqual([]);
    await act(() => result.current.refetch());
    expect(result.current.items).toEqual([fresh]);
  });

  it("restarts exhausted history on refresh and finds a late-committed row", async () => {
    const [first, second, late] = RECENT_ACTIVITY_FIXTURE;
    let rows = [first, second];
    server.use(
      http.get("*/api/logs/activity", ({ request }) => {
        const cursor = new URL(request.url).searchParams.get("before_id");
        const start = cursor ? rows.findIndex((row) => row.id === cursor) + 1 : 0;
        return HttpResponse.json({
          items: rows.slice(start, start + 1),
          has_more: start + 1 < rows.length,
        });
      }),
    );
    const { result } = renderHook(() => useRecentActivity({ limit: 1, pollIntervalMs: 0 }));
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.loadMore());
    expect(result.current.hasMore).toBe(false);
    rows = [...rows, late];

    await act(() => result.current.refetch());
    expect(result.current.items).toEqual([first, second]);
    expect(result.current.hasMore).toBe(false);
    await act(() => result.current.refresh());
    expect(result.current.items).toEqual([first]);
    expect(result.current.hasMore).toBe(true);
    await act(() => result.current.loadMore());
    await act(() => result.current.loadMore());
    expect(result.current.items).toEqual(rows);
    expect(result.current.hasMore).toBe(false);
  });

  it("retains rows and retries the same cursor after a page failure", async () => {
    const [first, second] = RECENT_ACTIVITY_FIXTURE;
    const attempts: string[] = [];
    server.use(
      http.get("*/api/logs/activity", ({ request }) => {
        const beforeId = new URL(request.url).searchParams.get("before_id");
        if (!beforeId) return HttpResponse.json({ items: [first], has_more: true });
        attempts.push(beforeId);
        if (attempts.length === 1) return new HttpResponse(null, { status: 500 });
        return HttpResponse.json({ items: [second], has_more: false });
      }),
    );
    const { result } = renderHook(() => useRecentActivity({ limit: 1, pollIntervalMs: 0 }));
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    await act(() => result.current.loadMore());
    expect(result.current.loadMoreError).not.toBeNull();
    expect(result.current.items).toEqual([first]);
    expect(result.current.hasMore).toBe(true);

    await act(() => result.current.loadMore());
    expect(attempts).toEqual([first.id, first.id]);
    expect(result.current.items).toEqual([first, second]);
    expect(result.current.loadMoreError).toBeNull();
    expect(result.current.hasMore).toBe(false);
  });

  it("hides old context rows immediately and ignores an in-flight page", async () => {
    const [first, older, newContext] = RECENT_ACTIVITY_FIXTURE;
    let releasePage: () => void = () => {};
    const pageGate = new Promise<void>((resolve) => {
      releasePage = resolve;
    });
    let headCount = 0;
    let pageStarted = false;
    server.use(
      http.get("*/api/logs/activity", async ({ request }) => {
        if (new URL(request.url).searchParams.has("before_id")) {
          pageStarted = true;
          await pageGate;
          return HttpResponse.json({ items: [older], has_more: false });
        }
        headCount += 1;
        return headCount === 1
          ? HttpResponse.json({ items: [first], has_more: true })
          : HttpResponse.json({ items: [newContext], has_more: false });
      }),
    );
    const { result, rerender } = renderHook(
      ({ contextKey }) => useRecentActivity({ limit: 1, pollIntervalMs: 0, contextKey }),
      { initialProps: { contextKey: "first-team" } },
    );
    await waitFor(() => expect(result.current.items).toEqual([first]));
    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.loadMore();
    });
    await waitFor(() => expect(pageStarted).toBe(true));

    rerender({ contextKey: "next-team" });
    expect(result.current.items).toEqual([]);
    expect(result.current.hasMore).toBe(false);
    await waitFor(() => expect(result.current.items).toEqual([newContext]));

    await act(async () => {
      releasePage();
      await pending;
    });
    expect(result.current.items).toEqual([newContext]);
  });

  it("clears retained rows if an older page is forbidden", async () => {
    server.use(
      http.get("*/api/logs/activity", ({ request }) =>
        new URL(request.url).searchParams.has("before")
          ? new HttpResponse(null, { status: 403 })
          : HttpResponse.json({ items: RECENT_ACTIVITY_FIXTURE.slice(0, 1), has_more: true }),
      ),
    );
    const { result } = renderHook(() => useRecentActivity({ limit: 1, pollIntervalMs: 0 }));
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    await act(() => result.current.loadMore());
    expect(result.current.error).toMatchObject({ status: 403 });
    expect(result.current.items).toEqual([]);
    expect(result.current.hasMore).toBe(false);
  });
});
