# 私有服务运行时

## 职责

服务运行时让公开框架承载当前所选工作区中的私有 API，同时保持网页构建产物仍为纯静态 `<distRoot>/`。

## 目录边界

| 路径 | 职责 |
| --- | --- |
| `src/server/api-server.mjs` | 通用 HTTP、路由发现、健康检查和错误边界 |
| `scripts/api-server.mjs` | 读取环境变量并启动宿主 |
| `<workspaceRoot>/services/<service>/` | 不属于单个页面模块的私有服务 |
| `<contentDir>/<功能名>/server/index.mjs` | 自动发现的功能 API |
| `<workspaceRoot>/modules/<module>/server/` | 可通过 `serverEntry` 指定的模块级入口 |
| `<workspaceRoot>/storage/` | 数据库、缓存和任务状态；不进入 Git 或 `<distRoot>/` |

## 服务发现

全局服务通过 `<workspaceRoot>/services/<id>/config.json` 声明：

```json
{
  "id": "example",
  "entry": "./index.mjs",
  "enabled": true
}
```

页面模块在 `config.json` 中设置 `"runtime": "server"` 后，宿主按以下顺序选择服务入口。

1. 跳过 `publish: false` 和非 `public` 模块。`private` 仅控制导航。全局服务仍由自身的 `enabled` 控制。
2. 使用 [module-paths.mjs](../../../src/core/module-paths.mjs) 解析 `contentDir` 和 `exclude`。排除功能根目录会停用其入口，排除功能内部文件或子目录仅影响静态站点。
3. 省略 `serverEntry` 时，默认扫描 `<contentDir>/<功能名>/server/index.mjs`。`routeMode: "feature"` 使用与构建共用的功能根目录清单，在每个同名 HTML 入口旁查找 `server/index.mjs`。跳过停发分类、停发功能及符号链接。
4. 显式配置 `serverEntry` 时，只加载该入口。若它位于被停发的功能目录内，则不加载任何入口。宿主无法判断自定义汇总入口内部导入的路由归属，按功能停发时应迁移到自动发现。

需要保留旧式模块级入口时可使用以下配置。

```json
{
  "runtime": "server",
  "serverEntry": "./server/index.mjs"
}
```

入口必须导出 `createRoutes(context)`，返回具有 `method`、`path` 和 `handle` 的路由。宿主拒绝越过服务或模块目录的入口路径以及重复路由。

## 运行模式

- `static`：Markdown/HTML 在构建期生成静态页面，默认模式。
- `client`：页面仍进入 `<distRoot>/`，浏览器执行客户端逻辑。
- `server` 模块按发布规则生成页面，独立的 API 宿主在启动时加载服务入口。发布范围变化后重新构建页面并重启宿主。

## 部署

Nginx 只公开 `<distRoot>/`，把 `/api/` 反向代理到默认监听 `127.0.0.1:4174` 的 `npm run api`。服务入口和 `<workspaceRoot>/storage/` 不能由 Nginx 静态发布。

本地开发和预览也将同源 `/api/` 请求转发到回环地址的 API 宿主。设置 `OPENWORKSPACE_API_PORT` 可指定本地端口。

## 安全边界

- 当前所选工作区是可信但私有的可执行扩展来源，不加载第三方不可信服务。
- 密钥只来自环境变量，不写入配置或浏览器产物。
- 管理接口必须独立认证；数据库和服务代码不进入 `<distRoot>/`。
- 命令执行使用固定可执行文件和参数，不接受客户端命令文本。

工作区与生成目录解析行为见[工作区与生成目录选择 spec](../../specs/workspace-selection.md)。
