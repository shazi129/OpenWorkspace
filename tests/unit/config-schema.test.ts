import { describe, expect, it } from "vitest";
import { parseGlobalConfig, parseModuleConfig } from "../../src/core/config-schema";

describe("配置校验", () => {
  it("为可选的模块配置提供默认值", () => {
    const config = parseModuleConfig({ id: "articles", title: "文章" });

    expect(config).toMatchObject({
      access: "public",
      contentDir: "./content",
      exclude: [],
      icon: "./icon.svg",
      order: 100,
      private: false,
      publish: true,
      runtime: "static",
      showDirectoryTree: false,
      htmlLayout: "workspace",
    });
    expect(config.index).toBeUndefined();
    expect(config.allowIndexTopNavigation).toBeFalsy();
  });

  it.each(["", ".", "../草稿", "目录/../笔记", "/游戏", "C:游戏", "*.html"])(
    "拒绝无效的 exclude 路径 %s",
    (entry) => {
      expect(() => parseModuleConfig({
        id: "articles", title: "文章", exclude: [entry],
      })).toThrow();
    },
  );

  it("支持按需开启 HTML 首页的用户点击跳转", () => {
    const config = parseModuleConfig({
      id: "profile",
      title: "作者",
      index: "./index.html",
      allowIndexTopNavigation: true,
    });
    expect(config.allowIndexTopNavigation).toBe(true);
  });

  it("支持给 HTML 内容页指定独立布局", () => {
    const config = parseModuleConfig({ id: "games", title: "小游戏", htmlLayout: "standalone" });
    expect(config.htmlLayout).toBe("standalone");
  });

  it("支持生成式模块首页及分页大小", () => {
    expect(
      parseModuleConfig({
        id: "articles",
        title: "文章",
        index: { type: "generated" },
      }),
    ).toMatchObject({
      index: { type: "list", pageSize: 20 },
    });

    expect(() =>
      parseModuleConfig({
        id: "articles",
        title: "文章",
        index: { type: "generated", pageSize: 0 },
      }),
    ).toThrow();
  });

  it("server 模块可以自动发现入口，其他运行模式不能配置后端", () => {
    const module = { id: "stocks", title: "股票" };
    expect(parseModuleConfig({ ...module, runtime: "server" }).serverEntry).toBeUndefined();
    expect(() => parseModuleConfig({ ...module, serverEntry: "server/index.mjs" }))
      .toThrow("只有 server 模块可以配置 serverEntry");

    expect(
      parseModuleConfig({
        id: "stocks",
        title: "股票",
        runtime: "server",
        serverEntry: "./server/index.mjs",
      }),
    ).toMatchObject({ runtime: "server", serverEntry: "./server/index.mjs" });
  });

  it("拒绝可能逃逸模块目录的绝对路径", () => {
    expect(() =>
      parseModuleConfig({
        id: "articles",
        title: "文章",
        contentDir: "C:\\private",
      }),
    ).toThrow();
  });

  it("拒绝没有上下对齐语义的 order 0", () => {
    expect(() =>
      parseModuleConfig({ id: "articles", title: "文章", order: 0 }),
    ).toThrow("order 不能为 0");
  });

  it("要求配置唯一的默认模块", () => {
    expect(parseGlobalConfig({ defaultModule: "introduction" })).toMatchObject({
      defaultModule: "introduction",
      title: "OpenWorkspace",
    });
  });
});
