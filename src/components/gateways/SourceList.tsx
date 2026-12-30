/** Selectable list of connected sources in a collapsible panel. */
import { useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import {
  AgentSourceRow,
  MCPServerSourceRow,
  RestToolGroupRow,
  SOURCE_LIST_CLASS,
} from "@/components/gateways/SourceRow";
import { SourcePanel } from "@/components/gateways/SourcePanel";
import {
  getPromptCount,
  getResourceCount,
  getToolCount,
  type ListedMCPServer,
  type useSourceOptions,
} from "@/components/gateways/useSourceOptions";

export function getComponentTotal(server: ListedMCPServer) {
  return getToolCount(server) + getResourceCount(server) + getPromptCount(server);
}

export interface SourceSelectionChange {
  selectedMCPServerIds: string[];
  deselectedMCPServerIds: string[];
  namesById: Record<string, string>;
  selectedAgentIds: string[];
  selectedToolIds: string[];
}

type MCPServerState = boolean | "indeterminate";

export function SourceList({
  options,
  label,
  panelId,
  open,
  onOpenChange,
  alwaysShowCount = false,
  elevated = false,
  attachedMCPServerCounts,
  initialSelectedMCPServerIds = [],
  initialDeselectedMCPServerIds = [],
  initialSelectedAgentIds = [],
  initialSelectedToolIds = [],
  initialSelectedNames = {},
  agentsReadOnly = false,
  onSelectSources,
}: {
  options: ReturnType<typeof useSourceOptions>;
  label: string;
  panelId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  alwaysShowCount?: boolean;
  elevated?: boolean;
  /** Attached component count per MCP server, when editing. */
  attachedMCPServerCounts?: Record<string, number>;
  initialSelectedMCPServerIds?: string[];
  initialDeselectedMCPServerIds?: string[];
  initialSelectedAgentIds?: string[];
  initialSelectedToolIds?: string[];
  initialSelectedNames?: Record<string, string>;
  agentsReadOnly?: boolean;
  onSelectSources?: (change: SourceSelectionChange) => void;
}) {
  const intl = useIntl();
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
    sourcesLoading,
  } = options;

  const getMCPServerState = (server: ListedMCPServer): MCPServerState => {
    const choice = mcpServerChoices.get(server.id);
    if (choice !== undefined) return choice;
    const attached = attachedMCPServerCounts?.[server.id] ?? 0;
    if (attached === 0) return false;
    return attached >= getComponentTotal(server) ? true : "indeterminate";
  };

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

  const showCount = !sourcesLoading && (alwaysShowCount || componentCounts.selected > 0);

  return (
    <SourcePanel
      label={label}
      open={open}
      onToggle={() => onOpenChange(!open)}
      panelId={panelId}
      elevated={elevated}
      summary={
        showCount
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
                  ? getComponentTotal(server) - (attachedMCPServerCounts?.[server.id] ?? 0)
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
  );
}
