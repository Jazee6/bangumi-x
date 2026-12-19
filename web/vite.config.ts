import { cloudflare } from "@cloudflare/vite-plugin";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools(),
    cloudflare({
      viteEnvironment: { name: "ssr" },
      configPath: "../wrangler.jsonc",
    }),
    tailwindcss(),
    // Long-tail detail pages are served from static shells via public/_redirects
    // (ADR 0022). Prerender one shell per detail type with the shell header, so
    // the server skips loaders like SPA mode, without SPA mode's dev override.
    tanstackStart({
      prerender: { autoStaticPathsDiscovery: false, crawlLinks: false },
      pages: ["chapters", "characters", "persons"].map((collection) => ({
        path: `/${collection}/1`,
        prerender: {
          enabled: true,
          outputPath: `/_shells/${collection}.html`,
          headers: { "X-TSS_SHELL": "true" },
        },
        sitemap: { exclude: true },
      })),
    }),
    viteReact(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
});

export default config;
