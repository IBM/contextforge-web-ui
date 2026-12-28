// Location: ./client/server/src/lib/oidc-discovery.ts
// Copyright contributors to the MCP-CONTEXT-FORGE project
// SPDX-License-Identifier: Apache-2.0
//
// Fetches and caches the OIDC provider's discovery document
// (.well-known/openid-configuration), so the login/callback routes never
// hardcode provider endpoint URLs.

import type { FastifyBaseLogger } from "fastify";

import { config, LOOPBACK_HOSTS } from "../config.js";

// Provider endpoints don't change at runtime; re-fetching on every
// login would just be a wasted round trip.
const DISCOVERY_CACHE_TTL_MS = 60 * 60 * 1000; // 1h

// A hung discovery fetch must not hold /auth/sso/login open indefinitely --
// same rationale as upstream-login.ts's UPSTREAM_LOGIN_TIMEOUT_MS.
const DISCOVERY_FETCH_TIMEOUT_MS = 5000;

export interface OidcDiscoveryDocument {
  issuer: string;
  // Browser-redirect target -- rewritten to ssoOidcPublicBaseUrl when configured.
  authorizationEndpoint: string;
  // Server-to-server only -- rewritten to internalBaseUrl when configured. Not
  // every OIDC provider advertises this.
  endSessionEndpoint?: string;
  // Server-to-server only -- rewritten to internalBaseUrl when an internal/public
  // split or legacy Keycloak base URL is configured; otherwise trusted as-discovered.
  tokenEndpoint: string;
  jwksUri: string;
}

export class OidcDiscoveryError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "OidcDiscoveryError";
  }
}

let cached: { document: OidcDiscoveryDocument; fetchedAt: number } | undefined;
// De-dupes concurrent callers hitting a cold/expired cache into one fetch,
// instead of each firing its own request at the OIDC provider (thundering herd).
let inFlight: Promise<OidcDiscoveryDocument> | undefined;

type DiscoveryLogger = Pick<FastifyBaseLogger, "warn">;

/**
 * Fetches and caches the discovery document. Throws OidcDiscoveryError on
 * failure -- callers turn that into a clean response, not an unhandled 500.
 */
export async function getDiscoveryDocument(log?: DiscoveryLogger): Promise<OidcDiscoveryDocument> {
  if (cached && Date.now() - cached.fetchedAt < DISCOVERY_CACHE_TTL_MS) {
    return cached.document;
  }

  if (!inFlight) {
    inFlight = fetchDiscoveryDocument(log)
      .then((document) => {
        cached = { document, fetchedAt: Date.now() };
        return document;
      })
      .finally(() => {
        inFlight = undefined;
      });
  }

  return inFlight;
}

interface DiscoveryTarget {
  discoveryUrl: string;
  internalBaseUrl: string | undefined;
  requireHttpsAuthEndpoint: boolean;
  requireHttpsBackChannel: boolean;
}

function resolveDiscoveryTarget(): DiscoveryTarget {
  if (!config.ssoEnabled) {
    throw new OidcDiscoveryError("SSO is not configured");
  }
  if (config.ssoOidcIssuerUrl) {
    const normalized = config.ssoOidcIssuerUrl.replace(/\/+$/, "");
    return {
      discoveryUrl: `${normalized}/.well-known/openid-configuration`,
      // Only rewrite back-channel endpoints when the BFF dials an internal origin
      // (internal/public split). Otherwise trust the discovered endpoints as-is:
      // providers such as Google and AWS Cognito serve token/JWKS on a different
      // host from their issuer.
      internalBaseUrl: config.ssoOidcPublicBaseUrl ? new URL(normalized).origin : undefined,
      requireHttpsAuthEndpoint: true,
      requireHttpsBackChannel: !config.ssoOidcPublicBaseUrl,
    };
  }
  if (config.ssoKeycloakBaseUrl && config.ssoKeycloakRealm) {
    const base = config.ssoKeycloakBaseUrl.replace(/\/+$/, "");
    return {
      discoveryUrl: `${base}/realms/${encodeURIComponent(config.ssoKeycloakRealm)}/.well-known/openid-configuration`,
      internalBaseUrl: base,
      requireHttpsAuthEndpoint: Boolean(config.ssoOidcPublicBaseUrl),
      requireHttpsBackChannel: false,
    };
  }
  throw new OidcDiscoveryError(
    "SSO is misconfigured — see https://github.com/IBM/contextforge-web-ui/blob/main/docs/sso-oidc-setup.md",
  );
}

async function fetchDiscoveryDocument(log?: DiscoveryLogger): Promise<OidcDiscoveryDocument> {
  const {
    discoveryUrl: url,
    internalBaseUrl,
    requireHttpsAuthEndpoint,
    requireHttpsBackChannel,
  } = resolveDiscoveryTarget();

  let response: Response;
  try {
    // AbortSignal.timeout() needs Node >=17.3; .nvmrc/package.json pin >=22.
    response = await fetch(url, { signal: AbortSignal.timeout(DISCOVERY_FETCH_TIMEOUT_MS) });
  } catch (err) {
    throw new OidcDiscoveryError(`OIDC discovery request failed: ${url}`, { cause: err });
  }

  if (!response.ok) {
    throw new OidcDiscoveryError(`OIDC discovery returned ${response.status} for ${url}`);
  }

  let rawBody: unknown;
  try {
    rawBody = await response.json();
  } catch (err) {
    throw new OidcDiscoveryError(`OIDC discovery returned a non-JSON body: ${url}`, {
      cause: err,
    });
  }

  if (rawBody === null || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    throw new OidcDiscoveryError(`OIDC discovery returned a non-object JSON body: ${url}`);
  }
  const body = rawBody as Record<string, unknown>;

  const issuer = requireStringField(body, "issuer", url);

  // OIDC Discovery §4.3: for generic SSO_OIDC_ISSUER_URL, the returned issuer
  // must match the configured Issuer Identifier exactly (including any trailing
  // slash) unless an internal/public split is in use (where the internal dial
  // host legitimately differs from the public issuer). The legacy Keycloak path
  // continues to trust the discovered issuer because KC_HOSTNAME commonly
  // differs from SSO_KEYCLOAK_BASE_URL.
  if (config.ssoOidcIssuerUrl && issuer !== config.ssoOidcIssuerUrl) {
    if (!config.ssoOidcPublicBaseUrl) {
      throw new OidcDiscoveryError(
        `Discovered issuer "${issuer}" does not match SSO_OIDC_ISSUER_URL`,
      );
    }
    log?.warn(
      { discoveredIssuer: issuer, configuredIssuerUrl: config.ssoOidcIssuerUrl },
      "Discovered OIDC issuer differs from SSO_OIDC_ISSUER_URL (expected with internal/public split)",
    );
  }

  const authorizationEndpoint = requireStringField(body, "authorization_endpoint", url);
  const tokenEndpoint = requireStringField(body, "token_endpoint", url);
  const jwksUri = requireStringField(body, "jwks_uri", url);
  const endSessionEndpoint = optionalStringField(body, "end_session_endpoint");

  return {
    issuer,
    authorizationEndpoint: resolveEndpointUrl(
      authorizationEndpoint,
      config.ssoOidcPublicBaseUrl,
      "authorization_endpoint",
      requireHttpsAuthEndpoint,
    ),
    tokenEndpoint: resolveEndpointUrl(
      tokenEndpoint,
      internalBaseUrl,
      "token_endpoint",
      requireHttpsBackChannel,
    ),
    jwksUri: resolveEndpointUrl(jwksUri, internalBaseUrl, "jwks_uri", requireHttpsBackChannel),
    endSessionEndpoint:
      endSessionEndpoint &&
      resolveEndpointUrl(
        endSessionEndpoint,
        internalBaseUrl,
        "end_session_endpoint",
        requireHttpsBackChannel,
      ),
  };
}

function requireStringField(body: Record<string, unknown>, field: string, url: string): string {
  const value = optionalStringField(body, field);
  if (!value) {
    throw new OidcDiscoveryError(`OIDC discovery document missing "${field}": ${url}`);
  }
  return value;
}

function optionalStringField(body: Record<string, unknown>, field: string): string | undefined {
  const value = body[field];
  return typeof value === "string" && value ? value : undefined;
}

// Validates a discovered endpoint URL (and optionally swaps only
// scheme+host+port to targetBase, keeping the discovered path) before caching.
function resolveEndpointUrl(
  endpoint: string,
  targetBase: string | undefined,
  fieldName: string,
  requireHttps: boolean,
): string {
  let resolved: URL;
  try {
    resolved = new URL(endpoint);
  } catch (err) {
    throw new OidcDiscoveryError(
      `OIDC discovery returned a malformed ${fieldName}: "${endpoint}"`,
      { cause: err },
    );
  }

  if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
    throw new OidcDiscoveryError(
      `OIDC discovery ${fieldName} "${endpoint}" must use http: or https:`,
    );
  }

  if (targetBase) {
    try {
      const target = new URL(targetBase);
      resolved.protocol = target.protocol;
      resolved.hostname = target.hostname;
      resolved.port = target.port;
    } catch (err) {
      throw new OidcDiscoveryError(`OIDC discovery failed to rewrite ${fieldName}: "${endpoint}"`, {
        cause: err,
      });
    }
  }

  if (requireHttps && resolved.protocol !== "https:" && !LOOPBACK_HOSTS.has(resolved.hostname)) {
    throw new OidcDiscoveryError(
      `OIDC discovery ${fieldName} "${resolved.toString()}" must use https: (http: only allowed for localhost/127.0.0.1)`,
    );
  }

  return resolved.toString();
}
