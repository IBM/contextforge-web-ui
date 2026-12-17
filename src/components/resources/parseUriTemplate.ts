/**
 * RFC 6570 handling for resource URI templates (e.g.
 * `github://repos/{owner}/{repo}/contents/{path}`). Expands every operator
 * (`+ # . / ; ? &`), comma-separated variable lists and the `:n` prefix
 * modifier for string values. Explode (`*`) only matters for list/map values,
 * which the args form never produces, so it is parsed and ignored.
 */
const EXPRESSION_PATTERN = /\{([+#./;?&]?)([^{}]+)\}/g;
const VARSPEC_PATTERN = /^([A-Za-z0-9_][A-Za-z0-9_.]*)(?::(\d{1,4})|\*)?$/;

// [first, separator, named, ifEmpty, allowReserved] per RFC 6570 Appendix A.
const OPERATORS: Record<string, [string, string, boolean, string, boolean]> = {
  "": ["", ",", false, "", false],
  "+": ["", ",", false, "", true],
  "#": ["#", ",", false, "", true],
  ".": [".", ".", false, "", false],
  "/": ["/", "/", false, "", false],
  ";": [";", ";", true, "", false],
  "?": ["?", "&", true, "=", false],
  "&": ["&", "&", true, "=", false],
};

function encodeUnreserved(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

// Keep reserved chars and existing pct-encoded triplets; encode the rest.
function encodeReserved(value: string): string {
  return value.replace(/%[0-9A-Fa-f]{2}|[^A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=]/gu, (m) =>
    m.length === 3 && m[0] === "%" ? m : encodeURIComponent(m),
  );
}

function parseVarspecs(list: string): { name: string; prefix?: number }[] {
  return list.split(",").flatMap((spec) => {
    const match = VARSPEC_PATTERN.exec(spec.trim());
    if (!match) return [];
    return [{ name: match[1], prefix: match[2] ? Number(match[2]) : undefined }];
  });
}

/**
 * Extracts the ordered, de-duplicated list of placeholder names from a URI
 * template. Returns an empty array for a template with no placeholders (or
 * for `null`/`undefined`).
 */
export function parseUriTemplatePlaceholders(uriTemplate?: string | null): string[] {
  if (!uriTemplate) return [];
  const names = new Set<string>();
  for (const match of uriTemplate.matchAll(EXPRESSION_PATTERN)) {
    for (const { name } of parseVarspecs(match[2])) names.add(name);
  }
  return [...names];
}

/**
 * Expands the template into the concrete URI to send to `resources/read` /
 * `GET /v1/resources/test/{uri}`. Missing values are undefined per RFC 6570
 * and dropped — the caller (`ResourceArgsForm`) marks every placeholder
 * required so the Preview button stays disabled until all are filled.
 */
export function resolveUriTemplate(uriTemplate: string, values: Record<string, string>): string {
  return uriTemplate.replace(EXPRESSION_PATTERN, (expression, operator: string, list: string) => {
    const [first, separator, named, ifEmpty, allowReserved] = OPERATORS[operator];
    const encode = allowReserved ? encodeReserved : encodeUnreserved;
    const specs = parseVarspecs(list);
    // Not a valid expression: leave it untouched.
    if (specs.length === 0) return expression;
    const parts = specs.flatMap(({ name, prefix }) => {
      const raw = values[name];
      if (raw === undefined) return [];
      // Truncate by code point so a prefix never splits a surrogate pair.
      const value = encode(prefix === undefined ? raw : [...raw].slice(0, prefix).join(""));
      if (!named) return [value];
      return [value === "" ? `${name}${ifEmpty}` : `${name}=${value}`];
    });
    return parts.length === 0 ? "" : first + parts.join(separator);
  });
}
