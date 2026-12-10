// @ts-check
const { defineConfig, devices } = require("@playwright/test");

// Cada prueba levanta su propia instancia de Reserva360 (fixture "app" en
// tests/ui/fixtures.js), por lo que no hace falta webServer y las pruebas
// pueden correr en paralelo con datos iniciales controlados.
module.exports = defineConfig({
  testDir: "./tests/ui",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "reports/playwright" }], ["junit", { outputFile: "reports/junit/ui.xml" }]],
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
