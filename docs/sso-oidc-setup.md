# Generic OIDC SSO Setup (Authentik, Okta, Auth0, Dex, etc.)

The BFF supports any standards-compliant OpenID Connect provider that publishes
`/.well-known/openid-configuration` and signs ID tokens with `RS256` (PKCE
authorization-code flow).

## Environment Variables

```env
SSO_ENABLED=true
SSO_OIDC_ISSUER_URL=https://auth.example.com/application/o/contextforge/
SSO_OIDC_CLIENT_ID=contextforge-web-ui
SSO_OIDC_CLIENT_SECRET=your-client-secret
SSO_OIDC_SCOPES=openid profile email
SSO_PROVIDER_NAME=Authentik
```

- `SSO_OIDC_ISSUER_URL`: Full OIDC issuer URL (with or without trailing slash,
  or the full `/.well-known/openid-configuration` URL).
- `SSO_OIDC_PUBLIC_BASE_URL` *(optional)*: Set when the BFF reaches the IdP over
  an internal address (e.g. `http://authentik-server.infra.svc:9000/...`) while
  browsers must be redirected to a public `https://` origin.
- `SSO_PROVIDER_NAME` *(optional)*: Label shown on the login button
  (`Sign in with <SSO_PROVIDER_NAME>`). Defaults to `SSO` for generic OIDC, or
  `Keycloak` when configured via legacy `SSO_KEYCLOAK_*` variables.

## Authentik Example

1. In Authentik, create an **OAuth2/OpenID Provider** (Client type:
   `Confidential`, Signing Key: RS256 certificate) and attach it to an
   Application (e.g. slug `contextforge`).
2. Add the BFF callback URL as an allowed Redirect URI:
   ```text
   https://<your-web-ui-host>/auth/sso/callback
   ```
3. Ensure the `email` scope mapping emits both `email` and `email_verified: true`.
4. Configure the upstream ContextForge API so it trusts the provider's tokens
   for API authentication (same requirement as `docs/sso-keycloak-setup.md`).
