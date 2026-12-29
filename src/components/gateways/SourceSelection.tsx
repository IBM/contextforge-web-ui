/** Connect a source: the source step of the create and edit flows, and the onboarding screen. */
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
  type ListedMCPServer,
} from "@/components/gateways/useSourceOptions";

function getComponentTotal(server: ListedMCPServer) {
  return getToolCount(server) + getResourceCount(server) + getPromptCount(server);
}

export interface SourceSelectionChange {
  /** MCP servers checked in this step. */
  selectedMCPServerIds: string[];
  /** MCP servers unchecked in this step, from an attached or partly attached state. */
  deselectedMCPServerIds: string[];
  namesById: Record<string, string>;
  selectedAgentIds: string[];
  selectedToolIds: string[];
}

type MCPServerState = boolean | "indeterminate";

export function SourceSelection({
  actionCards,
  actions,
  associatedMCPServerIds = [],
  associatedA2aAgents = [],
  attachedMCPServerCounts,
  initialSelectedMCPServerIds = [],
  initialDeselectedMCPServerIds = [],
  initialSelectedAgentIds = [],
  initialSelectedToolIds = [],
  initialSelectedNames = {},
  agentsReadOnly = false,
  defaultPanelOpen = false,
  onSelectSources,
}: {
  actionCards: ActionCard[];
  /** Sources to leave out of the list. */
  associatedMCPServerIds?: string[];
  associatedA2aAgents?: string[];
  /**
   * Attached component count per MCP server, when editing. A server with all of its
   * components attached starts checked, and one with some starts indeterminate.
   */
  attachedMCPServerCounts?: Record<string, number>;
  // Selections made before a Back navigation remounted this component.
  initialSelectedMCPServerIds?: string[];
  initialDeselectedMCPServerIds?: string[];
  initialSelectedAgentIds?: string[];
  initialSelectedToolIds?: string[];
  initialSelectedNames?: Record<string, string>;
  agentsReadOnly?: boolean;
  /** Opens the components panel on mount, for a return from a connect form. */
  defaultPanelOpen?: boolean;
  onSelectSources?: (change: SourceSelectionChange) => void;
  actions?: {
    onBack: () => void;
    onSubmit: () => void;
    /** Adds a Cancel button and gives the submit the form's button size. */
    onCancel?: () => void;
    isSubmitting?: boolean;
    error?: string | null;
    /** Replaces the Continue and Skip for now pair with one label. */
    submitLabel?: string;
    submittingLabel?: string;
  };
}) {
  const intl = useIntl();
  const [isComponentsPanelOpen, setIsComponentsPanelOpen] = useState(defaultPanelOpen);
  const [mcpServerChoices, setMCPServerChoices] = useState<Map<string, boolean>>(
    () =>
      new Map([
        ...initialSelectedMCPServerIds.map((id) => [id, true] as const),
        ...initialDeselectedMCPServerIds.map((id) => [id, false] as const),
      ]),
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
    enabled: Boolean(actions),
    associatedMCPServerIds,
    associatedA2aAgents,
  });
  const getMCPServerState = (server: ListedMCPServer): MCPServerState => {
    const choice = mcpServerChoices.get(server.id);
    if (choice !== undefined) return choice;
    const attached = attachedMCPServerCounts?.[server.id] ?? 0;
    if (attached === 0) return false;
    return attached >= getComponentTotal(server) ? true : "indeterminate";
  };
  const hasSelectedSources =
    [...mcpServerChoices.values()].some(Boolean) ||
    selectedAgentIds.size > 0 ||
    selectedToolIds.size > 0;
  const componentCounts = useMemo(() => {
    let total = 0;
    let selected = 0;
    for (const server of availableMCPServers) {
      const count = getComponentTotal(server);
      total += count;
      const choice = mcpServerChoices.get(server.id);
      const attached = attachedMCPServerCounts?.[server.id] ?? 0;
      if (choice === true) selected += count;
      else if (choice === undefined) selected += Math.min(attached, count);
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
    mcpServerChoices,
    attachedMCPServerCounts,
    selectedAgentIds,
    selectedToolIds,
  ]);
  const panelId = "connected-sources-panel";

  const reportChange = (
    choices: Map<string, boolean>,
    agentIds: Set<string>,
    toolIds: Set<string>,
  ) => {
    const entries = [...choices];
    onSelectSources?.({
      selectedMCPServerIds: entries.filter(([, chosen]) => chosen).map(([id]) => id),
      deselectedMCPServerIds: entries.filter(([, chosen]) => !chosen).map(([id]) => id),
      namesById: { ...selectedNamesRef.current },
      selectedAgentIds: Array.from(agentIds),
      selectedToolIds: Array.from(toolIds),
    });
  };

  const toggleMCPServerSelection = (serverId: string, checked: boolean) => {
    const next = new Map(mcpServerChoices);
    const attached = (attachedMCPServerCounts?.[serverId] ?? 0) > 0;
    if (checked || attached) next.set(serverId, checked);
    else next.delete(serverId);
    setMCPServerChoices(next);

    // Kept from when each source was picked, so a refetch that drops one does not lose its name.
    const names = selectedNamesRef.current;
    if (checked) {
      const selected = availableMCPServers.find((server) => server.id === serverId);
      if (selected) names[serverId] = selected.name;
    } else {
      delete names[serverId];
    }
    reportChange(next, selectedAgentIds, selectedToolIds);
  };

  const toggleAgentSelection = (agentId: string, checked: boolean) => {
    const next = new Set(selectedAgentIds);
    if (checked) next.add(agentId);
    else next.delete(agentId);
    setSelectedAgentIds(next);
    reportChange(mcpServerChoices, next, selectedToolIds);
  };

  const toggleToolSelection = (toolIds: string[], checked: boolean) => {
    const next = new Set(selectedToolIds);
    for (const toolId of toolIds) {
      if (checked) next.add(toolId);
      else next.delete(toolId);
    }
    setSelectedToolIds(next);
    reportChange(mcpServerChoices, selectedAgentIds, next);
  };

  return (
    <div className="flex min-h-[calc(100vh-12rem)] items-center justify-center">
      <div className="w-full max-w-5xl space-y-8 px-6">
        <div className="mx-auto flex w-full max-w-[796px] flex-col items-center gap-8">
          {actions && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={actions.onBack}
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

        {actions && (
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
                  {availableMCPServers.map((server) => {
                    const state = getMCPServerState(server);
                    return (
                      <MCPServerSourceRow
                        key={server.id}
                        server={server}
                        checked={state}
                        notIncludedCount={
                          state === "indeterminate"
                            ? getComponentTotal(server) -
                              (attachedMCPServerCounts?.[server.id] ?? 0)
                            : 0
                        }
                        onCheckedChange={(checked) => toggleMCPServerSelection(server.id, checked)}
                        oauthStatus={oauthStatuses[server.id]}
                        onRetryOAuthStatus={() => void retryOAuthStatus(server.id)}
                      />
                    );
                  })}
                  {availableAgents.map((agent) => (
                    <AgentSourceRow
                      key={`agent-${agent.id}`}
                      agent={agent}
                      checked={selectedAgentIds.has(agent.id)}
                      onCheckedChange={(checked) => toggleAgentSelection(agent.id, checked)}
                      disabled={agentsReadOnly}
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
              {actions.error ? (
                <p role="alert" className="text-xsm text-destructive">
                  {actions.error}
                </p>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-3">
                {actions.onCancel && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={actions.onCancel}
                    className="text-xs"
                  >
                    {intl.formatMessage({ id: "common.button.cancel" })}
                  </Button>
                )}
                <Button
                  type="button"
                  variant={actions.submitLabel || hasSelectedSources ? "default" : "outline"}
                  size={actions.onCancel ? "sm" : "xs"}
                  onClick={actions.onSubmit}
                  disabled={actions.isSubmitting}
                  className={actions.onCancel ? "text-xs" : "rounded-sm shadow-none"}
                >
                  {actions.isSubmitting
                    ? (actions.submittingLabel ??
                      intl.formatMessage({ id: "gateways.createServer.creating" }))
                    : (actions.submitLabel ??
                      intl.formatMessage({
                        id: hasSelectedSources
                          ? "gateways.source.submit"
                          : "gateways.source.skipForNow",
                      }))}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
