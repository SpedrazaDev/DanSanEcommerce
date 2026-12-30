import { defineConfig, devices } from "@playwright/test"

// Requiere `npm run build` antes. Con BASE_URL prueba un sitio ya levantado o publicado.
const external = process.env.BASE_URL
const baseURL = external ?? "http://localhost:3100"

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "movil", use: { ...devices["Pixel 7"] } },
    { name: "escritorio", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: external ? undefined : { command: "npm run start -- -p 3100", url: baseURL, reuseExistingServer: !process.env.CI },
})
