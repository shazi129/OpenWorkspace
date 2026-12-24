# 模块自动索引首页

- Status: Implemented
- Updated: 2026-12-21

## 目标

- 在模块没有自定义首页时，根据公开内容自动生成模块首页。
- 为每个已发布模块生成精简的内容元数据索引。
- 按创建时间从近到远分页展示 Markdown 和 HTML，并支持标题搜索与标签筛选。
- 保持已有 `index.md` 和显式首页路径兼容。

## 行为要求

`index.type: "catalog"` 显式启用可搜索分类首页，覆盖模块根 `index.md`。复用目录树分组，不显示空分类。搜索标题、简介、分类和标签。`feature` 模式读取 HTML 的 `title`、`meta[name=description]`、`meta[name=keywords]` 及 `meta[name=create]`，显式 `htmlLabels` 优先。Markdown 的简介取自 Frontmatter。索引仅在有简介时追加 `description`。下文 HTML 默认值适用于未提供元数据的页面。

1. 模块 `index` 为字符串时，继续使用相对于模块目录的 Markdown 或 HTML 首页。
2. 模块未配置 `index` 且根目录存在 `index.md` 时，继续使用该文件。
3. 模块未配置 `index` 且根目录不存在 `index.md` 时，在模块根 URL 自动生成索引首页。
4. `index: { "type": "list", "pageSize": 20 }` 显式选择搜索分页列表，即使存在根 `index.md` 也生效。旧配置 `type: "generated"` 按 `list` 处理。`list` 和 `feed` 的 `pageSize` 默认均为 `20`，范围为 `1` 到 `100`。
5. 自动首页只写入 `<distRoot>/`，不能在工作区中创建或覆盖源文件。
6. 每个公开发布模块在 `/openworkspace-index/<module>.json` 生成索引；记录包含 `title`、`href`、`kind`、`create` 和 `tags`，不包含正文。
7. `publish: false`、`authenticated` 和 `allowlist` 模块不生成页面或索引；`private: true` 仍属于公开发布内容。
8. Markdown 标题优先读取 Frontmatter `title`，缺少时使用文件名。HTML 与目录树共用显示名，优先取 `htmlLabels`，缺省时沿用映射路径末段、模块根首页标题或文件名。
9. Markdown 缺少或留空 `create` 时使用 `2000-01-01T00:00:00.000Z`；HTML 使用同一默认时间。
10. `tags` 支持逗号分隔字符串、字符串数组、缺省值和空值；缺少或留空时规范化为空数组，HTML 默认没有标签。
11. 首页先按 `create` 倒序排列，时间相同时按标题排序。
12. 搜索词匹配标题或标签；标签下拉框执行精确筛选；筛选结果重新分页。
13. `q`、`tag` 和 `page` 使用 URL 查询参数保存，刷新和分享链接后可恢复当前筛选状态。
14. 模块开启 `allowIndexTopNavigation` 后，读者点击 HTML 首页内的 `target="_top"` 链接可以在当前标签页打开目标。该权限仅用于指定的首页，默认关闭。
15. `index.type` 设为 `feed` 时，模块首页按相同的排序规则展示 Markdown 正文与发布时间，HTML 条目保留页面链接。首批随首页生成，每批最多 `pageSize` 条。滚动到列表底部或点击加载按钮时追加下一批，失败后可以重试。
16. 动态模块在 `/openworkspace-feed/<module>/latest/` 生成包含第一条内容的 HTML 片段，供其他页面引用。模块为空时生成空列表，未发布或受限模块遵循原有发布规则。
17. 动态 Markdown 支持文字下方展示最多九张照片，沿用正文图片顺序。单图保持原比例，两张或四张使用两列，其他多图使用三列方形缩略图。超过九张时构建报出文件和实际张数。
18. 独立段落的视频文件链接和原生 `<video>` 渲染为带控件的行内播放器。本地媒体路径以 Markdown 文件为基准。首页、滚动追加的批次、最新一条和单篇页面共用媒体排版。
19. HTML 模块首页的 iframe 地址携带由 HTML 文件内容计算的版本参数。修改首页并重新构建后，浏览器会请求新版 HTML。

## 验收条件

- 删除模块根 `index.md` 后，模块根 URL 仍生成可访问的 `index.html`。
- 自定义首页、约定的根 `index.md` 和显式生成模式均有单元测试覆盖。
- 默认时间、空标签、标题回退、时间排序和 JSON 索引有单元测试覆盖。
- 自动首页在没有 JavaScript 时至少展示第一页；启用 JavaScript 后可搜索、筛选和分页。
- `npm test`、`npm run check` 和 `npm run build` 通过。

## 关联模块

- [内容与路由管线](../architecture/modules/content-pipeline.md)
- [工作区 UI](../architecture/modules/workspace-ui.md)
- [内容目录树](directory-tree.md)
