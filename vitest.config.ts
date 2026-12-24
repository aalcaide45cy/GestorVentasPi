import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { urlPruebas } from "./tests/urls";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    globalSetup: ["./tests/global-setup.ts"],
    // Misma zona horaria que la aplicación instalada
    env: { TZ: "Europe/Madrid", DATABASE_URL: urlPruebas, APP_SECRET: "secreto-solo-para-pruebas-0123456789abcdef0123456789" },
    fileParallelism: false,
    testTimeout: 20000,
  },
});
