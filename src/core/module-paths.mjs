import path from "node:path";
import { lstatSync, readdirSync } from "node:fs";

/** @param {string} basePath @param {string} targetPath */
export function isInside(basePath, targetPath) {
  const relative = path.relative(basePath, targetPath);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** @param {string} basePath @param {string} relativePath @param {string} label */
export function resolveInside(basePath, relativePath, label) {
  if (typeof relativePath !== "string" || !relativePath || /^(?:[a-z]:|[\\/])|\0/i.test(relativePath)) {
    throw new Error(`${label} 必须是相对路径：${relativePath}`);
  }
  const targetPath = path.resolve(basePath, relativePath.replaceAll("\\", "/"));
  if (!isInside(basePath, targetPath)) {
    throw new Error(`${label} 超出了允许目录：${relativePath}`);
  }
  return targetPath;
}

/** @param {string} value */
export function isConcreteExclusion(value) {
  if (typeof value !== "string" || /^[a-z]:|[*?]/i.test(value)) return false;
  const parts = value.split(/[\\/]/);
  return !parts.includes("..") && parts.some(part => part !== "" && part !== ".");
}

// 分类目录本身不提供 API。只有同名 HTML 入口标记的目录才是功能。
// 从模块根逐级检查，避免通过软链接进入工作区外部。
function discoverFeatures(moduleDir, root, excludedPaths) {
  let dir = moduleDir;
  for (const part of path.relative(moduleDir, root).split(path.sep)) {
    dir = path.join(dir, part);
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  }
  const features = new Map();
  function walk(folder) {
    const entries = readdirSync(folder, { withFileTypes: true });
    const id = path.basename(folder);
    const entry = folder !== root && entries.some(item =>
      item.isFile() && /\.html?$/i.test(item.name) && path.parse(item.name).name === id);
    if (entry) {
      const key = id.toLowerCase();
      if (features.has(key)) throw new Error(`功能标识重复：${features.get(key)} 和 ${folder}`);
      features.set(key, folder);
    }
    for (const item of entries) {
      if (!item.isDirectory()) continue;
      const child = path.join(folder, item.name);
      if (/^(server|test|storage)$/i.test(item.name)) {
        excludedPaths.push(child);
      } else if (!entry && !excludedPaths.some(excluded => isInside(excluded, child))) {
        walk(child);
      }
    }
  }
  walk(root);
  return [...features.values()];
}

/**
 * 构建和 API 宿主按同一规则解析功能目录。只有整个功能被排除时才停用入口，
 * 旧配置中用于隐藏源码的 foo/server 等路径不影响 API。
 * @param {string} moduleDir
 * @param {{contentDir?: string, exclude?: string[], serverEntry?: string, routeMode?: string}} config
 */
export function resolveModulePaths(moduleDir, config) {
  const { contentDir = "./content", exclude = [], serverEntry } = config;
  const root = resolveInside(moduleDir, contentDir, "contentDir");
  if (!Array.isArray(exclude) || !exclude.every(isConcreteExclusion)) {
    throw new Error("exclude 需要 contentDir 内的具体文件或子目录路径数组");
  }
  const excludedPaths = exclude.map(entry => resolveInside(root, entry, "exclude"));
  const classified = config.routeMode === "feature";
  const excludedFeatures = excludedPaths.filter(target => classified
    ? !path.relative(root, target).split(path.sep).some(part => /^(server|test|storage)$/i.test(part))
    : path.dirname(target) === root);
  const featureRoots = classified ? discoverFeatures(moduleDir, root, excludedPaths) : undefined;
  const entryPath = serverEntry === undefined
    ? undefined
    : resolveInside(moduleDir, serverEntry, "serverEntry");
  return {
    contentDir: root,
    excludedPaths,
    excludedFeatures,
    featureRoots,
    serverEntryPath: entryPath && !excludedFeatures.some(dir => isInside(dir, entryPath))
      ? entryPath
      : undefined,
  };
}
