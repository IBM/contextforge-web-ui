import { describe, expect, it } from "vitest";
import {
  getRestToolName,
  groupRestToolsByHost,
  splitToolUrl,
} from "@/components/gateways/restToolGroups";

describe("splitToolUrl", () => {
  it("splits host and path and keeps placeholders readable", () => {
    expect(splitToolUrl("https://api.github.com/repos/{owner}/{repo}/issues")).toEqual({
      host: "api.github.com",
      path: "/repos/{owner}/{repo}/issues",
    });
  });

  it("keeps a port in the host and drops a bare root path", () => {
    expect(splitToolUrl("http://localhost:8080/")).toEqual({ host: "localhost:8080", path: "" });
  });

  it("falls back to the raw value for a malformed URL", () => {
    expect(splitToolUrl("not a url")).toEqual({ host: "not a url", path: "" });
  });

  it("returns empty parts for a missing URL", () => {
    expect(splitToolUrl(null)).toEqual({ host: "", path: "" });
  });

  it("keeps an encoded path that cannot be decoded", () => {
    expect(splitToolUrl("https://api.example.com/a%E0b").path).toBe("/a%E0b");
  });
});

describe("groupRestToolsByHost", () => {
  it("groups tools per host, sorted by host, keeping tool order", () => {
    const groups = groupRestToolsByHost([
      { id: "1", name: "list", url: "https://b.example.com/items" },
      { id: "2", name: "user", url: "https://a.example.com/users" },
      { id: "3", name: "create", url: "https://b.example.com/items" },
    ]);

    expect(groups.map((group) => group.host)).toEqual(["a.example.com", "b.example.com"]);
    expect(groups[1].tools.map((tool) => tool.id)).toEqual(["1", "3"]);
  });
});

describe("getRestToolName", () => {
  it("prefers the display name, then the title, then the name", () => {
    expect(getRestToolName({ id: "1", name: "n", title: "t", displayName: "d" })).toBe("d");
    expect(getRestToolName({ id: "1", name: "n", title: "t" })).toBe("t");
    expect(getRestToolName({ id: "1", name: "n" })).toBe("n");
  });
});
