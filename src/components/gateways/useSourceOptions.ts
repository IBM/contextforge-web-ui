/**
 * Loads the sources a virtual server can take components from: MCP servers and A2A
 * agents the caller can read, minus the ones already attached, and REST tools grouped
 * by host.
 */
import { useMemo } from "react";
import { useAuth } from "@/auth/useAuth";
import { useOAuthStatuses } from "@/hooks/useOAuthStatuses";
import { useQuery } from "@/hooks/useQuery";
import { getServerAvailability, isOAuthServer, type ServerAvailability } from "@/lib/serverStatus";
import {
  groupRestToolsByHost,
  type RestTool,
  type RestToolGroup,
} from "@/components/gateways/restToolGroups";
import type { A2AAgentRead } from "@/generated/types";
import type { MCPServer } from "@/types/server";

const MCP_SERVERS_QUERY_PATH = "/v1/mcp-servers?limit=100&include_inactive=true";
const AGENTS_QUERY_PATH = "/v1/a2a?limit=0&include_inactive=true";
// gateway_id=null lists tools no MCP server owns (REST, A2A, ...); only REST ones are offered.
const GATEWAYLESS_TOOLS_QUERY_PATH = "/tools?limit=0&include_inactive=true&gateway_id=null";

type RestToolsResponse = RestTool[] | { tools?: RestTool[] };

function getRestToolGroups(data: RestToolsResponse | undefined): RestToolGroup[] {
  const tools = Array.isArray(data) ? data : (data?.tools ?? []);
  return groupRestToolsByHost(tools.filter((tool) => tool.integrationType === "REST"));
}

export type ListedMCPServer = MCPServer & {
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
export type ListedAgent = Pick<
  NonNullable<A2AAgentRead>,
  "name" | "enabled" | "reachable" | "lastInteraction" | "skills" | "toolId" | "visibility"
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
            lastInteraction: agent.lastInteraction,
            skills: agent.skills,
            toolId: agent.toolId,
            visibility: agent.visibility,
          },
        ]
      : [],
  );
}

/**
 * The MCP server mapping, except that nothing probes an agent on a schedule, so an
 * agent with no observation at all stays inactive rather than reading as connecting.
 */
export function getAgentAvailability(agent: ListedAgent): ServerAvailability {
  if (!agent.reachable && !agent.lastInteraction) return "inactive";
  return getServerAvailability({
    enabled: agent.enabled,
    reachable: agent.reachable === true,
    lastSeen: agent.lastInteraction,
  });
}

function getMCPServerKeys(server: ListedMCPServer) {
  return [server.id, server.slug, server.name].filter((key): key is string => Boolean(key));
}

export function getToolCount(server: ListedMCPServer) {
  return server.toolCount ?? server.tool_count ?? 0;
}

export function getResourceCount(server: ListedMCPServer) {
  return server.resourceCount ?? server.resource_count ?? 0;
}

export function getPromptCount(server: ListedMCPServer) {
  return server.promptCount ?? server.prompt_count ?? 0;
}

export function useSourceOptions({
  enabled,
  associatedMCPServerIds,
  associatedA2aAgents,
}: {
  enabled: boolean;
  associatedMCPServerIds: string[];
  associatedA2aAgents: string[];
}) {
  const { hasPermission, permissionsLoading } = useAuth();
  const canReadMCPServers = !permissionsLoading && hasPermission("gateways.read");
  const canReadAgents = !permissionsLoading && hasPermission("a2a.read");
  const {
    data: mcpServersData,
    error: mcpServersError,
    isLoading: mcpServersLoading,
  } = useQuery<MCPServersResponse | ListedMCPServer[]>(MCP_SERVERS_QUERY_PATH, {
    enabled: enabled && canReadMCPServers,
  });
  const {
    data: agentsData,
    error: agentsError,
    isLoading: agentsLoading,
  } = useQuery<A2AAgentRead[]>(AGENTS_QUERY_PATH, {
    enabled: enabled && canReadAgents,
  });
  const {
    data: restToolsData,
    error: restToolsError,
    isLoading: restToolsLoading,
  } = useQuery<RestToolsResponse>(GATEWAYLESS_TOOLS_QUERY_PATH, { enabled });
  const restToolGroups = useMemo(() => getRestToolGroups(restToolsData), [restToolsData]);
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

  return {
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
    sourcesLoading: mcpServersLoading || agentsLoading || restToolsLoading,
    hasAvailableSources:
      availableMCPServers.length > 0 || availableAgents.length > 0 || restToolGroups.length > 0,
  };
}
