import { describe, expect, it } from "vitest";
import {
  buildEditedAssociations,
  emptySelection,
  getAttachedCounts,
  groupAttachedBySource,
} from "@/components/gateways/editSources";

describe("groupAttachedBySource", () => {
  it("groups attached components by gateway id and skips gatewayless ones", () => {
    const bySource = groupAttachedBySource({
      tools: [
        { id: "t1", gatewayId: "gw-a" },
        { id: "t2", gateway_id: "gw-b" },
        { id: "rest", gatewayId: null },
      ],
      resources: [{ id: "r1", gatewayId: "gw-a" }],
      prompts: [],
    });

    expect(bySource).toEqual({
      "gw-a": { tools: ["t1"], resources: ["r1"], prompts: [] },
      "gw-b": { tools: ["t2"], resources: [], prompts: [] },
    });
    expect(getAttachedCounts(bySource)).toEqual({ "gw-a": 2, "gw-b": 1 });
  });
});

describe("buildEditedAssociations", () => {
  const original = {
    tools: ["a-t1", "b-t1", "rest-1", "a2a-tool"],
    resources: ["a-r1"],
    prompts: ["b-p1"],
  };
  const attachedBySource = {
    "gw-a": { tools: ["a-t1"], resources: ["a-r1"], prompts: [] },
    "gw-b": { tools: ["b-t1"], resources: [], prompts: ["b-p1"] },
  };
  const unchangedTools = { initialToolIds: original.tools, selectedToolIds: original.tools };

  it("sends nothing when nothing changed", () => {
    expect(
      buildEditedAssociations({
        original,
        attachedBySource,
        removedSourceIds: [],
        addedComponents: emptySelection(),
        ...unchangedTools,
      }),
    ).toEqual({});
  });

  it("removes every component a removed MCP server contributed", () => {
    expect(
      buildEditedAssociations({
        original,
        attachedBySource,
        removedSourceIds: ["gw-b"],
        addedComponents: emptySelection(),
        ...unchangedTools,
      }),
    ).toEqual({ tools: ["a-t1", "rest-1", "a2a-tool"], prompts: [] });
  });

  it("completes a partly attached MCP server without duplicating what it had", () => {
    expect(
      buildEditedAssociations({
        original,
        attachedBySource,
        removedSourceIds: [],
        addedComponents: { tools: ["a-t1", "a-t2"], resources: ["a-r1"], prompts: [] },
        ...unchangedTools,
      }),
    ).toEqual({ tools: ["a-t1", "b-t1", "rest-1", "a2a-tool", "a-t2"] });
  });

  it("applies REST tool toggles and keeps tools that have no row", () => {
    expect(
      buildEditedAssociations({
        original,
        attachedBySource,
        removedSourceIds: [],
        addedComponents: emptySelection(),
        initialToolIds: original.tools,
        selectedToolIds: ["a-t1", "b-t1", "a2a-tool", "rest-2"],
      }),
    ).toEqual({ tools: ["a-t1", "b-t1", "a2a-tool", "rest-2"] });
  });
});
