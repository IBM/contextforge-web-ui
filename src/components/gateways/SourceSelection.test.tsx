import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Bot, Code2, Grid3x3, Wrench } from "lucide-react";
import { delay, http, HttpResponse } from "msw";
import { SourceSelection } from "@/components/gateways/SourceSelection";
import type { ActionCard } from "@/components/gateways/types";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/test-utils";

function change(
  selectedMCPServerIds: string[],
  namesById: Record<string, string>,
  selectedAgentIds: string[],
  selectedToolIds: string[],
  deselectedMCPServerIds: string[] = [],
) {
  return {
    selectedMCPServerIds,
    deselectedMCPServerIds,
    namesById,
    selectedAgentIds,
    selectedToolIds,
  };
}

const authState = vi.hoisted(() => ({
  hasPermission: vi.fn<(permission: string) => boolean>(() => true),
  permissionsLoading: false,
}));

vi.mock("@/auth/useAuth", () => ({
  useAuth: () => authState,
}));

const actionCards: ActionCard[] = [
  {
    icon: Wrench,
    title: "MCP server",
    description: "Register an MCP server",
    buttonText: "Connect",
    onAction: vi.fn(),
  },
];

function buildFourActionCards() {
  const mcpAction = vi.fn();
  const aiAction = vi.fn();
  const restAction = vi.fn();
  const grpcAction = vi.fn();
  const cards: ActionCard[] = [
    {
      icon: Wrench,
      title: "MCP server",
      description: "Register an MCP server",
      buttonText: "Connect",
      onAction: mcpAction,
    },
    {
      icon: Bot,
      title: "Agent",
      description: "Add an agent over A2A, OpenAI, or Anthropic protocols",
      buttonText: "Connect",
      onAction: aiAction,
    },
    {
      icon: Code2,
      title: "REST API",
      description: "Wrap a HTTP endpoint as a MCP tool",
      buttonText: "Connect",
      onAction: restAction,
      disabled: true,
      disabledReason: "Coming soon",
    },
    {
      icon: Grid3x3,
      title: "gRPC",
      description: "Translate a gRPC endpoint as a MCP tool.",
      buttonText: "Connect",
      onAction: grpcAction,
      disabled: true,
      disabledReason: "Coming soon",
    },
  ];
  return { cards, mcpAction, aiAction, restAction, grpcAction };
}

describe("SourceSelection", () => {
  beforeEach(() => {
    authState.hasPermission.mockReturnValue(true);
    authState.permissionsLoading = false;
    server.use(http.get("*/tools", () => HttpResponse.json([])));
  });

  it("loads selectable MCP servers on mount and hides sources already in the virtual server", async () => {
    const user = userEvent.setup();
    let gatewaysRequestCount = 0;
    server.use(
      http.get("*/v1/mcp-servers", () => {
        gatewaysRequestCount += 1;
        return HttpResponse.json({
          gateways: [
            {
              id: "already-attached",
              name: "already-attached",
              url: "http://localhost:9000",
              transport: "SSE",
              enabled: true,
              reachable: true,
              visibility: "public",
              tool_count: 2,
              resource_count: 1,
              prompt_count: 0,
              created_at: "2024-01-01T00:00:00Z",
              updated_at: "2024-01-01T00:00:00Z",
            },
            {
              id: "github-notify",
              name: "github-notify",
              url: "http://localhost:9001",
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
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        associatedMCPServerIds={["already-attached"]}
        actions={{
          onBack: vi.fn(),
          onSubmit: vi.fn(),
        }}
      />,
    );

    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );

    expect(await screen.findByText("github-notify")).toBeInTheDocument();
    expect(screen.queryByText("already-attached")).not.toBeInTheDocument();
    expect(gatewaysRequestCount).toBe(1);

    const githubCheckbox = screen.getByRole("checkbox", { name: "Select github-notify" });
    expect(githubCheckbox).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Skip for now" })).toBeInTheDocument();

    await user.click(githubCheckbox);

    expect(githubCheckbox).toBeChecked();
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();

    await user.click(githubCheckbox);

    expect(githubCheckbox).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Skip for now" })).toBeInTheDocument();
  });

  it("hides the source panel when there is nothing to add", async () => {
    let gatewaysRequested = false;
    server.use(
      http.get("*/v1/mcp-servers", () => {
        gatewaysRequested = true;
        return HttpResponse.json({ gateways: [] });
      }),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        actions={{
          onBack: vi.fn(),
          onSubmit: vi.fn(),
        }}
      />,
    );

    expect(await screen.findByText("Loading sources...")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Loading sources...")).not.toBeInTheDocument());
    expect(gatewaysRequested).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Add tools, resources, prompts, or agents" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Skip for now" })).toBeInTheDocument();
  });

  it("shows an alert when MCP server loading fails", async () => {
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({ detail: "Gateway list failed" }, { status: 500 }),
      ),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        actions={{
          onBack: vi.fn(),
          onSubmit: vi.fn(),
        }}
      />,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("HTTP 500");
  });

  it("does not load MCP servers without gateways.read", async () => {
    const gatewaysRequest = vi.fn();
    const oauthStatusRequest = vi.fn();
    authState.hasPermission.mockReturnValue(false);
    server.use(
      http.get("*/v1/mcp-servers", () => {
        gatewaysRequest();
        return HttpResponse.json({ gateways: [] });
      }),
      http.get("*/api/oauth/status", () => {
        oauthStatusRequest();
        return HttpResponse.json({});
      }),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Add tools, resources, prompts, or agents" }),
    ).not.toBeInTheDocument();
    expect(gatewaysRequest).not.toHaveBeenCalled();
    expect(oauthStatusRequest).not.toHaveBeenCalled();
  });

  it("keeps OAuth sources selectable and retries unavailable caller status", async () => {
    const user = userEvent.setup();
    let statusRequests = 0;
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({
          gateways: [
            {
              id: "oauth-source",
              name: "OAuth source",
              url: "https://source.example/mcp",
              transport: "SSE",
              enabled: true,
              reachable: true,
              visibility: "public",
              authType: "oauth",
              tool_count: 1,
              resource_count: 0,
              prompt_count: 0,
            },
          ],
        }),
      ),
      http.get("*/api/oauth/status", () => {
        statusRequests += 1;
        if (statusRequests === 1) {
          return HttpResponse.json({ detail: "temporary failure" }, { status: 500 });
        }
        return HttpResponse.json({
          "oauth-source": {
            oauth_enabled: true,
            grant_type: "authorization_code",
            user_token_status: { status: "missing", authorized: false },
          },
        });
      }),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );

    const checkbox = await screen.findByRole("checkbox", { name: "Select OAuth source" });
    expect(checkbox).toBeEnabled();
    expect(
      await screen.findByRole("button", {
        name: "Check status for OAuth source",
      }),
    ).toBeInTheDocument();

    await user.click(checkbox);
    expect(checkbox).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Check status for OAuth source" }));

    await user.click(
      await screen.findByRole("button", {
        name: "OAuth source status: Authorization required. Show details",
      }),
    );
    expect(
      await screen.findByText(
        "Authorize from Server catalog or MCP Servers. Your wizard selections will be preserved.",
      ),
    ).toBeInTheDocument();
    expect(checkbox).toBeChecked();
  });

  const connectButton = (title: string) =>
    within(screen.getByTestId(`action-card-${title}`)).getByRole("button", { name: "Connect" });

  it("shows the connect button on the initially selected card and keeps the others focusable", () => {
    const { cards } = buildFourActionCards();

    renderWithProviders(<SourceSelection actionCards={cards} />);

    expect(connectButton("MCP server")).not.toHaveClass("opacity-0");
    expect(connectButton("Agent")).toHaveClass("opacity-0");
  });

  it("moves the connect button when a different enabled card is selected", async () => {
    const user = userEvent.setup();
    const { cards, aiAction } = buildFourActionCards();

    renderWithProviders(<SourceSelection actionCards={cards} />);

    await user.click(screen.getByTestId("action-card-Agent"));
    expect(connectButton("Agent")).not.toHaveClass("opacity-0");
    expect(connectButton("MCP server")).toHaveClass("opacity-0");

    await user.click(connectButton("Agent"));
    expect(aiAction).toHaveBeenCalledTimes(1);
  });

  it("reaches every enabled card's connect button from the keyboard", async () => {
    const user = userEvent.setup();
    const { cards, aiAction } = buildFourActionCards();

    renderWithProviders(<SourceSelection actionCards={cards} />);

    await user.tab();
    expect(connectButton("MCP server")).toHaveFocus();
    await user.tab();
    expect(connectButton("Agent")).toHaveFocus();
    expect(connectButton("Agent")).not.toHaveClass("opacity-0");

    await user.keyboard("{Enter}");
    expect(aiAction).toHaveBeenCalledTimes(1);
  });

  it("selects the first enabled card when the selected one becomes disabled", () => {
    const { cards } = buildFourActionCards();
    const { rerender } = renderWithProviders(<SourceSelection actionCards={cards} />);

    rerender(
      <SourceSelection
        actionCards={cards.map((card) =>
          card.title === "MCP server" ? { ...card, disabled: true } : card,
        )}
      />,
    );

    expect(
      within(screen.getByTestId("action-card-MCP server")).queryByRole("button"),
    ).not.toBeInTheDocument();
    expect(connectButton("Agent")).not.toHaveClass("opacity-0");
  });

  it("keeps disabled cards non-interactive and free of a connect button", async () => {
    const user = userEvent.setup();
    const { cards, restAction, grpcAction } = buildFourActionCards();

    renderWithProviders(<SourceSelection actionCards={cards} />);

    const restCard = screen.getByTestId("action-card-REST API");
    const grpcCard = screen.getByTestId("action-card-gRPC");

    expect(restCard).toHaveAttribute("aria-disabled", "true");
    expect(grpcCard).toHaveAttribute("aria-disabled", "true");
    expect(restCard).toHaveAccessibleName(/Coming soon/i);
    expect(grpcCard).toHaveAccessibleName(/Coming soon/i);
    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();

    await user.click(restCard);
    await user.click(grpcCard);

    expect(restAction).not.toHaveBeenCalled();
    expect(grpcAction).not.toHaveBeenCalled();
    expect(within(restCard).queryByRole("button")).not.toBeInTheDocument();
    expect(within(grpcCard).queryByRole("button")).not.toBeInTheDocument();
  });
  it("keeps every source selectable and explains its state", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({
          gateways: [
            {
              id: "s-off",
              name: "offline-src",
              enabled: true,
              reachable: false,
              lastSeen: "2026-01-01T00:00:00Z",
              visibility: "public",
              tool_count: 4,
            },
            {
              id: "s-draft",
              name: "draft-src",
              enabled: false,
              reachable: false,
              visibility: "public",
              tool_count: 0,
            },
          ],
        }),
      ),
      http.get("*/oauth/status", () => HttpResponse.json({})),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );

    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );

    expect(await screen.findByText("offline-src")).toBeInTheDocument();
    expect(screen.getByText("Offline")).toBeInTheDocument();
    expect(screen.getByText("Inactive")).toBeInTheDocument();

    // An unavailable source stays selectable: its components remain in the catalog.
    for (const name of ["Select offline-src", "Select draft-src"]) {
      expect(screen.getByRole("checkbox", { name })).toBeEnabled();
    }
  });

  it("keeps a source with nothing to add selectable and submittable", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({
          gateways: [
            {
              id: "s-full",
              name: "full-src",
              enabled: true,
              reachable: true,
              visibility: "public",
              tool_count: 3,
            },
            {
              id: "s-empty",
              name: "empty-src",
              enabled: true,
              reachable: true,
              visibility: "public",
              tool_count: 0,
              resource_count: 0,
              prompt_count: 0,
            },
          ],
        }),
      ),
      http.get("*/oauth/status", () => HttpResponse.json({})),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );

    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );
    await screen.findByText("full-src");

    await user.click(screen.getByRole("checkbox", { name: "Select full-src" }));
    await user.click(screen.getByRole("checkbox", { name: "Select empty-src" }));

    expect(screen.queryByText(/no components to add yet/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("reports the selected source names to the caller", async () => {
    const user = userEvent.setup();
    const onSelectSources = vi.fn();
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({
          gateways: [
            {
              id: "s-1",
              name: "alpha",
              enabled: true,
              reachable: true,
              visibility: "public",
              tool_count: 1,
            },
          ],
        }),
      ),
      http.get("*/oauth/status", () => HttpResponse.json({})),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        onSelectSources={onSelectSources}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );

    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );
    await screen.findByText("alpha");
    await user.click(screen.getByRole("checkbox", { name: "Select alpha" }));

    expect(onSelectSources).toHaveBeenCalledWith(change(["s-1"], { "s-1": "alpha" }, [], []));

    await user.click(screen.getByText("alpha"));
    expect(screen.getByRole("checkbox", { name: "Select alpha" })).not.toBeChecked();
    expect(onSelectSources).toHaveBeenLastCalledWith(change([], {}, [], []));
  });

  it("keeps the name of a selected source that has dropped out of the list", async () => {
    const user = userEvent.setup();
    const onSelectSources = vi.fn();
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
    );

    const { rerender } = renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        onSelectSources={onSelectSources}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );

    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );
    await screen.findByText("beta");
    await user.click(screen.getByRole("checkbox", { name: "Select beta" }));

    // beta leaves the available list while it is still selected.
    rerender(
      <SourceSelection
        actionCards={actionCards}
        associatedMCPServerIds={["s-2"]}
        onSelectSources={onSelectSources}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );
    expect(screen.queryByText("beta")).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Select alpha" }));

    expect(onSelectSources).toHaveBeenLastCalledWith(
      change(["s-2", "s-1"], { "s-1": "alpha", "s-2": "beta" }, [], []),
    );
  });

  it("restores the selection the parent kept across a Back navigation", async () => {
    const user = userEvent.setup();
    const onSelectSources = vi.fn();
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({
          gateways: [{ id: "s-1", name: "alpha", enabled: true, reachable: true, tool_count: 1 }],
        }),
      ),
      http.get("*/v1/a2a", () =>
        HttpResponse.json([
          {
            id: "a-1",
            name: "router agent",
            endpointUrl: "https://router.example.com",
            enabled: true,
            reachable: true,
            visibility: "public",
          },
        ]),
      ),
      http.get("*/oauth/status", () => HttpResponse.json({})),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        initialSelectedMCPServerIds={["s-1"]}
        initialSelectedAgentIds={["a-1"]}
        initialSelectedNames={{ "s-1": "alpha" }}
        onSelectSources={onSelectSources}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );

    expect(await screen.findByRole("checkbox", { name: "Select alpha" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select router agent" })).toBeChecked();

    await user.click(screen.getByRole("checkbox", { name: "Select router agent" }));
    expect(onSelectSources).toHaveBeenLastCalledWith(change(["s-1"], { "s-1": "alpha" }, [], []));
  });

  it("lists unassociated agents beside MCP servers and reports the selected agent ids", async () => {
    const user = userEvent.setup();
    const onSelectSources = vi.fn();
    server.use(
      http.get("*/v1/mcp-servers", () => HttpResponse.json({ gateways: [] })),
      http.get("*/v1/a2a", () =>
        HttpResponse.json([
          {
            id: "a-1",
            name: "router agent",
            endpointUrl: "https://router.example.com",
            enabled: true,
            reachable: true,
            visibility: "public",
            skills: [{ id: "s1" }, { id: "s2" }, { id: "s3" }],
            toolId: "tool-1",
          },
          {
            id: "a-2",
            name: "already added",
            endpointUrl: "https://added.example.com",
            enabled: true,
            reachable: true,
            visibility: "public",
          },
        ]),
      ),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        associatedA2aAgents={["a-2"]}
        onSelectSources={onSelectSources}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );

    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );

    expect(await screen.findByText("router agent")).toBeInTheDocument();
    expect(screen.getByText("3 skills")).toBeInTheDocument();
    // Only an agent that registration derived a tool for is counted as exposing one.
    expect(screen.getByText("1 tool")).toBeInTheDocument();
    expect(screen.queryByText("already added")).not.toBeInTheDocument();
    expect(screen.queryByText("No MCP servers or agents found.")).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Select router agent" }));

    expect(onSelectSources).toHaveBeenLastCalledWith(change([], {}, ["a-1"], []));
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
  });

  it("gives agents the same status icons and labels as MCP servers", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/v1/mcp-servers", () => HttpResponse.json({ gateways: [] })),
      http.get("*/v1/a2a", () =>
        HttpResponse.json([
          {
            id: "a-active",
            name: "reachable agent",
            endpointUrl: "https://a.example.com",
            enabled: true,
            reachable: true,
            visibility: "public",
          },
          {
            id: "a-offline",
            name: "seen before agent",
            endpointUrl: "https://b.example.com",
            enabled: true,
            reachable: false,
            lastInteraction: "2026-01-01T00:00:00Z",
            visibility: "public",
          },
          {
            id: "a-new",
            name: "never observed agent",
            endpointUrl: "https://c.example.com",
            enabled: true,
            reachable: false,
            lastInteraction: null,
            visibility: "public",
          },
          {
            id: "a-disabled",
            name: "disabled agent",
            endpointUrl: "https://d.example.com",
            enabled: false,
            reachable: false,
            visibility: "public",
          },
        ]),
      ),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );

    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );

    expect(await screen.findByText("reachable agent")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Offline")).toBeInTheDocument();
    // Nothing probes an agent on a schedule, so one never observed reads inactive
    // rather than the "Connecting" an unseen MCP server would show.
    expect(screen.getAllByText("Inactive")).toHaveLength(2);
    expect(screen.queryByText("Connecting")).not.toBeInTheDocument();
  });

  it("keeps MCP servers selectable when the agent list fails to load", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({
          gateways: [
            { id: "s-1", name: "alpha", enabled: true, reachable: true, visibility: "public" },
          ],
        }),
      ),
      http.get("*/v1/a2a", () => HttpResponse.json({ detail: "boom" }, { status: 500 })),
      http.get("*/oauth/status", () => HttpResponse.json({})),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );

    await user.click(
      await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      }),
    );

    expect(await screen.findByText("alpha")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(/Could not load agents/)).toBeInTheDocument();
  });

  it("groups REST tools by host and selects a whole group or single tools", async () => {
    const user = userEvent.setup();
    const onSelectSources = vi.fn();
    server.use(
      http.get("*/v1/mcp-servers", () => HttpResponse.json({ gateways: [] })),
      http.get("*/v1/a2a", () => HttpResponse.json([])),
      http.get("*/tools", ({ request }) =>
        new URL(request.url).searchParams.get("gateway_id") === "null"
          ? HttpResponse.json([
              {
                id: "t-1",
                name: "list_issues",
                integrationType: "REST",
                requestType: "GET",
                url: "https://api.github.com/repos/{owner}/{repo}/issues",
                description: "List issues for a repository",
              },
              {
                id: "t-2",
                name: "create_issue",
                integrationType: "REST",
                requestType: "POST",
                url: "https://api.github.com/repos/{owner}/{repo}/issues",
              },
              {
                id: "t-3",
                name: "random_joke",
                integrationType: "REST",
                requestType: "GET",
                url: "https://official-joke-api.appspot.com/random_joke",
              },
              { id: "a-tool", name: "agent_tool", integrationType: "A2A" },
            ])
          : undefined,
      ),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        onSelectSources={onSelectSources}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );

    await user.click(
      await screen.findByRole("button", { name: "Add tools, resources, prompts, or agents" }),
    );

    const githubGroup = screen.getByRole("checkbox", { name: "Select api.github.com" });
    expect(
      screen.getByRole("checkbox", { name: "Select official-joke-api.appspot.com" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("agent_tool")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /2 tools api\.github\.com/ }));
    const tools = screen.getByRole("group", { name: "api.github.com" });
    expect(
      within(tools).getAllByText(
        (_, element) =>
          element?.classList.contains("font-mono") === true &&
          element.textContent === "/repos/{owner}/{repo}/issues",
      ),
    ).toHaveLength(2);
    expect(within(tools).getByText("POST")).toBeInTheDocument();
    expect(within(tools).getByText("List issues for a repository")).toBeInTheDocument();

    await user.click(within(tools).getByRole("checkbox", { name: "Select list_issues" }));
    expect(githubGroup).toHaveAttribute("data-state", "indeterminate");
    expect(onSelectSources).toHaveBeenLastCalledWith(change([], {}, [], ["t-1"]));
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();

    await user.click(githubGroup);
    expect(githubGroup).toBeChecked();
    expect(onSelectSources).toHaveBeenLastCalledWith(change([], {}, [], ["t-1", "t-2"]));

    await user.click(githubGroup);
    expect(githubGroup).not.toBeChecked();
    expect(onSelectSources).toHaveBeenLastCalledWith(change([], {}, [], []));

    await user.click(within(tools).getByText("create_issue"));
    expect(onSelectSources).toHaveBeenLastCalledWith(change([], {}, [], ["t-2"]));

    await user.click(screen.getByText("api.github.com", { selector: "label *" }));
    expect(githubGroup).toBeChecked();
  });

  describe("selected component count", () => {
    function useCountSources({ pendingAgents = false } = {}) {
      server.use(
        http.get("*/v1/mcp-servers", () =>
          HttpResponse.json({
            gateways: [
              {
                id: "s-1",
                name: "alpha",
                enabled: true,
                reachable: true,
                visibility: "public",
                tool_count: 5,
                resource_count: 2,
                prompt_count: 1,
              },
            ],
          }),
        ),
        http.get("*/v1/a2a", async () => {
          if (pendingAgents) await delay("infinite");
          return HttpResponse.json([
            {
              id: "a-1",
              name: "router agent",
              enabled: true,
              reachable: true,
              visibility: "public",
            },
          ]);
        }),
        http.get("*/oauth/status", () => HttpResponse.json({})),
        http.get("*/tools", ({ request }) =>
          new URL(request.url).searchParams.get("gateway_id") === "null"
            ? HttpResponse.json([
                {
                  id: "t-1",
                  name: "list_issues",
                  integrationType: "REST",
                  url: "https://api.github.com/repos/{owner}/{repo}/issues",
                },
                {
                  id: "t-2",
                  name: "create_issue",
                  integrationType: "REST",
                  url: "https://api.github.com/repos/{owner}/{repo}/issues",
                },
                {
                  id: "t-3",
                  name: "random_joke",
                  integrationType: "REST",
                  url: "https://official-joke-api.appspot.com/random_joke",
                },
              ])
            : undefined,
        ),
      );
    }

    it("counts each tool, resource, prompt, agent and REST tool once something is selected", async () => {
      const user = userEvent.setup();
      useCountSources();

      renderWithProviders(
        <SourceSelection
          actionCards={actionCards}
          actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
        />,
      );

      const panelToggle = await screen.findByRole("button", {
        name: "Add tools, resources, prompts, or agents",
      });
      await user.click(panelToggle);
      await screen.findByText("router agent");
      expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();

      await user.click(screen.getByRole("checkbox", { name: "Select alpha" }));
      expect(screen.getByText("8 of 12 selected")).toBeInTheDocument();

      await user.click(screen.getByRole("checkbox", { name: "Select router agent" }));
      expect(screen.getByText("9 of 12 selected")).toBeInTheDocument();

      await user.click(screen.getByRole("checkbox", { name: "Select api.github.com" }));
      expect(screen.getByText("11 of 12 selected")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /1 tool official-joke-api/ }));
      await user.click(screen.getByRole("checkbox", { name: "Select random_joke" }));
      expect(screen.getByText("12 of 12 selected")).toBeInTheDocument();

      await user.click(panelToggle);
      expect(panelToggle).toHaveAttribute("aria-expanded", "false");
      expect(screen.getByText("12 of 12 selected")).toBeInTheDocument();

      await user.click(panelToggle);
      for (const name of [
        "alpha",
        "router agent",
        "api.github.com",
        "official-joke-api.appspot.com",
      ]) {
        await user.click(screen.getByRole("checkbox", { name: `Select ${name}` }));
      }
      expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
    });

    it("leaves out the count while sources are loading", async () => {
      useCountSources({ pendingAgents: true });

      renderWithProviders(
        <SourceSelection
          actionCards={actionCards}
          initialSelectedMCPServerIds={["s-1"]}
          initialSelectedNames={{ "s-1": "alpha" }}
          actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
        />,
      );

      await screen.findByRole("button", { name: "Add tools, resources, prompts, or agents" });
      expect(screen.getByText("Loading sources...")).toBeInTheDocument();
      expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
    });

    it("does not count a selection that is no longer listed", async () => {
      useCountSources();

      renderWithProviders(
        <SourceSelection
          actionCards={actionCards}
          initialSelectedMCPServerIds={["gone"]}
          initialSelectedNames={{ gone: "removed server" }}
          actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
        />,
      );

      await screen.findByRole("button", { name: "Add tools, resources, prompts, or agents" });
      await waitFor(() => expect(screen.queryByText("Loading sources...")).not.toBeInTheDocument());
      expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
    });
  });

  it("shows loaded sources while another source request is pending", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({
          gateways: [
            { id: "s-1", name: "alpha", enabled: true, reachable: true, visibility: "public" },
          ],
        }),
      ),
      http.get("*/v1/a2a", async () => {
        await delay("infinite");
        return HttpResponse.json([]);
      }),
      http.get("*/oauth/status", () => HttpResponse.json({})),
    );

    renderWithProviders(
      <SourceSelection
        actionCards={actionCards}
        actions={{ onBack: vi.fn(), onSubmit: vi.fn() }}
      />,
    );

    await user.click(
      await screen.findByRole("button", { name: "Add tools, resources, prompts, or agents" }),
    );

    expect(await screen.findByText("alpha")).toBeInTheDocument();
    expect(screen.getByText("Loading sources...")).toBeInTheDocument();
  });

  it("drops the selected card's emphasis while the source panel is open", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/v1/mcp-servers", () =>
        HttpResponse.json({
          gateways: [
            { id: "s-1", name: "alpha", enabled: true, reachable: true, visibility: "public" },
          ],
        }),
      ),
      http.get("*/oauth/status", () => HttpResponse.json({})),
    );
    const { cards } = buildFourActionCards();

    renderWithProviders(
      <SourceSelection actionCards={cards} actions={{ onBack: vi.fn(), onSubmit: vi.fn() }} />,
    );

    const mcpCard = screen.getByTestId("action-card-MCP server");
    expect(mcpCard).toHaveClass("border-selection");
    expect(connectButton("MCP server")).not.toHaveClass("opacity-0");

    await user.click(
      await screen.findByRole("button", { name: "Add tools, resources, prompts, or agents" }),
    );

    expect(mcpCard).toHaveClass("border-border");
    expect(mcpCard).not.toHaveClass("border-selection");
    expect(connectButton("MCP server")).toHaveClass("opacity-0");

    await user.hover(mcpCard);
    expect(connectButton("MCP server")).not.toHaveClass("opacity-0");
  });
});
