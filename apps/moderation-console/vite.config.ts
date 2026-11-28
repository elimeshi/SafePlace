import { defineConfig } from "vitest/config";

// No React plugin: esbuild's automatic JSX runtime is enough for an internal tool (no fast refresh).
export default defineConfig({
  esbuild: { jsx: "automatic" },
  server: { port: 5180 },
  // Generous timeouts: on a loaded box (full turbo run) a jsdom render alone can take seconds.
  test: { environment: "jsdom", testTimeout: 30_000 },
});
