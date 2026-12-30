import { useEffect, useMemo, useState } from "react";
import { useIntl } from "react-intl";
import { Blocks, Bot, Code } from "lucide-react";
import {
  createVirtualServer,
  updateVirtualServer,
  updateVirtualServerAssociations,
} from "@/api/virtualServers";
import { useAuth } from "@/auth/useAuth";
import { MCPIcon } from "@/components/icons/MCPIcon";
import { CreateServerForm } from "@/components/gateways/CreateServerForm";
import { SourceSelection } from "@/components/gateways/SourceSelection";
import { SourceList, type SourceSelectionChange } from "@/components/gateways/SourceList";
import { SourcePanel } from "@/components/gateways/SourcePanel";
import { ConnectSourceCards } from "@/components/gateways/ConnectSourceCards";
import { useSourceOptions } from "@/components/gateways/useSourceOptions";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Server } from "lucide-react";
import { ConnectAgentForm } from "@/components/agents/ConnectAgentForm";
import { MCPServerForm } from "@/components/mcp-servers/MCPServerForm";
import type { ActionCard, CreateServerDetails } from "@/components/gateways/types";
import {
  buildEditedAssociations,
  emptySelection,
  getAttachedCounts,
  groupAttachedBySource,
  type AttachedComponent,
  type ComponentKind,
  type ComponentSelection,
} from "@/components/gateways/editSources";
import { Loading } from "@/components/ui/loading";
import { api, ApiError } from "@/api/client";
import { useQuery } from "@/hooks/useQuery";
import { useRouter } from "@/router";
import type { VirtualServer, VirtualServerTag } from "@/types/server";

const EDIT_SERVER_ID_QUERY_PARAM = "editServerId";
const STEP_QUERY_PARAM = "step";
const COMPONENT_PAGE_SIZE = 100;
const EDIT_FORM_ID = "edit-server-form";

type CreateServerStep = "details" | "sources";
type ConnectingSource = "mcpServer" | "agent";

interface ConnectedSource {
  type: ConnectingSource;
  id: string;
  name: string;
}

interface ComponentItem {
  id: string;
}

type ComponentListResponse<T> = T[] | Record<string, unknown>;

function getResponseItems<T>(data: T[] | Record<string, unknown> | undefined, key: string): T[] {
  if (Array.isArray(data)) return data;

  const keyedItems = data?.[key];
  if (Array.isArray(keyedItems)) return keyedItems as T[];

  const paginatedItems = data?.items;
  if (Array.isArray(paginatedItems)) return paginatedItems as T[];

  const dataItems = data?.data;
  return Array.isArray(dataItems) ? (dataItems as T[]) : [];
}

function getNextCursor<T>(data: ComponentListResponse<T> | undefined): string | null {
  if (!data || Array.isArray(data)) return null;

  const nextCursor = data.nextCursor;
  return typeof nextCursor === "string" && nextCursor.length > 0 ? nextCursor : null;
}

function getTagValue(tag: string | VirtualServerTag): string | null {
  if (typeof tag === "string") return tag;
  return tag.label ?? tag.name ?? tag.value ?? null;
}

function uniqueStrings(values: Array<string | null | undefined>) {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
}

function getGatewayComponentPath(kind: ComponentKind, serverId: string, cursor?: string | null) {
  const params = new URLSearchParams({
    limit: String(COMPONENT_PAGE_SIZE),
    include_inactive: "true",
    include_pagination: "true",
    gateway_id: serverId,
  });
  if (cursor) params.set("cursor", cursor);
  return `/${kind}?${params.toString()}`;
}

async function getAllGatewayComponents<T>(
  kind: ComponentKind,
  key: string,
  serverId: string,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;

  do {
    const data: ComponentListResponse<T> = await api.get<ComponentListResponse<T>>(
      getGatewayComponentPath(kind, serverId, cursor),
    );
    items.push(...getResponseItems<T>(data, key));
    cursor = getNextCursor(data);
  } while (cursor);

  return items;
}

function getEditServerInitialValues(server: VirtualServer): CreateServerDetails {
  return {
    name: server.name,
    visibility: server.visibility,
    oauthEnabled: server.oauthEnabled,
    tags: (server.tags ?? []).map(getTagValue).filter((tag): tag is string => Boolean(tag)),
    description: server.description,
    teamId: server.teamId,
  };
}

function readPathParam(path: string, key: string): string | null {
  const queryIndex = path.indexOf("?");
  if (queryIndex === -1) return null;

  try {
    const params = new URLSearchParams(path.slice(queryIndex + 1));
    return params.get(key)?.trim() || null;
  } catch {
    return null;
  }
}

function getCreateServerError(error: unknown, fallbackMessage: string): string {
  if (error instanceof SourceComponentsError) {
    return error.failures
      .map(
        ({ serverName, cause }) => `${serverName}: ${getCreateServerError(cause, fallbackMessage)}`,
      )
      .join("; ");
  }
  if (error instanceof ApiError) {
    const body = error.body as { message?: string; detail?: unknown } | null;
    if (body?.message) return body.message;
    if (typeof body?.detail === "string") return body.detail;
    if (Array.isArray(body?.detail) && body.detail.length > 0) {
      return body.detail
        .map((item) => {
          if (item && typeof item === "object" && "msg" in item) {
            return String((item as { msg?: unknown }).msg);
          }
          return String(item);
        })
        .join("; ");
    }
  }

  if (error instanceof Error) return error.message;
  return fallbackMessage;
}

interface SourceComponentsFailure {
  serverName: string;
  cause: unknown;
}

/** Names the failing sources, so a bad source does not surface as an unattributed error. */
class SourceComponentsError extends Error {
  constructor(readonly failures: SourceComponentsFailure[]) {
    super(failures.map(({ serverName }) => serverName).join(", "));
    this.name = "SourceComponentsError";
  }
}

async function getComponentsForSelectedMCPServers(
  mcpServerIds: string[],
  serverNamesById: Record<string, string> = {},
): Promise<ComponentSelection> {
  // Settled rather than all: every failing source has to be named, not just the first to reject.
  const results = await Promise.allSettled(
    mcpServerIds.map(async (serverId) => {
      const [tools, resources, prompts] = await Promise.all([
        getAllGatewayComponents<ComponentItem>("tools", "tools", serverId),
        getAllGatewayComponents<ComponentItem>("resources", "resources", serverId),
        getAllGatewayComponents<ComponentItem>("prompts", "prompts", serverId),
      ]);

      return {
        tools: tools.map((tool) => tool.id),
        resources: resources.map((resource) => resource.id),
        prompts: prompts.map((prompt) => prompt.id),
      };
    }),
  );

  const failures = results.flatMap((result, index) => {
    if (result.status !== "rejected") return [];
    const serverId = mcpServerIds[index];
    return [{ serverName: serverNamesById[serverId] ?? serverId, cause: result.reason }];
  });
  if (failures.length > 0) throw new SourceComponentsError(failures);

  const componentGroups = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );

  return {
    tools: uniqueStrings(componentGroups.flatMap((group) => group.tools)),
    resources: uniqueStrings(componentGroups.flatMap((group) => group.resources)),
    prompts: uniqueStrings(componentGroups.flatMap((group) => group.prompts)),
  };
}

function SourcesLoadingStatus({ message }: { message: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 py-10 text-muted-foreground"
    >
      <Loading />
      <span>{message}</span>
    </div>
  );
}

function useAttachedComponents(serverId: string | null) {
  const basePath = serverId ? `/v1/virtual-servers/${encodeURIComponent(serverId)}` : null;
  const enabled = Boolean(basePath);
  const tools = useQuery<ComponentListResponse<AttachedComponent>>(
    basePath && `${basePath}/tools?include_inactive=true`,
    { enabled },
  );
  const resources = useQuery<ComponentListResponse<AttachedComponent>>(
    basePath && `${basePath}/resources?include_inactive=true`,
    { enabled },
  );
  const prompts = useQuery<ComponentListResponse<AttachedComponent>>(
    basePath && `${basePath}/prompts?include_inactive=true`,
    { enabled },
  );
  const bySource = useMemo(
    () =>
      groupAttachedBySource({
        tools: getResponseItems(tools.data, "tools"),
        resources: getResponseItems(resources.data, "resources"),
        prompts: getResponseItems(prompts.data, "prompts"),
      }),
    [tools.data, resources.data, prompts.data],
  );
  const counts = useMemo(() => getAttachedCounts(bySource), [bySource]);

  return {
    bySource,
    counts,
    isLoading: tools.isLoading || resources.isLoading || prompts.isLoading,
    loaded: tools.data !== undefined && resources.data !== undefined && prompts.data !== undefined,
    error: tools.error ?? resources.error ?? prompts.error,
  };
}

/** Remounted after a connect, so the new source is fetched. */
function EditSourcesPanel({
  label,
  ...props
}: {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  attachedMCPServerCounts: Record<string, number>;
  initialSelectedMCPServerIds: string[];
  initialDeselectedMCPServerIds: string[];
  initialSelectedAgentIds: string[];
  initialSelectedToolIds: string[];
  initialSelectedNames: Record<string, string>;
  onSelectSources: (change: SourceSelectionChange) => void;
}) {
  const intl = useIntl();
  const options = useSourceOptions({
    enabled: true,
    associatedMCPServerIds: [],
    associatedA2aAgents: [],
  });

  return (
    <>
      <SourceList
        {...props}
        options={options}
        label={label}
        panelId="edit-server-components"
        alwaysShowCount
        elevated
        agentsReadOnly
      />
      {!options.mcpServersLoading && options.mcpServersError && (
        <p role="alert" className="text-xsm text-destructive">
          {options.mcpServersError.message}
        </p>
      )}
      {!options.restToolsLoading && options.restToolsError && (
        <p role="status" className="text-xsm text-muted-foreground">
          {intl.formatMessage(
            { id: "gateways.source.restToolsLoadFailed" },
            { detail: options.restToolsError.message },
          )}
        </p>
      )}
      {!options.agentsLoading && options.agentsError && (
        <p role="status" className="text-xsm text-muted-foreground">
          {intl.formatMessage(
            { id: "gateways.source.agentsLoadFailed" },
            { detail: options.agentsError.message },
          )}
        </p>
      )}
    </>
  );
}

/** Remounts per server and step, so history navigation never carries choices across. */
export function CreateServer() {
  const { path } = useRouter();
  const key = `${readPathParam(path, EDIT_SERVER_ID_QUERY_PARAM) ?? ""}:${readPathParam(path, STEP_QUERY_PARAM) ?? ""}`;
  return <CreateServerPage key={key} />;
}

function CreateServerPage() {
  const intl = useIntl();
  const { navigate, path } = useRouter();
  const { hasPermission, permissionsLoading } = useAuth();
  const canConnectMCPServer = !permissionsLoading && hasPermission("gateways.create");
  const canConnectAgent = !permissionsLoading && hasPermission("a2a.create");
  const editServerId = useMemo(() => readPathParam(path, EDIT_SERVER_ID_QUERY_PARAM), [path]);
  const isEditMode = Boolean(editServerId);
  const [step, setStep] = useState<CreateServerStep>(() =>
    editServerId && readPathParam(path, STEP_QUERY_PARAM) === "sources" ? "sources" : "details",
  );
  const [connectingSource, setConnectingSource] = useState<ConnectingSource | null>(null);
  const [sourcesPanelOpen, setSourcesPanelOpen] = useState(false);
  const [serverDetails, setServerDetails] = useState<CreateServerDetails | null>(null);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [deselectedSourceIds, setDeselectedSourceIds] = useState<string[]>([]);
  const [selectedSourceNames, setSelectedSourceNames] = useState<Record<string, string>>({});
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([]);
  const [selectedToolIds, setSelectedToolIds] = useState<string[]>([]);
  const [editSelectionId, setEditSelectionId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const editServerPath = editServerId
    ? `/v1/virtual-servers/${encodeURIComponent(editServerId)}`
    : null;
  const {
    data: editingServer,
    error: editServerError,
    isLoading: editServerLoading,
  } = useQuery<VirtualServer>(editServerPath, {
    enabled: Boolean(editServerPath),
  });
  const attached = useAttachedComponents(editingServer ? editServerId : null);
  const [connectedSources, setConnectedSources] = useState<ConnectedSource[]>([]);
  const [sourceListKey, setSourceListKey] = useState(0);
  const [connectPanelOpen, setConnectPanelOpen] = useState(step === "sources");
  const [componentsPanelOpen, setComponentsPanelOpen] = useState(false);
  const originalAssociations = useMemo(
    (): ComponentSelection => ({
      tools: uniqueStrings(editingServer?.associatedToolIds ?? []),
      resources: uniqueStrings(editingServer?.associatedResources ?? []),
      prompts: uniqueStrings(editingServer?.associatedPrompts ?? []),
    }),
    [
      editingServer?.associatedPrompts,
      editingServer?.associatedResources,
      editingServer?.associatedToolIds,
    ],
  );
  const originalAgentIds = useMemo(
    () => uniqueStrings(editingServer?.associatedA2aAgents ?? []),
    [editingServer?.associatedA2aAgents],
  );

  useEffect(() => {
    if (!editingServer?.id) return;
    setSelectedToolIds(originalAssociations.tools);
    setSelectedAgentIds(originalAgentIds);
    setEditSelectionId(editingServer.id);
  }, [editingServer?.id, originalAssociations.tools, originalAgentIds]);

  const actionCards: ActionCard[] = useMemo(
    () => [
      {
        icon: MCPIcon,
        title: intl.formatMessage({ id: "gateways.action.mcpServer.title" }),
        description: intl.formatMessage({ id: "gateways.action.mcpServer.description" }),
        buttonText: intl.formatMessage({ id: "gateways.action.connect" }),
        disabled: !canConnectMCPServer,
        onAction: () => setConnectingSource("mcpServer"),
      },
      {
        icon: Bot,
        title: intl.formatMessage({ id: "gateways.action.aiAgent.title" }),
        description: intl.formatMessage({ id: "gateways.action.aiAgent.description" }),
        buttonText: intl.formatMessage({ id: "gateways.action.connect" }),
        disabled: !canConnectAgent,
        onAction: () => setConnectingSource("agent"),
      },
      {
        icon: Code,
        title: intl.formatMessage({ id: "gateways.action.restApi.title" }),
        description: intl.formatMessage({ id: "gateways.action.restApi.description" }),
        buttonText: intl.formatMessage({ id: "gateways.action.connect" }),
        disabled: true,
        disabledReason: intl.formatMessage({ id: "gateways.action.comingSoon" }),
        onAction: () => undefined,
      },
      {
        icon: Blocks,
        title: intl.formatMessage({ id: "gateways.action.grpc.title" }),
        description: intl.formatMessage({ id: "gateways.action.grpc.description" }),
        buttonText: intl.formatMessage({ id: "gateways.action.connect" }),
        disabled: true,
        disabledReason: intl.formatMessage({ id: "gateways.action.comingSoon" }),
        onAction: () => undefined,
      },
    ],
    [intl, canConnectAgent, canConnectMCPServer],
  );

  const handleSkipForNow = async () => {
    if (!serverDetails) {
      setStep("details");
      return;
    }

    setIsCreating(true);
    setCreateError(null);
    try {
      const selectedSourceComponents =
        selectedSourceIds.length > 0
          ? await getComponentsForSelectedMCPServers(selectedSourceIds, selectedSourceNames)
          : null;
      const detailsWithSources = {
        ...serverDetails,
        associatedTools: uniqueStrings([
          ...(serverDetails.associatedTools ?? []),
          ...selectedToolIds,
          ...(selectedSourceComponents?.tools ?? []),
        ]),
        ...(selectedSourceComponents
          ? {
              associatedResources: uniqueStrings([
                ...(serverDetails.associatedResources ?? []),
                ...selectedSourceComponents.resources,
              ]),
              associatedPrompts: uniqueStrings([
                ...(serverDetails.associatedPrompts ?? []),
                ...selectedSourceComponents.prompts,
              ]),
            }
          : {}),
        associatedA2aAgents: uniqueStrings([
          ...(serverDetails.associatedA2aAgents ?? []),
          ...selectedAgentIds,
        ]),
        associatedMCPServerIds: selectedSourceIds,
      };
      await createVirtualServer(detailsWithSources);
      navigate("/app/gateways");
    } catch (error) {
      setCreateError(
        getCreateServerError(
          error,
          intl.formatMessage({ id: "gateways.createServer.errorFallback" }),
        ),
      );
    } finally {
      setIsCreating(false);
    }
  };

  /** Without details, saves only the changed component lists. */
  const handleUpdateServer = async (details?: CreateServerDetails) => {
    if (!editingServer) return;

    setIsUpdating(true);
    setUpdateError(null);
    try {
      const addedComponents =
        selectedSourceIds.length > 0
          ? await getComponentsForSelectedMCPServers(selectedSourceIds, selectedSourceNames)
          : emptySelection();
      const associations = buildEditedAssociations({
        original: originalAssociations,
        attachedBySource: attached.bySource,
        removedSourceIds: deselectedSourceIds,
        addedComponents,
        initialToolIds: originalAssociations.tools,
        selectedToolIds,
      });

      if (details) {
        await updateVirtualServer(editingServer.id, {
          ...details,
          associatedTools: associations.tools,
          associatedResources: associations.resources,
          associatedPrompts: associations.prompts,
        });
      } else if (Object.keys(associations).length > 0) {
        await updateVirtualServerAssociations(editingServer.id, associations);
      }
      navigate("/app/gateways");
    } catch (error) {
      setUpdateError(
        getCreateServerError(
          error,
          intl.formatMessage({ id: "gateways.editServer.errorFallback" }),
        ),
      );
    } finally {
      setIsUpdating(false);
    }
  };

  const editReady =
    !editingServer ||
    ((attached.loaded || Boolean(attached.error)) && editSelectionId === editingServer.id);

  if (isEditMode && (editServerLoading || (editingServer && !editReady))) {
    return (
      <main className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-6 py-10">
        <SourcesLoadingStatus message={intl.formatMessage({ id: "common.loading" })} />
      </main>
    );
  }

  if (isEditMode && (editServerError || !editingServer)) {
    return (
      <main className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-6 py-10">
        <div
          role="alert"
          className="w-full max-w-[56rem] rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {editServerError?.message ??
            intl.formatMessage({ id: "gateways.editServer.errorFallback" })}
        </div>
      </main>
    );
  }

  const editInitialValues = editingServer ? getEditServerInitialValues(editingServer) : undefined;

  if (
    !isEditMode &&
    step === "sources" &&
    connectingSource &&
    (connectingSource === "mcpServer" ? canConnectMCPServer : canConnectAgent)
  ) {
    // A cancelled connect adds nothing, so the panel returns the way it was left.
    const leaveConnectForm = (connected: boolean) => {
      setConnectingSource(null);
      setSourcesPanelOpen(connected);
    };

    return (
      <main className="px-6 py-10">
        {connectingSource === "mcpServer" ? (
          <MCPServerForm
            isOpen
            exposeAfterCreate={false}
            onToggle={() => leaveConnectForm(false)}
            onSuccess={() => leaveConnectForm(true)}
          />
        ) : (
          <ConnectAgentForm
            onCancel={() => leaveConnectForm(false)}
            onCreated={() => leaveConnectForm(true)}
          />
        )}
      </main>
    );
  }

  if (!isEditMode && step === "sources") {
    return (
      <main className="px-6 py-10">
        <SourceSelection
          actionCards={actionCards}
          defaultPanelOpen={sourcesPanelOpen}
          associatedMCPServerIds={serverDetails?.associatedMCPServerIds}
          associatedA2aAgents={serverDetails?.associatedA2aAgents}
          initialSelectedMCPServerIds={selectedSourceIds}
          initialSelectedAgentIds={selectedAgentIds}
          initialSelectedToolIds={selectedToolIds}
          initialSelectedNames={selectedSourceNames}
          onSelectSources={(change) => {
            setSelectedSourceIds(change.selectedMCPServerIds);
            setSelectedSourceNames(change.namesById);
            setSelectedAgentIds(change.selectedAgentIds);
            setSelectedToolIds(change.selectedToolIds);
          }}
          actions={{
            onBack: () => setStep("details"),
            onSubmit: handleSkipForNow,
            isSubmitting: isCreating,
            error: createError,
          }}
        />
        {serverDetails && (
          <span className="sr-only" aria-live="polite">
            {intl.formatMessage(
              { id: "gateways.createServer.completedLive" },
              { name: serverDetails.name },
            )}
          </span>
        )}
      </main>
    );
  }

  if (isEditMode && editingServer) {
    const isAddSource = step === "sources";
    const handleConnected = (type: ConnectingSource, created?: { id: string; name: string }) => {
      setConnectingSource(null);
      if (!created) return;
      setConnectedSources((current) => [...current, { type, ...created }]);
      setConnectPanelOpen(false);
      if (type === "mcpServer") {
        setSelectedSourceIds((current) => uniqueStrings([...current, created.id]));
        setDeselectedSourceIds((current) => current.filter((id) => id !== created.id));
        setSelectedSourceNames((current) => ({ ...current, [created.id]: created.name }));
      }
      setSourceListKey((key) => key + 1);
    };
    const connectedSummary = connectedSources
      .map((source) =>
        intl.formatMessage(
          { id: "gateways.editServer.connectedSource" },
          {
            type: intl.formatMessage({
              id:
                source.type === "mcpServer"
                  ? "gateways.action.mcpServer.title"
                  : "gateways.action.aiAgent.title",
            }),
            name: source.name,
          },
        ),
      )
      .join(", ");

    return (
      <>
        {connectingSource && (
          <main className="px-6 py-10">
            {connectingSource === "mcpServer" ? (
              <MCPServerForm
                isOpen
                exposeAfterCreate={false}
                onToggle={() => setConnectingSource(null)}
                onSuccess={(created) => handleConnected("mcpServer", created)}
              />
            ) : (
              <ConnectAgentForm
                onCancel={() => setConnectingSource(null)}
                onCreated={(agent) =>
                  handleConnected(
                    "agent",
                    agent?.id ? { id: agent.id, name: agent.name ?? agent.id } : undefined,
                  )
                }
              />
            )}
          </main>
        )}
        <main
          hidden={Boolean(connectingSource)}
          className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-6 py-10"
        >
          <div className="w-full max-w-[52rem] space-y-6">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigate("/app/gateways")}
              className="h-6 gap-2 px-0 text-xs font-medium text-foreground hover:bg-transparent hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              {intl.formatMessage({ id: "common.button.back" })}
            </Button>
            <div className="space-y-5">
              {isAddSource ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-[#f554ff] text-black">
                      <Server className="size-4" aria-hidden="true" />
                    </span>
                    <h1 className="text-base font-semibold leading-6 text-foreground">
                      {intl.formatMessage({ id: "gateways.addSource.title" })}
                    </h1>
                  </div>
                  <p className="text-xsm text-muted-foreground">
                    {intl.formatMessage({ id: "gateways.addSource.description" })}
                  </p>
                </div>
              ) : (
                <CreateServerForm
                  key={editingServer.id}
                  formId={EDIT_FORM_ID}
                  hideActions
                  initialValues={serverDetails ?? editInitialValues}
                  title={intl.formatMessage({ id: "gateways.editServer.title" })}
                  description={intl.formatMessage({ id: "gateways.editServer.description" })}
                  isSubmitting={isUpdating}
                  submitError={updateError}
                  onCancel={() => navigate("/app/gateways")}
                  onSuccess={(details) => void handleUpdateServer(details)}
                />
              )}
              <SourcePanel
                label={intl.formatMessage({ id: "gateways.editServer.connectNewSource" })}
                open={connectPanelOpen}
                onToggle={() => setConnectPanelOpen((open) => !open)}
                panelId="edit-server-connect"
                elevated
                summary={connectedSummary || undefined}
              >
                <div className="pt-1 pr-2 pl-1">
                  <ConnectSourceCards actionCards={actionCards.slice(0, 2)} />
                </div>
              </SourcePanel>
              {attached.error ? (
                <p role="alert" className="text-xsm text-destructive">
                  {attached.error.message}
                </p>
              ) : (
                <EditSourcesPanel
                  label={intl.formatMessage({
                    id: isAddSource
                      ? "gateways.addSource.components"
                      : "gateways.editServer.components",
                  })}
                  key={sourceListKey}
                  open={componentsPanelOpen}
                  onOpenChange={setComponentsPanelOpen}
                  attachedMCPServerCounts={attached.counts}
                  initialSelectedMCPServerIds={selectedSourceIds}
                  initialDeselectedMCPServerIds={deselectedSourceIds}
                  initialSelectedAgentIds={selectedAgentIds}
                  initialSelectedToolIds={selectedToolIds}
                  initialSelectedNames={selectedSourceNames}
                  onSelectSources={(change) => {
                    setSelectedSourceIds(change.selectedMCPServerIds);
                    setDeselectedSourceIds(change.deselectedMCPServerIds);
                    setSelectedSourceNames(change.namesById);
                    setSelectedToolIds(change.selectedToolIds);
                  }}
                />
              )}
            </div>
            <div className="flex items-center justify-end gap-3">
              {isAddSource && updateError && (
                <p role="alert" className="mr-auto text-xsm text-destructive">
                  {updateError}
                </p>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => navigate("/app/gateways")}
                className="text-xs"
              >
                {intl.formatMessage({ id: "common.button.cancel" })}
              </Button>
              <Button
                type={isAddSource ? "button" : "submit"}
                form={isAddSource ? undefined : EDIT_FORM_ID}
                onClick={isAddSource ? () => void handleUpdateServer() : undefined}
                size="sm"
                disabled={isUpdating}
                className="text-xs"
              >
                {intl.formatMessage({
                  id: isUpdating ? "common.button.saving" : "gateways.editServer.saveChanges",
                })}
              </Button>
            </div>
          </div>
        </main>
      </>
    );
  }

  return (
    <main className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-6 py-10">
      <div className="w-full max-w-[56rem] space-y-5">
        <CreateServerForm
          initialValues={serverDetails ?? undefined}
          onCancel={() => navigate("/app/gateways")}
          onSuccess={(details) => {
            setServerDetails(details);
            setCreateError(null);
            setStep("sources");
          }}
        />
      </div>
    </main>
  );
}
