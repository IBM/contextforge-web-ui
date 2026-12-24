// @vitest-environment jsdom
import axe from "axe-core";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import { RECENT_ACTIVITY_POLL_INTERVAL_MS } from "@/hooks/useRecentActivity";
import { RECENT_ACTIVITY_FIXTURE } from "@/mocks/recentActivity";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/test-utils";

import { ActivityView } from "./ActivityView";

const [head, older, next] = RECENT_ACTIVITY_FIXTURE;

it("keeps the Refresh control, status and rows mounted until the new head arrives", async () => {
  let heads = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get("*/api/logs/activity", async () => {
      if (++heads === 1) return HttpResponse.json({ items: [head], has_more: true });
      await gate;
      return HttpResponse.json({ items: [] });
    }),
  );
  const user = userEvent.setup();
  renderWithProviders(<ActivityView />);
  const row = await screen.findByText(head.title);
  const refresh = screen.getByRole("button", { name: "Refresh activity" });
  const status = screen.getByRole("status");
  await user.click(refresh);

  expect(document.activeElement).toBe(refresh);
  expect(screen.getByRole("list")).toHaveAttribute("aria-busy", "true");
  expect(screen.getByRole("status")).toBe(status);
  expect(screen.getByText(head.title)).toBe(row);

  release();
  expect(await screen.findByText("No recent activity.")).toBeInTheDocument();
  expect(document.activeElement).toBe(refresh);
});

it("keeps View more focused while guarding activation and returns focus on exhaustion", async () => {
  let pages = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get("*/api/logs/activity", async ({ request }) => {
      if (!new URL(request.url).searchParams.has("before_id")) {
        return HttpResponse.json({ items: [head], has_more: true });
      }
      if (++pages === 1) {
        await gate;
        return HttpResponse.json({ items: [older], has_more: true });
      }
      return HttpResponse.json({ items: [next], has_more: false });
    }),
  );
  const user = userEvent.setup();
  renderWithProviders(<ActivityView />);
  const more = await screen.findByRole("button", { name: "View more" });

  await user.click(more);
  expect(document.activeElement).toBe(more);
  expect(more).toHaveAttribute("aria-disabled", "true");
  await user.click(more);
  await user.keyboard("{Enter}");
  await waitFor(() => expect(pages).toBe(1));

  release();
  expect(await screen.findByText(older.title)).toBeInTheDocument();
  expect(document.activeElement).toBe(more);
  expect(pages).toBe(1);
  await user.keyboard("{Enter}");
  expect(await screen.findByText(next.title)).toBeInTheDocument();
  expect(screen.queryByText("Counts reflect loaded activity.")).not.toBeInTheDocument();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Refresh activity" }));
});

it("has no axe violations with View more visible", async () => {
  server.use(
    http.get("*/api/logs/activity", () => HttpResponse.json({ items: [head], has_more: true })),
  );
  const { container } = renderWithProviders(<ActivityView />);
  expect(await screen.findByRole("button", { name: "View more" })).toBeVisible();

  // jsdom has no rendered colors for axe's contrast calculation.
  const { violations } = await axe.run(container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(violations).toEqual([]);
});

it("removes both loaded pages when the next poll returns 403", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    let heads = 0;
    server.use(
      http.get("*/api/logs/activity", ({ request }) => {
        if (new URL(request.url).searchParams.has("before_id")) {
          return HttpResponse.json({ items: [older], has_more: false });
        }
        return ++heads === 1
          ? HttpResponse.json({ items: [head], has_more: true })
          : new HttpResponse(null, { status: 403 });
      }),
    );
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(<ActivityView />);
    await user.click(await screen.findByRole("button", { name: "View more" }));
    expect(await screen.findByText(older.title)).toBeInTheDocument();
    expect(screen.getByText(head.title)).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(RECENT_ACTIVITY_POLL_INTERVAL_MS));
    expect(await screen.findByText("You do not have permission to view this.")).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
    expect(screen.queryByText(head.title)).not.toBeInTheDocument();
    expect(screen.queryByText(older.title)).not.toBeInTheDocument();
    unmount();
  } finally {
    vi.useRealTimers();
  }
});
