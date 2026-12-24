import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isInside, resolveInside, resolveModulePaths } from "../core/module-paths.mjs";

function resolveServiceFile(basePath, relativePath, label) {
  const targetPath = resolveInside(basePath, relativePath, label);
  if (!existsSync(targetPath) || !statSync(targetPath).isFile()) {
    throw new Error(`${label} 不存在或不是文件：${targetPath}`);
  }

  const realBasePath = realpathSync(basePath);
  const realTargetPath = realpathSync(targetPath);
  if (!isInside(realBasePath, realTargetPath)) {
    throw new Error(`${label} 通过符号链接超出了允许目录：${relativePath}`);
  }
  return realTargetPath;
}

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`无法解析服务配置：${filePath}`, { cause: error });
  }
}

function workspaceServiceEntries(workspaceRoot) {
  const servicesRoot = path.join(workspaceRoot, "services");
  if (!existsSync(servicesRoot)) return [];

  return readdirSync(servicesRoot, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory() || entry.isSymbolicLink()) return [];
    const serviceRoot = path.join(servicesRoot, entry.name);
    const serviceConfigPath = path.join(serviceRoot, "config.json");
    if (!existsSync(serviceConfigPath)) return [];

    const config = readJson(serviceConfigPath);
    if (!config || typeof config !== "object") {
      throw new Error(`服务配置无效：${serviceConfigPath}`);
    }
    if (config.enabled === false) return [];
    if (config.id !== entry.name || typeof config.entry !== "string") {
      throw new Error(`服务配置无效：${serviceConfigPath}`);
    }
    return [resolveServiceFile(serviceRoot, config.entry, `服务 ${config.id} entry`)];
  });
}

function featureServiceEntries(moduleRoot, contentDir, excludedFeatures, featureRoots) {
  // 自动发现只经过真实目录，不跟随 contentDir 或其中的符号链接。
  let dir = moduleRoot;
  for (const part of path.relative(moduleRoot, contentDir).split(path.sep)) {
    dir = path.join(dir, part);
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  }
  const roots = featureRoots ?? readdirSync(contentDir, { withFileTypes: true })
    .filter(feature => feature.isDirectory()).map(feature => path.join(contentDir, feature.name));
  return roots.flatMap(root => {
    if (excludedFeatures.some(excluded => isInside(excluded, root))) return [];
    const server = path.join(root, "server");
    if (!lstatSync(server, { throwIfNoEntry: false })?.isDirectory()) return [];
    const entry = path.join(server, "index.mjs");
    if (!lstatSync(entry, { throwIfNoEntry: false })?.isFile()) return [];
    return [resolveServiceFile(root, "server/index.mjs", `功能 ${path.basename(root)} 服务入口`)];
  });
}

function moduleServiceEntries(workspaceRoot) {
  const modulesRoot = path.join(workspaceRoot, "modules");
  if (!existsSync(modulesRoot)) return [];

  return readdirSync(modulesRoot, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory() || entry.isSymbolicLink()) return [];
    const moduleRoot = path.join(modulesRoot, entry.name);
    const configPath = path.join(moduleRoot, "config.json");
    if (!existsSync(configPath)) return [];

    const config = readJson(configPath);
    if (!config || typeof config !== "object") {
      throw new Error(`模块配置无效：${configPath}`);
    }
    const { runtime, publish = true, access = "public" } = config;
    if (runtime !== "server" || publish !== true || access !== "public") return [];
    if (config.id !== entry.name) {
      throw new Error(`服务端模块配置无效：${configPath}`);
    }
    const { contentDir, excludedFeatures, serverEntryPath, featureRoots } = resolveModulePaths(moduleRoot, config);
    // 旧入口可能自行汇总多个功能，不能和自动发现同时加载。
    if (config.serverEntry !== undefined) {
      return serverEntryPath
        ? [resolveServiceFile(moduleRoot, config.serverEntry, `模块 ${config.id} serverEntry`)]
        : [];
    }
    return featureServiceEntries(moduleRoot, contentDir, excludedFeatures, featureRoots);
  });
}

export async function loadWorkspaceRoutes({
  repositoryRoot,
  workspaceRoot,
  env = process.env,
  logger = console,
}) {
  const entries = [
    ...workspaceServiceEntries(workspaceRoot),
    ...moduleServiceEntries(workspaceRoot),
  ];
  const routes = [];

  for (const entry of entries) {
    const serviceModule = await import(pathToFileURL(entry).href);
    if (typeof serviceModule.createRoutes !== "function") {
      throw new Error(`服务入口必须导出 createRoutes()：${entry}`);
    }
    const serviceRoutes = await serviceModule.createRoutes({
      env,
      logger,
      platform: process.platform,
      repositoryRoot,
      workspaceRoot,
    });
    if (!Array.isArray(serviceRoutes)) {
      throw new Error(`服务入口的 createRoutes() 必须返回数组：${entry}`);
    }
    routes.push(...serviceRoutes);
  }

  const routeKeys = new Set();
  for (const route of routes) {
    if (
      typeof route.method !== "string" ||
      typeof route.path !== "string" ||
      !route.path.startsWith("/") ||
      typeof route.handle !== "function"
    ) {
      throw new Error("服务路由必须提供 method、path 和 handle");
    }
    const key = `${route.method.toUpperCase()} ${route.path}`;
    if (routeKeys.has(key)) throw new Error(`服务路由重复：${key}`);
    routeKeys.add(key);
  }

  return routes;
}

function sendJson(response, statusCode, body, allowedOrigin) {
  const json = JSON.stringify(body);
  response.writeHead(statusCode, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    ...(allowedOrigin
      ? { "Access-Control-Allow-Origin": allowedOrigin, Vary: "Origin" }
      : {}),
  });
  response.end(json);
}

export function createApiHandler({ routes, allowedOrigin, logger = console }) {
  return async (request, response) => {
    const requestUrl = new URL(
      request.url ?? "/",
      `http://${request.headers.host ?? "localhost"}`,
    );

    if (request.method === "GET" && requestUrl.pathname === "/health") {
      sendJson(response, 200, { status: "ok" }, allowedOrigin);
      return;
    }

    const route = routes.find(
      (candidate) =>
        candidate.path === requestUrl.pathname &&
        candidate.method.toUpperCase() === request.method,
    );

    if (request.method === "OPTIONS") {
      const hasRoute = routes.some(
        (candidate) => candidate.path === requestUrl.pathname,
      );
      if (hasRoute) {
        response.writeHead(204, {
          ...(allowedOrigin
            ? {
                "Access-Control-Allow-Headers": "Authorization, Content-Type",
                "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
                "Access-Control-Allow-Origin": allowedOrigin,
                Vary: "Origin",
              }
            : {}),
        });
        response.end();
        return;
      }
    }

    if (!route) {
      sendJson(response, 404, { error: "Not found" }, allowedOrigin);
      return;
    }

    try {
      const result = await route.handle({ request, requestUrl });
      sendJson(
        response,
        result?.statusCode ?? 200,
        result?.body ?? { status: "ok" },
        allowedOrigin,
      );
    } catch (error) {
      logger.error(error);
      sendJson(
        response,
        500,
        { error: "服务执行失败，请查看后台日志" },
        allowedOrigin,
      );
    }
  };
}

export function startApiServer({
  routes,
  host = "127.0.0.1",
  port = 4174,
  allowedOrigin,
  logger = console,
}) {
  const server = createServer(
    createApiHandler({ routes, allowedOrigin, logger }),
  );
  server.listen(port, host, () => {
    logger.info(`OpenWorkspace API 服务监听 http://${host}:${port}`);
  });
  return server;
}
