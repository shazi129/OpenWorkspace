# 工作区 UI 模块

## 职责

工作区 UI 负责模块导航、内容目录树、桌面/移动端响应式布局和纯客户端交互状态。

## 主要文件

| 文件 | 职责 |
| --- | --- |
| `src/layouts/WorkspaceLayout.astro` | 页面骨架、移动抽屉、目录宽度和收起交互 |
| `src/layouts/StandaloneLayout.astro` | 给启用独立布局的 HTML 内容页提供占满视口的 iframe、返回链接和全屏切换 |
| `src/components/ModuleNavigation.astro` | 一级模块导航 |
| `src/components/DirectoryTree.astro` | 递归目录与文件链接 |
| `src/components/GeneratedModuleIndex.astro` | 自动首页、标题与标签搜索、客户端分页 |
| `src/styles/global.css` | 共享布局、状态、响应式和可访问性样式 |
| `themes/<name>/theme.css` | 颜色、表面、边框、阴影和图标滤镜变量 |

## 主题

- `openworkspace.config.json` 的 `theme` 在 Astro 启动时选择 `themes/<name>/theme.css`，默认使用 `normal`。
- `normal` 保留原浅色外观；`dark` 使用深褐色背景、暖米色文字和琥珀强调色。
- Vite 只打包选中的主题，组件始终通过语义变量取色，不直接依赖某个主题目录。
- 主题是构建期配置；切换后需要重启开发服务器或重新构建。

## 工作区页面脚本

普通布局和独立布局共用模块页面路由。工作区可在根目录提供可直接在浏览器执行的独立模块脚本 `page.js`。构建器给该资源生成带版本的 URL，模块页面各引用一次。嵌入的 HTML 和动态内容片段沿用各自的资源路径。

## 桌面布局

- 最左侧是固定宽度模块导航。
- 启用 `showDirectoryTree` 的模块在内容左侧增加目录区域。
- 目录区域宽度通过 CSS 变量 `--directory-width` 控制。
- 分隔条支持指针拖动，也支持方向键、Home 和 End 调整。
- 目录宽度和收起状态保存在 `localStorage`，存储不可用时仍可在当前页面使用。
- 收起后保留窄控制区域，避免失去重新展开入口。

## 模块导航

- 内置模块使用统一的圆角线性 SVG 图标，默认显示为深紫灰色。
- 当前模块的标题和图标使用橙色，浅橙背景用于补充选中反馈。
- 图标作为装饰内容使用空 `alt`，模块标题提供链接的可访问名称。
- 正数 `order` 从导航顶部向下排列；负数模块靠底部排列，其中 `-1` 最靠近底部。
- 首个负数模块使用弹性上边距分隔上下两组；内容溢出时由导航区域滚动。
- `private: true` 的模块在排序后从导航中排除，但仍可使用直接 URL 访问。

## 目录节点

- `CatalogIndex.astro` 遍历目录树，按叶子所在的完整分类路径分组，使用清单中的标题、描述和图标。搜索按空白拆词，所有词均匹配才保留卡片。`DirectoryTree.astro` 用后代文件的实际路由确定展开状态，支持短网址和手工映射。

- 目录使用原生 `details`/`summary` 语义和自定义三角标记。
- 目录和内容文件使用内联 SVG 文件夹、文档图标区分，图标跟随节点状态着色且不进入可访问名称。
- 当前页面所在路径默认展开。
- 目录树链接跳转通过一次性 `sessionStorage` 状态保留已展开目录；直接 URL 访问仍只展开当前路径。
- 文件名保持单行，超出宽度时显示省略号；`title` 提供完整名称。
- 当前文件使用 `aria-current="page"`。

## 自动索引首页

- 模块没有自定义首页时，内容区域展示按创建时间倒序排列的内容卡片。
- 首屏在构建期渲染；浏览器脚本使用嵌入的精简索引完成标题或标签搜索、精确标签筛选和分页。
- 查询词、标签和页码写入 URL 查询参数，页面刷新后可以恢复。
- 使用 `index.type: "feed"` 的模块通过 `FeedIndex.astro` 直接展示正文。浏览器在加载按钮接近视口时请求下一批 HTML，按钮也支持手动加载和失败重试。

## 移动端

- 一级模块导航变为左侧抽屉。
- 支持菜单按钮、遮罩、Escape 和屏幕边缘右滑打开。
- 内容目录位于正文上方并限制最大高度。
- 桌面拖动分隔条在移动端隐藏，目录仍可整体收起。
- `prefers-reduced-motion` 会缩短动画。

行为契约见[模块导航 spec](../../specs/module-navigation.md)、[目录树 spec](../../specs/directory-tree.md)、[模块自动索引首页 spec](../../specs/generated-module-index.md)和[构建主题选择 spec](../../specs/theme-selection.md)。
