/** Connect a source: the create and edit source step, and the onboarding screen. */
import { useState } from "react";
import { useIntl } from "react-intl";
import { ArrowLeft } from "lucide-react";
import { MainNavIcon } from "@/components/icons/MainNavIcon";
import { Button } from "@/components/ui/button";
import { SourceList, type SourceSelectionChange } from "@/components/gateways/SourceList";
import { SourceTypeCards } from "@/components/gateways/SourceTypeCards";
import type { ActionCard } from "@/components/gateways/types";
import { useSourceOptions } from "@/components/gateways/useSourceOptions";

export type { SourceSelectionChange } from "@/components/gateways/SourceList";

export function SourceSelection({
  actionCards,
  actions,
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
  onSelectSources?: (change: SourceSelectionChange) => void;
  actions?: {
    onBack: () => void;
    onSubmit: () => void;
    isSubmitting?: boolean;
    error?: string | null;
  };
}) {
  const intl = useIntl();
  const [isComponentsPanelOpen, setIsComponentsPanelOpen] = useState(defaultPanelOpen);
  const [hasSelectedSources, setHasSelectedSources] = useState(
    initialSelectedMCPServerIds.length > 0 ||
      initialSelectedAgentIds.length > 0 ||
      initialSelectedToolIds.length > 0,
  );
  const options = useSourceOptions({
    enabled: Boolean(actions),
    associatedMCPServerIds,
    associatedA2aAgents,
  });
  const {
    mcpServersError,
    mcpServersLoading,
    agentsError,
    agentsLoading,
    restToolsError,
    restToolsLoading,
    sourcesLoading,
    hasAvailableSources,
  } = options;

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
              <SourceList
                options={options}
                label={intl.formatMessage({ id: "gateways.source.addComponents" })}
                panelId="connected-sources-panel"
                elevated
                open={isComponentsPanelOpen}
                onOpenChange={setIsComponentsPanelOpen}
                initialSelectedMCPServerIds={initialSelectedMCPServerIds}
                initialSelectedAgentIds={initialSelectedAgentIds}
                initialSelectedToolIds={initialSelectedToolIds}
                initialSelectedNames={initialSelectedNames}
                onSelectSources={(change) => {
                  setHasSelectedSources(
                    change.selectedMCPServerIds.length > 0 ||
                      change.selectedAgentIds.length > 0 ||
                      change.selectedToolIds.length > 0,
                  );
                  onSelectSources?.(change);
                }}
              />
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
              <Button
                type="button"
                variant={hasSelectedSources ? "default" : "outline"}
                size="xs"
                onClick={actions.onSubmit}
                disabled={actions.isSubmitting}
                className="rounded-sm shadow-none"
              >
                {intl.formatMessage({
                  id: actions.isSubmitting
                    ? "gateways.createServer.creating"
                    : hasSelectedSources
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
