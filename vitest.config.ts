import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.spec.ts"],
    projects: [
      {
        test: {
          name: "backend",
          include: ["tests/backend/**/*.spec.ts"],
          environment: "node"
        }
      },
      {
        test: {
          name: "frontend",
          include: ["tests/frontend/**/*.spec.ts"],
          environment: "jsdom"
        }
      }
    ]
  }
});
