/**
 * Selectable rows in the source list. `SourceRow` is the shared layout; the MCP server
 * and agent rows fill in their own icon, counts and status.
 */
import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import { Bot, Building2, Lock, Users } from "lucide-react";
import { MCPIcon } from "@/components/icons/MCPIcon";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusIndicator } from "@/components/ui/status-indicator";
import { TruncatedText } from "@/components/ui/truncated-text";
import { ServerStatusIndicator } from "@/components/servers/ServerStatusIndicator";
import { getAvailabilityPresentation } from "@/lib/serverStatus";
import type { OAuthStatusEntry } from "@/api/oauth";
import {
  getAgentAvailability,
  getPromptCount,
  getResourceCount,
  getToolCount,
  type ListedAgent,
  type ListedMCPServer,
} from "@/components/gateways/useSourceOptions";

export const SOURCE_LIST_CLASS =
  "grid grid-cols-[auto_minmax(180px,1fr)_minmax(220px,1fr)_auto_auto] gap-y-1";

const SOURCE_ROW_CLASS =
  "col-span-full grid min-h-10 grid-cols-subgrid items-center gap-x-3 rounded-lg bg-row py-2.5 text-xsm hover:bg-row-hover";

type SourceVisibility = ListedMCPServer["visibility"] | ListedAgent["visibility"];

function getVisibilityConfig(visibility: SourceVisibility) {
  switch (visibility) {
    case "private":
      return { Icon: Lock, labelId: "gateways.createServer.visibility.private" };
    case "team":
      return { Icon: Users, labelId: "gateways.createServer.visibility.team" };
    default:
      return { Icon: Building2, labelId: "gateways.createServer.visibility.public" };
  }
}

interface SourceRowProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  selectLabel: string;
  name: string;
  icon: ReactNode;
  counts: ReactNode;
  visibility: SourceVisibility;
  status: ReactNode;
}

export function SourceRow({
  checked,
  onCheckedChange,
  selectLabel,
  name,
  icon,
  counts,
  visibility,
  status,
}: SourceRowProps) {
  const intl = useIntl();
  const visibilityConfig = getVisibilityConfig(visibility);
  const VisibilityIcon = visibilityConfig.Icon;

  return (
    <div className={SOURCE_ROW_CLASS}>
      <Checkbox
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        aria-label={selectLabel}
        className="ml-3 border-muted-foreground dark:border-muted-foreground"
      />
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-muted text-foreground">
          {icon}
        </span>
        <TruncatedText className="min-w-0 text-xsm font-medium text-foreground">
          {name}
        </TruncatedText>
      </div>
      <div className="flex min-w-0 items-center gap-2 text-muted-foreground">{counts}</div>
      <span className="mr-2 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <VisibilityIcon className="size-3" />
        {intl.formatMessage({ id: visibilityConfig.labelId })}
      </span>
      <span className="mr-4 min-w-0">{status}</span>
    </div>
  );
}

function CountSeparator() {
  return <span className="text-border">•</span>;
}

export function MCPServerSourceRow({
  server,
  checked,
  onCheckedChange,
  oauthStatus,
  onRetryOAuthStatus,
}: {
  server: ListedMCPServer;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  oauthStatus: OAuthStatusEntry | undefined;
  onRetryOAuthStatus: () => void;
}) {
  const intl = useIntl();

  return (
    <SourceRow
      checked={checked}
      onCheckedChange={onCheckedChange}
      selectLabel={intl.formatMessage(
        { id: "gateways.source.selectSource" },
        { name: server.name },
      )}
      name={server.name}
      icon={<MCPIcon className="size-3.5 [&_path]:fill-current" />}
      visibility={server.visibility}
      counts={
        <>
          <span className="whitespace-nowrap">
            {intl.formatMessage({ id: "gateways.card.toolCount" }, { count: getToolCount(server) })}
          </span>
          <CountSeparator />
          <span className="whitespace-nowrap">
            {intl.formatMessage(
              { id: "gateways.card.resourceCount" },
              { count: getResourceCount(server) },
            )}
          </span>
          <CountSeparator />
          <span className="whitespace-nowrap">
            {intl.formatMessage(
              { id: "gateways.card.promptCount" },
              { count: getPromptCount(server) },
            )}
          </span>
        </>
      }
      status={
        <ServerStatusIndicator
          server={server}
          oauthStatus={oauthStatus}
          onRetry={onRetryOAuthStatus}
          authorizationManagementHint
          compact
          className="justify-self-start text-xsm font-normal"
        />
      }
    />
  );
}

export function AgentSourceRow({
  agent,
  checked,
  onCheckedChange,
}: {
  agent: ListedAgent;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const intl = useIntl();
  const skillCount = agent.skills?.length ?? 0;
  const presentation = getAvailabilityPresentation(getAgentAvailability(agent));

  return (
    <SourceRow
      checked={checked}
      onCheckedChange={onCheckedChange}
      selectLabel={intl.formatMessage({ id: "gateways.source.selectSource" }, { name: agent.name })}
      name={agent.name}
      icon={<Bot className="size-3.5" aria-hidden="true" />}
      visibility={agent.visibility}
      counts={
        <>
          {agent.toolId && (
            <>
              <span className="whitespace-nowrap">
                {intl.formatMessage({ id: "gateways.card.toolCount" }, { count: 1 })}
              </span>
              <CountSeparator />
            </>
          )}
          <span className="whitespace-nowrap">
            {intl.formatMessage({ id: "gateways.source.skillCount" }, { count: skillCount })}
          </span>
        </>
      }
      status={
        <StatusIndicator
          Icon={presentation.Icon}
          iconClassName={presentation.iconClassName}
          label={intl.formatMessage({ id: presentation.shortLabelId })}
          className="justify-self-start text-xsm font-normal"
        />
      }
    />
  );
}
