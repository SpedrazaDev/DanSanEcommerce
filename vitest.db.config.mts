import { defineConfig } from "vitest/config"

// Comparten una sola base: los archivos corren en serie.
export default defineConfig({
  test: { include: ["tests/db/**/*.test.ts"], environment: "node", fileParallelism: false, testTimeout: 15_000 },
})
