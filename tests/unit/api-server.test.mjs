import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  loadWorkspaceRoutes,
  startApiServer,
} from "../../src/server/api-server.mjs";

const servers = [];
const temporaryDirectories = [];

function createServerModule(config = {}) {
  const repositoryRoot = mkdtempSync(path.join(os.tmpdir(), "openworkspace-api-test-"));
  temporaryDirectories.push(repositoryRoot);
  const workspaceRoot = path.join(repositoryRoot, "workspace");
  const moduleRoot = path.join(workspaceRoot, "modules", "tools");
  mkdirSync(moduleRoot, { recursive: true });
  function configure(options) {
    writeFileSync(path.join(moduleRoot, "config.json"), JSON.stringify({
      id: "tools", runtime: "server", ...options,
    }));
  }
  configure(config);
  return {
    moduleRoot,
    configure,
    load: () => loadWorkspaceRoutes({ repositoryRoot, workspaceRoot }),
    entry(directory, route) {
      const server = path.join(moduleRoot, directory, "server");
      mkdirSync(server, { recursive: true });
      writeFileSync(path.join(server, "index.mjs"), route
        ? `export function createRoutes() { return [{ method: "GET", path: "${route}", handle() {} }]; }`
        : 'throw new Error("不应加载此入口");');
    },
  };
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        ),
    ),
  );
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe("API 服务宿主", () => {
  it("在分类下只发现同名入口的功能，跳过停发的分类、功能和测试目录", async () => {
    const site = createServerModule({ routeMode: "feature", exclude: ["停用", "开发/隐藏", "开发/工具/时间/server"] });
    for (const key of ["开发/工具/时间", "开发/隐藏", "停用/旧版", "开发/工具/时间/test/假入口"]) {
      site.entry("content/" + key, key.endsWith("时间") ? "/api/time" : undefined);
      writeFileSync(path.join(site.moduleRoot, "content", key, path.basename(key) + ".html"), "test");
    }
    site.entry("content/开发");
    expect((await site.load()).map(route => route.path)).toEqual(["/api/time"]);
  });

  it("按功能自动发现 API，整目录停发和恢复生效，文件排除只影响静态资源", async () => {
    const config = { contentDir: "./custom/pages", private: true };
    const site = createServerModule({
      ...config, exclude: ["./demo/", "demo-2/server", "其他\\页面.html"],
    });
    site.entry("custom/pages/demo", "/api/demo");
    site.entry("custom/pages/demo-2", "/api/demo-2");
    site.entry("custom/pages/其他", "/api/other");
    site.entry("custom/pages/demo-2/sub");
    site.entry("content/wrong-root");
    const routes = async () => (await site.load()).map(route => route.path).sort();
    expect(await routes()).toEqual(["/api/demo-2", "/api/other"]);
    site.configure(config);
    expect(await routes()).toEqual(["/api/demo", "/api/demo-2", "/api/other"]);
  });

  it("停发时在 import 之前跳过功能，旧式直接入口也遵守目录开关", async () => {
    const site = createServerModule({ exclude: ["hidden"] });
    site.entry("content/hidden");
    await expect(site.load()).resolves.toEqual([]);
    site.configure({ exclude: ["hidden"], serverEntry: "./content/hidden/server/index.mjs" });
    await expect(site.load()).resolves.toEqual([]);
  });

  it("显式入口优先，不重复发现功能入口", async () => {
    const site = createServerModule({ serverEntry: "./content/one/server/index.mjs", exclude: ["one/server"] });
    site.entry("content/one", "/api/one");
    site.entry("content/two");
    expect((await site.load()).map(route => route.path)).toEqual(["/api/one"]);
  });

  it.each([
    { publish: false }, { access: "authenticated" }, { access: "allowlist" },
    { runtime: "static" }, { runtime: "client" },
  ])("跳过未发布或未启用服务的模块 %j", async config => {
    const site = createServerModule(config);
    site.entry("content/hidden");
    await expect(site.load()).resolves.toEqual([]);
  });

  it("允许没有后端的模块，仍拒绝重复的功能路由", async () => {
    const site = createServerModule();
    await expect(site.load()).resolves.toEqual([]);
    site.entry("content/one", "/api/same");
    site.entry("content/two", "/api/same");
    await expect(site.load()).rejects.toThrow("服务路由重复");
  });

  it("无效的排除项不能导致本应停发的功能被意外加载", async () => {
    const site = createServerModule();
    site.entry("content/demo");
    for (const exclude of ["demo", ["."], ["demo/*"], ["demo/../other"]]) {
      site.configure({ exclude });
      await expect(site.load()).rejects.toThrow("exclude");
    }
  });

  it("自动发现不能越过模块根目录或跟随私有服务的目录链接", async () => {
    const site = createServerModule({ contentDir: "../other" });
    await expect(site.load()).rejects.toThrow("超出了允许目录");
    site.configure({});
    site.entry("private");
    const pages = path.join(site.moduleRoot, "content");
    mkdirSync(path.join(pages, "real"), { recursive: true });
    const target = path.join(site.moduleRoot, "private");
    symlinkSync(target, path.join(pages, "link"), "junction");
    symlinkSync(path.join(target, "server"), path.join(pages, "real", "server"), "junction");
    await expect(site.load()).resolves.toEqual([]);
  });

  it("发现 workspace 中启用的全局服务", async () => {
    const repositoryRoot = mkdtempSync(
      path.join(os.tmpdir(), "openworkspace-api-test-"),
    );
    temporaryDirectories.push(repositoryRoot);
    const workspaceRoot = path.join(repositoryRoot, "workspace");
    const serviceRoot = path.join(workspaceRoot, "services", "example");
    mkdirSync(serviceRoot, { recursive: true });
    writeFileSync(
      path.join(serviceRoot, "config.json"),
      JSON.stringify({
        id: "example",
        entry: "./index.mjs",
        enabled: true,
      }),
    );
    writeFileSync(
      path.join(serviceRoot, "index.mjs"),
      'export function createRoutes() { return [{ method: "GET", path: "/api/example-service", handle() { return { body: { ok: true } }; } }]; }',
    );

    const routes = await loadWorkspaceRoutes({
      repositoryRoot,
      workspaceRoot,
    });

    expect(routes).toEqual([
      expect.objectContaining({
        method: "GET",
        path: "/api/example-service",
      }),
    ]);
  });

  it("提供健康检查并分发注册路由", async () => {
    const server = startApiServer({
      host: "127.0.0.1",
      port: 0,
      routes: [
        {
          method: "GET",
          path: "/api/example",
          async handle() {
            return { statusCode: 200, body: { value: 42 } };
          },
        },
      ],
      logger: { error() {}, info() {} },
    });
    servers.push(server);
    await new Promise((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("无效监听地址");

    const health = await fetch(`http://127.0.0.1:${address.port}/health`);
    const example = await fetch(
      `http://127.0.0.1:${address.port}/api/example`,
    );

    await expect(health.json()).resolves.toEqual({ status: "ok" });
    await expect(example.json()).resolves.toEqual({ value: 42 });
  });

  it("发现 runtime 为 server 的模块入口", async () => {
    const repositoryRoot = mkdtempSync(
      path.join(os.tmpdir(), "openworkspace-api-test-"),
    );
    temporaryDirectories.push(repositoryRoot);
    const workspaceRoot = path.join(repositoryRoot, "workspace");
    const moduleRoot = path.join(workspaceRoot, "modules", "stocks");
    mkdirSync(path.join(moduleRoot, "server"), { recursive: true });
    writeFileSync(
      path.join(moduleRoot, "config.json"),
      JSON.stringify({
        id: "stocks",
        runtime: "server",
        serverEntry: "./server/index.mjs",
      }),
    );
    writeFileSync(
      path.join(moduleRoot, "server", "index.mjs"),
      'export function createRoutes() { return [{ method: "GET", path: "/api/stocks", handle() { return { body: { ok: true } }; } }]; }',
    );

    const routes = await loadWorkspaceRoutes({
      repositoryRoot,
      workspaceRoot,
    });

    expect(routes).toEqual([
      expect.objectContaining({ method: "GET", path: "/api/stocks" }),
    ]);
  });
});
