/**
 * Step 2 of creating a virtual server, and the onboarding screen: connect a new source
 * or pick connected ones whose components the server takes.
 */
import { useRef, useState } from "react";
import { useIntl } from "react-intl";
import { ArrowLeft, Plus } from "lucide-react";
import { MainNavIcon } from "@/components/icons/MainNavIcon";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import {
  AgentSourceRow,
  MCPServerSourceRow,
  SOURCE_LIST_CLASS,
} from "@/components/gateways/SourceRow";
import { SourcePanel } from "@/components/gateways/SourcePanel";
import { SourceTypeCards } from "@/components/gateways/SourceTypeCards";
import type { ActionCard } from "@/components/gateways/types";
import { useSourceOptions } from "@/components/gateways/useSourceOptions";

export function SourceSelection({
  actionCards,
  createServerActions,
  associatedMCPServerIds = [],
  associatedA2aAgents = [],
  initialSelectedMCPServerIds = [],
  initialSelectedAgentIds = [],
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
  initialSelectedNames?: Record<string, string>;
  /** Opens the components panel on mount, for a return from a connect form. */
  defaultPanelOpen?: boolean;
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
  const [isComponentsPanelOpen, setIsComponentsPanelOpen] = useState(defaultPanelOpen);
  const [hasRequestedMCPServers, setHasRequestedMCPServers] = useState(defaultPanelOpen);
  const [selectedMCPServerIds, setSelectedMCPServerIds] = useState<Set<string>>(
    () => new Set(initialSelectedMCPServerIds),
  );
  const [selectedAgentIds, setSelectedAgentIds] = useState<Set<string>>(
    () => new Set(initialSelectedAgentIds),
  );
  const selectedNamesRef = useRef<Record<string, string>>({ ...initialSelectedNames });
  const {
    availableMCPServers,
    availableAgents,
    oauthStatuses,
    retryOAuthStatus,
    mcpServersError,
    agentsError,
    agentsLoading,
    sourcesLoading,
    hasAvailableSources,
  } = useSourceOptions({
    enabled: Boolean(createServerActions) && hasRequestedMCPServers,
    associatedMCPServerIds,
    associatedA2aAgents,
  });
  const hasSelectedSources = selectedMCPServerIds.size > 0 || selectedAgentIds.size > 0;
  const panelId = "connected-sources-panel";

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

          <SourceTypeCards actionCards={actionCards} />
        </div>

        {createServerActions && (
          <div className="mx-auto w-full max-w-[796px] space-y-4">
            <SourcePanel
              label={intl.formatMessage({ id: "gateways.source.addComponents" })}
              open={isComponentsPanelOpen}
              onToggle={handleToggleComponentsPanel}
              panelId={panelId}
            >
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
                        <MCPServerSourceRow
                          key={server.id}
                          server={server}
                          checked={selectedMCPServerIds.has(server.id)}
                          onCheckedChange={(checked) =>
                            toggleMCPServerSelection(server.id, checked)
                          }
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
                  </div>
                )}
              </section>
            </SourcePanel>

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
                variant="outline"
                size="sm"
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
