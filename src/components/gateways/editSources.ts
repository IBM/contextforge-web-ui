/**
 * Source attachment for the virtual server edit flow.
 *
 * A virtual server stores component ids only, so which MCP servers it uses is derived
 * from the gateway id on each attached component. An edit sends only the association
 * lists that changed: the backend keeps an omitted list as it is, which leaves
 * components the caller cannot see, and derived agent tools, untouched.
 */

export type ComponentKind = "tools" | "resources" | "prompts";

export const COMPONENT_KINDS: readonly ComponentKind[] = ["tools", "resources", "prompts"];

export type ComponentSelection = Record<ComponentKind, string[]>;

export interface AttachedComponent {
  id: string;
  gatewayId?: string | null;
  gateway_id?: string | null;
}

export function emptySelection(): ComponentSelection {
  return { tools: [], resources: [], prompts: [] };
}

/** Attached component ids grouped by the MCP server they came from. */
export function groupAttachedBySource(
  attached: Record<ComponentKind, AttachedComponent[]>,
): Record<string, ComponentSelection> {
  const bySource: Record<string, ComponentSelection> = {};
  for (const kind of COMPONENT_KINDS) {
    for (const component of attached[kind]) {
      const sourceId = component.gatewayId ?? component.gateway_id;
      if (!sourceId) continue;
      bySource[sourceId] ??= emptySelection();
      bySource[sourceId][kind].push(component.id);
    }
  }
  return bySource;
}

export function countSelection(selection: ComponentSelection): number {
  return selection.tools.length + selection.resources.length + selection.prompts.length;
}

export function getAttachedCounts(
  attachedBySource: Record<string, ComponentSelection>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(attachedBySource).map(([sourceId, selection]) => [
      sourceId,
      countSelection(selection),
    ]),
  );
}

function sameMembers(a: Set<string>, b: readonly string[]) {
  const other = new Set(b);
  return a.size === other.size && [...a].every((id) => other.has(id));
}

/**
 * The association lists to send for an edit, holding only the kinds that changed.
 *
 * Removed MCP servers lose the components they contributed. Added or completed ones
 * gain every component they offer. Tool toggles apply as a diff against the tools the
 * edit started with, so tools with no row in the list keep their state.
 */
export function buildEditedAssociations({
  original,
  attachedBySource,
  removedSourceIds,
  addedComponents,
  initialToolIds,
  selectedToolIds,
}: {
  original: ComponentSelection;
  attachedBySource: Record<string, ComponentSelection>;
  removedSourceIds: readonly string[];
  addedComponents: ComponentSelection;
  initialToolIds: readonly string[];
  selectedToolIds: readonly string[];
}): Partial<ComponentSelection> {
  const selected = new Set(selectedToolIds);
  const initial = new Set(initialToolIds);
  const changes: Partial<ComponentSelection> = {};

  for (const kind of COMPONENT_KINDS) {
    const next = new Set(original[kind]);
    for (const sourceId of removedSourceIds) {
      for (const id of attachedBySource[sourceId]?.[kind] ?? []) next.delete(id);
    }
    if (kind === "tools") {
      for (const id of initial) if (!selected.has(id)) next.delete(id);
      for (const id of selected) if (!initial.has(id)) next.add(id);
    }
    for (const id of addedComponents[kind]) next.add(id);

    if (!sameMembers(next, original[kind])) changes[kind] = [...next];
  }

  return changes;
}
