import { loadSiteManifest, newestContentFirst } from "./content-loader";
import type { ContentFile, ModuleManifest } from "./types";

export interface FeedBatch {
  files: ContentFile[];
  next?: string;
}

export function getFeedBatches(module: ModuleManifest): FeedBatch[] {
  const ordered = newestContentFirst(module.contentFiles);
  const size = module.indexPageSize;
  const count = Math.max(1, Math.ceil(ordered.length / size));
  return Array.from({ length: count }, (_, index) => ({
    files: ordered.slice(index * size, (index + 1) * size),
    next: index + 1 < count ? `/openworkspace-feed/${module.id}/${index + 2}/` : undefined,
  }));
}

export function getFeedFragmentPaths(workspaceRoot?: string) {
  return loadSiteManifest(workspaceRoot).modules.flatMap((module) => {
    if (typeof module.index !== "object" || module.index.type !== "feed") return [];
    const [first, ...rest] = getFeedBatches(module);
    return [
      { params: { module: module.id, batch: "latest" }, props: { files: first.files.slice(0, 1) } },
      ...rest.map((props, i) => ({
        params: { module: module.id, batch: String(i + 2) }, props,
      })),
    ];
  });
}
