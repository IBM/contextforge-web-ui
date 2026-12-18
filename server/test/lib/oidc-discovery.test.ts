// Location: ./client/server/test/lib/oidc-discovery.test.ts
// Copyright contributors to the MCP-CONTEXT-FORGE project
// SPDX-License-Identifier: Apache-2.0
//
// Discovery is cached at module scope, so each case resets the module
// registry and re-imports fresh -- same pattern as config.test.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ENV_KEYS = [
  "SSO_ENABLED",
  "SSO_OIDC_ISSUER_URL",
  "SSO_OIDC_PUBLIC_BASE_URL",
  "SSO_OIDC_CLIENT_ID",
  "SSO_OIDC_CLIENT_SECRET",
  "SSO_OIDC_SCOPES",
  "SSO_PROVIDER_NAME",
  "SSO_KEYCLOAK_BASE_URL",
  "SSO_KEYCLOAK_PUBLIC_BASE_URL",
  "SSO_KEYCLOAK_REALM",
  "SSO_KEYCLOAK_CLIENT_ID",
  "SSO_KEYCLOAK_CLIENT_SECRET",
] as const;

let savedEnv: Record<string, string | undefined>;

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.SSO_ENABLED = "true";
  process.env.SSO_KEYCLOAK_BASE_URL = "http://keycloak-internal:8080";
  process.env.SSO_KEYCLOAK_REALM = "mcp-gateway";
  process.env.SSO_KEYCLOAK_CLIENT_ID = "contextforge-web-ui";
  process.env.SSO_KEYCLOAK_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret
  delete process.env.SSO_KEYCLOAK_PUBLIC_BASE_URL;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  vi.unstubAllGlobals();
});

function mockDiscoveryFetch(
  body: unknown,
  ok = true,
  status = ok ? 200 : 404,
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async () => ({
    ok,
    status,
    json: async () => body,
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function discoveryBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    issuer: "http://keycloak-internal:8080/realms/mcp-gateway",
    authorization_endpoint:
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/auth",
    token_endpoint:
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/token",
    jwks_uri: "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/certs",
    end_session_endpoint:
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/logout",
    ...overrides,
  };
}

async function freshImport(): Promise<typeof import("../../src/lib/oidc-discovery.js")> {
  vi.resetModules();
  return import("../../src/lib/oidc-discovery.js");
}

describe("getDiscoveryDocument", () => {
  it("fetches the well-known discovery URL for the configured realm", async () => {
    const fetchMock = mockDiscoveryFetch(discoveryBody());
    const { getDiscoveryDocument } = await freshImport();

    await getDiscoveryDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      "http://keycloak-internal:8080/realms/mcp-gateway/.well-known/openid-configuration",
      expect.anything(),
    );
  });

  it("caches the discovery document -- a second call does not refetch", async () => {
    const fetchMock = mockDiscoveryFetch(discoveryBody());
    const { getDiscoveryDocument } = await freshImport();

    const first = await getDiscoveryDocument();
    const second = await getDiscoveryDocument();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it("refetches once the cache TTL has elapsed", async () => {
    const fetchMock = mockDiscoveryFetch(discoveryBody());
    const { getDiscoveryDocument } = await freshImport();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_000_000);

    await getDiscoveryDocument();
    nowSpy.mockReturnValue(1_000_000 + 60 * 60 * 1000 + 1); // just past the 1h TTL
    await getDiscoveryDocument();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    nowSpy.mockRestore();
  });

  it("leaves the authorization endpoint untouched when no public base URL is set", async () => {
    mockDiscoveryFetch(discoveryBody());
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument();

    expect(doc.authorizationEndpoint).toBe(
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/auth",
    );
  });

  it("rewrites only scheme+host+port of the authorization endpoint to the public base URL, keeping the path", async () => {
    process.env.SSO_KEYCLOAK_PUBLIC_BASE_URL = "https://keycloak.example.com:9443";
    mockDiscoveryFetch(discoveryBody());
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument();

    expect(doc.authorizationEndpoint).toBe(
      "https://keycloak.example.com:9443/realms/mcp-gateway/protocol/openid-connect/auth",
    );
    // Server-to-server endpoints always stay on the internal host, never the public one.
    expect(doc.tokenEndpoint).toBe(
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/token",
    );
    expect(doc.endSessionEndpoint).toBe(
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/logout",
    );
  });

  it("rewrites token/jwks/end_session endpoints to the internal host even when Keycloak reports everything under one public hostname", async () => {
    // A real single-hostname Keycloak (just KC_HOSTNAME set, no separate
    // internal-facing config) reports every endpoint under that one host --
    // this is the shape a real discovery response actually has.
    process.env.SSO_KEYCLOAK_PUBLIC_BASE_URL = "http://localhost:8180";
    mockDiscoveryFetch(
      discoveryBody({
        issuer: "http://localhost:8180/realms/mcp-gateway",
        authorization_endpoint:
          "http://localhost:8180/realms/mcp-gateway/protocol/openid-connect/auth",
        token_endpoint: "http://localhost:8180/realms/mcp-gateway/protocol/openid-connect/token",
        jwks_uri: "http://localhost:8180/realms/mcp-gateway/protocol/openid-connect/certs",
        end_session_endpoint:
          "http://localhost:8180/realms/mcp-gateway/protocol/openid-connect/logout",
      }),
    );
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument();

    expect(doc.authorizationEndpoint).toBe(
      "http://localhost:8180/realms/mcp-gateway/protocol/openid-connect/auth",
    );
    expect(doc.tokenEndpoint).toBe(
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/token",
    );
    expect(doc.jwksUri).toBe(
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/certs",
    );
    expect(doc.endSessionEndpoint).toBe(
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/logout",
    );
  });

  it("rewrites token/jwks endpoints to the internal host even without a public base URL configured", async () => {
    mockDiscoveryFetch(
      discoveryBody({
        token_endpoint:
          "http://some-other-host:9999/realms/mcp-gateway/protocol/openid-connect/token",
        jwks_uri: "http://some-other-host:9999/realms/mcp-gateway/protocol/openid-connect/certs",
      }),
    );
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument();

    expect(doc.tokenEndpoint).toBe(
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/token",
    );
    expect(doc.jwksUri).toBe(
      "http://keycloak-internal:8080/realms/mcp-gateway/protocol/openid-connect/certs",
    );
  });

  it("throws OidcDiscoveryError, not a raw TypeError, for a malformed authorization_endpoint when a public base URL is set", async () => {
    process.env.SSO_KEYCLOAK_PUBLIC_BASE_URL = "https://keycloak.example.com";
    mockDiscoveryFetch(discoveryBody({ authorization_endpoint: "not a url" }));
    const { getDiscoveryDocument, OidcDiscoveryError } = await freshImport();

    await expect(getDiscoveryDocument()).rejects.toBeInstanceOf(OidcDiscoveryError);
  });

  it("throws OidcDiscoveryError, not a raw TypeError, for a malformed token_endpoint", async () => {
    mockDiscoveryFetch(discoveryBody({ token_endpoint: "not a url" }));
    const { getDiscoveryDocument, OidcDiscoveryError } = await freshImport();

    await expect(getDiscoveryDocument()).rejects.toBeInstanceOf(OidcDiscoveryError);
  });

  it("de-dupes concurrent callers into a single in-flight fetch", async () => {
    const fetchMock = mockDiscoveryFetch(discoveryBody());
    const { getDiscoveryDocument } = await freshImport();

    const [first, second, third] = await Promise.all([
      getDiscoveryDocument(),
      getDiscoveryDocument(),
      getDiscoveryDocument(),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });

  it("throws OidcDiscoveryError when SSO_ENABLED is false, even with stale Keycloak vars still set", async () => {
    process.env.SSO_ENABLED = "false";
    mockDiscoveryFetch(discoveryBody());
    const { getDiscoveryDocument, OidcDiscoveryError } = await freshImport();

    await expect(getDiscoveryDocument()).rejects.toBeInstanceOf(OidcDiscoveryError);
  });

  it("accepts an issuer that differs from the dial address (KC_HOSTNAME / reverse proxy)", async () => {
    // Keycloak's issuer reflects its own configured hostname, not the address
    // used to reach it -- the two commonly differ even in the reference
    // docker-compose stack (KC_HOSTNAME=localhost while the BFF dials the
    // container's service name).
    mockDiscoveryFetch(discoveryBody({ issuer: "http://localhost:8080/realms/mcp-gateway" }));
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument();

    expect(doc.issuer).toBe("http://localhost:8080/realms/mcp-gateway");
  });

  it("throws OidcDiscoveryError when the fetch itself fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network unreachable");
      }),
    );
    const { getDiscoveryDocument, OidcDiscoveryError } = await freshImport();

    await expect(getDiscoveryDocument()).rejects.toBeInstanceOf(OidcDiscoveryError);
  });

  it("throws OidcDiscoveryError on a non-2xx response", async () => {
    mockDiscoveryFetch({}, false, 404);
    const { getDiscoveryDocument, OidcDiscoveryError } = await freshImport();

    await expect(getDiscoveryDocument()).rejects.toThrow(OidcDiscoveryError);
  });

  it("throws OidcDiscoveryError when a required field is missing", async () => {
    mockDiscoveryFetch(discoveryBody({ authorization_endpoint: undefined }));
    const { getDiscoveryDocument, OidcDiscoveryError } = await freshImport();

    await expect(getDiscoveryDocument()).rejects.toThrow(/missing "authorization_endpoint"/);
    await expect(getDiscoveryDocument()).rejects.toBeInstanceOf(OidcDiscoveryError);
  });

  it("tolerates a missing end_session_endpoint (not every provider advertises one)", async () => {
    mockDiscoveryFetch(discoveryBody({ end_session_endpoint: undefined }));
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument();

    expect(doc.endSessionEndpoint).toBeUndefined();
  });

  it("treats an empty-string end_session_endpoint as absent, not as a value to rewrite", async () => {
    mockDiscoveryFetch(discoveryBody({ end_session_endpoint: "" }));
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument();

    expect(doc.endSessionEndpoint).toBeUndefined();
  });

  it("discovers a generic OIDC provider (Authentik) from SSO_OIDC_ISSUER_URL with trailing slash", async () => {
    delete process.env.SSO_KEYCLOAK_BASE_URL;
    delete process.env.SSO_KEYCLOAK_REALM;
    delete process.env.SSO_KEYCLOAK_CLIENT_ID;
    delete process.env.SSO_KEYCLOAK_CLIENT_SECRET;
    process.env.SSO_OIDC_ISSUER_URL = "https://auth.example.com/application/o/contextforge/";
    process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const fetchMock = mockDiscoveryFetch({
      issuer: "https://auth.example.com/application/o/contextforge/",
      authorization_endpoint: "https://auth.example.com/application/o/authorize/",
      token_endpoint: "https://auth.example.com/application/o/token/",
      jwks_uri: "https://auth.example.com/application/o/contextforge/jwks/",
      end_session_endpoint: "https://auth.example.com/application/o/contextforge/end-session/",
    });
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      "https://auth.example.com/application/o/contextforge/.well-known/openid-configuration",
      expect.anything(),
    );
    expect(doc.issuer).toBe("https://auth.example.com/application/o/contextforge/");
    expect(doc.authorizationEndpoint).toBe("https://auth.example.com/application/o/authorize/");
    expect(doc.tokenEndpoint).toBe("https://auth.example.com/application/o/token/");
    expect(doc.jwksUri).toBe("https://auth.example.com/application/o/contextforge/jwks/");
    expect(doc.endSessionEndpoint).toBe(
      "https://auth.example.com/application/o/contextforge/end-session/",
    );
  });

  it("preserves cross-host back-channel endpoints (e.g. Google/Cognito) when SSO_OIDC_PUBLIC_BASE_URL is unset", async () => {
    delete process.env.SSO_KEYCLOAK_BASE_URL;
    delete process.env.SSO_KEYCLOAK_REALM;
    delete process.env.SSO_KEYCLOAK_CLIENT_ID;
    delete process.env.SSO_KEYCLOAK_CLIENT_SECRET;
    process.env.SSO_OIDC_ISSUER_URL = "https://accounts.google.com";
    process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    mockDiscoveryFetch({
      issuer: "https://accounts.google.com",
      authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
      token_endpoint: "https://oauth2.googleapis.com/token",
      jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
    });
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument();

    expect(doc.authorizationEndpoint).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(doc.tokenEndpoint).toBe("https://oauth2.googleapis.com/token");
    expect(doc.jwksUri).toBe("https://www.googleapis.com/oauth2/v3/certs");
  });

  it.each([
    [
      "https://auth.example.com/application/o/contextforge/",
      "https://auth.example.com/application/o/contextforge",
    ],
    [
      "https://auth.example.com/application/o/contextforge",
      "https://auth.example.com/application/o/contextforge/",
    ],
    [
      "https://auth.example.com/application/o/contextforge/",
      "https://evil.example.com/application/o/contextforge/",
    ],
  ])(
    "rejects discovered issuer %s != %s (OIDC Discovery §4.3 exact match)",
    async (configured, discovered) => {
      delete process.env.SSO_KEYCLOAK_BASE_URL;
      delete process.env.SSO_KEYCLOAK_REALM;
      delete process.env.SSO_KEYCLOAK_CLIENT_ID;
      delete process.env.SSO_KEYCLOAK_CLIENT_SECRET;
      process.env.SSO_OIDC_ISSUER_URL = configured;
      process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
      process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

      mockDiscoveryFetch({
        issuer: discovered,
        authorization_endpoint: "https://auth.example.com/application/o/authorize/",
        token_endpoint: "https://auth.example.com/application/o/token/",
        jwks_uri: "https://auth.example.com/application/o/contextforge/jwks/",
      });
      const { getDiscoveryDocument, OidcDiscoveryError } = await freshImport();

      await expect(getDiscoveryDocument()).rejects.toThrow(
        `Discovered issuer "${discovered}" does not match SSO_OIDC_ISSUER_URL`,
      );
      await expect(getDiscoveryDocument()).rejects.toBeInstanceOf(OidcDiscoveryError);
    },
  );

  it.each([
    ["null", null],
    ["array", []],
  ])("rejects a %s JSON discovery body with OidcDiscoveryError", async (_label, body) => {
    mockDiscoveryFetch(body);
    const { getDiscoveryDocument, OidcDiscoveryError } = await freshImport();

    await expect(getDiscoveryDocument()).rejects.toBeInstanceOf(OidcDiscoveryError);
  });

  it.each([
    ["authorization_endpoint", "not-a-url"],
    ["authorization_endpoint", "http://auth.example.com/authorize"],
    ["authorization_endpoint", "javascript:alert(1)"],
    ["token_endpoint", "http://oauth2.example.com/token"],
    ["jwks_uri", "http://keys.example.com/jwks"],
    ["end_session_endpoint", "http://auth.example.com/logout"],
  ])(
    "rejects unsafe or malformed %s (%s) in generic OIDC discovery without internal/public split",
    async (field, badValue) => {
      delete process.env.SSO_KEYCLOAK_BASE_URL;
      delete process.env.SSO_KEYCLOAK_REALM;
      delete process.env.SSO_KEYCLOAK_CLIENT_ID;
      delete process.env.SSO_KEYCLOAK_CLIENT_SECRET;
      process.env.SSO_OIDC_ISSUER_URL = "https://auth.example.com/application/o/contextforge/";
      process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
      process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

      mockDiscoveryFetch({
        issuer: "https://auth.example.com/application/o/contextforge/",
        authorization_endpoint: "https://auth.example.com/application/o/authorize/",
        token_endpoint: "https://auth.example.com/application/o/token/",
        jwks_uri: "https://auth.example.com/application/o/contextforge/jwks/",
        [field]: badValue,
      });
      const { getDiscoveryDocument, OidcDiscoveryError } = await freshImport();

      await expect(getDiscoveryDocument()).rejects.toBeInstanceOf(OidcDiscoveryError);
    },
  );

  it("ignores stale SSO_KEYCLOAK_PUBLIC_BASE_URL when SSO_OIDC_ISSUER_URL is set", async () => {
    delete process.env.SSO_KEYCLOAK_BASE_URL;
    delete process.env.SSO_KEYCLOAK_REALM;
    delete process.env.SSO_KEYCLOAK_CLIENT_ID;
    delete process.env.SSO_KEYCLOAK_CLIENT_SECRET;
    process.env.SSO_KEYCLOAK_PUBLIC_BASE_URL = "https://old-keycloak.example.com";
    process.env.SSO_OIDC_ISSUER_URL = "https://accounts.google.com";
    process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    mockDiscoveryFetch({
      issuer: "https://accounts.google.com",
      authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
      token_endpoint: "https://oauth2.googleapis.com/token",
      jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
    });
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument();

    expect(doc.authorizationEndpoint).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(doc.tokenEndpoint).toBe("https://oauth2.googleapis.com/token");
    expect(doc.jwksUri).toBe("https://www.googleapis.com/oauth2/v3/certs");
  });

  it("rewrites authorization_endpoint to SSO_OIDC_PUBLIC_BASE_URL, keeps internal origin for back-channel endpoints, and logs issuer mismatch", async () => {
    delete process.env.SSO_KEYCLOAK_BASE_URL;
    delete process.env.SSO_KEYCLOAK_REALM;
    delete process.env.SSO_KEYCLOAK_CLIENT_ID;
    delete process.env.SSO_KEYCLOAK_CLIENT_SECRET;
    process.env.SSO_OIDC_ISSUER_URL =
      "http://authentik-server.infra.svc:9000/application/o/contextforge/";
    process.env.SSO_OIDC_PUBLIC_BASE_URL = "https://auth.example.com";
    process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    mockDiscoveryFetch({
      issuer: "https://auth.example.com/application/o/contextforge/",
      authorization_endpoint: "http://authentik-server.infra.svc:9000/application/o/authorize/",
      token_endpoint: "https://auth.example.com/application/o/token/",
      jwks_uri: "https://auth.example.com/application/o/contextforge/jwks/",
    });
    const log = { warn: vi.fn() };
    const { getDiscoveryDocument } = await freshImport();

    const doc = await getDiscoveryDocument(log);

    expect(doc.authorizationEndpoint).toBe("https://auth.example.com/application/o/authorize/");
    expect(doc.tokenEndpoint).toBe("http://authentik-server.infra.svc:9000/application/o/token/");
    expect(doc.jwksUri).toBe(
      "http://authentik-server.infra.svc:9000/application/o/contextforge/jwks/",
    );
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        discoveredIssuer: "https://auth.example.com/application/o/contextforge/",
        configuredIssuerUrl: "http://authentik-server.infra.svc:9000/application/o/contextforge/",
      }),
      expect.stringContaining("Discovered OIDC issuer differs from SSO_OIDC_ISSUER_URL"),
    );
  });
});
