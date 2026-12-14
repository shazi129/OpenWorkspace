import { describe, expect, it } from "vitest";
import { fromHtml } from "hast-util-from-html";
import { formatFeedMedia } from "../../src/markdown/feed-media";

const entryId = "moods/content/海边 #1/日落";
const render = (html: string) => formatFeedMedia(html, entryId);
const image = (n: number) => `<img src="/_astro/${n}.webp" alt="照片 ${n}">`;

describe("心情图文与视频", () => {
  it("保留纯文字和代码示例", () => {
    const text = "<p>散步。</p><pre>&lt;img src='demo.jpg'&gt;</pre>";
    expect(render(text)).toBe(text);
  });

  it("按正文顺序汇总同段和跨段照片，保留说明与原有图片链接", () => {
    const result = render(`<p>${image(1)}海边散步。</p><p>${image(2)}<br><a href="/photo/3">${image(3)}</a></p>`);
    expect(result).toContain("<p>海边散步。</p>");
    expect(result).not.toContain("<p><br>");
    const grid = fromHtml(result, { fragment: true }).children.at(-1);
    expect(grid).toMatchObject({
      tagName: "div", properties: { className: ["feed-photos"], dataCount: "3" },
      children: [1, 2, 3].map(n => ({
        tagName: "a", properties: { href: n === 3 ? "/photo/3" : `/_astro/${n}.webp` },
        children: [{ tagName: "img", properties: { alt: `照片 ${n}` } }],
      })),
    });
  });

  it("接受九张，第十张报出文件名和数量", () => {
    const nine = Array.from({ length: 9 }, (_, i) => image(i)).join("");
    expect(render(nine)).toContain('data-count="9"');
    expect(() => render(nine + image(9))).toThrow(`${entryId}.md 有 10 张照片`);
  });

  it("相对视频路径和封面基于原文目录，保留来源与字幕", () => {
    const base = "/openworkspace-assets/moods/content/" + encodeURIComponent("海边 #1") + "/";
    const native = render('<p>日落。</p><video poster="./cover.jpg"><source src="./wave.webm"><track src="./wave.vtt"></video>');
    expect(native).toContain(`poster="${base}cover.jpg"`);
    expect(native).toContain(`src="${base}wave.webm"`);
    expect(native).toContain(`src="${base}wave.vtt"`);
    const linked = render('<p><a href="./wave.mp4#t=1">浪声</a></p>');
    expect(linked).toContain(`<video src="${base}wave.mp4#t=1" controls playsinline preload="metadata">`);
  });

  it("正文中的普通视频链接仍可点击", () => {
    const text = '<p>也可以<a href="./wave.mp4">下载视频</a>。</p>';
    expect(render(text)).toBe(text);
  });
});
