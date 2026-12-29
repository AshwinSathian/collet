import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["tests/ops/**/*.test.{ts,mjs}"], environment: "node" } });
