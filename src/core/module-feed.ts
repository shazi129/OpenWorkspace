import { loadSiteManifest } from "./content-loader";
import type { ContentFile, ModuleManifest } from "./types";

export interface FeedBatch {
  files: ContentFile[];
  next?: string;
}

export function getFeedBatch(module: ModuleManifest, pageSize: number, page = 1): FeedBatch {
  const end = page * pageSize;
  return {
    files: module.contentFiles.slice(end - pageSize, end),
    next: end < module.contentFiles.length ? `/openworkspace-feed/${module.id}/${page + 1}/` : undefined,
  };
}

export function getFeedFragmentPaths(workspaceRoot?: string) {
  return loadSiteManifest(workspaceRoot).modules.flatMap((module) => {
    if (module.index.type !== "feed") return [];
    const { pageSize } = module.index;
    const pages = Math.ceil(module.contentFiles.length / pageSize);
    return [
      { params: { module: module.id, batch: "latest" }, props: { files: module.contentFiles.slice(0, 1) } },
      ...Array.from({ length: Math.max(0, pages - 1) }, (_, i) => ({
        params: { module: module.id, batch: String(i + 2) },
        props: getFeedBatch(module, pageSize, i + 2),
      })),
    ];
  });
}
