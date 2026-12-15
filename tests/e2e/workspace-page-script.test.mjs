import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadOpenWorkspaceConfig } from "../../src/core/openworkspace-config.mjs";

test("构建只在完整模块页面加载工作区浏览器脚本", () => {
  const { distRoot, workspaceRoot } = loadOpenWorkspaceConfig();
  const enabled = existsSync(path.join(workspaceRoot, "page.js"));
  const files = readdirSync(distRoot, { recursive: true })
    .map(file => file.replaceAll("\\", "/")).filter(file => file.endsWith(".html"));
  assert.ok(files.includes("index.html"), "需要先运行 npm run build");
  for (const file of files) {
    const fragment = file.startsWith("openworkspace-feed/") || file.startsWith("openworkspace-assets/");
    const html = readFileSync(path.join(distRoot, file), "utf8");
    const scripts = html.match(/<script\b[^>]*\bdata-workspace-page\b[^>]*>/g) ?? [];
    assert.equal(scripts.length, enabled && !fragment && file !== "404.html" ? 1 : 0, file);
    if (scripts.length) {
      const url = scripts[0].match(/\bsrc="([^"]+)"/)?.[1];
      assert.ok(url?.startsWith("/_astro/") && existsSync(path.join(distRoot, url)), file);
    }
  }
});
