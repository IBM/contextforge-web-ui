import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, act, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createElement, type ComponentType } from "react";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/test-utils";
import { AuthProvider } from "@/auth/AuthContext";
import {
  createVirtualServer,
  updateVirtualServer,
  updateVirtualServerAssociations,
} from "@/api/virtualServers";
import { ApiError } from "@/api/client";
import type { Tool } from "@/types/tool";
import { CreateServer } from "./CreateServer";

// `useTeamScope` in the rendered form reads the sidebar team from AuthContext,
// so every render needs the provider even when the test never touches teams.
function renderForm(ui: React.ReactElement) {
  return renderWithProviders(<AuthProvider>{ui}</AuthProvider>);
}

// Full `GET /tools` item (ToolRead); typed so a contract change breaks the build.
function makeRestTool(overrides: Partial<Tool> = {}): Tool {
  return {
    mcpServerId: null,
    id: "rest-1",
    name: "random_joke",
    originalName: "random_joke",
    customName: "random_joke",
    customNameSlug: "random_joke",
    displayName: "random_joke",
    description: null,
    originalDescription: null,
    gatewayId: null,
    gatewaySlug: "",
    enabled: true,
    reachable: true,
    deprecated: false,
    executionCount: 0,
    tags: [],
    integrationType: "REST",
    requestType: "GET",
    url: "https://official-joke-api.appspot.com/random_joke",
    headers: {},
    annotations: {},
    jsonpathFilter: null,
    auth: null,
    version: 1,
    visibility: "public",
    createdAt: "2026-10-09T11:00:00",
    updatedAt: "2026-10-09T11:00:00",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: null,
    ...overrides,
  };
}

interface MockCreateServerFormProps {
  onSuccess: (details: Record<string, unknown> | null) => void;
  initialValues?: Record<string, unknown>;
  title?: string;
  submitLabel?: string;
  submitError?: string | null;
}

interface MockSourceSelectionProps {
  actions: {
    onSubmit: () => Promise<void>;
  };
}

const componentMockState = vi.hoisted(() => ({
  mockForm: false,
  capturedProps: null as MockCreateServerFormProps | null,
  mockSourceSelection: false,
  capturedSourceSelectionProps: null as MockSourceSelectionProps | null,
  mockMCPServerForm: false,
}));

const routerMock = vi.hoisted(() => ({
  navigate: vi.fn(),
  path: "/app/gateways/create-server",
}));

const authState = vi.hoisted(() => ({
  hasPermission: vi.fn<(permission: string) => boolean>(() => true),
  permissionsLoading: false,
}));

vi.mock("@/auth/useAuth", () => ({
  useAuth: () => authState,
}));

vi.mock("@/components/gateways/CreateServerForm", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    CreateServerForm: (props: MockCreateServerFormProps) => {
      if (componentMockState.mockForm) {
        componentMockState.capturedProps = props;
        return <div data-testid="mock-create-server-form" />;
      }
      return createElement(
        actual.CreateServerForm as ComponentType<MockCreateServerFormProps>,
        props,
      );
    },
  };
});

vi.mock("@/components/gateways/SourceSelection", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    SourceSelection: (props: MockSourceSelectionProps) => {
      if (componentMockState.mockSourceSelection) {
        componentMockState.capturedSourceSelectionProps = props;
        return <div data-testid="mock-source-selection" />;
      }
      return createElement(
        actual.SourceSelection as ComponentType<MockSourceSelectionProps>,
        props,
      );
    },
  };
});

vi.mock("@/components/mcp-servers/MCPServerForm", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  type Props = { onSuccess?: (created?: { id: string; name: string }) => void };
  return {
    ...actual,
    MCPServerForm: (props: Props) => {
      if (componentMockState.mockMCPServerForm) {
        return (
          <button type="button" onClick={() => props.onSuccess?.({ id: "gw-d", name: "delta" })}>
            Finish connecting
          </button>
        );
      }
      return createElement(actual.MCPServerForm as ComponentType<Props>, props);
    },
  };
});

vi.mock("@/router", () => ({
  useRouter: () => ({
    navigate: routerMock.navigate,
    path: routerMock.path,
    params: {},
  }),
}));

vi.mock("@/api/virtualServers", () => ({
  createVirtualServer: vi.fn(),
  updateVirtualServer: vi.fn(),
  updateVirtualServerAssociations: vi.fn(),
}));

const mockCreateVirtualServer = vi.mocked(createVirtualServer);
const mockUpdateVirtualServer = vi.mocked(updateVirtualServer);
const mockUpdateAssociations = vi.mocked(updateVirtualServerAssociations);
const mockNavigate = routerMock.navigate;

describe("CreateServer", () => {
  beforeEach(() => {
    componentMockState.mockForm = false;
    componentMockState.capturedProps = null;
    componentMockState.mockSourceSelection = false;
    componentMockState.capturedSourceSelectionProps = null;
    componentMockState.mockMCPServerForm = false;
    routerMock.path = "/app/gateways/create-server";
    authState.hasPermission.mockReturnValue(true);
    authState.permissionsLoading = false;
    mockNavigate.mockClear();
    mockCreateVirtualServer.mockReset();
    mockUpdateVirtualServer.mockReset();
    mockUpdateAssociations.mockReset();
    mockCreateVirtualServer.mockResolvedValue({
      id: "server-1",
      name: "Research server",
    } as Awaited<ReturnType<typeof createVirtualServer>>);
    mockUpdateVirtualServer.mockResolvedValue({
      id: "server-1",
      name: "Research server",
    } as Awaited<ReturnType<typeof updateVirtualServer>>);
    server.use(
      http.get("*/tools", ({ request }) =>
        new URL(request.url).searchParams.get("gateway_id") === "null"
          ? HttpResponse.json([])
          : undefined,
      ),
    );
  });

  it("lists REST tools and adds the selected ones on create", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/tools", ({ request }) =>
        new URL(request.url).searchParams.get("gateway_id") === "null"
          ? HttpResponse.json([
              makeRestTool(),
              makeRestTool({ id: "a2a-1", name: "agent_tool", integrationType: "A2A" }),
            ])
          : undefined,
      ),
    );
    renderForm(<CreateServer />);

    await user.type(screen.getByLabelText(/Name/), "Research server");
    expect(screen.queryByRole("checkbox", { name: "Select random_joke" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await user.click(
      await screen.findByRole("button", { name: "Add tools, resources, prompts, or agents" }),
    );

    const groupCheckbox = screen.getByRole("checkbox", {
      name: "Select official-joke-api.appspot.com",
    });
    await user.click(screen.getByRole("button", { name: /1 tool/ }));
    const group = screen.getByRole("group", { name: "official-joke-api.appspot.com" });
    expect(within(group).getByText("/random_joke")).toBeInTheDocument();
    expect(within(group).getByText("GET")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Select agent_tool" })).not.toBeInTheDocument();

    await user.click(within(group).getByRole("checkbox", { name: "Select random_joke" }));
    expect(groupCheckbox).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() => {
      expect(mockCreateVirtualServer).toHaveBeenCalledWith(
        expect.objectContaining({ associatedTools: ["rest-1"] }),
      );
    });
  });

  it("renders accessible form fields", () => {
    renderForm(<CreateServer />);

    expect(screen.getByRole("heading", { name: "Create server" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Server name")).toHaveValue("");
    expect(screen.getByRole("radio", { name: /Internal/ })).toBeChecked();
    expect(screen.getByRole("switch", { name: /Require OAuth/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Optional configuration" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Tags")).not.toBeInTheDocument();
  });

  it("shows an error when edit server details cannot be loaded", async () => {
    routerMock.path = "/app/gateways/create-server?editServerId=missing-server";
    server.use(
      http.get("*/v1/virtual-servers/missing-server", () =>
        HttpResponse.json({ detail: "Virtual server not found" }, { status: 404 }),
      ),
    );

    renderForm(<CreateServer />);

    expect(await screen.findByRole("alert")).toHaveTextContent("HTTP 404");
    expect(screen.queryByRole("heading", { name: "Edit server" })).not.toBeInTheDocument();
  });

  it("shows optional configuration fields when expanded", async () => {
    const user = userEvent.setup();
    renderForm(<CreateServer />);

    await user.click(screen.getByRole("button", { name: "Optional configuration" }));

    expect(screen.getByRole("button", { name: "Optional configuration" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByLabelText("Tags")).toBeInTheDocument();
    expect(screen.getByLabelText("Virtual server description")).toBeInTheDocument();
  });

  it("opens source selection actions without creating a virtual server", async () => {
    const user = userEvent.setup();
    renderForm(<CreateServer />);

    await user.click(screen.getByRole("button", { name: "Optional configuration" }));
    await user.clear(screen.getByLabelText(/Name/));
    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.type(screen.getByLabelText("Tags"), "research, tools, research");
    await user.type(
      screen.getByLabelText("Virtual server description"),
      "A composed endpoint for research tools.",
    );
    await user.click(screen.getByRole("radio", { name: /Private/ }));
    await user.click(screen.getByRole("switch", { name: /Require OAuth/i }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));

    expect(screen.getByRole("heading", { name: "Connect a source" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Skip for now" })).toBeInTheDocument();
    expect(screen.getByText(/Server details completed for Research server/i)).toBeInTheDocument();
    expect(mockCreateVirtualServer).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalledWith("/app/gateways");
  });

  it("supports source selection actions after continuing from details", async () => {
    const user = userEvent.setup();
    let gatewaysRequestCount = 0;
    const toolCursors: Array<string | null> = [];
    server.use(
      http.get("*/v1/mcp-servers", () => {
        gatewaysRequestCount += 1;
        return HttpResponse.json({
          gateways: [
            {
              id: "github-notify",
              name: "github-notify",
              url: "http://localhost:9000",
              transport: "SSE",
              enabled: true,
              reachable: true,
              visibility: "public",
              tool_count: 5,
              resource_count: 2,
              prompt_count: 1,
              created_at: "2024-01-01T00:00:00Z",
              updated_at: "2024-01-01T00:00:00Z",
            },
          ],
        });
      }),
      http.get("*/tools", ({ request }) => {
        const url = new URL(request.url);
        const gatewayId = url.searchParams.get("gateway_id");
        const cursor = url.searchParams.get("cursor");
        if (gatewayId !== "null") toolCursors.push(cursor);
        return HttpResponse.json({
          tools:
            gatewayId === "github-notify" && !cursor
              ? [{ id: "tool-alpha", name: "alpha-tool" }]
              : gatewayId === "github-notify" && cursor === "tools-page-2"
                ? [{ id: "tool-beta", name: "beta-tool" }]
                : [],
          nextCursor: gatewayId === "github-notify" && !cursor ? "tools-page-2" : null,
        });
      }),
      http.get("*/resources", ({ request }) => {
        const gatewayId = new URL(request.url).searchParams.get("gateway_id");
        return HttpResponse.json({
          resources:
            gatewayId === "github-notify" ? [{ id: "resource-alpha", name: "alpha-resource" }] : [],
        });
      }),
      http.get("*/prompts", ({ request }) => {
        const gatewayId = new URL(request.url).searchParams.get("gateway_id");
        return HttpResponse.json({
          prompts:
            gatewayId === "github-notify" ? [{ id: "prompt-alpha", name: "alpha-prompt" }] : [],
        });
      }),
    );

    renderForm(<CreateServer />);

    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Create server" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toHaveValue("Research server");

    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });

    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );
    expect(await screen.findByText("github-notify")).toBeInTheDocument();
    expect(screen.getByText("5 tools")).toBeInTheDocument();
    expect(screen.getByText("2 resources")).toBeInTheDocument();
    expect(screen.getByText("1 prompt")).toBeInTheDocument();
    expect(gatewaysRequestCount).toBe(2);
    expect(mockNavigate).not.toHaveBeenCalledWith("/app/tools");

    await user.click(screen.getByRole("checkbox", { name: "Select github-notify" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => {
      expect(toolCursors).toEqual([null, "tools-page-2"]);
      expect(mockCreateVirtualServer).toHaveBeenCalledWith({
        name: "Research server",
        visibility: "public",
        oauthEnabled: false,
        associatedTools: ["tool-alpha", "tool-beta"],
        associatedResources: ["resource-alpha"],
        associatedPrompts: ["prompt-alpha"],
        associatedA2aAgents: [],
        associatedMCPServerIds: ["github-notify"],
      });
    });
    expect(mockNavigate).toHaveBeenCalledWith("/app/gateways");
  });

  it("creates a virtual server with optional details when skipping source selection", async () => {
    const user = userEvent.setup();
    renderForm(<CreateServer />);

    await user.click(screen.getByRole("button", { name: "Optional configuration" }));
    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.type(screen.getByLabelText("Tags"), "research, tools");
    await user.type(
      screen.getByLabelText("Virtual server description"),
      "A composed endpoint for research tools.",
    );
    await user.click(screen.getByRole("radio", { name: /Private/ }));
    await user.click(screen.getByRole("switch", { name: /Require OAuth/i }));
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });

    await user.click(screen.getByRole("button", { name: "Skip for now" }));

    await waitFor(() => {
      expect(mockCreateVirtualServer).toHaveBeenCalledWith({
        name: "Research server",
        visibility: "private",
        oauthEnabled: true,
        tags: ["research", "tools"],
        description: "A composed endpoint for research tools.",
        associatedTools: [],
        associatedA2aAgents: [],
        associatedMCPServerIds: [],
      });
    });
    expect(mockNavigate).toHaveBeenCalledWith("/app/gateways");
  });

  it("shows an error when skip creation fails", async () => {
    const user = userEvent.setup();
    mockCreateVirtualServer.mockRejectedValueOnce(new Error("Create failed"));
    renderForm(<CreateServer />);

    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });
    await user.click(screen.getByRole("button", { name: "Skip for now" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Create failed");
    expect(mockNavigate).not.toHaveBeenCalledWith("/app/gateways");
  });

  it("names every source whose components could not be loaded", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({
          gateways: [
            { id: "s-1", name: "alpha", enabled: true, reachable: true, tool_count: 1 },
            { id: "s-2", name: "beta", enabled: true, reachable: true, tool_count: 1 },
          ],
        }),
      ),
      http.get("*/oauth/status", () => HttpResponse.json({})),
      http.get("*/tools", ({ request }) => {
        const gatewayId = new URL(request.url).searchParams.get("gateway_id");
        return HttpResponse.json({ message: `${gatewayId} is down` }, { status: 500 });
      }),
      http.get("*/resources", () => HttpResponse.json({ resources: [] })),
      http.get("*/prompts", () => HttpResponse.json({ prompts: [] })),
    );

    renderForm(<CreateServer />);

    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });
    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );
    await screen.findByText("alpha");
    await user.click(screen.getByRole("checkbox", { name: "Select alpha" }));
    await user.click(screen.getByRole("checkbox", { name: "Select beta" }));
    await user.click(screen.getByRole("button", { name: "Continue" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("alpha: s-1 is down");
    expect(alert).toHaveTextContent("beta: s-2 is down");
    expect(mockCreateVirtualServer).not.toHaveBeenCalled();
  });

  it("connects a MCP server inside the flow and returns to the source step on cancel", async () => {
    const user = userEvent.setup();
    renderForm(<CreateServer />);

    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });

    await user.click(
      within(screen.getByTestId("action-card-MCP server")).getByRole("button", {
        name: "Connect",
      }),
    );

    expect(await screen.findByRole("heading", { name: /Connect MCP server/i })).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByRole("heading", { name: "Connect a source" })).toBeInTheDocument();
    // Nothing was connected, so the components panel stays collapsed.
    expect(
      await screen.findByRole("button", { name: "Add tools, resources, prompts, or agents" }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("shows ApiError message when body contains message", async () => {
    const user = userEvent.setup();
    const apiError = new ApiError(400, { message: "Api message error" }, "");
    mockCreateVirtualServer.mockRejectedValueOnce(apiError);
    renderForm(<CreateServer />);

    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });
    await user.click(screen.getByRole("button", { name: "Skip for now" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Api message error");
  });

  it("shows ApiError message when body contains detail as string", async () => {
    const user = userEvent.setup();
    const apiError = new ApiError(400, { detail: "Api detail string error" }, "");
    mockCreateVirtualServer.mockRejectedValueOnce(apiError);
    renderForm(<CreateServer />);

    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });
    await user.click(screen.getByRole("button", { name: "Skip for now" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Api detail string error");
  });

  it("shows ApiError message when body contains detail as array of validation errors", async () => {
    const user = userEvent.setup();
    const apiError = new ApiError(400, { detail: [{ msg: "Msg 1" }, "String msg 2"] }, "");
    mockCreateVirtualServer.mockRejectedValueOnce(apiError);
    renderForm(<CreateServer />);

    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });
    await user.click(screen.getByRole("button", { name: "Skip for now" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Msg 1; String msg 2");
  });

  it("shows fallback message when error is arbitrary object", async () => {
    const user = userEvent.setup();
    mockCreateVirtualServer.mockRejectedValueOnce({ raw: "some raw error" });
    renderForm(<CreateServer />);

    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });
    await user.click(screen.getByRole("button", { name: "Skip for now" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unable to create server. Please try again.",
    );
  });

  it("lists connected MCP servers with computed status and visibility", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({
          gateways: [
            {
              id: "s-active",
              name: "Active Server",
              enabled: true,
              reachable: true,
              visibility: "public",
              toolCount: 2,
              resourceCount: 1,
              promptCount: 0,
            },
            {
              id: "s-warning",
              name: "Warning Server",
              enabled: true,
              reachable: false,
              lastSeen: "2026-01-01T00:00:00Z",
              visibility: "team",
            },
            {
              id: "s-offline",
              name: "Offline Server",
              enabled: true,
              reachable: false,
              lastSeen: null,
              visibility: "private",
            },
            {
              id: "s-draft",
              name: "Draft Server",
              enabled: false,
              reachable: false,
              visibility: "public",
            },
          ],
        }),
      ),
    );

    renderForm(<CreateServer />);
    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });

    // Selecting a different action card highlights it.
    await user.click(screen.getByTestId("action-card-Agent"));

    await user.click(
      await screen.findByRole("button", { name: /Add tools, resources, prompts, or agents/i }),
    );

    expect(await screen.findByText("Active Server")).toBeInTheDocument();
    expect(screen.getByText("Warning Server")).toBeInTheDocument();
    expect(screen.getByText("Offline Server")).toBeInTheDocument();
    expect(screen.getByText("Draft Server")).toBeInTheDocument();

    // Status labels exercise every getServerAvailability branch.
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Offline")).toBeInTheDocument();
    expect(screen.getByText("Connecting")).toBeInTheDocument();
    expect(screen.getByText("Inactive")).toBeInTheDocument();

    // Visibility labels exercise team / private / internal.
    expect(screen.getByText("Team")).toBeInTheDocument();
    expect(screen.getByText("Private")).toBeInTheDocument();
    expect(screen.getAllByText("Internal").length).toBeGreaterThanOrEqual(2);

    // Selecting a source switches the footer button to Continue.
    await user.click(screen.getByRole("checkbox", { name: "Select Active Server" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: "Add source" })).not.toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("does not offer source types the user has no permission to create", async () => {
    const user = userEvent.setup();
    authState.hasPermission.mockImplementation(
      (permission) => permission !== "gateways.create" && permission !== "a2a.create",
    );
    server.use(http.get("*/v1/mcp-servers", () => HttpResponse.json({ gateways: [] })));

    renderForm(<CreateServer />);
    await user.type(screen.getByLabelText(/Name/), "Research server");
    await user.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByRole("heading", { name: "Connect a source" });

    for (const title of ["MCP server", "Agent"]) {
      const card = screen.getByTestId(`action-card-${title}`);
      expect(card).toHaveAttribute("aria-disabled", "true");
      await user.hover(card);
      await user.click(card);
      expect(within(card).queryByRole("button", { name: "Connect" })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("heading", { name: /Connect MCP server/i })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Connect a source" })).toBeInTheDocument();
  });

  it("should set step back to details if handleSkipForNow is called and serverDetails is null", async () => {
    componentMockState.mockForm = true;
    componentMockState.mockSourceSelection = true;
    try {
      renderForm(<CreateServer />);

      // Step 1: Trigger success on the form with null details
      act(() => {
        componentMockState.capturedProps?.onSuccess(null);
      });

      // Now step should be sources, and SourceSelection should render
      expect(screen.getByTestId("mock-source-selection")).toBeInTheDocument();

      // Step 2: Trigger onSkip from SourceSelection
      await act(async () => {
        await componentMockState.capturedSourceSelectionProps?.actions.onSubmit();
      });

      // Step should set back to details, rendering CreateServerForm again
      expect(screen.getByTestId("mock-create-server-form")).toBeInTheDocument();
    } finally {
      componentMockState.mockForm = false;
      componentMockState.mockSourceSelection = false;
    }
  });
  describe("Edit Mode", () => {
    beforeEach(() => {
      server.use(
        http.get("*/v1/virtual-servers/:id/tools", () => HttpResponse.json([])),
        http.get("*/v1/virtual-servers/:id/resources", () => HttpResponse.json([])),
        http.get("*/v1/virtual-servers/:id/prompts", () => HttpResponse.json([])),
        http.get("*/v1/mcp-servers", () => HttpResponse.json({ gateways: [] })),
        http.get("*/v1/a2a", () => HttpResponse.json([])),
        http.get("*/tools", () => HttpResponse.json([])),
      );
    });

    it("renders loading state initially in edit mode", () => {
      routerMock.path = "/app/gateways/create-server?editServerId=gateway-1";

      server.use(
        http.get("*/v1/virtual-servers/gateway-1", () => {
          return new Promise(() => {
            // never resolves
          });
        }),
      );

      renderForm(<CreateServer />);
      expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
      expect(screen.getByText("Loading...")).toBeInTheDocument();
    });

    it("renders error state when fetch fails in edit mode", async () => {
      routerMock.path = "/app/gateways/create-server?editServerId=gateway-1";
      server.use(
        http.get("*/v1/virtual-servers/gateway-1", () => {
          return HttpResponse.json({ detail: "Not found" }, { status: 404 });
        }),
      );

      renderForm(<CreateServer />);

      await waitFor(() => {
        expect(screen.getByRole("alert")).toBeInTheDocument();
      });
      // The default error behavior from msw mock uses a fallback if there's no message
    });

    it("renders the edit form when data is loaded successfully", async () => {
      routerMock.path = "/app/gateways/create-server?editServerId=gateway-1";
      server.use(
        http.get("*/v1/virtual-servers/gateway-1", () => {
          return HttpResponse.json({
            id: "gateway-1",
            name: "Test Edit Server",
            visibility: "team",
            oauthEnabled: false,
            tags: ["prod", "test"],
            description: "A test server for editing",
          });
        }),
        http.get("*/v1/mcp-servers", () => {
          return HttpResponse.json({ gateways: [] }, { status: 200 });
        }),
      );

      renderForm(<CreateServer />);

      await waitFor(() => {
        // "Edit server" is the title in Edit mode
        expect(screen.getByRole("heading", { name: "Edit server" })).toBeInTheDocument();
      });

      expect(screen.getByDisplayValue("Test Edit Server")).toBeInTheDocument();
    });

    it("does not load MCP servers or OAuth status without gateways.read", async () => {
      routerMock.path = "/app/gateways/create-server?editServerId=gateway-1";
      authState.hasPermission.mockReturnValue(false);
      const mcpServersRequest = vi.fn();
      const oauthStatusRequest = vi.fn();
      server.use(
        http.get("*/v1/virtual-servers/gateway-1", () =>
          HttpResponse.json({
            id: "gateway-1",
            name: "Test Edit Server",
            visibility: "team",
            oauthEnabled: false,
          }),
        ),
        http.get("*/v1/mcp-servers", () => {
          mcpServersRequest();
          return HttpResponse.json({ gateways: [] });
        }),
        http.get("*/api/oauth/status", () => {
          oauthStatusRequest();
          return HttpResponse.json({});
        }),
      );

      renderForm(<CreateServer />);

      await waitFor(() =>
        expect(screen.getByRole("heading", { name: "Edit server" })).toBeInTheDocument(),
      );
      expect(mcpServersRequest).not.toHaveBeenCalled();
      expect(oauthStatusRequest).not.toHaveBeenCalled();
    });

    it("renders fallback error message when editServerError has no message", async () => {
      routerMock.path = "/app/gateways/create-server?editServerId=gateway-1";
      server.use(
        http.get("*/v1/virtual-servers/gateway-1", () => {
          return HttpResponse.json(null);
        }),
        http.get("*/v1/mcp-servers", () => {
          return HttpResponse.json({ gateways: [] });
        }),
      );

      renderForm(<CreateServer />);

      await waitFor(() => {
        expect(screen.getByRole("alert")).toBeInTheDocument();
      });

      expect(screen.getByText("Unable to update server. Please try again.")).toBeInTheDocument();
    });

    describe("sources step", () => {
      const editedServer = {
        id: "vs-1",
        name: "Research server",
        visibility: "public",
        oauthEnabled: false,
        tags: [],
        associatedToolIds: ["a-t1", "a-t2", "b-t1", "rest-1", "a2a-tool"],
        associatedResources: ["a-r1"],
        associatedPrompts: [],
        associatedA2aAgents: ["agent-1"],
      };

      beforeEach(() => {
        server.use(
          http.get("*/v1/virtual-servers/vs-1", () => HttpResponse.json(editedServer)),
          http.get("*/v1/virtual-servers/vs-1/tools", () =>
            HttpResponse.json([
              { id: "a-t1", gatewayId: "gw-a" },
              { id: "a-t2", gatewayId: "gw-a" },
              { id: "b-t1", gatewayId: "gw-b" },
              { id: "rest-1", gatewayId: null },
              { id: "a2a-tool", gatewayId: null },
            ]),
          ),
          http.get("*/v1/virtual-servers/vs-1/resources", () =>
            HttpResponse.json([{ id: "a-r1", gatewayId: "gw-a" }]),
          ),
          http.get("*/v1/virtual-servers/vs-1/prompts", () => HttpResponse.json([])),
          http.get("*/v1/mcp-servers", () =>
            HttpResponse.json({
              gateways: [
                {
                  id: "gw-a",
                  name: "alpha",
                  enabled: true,
                  reachable: true,
                  toolCount: 2,
                  resourceCount: 1,
                  promptCount: 0,
                },
                {
                  id: "gw-b",
                  name: "beta",
                  enabled: true,
                  reachable: true,
                  toolCount: 3,
                  resourceCount: 0,
                  promptCount: 0,
                },
                {
                  id: "gw-c",
                  name: "gamma",
                  enabled: true,
                  reachable: true,
                  toolCount: 1,
                  resourceCount: 0,
                  promptCount: 0,
                },
              ],
            }),
          ),
          http.get("*/v1/a2a", () =>
            HttpResponse.json([
              { id: "agent-1", name: "Helper", enabled: true, visibility: "public" },
            ]),
          ),
          http.get("*/tools", ({ request }) => {
            const gatewayId = new URL(request.url).searchParams.get("gateway_id");
            if (gatewayId === "null") {
              return HttpResponse.json([
                makeRestTool({ id: "rest-1" }),
                makeRestTool({
                  id: "rest-2",
                  name: "ten_jokes",
                  url: "https://official-joke-api.appspot.com/jokes/ten",
                }),
              ]);
            }
            if (gatewayId === "gw-b") {
              return HttpResponse.json([{ id: "b-t1" }, { id: "b-t2" }, { id: "b-t3" }]);
            }
            return HttpResponse.json([]);
          }),
          http.get("*/resources", () => HttpResponse.json([])),
          http.get("*/prompts", () => HttpResponse.json([])),
        );
      });

      it("opens Add source from the step parameter with attached sources checked", async () => {
        const user = userEvent.setup();
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1&step=sources";
        renderForm(<CreateServer />);

        expect(await screen.findByRole("heading", { name: "Add source" })).toBeInTheDocument();
        expect(screen.queryByRole("textbox", { name: /Name/ })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Connect new source" })).toHaveAttribute(
          "aria-expanded",
          "true",
        );
        expect(screen.getByRole("button", { name: /MCP server/ })).toBeInTheDocument();

        await user.click(await screen.findByRole("button", { name: "Add components" }));
        const alpha = await screen.findByRole("checkbox", { name: "Select alpha" });
        expect(alpha).toBeChecked();
        expect(screen.getByRole("checkbox", { name: "Select beta" })).toBeChecked();
        expect(screen.getByRole("checkbox", { name: "Select gamma" })).not.toBeChecked();

        const agent = screen.getByRole("checkbox", { name: "Select Helper" });
        expect(agent).toBeChecked();
        expect(agent).toBeDisabled();

        expect(await screen.findByText("6 of 10 selected")).toBeInTheDocument();
      });

      it("leaves without saving on Cancel", async () => {
        const user = userEvent.setup();
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1&step=sources";
        renderForm(<CreateServer />);

        await user.click(await screen.findByRole("button", { name: "Cancel" }));

        expect(mockNavigate).toHaveBeenCalledWith("/app/gateways");
        expect(mockUpdateVirtualServer).not.toHaveBeenCalled();
      });

      it("sends only the lists that changed from Add source, without details", async () => {
        const user = userEvent.setup();
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1&step=sources";
        renderForm(<CreateServer />);

        await user.click(await screen.findByRole("button", { name: "Add components" }));
        await user.click(await screen.findByRole("checkbox", { name: "Select alpha" }));
        const beta = screen.getByRole("checkbox", { name: "Select beta" });
        await user.click(beta);
        await user.click(beta);
        await user.click(screen.getByRole("button", { name: "Save changes" }));

        await waitFor(() => expect(mockUpdateAssociations).toHaveBeenCalledOnce());
        const [serverId, lists] = mockUpdateAssociations.mock.lastCall!;
        expect(serverId).toBe("vs-1");
        expect(lists).toEqual({
          tools: ["b-t1", "rest-1", "a2a-tool", "b-t2", "b-t3"],
          resources: [],
        });
        expect(mockUpdateVirtualServer).not.toHaveBeenCalled();
        expect(mockNavigate).toHaveBeenCalledWith("/app/gateways");
      });

      it("saves nothing from Add source when no list changed", async () => {
        const user = userEvent.setup();
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1&step=sources";
        renderForm(<CreateServer />);

        await screen.findByText("6 of 10 selected");
        await user.click(screen.getByRole("button", { name: "Save changes" }));

        await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/app/gateways"));
        expect(mockUpdateAssociations).not.toHaveBeenCalled();
        expect(mockUpdateVirtualServer).not.toHaveBeenCalled();
      });

      it("reports REST tool and agent load failures", async () => {
        server.use(
          http.get("*/tools", ({ request }) => {
            if (new URL(request.url).searchParams.get("gateway_id") !== "null") return;
            return HttpResponse.json({ detail: "boom" }, { status: 500 });
          }),
          http.get("*/v1/a2a", () => HttpResponse.json({ detail: "down" }, { status: 500 })),
        );
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1";
        renderForm(<CreateServer />);

        expect(await screen.findByText(/Could not load REST tools/)).toBeInTheDocument();
        expect(await screen.findByText(/Could not load agents/)).toBeInTheDocument();
      });

      it("resets source choices when history switches to another server", async () => {
        const user = userEvent.setup();
        server.use(
          http.get("*/v1/virtual-servers/vs-2", () =>
            HttpResponse.json({ ...editedServer, id: "vs-2", name: "Other server" }),
          ),
          http.get("*/v1/virtual-servers/vs-2/tools", () => HttpResponse.json([])),
          http.get("*/v1/virtual-servers/vs-2/resources", () => HttpResponse.json([])),
          http.get("*/v1/virtual-servers/vs-2/prompts", () => HttpResponse.json([])),
        );
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1";
        const { rerender } = renderForm(<CreateServer />);

        await user.click(await screen.findByRole("button", { name: "Add or remove components" }));
        await user.click(await screen.findByRole("checkbox", { name: "Select gamma" }));
        expect(screen.getByRole("checkbox", { name: "Select gamma" })).toBeChecked();

        routerMock.path = "/app/gateways/create-server?editServerId=vs-2";
        rerender(
          <AuthProvider>
            <CreateServer />
          </AuthProvider>,
        );

        expect(await screen.findByDisplayValue("Other server")).toBeInTheDocument();
        await user.click(await screen.findByRole("button", { name: "Add or remove components" }));
        expect(await screen.findByRole("checkbox", { name: "Select gamma" })).not.toBeChecked();
      });

      it("shows the selected count while the components section is collapsed", async () => {
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1";
        renderForm(<CreateServer />);

        await screen.findByRole("heading", { name: "Edit server" });
        expect(await screen.findByText("6 of 10 selected")).toBeInTheDocument();
        expect(screen.queryByRole("checkbox", { name: "Select alpha" })).not.toBeInTheDocument();
      });

      it("saves details and changed lists from one screen", async () => {
        const user = userEvent.setup();
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1";
        renderForm(<CreateServer />);

        await user.click(await screen.findByRole("button", { name: "Add or remove components" }));
        await user.click(await screen.findByRole("checkbox", { name: "Select alpha" }));
        const name = screen.getByRole("textbox", { name: /Name/ });
        await user.clear(name);
        await user.type(name, "Renamed");
        await user.click(screen.getByRole("button", { name: "Save changes" }));

        await waitFor(() => expect(mockUpdateVirtualServer).toHaveBeenCalledOnce());
        const details = mockUpdateVirtualServer.mock.lastCall![1];
        expect(details.name).toBe("Renamed");
        expect(details.associatedTools).toEqual(["b-t1", "rest-1", "a2a-tool"]);
        expect(details.associatedResources).toEqual([]);
        expect(details.associatedPrompts).toBeUndefined();
        expect(details.associatedA2aAgents).toBeUndefined();
      });

      it("saves details alone when no source changed", async () => {
        const user = userEvent.setup();
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1";
        renderForm(<CreateServer />);

        await screen.findByText("6 of 10 selected");
        await user.click(screen.getByRole("button", { name: "Save changes" }));

        await waitFor(() => expect(mockUpdateVirtualServer).toHaveBeenCalledOnce());
        const details = mockUpdateVirtualServer.mock.lastCall![1];
        expect(details.name).toBe("Research server");
        expect(details.associatedTools).toBeUndefined();
        expect(details.associatedResources).toBeUndefined();
        expect(details.associatedPrompts).toBeUndefined();
      });

      it("stays on the page when saving fails", async () => {
        const user = userEvent.setup();
        mockUpdateVirtualServer.mockRejectedValueOnce(new Error("Update failed"));
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1";
        renderForm(<CreateServer />);

        await screen.findByText("6 of 10 selected");
        await user.click(screen.getByRole("button", { name: "Save changes" }));

        expect(await screen.findByText("Update failed")).toBeInTheDocument();
        expect(mockNavigate).not.toHaveBeenCalledWith("/app/gateways");
      });

      it("checks a newly connected MCP server and keeps unsaved details", async () => {
        const user = userEvent.setup();
        componentMockState.mockMCPServerForm = true;
        routerMock.path = "/app/gateways/create-server?editServerId=vs-1";
        renderForm(<CreateServer />);

        await screen.findByText("6 of 10 selected");
        const name = screen.getByRole("textbox", { name: /Name/ });
        await user.clear(name);
        await user.type(name, "Renamed");

        server.use(
          http.get("*/v1/mcp-servers", () =>
            HttpResponse.json({
              gateways: [
                {
                  id: "gw-d",
                  name: "delta",
                  enabled: true,
                  reachable: true,
                  toolCount: 2,
                  resourceCount: 0,
                  promptCount: 0,
                },
              ],
            }),
          ),
          http.get("*/tools", ({ request }) => {
            const gatewayId = new URL(request.url).searchParams.get("gateway_id");
            return HttpResponse.json(gatewayId === "gw-d" ? [{ id: "d-t1" }, { id: "d-t2" }] : []);
          }),
        );
        await user.click(screen.getByRole("button", { name: "Connect new source" }));
        await user.click(screen.getByRole("button", { name: /MCP server/ }));
        await user.click(await screen.findByRole("button", { name: "Finish connecting" }));

        expect(await screen.findByText("MCP server: delta")).toBeInTheDocument();
        expect(await screen.findByText("3 of 3 selected")).toBeInTheDocument();
        expect(screen.getByRole("textbox", { name: /Name/ })).toHaveValue("Renamed");

        await user.click(screen.getByRole("button", { name: "Save changes" }));
        await waitFor(() => expect(mockUpdateVirtualServer).toHaveBeenCalledOnce());
        const details = mockUpdateVirtualServer.mock.lastCall![1];
        expect(details.name).toBe("Renamed");
        expect(details.associatedTools).toEqual(expect.arrayContaining(["d-t1", "d-t2"]));
      });
    });
  });
});
