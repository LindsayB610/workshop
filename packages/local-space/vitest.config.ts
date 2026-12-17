import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true, // Testing Library registers cleanup with the global afterEach.
    include: ["packages/local-space/*.test.{ts,tsx}"],
  },
});
