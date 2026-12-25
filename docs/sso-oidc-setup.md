# Generic OIDC SSO Setup (Authentik, Okta, Auth0, Dex, etc.)

The BFF supports OpenID Connect providers that publish
`/.well-known/openid-configuration`, support the authorization-code flow with
PKCE (`S256`) and `client_secret_post` token-endpoint authentication, sign ID
tokens with `RS256`, and issue JWT access tokens accepted by the upstream
ContextForge gateway.

## 1. BFF Environment Variables

```env
SSO_ENABLED=true
SSO_OIDC_ISSUER_URL=https://auth.example.com/application/o/contextforge/
SSO_OIDC_CLIENT_ID=contextforge-web-ui
SSO_OIDC_CLIENT_SECRET=your-client-secret
SSO_OIDC_SCOPES=openid profile email
SSO_PROVIDER_NAME=Authentik
```

- `SSO_OIDC_ISSUER_URL`: Exact OIDC Issuer Identifier (do **not** append
  `/.well-known/openid-configuration`, query parameters, or fragments). Must use
  `https://` (plain `http://` is only allowed on loopback or when
  `SSO_OIDC_PUBLIC_BASE_URL` is set for an internal/public split). When no split
  is configured, the `issuer` returned by discovery must match this value
  exactly (including any trailing slash) per OIDC Discovery §4.3.
- `SSO_OIDC_PUBLIC_BASE_URL` _(optional)_: Set when the BFF reaches the IdP over
  an internal address (e.g. `http://authentik-server.infra.svc:9000/...`) while
  browsers must be redirected to a public `https://` origin. When set, the BFF
  rewrites `authorization_endpoint` to this public origin and back-channel
  endpoints (`token_endpoint`, `jwks_uri`, `end_session_endpoint`) to the
  internal origin of `SSO_OIDC_ISSUER_URL`. When unset, discovered back-channel
  endpoints are used as-is (supporting providers such as Google or AWS Cognito
  whose token/JWKS hosts differ from the issuer host).
- `SSO_PROVIDER_NAME` _(optional)_: Label shown on the login button
  (`Sign in with <SSO_PROVIDER_NAME>`). Defaults to `SSO` for generic OIDC, or
  `Keycloak` when configured via legacy `SSO_KEYCLOAK_*` variables.

## 2. Register the BFF as an OIDC Client (Authentik Example)

1. In Authentik, create an **OAuth2/OpenID Provider** (Client type:
   `Confidential`, Signing Key: RS256 certificate) and attach it to an
   Application (e.g. slug `contextforge`).
2. Add the BFF callback URL as an allowed Redirect URI:
   ```text
   https://<your-web-ui-host>/auth/sso/callback
   ```
3. Ensure the `email` scope mapping emits both `email` and `email_verified: true`.

## 3. Trust Provider Tokens for the Gateway's REST API

The BFF forwards the IdP-issued access token as the bearer token on every
proxied `/api/*` request. For the upstream ContextForge gateway to accept those
tokens:

1. **Enable external bearer-token auth on the gateway** by setting
   `SSO_API_TOKEN_AUTH_ENABLED=true`.
2. **Create a gateway SSO provider row for this issuer**, either via the
   gateway's generic-OIDC environment variables (`SSO_GENERIC_*`) or via the
   admin API:
   ```bash
   curl -s -X POST -H "Authorization: Bearer <gateway admin token>" \
     -H "Content-Type: application/json" \
     -d '{
       "id": "authentik",
       "name": "authentik",
       "display_name": "Authentik",
       "provider_type": "oidc",
       "client_id": "<gateway or BFF client id>",
       "client_secret": "<client secret>",
       "authorization_url": "https://auth.example.com/application/o/authorize/",
       "token_url": "https://auth.example.com/application/o/token/",
       "userinfo_url": "https://auth.example.com/application/o/userinfo/",
       "issuer": "https://auth.example.com/application/o/contextforge/",
       "jwks_uri": "https://auth.example.com/application/o/contextforge/jwks/"
     }' \
     <gateway-url>/auth/sso/admin/providers
   ```
   (Confirm the provider's `id` with `GET <gateway-url>/auth/sso/admin/providers`
   if it was bootstrapped from `SSO_GENERIC_PROVIDER_ID`.)
3. **Mark that provider trusted for API auth with a dedicated
   `api_audience`** (prefer a resource-specific audience distinct from the OIDC
   `client_id` whenever your IdP supports it, so ID tokens cannot satisfy the
   gateway's access-token validation policy):
   ```bash
   curl -s -X PUT -H "Authorization: Bearer <gateway admin token>" \
     -H "Content-Type: application/json" \
     -d '{"trusted_for_api_auth": true, "api_audience": "<gateway-api-audience>"}' \
     <gateway-url>/auth/sso/admin/providers/<provider-id>
   ```
4. **JWT access tokens are required**: the provider must issue **JWT** access
   tokens (not opaque tokens) containing an `aud` claim matching
   `api_audience`. Note that some providers — such as Auth0 — only issue JWT
   access tokens when a custom `audience` parameter is sent on the authorize
   request, which this BFF does not currently send.

## Provider Compatibility Notes

- **Authentik**:
  - Include `offline_access` in `SSO_OIDC_SCOPES` (e.g.
    `openid profile email offline_access`) if you want Authentik to issue
    refresh tokens for automatic session renewal.
  - **Known compatibility issue (Authentik 2026.8.5)**: Authentik's
    `IDToken.to_access_token()` copies the OIDC `nonce` claim into JWT access
    tokens issued via the authorization-code flow. Gateway versions that reject
    bearer tokens containing `nonce` (as an ID-token safeguard) will return HTTP
    `401` after successful OIDC login. Keep OIDC `nonce` validation enabled and
    verify gateway/IdP token compatibility before enabling in production.
