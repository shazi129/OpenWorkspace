import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getFeedBatch, getFeedFragmentPaths } from "../../src/core/module-feed";
import {
  buildContentTree,
  getContentIndexRoutePaths,
  getContentRoutePaths,
  getRawAssetRoutePaths,
  loadSiteManifest,
} from "../../src/core/content-loader";

const temporaryDirectories: string[] = [];

function createContentRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "openworkspace-tree-"));
  temporaryDirectories.push(root);
  return root;
}

function createFile(root: string, relativePath: string, content = "test"): void {
  const filePath = path.join(root, relativePath);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe("功能分类", () => {
  function workspace() {
    const root = createContentRoot();
    createFile(root, "config.json", JSON.stringify({ defaultModule: "tools" }));
    createFile(root, "modules/tools/icon.svg");
    createFile(root, "modules/tools/config.json", JSON.stringify({
      id: "tools", title: "工具", routeMode: "feature", index: { type: "catalog" },
      exclude: ["未发布", "计算机/旧版"],
    }));
    return root;
  }
  it("保留单子项分类、读取元数据，移动不影响短链接与资源路径", () => {
    for (const group of ["计算机", "开发/数据"]) {
      const root = workspace();
      const prefix = "modules/tools/content/";
      const dir = prefix + group + "/demo/";
      createFile(root, dir + "demo.html", `<head><title>A &amp; B</title>
        <meta name="keywords" content="JSON，开发, JSON">
        <meta content="内容说明" name="description">
        <meta name="create" content="2026-01-02T08:00:00+08:00"></head>`);
      createFile(root, dir + "js/main.js");
      createFile(root, dir + "server/index.mjs");
      createFile(root, dir + "storage/private.sqlite");
      createFile(root, dir + "test/index.html");
      createFile(root, prefix + "计算机/旧版/旧版.html");
      createFile(root, prefix + "未发布/工具/demo/demo.html");
      const module = loadSiteManifest(root).modules[0];
      expect(module.index.type).toBe("catalog");
      expect(module.contentIndex).toEqual([{
        kind: "html", href: "/tools/demo/", title: "A & B", tags: ["JSON", "开发"],
        description: "内容说明", create: "2026-01-02T00:00:00.000Z",
      }]);
      let nodes = module.tree;
      for (const category of group.split("/")) {
        expect(nodes).toMatchObject([{ kind: "directory", label: category }]);
        nodes = nodes[0].children!;
      }
      expect(nodes).toMatchObject([{ kind: "html", label: "A & B", slug: "demo" }]);
      expect(module.contentFiles[0].rawUrl).toBe("/openworkspace-assets/tools/content/demo/demo.html");
      expect(getRawAssetRoutePaths(root).map(r => r.params.path).sort()).toEqual([
        "content/demo/demo.html", "content/demo/js/main.js", "icon.svg",
      ]);
    }
  });
  it("同名 Markdown 包仅折叠最后一层，并保持原路径", () => {
    const root = workspace();
    createFile(root, "modules/tools/content/分类/文章/文章.md", "---\ntitle: 标题\ndescription: 摘要\n---\n正文");
    const module = loadSiteManifest(root).modules[0];
    expect(module.tree).toMatchObject([{ label: "分类", children: [{ slug: "分类/文章/文章" }] }]);
    expect(module.contentIndex[0]).toMatchObject({ title: "标题", description: "摘要" });
  });
  it("跨分类禁止重复功能标识", () => {
    const root = workspace();
    for (const category of ["一", "二"]) createFile(root, `modules/tools/content/${category}/a/a.html`);
    expect(() => loadSiteManifest(root)).toThrow("功能标识重复");
  });
});

describe("内容目录树", () => {
  it("省略只包含一个内容文件的目录", () => {
    const root = createContentRoot();
    createFile(root, "单文件目录/文章.md");
    createFile(root, "单文件目录/配图.png");

    expect(buildContentTree(root, "articles")).toEqual([
      {
        createTime: "2000-01-01T00:00:00.000Z",
        href: "/articles/%E5%8D%95%E6%96%87%E4%BB%B6%E7%9B%AE%E5%BD%95/%E6%96%87%E7%AB%A0/",
        kind: "markdown",
        label: "文章",
        slug: "单文件目录/文章",
      },
    ]);
  });

  it("递归省略通向唯一内容文件的目录", () => {
    const root = createContentRoot();
    createFile(root, "外层/内层/唯一内容.html");

    expect(buildContentTree(root, "articles")).toMatchObject([
      {
        kind: "html",
        label: "唯一内容",
        slug: "外层/内层/唯一内容",
      },
    ]);
  });

  it("保留包含多个内容文件的目录", () => {
    const root = createContentRoot();
    createFile(root, "多文件目录/第一篇.md");
    createFile(root, "多文件目录/第二篇.html");

    expect(buildContentTree(root, "articles")).toMatchObject([
      {
        kind: "directory",
        label: "多文件目录",
        children: expect.arrayContaining([
          expect.objectContaining({ kind: "markdown", label: "第一篇" }),
          expect.objectContaining({ kind: "html", label: "第二篇" }),
        ]),
      },
    ]);
  });
});

describe("模块首页", () => {
  function createModule(
    index?: string | { type: "list" | "feed" | "generated"; pageSize?: number },
  ): string {
    const root = createContentRoot();
    createFile(
      root,
      "config.json",
      JSON.stringify({ defaultModule: "articles" }),
    );
    createFile(
      root,
      "modules/articles/config.json",
      JSON.stringify({
        id: "articles",
        title: "文章",
        ...(index !== undefined ? { index } : {}),
      }),
    );
    createFile(root, "modules/articles/icon.svg", "<svg></svg>");
    return root;
  }

  it("默认读取模块根目录 index.md 且不放入目录树", () => {
    const root = createModule();
    createFile(root, "modules/articles/index.md");
    createFile(root, "modules/articles/content/文章.md");

    const module = loadSiteManifest(root).modules[0];
    expect(module.index.type).toBe("file");
    expect(module.href).toBe("/articles/");
    expect(module.indexSlug).toBe("");
    expect(module.tree).toEqual([
      expect.objectContaining({ label: "文章", slug: "文章" }),
    ]);
  });

  it("迁移 HTML 后保留模块首页、目录树和索引网址，资源按实际位置加载", () => {
    const root = createModule();
    createFile(root, "modules/articles/config.json", JSON.stringify({
      id: "articles", title: "文章", index: "content/home/home.html",
      htmlRoutes: { "home/home.html": "", "demo/demo.html": "demo/例子" },
    }));
    for (const file of ["home/home.html", "demo/demo.html", "demo/server/panel.html",
      "demo/test/example.test.mjs", "demo/storage/private.sqlite"]) {
      createFile(root, "modules/articles/content/" + file);
    }
    const module = loadSiteManifest(root).modules[0];
    const href = "/articles/demo/" + encodeURIComponent("例子") + "/";
    expect(module.href).toBe("/articles/");
    expect(module.tree).toContainEqual(expect.objectContaining({ label: "例子", slug: "demo/例子", href }));
    expect(module.contentIndex).toContainEqual(expect.objectContaining({ title: "例子", href }));
    expect(getContentRoutePaths(root).map(route => route.props.href).sort()).toEqual(["/articles/", href]);
    expect(getRawAssetRoutePaths(root).map(route => route.params.path).sort()).toEqual([
      "content/demo/demo.html", "content/home/home.html", "icon.svg",
    ]);
  });

  it("HTML 显示名独立于默认及自定义网址，目录树、索引和页面共用名称", () => {
    const root = createModule();
    const config = {
      id: "articles", title: "文章", contentDir: "pages",
      htmlRoutes: { "tools/demo.html": "original" },
    };
    const save = (htmlLabels: Record<string, string>) => createFile(root, "modules/articles/config.json",
      JSON.stringify({ ...config, htmlLabels }));
    for (const file of ["tools/demo.html", "extra.htm", "plain.html"]) {
      createFile(root, "modules/articles/pages/" + file);
    }
    save({});
    const urls = () => getContentRoutePaths(root).map(route => route.props.href).sort();
    const before = urls();
    save({ "tools/demo.html": "  中文工具  ", "extra.htm": "附加工具" });
    const module = loadSiteManifest(root).modules[0];
    expect(urls()).toEqual(before);
    for (const [slug, label] of [["original", "中文工具"], ["extra", "附加工具"], ["plain", "plain"]]) {
      const href = `/articles/${slug}/`;
      expect(module.tree).toContainEqual(expect.objectContaining({ label, slug, href }));
      expect(module.contentIndex).toContainEqual(expect.objectContaining({ title: label, href }));
    }
    expect(getContentRoutePaths(root).find(route => route.params.slug === "original")?.props).toMatchObject({
      label: "中文工具", rawUrl: "/openworkspace-assets/articles/pages/tools/demo.html",
    });
  });

  it("拒绝空白显示名、非 HTML 文件、缺失或越界的 htmlLabels 路径", () => {
    const root = createModule();
    createFile(root, "modules/articles/content/demo.html");
    createFile(root, "modules/articles/content/doc.md");
    for (const htmlLabels of [
      { "demo.html": "   " }, { "doc.md": "文档" }, { "missing.html": "缺失" }, { "../hidden.html": "越界" },
    ]) {
      createFile(root, "modules/articles/config.json", JSON.stringify({
        id: "articles", title: "文章", htmlLabels,
      }));
      expect(() => loadSiteManifest(root)).toThrow("htmlLabels");
    }
  });

  it("只有功能目录的直接私有子目录默认不发布，自定义 contentDir 同样生效", () => {
    const root = createModule();
    createFile(root, "modules/articles/config.json", JSON.stringify({
      id: "articles", title: "文章", contentDir: "pages", runtime: "server",
    }));
    const pages = path.join(root, "modules/articles/pages");
    for (const name of ["server", "test", "storage"]) {
      createFile(pages, `tool/${name}/invalid.md`, "---\ncreate: invalid\n---");
      createFile(pages, `tool/${name}/nested/private.html`);
    }
    const publicPages = ["tool/main.html", "tool/testing/doc.html", "server/article.md"];
    const visible = [...publicPages, "tool/assets/storage/logo.svg", "other/test", "tool/server.js"];
    for (const file of visible) createFile(pages, file);
    const module = loadSiteManifest(root).modules[0];
    expect(module.contentFiles.map(file => file.relativePath).sort()).toEqual(publicPages.sort());
    expect(buildContentTree(pages, "articles")).toEqual(module.tree);
    expect(getRawAssetRoutePaths(root).map(route => route.params.path).sort()).toEqual([
      "icon.svg", ...visible.filter(file => !file.endsWith(".md")).map(file => "pages/" + file),
    ].sort());
  });

  it.each(["./demo/", "demo\\demo.html"])("停发 %s 时允许保留 HTML 映射，恢复时沿用原网址", exclude => {
    const root = createModule();
    const config = {
      id: "articles", title: "文章", htmlRoutes: { "demo/demo.html": "original" },
      htmlLabels: { "demo/demo.html": "示例工具" },
    };
    const save = (exclude: string[]) => createFile(root, "modules/articles/config.json",
      JSON.stringify({ ...config, exclude }));
    createFile(root, "modules/articles/content/demo/demo.html");
    createFile(root, "modules/articles/content/demo/main.js");
    createFile(root, "modules/articles/content/demo-2/open.html");
    save([exclude]);
    const module = loadSiteManifest(root).modules[0];
    expect(module.tree.map(node => node.slug)).toEqual(["demo-2/open"]);
    expect(module.contentIndex.map(item => item.href)).toEqual(["/articles/demo-2/open/"]);
    const assets = getRawAssetRoutePaths(root).map(route => route.params.path);
    expect(assets).not.toContain("content/demo/demo.html");
    expect(assets.includes("content/demo/main.js")).toBe(exclude.endsWith(".html"));
    save([]);
    expect(getContentRoutePaths(root).map(route => route.props.href)).toContain("/articles/original/");
    expect(loadSiteManifest(root).modules[0].tree).toContainEqual(
      expect.objectContaining({ label: "示例工具", href: "/articles/original/" }),
    );
  });

  it.each(["icon", "index"])("不能让 %s 公开功能私有目录中的文件", key => {
    const root = createModule();
    createFile(root, "modules/articles/config.json", JSON.stringify({
      id: "articles", title: "文章", [key]: "content/demo/test/fixture.html",
    }));
    createFile(root, "modules/articles/content/demo/test/fixture.html");
    expect(() => loadSiteManifest(root)).toThrow(key);
  });

  it("拒绝失效、越界、占用首页或重复的 HTML 路径", () => {
    const root = createModule();
    createFile(root, "modules/articles/content/tool/tool.html");
    createFile(root, "modules/articles/content/other.html");
    for (const htmlRoutes of [
      { "missing.html": "tool" }, { "tool/tool.html": "../tool" },
      { "tool/tool.html": "" }, { "tool/tool.html": "other" },
    ]) {
      createFile(root, "modules/articles/config.json", JSON.stringify({
        id: "articles", title: "文章", htmlRoutes,
      }));
      expect(() => loadSiteManifest(root)).toThrow();
    }
  });

  it("HTML 首页内容变化后 iframe 使用新地址，普通 HTML 页面沿用原资源地址", () => {
    const root = createModule("content/intro.html");
    createFile(root, "modules/articles/content/intro.html", "<p>旧首页</p>");
    createFile(root, "modules/articles/content/other.html", "<p>工具</p>");
    const pageUrl = (slug: string) => {
      const route = getContentRoutePaths(root).find(route => route.params.slug === slug);
      return route?.props.kind === "html" ? route.props.rawUrl : undefined;
    };
    const original = pageUrl("intro");
    expect(original).toMatch(/^\/openworkspace-assets\/articles\/content\/intro\.html\?v=[a-f0-9]+$/);
    expect(pageUrl("intro")).toBe(original);
    createFile(root, "modules/articles/content/intro.html", "<p>最新心情</p>");
    expect(pageUrl("intro")).not.toBe(original);
    expect(pageUrl("other")).toBe("/openworkspace-assets/articles/content/other.html");
  });

  it("没有配置和 index.md 时自动生成按时间排序的模块首页与索引", () => {
    const root = createModule();
    createFile(
      root,
      "modules/articles/content/近期文章.md",
      "---\ntitle: 最近一篇\ncreate: 2026-08-13 10:00:00\ntags: 技术, Astro\n---\n",
    );
    createFile(root, "modules/articles/content/旧文章.md", "# 旧文章");

    const module = loadSiteManifest(root).modules[0];
    expect(module).toMatchObject({
      href: "/articles/",
      index: { type: "list", pageSize: 20 },
      indexSlug: "",
    });
    expect(module.contentIndex).toEqual([
      expect.objectContaining({
        title: "最近一篇",
        tags: ["技术", "Astro"],
      }),
      expect.objectContaining({
        create: "2000-01-01T00:00:00.000Z",
        title: "旧文章",
        tags: [],
      }),
    ]);
    expect(getContentRoutePaths(root)).toContainEqual(
      expect.objectContaining({
        params: { module: "articles", slug: undefined },
        props: expect.objectContaining({ kind: "generated-index" }),
      }),
    );
    expect(getContentIndexRoutePaths(root)).toEqual([
      {
        params: { module: "articles" },
        props: { entries: module.contentIndex },
      },
    ]);
  });

  it.each(["list", "generated"] as const)("%s 配置可覆盖根 index.md 并指定列表页大小", (type) => {
    const root = createModule({ type, pageSize: 5 });
    createFile(root, "modules/articles/index.md");
    createFile(root, "modules/articles/content/文章.md");

    expect(loadSiteManifest(root).modules[0]).toMatchObject({
      index: { type: "list", pageSize: 5 },
    });
  });

  it("自动首页索引包含 HTML 并使用文件名、默认时间和空标签", () => {
    const root = createModule();
    createFile(root, "modules/articles/content/小工具.html", "<h1>工具</h1>");

    expect(loadSiteManifest(root).modules[0].contentIndex).toEqual([
      {
        create: "2000-01-01T00:00:00.000Z",
        href: "/articles/%E5%B0%8F%E5%B7%A5%E5%85%B7/",
        kind: "html",
        tags: [],
        title: "小工具",
      },
    ]);
  });

  it("动态首页共用索引的排序，最新正文和滚动分批均来自公开内容", () => {
    const root = createModule({ type: "feed", pageSize: 2 });
    const dir = "modules/articles";
    createFile(root, dir + "/config.json", JSON.stringify({
      id: "articles", title: "动态", index: { type: "feed", pageSize: 2 }, exclude: ["草稿"],
    }));
    for (const [name, day] of [["A", 1], ["B", 3], ["C", 3], ["草稿/草稿", 9]] as const) {
      createFile(root, `${dir}/content/${name}.md`, `---\ncreate: 2026-12-0${day}\n---\n${name}`);
    }
    const [module] = loadSiteManifest(root).modules;
    expect(module.index).toEqual({ type: "feed", pageSize: 2 });
    expect(module.contentIndex.map(entry => entry.href)).toEqual(module.contentFiles.map(file => file.href));
    const first = getFeedBatch(module, 2);
    const last = getFeedBatch(module, 2, 2);
    expect(first.files.map(file => file.title)).toEqual(["B", "C"]);
    expect(first.next).toBe("/openworkspace-feed/articles/2/");
    expect(last.files.map(file => file.title)).toEqual(["A"]);
    expect(last.next).toBeUndefined();
    expect(getFeedFragmentPaths(root)).toEqual([
      { params: { module: "articles", batch: "latest" }, props: { files: first.files.slice(0, 1) } },
      { params: { module: "articles", batch: "2" }, props: last },
    ]);
  });

  it("空动态模块生成空预览，普通模块和未发布模块不生成动态片段", () => {
    const root = createModule({ type: "feed" });
    createFile(root, "modules/hidden/config.json", JSON.stringify({
      id: "hidden", title: "隐藏", publish: false, index: { type: "feed" },
    }));
    expect(getFeedFragmentPaths(root)).toEqual([
      { params: { module: "articles", batch: "latest" }, props: { files: [] } },
    ]);
    expect(getFeedFragmentPaths(createModule())).toEqual([]);
  });

  it("允许只有模块首页且 contentDir 不存在", () => {
    const root = createModule();
    createFile(root, "modules/articles/index.md");

    const module = loadSiteManifest(root).modules[0];
    expect(module.contentFiles).toEqual([
      expect.objectContaining({ href: "/articles/", slug: "" }),
    ]);
    expect(module.tree).toEqual([]);
    expect(
      getRawAssetRoutePaths(root).map((route) => route.params.path),
    ).toEqual(["icon.svg"]);
  });

  it("contentDir 存在时仍要求它是目录", () => {
    const root = createModule();
    createFile(root, "modules/articles/index.md");
    createFile(root, "modules/articles/content");

    expect(() => loadSiteManifest(root)).toThrow("contentDir 必须是目录");
  });

  it("允许把 content 下的内容文件配置为模块首页并定位目录树", () => {
    const root = createModule("content/开始.md");
    createFile(root, "modules/articles/content/开始.md");
    createFile(root, "modules/articles/content/其他.md");

    const module = loadSiteManifest(root).modules[0];
    expect(module.href).toBe("/articles/%E5%BC%80%E5%A7%8B/");
    expect(module.indexSlug).toBe("开始");
    expect(module.tree).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "开始", slug: "开始" }),
      ]),
    );
  });

  it("拒绝 content 根目录中的 index 文件", () => {
    const root = createModule();
    createFile(root, "modules/articles/index.md");
    createFile(root, "modules/articles/content/index.md");

    expect(() => loadSiteManifest(root)).toThrow(
      "contentDir 根目录不能包含 index 文件",
    );
  });

  it("按创建时间从近到远排序并以最早文章时间作为目录时间", () => {
    const root = createContentRoot();
    const markdown = (createTime?: string) =>
      createTime
        ? `---\ncreate: ${createTime}\n---\n\n# 正文`
        : "# 正文";

    createFile(root, "近期文章.md", markdown("2025-01-01 00:00:00"));
    createFile(root, "较早文章.md", markdown("2020-01-01 00:00:00"));
    createFile(root, "历史目录/目录中的新文章.md", markdown("2024-01-01"));
    createFile(root, "历史目录/目录中的最早文章.md", markdown("2010-01-01"));
    createFile(root, "未标时间.md", markdown());

    const tree = buildContentTree(root, "articles");

    expect(tree.map((node) => node.label)).toEqual([
      "近期文章",
      "较早文章",
      "历史目录",
      "未标时间",
    ]);
    expect(tree[2]).toMatchObject({
      createTime: "2010-01-01T00:00:00.000Z",
      kind: "directory",
      children: [
        expect.objectContaining({ label: "目录中的新文章" }),
        expect.objectContaining({ label: "目录中的最早文章" }),
      ],
    });
  });
});

describe("模块导航排序", () => {
  it("正数从顶部递增，负数按从底部的距离排列", () => {
    const root = createContentRoot();
    createFile(
      root,
      "config.json",
      JSON.stringify({ defaultModule: "top-one" }),
    );

    for (const [id, title, order] of [
      ["bottom-one", "底部第一", -1],
      ["top-two", "顶部第二", 2],
      ["bottom-three", "底部第三", -3],
      ["top-one", "顶部第一", 1],
      ["bottom-two", "底部第二", -2],
    ] as const) {
      createFile(
        root,
        `modules/${id}/config.json`,
        JSON.stringify({ id, title, order }),
      );
      createFile(root, `modules/${id}/icon.svg`, "<svg></svg>");
      createFile(root, `modules/${id}/index.md`);
      createFile(root, `modules/${id}/content/内容.md`);
    }

    expect(loadSiteManifest(root).modules.map((module) => module.id)).toEqual([
      "top-one",
      "top-two",
      "bottom-three",
      "bottom-two",
      "bottom-one",
    ]);
  });
});

describe("模块发布控制", () => {
  function createPublishedModule(
    root: string,
    id: string,
    config: Record<string, unknown> = {},
  ): void {
    createFile(
      root,
      `modules/${id}/config.json`,
      JSON.stringify({ id, title: id, ...config }),
    );
    createFile(root, `modules/${id}/icon.svg`, "<svg></svg>");
    createFile(root, `modules/${id}/index.md`);
    createFile(root, `modules/${id}/content/内容.md`);
  }

  it("保留 private 模块供 URL 访问，并排除 publish false 模块", () => {
    const root = createContentRoot();
    createFile(
      root,
      "config.json",
      JSON.stringify({ defaultModule: "articles" }),
    );
    createPublishedModule(root, "articles");
    createPublishedModule(root, "private-tools", { private: true });
    createFile(
      root,
      "modules/unpublished/config.json",
      JSON.stringify({
        id: "unpublished",
        title: "unpublished",
        publish: false,
      }),
    );

    const modules = loadSiteManifest(root).modules;
    expect(modules.map((module) => module.id)).toEqual([
      "articles",
      "private-tools",
    ]);
    expect(modules.find((module) => module.id === "private-tools")).toMatchObject({
      href: "/private-tools/",
      private: true,
      publish: true,
    });
    expect(
      getContentRoutePaths(root).some(
        (route) => route.params.module === "private-tools",
      ),
    ).toBe(true);
    expect(
      getContentRoutePaths(root).some(
        (route) => route.params.module === "unpublished",
      ),
    ).toBe(false);
    expect(
      getRawAssetRoutePaths(root).some(
        (route) => route.params.module === "unpublished",
      ),
    ).toBe(false);
    expect(
      getContentIndexRoutePaths(root).map((route) => route.params.module),
    ).toEqual(["articles", "private-tools"]);
  });

  it("相对自定义 contentDir 排除文件和子目录，保留相似名称和同目录的其他文件", () => {
    const root = createContentRoot();
    createFile(root, "config.json", JSON.stringify({ defaultModule: "games" }));
    createPublishedModule(root, "games", {
      contentDir: "./pages",
      index: { type: "generated" },
      exclude: ["./game/", "笔记\\草稿.md", "笔记/附件.png"],
    });
    const pages = path.join(root, "modules/games/pages");
    createFile(pages, "game/nested/play.html");
    createFile(pages, "game/nested/play.js");
    createFile(pages, "笔记/草稿.md", "---\ncreate: invalid\n---");
    createFile(pages, "笔记/附件.png");
    createFile(pages, "笔记/发布.md");
    createFile(pages, "game-2/play.html");

    const module = loadSiteManifest(root).modules[0];
    const slugs = ["game-2/play", "笔记/发布"].sort();
    expect(module.tree.map((node) => node.slug).sort()).toEqual(slugs);
    expect(module.contentFiles.map((file) => file.slug).sort()).toEqual(slugs);
    expect(module.contentIndex.map((entry) => entry.title).sort()).toEqual(["play", "发布"]);
    expect(getContentRoutePaths(root).map((route) => route.props.slug).sort()).toEqual(["", ...slugs]);
    expect(getRawAssetRoutePaths(root).map((route) => route.params.path).sort()).toEqual([
      "icon.svg", "pages/game-2/play.html",
    ]);
  });

  it.each(["index", "icon"])("配置的 %s 命中 exclude 时报告冲突", (key) => {
    const root = createContentRoot();
    createFile(root, "config.json", JSON.stringify({ defaultModule: "games" }));
    createPublishedModule(root, "games", {
      [key]: "content/game/play.html",
      exclude: ["game"],
    });
    createFile(root, "modules/games/content/game/play.html");
    expect(() => loadSiteManifest(root)).toThrow(`${key} 命中了 exclude`);
  });
});
