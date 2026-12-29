/** Groups REST tools by the host they call, for the source list. */

export interface RestTool {
  id: string;
  name: string;
  displayName?: string | null;
  title?: string | null;
  url?: string | null;
  description?: string | null;
  requestType?: string | null;
  integrationType?: string | null;
}

export interface RestToolGroup {
  host: string;
  tools: RestTool[];
}

function decodePath(path: string) {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/** Splits a tool URL into host and path, keeping `{param}` placeholders readable. */
export function splitToolUrl(url: string | null | undefined): { host: string; path: string } {
  if (!url) return { host: "", path: "" };
  try {
    const parsed = new URL(url);
    const path = decodePath(parsed.pathname);
    return { host: parsed.host, path: path === "/" ? "" : path };
  } catch {
    return { host: url, path: "" };
  }
}

export function getRestToolName(tool: RestTool) {
  return tool.displayName || tool.title || tool.name;
}

export function groupRestToolsByHost(tools: RestTool[]): RestToolGroup[] {
  const groups = new Map<string, RestTool[]>();
  for (const tool of tools) {
    const { host } = splitToolUrl(tool.url);
    const group = groups.get(host);
    if (group) group.push(tool);
    else groups.set(host, [tool]);
  }
  return Array.from(groups, ([host, groupTools]) => ({ host, tools: groupTools })).sort((a, b) =>
    a.host.localeCompare(b.host),
  );
}
