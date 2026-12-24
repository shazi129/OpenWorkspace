import type { GeneratedIndexConfig, GlobalConfig, ModuleConfig } from "./config-schema";

export type ContentKind = "markdown" | "html";

export interface ContentFile {
  absolutePath: string;
  iconUrl?: string;
  description?: string;
  createTime: string;
  entryId?: string;
  href: string;
  kind: ContentKind;
  label: string;
  rawUrl?: string;
  relativePath: string;
  slug: string;
  tags: string[];
  title: string;
}

export interface ContentIndexEntry {
  create: string;
  description?: string;
  href: string;
  kind: ContentKind;
  tags: string[];
  title: string;
}

export interface ContentTreeNode {
  children?: ContentTreeNode[];
  createTime?: string;
  href?: string;
  kind: "directory" | ContentKind;
  label: string;
  slug: string;
}

export interface ModuleManifest extends Omit<ModuleConfig, "index"> {
  excludedPaths: string[];
  featureRoots: string[];
  absoluteContentDir: string;
  absoluteModuleDir: string;
  contentFiles: ContentFile[];
  contentIndex: ContentIndexEntry[];
  href: string;
  iconUrl: string;
  index: { type: "file"; absolutePath: string } | GeneratedIndexConfig;
  indexSlug: string;
  tree: ContentTreeNode[];
}

export interface SiteManifest extends GlobalConfig {
  modules: ModuleManifest[];
}

export interface ContentRouteProps {
  entryId?: string;
  href: string;
  kind: ContentKind | "generated-index";
  label: string;
  moduleId: string;
  rawUrl?: string;
  relativePath: string;
  slug: string;
}

export interface ContentIndexRouteProps {
  entries: ContentIndexEntry[];
}

export interface RawAssetRouteProps {
  absolutePath: string;
  contentType: string;
}
