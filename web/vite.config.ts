import { cloudflare } from "@cloudflare/vite-plugin";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const config = defineConfig({
  define: {
    // Every deploy drops the previous hashed assets, so each build gets its own HTML cache.
    __BUILD_ID__: JSON.stringify(Date.now().toString(36)),
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools(),
    cloudflare({
      viteEnvironment: { name: "ssr" },
      configPath: "../wrangler.jsonc",
    }),
    tailwindcss(),
    // Long-tail detail pages are served from static shells via _redirects (ADR 0021,
    // ADR 0022). Prerender one shell per page type with the shell header, so
    // the server skips loaders like SPA mode, without SPA mode's dev override.
    tanstackStart({
      prerender: { autoStaticPathsDiscovery: false, crawlLinks: false },
      pages: Object.entries({
        chapters: "/chapters/1",
        characters: "/characters/1",
        persons: "/persons/1",
        "subject-characters": "/subjects/1/characters",
        "subject-persons": "/subjects/1/persons",
      }).map(([shell, path]) => ({
        path,
        prerender: {
          enabled: true,
          outputPath: `/_shells/${shell}.html`,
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
