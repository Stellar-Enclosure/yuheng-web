# Yuheng Admin Web

[English](README.md) | [Yuheng 服务端](https://github.com/Stellar-Enclosure/yuheng-service/blob/main/README.zh-CN.md)

Yuheng Admin Web 是独立的 React 管理控制台。玉衡 Admin 负责接入管理，天枢维护 MCP 定义与版本，MCP 执行服务处理任务和审批。

## 功能页面

| 领域 | 页面与功能 |
|---|---|
| 运行概览 | `/dashboard`：管理概览 |
| 网关治理 | `/yuheng-groups` 及详情：分组、路由/策略草稿、校验与版本发布 |
| 接口治理 | `/applications`、`/interface-catalog`、`/operations/:operationId`、`/openapi-sync`：应用/凭据、接口与 OpenAPI 同步 |
| 发布 | 分组版本列表/详情：差异、状态、重试与回滚 |
| MCP | `/mcp/servers`、Server 工作台：选择天枢版本，维护 API-to-tool 映射，校验接入发布 |
| LLM | `/llm/configuration`：渠道与模型策略 |
| 可观测 | `/observability/traces`、`/audit`：调用与管理审计 |

路由以 [src/app/App.tsx](src/app/App.tsx) 为准。知识库与 Wiki 已由 [yaoguang-web](https://github.com/Stellar-Enclosure/yaoguang-web) 维护；本管理台可独立部署或通过 `VITE_BASE_PATH` 挂载到 Portal。

## 浏览器直连与授权

玉衡使用 PUBLIC OAuth 和 S256 PKCE。配置 `VITE_YUHENG_OAUTH_CONFIG` 固定 issuer、客户端、受众、API base 和精确回调。MCP 执行服务和天枢目录分别授权。天枢目录注册使用 `TIANSHU_SI_READ`，可配置 `tianshuConsoleUrl` 跳转到定义维护页。完整字段见 [浏览器授权与部署](README.md#browser-authorization-and-static-deployment)。

在子路径部署时，使容器的 `APP_BASE_PATH` 和构建时的 `VITE_BASE_PATH` 一致。入口提供静态资源、回调和健康检查。URL 状态以 Cilium 当前证据为准，历史 Engine ACK 供审计。

## 开发

```bash
npm ci
npm run typecheck
npm test -- --run
npm run lint
npm run build
```

Vite 开发入口仅服务页面和静态资源。认证和 API 调用使用批准的 HTTPS origin。

`npm run e2e` 启动绑定 `127.0.0.1:4173` 的 Vite 进程。Chromium 使用合成 HTTPS origin 和签名测试授权，覆盖玉衡 URL 状态、天枢 SI 引用和独立 MCP 执行授权。

## 运行时配置

跨源时由授柄与 Resource 服务配置准确 CORS 范围。

## 独立仓库发布

发布范围、前置配置、校验与发布命令见 [仓库 README](README.md#application-delivery-no-package-publication)。应用和测试示例不发布到 Maven Central，前端站点保持 `private: true`。
