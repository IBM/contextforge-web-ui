/** Connect a source: the create flow's source step and the onboarding screen. */
import { useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { ArrowLeft } from "lucide-react";
import { MainNavIcon } from "@/components/icons/MainNavIcon";
import { Button } from "@/components/ui/button";
import {
  AgentSourceRow,
  MCPServerSourceRow,
  RestToolGroupRow,
  SOURCE_LIST_CLASS,
} from "@/components/gateways/SourceRow";
import { SourcePanel } from "@/components/gateways/SourcePanel";
import { SourceTypeCards } from "@/components/gateways/SourceTypeCards";
import type { ActionCard } from "@/components/gateways/types";
import {
  getPromptCount,
  getResourceCount,
  getToolCount,
  useSourceOptions,
} from "@/components/gateways/useSourceOptions";

export function SourceSelection({
  actionCards,
  createServerActions,
  associatedMCPServerIds = [],
  associatedA2aAgents = [],
  initialSelectedMCPServerIds = [],
  initialSelectedAgentIds = [],
  initialSelectedToolIds = [],
  initialSelectedNames = {},
  defaultPanelOpen = false,
  onSelectSources,
}: {
  actionCards: ActionCard[];
  associatedMCPServerIds?: string[];
  associatedA2aAgents?: string[];
  // Selections made before a Back navigation remounted this component.
  initialSelectedMCPServerIds?: string[];
  initialSelectedAgentIds?: string[];
  initialSelectedToolIds?: string[];
  initialSelectedNames?: Record<string, string>;
  /** Opens the components panel on mount, for a return from a connect form. */
  defaultPanelOpen?: boolean;
  onSelectSources?: (
    selectedIds: string[],
    namesById: Record<string, string>,
    selectedAgentIds: string[],
    selectedToolIds: string[],
  ) => void;
  createServerActions?: {
    onBack: () => void;
    onSkip: () => void;
    isSkipping?: boolean;
    skipError?: string | null;
  };
}) {
  const intl = useIntl();
  const [isComponentsPanelOpen, setIsComponentsPanelOpen] = useState(defaultPanelOpen);
  const [selectedMCPServerIds, setSelectedMCPServerIds] = useState<Set<string>>(
    () => new Set(initialSelectedMCPServerIds),
  );
  const [selectedAgentIds, setSelectedAgentIds] = useState<Set<string>>(
    () => new Set(initialSelectedAgentIds),
  );
  const [selectedToolIds, setSelectedToolIds] = useState<Set<string>>(
    () => new Set(initialSelectedToolIds),
  );
  const selectedNamesRef = useRef<Record<string, string>>({ ...initialSelectedNames });
  const {
    availableMCPServers,
    availableAgents,
    restToolGroups,
    oauthStatuses,
    retryOAuthStatus,
    mcpServersError,
    mcpServersLoading,
    agentsError,
    agentsLoading,
    restToolsError,
    restToolsLoading,
    sourcesLoading,
    hasAvailableSources,
  } = useSourceOptions({
    enabled: Boolean(createServerActions),
    associatedMCPServerIds,
    associatedA2aAgents,
  });
  const hasSelectedSources =
    selectedMCPServerIds.size > 0 || selectedAgentIds.size > 0 || selectedToolIds.size > 0;
  const componentCounts = useMemo(() => {
    let total = 0;
    let selected = 0;
    for (const server of availableMCPServers) {
      const count = getToolCount(server) + getResourceCount(server) + getPromptCount(server);
      total += count;
      if (selectedMCPServerIds.has(server.id)) selected += count;
    }
    for (const agent of availableAgents) {
      total += 1;
      if (selectedAgentIds.has(agent.id)) selected += 1;
    }
    for (const group of restToolGroups) {
      for (const tool of group.tools) {
        total += 1;
        if (selectedToolIds.has(tool.id)) selected += 1;
      }
    }
    return { selected, total };
  }, [
    availableMCPServers,
    availableAgents,
    restToolGroups,
    selectedMCPServerIds,
    selectedAgentIds,
    selectedToolIds,
  ]);
  const panelId = "connected-sources-panel";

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
    onSelectSources?.(
      Array.from(next),
      { ...names },
      Array.from(selectedAgentIds),
      Array.from(selectedToolIds),
    );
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
      Array.from(selectedToolIds),
    );
  };

  const toggleToolSelection = (toolIds: string[], checked: boolean) => {
    const next = new Set(selectedToolIds);
    for (const toolId of toolIds) {
      if (checked) next.add(toolId);
      else next.delete(toolId);
    }
    setSelectedToolIds(next);
    onSelectSources?.(
      Array.from(selectedMCPServerIds),
      { ...selectedNamesRef.current },
      Array.from(selectedAgentIds),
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

          <SourceTypeCards
            actionCards={actionCards}
            showSelection={!(isComponentsPanelOpen && hasAvailableSources)}
          />
        </div>

        {createServerActions && (
          <div className="mx-auto w-full max-w-[796px] space-y-4">
            <span role="status" className="sr-only">
              {sourcesLoading ? intl.formatMessage({ id: "gateways.source.loadingSources" }) : ""}
            </span>

            {!mcpServersLoading && mcpServersError && (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xsm text-destructive"
              >
                {mcpServersError.message}
              </p>
            )}

            {hasAvailableSources && (
              <SourcePanel
                label={intl.formatMessage({ id: "gateways.source.addComponents" })}
                open={isComponentsPanelOpen}
                onToggle={() => setIsComponentsPanelOpen((open) => !open)}
                panelId={panelId}
                summary={
                  !sourcesLoading && componentCounts.selected > 0
                    ? intl.formatMessage({ id: "gateways.source.selectedCount" }, componentCounts)
                    : undefined
                }
              >
                <div className={SOURCE_LIST_CLASS}>
                  {restToolGroups.map((group) => (
                    <RestToolGroupRow
                      key={`rest-${group.host}`}
                      group={group}
                      selectedToolIds={selectedToolIds}
                      onToolsCheckedChange={toggleToolSelection}
                    />
                  ))}
                  {availableMCPServers.map((server) => (
                    <MCPServerSourceRow
                      key={server.id}
                      server={server}
                      checked={selectedMCPServerIds.has(server.id)}
                      onCheckedChange={(checked) => toggleMCPServerSelection(server.id, checked)}
                      oauthStatus={oauthStatuses[server.id]}
                      onRetryOAuthStatus={() => void retryOAuthStatus(server.id)}
                    />
                  ))}
                  {availableAgents.map((agent) => (
                    <AgentSourceRow
                      key={`agent-${agent.id}`}
                      agent={agent}
                      checked={selectedAgentIds.has(agent.id)}
                      onCheckedChange={(checked) => toggleAgentSelection(agent.id, checked)}
                    />
                  ))}
                </div>
              </SourcePanel>
            )}

            {!restToolsLoading && restToolsError && (
              <p role="status" className="text-xsm text-muted-foreground">
                {intl.formatMessage(
                  { id: "gateways.source.restToolsLoadFailed" },
                  { detail: restToolsError.message },
                )}
              </p>
            )}

            {!agentsLoading && agentsError && (
              <p role="status" className="text-xsm text-muted-foreground">
                {intl.formatMessage(
                  { id: "gateways.source.agentsLoadFailed" },
                  { detail: agentsError.message },
                )}
              </p>
            )}

            <div className="flex items-center justify-between gap-4">
              {createServerActions.skipError ? (
                <p role="alert" className="text-xsm text-destructive">
                  {createServerActions.skipError}
                </p>
              ) : (
                <span />
              )}
              <Button
                type="button"
                variant={hasSelectedSources ? "default" : "outline"}
                size="xs"
                onClick={createServerActions.onSkip}
                disabled={createServerActions.isSkipping}
                className="rounded-sm shadow-none"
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
          </div>
        )}
      </div>
    </div>
  );
}
