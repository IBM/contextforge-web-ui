/** Selectable rows in the source list. */
import { useId, useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { Bot, Building2, ChevronDown, ChevronRight, Lock, Users, Wrench } from "lucide-react";
import { MCPIcon } from "@/components/icons/MCPIcon";
import { CardTag } from "@/components/ui/card-tag";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusIndicator } from "@/components/ui/status-indicator";
import { TruncatedMiddleText } from "@/components/ui/truncated-middle-text";
import { TruncatedText } from "@/components/ui/truncated-text";
import { ServerStatusIndicator } from "@/components/servers/ServerStatusIndicator";
import { getAvailabilityPresentation } from "@/lib/serverStatus";
import type { OAuthStatusEntry } from "@/api/oauth";
import {
  getRestToolName,
  splitToolUrl,
  type RestTool,
  type RestToolGroup,
} from "@/components/gateways/restToolGroups";
import {
  getAgentAvailability,
  getPromptCount,
  getResourceCount,
  getToolCount,
  type ListedAgent,
  type ListedMCPServer,
} from "@/components/gateways/useSourceOptions";

export const SOURCE_LIST_CLASS =
  "grid grid-cols-[auto_minmax(180px,1fr)_minmax(220px,1fr)_minmax(80px,auto)_minmax(80px,auto)] gap-y-1";

const SOURCE_ROW_CLASS =
  "col-span-full grid min-h-10 grid-cols-subgrid items-center gap-x-3 rounded-lg bg-row py-2.5 text-xsm hover:bg-row-hover";

const ROW_CHECKBOX_CLASS = "ml-3 border-muted-foreground dark:border-muted-foreground";

function SourceName({ icon, name, htmlFor }: { icon: ReactNode; name: string; htmlFor: string }) {
  return (
    <label htmlFor={htmlFor} className="flex min-w-0 cursor-pointer items-center gap-2">
      <span className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-muted text-foreground">
        {icon}
      </span>
      <TruncatedText className="min-w-0 text-xsm font-medium text-foreground">{name}</TruncatedText>
    </label>
  );
}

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

type RowChecked = boolean | "indeterminate";

interface SourceRowProps {
  checked: RowChecked;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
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
  disabled,
  selectLabel,
  name,
  icon,
  counts,
  visibility,
  status,
}: SourceRowProps) {
  const intl = useIntl();
  const checkboxId = useId();
  const visibilityConfig = getVisibilityConfig(visibility);
  const VisibilityIcon = visibilityConfig.Icon;

  return (
    <div className={SOURCE_ROW_CLASS}>
      <Checkbox
        id={checkboxId}
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        disabled={disabled}
        aria-label={selectLabel}
        className={ROW_CHECKBOX_CLASS}
      />
      <SourceName icon={icon} name={name} htmlFor={checkboxId} />
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground">
        {counts}
      </div>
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
  notIncludedCount = 0,
  oauthStatus,
  onRetryOAuthStatus,
}: {
  server: ListedMCPServer;
  checked: RowChecked;
  onCheckedChange: (checked: boolean) => void;
  /** Components of a partly attached MCP server that the virtual server leaves out. */
  notIncludedCount?: number;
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
          {notIncludedCount > 0 && (
            <>
              <CountSeparator />
              <span className="whitespace-nowrap text-xs">
                {intl.formatMessage(
                  { id: "gateways.source.notIncluded" },
                  { count: notIncludedCount },
                )}
              </span>
            </>
          )}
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
  disabled,
}: {
  agent: ListedAgent;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const intl = useIntl();
  const skillCount = agent.skills?.length ?? 0;
  const presentation = getAvailabilityPresentation(getAgentAvailability(agent));

  return (
    <SourceRow
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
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

function RestToolRow({
  tool,
  checked,
  onCheckedChange,
}: {
  tool: RestTool;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const intl = useIntl();
  const name = getRestToolName(tool);
  const { path } = splitToolUrl(tool.url);
  const checkboxId = useId();

  return (
    <div className={SOURCE_ROW_CLASS}>
      <span />
      <label htmlFor={checkboxId} className="flex min-w-0 cursor-pointer items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center">
          <Checkbox
            id={checkboxId}
            checked={checked}
            onCheckedChange={(value) => onCheckedChange(value === true)}
            aria-label={intl.formatMessage({ id: "gateways.source.selectSource" }, { name })}
            className="border-muted-foreground dark:border-muted-foreground"
          />
        </span>
        <TruncatedText className="min-w-0 text-xsm text-foreground">{name}</TruncatedText>
      </label>
      {path ? (
        <TruncatedMiddleText
          value={path}
          maxLength={40}
          className="min-w-0 font-mono text-xsm text-muted-foreground"
        />
      ) : (
        <span />
      )}
      <div className="col-span-2 mr-4 flex min-w-0 items-center justify-end gap-3">
        {tool.description && (
          <TruncatedText className="w-0 min-w-0 flex-1 text-xs text-muted-foreground">
            {tool.description}
          </TruncatedText>
        )}
        {tool.requestType && <CardTag className="shrink-0 uppercase">{tool.requestType}</CardTag>}
      </div>
    </div>
  );
}

export function RestToolGroupRow({
  group,
  selectedToolIds,
  onToolsCheckedChange,
}: {
  group: RestToolGroup;
  selectedToolIds: ReadonlySet<string>;
  onToolsCheckedChange: (toolIds: string[], checked: boolean) => void;
}) {
  const intl = useIntl();
  const [expanded, setExpanded] = useState(false);
  const childrenId = useId();
  const checkboxId = useId();
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const name = group.host || intl.formatMessage({ id: "gateways.source.restToolsNoHost" });
  const selectedCount = group.tools.filter((tool) => selectedToolIds.has(tool.id)).length;
  const checked =
    selectedCount === 0 ? false : selectedCount === group.tools.length ? true : "indeterminate";

  return (
    <>
      <div className={SOURCE_ROW_CLASS}>
        <Checkbox
          id={checkboxId}
          checked={checked}
          onCheckedChange={(value) =>
            onToolsCheckedChange(
              group.tools.map((tool) => tool.id),
              value === true,
            )
          }
          aria-label={intl.formatMessage({ id: "gateways.source.selectSource" }, { name })}
          className={ROW_CHECKBOX_CLASS}
        />
        <SourceName
          icon={<Wrench className="size-3.5" aria-hidden="true" />}
          name={name}
          htmlFor={checkboxId}
        />
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={childrenId}
          onClick={() => setExpanded((open) => !open)}
          className="flex w-fit items-center gap-1 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="whitespace-nowrap">
            {intl.formatMessage({ id: "gateways.card.toolCount" }, { count: group.tools.length })}
          </span>
          <span className="sr-only">{name}</span>
          <Chevron className="size-3.5" aria-hidden="true" />
        </button>
        <span className="col-span-2" />
      </div>
      {expanded && (
        <div
          id={childrenId}
          role="group"
          aria-label={name}
          className="col-span-full grid grid-cols-subgrid gap-y-1"
        >
          {group.tools.map((tool) => (
            <RestToolRow
              key={tool.id}
              tool={tool}
              checked={selectedToolIds.has(tool.id)}
              onCheckedChange={(value) => onToolsCheckedChange([tool.id], value)}
            />
          ))}
        </div>
      )}
    </>
  );
}
