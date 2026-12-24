# 模块导航可见性与静态发布

- Status: Implemented
- Updated: 2026-12-21

## 目标

- 模块可以隐藏工具栏入口，但继续生成静态页面供直接 URL 访问。
- 模块可以显式关闭发布，不生成到 `<distRoot>/`。
- 导航可见性与静态发布相互独立，避免用隐藏入口冒充访问控制。

## 行为要求

1. `private` 默认为 `false`；设为 `true` 时，模块不出现在桌面或移动端工具栏，但页面和静态资源仍正常生成。
2. `publish` 默认为 `true`；设为 `false` 时，模块不生成页面、导航或静态资源路由。
3. `private: true` 不提供认证或保密能力，知道 URL 的任何访问者仍可打开模块。
4. `access: "authenticated"` 和 `access: "allowlist"` 在认证运行时完成前仍不进入静态构建，不受 `publish: true` 影响。
5. `defaultModule` 必须指向一个实际进入静态发布的模块。
6. 模块可通过 `exclude` 指定相对于 `contentDir` 的具体文件或目录，默认为空数组。目录项递归排除后代。匹配保留完整路径段边界，支持中文、前导 `./` 和目录末尾的斜杠。
7. 扫描时跳过排除项，目录树按剩余内容折叠。页面路由、JSON 索引、自动首页和原始资源路由共用相同的排除范围。
8. 配置的首页或图标命中排除项时，构建报错并指出冲突字段。已发布 Markdown 引用被排除的本地图片时，构建报错并指出文章和图片。
9. 默认将 `<contentDir>/<功能名>/` 直属的 `server/`、`test/`、`storage/` 及其后代排除在所有静态发布路径之外。按路径层级和目录名匹配，同名普通文件、`testing/` 和 `assets/test/` 等仍可发布。
10. `htmlRoutes` 和 `htmlLabels` 的源路径命中显式 `exclude` 时保留配置并跳过映射。移除排除项后恢复原网址和显示名。其他无效映射仍导致构建失败。
11. API 宿主只加载 `publish: true`、`access: "public"` 且 `runtime: "server"` 的模块。`private: true` 不停用 API。未配置 `serverEntry` 时自动发现各功能的 `server/index.mjs`，允许没有入口。
12. 整个功能目录被排除时，在导入前跳过其入口。只排除单个文件或功能下的子目录不会关闭 API。显式 `serverEntry` 取代自动发现，直接指向被停发功能时也跳过。模块级自定义汇总入口自行管理其内部导入。

## 验收条件

- `routeMode: "feature"` 递归识别同名 HTML 入口。分类和功能直属的 `server/`、`test/`、`storage/` 不进入静态发布或功能发现。进入功能后停止向下发现子功能。排除分类会同时停发后代页面、资源和自动发现的服务。

- `private: true, publish: true` 的模块首页 URL 会生成，但模块导航中没有对应链接。
- `publish: false` 的模块不会出现在构建路由和资源路由中。
- 未配置两个字段的旧模块保持原有公开展示和静态发布行为。
- 单个功能停发后，其页面、索引项、附件与自动发现的路由同时消失。其他功能继续工作。移除排除项、重新构建并重启 API 后恢复。
- 自动发现不跟随符号链接，拒绝越界路径和重复路由。已有入口独占加载，旧配置中显式排除 `<功能名>/server` 不影响注册。

实现结构见[内容与路由管线](../architecture/modules/content-pipeline.md)和[工作区 UI](../architecture/modules/workspace-ui.md)。
