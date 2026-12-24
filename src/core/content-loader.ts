import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import path from "node:path";
import {
  DEFAULT_CONTENT_CREATE_TIME,
  readContentMetadata,
  readHtmlMetadata,
  type ContentMetadata,
} from "./content-metadata";
import { resolveWorkspaceRoot } from "./openworkspace-config.mjs";
import { isInside, resolveInside, resolveModulePaths } from "./module-paths.mjs";
import {
  DEFAULT_LIST_INDEX,
  parseGlobalConfig,
  parseModuleConfig,
  type ModuleConfig,
} from "./config-schema";
import type {
  ContentFile,
  ContentIndexEntry,
  ContentIndexRouteProps,
  ContentRouteProps,
  ContentTreeNode,
  ModuleManifest,
  RawAssetRouteProps,
  SiteManifest,
} from "./types";

// Astro 会把构建代码打包到输出目录的 .prerender，不能用 import.meta.url
// 反推项目根目录。所有 CLI 命令均从项目根目录运行，因此以 cwd 为准。
export const WORKSPACE_ROOT = resolveWorkspaceRoot();

const contentExtensions = new Set([".md", ".html", ".htm"]);
const collator = new Intl.Collator("zh-CN", {
  numeric: true,
  sensitivity: "base",
});

function compareModuleOrder(
  left: ModuleManifest,
  right: ModuleManifest,
): number {
  const leftIsBottom = left.order < 0;
  const rightIsBottom = right.order < 0;

  if (leftIsBottom !== rightIsBottom) return leftIsBottom ? 1 : -1;

  return left.order - right.order || collator.compare(left.title, right.title);
}

function readJson(filePath: string): unknown {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`无法解析配置文件 ${filePath}`, { cause: error });
  }
}

function toPosix(relativePath: string): string {
  return relativePath.replaceAll(path.sep, "/");
}

function stripContentExtension(relativePath: string): string {
  return relativePath.replace(/\.(?:md|html?)$/i, "");
}

function routeSlug(relativePath: string): string {
  const withoutExtension = stripContentExtension(toPosix(relativePath));

  if (withoutExtension === "index") {
    return "";
  }

  return withoutExtension.replace(/\/index$/i, "");
}

function encodeUrlPath(value: string): string {
  return value
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export function contentHref(moduleId: string, slug: string): string {
  const encodedModule = encodeURIComponent(moduleId);
  const encodedSlug = encodeUrlPath(slug);
  const trailing = encodedSlug.endsWith(".html") ? "" : "/";
  return encodedSlug
    ? `/${encodedModule}/${encodedSlug}${trailing}`
    : `/${encodedModule}/`;
}

export function rawAssetUrl(moduleId: string, moduleRelativePath: string): string {
  return `/openworkspace-assets/${encodeURIComponent(moduleId)}/${encodeUrlPath(moduleRelativePath)}`;
}

function contentKind(filePath: string): ContentFile["kind"] | undefined {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === ".md") return "markdown";
  if (extension === ".html" || extension === ".htm") return "html";
  return undefined;
}

function metadataForContent(
  absolutePath: string,
  kind: ContentFile["kind"],
  feature = false,
): ContentMetadata {
  return kind === "markdown"
    ? readContentMetadata(absolutePath)
    : feature ? readHtmlMetadata(absolutePath) : { createTime: DEFAULT_CONTENT_CREATE_TIME, tags: [] };
}

const privateDirectories = new Set(["server", "test", "storage"]);

export function isContentExcluded(
  filePath: string,
  excludedPaths: readonly string[],
  contentDir: string,
): boolean {
  if (excludedPaths.some(excluded => isInside(excluded, filePath))) return true;
  // 只跳过功能直属的私有目录，同名普通文件和更深的资源目录仍公开。
  const relative = path.relative(contentDir, filePath);
  if (path.isAbsolute(relative)) return false;
  const parts = relative.split(path.sep);
  if (parts.length < 2 || parts[0] === "..") return false;
  const directory = process.platform === "win32" ? parts[1].toLowerCase() : parts[1];
  if (!privateDirectories.has(directory)) return false;
  return parts.length > 2 || statSync(filePath, { throwIfNoEntry: false })?.isDirectory() === true;
}

function listFiles(contentDir: string, excludedPaths: readonly string[], directory = contentDir): string[] {
  if (!existsSync(directory)) return [];

  return readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => collator.compare(left.name, right.name))
    .flatMap((entry): string[] => {
      const absolutePath = path.join(directory, entry.name);
      if (entry.isSymbolicLink() || isContentExcluded(absolutePath, excludedPaths, contentDir)) return [];
      if (entry.isDirectory()) return listFiles(contentDir, excludedPaths, absolutePath);
      return entry.isFile() ? [absolutePath] : [];
    });
}

// Keep iframe URLs and relative asset references stable when moving a feature.
function assetPath(moduleDir: string, contentDir: string, roots: readonly string[], file: string) {
  const root = roots.find(dir => isInside(dir, file));
  return toPosix(path.relative(moduleDir, root
    ? path.join(contentDir, path.basename(root), path.relative(root, file)) : file));
}

function buildContentFiles(
  config: ModuleConfig,
  moduleDir: string,
  contentDir: string,
  modulesRoot: string,
  excludedPaths: readonly string[],
  featureRoots: string[],
): ContentFile[] {
  return listFiles(contentDir, excludedPaths).flatMap((absolutePath) => {
    const kind = contentKind(absolutePath);
    if (!kind) return [];

    const relativePath = toPosix(path.relative(contentDir, absolutePath));
    if (/^index\.(?:md|html?)$/i.test(relativePath)) {
      throw new Error(
        `模块 ${config.id} 的 contentDir 根目录不能包含 index 文件，请将它移动到模块目录`,
      );
    }
    const route = config.htmlRoutes[relativePath];
    const base = path.parse(absolutePath);
    const entry = kind === "html" && featureRoots.includes(base.dir) && base.name === path.basename(base.dir);
    const slug = route ?? (entry ? base.name : routeSlug(relativePath));
    const defaultLabel = route === undefined
      ? path.basename(relativePath, path.extname(relativePath))
      : path.posix.basename(route) || config.title;
    const metadata = metadataForContent(absolutePath, kind, config.routeMode === "feature");
    const title = config.htmlLabels[relativePath] ?? metadata.title ?? defaultLabel;
    const label = kind === "html" ? title : defaultLabel;
    const moduleRelativePath = assetPath(moduleDir, contentDir, featureRoots, absolutePath);
    const icon = path.join(base.dir, "icon.svg");
    const iconUrl = entry && lstatSync(icon, { throwIfNoEntry: false })?.isFile()
      && !isContentExcluded(icon, excludedPaths, contentDir)
      ? rawAssetUrl(config.id, path.posix.join(path.posix.dirname(moduleRelativePath), "icon.svg")) : undefined;

    return [
      {
        absolutePath,
        createTime: metadata.createTime,
        description: metadata.description,
        iconUrl,
        entryId:
          kind === "markdown"
            ? stripContentExtension(
                toPosix(path.relative(modulesRoot, absolutePath)),
              )
            : undefined,
        href: contentHref(config.id, slug),
        kind,
        label,
        rawUrl:
          kind === "html" ? rawAssetUrl(config.id, moduleRelativePath) : undefined,
        relativePath,
        slug,
        tags: metadata.tags,
        title,
      },
    ];
  });
}

function buildModuleIndexFile(
  moduleId: string,
  moduleDir: string,
  indexPath: string,
  modulesRoot: string,
): ContentFile {
  const kind = contentKind(indexPath);
  if (!kind) {
    throw new Error(`模块 ${moduleId} 的 index 必须是 Markdown 或 HTML 文件`);
  }

  const relativePath = toPosix(path.relative(moduleDir, indexPath));
  const metadata = metadataForContent(indexPath, kind);
  const label = path.basename(indexPath, path.extname(indexPath));
  return {
    absolutePath: indexPath,
    createTime: metadata.createTime,
    entryId:
      kind === "markdown"
        ? stripContentExtension(toPosix(path.relative(modulesRoot, indexPath)))
        : undefined,
    href: contentHref(moduleId, ""),
    kind,
    label,
    rawUrl: kind === "html" ? rawAssetUrl(moduleId, relativePath) : undefined,
    relativePath,
    slug: "",
    tags: metadata.tags,
    title: metadata.title ?? label,
  };
}

function newestContentFirst(left: ContentFile, right: ContentFile): number {
  return Date.parse(right.createTime) - Date.parse(left.createTime) || collator.compare(left.title, right.title);
}

function toIndexEntry({ createTime, description, href, kind, tags, title }: ContentFile): ContentIndexEntry {
  return { create: createTime, href, kind, tags, title, ...(description ? { description } : {}) };
}

function earliestCreateTime(nodes: ContentTreeNode[]): string | undefined {
  const timestamps = nodes.flatMap((node) =>
    node.createTime ? [Date.parse(node.createTime)] : [],
  );
  return timestamps.length > 0
    ? new Date(Math.min(...timestamps)).toISOString()
    : undefined;
}

function compareTreeCreateTime(
  left: ContentTreeNode,
  right: ContentTreeNode,
): number {
  const leftTime = left.createTime
    ? Date.parse(left.createTime)
    : Number.NEGATIVE_INFINITY;
  const rightTime = right.createTime
    ? Date.parse(right.createTime)
    : Number.NEGATIVE_INFINITY;

  return rightTime - leftTime || collator.compare(left.label, right.label);
}

function buildTree(
  directory: string,
  moduleId: string,
  contentRoot: string,
  excludedPaths: readonly string[],
  contentByPath?: ReadonlyMap<string, ContentFile>,
  collapseMode: "single" | "matching" = "single",
): ContentTreeNode[] {
  const nodes = readdirSync(directory, { withFileTypes: true })
    .flatMap((entry): ContentTreeNode[] => {
      if (entry.isSymbolicLink()) return [];

      const absolutePath = path.join(directory, entry.name);
      if (isContentExcluded(absolutePath, excludedPaths, contentRoot)) return [];
      const relativePath = toPosix(path.relative(contentRoot, absolutePath));

      if (entry.isDirectory()) {
        const children = buildTree(
          absolutePath,
          moduleId,
          contentRoot,
          excludedPaths,
          contentByPath,
          collapseMode,
        );
        if (children.length === 1 && children[0].kind !== "directory") {
          if (collapseMode === "single") return children;
          // Match the physical file, even when its title or public slug differs.
          const matching = readdirSync(absolutePath, { withFileTypes: true }).some(child =>
            child.isFile() && contentKind(child.name) && path.parse(child.name).name === entry.name &&
            !isContentExcluded(path.join(absolutePath, child.name), excludedPaths, contentRoot));
          if (matching) return children;
        }

        const createTime = earliestCreateTime(children);
        return children.length
          ? [
              {
                children,
                ...(createTime ? { createTime } : {}),
                kind: "directory" as const,
                label: entry.name,
                slug: toPosix(relativePath),
              },
            ]
          : [];
      }

      const kind = contentKind(absolutePath);
      if (!kind) return [];

      const existingContent = contentByPath?.get(path.resolve(absolutePath));
      const slug = existingContent?.slug ?? routeSlug(relativePath);
      const createTime = existingContent
        ? existingContent.createTime
        : metadataForContent(absolutePath, kind).createTime;
      return [
        {
          ...(createTime ? { createTime } : {}),
          href: contentHref(moduleId, slug),
          kind,
          label: existingContent?.label ?? path.basename(entry.name, path.extname(entry.name)),
          slug,
        },
      ];
    });

  return nodes.sort(compareTreeCreateTime);
}

export function buildContentTree(
  contentRoot: string,
  moduleId: string,
  contentFiles?: readonly ContentFile[],
  excludedPaths: readonly string[] = [],
  collapseMode: "single" | "matching" = "single",
): ContentTreeNode[] {
  if (!existsSync(contentRoot)) return [];
  const contentByPath = contentFiles
    ? new Map(
        contentFiles.map((file) => [path.resolve(file.absolutePath), file]),
      )
    : undefined;
  return buildTree(contentRoot, moduleId, contentRoot, excludedPaths, contentByPath, collapseMode);
}

function validateModulePaths(moduleDir: string, config: ModuleConfig) {
  const { contentDir, excludedPaths, serverEntryPath, featureRoots = [] } = resolveModulePaths(moduleDir, config);
  const iconPath = resolveInside(moduleDir, config.icon, "icon");
  const configuredIndex = config.index ?? (existsSync(path.join(moduleDir, "index.md")) ? "index.md" : DEFAULT_LIST_INDEX);
  const index: ModuleManifest["index"] = typeof configuredIndex === "string"
    ? { type: "file", absolutePath: resolveInside(moduleDir, configuredIndex, "index") }
    : configuredIndex;
  const indexPath = index.type === "file" ? index.absolutePath : undefined;

  for (const [label, target] of [
    ["icon", iconPath],
    ...(indexPath ? [["index", indexPath] as const] : []),
  ] as const) {
    if (isContentExcluded(target, excludedPaths, contentDir)) {
      throw new Error(`模块 ${config.id} 的 ${label} 命中了 exclude：${target}`);
    }
    if (!existsSync(target)) {
      throw new Error(`模块 ${config.id} 的 ${label} 不存在：${target}`);
    }
  }

  if (existsSync(contentDir) && !statSync(contentDir).isDirectory()) {
    throw new Error(`模块 ${config.id} 的 contentDir 必须是目录`);
  }

  if (
    indexPath &&
    !contentExtensions.has(path.extname(indexPath).toLowerCase())
  ) {
    throw new Error(`模块 ${config.id} 的 index 必须是 Markdown 或 HTML 文件`);
  }

  if (serverEntryPath && !statSync(serverEntryPath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`模块 ${config.id} 的 serverEntry 不存在或不是文件：${serverEntryPath}`);
  }

  return { contentDir, excludedPaths, iconPath, index, featureRoots };
}

function loadModule(
  moduleDir: string,
  directoryName: string,
  modulesRoot: string,
): ModuleManifest | undefined {
  const configPath = path.join(moduleDir, "config.json");
  if (!existsSync(configPath)) return undefined;

  const config = parseModuleConfig(readJson(configPath));
  if (config.id !== directoryName) {
    throw new Error(`模块目录名 ${directoryName} 必须与 config.json 中的 id ${config.id} 一致`);
  }

  // 未发布及需要认证的模块不能进入静态产物。private 只隐藏导航，
  // 仍属于可通过 URL 访问的公开静态内容。
  if (!config.publish || config.access !== "public") return undefined;

  const { contentDir, excludedPaths, iconPath, index, featureRoots } = validateModulePaths(moduleDir, config);
  const indexPath = index.type === "file" ? index.absolutePath : undefined;
  const scannedContentFiles = buildContentFiles(
    config,
    moduleDir,
    contentDir,
    modulesRoot,
    excludedPaths,
    featureRoots,
  ).sort(newestContentFirst);
  for (const field of ["htmlRoutes", "htmlLabels"] as const) {
    for (const source of Object.keys(config[field])) {
      const target = resolveInside(contentDir, source, field);
      if (excludedPaths.some(excluded => isInside(excluded, target))) continue;
      const file = scannedContentFiles.find(candidate => candidate.relativePath === source);
      if (!file) {
        throw new Error(`模块 ${config.id} 的 ${field} 找不到已发布页面：${source}`);
      }
      if (field === "htmlRoutes" && !file.slug && file.absolutePath !== indexPath) {
        throw new Error(`模块 ${config.id} 的 htmlRoutes 只能将指定的 index 映射到模块根路径`);
      }
    }
  }
  const contentIndexFile = indexPath
    ? scannedContentFiles.find(
        (file) => path.resolve(file.absolutePath) === path.resolve(indexPath),
      )
    : undefined;
  const indexFile = indexPath
    ? (contentIndexFile ??
      buildModuleIndexFile(config.id, moduleDir, indexPath, modulesRoot))
    : undefined;
  const contentFiles = indexFile
    ? contentIndexFile
      ? scannedContentFiles
      : [indexFile, ...scannedContentFiles]
    : scannedContentFiles;

  const duplicateSlug = contentFiles.find(
    (file, index) =>
      contentFiles.findIndex((candidate) => candidate.slug === file.slug) !== index,
  );
  if (duplicateSlug) {
    throw new Error(`模块 ${config.id} 存在重复内容 URL：${duplicateSlug.href}`);
  }

  const iconRelativePath = toPosix(path.relative(moduleDir, iconPath));

  return {
    ...config,
    absoluteContentDir: contentDir,
    absoluteModuleDir: moduleDir,
    featureRoots,
    excludedPaths,
    contentFiles,
    contentIndex: scannedContentFiles.map(toIndexEntry),
    href: indexFile?.href ?? contentHref(config.id, ""),
    iconUrl: rawAssetUrl(config.id, iconRelativePath),
    index,
    indexSlug: indexFile?.slug ?? "",
    tree: buildContentTree(contentDir, config.id, scannedContentFiles, excludedPaths,
      config.collapseMode ?? (config.routeMode === "feature" ? "matching" : "single")),
  };
}

export function loadSiteManifest(workspaceRoot = WORKSPACE_ROOT): SiteManifest {
  const globalConfigPath = path.join(workspaceRoot, "config.json");
  const globalConfig = parseGlobalConfig(readJson(globalConfigPath));
  const modulesRoot = path.join(workspaceRoot, "modules");

  if (!existsSync(modulesRoot) || !statSync(modulesRoot).isDirectory()) {
    throw new Error(`workspace/modules 不存在：${modulesRoot}`);
  }

  const buildFilter = process.env.OPENWORKSPACE_BUILD_MODULES?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const modules = readdirSync(modulesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
    .filter((entry) => !buildFilter || buildFilter.length === 0 || buildFilter.includes(entry.name))
    .map((entry) =>
      loadModule(path.join(modulesRoot, entry.name), entry.name, modulesRoot),
    )
    .filter((module): module is ModuleManifest => Boolean(module))
    .sort(compareModuleOrder);

  if (!buildFilter && modules.length === 0) {
    throw new Error("workspace/modules 中没有可静态发布的模块");
  }

  if (!buildFilter && !modules.some((module) => module.id === globalConfig.defaultModule)) {
    throw new Error(
      `defaultModule ${globalConfig.defaultModule} 不存在，或未进入静态发布`,
    );
  }

  return { ...globalConfig, modules };
}

function iframeUrl(file: ContentFile, indexSlug: string): string | undefined {
  if (!file.rawUrl || file.slug !== indexSlug) return file.rawUrl;
  const version = createHash("sha256").update(readFileSync(file.absolutePath)).digest("hex").slice(0, 16);
  return `${file.rawUrl}?v=${version}`;
}

export function getContentRoutePaths(workspaceRoot = WORKSPACE_ROOT) {
  return loadSiteManifest(workspaceRoot).modules.flatMap((module) => {
    const contentRoutes = module.contentFiles.map((file) => ({
      params: {
        module: module.id,
        slug: file.slug || undefined,
      },
      props: {
        entryId: file.entryId,
        href: file.href,
        kind: file.kind,
        label: file.label,
        moduleId: module.id,
        rawUrl: iframeUrl(file, module.indexSlug),
        relativePath: file.relativePath,
        slug: file.slug,
      } satisfies ContentRouteProps,
    }));

    return module.index.type !== "file"
      ? [
          {
            params: { module: module.id, slug: undefined },
            props: {
              href: module.href,
              kind: "generated-index",
              label: module.title,
              moduleId: module.id,
              relativePath: "",
              slug: "",
            } satisfies ContentRouteProps,
          },
          ...contentRoutes,
        ]
      : contentRoutes;
  });
}

export function getContentIndexRoutePaths(workspaceRoot = WORKSPACE_ROOT) {
  return loadSiteManifest(workspaceRoot).modules.map((module) => ({
    params: { module: module.id },
    props: {
      entries: module.contentIndex,
    } satisfies ContentIndexRouteProps,
  }));
}

function contentType(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();
  const types: Record<string, string> = {
    ".css": "text/css; charset=utf-8",
    ".gif": "image/gif",
    ".htm": "text/html; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
    ".mp4": "video/mp4",
    ".ogv": "video/ogg",
    ".png": "image/png",
    ".svg": "image/svg+xml; charset=utf-8",
    ".vtt": "text/vtt; charset=utf-8",
    ".webm": "video/webm",
    ".webp": "image/webp",
  };
  return types[extension] ?? "application/octet-stream";
}

export function getRawAssetRoutePaths(workspaceRoot = WORKSPACE_ROOT) {
  return loadSiteManifest(workspaceRoot).modules.flatMap((module) => {
    const iconPath = resolveInside(module.absoluteModuleDir, module.icon, "icon");
    const assetPaths = [
      iconPath,
      ...module.contentFiles
        .filter((file) => file.kind === "html")
        .map((file) => file.absolutePath),
      ...listFiles(module.absoluteContentDir, module.excludedPaths).filter(
        (filePath) => path.extname(filePath).toLowerCase() !== ".md",
      ),
    ];

    const emitted = new Set<string>();
    return [...new Set(assetPaths)].map((absolutePath) => {
      const relativePath = assetPath(module.absoluteModuleDir, module.absoluteContentDir, module.featureRoots, absolutePath);
      if (emitted.has(relativePath)) throw new Error(`模块 ${module.id} 存在重复资源路径：${relativePath}`);
      emitted.add(relativePath);
      return {
        params: {
          module: module.id,
          path: relativePath,
        },
        props: {
          absolutePath,
          contentType: contentType(absolutePath),
        } satisfies RawAssetRouteProps,
      };
    });
  });
}
