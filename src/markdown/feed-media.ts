import { fromHtml } from "hast-util-from-html";
import { toHtml } from "hast-util-to-html";
import type { Element, RootContent } from "hast";
import { rawAssetUrl } from "../core/content-loader";

const videoFile = /\.(?:mp4|m4v|mov|webm|ogv)(?:[?#].*)?$/i;
const photoFile = /\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i;

function hasContent(node: RootContent): boolean {
  if (node.type === "element") return node.tagName !== "br";
  return node.type === "text" && node.value.trim() !== "";
}

export function formatFeedMedia(html: string, entryId: string): string {
  const root = fromHtml(html, { fragment: true });
  const photos: Element[] = [];
  const videos: Element[] = [];
  const [moduleId, ...path] = entryId.split("/");
  const base = new URL(rawAssetUrl(moduleId, path.join("/")), "https://workspace.invalid");

  // 相对地址按原 Markdown 的位置解析，首页、分页和介绍页可以共用同一片段。
  function resolveMediaUrl(value: string): string {
    if (/^(?:[a-z][\w+.-]*:|\/)/i.test(value)) return value;
    const url = new URL(value, base);
    return url.pathname + url.search + url.hash;
  }

  function collectPhoto(image: Element, link?: Element) {
    const src = image.properties.src;
    if (typeof src === "string") image.properties.src = resolveMediaUrl(src);
    if (link) {
      const href = link.properties.href;
      if (typeof href === "string" && photoFile.test(href)) link.properties.href = resolveMediaUrl(href);
    } else if (typeof image.properties.src === "string" && /^(?:https?:\/\/|\/)/i.test(image.properties.src)) {
      link = {
        type: "element", tagName: "a", properties: { href: image.properties.src }, children: [image],
      };
    }
    photos.push(link ?? image);
  }

  function collectVideo(video: Element) {
    for (const node of [video, ...video.children]) {
      if (node.type !== "element") continue;
      for (const attr of ["src", "poster"]) {
        const value = node.properties[attr];
        if (typeof value === "string") node.properties[attr] = resolveMediaUrl(value);
      }
    }
    video.properties.controls = true;
    video.properties.playsInline = true;
    video.properties.preload ??= "metadata";
    videos.push(video);
  }

  function keepInBody(node: RootContent, standalone: boolean): boolean {
    if (node.type !== "element") return true;
    if (node.tagName === "img") {
      collectPhoto(node);
      return false;
    }
    if (node.tagName === "video") {
      collectVideo(node);
      return false;
    }
    if (node.tagName === "a") {
      const children = node.children.filter(hasContent);
      const first = children[0];
      if (children.length === 1 && first.type === "element" && first.tagName === "img") {
        collectPhoto(first, node);
        return false;
      }
      const href = node.properties.href;
      if (standalone && typeof href === "string" && videoFile.test(href)) {
        node.properties.href = resolveMediaUrl(href);
        collectVideo({ type: "element", tagName: "video", properties: { src: href }, children: [node] });
        return false;
      }
    }

    const count = photos.length + videos.length;
    const standaloneLink = node.tagName === "p" && node.children.filter(hasContent).length === 1;
    node.children = node.children.filter(child => keepInBody(child, standaloneLink));
    // 移除抽出媒体后只剩换行的段落，同时保留作者的其他正文结构。
    return count === photos.length + videos.length || node.children.some(hasContent);
  }

  root.children = root.children.filter(child => keepInBody(child, true));
  if (!photos.length && !videos.length) return html;
  if (photos.length > 9) {
    throw new Error(`${entryId}.md 有 ${photos.length} 张照片，每条心情最多 9 张。`);
  }
  if (photos.length) {
    root.children.push({
      type: "element", tagName: "div",
      properties: { className: ["feed-photos"], dataCount: String(photos.length) },
      children: photos,
    });
  }
  for (const video of videos) {
    root.children.push({ type: "element", tagName: "div", properties: { className: ["feed-video"] }, children: [video] });
  }
  return toHtml(root);
}
