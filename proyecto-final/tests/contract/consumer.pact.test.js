// Pruebas de contrato del lado CONSUMIDOR (Booking API) con Pact.
// Cada prueba declara la interacción que Booking espera de Inventory API y la
// ejecuta con el cliente real de Booking contra el mock server de Pact.
// Resultado: pacts/BookingAPI-InventoryAPI.json, que luego verifica el proveedor.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { PactV3, MatchersV3 } = require("@pact-foundation/pact");
const { checkAvailability, reserveRoom } = require("../../src/clients/inventoryClient");

const { like, boolean, string, timestamp } = MatchersV3;

const provider = new PactV3({
  consumer: "BookingAPI",
  provider: "InventoryAPI",
  dir: path.resolve(__dirname, "..", "..", "pacts"),
  logLevel: "warn",
});

const JSON_HEADER = { "Content-Type": "application/json; charset=utf-8" };
// Estructura estable de error que Booking reenvía tal cual a sus clientes.
const errorBody = (code, message) => ({ error: { code, message: string(message) } });

describe("Contrato BookingAPI -> InventoryAPI", () => {
  it("CT-01 consulta de disponibilidad exitosa (200, habitación disponible)", async () => {
    provider
      .given("la habitación R101 existe y está disponible")
      .uponReceiving("una consulta de disponibilidad de una habitación disponible")
      .withRequest({ method: "GET", path: "/rooms/R101/availability" })
      .willRespondWith({
        status: 200,
        headers: JSON_HEADER,
        body: {
          roomId: "R101",
          available: true,
          checkedAt: timestamp("yyyy-MM-dd'T'HH:mm:ss.SSSX", "2026-12-10T12:00:00.000Z"),
        },
      });

    await provider.executeTest(async (mock) => {
      const result = await checkAvailability(mock.url, "R101");
      assert.equal(result.status, 200);
      assert.equal(result.body.roomId, "R101");
      assert.equal(result.body.available, true);
    });
  });

  it("CT-02 consulta de disponibilidad de habitación no disponible (200, available=false)", async () => {
    provider
      .given("la habitación R103 existe y no está disponible")
      .uponReceiving("una consulta de disponibilidad de una habitación ocupada")
      .withRequest({ method: "GET", path: "/rooms/R103/availability" })
      .willRespondWith({
        status: 200,
        headers: JSON_HEADER,
        body: { roomId: "R103", available: boolean(false), checkedAt: like("2026-12-10T12:00:00.000Z") },
      });

    await provider.executeTest(async (mock) => {
      const result = await checkAvailability(mock.url, "R103");
      assert.equal(result.status, 200);
      assert.equal(result.body.available, false);
    });
  });

  it("CT-03 habitación inexistente (404 y estructura de error ROOM_NOT_FOUND)", async () => {
    provider
      .given("la habitación R999 no existe")
      .uponReceiving("una consulta de disponibilidad de una habitación inexistente")
      .withRequest({ method: "GET", path: "/rooms/R999/availability" })
      .willRespondWith({ status: 404, headers: JSON_HEADER, body: errorBody("ROOM_NOT_FOUND", "Habitación no encontrada") });

    await provider.executeTest(async (mock) => {
      const result = await checkAvailability(mock.url, "R999");
      assert.equal(result.status, 404);
      assert.equal(result.body.error.code, "ROOM_NOT_FOUND");
    });
  });

  it("CT-04 solicitud de reserva de inventario exitosa (200, HELD)", async () => {
    provider
      .given("la habitación R101 existe y está disponible")
      .uponReceiving("una solicitud para reservar una habitación disponible")
      .withRequest({ method: "POST", path: "/rooms/R101/reserve" })
      .willRespondWith({
        status: 200,
        headers: JSON_HEADER,
        body: { roomId: "R101", reserved: true, status: "HELD" },
      });

    await provider.executeTest(async (mock) => {
      const result = await reserveRoom(mock.url, "R101");
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, { roomId: "R101", reserved: true, status: "HELD" });
    });
  });

  it("CT-05 conflicto al reservar una habitación no disponible (409 ROOM_UNAVAILABLE)", async () => {
    provider
      .given("la habitación R103 existe y no está disponible")
      .uponReceiving("una solicitud para reservar una habitación ocupada")
      .withRequest({ method: "POST", path: "/rooms/R103/reserve" })
      .willRespondWith({ status: 409, headers: JSON_HEADER, body: errorBody("ROOM_UNAVAILABLE", "La habitación no está disponible") });

    await provider.executeTest(async (mock) => {
      const result = await reserveRoom(mock.url, "R103");
      assert.equal(result.status, 409);
      assert.equal(result.body.error.code, "ROOM_UNAVAILABLE");
    });
  });

  it("CT-06 error del proveedor al reservar una habitación inexistente (404, estructura estable)", async () => {
    provider
      .given("la habitación R999 no existe")
      .uponReceiving("una solicitud para reservar una habitación inexistente")
      .withRequest({ method: "POST", path: "/rooms/R999/reserve" })
      .willRespondWith({ status: 404, headers: JSON_HEADER, body: errorBody("ROOM_NOT_FOUND", "Habitación no encontrada") });

    await provider.executeTest(async (mock) => {
      const result = await reserveRoom(mock.url, "R999");
      assert.equal(result.status, 404);
      assert.deepEqual(Object.keys(result.body), ["error"]);
      assert.deepEqual(Object.keys(result.body.error).sort(), ["code", "message"]);
    });
  });
});
