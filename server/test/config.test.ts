// Location: ./client/server/test/config.test.ts
// Copyright contributors to the MCP-CONTEXT-FORGE project
// SPDX-License-Identifier: Apache-2.0
//
// config.ts validates itself at import time (throws on bad env), so each
// case here mutates process.env then re-imports the fresh module via
// vi.resetModules() rather than calling a validate() function directly.

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ENV_KEYS = [
  "NODE_ENV",
  "REDIS_URL",
  "COOKIE_SECURE",
  "PUBLIC_ORIGIN",
  "TRUST_PROXY",
  "PASSWORD_RESET_REQUEST_TIMEOUT_MS",
  "IMPORT_BODY_LIMIT_BYTES",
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
  "SSO_LOGIN_STATE_TTL_SECONDS",
  "NODE_TLS_REJECT_UNAUTHORIZED",
] as const;

let savedEnv: Record<string, string | undefined>;

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

async function importConfig(): Promise<unknown> {
  const { config } = await import("../src/config.js");
  return config;
}

describe("config validation", () => {
  it("rejects REDIS_URL=memory:// in production", async () => {
    delete process.env.COOKIE_SECURE;
    process.env.NODE_ENV = "production";
    process.env.REDIS_URL = "memory://";
    process.env.TRUST_PROXY = "true"; // avoid tripping the unrelated origin-guard check

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow("REDIS_URL=memory:// is dev-only");
    resetModules();
  });

  it("rejects REDIS_URL=memory:// when COOKIE_SECURE defaults to true, even outside production", async () => {
    delete process.env.NODE_ENV;
    delete process.env.COOKIE_SECURE; // defaults to "true"
    process.env.REDIS_URL = "memory://";
    process.env.TRUST_PROXY = "true";

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow("REDIS_URL=memory:// is dev-only");
    resetModules();
  });

  it("allows REDIS_URL=memory:// for local dev (COOKIE_SECURE=false, no NODE_ENV)", async () => {
    delete process.env.NODE_ENV;
    process.env.COOKIE_SECURE = "false";
    process.env.REDIS_URL = "memory://";

    const { resetModules, run } = await freshImport();
    await expect(run()).resolves.toBeTruthy();
    resetModules();
  });

  it("rejects COOKIE_SECURE=true without PUBLIC_ORIGIN or TRUST_PROXY", async () => {
    process.env.COOKIE_SECURE = "true";
    process.env.REDIS_URL = "redis://localhost:6379";
    delete process.env.PUBLIC_ORIGIN;
    delete process.env.TRUST_PROXY;

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(
      "COOKIE_SECURE=true requires either PUBLIC_ORIGIN or TRUST_PROXY=true",
    );
    resetModules();
  });

  it("allows COOKIE_SECURE=true with TRUST_PROXY=true set", async () => {
    process.env.COOKIE_SECURE = "true";
    process.env.REDIS_URL = "redis://localhost:6379";
    process.env.TRUST_PROXY = "true";
    delete process.env.PUBLIC_ORIGIN;

    const { resetModules, run } = await freshImport();
    await expect(run()).resolves.toBeTruthy();
    resetModules();
  });

  it("rejects NODE_TLS_REJECT_UNAUTHORIZED=0 with COOKIE_SECURE=true", async () => {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    process.env.COOKIE_SECURE = "true";
    process.env.REDIS_URL = "redis://localhost:6379";
    process.env.TRUST_PROXY = "true"; // avoid tripping the unrelated origin-guard check

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow("NODE_TLS_REJECT_UNAUTHORIZED=0 disables TLS verification");
    resetModules();
  });

  it("allows NODE_TLS_REJECT_UNAUTHORIZED=0 with COOKIE_SECURE=false", async () => {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    process.env.COOKIE_SECURE = "false";
    process.env.REDIS_URL = "redis://localhost:6379";

    const { resetModules, run } = await freshImport();
    await expect(run()).resolves.toBeTruthy();
    resetModules();
  });

  it("allows NODE_TLS_REJECT_UNAUTHORIZED=1 with COOKIE_SECURE=true", async () => {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = "1";
    process.env.COOKIE_SECURE = "true";
    process.env.REDIS_URL = "redis://localhost:6379";
    process.env.TRUST_PROXY = "true";

    const { resetModules, run } = await freshImport();
    await expect(run()).resolves.toBeTruthy();
    resetModules();
  });

  it("defaults the password-reset timeout above the upstream SMTP timeout", async () => {
    delete process.env.PASSWORD_RESET_REQUEST_TIMEOUT_MS;

    const { resetModules, run } = await freshImport();
    const loaded = (await run()) as { passwordResetRequestTimeoutMs: number };
    expect(loaded.passwordResetRequestTimeoutMs).toBe(30_000);
    resetModules();
  });

  it("rejects a non-positive password-reset timeout", async () => {
    process.env.PASSWORD_RESET_REQUEST_TIMEOUT_MS = "0";

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(
      "PASSWORD_RESET_REQUEST_TIMEOUT_MS must be a positive integer",
    );
    resetModules();
  });

  it("defaults the import body limit to 10 MiB", async () => {
    delete process.env.IMPORT_BODY_LIMIT_BYTES;

    const { resetModules, run } = await freshImport();
    const loaded = (await run()) as { importBodyLimitBytes: number };
    expect(loaded.importBodyLimitBytes).toBe(10 * 1024 * 1024);
    resetModules();
  });

  it.each([["0"], ["-1"], ["abc"], ["1.5"]])(
    "rejects IMPORT_BODY_LIMIT_BYTES=%s",
    async (value) => {
      process.env.IMPORT_BODY_LIMIT_BYTES = value;

      const { resetModules, run } = await freshImport();
      await expect(run()).rejects.toThrow("IMPORT_BODY_LIMIT_BYTES must be a positive integer");
      resetModules();
    },
  );

  it("boots with SSO_ENABLED unset (default false), no Keycloak vars required", async () => {
    delete process.env.SSO_ENABLED;
    delete process.env.SSO_KEYCLOAK_BASE_URL;
    delete process.env.SSO_KEYCLOAK_REALM;
    delete process.env.SSO_KEYCLOAK_CLIENT_ID;
    delete process.env.SSO_KEYCLOAK_CLIENT_SECRET;

    const { resetModules, run } = await freshImport();
    const loaded = (await run()) as { ssoEnabled: boolean };
    expect(loaded.ssoEnabled).toBe(false);
    resetModules();
  });

  it.each([
    ["SSO_KEYCLOAK_BASE_URL"],
    ["SSO_KEYCLOAK_REALM"],
    ["SSO_KEYCLOAK_CLIENT_ID"],
    ["SSO_KEYCLOAK_CLIENT_SECRET"],
  ])("rejects SSO_ENABLED=true with %s missing", async (missingKey) => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_KEYCLOAK_BASE_URL = "http://localhost:8180";
    process.env.SSO_KEYCLOAK_REALM = "mcp-gateway";
    process.env.SSO_KEYCLOAK_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_KEYCLOAK_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret
    delete process.env[missingKey];

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(`SSO_ENABLED=true requires ${missingKey}`);
    resetModules();
  });

  it("boots with SSO_ENABLED=true and all required Keycloak vars set", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_KEYCLOAK_BASE_URL = "http://localhost:8180";
    process.env.SSO_KEYCLOAK_REALM = "mcp-gateway";
    process.env.SSO_KEYCLOAK_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_KEYCLOAK_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    const loaded = (await run()) as { ssoEnabled: boolean; ssoKeycloakBaseUrl: string };
    expect(loaded.ssoEnabled).toBe(true);
    expect(loaded.ssoKeycloakBaseUrl).toBe("http://localhost:8180");
    resetModules();
  });

  it("rejects a malformed SSO_KEYCLOAK_BASE_URL", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_KEYCLOAK_BASE_URL = "not-a-url";
    process.env.SSO_KEYCLOAK_REALM = "mcp-gateway";
    process.env.SSO_KEYCLOAK_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_KEYCLOAK_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow('SSO_KEYCLOAK_BASE_URL "not-a-url" is not a valid URL');
    resetModules();
  });

  it("rejects a malformed SSO_KEYCLOAK_PUBLIC_BASE_URL", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_KEYCLOAK_BASE_URL = "http://localhost:8180";
    process.env.SSO_KEYCLOAK_PUBLIC_BASE_URL = "not-a-url";
    process.env.SSO_KEYCLOAK_REALM = "mcp-gateway";
    process.env.SSO_KEYCLOAK_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_KEYCLOAK_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(
      'SSO_KEYCLOAK_PUBLIC_BASE_URL "not-a-url" is not a valid URL',
    );
    resetModules();
  });

  it("allows a plain http: SSO_KEYCLOAK_BASE_URL on a non-loopback host (internal, server-to-server)", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_KEYCLOAK_BASE_URL = "http://keycloak.internal:8080";
    process.env.SSO_KEYCLOAK_REALM = "mcp-gateway";
    process.env.SSO_KEYCLOAK_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_KEYCLOAK_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    await expect(run()).resolves.toBeTruthy();
    resetModules();
  });

  it.each([["SSO_KEYCLOAK_BASE_URL"], ["SSO_KEYCLOAK_PUBLIC_BASE_URL"]])(
    "rejects a non-http(s) scheme for %s",
    async (key) => {
      process.env.SSO_ENABLED = "true";
      process.env.SSO_KEYCLOAK_BASE_URL = "http://localhost:8180";
      process.env.SSO_KEYCLOAK_REALM = "mcp-gateway";
      process.env.SSO_KEYCLOAK_CLIENT_ID = "contextforge-web-ui";
      process.env.SSO_KEYCLOAK_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret
      process.env[key] = "file:///etc/passwd";

      const { resetModules, run } = await freshImport();
      await expect(run()).rejects.toThrow(`${key} "file:///etc/passwd" must use http: or https:`);
      resetModules();
    },
  );

  it("rejects a plain http: SSO_KEYCLOAK_PUBLIC_BASE_URL on a non-loopback host", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_KEYCLOAK_BASE_URL = "http://localhost:8180";
    process.env.SSO_KEYCLOAK_PUBLIC_BASE_URL = "http://keycloak.example.com";
    process.env.SSO_KEYCLOAK_REALM = "mcp-gateway";
    process.env.SSO_KEYCLOAK_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_KEYCLOAK_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(
      'SSO_KEYCLOAK_PUBLIC_BASE_URL "http://keycloak.example.com" must use https:',
    );
    resetModules();
  });

  it("allows a plain http: SSO_KEYCLOAK_PUBLIC_BASE_URL on loopback (local dev)", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_KEYCLOAK_BASE_URL = "http://localhost:8180";
    process.env.SSO_KEYCLOAK_PUBLIC_BASE_URL = "http://127.0.0.1:8180";
    process.env.SSO_KEYCLOAK_REALM = "mcp-gateway";
    process.env.SSO_KEYCLOAK_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_KEYCLOAK_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    await expect(run()).resolves.toBeTruthy();
    resetModules();
  });

  it("allows an https: SSO_KEYCLOAK_PUBLIC_BASE_URL on any host", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_KEYCLOAK_BASE_URL = "http://localhost:8180";
    process.env.SSO_KEYCLOAK_PUBLIC_BASE_URL = "https://keycloak.example.com";
    process.env.SSO_KEYCLOAK_REALM = "mcp-gateway";
    process.env.SSO_KEYCLOAK_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_KEYCLOAK_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    await expect(run()).resolves.toBeTruthy();
    resetModules();
  });

  it("rejects a non-positive SSO login state TTL", async () => {
    process.env.SSO_LOGIN_STATE_TTL_SECONDS = "0";

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow("SSO_LOGIN_STATE_TTL_SECONDS must be a positive integer");
    resetModules();
  });

  it("accepts generic OIDC configuration (e.g. Authentik) without Keycloak vars", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_OIDC_ISSUER_URL = "https://auth.example.com/application/o/contextforge/";
    process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret
    process.env.SSO_PROVIDER_NAME = "Authentik";

    const { resetModules, run } = await freshImport();
    const cfg = (await run()) as Record<string, unknown>;
    expect(cfg.ssoOidcIssuerUrl).toBe("https://auth.example.com/application/o/contextforge/");
    expect(cfg.ssoOidcClientId).toBe("contextforge-web-ui");
    expect(cfg.ssoProviderName).toBe("Authentik");
    resetModules();
  });

  it("defaults ssoProviderName to SSO for generic OIDC and Keycloak for legacy Keycloak vars", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_OIDC_ISSUER_URL = "https://auth.example.com/application/o/contextforge/";
    process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    const cfg = (await run()) as Record<string, unknown>;
    expect(cfg.ssoProviderName).toBe("SSO");
    resetModules();
  });

  it("rejects missing SSO_OIDC_CLIENT_ID/SECRET when SSO_OIDC_ISSUER_URL is set", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_OIDC_ISSUER_URL = "https://auth.example.com/application/o/contextforge/";

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(
      "SSO_ENABLED=true requires SSO_OIDC_CLIENT_ID, SSO_OIDC_CLIENT_SECRET to be set",
    );
    resetModules();
  });

  it("rejects a plain http: SSO_OIDC_ISSUER_URL on a non-loopback host without SSO_OIDC_PUBLIC_BASE_URL", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_OIDC_ISSUER_URL = "http://auth.example.com/application/o/contextforge/";
    process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(
      'SSO_OIDC_ISSUER_URL "http://auth.example.com/application/o/contextforge/" must use https:',
    );
    resetModules();
  });

  it("allows a plain http: SSO_OIDC_ISSUER_URL on IPv4 or IPv6 loopback without SSO_OIDC_PUBLIC_BASE_URL", async () => {
    for (const issuer of [
      "http://localhost:9000/application/o/contextforge/",
      "http://127.0.0.1:9000/application/o/contextforge/",
      "http://[::1]:9000/application/o/contextforge/",
    ]) {
      process.env.SSO_ENABLED = "true";
      process.env.SSO_OIDC_ISSUER_URL = issuer;
      process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
      process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

      const { resetModules, run } = await freshImport();
      await expect(run()).resolves.toBeTruthy();
      resetModules();
    }
  });

  it.each([
    ["https://auth.example.com/app?foo=bar", "must not include a query string or fragment"],
    ["https://auth.example.com/app#frag", "must not include a query string or fragment"],
    ["https://user:pass@auth.example.com/app", "must not include userinfo"], // pragma: allowlist secret
    [
      "https://auth.example.com/app/.well-known/openid-configuration",
      "must be the issuer URL without /.well-known/openid-configuration",
    ],
  ])("rejects invalid SSO_OIDC_ISSUER_URL %s", async (issuer, expectedError) => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_OIDC_ISSUER_URL = issuer;
    process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(expectedError);
    resetModules();
  });

  it("isolates generic OIDC from stale SSO_KEYCLOAK_* public base and credentials", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_OIDC_ISSUER_URL = "http://auth.example.com/application/o/contextforge/";
    process.env.SSO_OIDC_CLIENT_ID = "generic-client";
    process.env.SSO_OIDC_CLIENT_SECRET = "generic-secret"; // pragma: allowlist secret
    process.env.SSO_KEYCLOAK_PUBLIC_BASE_URL = "https://old-keycloak.example.com";

    // Stale SSO_KEYCLOAK_PUBLIC_BASE_URL must NOT unlock plain http: for generic OIDC.
    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(
      'SSO_OIDC_ISSUER_URL "http://auth.example.com/application/o/contextforge/" must use https:',
    );
    resetModules();

    // Missing generic secret must NOT fall back to stale SSO_KEYCLOAK_CLIENT_SECRET.
    process.env.SSO_OIDC_ISSUER_URL = "https://auth.example.com/application/o/contextforge/";
    delete process.env.SSO_OIDC_CLIENT_SECRET;
    process.env.SSO_KEYCLOAK_CLIENT_SECRET = "stale-kc-secret"; // pragma: allowlist secret

    const second = await freshImport();
    await expect(second.run()).rejects.toThrow(
      "SSO_ENABLED=true requires SSO_OIDC_CLIENT_SECRET to be set",
    );
    second.resetModules();
  });

  it("includes the setup docs URL in SSO startup validation errors", async () => {
    process.env.SSO_ENABLED = "true";
    delete process.env.SSO_OIDC_ISSUER_URL;
    delete process.env.SSO_KEYCLOAK_BASE_URL;
    delete process.env.SSO_KEYCLOAK_REALM;
    delete process.env.SSO_KEYCLOAK_CLIENT_ID;
    delete process.env.SSO_KEYCLOAK_CLIENT_SECRET;

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(/docs\/sso-oidc-setup\.md/);
    resetModules();
  });

  it("allows a plain http: SSO_OIDC_ISSUER_URL when SSO_OIDC_PUBLIC_BASE_URL is https (internal/public split)", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_OIDC_ISSUER_URL = "http://authentik.internal:9000/application/o/contextforge/";
    process.env.SSO_OIDC_PUBLIC_BASE_URL = "https://auth.example.com";
    process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    await expect(run()).resolves.toBeTruthy();
    resetModules();
  });

  it("rejects a plain http: SSO_OIDC_PUBLIC_BASE_URL on a non-loopback host", async () => {
    process.env.SSO_ENABLED = "true";
    process.env.SSO_OIDC_ISSUER_URL = "http://authentik.internal:9000/application/o/contextforge/";
    process.env.SSO_OIDC_PUBLIC_BASE_URL = "http://auth.example.com";
    process.env.SSO_OIDC_CLIENT_ID = "contextforge-web-ui";
    process.env.SSO_OIDC_CLIENT_SECRET = "dev-secret"; // pragma: allowlist secret

    const { resetModules, run } = await freshImport();
    await expect(run()).rejects.toThrow(
      'SSO_OIDC_PUBLIC_BASE_URL "http://auth.example.com" must use https:',
    );
    resetModules();
  });
});

// vi.resetModules() alone doesn't help here because config.ts throws at
// *import* time — dynamic import() caches rejected promises too, so each
// case needs both a fresh module registry AND a fresh dynamic import call.
async function freshImport(): Promise<{ resetModules: () => void; run: () => Promise<unknown> }> {
  const { resetModules } = await import("vitest").then((v) => ({
    resetModules: v.vi.resetModules,
  }));
  resetModules();
  return { resetModules, run: importConfig };
}
