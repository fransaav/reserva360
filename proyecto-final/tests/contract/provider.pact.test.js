// Verificación del contrato del lado PROVEEDOR (Inventory API).
// Reproduce cada interacción del pact generado por Booking API contra el
// Inventory API real. Los "provider states" reinician el servicio para partir
// del inventario inicial conocido y lo preparan si hace falta.
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Verifier } = require("@pact-foundation/pact");
const { startInventory, freePort } = require("../support/stack");

const PACT_FILE = path.resolve(__dirname, "..", "..", "pacts", "BookingAPI-InventoryAPI.json");

describe("Inventory API cumple el contrato de Booking API", () => {
  let port, inventory;
  const restart = async () => {
    await inventory?.stop();
    inventory = await startInventory(port);
  };

  before(async () => {
    assert.ok(fs.existsSync(PACT_FILE), "Primero ejecuta las pruebas de consumidor (npm run test:contract:consumer)");
    port = await freePort();
    await restart();
  });
  after(() => inventory?.stop());

  it("verifica todas las interacciones del pact", async () => {
    const output = await new Verifier({
      provider: "InventoryAPI",
      providerBaseUrl: `http://127.0.0.1:${port}`,
      pactUrls: [PACT_FILE],
      logLevel: "warn",
      stateHandlers: {
        // Datos iniciales: R101 y R102 disponibles, R103 no disponible.
        "la habitación R101 existe y está disponible": restart,
        "la habitación R103 existe y no está disponible": restart,
        "la habitación R999 no existe": restart,
      },
    }).verifyProvider();
    assert.ok(output !== undefined);
  });
});
