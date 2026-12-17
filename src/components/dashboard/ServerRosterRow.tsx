/**
 * ServerRosterRow (#5842).
 *
 * A row in the MCP reachability roster, rendered in one of two shapes that
 * McpHealthCard picks by measuring the card's own width (see useElementWidth):
 *
 * - ServerRosterRow (wide): a <tr> in a real <table>, so name, meta and component
 *   count line up as columns across rows.
 * - ServerRosterRowStacked (narrow): a <li> that stacks the same three cells in
 *   one left-aligned column, with the name truncating rather than clipping.
 *
 * Both shapes lead with name and meta; the component count follows.
 *
 * Rendering the ideal DOM per width (instead of morphing one DOM with
 * display:contents or subgrid) keeps semantics clean and support universal. The
 * dot tone and every string come from the pure classification in
 * `mcpServerRoster.ts`.
 *
 * Meta by state:
 * - checking    -> "checking connection…" (name only; no component count,
 *                  since a never-probed server has no trustworthy last-known data)
 * - disabled    -> "disabled X ago" (or a no-time fallback)
 * - reachable /
 *   unreachable -> "last seen X ago" (or a never-seen fallback)
 */

import { useIntl } from "react-intl";

import { TruncatedText } from "@/components/ui/truncated-text";
import { formatLastSeen } from "@/utils/format";
import type { ClassifiedServer } from "./mcpServerRoster";
import { rowTone } from "./mcpServerRoster";
import { StatusDot } from "./StatusDot";

/** Resolve the meta line for a row from its classified state. */
function useMetaText({ server, state }: ClassifiedServer): string {
  const intl = useIntl();

  if (state === "checking") {
    return intl.formatMessage({ id: "dashboard.home.mcp.row.checking" });
  }

  const relative = formatLastSeen(server.lastSeen, { locale: intl.locale });

  if (state === "disabled") {
    return relative
      ? intl.formatMessage({ id: "dashboard.home.mcp.row.disabled" }, { relative })
      : intl.formatMessage({ id: "dashboard.home.mcp.row.disabledNoTime" });
  }

  return relative
    ? intl.formatMessage({ id: "dashboard.home.mcp.row.lastSeen" }, { relative })
    : intl.formatMessage({ id: "dashboard.home.mcp.row.neverSeen" });
}

/** Shared, presentation-agnostic view model for both row shapes. */
function useRosterRow(classified: ClassifiedServer) {
  const intl = useIntl();
  const { server, state } = classified;

  // Never-probed rows have no trustworthy component data to show.
  const showDetails = state !== "checking";
  const componentCount =
    (server.toolCount ?? 0) + (server.resourceCount ?? 0) + (server.promptCount ?? 0);

  return {
    name: server.name,
    tone: rowTone(state),
    meta: useMetaText(classified),
    showDetails,
    componentsText: intl.formatMessage(
      { id: "dashboard.home.mcp.rowComponents" },
      { count: componentCount },
    ),
  };
}

interface ServerRosterRowProps {
  classified: ClassifiedServer;
}

/** Wide shape: a table row whose cells align into shared columns across rows. */
export function ServerRosterRow({ classified }: ServerRosterRowProps) {
  const { name, tone, meta, showDetails, componentsText } = useRosterRow(classified);

  return (
    <tr>
      <td className="whitespace-nowrap py-1.5 pr-6">
        <StatusDot tone={tone}>
          <span className="text-foreground">{name}</span>
        </StatusDot>
      </td>
      {/* w-full makes this column absorb the slack, so the count sits left and
          the meta column stays flush right. */}
      <td className="w-full whitespace-nowrap py-1.5 pr-6 text-muted-foreground">
        {showDetails ? componentsText : null}
      </td>
      <td className="whitespace-nowrap py-1.5 text-right text-muted-foreground">{meta}</td>
    </tr>
  );
}

/** Narrow shape: a stacked list item, one left-aligned cell per line. */
export function ServerRosterRowStacked({ classified }: ServerRosterRowProps) {
  const { name, tone, meta, showDetails, componentsText } = useRosterRow(classified);

  return (
    <li className="flex flex-col gap-y-0.5 text-sm">
      <StatusDot tone={tone} className="flex min-w-0">
        <TruncatedText className="min-w-0 text-foreground">{name}</TruncatedText>
      </StatusDot>
      <span className="text-muted-foreground">{meta}</span>
      {showDetails && <span className="text-muted-foreground">{componentsText}</span>}
    </li>
  );
}
