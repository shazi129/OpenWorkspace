import path from "node:path";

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

/**
 * 构建和 API 宿主按同一规则解析功能目录。只有整个功能被排除时才停用入口，
 * 旧配置中用于隐藏源码的 foo/server 等路径不影响 API。
 * @param {string} moduleDir
 * @param {{contentDir?: string, exclude?: string[], serverEntry?: string}} config
 */
export function resolveModulePaths(moduleDir, config) {
  const { contentDir = "./content", exclude = [], serverEntry } = config;
  const root = resolveInside(moduleDir, contentDir, "contentDir");
  if (!Array.isArray(exclude) || !exclude.every(isConcreteExclusion)) {
    throw new Error("exclude 需要 contentDir 内的具体文件或子目录路径数组");
  }
  const excludedPaths = exclude.map(entry => resolveInside(root, entry, "exclude"));
  const excludedFeatures = excludedPaths.filter(target => path.dirname(target) === root);
  const entryPath = serverEntry === undefined
    ? undefined
    : resolveInside(moduleDir, serverEntry, "serverEntry");
  return {
    contentDir: root,
    excludedPaths,
    excludedFeatures,
    serverEntryPath: entryPath && !excludedFeatures.some(dir => isInside(dir, entryPath))
      ? entryPath
      : undefined,
  };
}
