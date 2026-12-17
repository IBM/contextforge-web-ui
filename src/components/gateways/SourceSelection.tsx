import { useMemo, useRef, useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import {
  Activity,
  ArrowLeft,
  Bot,
  Building2,
  ChevronDown,
  ChevronRight,
  Lock,
  Plus,
  Users,
} from "lucide-react";
import { MainNavIcon } from "@/components/icons/MainNavIcon";
import { MCPIcon } from "@/components/icons/MCPIcon";
import { useAuth } from "@/auth/useAuth";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Loading } from "@/components/ui/loading";
import { StatusIndicator } from "@/components/ui/status-indicator";
import { TruncatedText } from "@/components/ui/truncated-text";
import type { ActionCard } from "@/components/gateways/types";
import { ServerStatusIndicator } from "@/components/servers/ServerStatusIndicator";
import { useOAuthStatuses } from "@/hooks/useOAuthStatuses";
import { useQuery } from "@/hooks/useQuery";
import { isOAuthServer } from "@/lib/serverStatus";
import { cn } from "@/lib/utils";
import type { A2AAgentRead } from "@/generated/types";
import type { MCPServer } from "@/types/server";

const MCP_SERVERS_QUERY_PATH = "/v1/mcp-servers?limit=100&include_inactive=true";
const AGENTS_QUERY_PATH = "/v1/a2a?limit=0&include_inactive=true";

type ListedMCPServer = MCPServer & {
  tool_count?: number;
  resource_count?: number;
  prompt_count?: number;
};

interface MCPServersResponse {
  gateways?: ListedMCPServer[];
  nextCursor?: string | null;
}

function getMCPServers(data: MCPServersResponse | ListedMCPServer[] | undefined) {
  if (Array.isArray(data)) return data;
  return data?.gateways ?? [];
}

// Narrowed to what the list renders; the full agent record carries credentials.
type ListedAgent = Pick<
  NonNullable<A2AAgentRead>,
  "name" | "enabled" | "reachable" | "skills" | "toolId" | "visibility"
> & { id: string };

function getAgents(data: A2AAgentRead[] | undefined): ListedAgent[] {
  return (Array.isArray(data) ? data : []).flatMap((agent) =>
    agent && typeof agent.id === "string"
      ? [
          {
            id: agent.id,
            name: agent.name,
            enabled: agent.enabled,
            reachable: agent.reachable,
            skills: agent.skills,
            toolId: agent.toolId,
            visibility: agent.visibility,
          },
        ]
      : [],
  );
}

function getMCPServerKeys(server: ListedMCPServer) {
  return [server.id, server.slug, server.name].filter((key): key is string => Boolean(key));
}

function getToolCount(server: ListedMCPServer) {
  return server.toolCount ?? server.tool_count ?? 0;
}

function getResourceCount(server: ListedMCPServer) {
  return server.resourceCount ?? server.resource_count ?? 0;
}

function getPromptCount(server: ListedMCPServer) {
  return server.promptCount ?? server.prompt_count ?? 0;
}

function getComponentTotal(server: ListedMCPServer) {
  return getToolCount(server) + getResourceCount(server) + getPromptCount(server);
}

function getVisibilityConfig(
  visibility: ListedMCPServer["visibility"] | ListedAgent["visibility"],
) {
  switch (visibility) {
    case "private":
      return { Icon: Lock, labelId: "gateways.createServer.visibility.private" };
    case "team":
      return { Icon: Users, labelId: "gateways.createServer.visibility.team" };
    default:
      return { Icon: Building2, labelId: "gateways.createServer.visibility.public" };
  }
}

const SOURCE_LIST_CLASS =
  "grid grid-cols-[auto_minmax(180px,1fr)_minmax(220px,1fr)_auto_auto] gap-y-1";

const SOURCE_ROW_CLASS =
  "col-span-full grid min-h-10 grid-cols-subgrid items-center gap-x-4 rounded-lg bg-muted/25 py-2.5 text-xsm";

interface SourceRowProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  selectLabel: string;
  name: string;
  icon: ReactNode;
  counts: ReactNode;
  visibility: ListedMCPServer["visibility"] | ListedAgent["visibility"];
  status: ReactNode;
}

/** One selectable source. Each kind passes its own icon, counts and status. */
function SourceRow({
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
        <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
          {icon}
        </span>
        <TruncatedText className="min-w-0 text-sm font-medium text-foreground">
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

export function SourceSelection({
  actionCards,
  createServerActions,
  associatedMCPServerIds = [],
  associatedA2aAgents = [],
  initialSelectedMCPServerIds = [],
  initialSelectedAgentIds = [],
  initialSelectedNames = {},
  onSelectSources,
}: {
  actionCards: ActionCard[];
  associatedMCPServerIds?: string[];
  associatedA2aAgents?: string[];
  // Selections made before a Back navigation remounted this component.
  initialSelectedMCPServerIds?: string[];
  initialSelectedAgentIds?: string[];
  initialSelectedNames?: Record<string, string>;
  onSelectSources?: (
    selectedIds: string[],
    namesById: Record<string, string>,
    selectedAgentIds: string[],
  ) => void;
  createServerActions?: {
    onBack: () => void;
    onSkip: () => void;
    isSkipping?: boolean;
    skipError?: string | null;
  };
}) {
  const intl = useIntl();
  const { hasPermission, permissionsLoading } = useAuth();
  const canReadMCPServers = !permissionsLoading && hasPermission("gateways.read");
  const canReadAgents = !permissionsLoading && hasPermission("a2a.read");
  const firstEnabledIndex = actionCards.findIndex((card) => !card.disabled);
  const initialSelectedIndex = firstEnabledIndex === -1 ? 0 : firstEnabledIndex;
  const [selectedIndex, setSelectedIndex] = useState(initialSelectedIndex);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [isComponentsPanelOpen, setIsComponentsPanelOpen] = useState(false);
  const [hasRequestedMCPServers, setHasRequestedMCPServers] = useState(false);
  const [selectedMCPServerIds, setSelectedMCPServerIds] = useState<Set<string>>(
    () => new Set(initialSelectedMCPServerIds),
  );
  const [selectedAgentIds, setSelectedAgentIds] = useState<Set<string>>(
    () => new Set(initialSelectedAgentIds),
  );
  const selectedNamesRef = useRef<Record<string, string>>({ ...initialSelectedNames });
  const {
    data: mcpServersData,
    error: mcpServersError,
    isLoading: mcpServersLoading,
  } = useQuery<MCPServersResponse | ListedMCPServer[]>(MCP_SERVERS_QUERY_PATH, {
    enabled: Boolean(createServerActions) && hasRequestedMCPServers && canReadMCPServers,
  });
  const {
    data: agentsData,
    error: agentsError,
    isLoading: agentsLoading,
  } = useQuery<A2AAgentRead[]>(AGENTS_QUERY_PATH, {
    enabled: Boolean(createServerActions) && hasRequestedMCPServers && canReadAgents,
  });
  const mcpServers = useMemo(() => getMCPServers(mcpServersData), [mcpServersData]);
  const associatedAgentIdSet = useMemo(() => new Set(associatedA2aAgents), [associatedA2aAgents]);
  const availableAgents = useMemo(
    () => getAgents(agentsData).filter((agent) => !associatedAgentIdSet.has(agent.id)),
    [agentsData, associatedAgentIdSet],
  );
  const oauthServerIds = useMemo(
    () => mcpServers.filter(isOAuthServer).map((server) => server.id),
    [mcpServers],
  );
  const { entries: oauthStatuses, retry: retryOAuthStatus } = useOAuthStatuses(oauthServerIds, {
    enabled: canReadMCPServers,
  });
  const associatedMCPServerIdSet = useMemo(
    () => new Set(associatedMCPServerIds),
    [associatedMCPServerIds],
  );
  const availableMCPServers = useMemo(
    () =>
      mcpServers.filter(
        (server) => !getMCPServerKeys(server).some((key) => associatedMCPServerIdSet.has(key)),
      ),
    [associatedMCPServerIdSet, mcpServers],
  );
  const hasSelectedSources = selectedMCPServerIds.size > 0 || selectedAgentIds.size > 0;
  const sourcesLoading = mcpServersLoading || agentsLoading;
  const hasAvailableSources = availableMCPServers.length > 0 || availableAgents.length > 0;
  const panelId = "connected-sources-panel";

  // Selecting an offline source still works: its components stay in the catalog.
  // Only a source with nothing to contribute leaves the virtual server empty.
  const emptySelectedSources = useMemo(
    () =>
      availableMCPServers.filter(
        (server) => selectedMCPServerIds.has(server.id) && getComponentTotal(server) === 0,
      ),
    [availableMCPServers, selectedMCPServerIds],
  );

  const handleToggleComponentsPanel = () => {
    setIsComponentsPanelOpen((open) => !open);
    setHasRequestedMCPServers(true);
  };

  const toggleMCPServerSelection = (serverId: string, checked: boolean) => {
    const next = new Set(selectedMCPServerIds);
    if (checked) next.add(serverId);
    else next.delete(serverId);
    setSelectedMCPServerIds(next);

    // Kept from when each source was picked, so a refetch that drops one does not lose its name.
    const names = selectedNamesRef.current;
    if (checked) {
      const selected = availableMCPServers.find((server) => server.id === serverId);
      if (selected) names[serverId] = selected.name;
    } else {
      delete names[serverId];
    }
    onSelectSources?.(Array.from(next), { ...names }, Array.from(selectedAgentIds));
  };

  const toggleAgentSelection = (agentId: string, checked: boolean) => {
    const next = new Set(selectedAgentIds);
    if (checked) next.add(agentId);
    else next.delete(agentId);
    setSelectedAgentIds(next);
    onSelectSources?.(
      Array.from(selectedMCPServerIds),
      { ...selectedNamesRef.current },
      Array.from(next),
    );
  };

  return (
    <div className="flex min-h-[calc(100vh-12rem)] items-center justify-center">
      <div className="w-full max-w-5xl space-y-8 px-6">
        <div className="mx-auto flex w-full max-w-[796px] flex-col items-center gap-8">
          {createServerActions && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={createServerActions.onBack}
              className="h-8 gap-2 self-start px-0 text-sm font-medium text-foreground hover:bg-transparent hover:text-foreground"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              {intl.formatMessage({ id: "common.button.back" })}
            </Button>
          )}
          <div className="flex items-center justify-center gap-3">
            <MainNavIcon className="h-7 w-7 text-foreground" />
            <h1 className="text-2xl font-semibold leading-8 text-foreground">
              {intl.formatMessage({ id: "gateways.source.heading" })}
            </h1>
          </div>

          <div className="flex w-full flex-wrap justify-center gap-3">
            {actionCards.map((card, index) => {
              const IconComponent = card.icon;
              const isDisabled = Boolean(card.disabled);
              const isSelected = index === selectedIndex && !isDisabled;
              const isHovered = hoveredIndex === index && !isDisabled;
              const showConnect = isSelected || isHovered;
              const emphasizeText = isSelected || isHovered;

              return (
                <div
                  key={card.title}
                  role="group"
                  aria-disabled={isDisabled || undefined}
                  aria-label={
                    isDisabled && card.disabledReason
                      ? intl.formatMessage(
                          { id: "gateways.source.disabledActionLabel" },
                          {
                            buttonText: card.buttonText,
                            title: card.title,
                            reason: card.disabledReason,
                          },
                        )
                      : undefined
                  }
                  data-testid={`action-card-${card.title}`}
                  className={cn(
                    "flex h-[172px] w-[190px] shrink-0 flex-col rounded-lg bg-transparent px-5 pt-4 pb-5",
                    isDisabled ? "cursor-not-allowed" : "cursor-pointer",
                    isSelected || isHovered ? "border border-selection" : "border border-border",
                  )}
                  onMouseEnter={() => {
                    if (!isDisabled) setHoveredIndex(index);
                  }}
                  onMouseLeave={() => setHoveredIndex(null)}
                  onFocusCapture={() => {
                    if (!isDisabled) setHoveredIndex(index);
                  }}
                  onBlurCapture={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setHoveredIndex(null);
                    }
                  }}
                  onClick={() => {
                    if (!isDisabled) setSelectedIndex(index);
                  }}
                >
                  <div
                    className={cn(
                      "flex items-center gap-1.5 text-base leading-6 font-medium",
                      emphasizeText ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    <IconComponent
                      className={cn(
                        "size-5 shrink-0",
                        emphasizeText ? "text-foreground" : "text-muted-foreground",
                      )}
                    />
                    {card.title}
                  </div>
                  <p
                    className={cn(
                      "mt-2.5 text-xs leading-4",
                      emphasizeText ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {card.description}
                  </p>
                  {showConnect && (
                    <Button
                      variant="default"
                      size="sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        card.onAction();
                      }}
                      className="mt-auto h-8 w-full shrink-0 gap-2 rounded-sm px-2 hover:bg-primary/85"
                    >
                      <Plus className="size-3" aria-hidden="true" />
                      {card.buttonText}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {createServerActions && (
          <div className="mx-auto w-full max-w-[796px] space-y-7">
            <div className="rounded-2xl border border-border">
              <Button
                type="button"
                variant="ghost"
                onClick={handleToggleComponentsPanel}
                aria-expanded={isComponentsPanelOpen}
                aria-controls={panelId}
                className="flex h-auto w-full items-center gap-3 rounded-2xl p-5 text-left hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
                  <Plus className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 text-xsm font-semibold text-muted-foreground">
                  {intl.formatMessage({ id: "gateways.source.addComponents" })}
                </span>
                {isComponentsPanelOpen ? (
                  <ChevronDown
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
              </Button>

              {isComponentsPanelOpen && (
                <section
                  id={panelId}
                  aria-labelledby="connected-sources-heading"
                  className="px-5 pb-5"
                >
                  <div className="flex items-center justify-between gap-4">
                    <h2
                      id="connected-sources-heading"
                      className="text-xsm font-medium text-foreground"
                    >
                      {intl.formatMessage({ id: "gateways.source.sources" })}
                    </h2>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      className="rounded-sm shadow-none"
                      onClick={() => {
                        const firstEnabledCard = actionCards.find((card) => !card.disabled);
                        firstEnabledCard?.onAction();
                      }}
                    >
                      <Plus className="size-3" />
                      {intl.formatMessage({ id: "gateways.source.addSource" })}
                    </Button>
                  </div>

                  {sourcesLoading && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="flex items-center justify-center gap-2 py-10 text-xsm text-muted-foreground"
                    >
                      <Loading />
                      <span>{intl.formatMessage({ id: "gateways.source.loadingSources" })}</span>
                    </div>
                  )}

                  {!sourcesLoading && mcpServersError && (
                    <p
                      role="alert"
                      className="mt-5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xsm text-destructive"
                    >
                      {mcpServersError.message}
                    </p>
                  )}

                  {!agentsLoading && agentsError && (
                    <p role="status" className="mt-5 text-xsm text-muted-foreground">
                      {intl.formatMessage(
                        { id: "gateways.source.agentsLoadFailed" },
                        { detail: agentsError.message },
                      )}
                    </p>
                  )}

                  {!sourcesLoading && !mcpServersError && !hasAvailableSources && (
                    <p className="py-10 text-center text-xsm text-muted-foreground">
                      {intl.formatMessage({ id: "gateways.source.emptySources" })}
                    </p>
                  )}

                  {!sourcesLoading && hasAvailableSources && (
                    <div className="mt-4">
                      <div className={SOURCE_LIST_CLASS}>
                        {availableMCPServers.map((server) => (
                          <SourceRow
                            key={server.id}
                            checked={selectedMCPServerIds.has(server.id)}
                            onCheckedChange={(checked) =>
                              toggleMCPServerSelection(server.id, checked)
                            }
                            selectLabel={intl.formatMessage(
                              { id: "gateways.source.selectSource" },
                              { name: server.name },
                            )}
                            name={server.name}
                            icon={<MCPIcon className="size-4 [&_path]:fill-current" />}
                            visibility={server.visibility}
                            counts={
                              <>
                                <span className="whitespace-nowrap">
                                  {intl.formatMessage(
                                    { id: "gateways.card.toolCount" },
                                    { count: getToolCount(server) },
                                  )}
                                </span>
                                <span className="text-border">•</span>
                                <span className="whitespace-nowrap">
                                  {intl.formatMessage(
                                    { id: "gateways.card.resourceCount" },
                                    { count: getResourceCount(server) },
                                  )}
                                </span>
                                <span className="text-border">•</span>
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
                                oauthStatus={oauthStatuses[server.id]}
                                onRetry={() => void retryOAuthStatus(server.id)}
                                authorizationManagementHint
                                compact
                                className="justify-self-start text-xsm font-normal"
                              />
                            }
                          />
                        ))}
                        {availableAgents.map((agent) => {
                          const skillCount = agent.skills?.length ?? 0;
                          const isActive = agent.enabled && agent.reachable;

                          return (
                            <SourceRow
                              key={`agent-${agent.id}`}
                              checked={selectedAgentIds.has(agent.id)}
                              onCheckedChange={(checked) => toggleAgentSelection(agent.id, checked)}
                              selectLabel={intl.formatMessage(
                                { id: "gateways.source.selectSource" },
                                { name: agent.name },
                              )}
                              name={agent.name}
                              icon={<Bot className="size-4" aria-hidden="true" />}
                              visibility={agent.visibility}
                              counts={
                                <>
                                  {agent.toolId && (
                                    <>
                                      <span className="whitespace-nowrap">
                                        {intl.formatMessage(
                                          { id: "gateways.card.toolCount" },
                                          { count: 1 },
                                        )}
                                      </span>
                                      <span className="text-border">•</span>
                                    </>
                                  )}
                                  <span className="whitespace-nowrap">
                                    {intl.formatMessage(
                                      { id: "gateways.source.skillCount" },
                                      { count: skillCount },
                                    )}
                                  </span>
                                </>
                              }
                              status={
                                <StatusIndicator
                                  Icon={Activity}
                                  iconClassName={
                                    isActive
                                      ? "text-tool-status-active"
                                      : "text-tool-status-inactive"
                                  }
                                  label={intl.formatMessage({
                                    id: isActive
                                      ? "gateways.details.status.active"
                                      : "gateways.details.status.inactive",
                                  })}
                                  className="justify-self-start text-xsm font-normal"
                                />
                              }
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>

            {emptySelectedSources.length > 0 && (
              <p role="status" className="text-xsm text-muted-foreground">
                {intl.formatMessage(
                  { id: "gateways.source.emptySelectionWarning" },
                  {
                    count: emptySelectedSources.length,
                    names: emptySelectedSources.map((server) => server.name).join(", "),
                  },
                )}
              </p>
            )}

            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={createServerActions.onSkip}
                disabled={createServerActions.isSkipping}
                className="rounded-sm text-xs"
              >
                {createServerActions.isSkipping
                  ? intl.formatMessage({ id: "gateways.createServer.creating" })
                  : intl.formatMessage({
                      id: hasSelectedSources
                        ? "gateways.source.submit"
                        : "gateways.source.skipForNow",
                    })}
              </Button>
            </div>
            {createServerActions.skipError && (
              <p role="alert" className="text-right text-xsm text-destructive">
                {createServerActions.skipError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
