import { z } from "zod";

const relativePathSchema = z
  .string()
  .min(1)
  .refine((value) => !value.includes("\0"), "路径不能包含空字符")
  .refine((value) => !/^(?:[a-zA-Z]:[\\/]|[\\/])/.test(value), "路径必须是相对路径");

const excludedPathSchema = relativePathSchema
  .refine((value) => !/^[a-z]:|[*?]/i.test(value), "exclude 需要具体的相对路径")
  .refine((value) => {
    const parts = value.split(/[\\/]/);
    return !parts.includes("..") && parts.some((part) => part !== "" && part !== ".");
  }, "exclude 必须指向 contentDir 内的文件或子目录");

const htmlRouteSchema = z.string().refine(
  (slug) => slug === "" || slug.split("/").every(part => /^[\p{L}\p{M}\p{N}_-]+$/u.test(part)),
  "HTML 页面路径须由文字、数字、下划线或连字符组成，用 / 分隔，首页可留空",
);

export const DEFAULT_LIST_INDEX = { type: "list", pageSize: 20 } as const;

const generatedIndexSchema = z
  .object({
    type: z.enum(["list", "feed", "generated"]).transform(type => type === "generated" ? "list" : type),
    pageSize: z.number().int().min(1).max(100).default(DEFAULT_LIST_INDEX.pageSize),
  })
  .strict();

export const globalConfigSchema = z
  .object({
    title: z.string().min(1).default("OpenWorkspace"),
    description: z.string().default(""),
    defaultModule: z.string().min(1),
  })
  .strict();

export const moduleConfigSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .regex(/^[a-z0-9][a-z0-9-]*$/, "模块 id 只能包含小写字母、数字和连字符"),
    title: z.string().min(1),
    order: z
      .number()
      .int()
      .refine((value) => value !== 0, "order 不能为 0")
      .default(100),
    access: z.enum(["public", "authenticated", "allowlist"]).default("public"),
    private: z.boolean().default(false),
    publish: z.boolean().default(true),
    icon: relativePathSchema.default("./icon.svg"),
    contentDir: relativePathSchema.default("./content"),
    exclude: z.array(excludedPathSchema).default([]),
    htmlRoutes: z.record(relativePathSchema.regex(/\.html?$/i), htmlRouteSchema).default({}),
    showDirectoryTree: z.boolean().default(false),
    htmlLayout: z.enum(["workspace", "standalone"]).default("workspace"),
    index: z.union([relativePathSchema, generatedIndexSchema]).optional(),
    allowIndexTopNavigation: z.boolean().optional(),
    runtime: z.enum(["static", "client", "server"]).default("static"),
    serverEntry: relativePathSchema.optional(),
  })
  .strict()
  .superRefine((config, context) => {
    if (config.runtime === "server" && !config.serverEntry) {
      context.addIssue({
        code: "custom",
        message: "runtime 为 server 时必须配置 serverEntry",
        path: ["serverEntry"],
      });
    }
    if (config.runtime !== "server" && config.serverEntry) {
      context.addIssue({
        code: "custom",
        message: "只有 server 模块可以配置 serverEntry",
        path: ["serverEntry"],
      });
    }
  });

export type GlobalConfig = z.infer<typeof globalConfigSchema>;
export type ModuleConfig = z.infer<typeof moduleConfigSchema>;
export type GeneratedIndexConfig = z.infer<typeof generatedIndexSchema>;

export function parseGlobalConfig(input: unknown): GlobalConfig {
  return globalConfigSchema.parse(input);
}

export function parseModuleConfig(input: unknown): ModuleConfig {
  return moduleConfigSchema.parse(input);
}
