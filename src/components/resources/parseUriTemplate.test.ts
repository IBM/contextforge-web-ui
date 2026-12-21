import { describe, it, expect } from "vitest";
import { parseUriTemplatePlaceholders, resolveUriTemplate } from "./parseUriTemplate";

describe("parseUriTemplatePlaceholders", () => {
  it("extracts placeholder names in order, de-duplicated", () => {
    expect(parseUriTemplatePlaceholders("github://repos/{owner}/{repo}/contents/{path}")).toEqual([
      "owner",
      "repo",
      "path",
    ]);
  });

  it("de-duplicates a repeated placeholder", () => {
    expect(parseUriTemplatePlaceholders("x://{a}/{a}/{b}")).toEqual(["a", "b"]);
  });

  it("strips RFC 6570 operator/modifier characters from the name", () => {
    expect(parseUriTemplatePlaceholders("x://{+path}/{b*}")).toEqual(["path", "b"]);
  });

  it("returns an empty array for a template with no placeholders", () => {
    expect(parseUriTemplatePlaceholders("file:///static/a.txt")).toEqual([]);
  });

  it("returns an empty array for null/undefined", () => {
    expect(parseUriTemplatePlaceholders(null)).toEqual([]);
    expect(parseUriTemplatePlaceholders(undefined)).toEqual([]);
  });
});

describe("resolveUriTemplate", () => {
  it("substitutes every placeholder with its value", () => {
    expect(
      resolveUriTemplate("github://repos/{owner}/{repo}/contents/{path}", {
        owner: "ibm",
        repo: "mcp-context-forge",
        path: "README.md",
      }),
    ).toBe("github://repos/ibm/mcp-context-forge/contents/README.md");
  });

  it("substitutes a missing value as an empty string", () => {
    expect(resolveUriTemplate("x://{a}/{b}", { a: "1" })).toBe("x://1/");
  });
});

describe("resolveUriTemplate RFC 6570 expansion", () => {
  const values = { q: "foo bar", path: "/a/b", x: "1", y: "", hello: "Hello World!" };

  it.each([
    ["res://search{?q}", "res://search?q=foo%20bar"],
    ["res://search{?q,x}", "res://search?q=foo%20bar&x=1"],
    ["res://search?a=1{&q}", "res://search?a=1&q=foo%20bar"],
    ["res://item/{path}", "res://item/%2Fa%2Fb"],
    ["res://item{+path}", "res://item/a/b"],
    ["res://item{#path}", "res://item#/a/b"],
    ["res://item{/x}", "res://item/1"],
    ["res://item{.x}", "res://item.1"],
    ["res://item{;x,y}", "res://item;x=1;y"],
    ["res://item{?y}", "res://item?y="],
    ["res://{hello}", "res://Hello%20World%21"],
    ["res://{hello:5}", "res://Hello"],
    ["res://search{?missing}", "res://search"],
  ])("expands %s", (template, expected) => {
    expect(resolveUriTemplate(template, values)).toBe(expected);
  });

  it("keeps existing pct-encoded triplets for reserved expansion", () => {
    expect(resolveUriTemplate("res://{+p}", { p: "a%20b c" })).toBe("res://a%20b%20c");
  });

  it("collects names from multi-variable expressions", () => {
    expect(parseUriTemplatePlaceholders("res://s{?q,lang}{&q}")).toEqual(["q", "lang"]);
  });
});
