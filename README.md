# yuheng-web

[English](README.md) | [中文](README.zh-CN.md)

React management console for Yuheng gateways, API definitions, releases, MCP and LLM configuration. All first-party modules start at **0.0.1**.

## Pages and capabilities

| Area | Routes and function |
|---|---|
| Overview | `/dashboard`: management summaries. |
| Gateway groups | `/yuheng-groups` and group detail pages: inspect groups, edit route/policy drafts, validate changes and inspect releases. |
| API governance | `/applications`, `/interface-catalog`, `/operations/:operationId`, `/openapi-sync`: applications/credentials, interface definitions, operation details and synchronization state. |
| Release management | Group release/history/detail routes: compare revisions, inspect publication results, retry and roll back. |
| MCP | `/mcp/servers`, `/mcp/servers/:groupId/:serverId`: Pinned Tianshu SI versions, API-to-tool mappings, and access publication. Tasks and approvals use the MCP execution Resource. |
| LLM | `/llm/configuration`: configure model channels and model policies. |
| Observability | `/observability/traces`, `/audit`: trace queries and management audit. |

See [route definitions](src/app/App.tsx), [feature modules](src/features/) and [typed API clients](src/api/). The console manages access through Yuheng Admin. Tianshu owns MCP definitions and the MCP execution service owns runtime tasks and approvals. [Yuheng Admin](https://github.com/Stellar-Enclosure/yuheng-service) Knowledge/Wiki pages are owned by [yaoguang-web](https://github.com/Stellar-Enclosure/yaoguang-web).

Use PUBLIC OAuth with S256 PKCE. The console keeps short-lived, Resource-scoped Bearer grants in memory and sends business requests directly to the approved HTTPS API.

## Browser authorization and static deployment

Set `VITE_YUHENG_OAUTH_CONFIG` at build time. Its JSON fields are `webOrigin`, `activeResource` and `workspaces`. Configure the approved primary registration under `workspaces.yuheng`. Optional `workspaces.yaoguang`, `workspaces.mcp-runtime` and `workspaces.tianshu` use distinct Resource identifiers and API bases. The console matches secondary grants to the current issuer, tenant and subject before sending a request. Each entry binds `id`, `issuer`, `tenantId`, `clientId`, `resource`, `apiBaseUrl`, `scopes`, `authorizationEndpoint`, `tokenEndpoint`, `jwksUri`, `browserBound`, `redirectUri`, and optional `popupRedirectUri`. The active registration is a Yuheng registration ID. Configure popup URIs for the execution and Tianshu registrations. The Tianshu registration requests `TIANSHU_SI_READ`. An optional `tianshuConsoleUrl` supplies the approved HTTPS base for links to the SI catalog and resource detail. End the base with `/`.

Set `VITE_BASE_PATH` at build time and set `APP_BASE_PATH` to the same prefix in the container. Register exact `/auth/oidc/callback/<id>` and optional `/auth/oidc/popup/<id>` under that prefix. A blocked embedded login offers the approved standalone entry. Set `VITE_PERMISSION_NAMESPACE` and `VITE_PERMISSION_ENVIRONMENT` to the deployed permission catalog scope. The Resource API must expose `ETag` and `Retry-After` to the browser through CORS for URL state workflows.

## Build and test

Requires Node 24 and npm 11. After the SDKs are published:

```bash
npm ci
npm run build
npm test -- --run
```

For the initial release before npm publication, clone `web-sdk` next to this repository:

```bash
node ../web-sdk/scripts/verify-consumers.mjs \
  --workspace "$(cd .. && pwd)" \
  --cache "$HOME/.npm" \
  --output "$(cd ../web-sdk && pwd)/dist/npm-release" \
  --consumer yuheng-web --phase verify --online true
```

The verifier uses actual pack checksums and official registry addresses in the committed lock, then validates offline installation. It never publishes packages.

## Application delivery (no package publication)

This repository is a frontend application, not a library. Its `package.json` remains `private: true`; do not publish it to npm or Maven Central. Publish only the reusable packages owned by [web-sdk](https://github.com/Stellar-Enclosure/web-sdk#publish-to-npmjs).

```bash
npm ci
npm test
npm run build
```

Deploy the resulting `dist/` directory as static application assets. Before the first SDK publication, use the Build section's local consumer verification instead of `npm ci` against the public registry. These commands do not start a server.

## Browser regression

`npm run e2e` starts Vite on `127.0.0.1:4173`. Chromium exercises synthetic HTTPS origins, PUBLIC Code/S256 and separate API Resource tokens. The suite scripts Yuheng URL acceptance and observations, Tianshu version selection, and MCP task and approval requests.

Use `npm run e2e -- --config=playwright.integration.config.ts --list` to discover the deployed Cilium browser check. Run it only with approved isolated deployment inputs, `XINGYUAN_ISOLATED_INTEGRATION=true` and `XINGYUAN_CILIUM_BROWSER_MANIFEST` pointing to the owner-only manifest. The manifest supplies `schemaVersion: 1`, `webUrl` ending in `/dashboard`, `apiBaseUrl`, `issuer`, `tenantId`, `clientId`, `resource`, `callbackUrl`, `scopes`, and an isolated `username` and `passwordFile` under the manifest directory. The browser uses its normal TLS trust store. The original Xingyuan manifest continues to select historical integration and CLI verification.

## Compatibility and publication

Java packages/classes, Bean names, configuration keys, OAuth/RPC identities, APIs, and database ownership are retained. Existing SQL and DDL history are copied byte for byte. Artifact/build versions and necessary build paths change. A successful build does not imply application startup or live infrastructure acceptance.

Git pushes run validation only. Central and npm publication are separate user actions. CI defaults to initial source bootstrap; after publication set `STELLAR_USE_SOURCE_BOOTSTRAP=false` to consume published artifacts directly. Private organizations may supply the Actions secret `STELLAR_ENCLOSURE_READ_TOKEN` with repository read access.

Original MIT/LGPL licenses and author attribution are preserved.

## Permission manifest builds and controlled delivery

`npm run build` uses the explicit SDK tool checkout to prepare the digest-pinned RBAC contract, scan and validate all declared modules, typecheck, and build Vite assets. It writes a FULL manifest and artifact record under `.generated/permissions/`, and embeds matching build identifiers in `dist/permission-build.json`. A failed build removes its current success evidence. The frontend owns its APP/MENU/PAGE/COMPONENT/BUTTON declarations; API and FIELD entries reference backend definitions. Form writes require the current identity snapshot, matching field catalog, backend `inputBinding`, and the field's write expression.

For local source verification, provide absolute reviewed paths. The current `permission-toolchain.local.lock.json` has mode `LOCAL_UNCOMMITTED`; it permits offline validation and rejects online registration and distribution. `PAC_CONTRACT_ARTIFACT` must name the exact JAR whose SHA-256 is recorded by that lock. These variables contain paths and build metadata only.

```sh
export PAC_SDK_DIR=/absolute/path/to/web-sdk
export PAC_TOOLCHAIN_LOCK="$PWD/permission-toolchain.local.lock.json"
export PAC_CONTRACT_ARTIFACT=/absolute/path/to/reviewed-permission-contract.jar
npm ci --offline --ignore-scripts
npm run typecheck
npm test -- --run --testTimeout=15000
npm run build
python3 scripts/permission-ci.test.py
node "$PAC_SDK_DIR/scripts/permissions/ci.mjs" --phase validate \
  --lock "$PAC_TOOLCHAIN_LOCK" --manifest .generated/permissions/manifest-v1.json \
  --evidence .generated/permissions/artifact-record.json --artifact dist \
  --output-dir .generated/permission-ci
```

Install the same reviewed SDK tarballs into the npm cache before `npm ci --offline`; use `web-sdk/scripts/verify-consumers.mjs --phase prepare` and then `--phase verify` for the six-consumer lock/integrity check. An npm cache or an offline source build is not npm registry publication.

CI requires a real `permission-toolchain.lock.json` in `PINNED_COMMIT` mode, a clean SDK checkout at its exact commit, and a digest-matching RC artifact. No immutable toolchain pin or target account is fabricated in this working tree. Configure the non-secret `permission-targets.json` with the exact scope, producer, issuer, client and allowed service scopes before enabling delivery. Namespace/environment build settings must match the deployed authorization snapshot.

The normal GitHub/GitLab pipelines perform offline checks and package artifact evidence. Pull requests receive no registration credential. The separate protected delivery phase explicitly chooses `register` or `activate`; registration uses one stable operation ID, and pending/unknown outcomes remain exit code 6 and must be queried with that same ID. Registration does not grant roles or activate a version. Activation consumes the exact successful build plus fresh trusted deployment/readiness evidence and the complete producer selection with existing qualification IDs. The server independently rechecks scope, ownership, revisions and qualification. Keep credentials in protected owner-only files; do not place them in command arguments, manifests, reports or source.

Local unit/build evidence does not prove PostgreSQL migrations, browser/SSO behavior, deployed artifact readiness, real CI runs, or remote registration/activation. Those require the separately prepared environment. None of these commands starts an application, database, container or browser.

GitLab activation additionally requires protected `PERMISSION_DEPLOYMENT_JOB_NAME` (the exact name of a separate successful deployment job) and `PERMISSION_GITLAB_READ_TOKEN_FILE` (an absolute owner-only file containing a `read_api` token). Deployment evidence includes `gitlab: {projectId, pipelineId, jobId}` using decimal strings from the current project. The adapter reads that job and successful pipeline from the configured GitLab API, checks the current protected ref/commit and fresh readiness, and compares the original `permission-deployment.json` job artifact with the local proof. The API must share the `CI_SERVER_URL` HTTPS origin; artifact CDN redirects never receive the API token. These external variables and deployment jobs still require environment configuration and verification.
