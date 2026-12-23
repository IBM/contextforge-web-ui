/**
 * McpHealthCard (#5842).
 *
 * Per-server MCP reachability roster over `GET /v1/mcp-servers` (React "MCP servers"):
 * a "Servers" title with a "Refreshed X ago" hint, a top-right fleet status
 * ("Reachable" / "Reduced coverage" / "Unreachable" / "Disabled"), an inline
 * "X of N" summary with component totals, one row per server, and Postgres/Redis
 * dependency chips.
 *
 * Two-tone only (green = enabled + reachable, grey = everything else); errors
 * live in the Activity feed, not here. See `mcpServerRoster.ts` for the pure
 * classification logic.
 *
 * Permissions: `/v1/mcp-servers` is RBAC-scoped server-side (`gateways.read` + token
 * teams), so the card self-gates — a caller without `gateways.read` gets a 403
 * we surface as PermissionDenied, and a scoped caller only ever sees (and counts)
 * their own servers. The footer chips come from the admin-only `/version`
 * endpoint, so we fetch it only when the caller has `admin.system_config` and
 * swallow any 403 locally (the chips just disappear; the card stays healthy).
 */

import { useMemo } from "react";
import { useIntl } from "react-intl";

import { useRouter } from "@/router";

import { useAuth } from "@/auth/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useSystemHealth, type SystemHealthResult } from "@/hooks/useSystemHealth";
import { useMcpServers } from "@/hooks/useMcpServers";
import { useElementWidth } from "@/hooks/useElementWidth";
import { isPermissionDenied } from "@/utils/errors";
import { HealthFooterChips, HealthFooterChipsSkeleton } from "./HealthFooterChips";
import {
  computeRoster,
  headerTone,
  type RosterHeaderKind,
  type SummarySegment,
} from "./mcpServerRoster";
import { PermissionDenied } from "./PermissionDenied";
import { formatRefreshedHint } from "./refreshedHint";
import { ServerRosterRow, ServerRosterRowStacked } from "./ServerRosterRow";
import { StatusDot } from "./StatusDot";

const HEADER_MESSAGE_ID: Record<RosterHeaderKind, string> = {
  reachable: "dashboard.home.mcp.header.reachable",
  reducedCoverage: "dashboard.home.mcp.header.reducedCoverage",
  unreachable: "dashboard.home.mcp.header.unreachable",
  disabled: "dashboard.home.mcp.header.disabled",
};

const SEGMENT_MESSAGE_ID: Record<SummarySegment["kind"], string> = {
  unreachable: "dashboard.home.mcp.summary.unreachable",
  disabled: "dashboard.home.mcp.summary.disabled",
  reachable: "dashboard.home.mcp.summary.reachable",
  pending: "dashboard.home.mcp.summary.pending",
};

// Narrower cards than this show the stacked list, because the table would clip.
// This is the card's width, not the window's.
const ROSTER_WIDE_MIN_PX = 640;

// The card is a summary. Rows past this count live on the MCP servers page.
const ROSTER_MAX_ROWS = 10;

export function McpHealthCard({ health: sharedHealth }: { health?: SystemHealthResult } = {}) {
  const intl = useIntl();
  const { navigate } = useRouter();
  const { hasPermission } = useAuth();
  const { servers, error, isLoading, lastUpdated } = useMcpServers();
  const [rosterRef, rosterWidth] = useElementWidth<HTMLDivElement>();
  const rosterIsWide = rosterWidth >= ROSTER_WIDE_MIN_PX;

  // Footer chips need the admin-only /version endpoint. Reuse the page-level poll
  // when the home passes it in (it already polls /version for the headline), so
  // the mcp view doesn't poll it twice; otherwise fetch it here. Only fetch when
  // the caller can, so non-admins never poll a guaranteed 403.
  const canViewSystem = hasPermission("admin.system_config");
  const ownHealth = useSystemHealth(undefined, canViewSystem && sharedHealth === undefined);
  const { data: health, isLoading: healthLoading, error: healthError } = sharedHealth ?? ownHealth;
  // Show a placeholder only while the request is genuinely in flight — never
  // after a swallowed 403/other error (then the chips simply stay absent).
  const showFooterSkeleton = canViewSystem && !health && healthLoading && !healthError;

  const roster = useMemo(() => computeRoster(servers ?? []), [servers]);
  // sortServers puts the problem rows first, so the cap keeps what needs attention.
  const visibleRows = roster.rows.slice(0, ROSTER_MAX_ROWS);

  // Loading: no data yet.
  if (isLoading && !servers) {
    return (
      <Card size="sm">
        <CardContent className="text-sm text-muted-foreground">
          {intl.formatMessage({ id: "dashboard.home.mcp.loading" })}
        </CardContent>
      </Card>
    );
  }

  // No gateways.read -> 403 -> precise permission gate (authoritative even with
  // a previously-loaded roster: a lost permission should not keep showing data).
  if (isPermissionDenied(error)) {
    return <PermissionDenied />;
  }

  // Only surface the error card when there is no roster to show. Once servers
  // have loaded, a transient (non-403) refetch failure keeps the last-known
  // roster on screen rather than replacing it with an error — useQuery preserves
  // `data` across a failed refetch, and the poll will recover on its own.
  if (!servers) {
    return (
      <Card size="sm">
        <CardContent className="text-sm text-muted-foreground" role="alert">
          {intl.formatMessage({ id: "dashboard.home.mcp.error" })}
        </CardContent>
      </Card>
    );
  }

  // Empty fleet: no header, no footer chips, just the empty copy.
  if (servers.length === 0) {
    return (
      <Card size="sm">
        <CardContent className="text-sm text-muted-foreground">
          {intl.formatMessage({ id: "dashboard.home.mcp.empty" })}
        </CardContent>
      </Card>
    );
  }

  const { summary } = roster;

  // Inline summary: reachable/disabled/... segments followed by component totals,
  // all dot-separated on one line (e.g. "3 of 3 reachable · 42 tools · 3 resources").
  const summaryParts: { key: string; text: string }[] = roster.segments.map((segment) => ({
    key: segment.kind,
    text: intl.formatMessage(
      { id: SEGMENT_MESSAGE_ID[segment.kind] },
      { count: segment.count, total: segment.total },
    ),
  }));
  if (summary.toolCount + summary.resourceCount + summary.promptCount > 0) {
    summaryParts.push({
      key: "components",
      text: intl.formatMessage(
        { id: "dashboard.home.mcp.components" },
        {
          tools: summary.toolCount,
          resources: summary.resourceCount,
          prompts: summary.promptCount,
        },
      ),
    });
  }

  const refreshedText = formatRefreshedHint(intl, lastUpdated);
  const hasHiddenRows = visibleRows.length < roster.rows.length;
  const showChips = canViewSystem && Boolean(health);

  return (
    <Card size="sm">
      <CardContent className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-medium text-foreground">
              {intl.formatMessage({ id: "dashboard.home.mcp.title" })}
            </div>
            {refreshedText && <div className="text-xs text-muted-foreground">{refreshedText}</div>}
          </div>
          {roster.header && (
            <StatusDot
              tone={headerTone(roster.header)}
              className="shrink-0 text-sm text-muted-foreground"
            >
              {intl.formatMessage({ id: HEADER_MESSAGE_ID[roster.header] })}
            </StatusDot>
          )}
        </div>

        {summaryParts.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            {summaryParts.map((part, index) => (
              <span key={part.key} className="flex items-center gap-x-2">
                {index > 0 && <span aria-hidden>·</span>}
                {part.text}
              </span>
            ))}
          </div>
        )}

        {/*
          The roster renders as an aligned <table> when the card is wide enough
          for one line, and as a stacked list otherwise. We measure the card's
          own width (not the viewport) and render the shape that fits, rather than
          morphing one DOM — each shape keeps clean, universally-supported
          semantics (a real table / a real list; no display:contents).
        */}
        <div ref={rosterRef}>
          {rosterIsWide ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="sr-only">
                  <tr>
                    <th scope="col">
                      {intl.formatMessage({ id: "dashboard.home.mcp.column.server" })}
                    </th>
                    <th scope="col">
                      {intl.formatMessage({ id: "dashboard.home.mcp.column.components" })}
                    </th>
                    <th scope="col">
                      {intl.formatMessage({ id: "dashboard.home.mcp.column.lastSeen" })}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((classified) => (
                    <ServerRosterRow key={classified.server.id} classified={classified} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ul role="list" className="flex flex-col gap-3">
              {visibleRows.map((classified) => (
                <ServerRosterRowStacked key={classified.server.id} classified={classified} />
              ))}
            </ul>
          )}
        </div>

        {(showChips || showFooterSkeleton || hasHiddenRows) && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            {canViewSystem && health && <HealthFooterChips data={health} />}
            {showFooterSkeleton && <HealthFooterChipsSkeleton />}
            {hasHiddenRows && (
              <Button
                type="button"
                variant="link"
                onClick={() => navigate("/app/servers")}
                className="ml-auto inline h-auto p-0 text-xs font-medium text-cyan-700 decoration-cyan-300 underline-offset-4 transition hover:text-cyan-800 dark:text-cyan-400 dark:decoration-cyan-700 dark:hover:text-cyan-300"
              >
                {intl.formatMessage(
                  { id: "dashboard.home.mcp.viewAll" },
                  { count: roster.rows.length },
                )}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
