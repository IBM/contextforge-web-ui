import { describe, it, expect, vi, beforeEach, beforeAll, afterAll, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { ExposeComponentsForm } from "./ExposeComponentsForm";
import { RouterProvider } from "@/router";
import { I18nProvider } from "@/i18n";
import * as virtualServersApi from "@/api/virtualServers";

// Mock data - must match the API response format with id fields
const mockTools = [
  { id: "tool1", name: "tool1", displayName: "First tool" },
  { id: "tool2", name: "tool2", displayName: "Second tool" },
  { id: "tool3", name: "tool3", displayName: "Third tool" },
];

const mockResources = [
  { id: "resource1", name: "resource1", displayName: "First resource" },
  { id: "resource2", name: "resource2", displayName: "Second resource" },
];

const mockPrompts = [
  { id: "prompt1", name: "prompt1", displayName: "First prompt" },
  { id: "prompt2", name: "prompt2", displayName: "Second prompt" },
  { id: "prompt3", name: "prompt3", displayName: "Third prompt" },
];

// MSW server setup
const server = setupServer(
  http.get("/api/tools", ({ request }) => {
    const url = new URL(request.url);
    const gatewayId = url.searchParams.get("gateway_id");
    if (gatewayId === "test-gateway-123") {
      return HttpResponse.json(mockTools);
    }
    return HttpResponse.json([]);
  }),
  http.get("/api/resources", ({ request }) => {
    const url = new URL(request.url);
    const gatewayId = url.searchParams.get("gateway_id");
    if (gatewayId === "test-gateway-123") {
      return HttpResponse.json(mockResources);
    }
    return HttpResponse.json([]);
  }),
  http.get("/api/prompts", ({ request }) => {
    const url = new URL(request.url);
    const gatewayId = url.searchParams.get("gateway_id");
    if (gatewayId === "test-gateway-123") {
      return HttpResponse.json(mockPrompts);
    }
    return HttpResponse.json([]);
  }),
  http.post("/api/v1/virtual-servers", () => {
    return HttpResponse.json({ id: "virtual-server-456" });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "warn" }));
afterAll(() => server.close());
afterEach(() => server.resetHandlers());

describe("ExposeComponentsForm", () => {
  const defaultProps = {
    gatewayId: "test-gateway-123",
    gatewayName: "Test Gateway",
  };

  const renderWithProviders = (ui: React.ReactElement) => {
    return render(
      <I18nProvider>
        <RouterProvider>{ui}</RouterProvider>
      </I18nProvider>,
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    window.history.pushState({}, "", "/app/gateways");
  });

  describe("Rendering", () => {
    it("should render the form with title and description", async () => {
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText("Expose MCP tools, resources, and prompts")).toBeInTheDocument();
      });

      expect(
        screen.getByText(/ContextForge will create an endpoint that exposes selected components/i),
      ).toBeInTheDocument();
    });

    it("navigates to Virtual Servers from the intro link", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await user.click(await screen.findByRole("button", { name: "virtual server" }));

      expect(window.location.pathname).toBe("/app/gateways");
    });

    it("explains inbound OAuth in a popover", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await user.click(await screen.findByRole("button", { name: "OAuth information" }));

      expect(await screen.findByText(/Inbound clients are the AI clients/i)).toBeVisible();
    });

    it("should render action buttons", async () => {
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /skip/i })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /expose components/i })).toBeInTheDocument();
      });
    });

    it("should show loading state while fetching data", () => {
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      // Loading component uses aria-label instead of text
      expect(screen.getByRole("status", { name: /loading/i })).toBeInTheDocument();
    });

    it("should render component sections after loading", async () => {
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText("3 tools")).toBeInTheDocument();
        expect(screen.getByText("2 resources")).toBeInTheDocument();
        expect(screen.getByText("3 prompts")).toBeInTheDocument();
      });
    });
  });

  describe("OAuth Toggle", () => {
    it("should render OAuth toggle switch", async () => {
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText("Require OAuth for inbound clients")).toBeInTheDocument();
      });

      const toggle = screen.getByRole("switch");
      expect(toggle).toBeInTheDocument();
      expect(toggle).not.toBeChecked();
    });

    it("should toggle OAuth switch when clicked", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByRole("switch")).toBeInTheDocument();
      });

      const toggle = screen.getByRole("switch");
      await user.click(toggle);

      expect(toggle).toBeChecked();
    });
  });

  describe("Component Selection", () => {
    it("should allow selecting tools", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await screen.findByText("3 tools");
      const first = await screen.findByRole("checkbox", { name: /select first tool/i });
      const selectAll = screen.getByRole("checkbox", { name: /select all/i });
      expect(first).toBeChecked();
      expect(selectAll).toBeChecked();

      await user.click(first);
      expect(first).not.toBeChecked();
      expect(selectAll).toHaveAttribute("data-state", "indeterminate");

      await user.click(selectAll);
      expect(first).toBeChecked();

      await user.click(selectAll);
      expect(first).not.toBeChecked();

      await user.click(screen.getByText("First tool", { selector: "label" }));
      expect(first).toBeChecked();

      await user.click(screen.getByText("tool1", { selector: "label" }));
      expect(first).not.toBeChecked();
    });
    it("should allow selecting resources", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await screen.findByText("2 resources");
      await user.click(screen.getByRole("button", { name: /2 resources/i }));

      const first = await screen.findByRole("checkbox", { name: /select first resource/i });
      const selectAll = screen.getByRole("checkbox", { name: /select all/i });
      expect(first).toBeChecked();
      expect(selectAll).toBeChecked();

      await user.click(first);
      expect(first).not.toBeChecked();
      expect(selectAll).toHaveAttribute("data-state", "indeterminate");

      await user.click(selectAll);
      expect(first).toBeChecked();

      await user.click(selectAll);
      expect(first).not.toBeChecked();
    });
    it("should allow selecting prompts", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await screen.findByText("3 prompts");
      await user.click(screen.getByRole("button", { name: /3 prompts/i }));

      const first = await screen.findByRole("checkbox", { name: /select first prompt/i });
      const selectAll = screen.getByRole("checkbox", { name: /select all/i });
      expect(first).toBeChecked();
      expect(selectAll).toBeChecked();

      await user.click(first);
      expect(first).not.toBeChecked();
      expect(selectAll).toHaveAttribute("data-state", "indeterminate");

      await user.click(selectAll);
      expect(first).toBeChecked();

      await user.click(selectAll);
      expect(first).not.toBeChecked();
    });
    it("should start with every component selected", async () => {
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      expect(await screen.findByRole("checkbox", { name: /select first tool/i })).toBeChecked();
      expect(screen.getByRole("checkbox", { name: /select second tool/i })).toBeChecked();
      expect(screen.getByRole("checkbox", { name: /select third tool/i })).toBeChecked();
    });
  });

  describe("Form Submission", () => {
    it("should use provided visibility when creating virtual server", async () => {
      const spy = vi
        .spyOn(virtualServersApi, "createVirtualServer")
        .mockResolvedValue({ id: "virtual-server-456" } as never);

      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} visibility="private" />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /expose components/i })).toBeInTheDocument();
      });

      await user.click(screen.getByRole("button", { name: /expose components/i }));

      await waitFor(() => {
        expect(spy).toHaveBeenCalledWith(expect.objectContaining({ visibility: "private" }));
      });

      spy.mockRestore();
    });

    it("should default to public visibility when none is provided", async () => {
      const spy = vi
        .spyOn(virtualServersApi, "createVirtualServer")
        .mockResolvedValue({ id: "virtual-server-456" } as never);

      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /expose components/i })).toBeInTheDocument();
      });

      await user.click(screen.getByRole("button", { name: /expose components/i }));

      await waitFor(() => {
        expect(spy).toHaveBeenCalledWith(expect.objectContaining({ visibility: "public" }));
      });

      spy.mockRestore();
    });

    it("should create virtual server with selected components", async () => {
      const spy = vi
        .spyOn(virtualServersApi, "createVirtualServer")
        .mockResolvedValue({ id: "virtual-server-456" } as never);
      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await user.click(await screen.findByRole("checkbox", { name: /select first tool/i }));
      await user.click(screen.getByRole("button", { name: /expose components/i }));

      await waitFor(() => {
        expect(spy).toHaveBeenCalledWith(
          expect.objectContaining({
            associatedTools: ["tool2", "tool3"],
            associatedResources: ["resource1", "resource2"],
            associatedPrompts: ["prompt1", "prompt2", "prompt3"],
          }),
        );
      });
      expect(window.location.pathname).toBe("/app/gateways");
      spy.mockRestore();
    });
    it("should create virtual server with OAuth enabled", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByRole("switch")).toBeInTheDocument();
      });

      // Enable OAuth
      const toggle = screen.getByRole("switch");
      await user.click(toggle);

      // Submit form
      const exposeButton = screen.getByRole("button", { name: /expose components/i });
      await user.click(exposeButton);

      await waitFor(() => {
        expect(window.location.pathname).toBe("/app/gateways");
      });
    });

    it("should disable submit button while creating", async () => {
      // Delay the server response to test the loading state
      server.use(
        http.post("/api/v1/virtual-servers", async () => {
          await new Promise((resolve) => setTimeout(resolve, 100));
          return HttpResponse.json({ id: "virtual-server-456" });
        }),
      );

      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /expose components/i })).toBeInTheDocument();
      });

      const exposeButton = screen.getByRole("button", { name: /expose components/i });
      await user.click(exposeButton);

      // Button should be disabled during creation
      await waitFor(() => {
        expect(exposeButton).toBeDisabled();
      });
    });

    it("should show error message on creation failure", async () => {
      server.use(
        http.post("/api/v1/virtual-servers", () => {
          return HttpResponse.json({ error: "Failed to create server" }, { status: 500 });
        }),
      );

      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /expose components/i })).toBeInTheDocument();
      });

      const exposeButton = screen.getByRole("button", { name: /expose components/i });
      await user.click(exposeButton);

      // Error message should appear
      await waitFor(() => {
        expect(screen.getByRole("alert")).toBeInTheDocument();
      });
    });
  });

  describe("Skip Action", () => {
    it("should navigate to gateways page when skip is clicked", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /skip/i })).toBeInTheDocument();
      });

      const skipButton = screen.getByRole("button", { name: /skip/i });
      await user.click(skipButton);

      expect(window.location.pathname).toBe("/app/gateways");
    });

    it("should skip without confirmation dialog when components are selected", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText("3 tools")).toBeInTheDocument();
      });

      // Wait for tools table to be visible (tools section is expanded by default)
      await waitFor(() => {
        const displayNames = screen.queryAllByText("First tool");
        expect(displayNames.length).toBeGreaterThan(0);
      });

      // Change the selection
      const tool1Checkbox = screen.getByRole("checkbox", { name: /select first tool/i });
      await user.click(tool1Checkbox);
      expect(tool1Checkbox).not.toBeChecked();

      // Click skip button
      const skipButton = screen.getByRole("button", { name: /skip/i });
      await user.click(skipButton);

      // Should navigate immediately without showing any confirmation dialog
      expect(window.location.pathname).toBe("/app/gateways");

      // Verify no confirmation dialog appeared (no dialog role elements)
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

      // Verify no confirmation text appeared
      expect(screen.queryByText(/are you sure/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/discard/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/lose.*changes/i)).not.toBeInTheDocument();
    });
  });

  describe("Empty State", () => {
    it("hides a section with nothing in it and opens the first one that has items", async () => {
      server.use(http.get("/api/tools", () => HttpResponse.json([])));

      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      expect(await screen.findByText("First resource")).toBeInTheDocument();
      expect(screen.queryByText("0 tools")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /2 resources/i })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      expect(screen.getByRole("button", { name: /3 prompts/i })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
    });

    it("shows the empty state with a single Continue that creates an empty virtual server", async () => {
      server.use(
        http.get("/api/tools", () => HttpResponse.json([])),
        http.get("/api/resources", () => HttpResponse.json([])),
        http.get("/api/prompts", () => HttpResponse.json([])),
      );
      const spy = vi
        .spyOn(virtualServersApi, "createVirtualServer")
        .mockResolvedValue({ id: "virtual-server-456" } as never);
      const user = userEvent.setup();

      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      expect(await screen.findByText(/No components were detected/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /skip/i })).not.toBeInTheDocument();
      expect(screen.getByRole("switch")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Continue" }));

      await waitFor(() => {
        expect(spy).toHaveBeenCalledWith(
          expect.objectContaining({
            associatedTools: [],
            associatedResources: [],
            associatedPrompts: [],
          }),
        );
      });
      spy.mockRestore();
    });

    it("keeps a failed section instead of showing the empty state", async () => {
      server.use(
        http.get("/api/tools", () => new HttpResponse(null, { status: 500 })),
        http.get("/api/resources", () => HttpResponse.json([])),
        http.get("/api/prompts", () => HttpResponse.json([])),
      );

      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      expect(await screen.findByRole("alert")).toHaveTextContent("Failed to load tools");
      expect(screen.queryByText(/No components were detected/)).not.toBeInTheDocument();
    });
  });

  describe("Failed list loads", () => {
    it("should distinguish a failed load from a successful empty list", async () => {
      server.use(http.get("/api/tools", () => new HttpResponse(null, { status: 500 })));

      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Failed to load tools");
      expect(screen.queryByText("0 tools")).not.toBeInTheDocument();
      // Sections whose own request succeeded keep showing their real counts.
      expect(screen.getByText("2 resources")).toBeInTheDocument();
      expect(screen.getByText("3 prompts")).toBeInTheDocument();
    });

    it("should restore the count and clear the error after a successful retry", async () => {
      server.use(http.get("/api/tools", () => new HttpResponse(null, { status: 500 })));

      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      const alert = await screen.findByRole("alert");
      server.resetHandlers();
      await user.click(within(alert).getByRole("button", { name: "Retry" }));

      await waitFor(() => {
        expect(screen.getByText("3 tools")).toBeInTheDocument();
      });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("should keep healthy sections mounted while a failed section retries", async () => {
      server.use(http.get("/api/tools", () => new HttpResponse(null, { status: 500 })));

      const user = userEvent.setup();
      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      const alert = await screen.findByRole("alert");
      expect(screen.getByText("2 resources")).toBeInTheDocument();

      // Make the retry hang so the per-section loading state stays observable.
      server.use(
        http.get("/api/tools", async () => {
          await new Promise((resolve) => setTimeout(resolve, 100));
          return HttpResponse.json(mockTools);
        }),
      );
      await user.click(within(alert).getByRole("button", { name: "Retry" }));

      // The tools section shows its own loading row instead of the error...
      await waitFor(() => {
        expect(screen.getByText("Loading...")).toBeInTheDocument();
      });
      // ...and the sections that already loaded are not replaced by a form-level spinner.
      expect(screen.getByText("2 resources")).toBeInTheDocument();
      expect(screen.getByText("3 prompts")).toBeInTheDocument();
      expect(screen.queryByRole("status", { name: /loading/i })).not.toBeInTheDocument();

      await waitFor(() => {
        expect(screen.getByText("3 tools")).toBeInTheDocument();
      });
    });

    it("should show a failed state for each section that failed to load", async () => {
      server.use(
        http.get("/api/tools", () => new HttpResponse(null, { status: 500 })),
        http.get("/api/prompts", () => new HttpResponse(null, { status: 500 })),
      );

      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText("Failed to load tools")).toBeInTheDocument();
      });
      expect(screen.getByText("Failed to load prompts")).toBeInTheDocument();
      // The section whose request succeeded keeps showing its real count.
      expect(screen.getByText("2 resources")).toBeInTheDocument();
    });
  });

  describe("Review follow-ups", () => {
    it("keeps submit disabled until every list has loaded", async () => {
      server.use(
        http.get("/api/resources", async () => {
          await delay("infinite");
          return HttpResponse.json([]);
        }),
      );

      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      await screen.findByText("3 tools");
      expect(screen.getByRole("button", { name: /expose components/i })).toBeDisabled();
    });

    it("treats a timed-out list as failed with Retry", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        server.use(
          http.get("/api/tools", async () => {
            await delay("infinite");
            return HttpResponse.json([]);
          }),
        );

        renderWithProviders(<ExposeComponentsForm {...defaultProps} />);
        await screen.findByText("2 resources");
        await vi.advanceTimersByTimeAsync(31_000);

        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent("Failed to load tools");
        expect(within(alert).getByRole("button", { name: "Retry" })).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps Skip when discovery failed and nothing was found", async () => {
      server.use(
        http.get("/api/tools", () => HttpResponse.json([])),
        http.get("/api/resources", () => HttpResponse.json([])),
        http.get("/api/prompts", () => HttpResponse.json([])),
      );

      renderWithProviders(
        <ExposeComponentsForm
          {...defaultProps}
          fetchToolsNotification={{ type: "error", message: "Discovery failed" }}
        />,
      );

      expect(await screen.findByText(/No components were detected/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /skip/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
    });

    it("keeps the open section while another section retries", async () => {
      server.use(http.get("/api/tools", () => new HttpResponse(null, { status: 500 })));
      const user = userEvent.setup();

      renderWithProviders(<ExposeComponentsForm {...defaultProps} />);

      const alert = await screen.findByRole("alert");
      const resources = screen.getByRole("button", { name: /2 resources/i });
      expect(resources).toHaveAttribute("aria-expanded", "true");

      server.use(
        http.get("/api/tools", async () => {
          await new Promise((resolve) => setTimeout(resolve, 50));
          return HttpResponse.json(mockTools);
        }),
      );
      await user.click(within(alert).getByRole("button", { name: "Retry" }));

      await screen.findByText("Loading...");
      expect(resources).toHaveAttribute("aria-expanded", "true");
      await screen.findByText("3 tools");
      expect(resources).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("button", { name: /3 tools/i })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
    });
  });
});
