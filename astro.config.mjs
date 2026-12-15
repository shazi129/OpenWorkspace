import { satteri } from "@astrojs/markdown-satteri";
import { defineConfig } from "astro/config";
import {
  resolveDistRoot,
  resolveThemePath,
  resolveWorkspaceRoot,
} from "./src/core/openworkspace-config.mjs";
import { mathRendererPlugin } from "./src/markdown/math-renderer";
import { rawHtmlImagePlugin } from "./src/markdown/raw-html-image";
import { tocMarkerPlugin } from "./src/markdown/toc-marker";

export default defineConfig({
  outDir: resolveDistRoot(),
  markdown: {
    processor: satteri({
      features: { math: true },
      mdastPlugins: [
        tocMarkerPlugin,
        mathRendererPlugin,
        rawHtmlImagePlugin,
      ],
    }),
  },
  output: "static",
  trailingSlash: "ignore",
  vite: {
    server: {
      proxy: {
        "/api/": `http://127.0.0.1:${Number(process.env.OPENWORKSPACE_API_PORT ?? 4174)}`,
      },
    },
    resolve: {
      alias: {
        "@openworkspace-site": resolveWorkspaceRoot(),
        "@openworkspace-theme": resolveThemePath(),
      },
    },
  },
});
