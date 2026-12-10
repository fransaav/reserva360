// Pruebas de integración Booking API <-> Inventory API.
// Se levantan los procesos reales de ambos servicios. Entre ellos se coloca un
// proxy espía que registra las llamadas, para verificar la colaboración
// (qué endpoints de inventario se invocan y cuáles no) además del resultado.
const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { startInventory, startBooking, startInventorySpy, freePort } = require("../support/stack");

async function postBooking(bookingUrl, payload) {
  const response = await fetch(`${bookingUrl}/bookings`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { status: response.status, body: await response.json() };
}
const getJson = async (url) => (await fetch(url)).json();
const callsTo = (spy) => spy.calls.map(c => `${c.method} ${c.path}`);

describe("Booking API + Inventory API", () => {
  let inventory, spy, booking;

  async function setup(spyOptions) {
    inventory = await startInventory();
    spy = await startInventorySpy(inventory.url, spyOptions);
    booking = await startBooking(spy.url);
  }

  afterEach(async () => {
    await Promise.all([booking?.stop(), spy?.stop(), inventory?.stop()]);
    booking = spy = inventory = undefined;
  });

  describe("con Inventory API operativo", () => {
    beforeEach(() => setup());

    it("IT-01 reserva exitosa: consulta disponibilidad, reserva en inventario y confirma", async () => {
      const result = await postBooking(booking.url, { customerName: "Ana Pérez", roomId: "R101", nights: 2 });

      assert.equal(result.status, 201);
      assert.equal(result.body.data.status, "CONFIRMED");
      assert.equal(result.body.data.roomId, "R101");
      assert.equal(result.body.data.nights, 2);
      assert.equal(result.body.data.customerName, "Ana Pérez");
      assert.match(result.body.data.id, /^B\d{4}$/);
      assert.ok(!Number.isNaN(Date.parse(result.body.data.createdAt)));

      // Colaboración: primero disponibilidad y luego reserva, en ese orden.
      assert.deepEqual(callsTo(spy), ["GET /rooms/R101/availability", "POST /rooms/R101/reserve"]);
      // Efecto en el proveedor: la habitación ya no está disponible.
      const availability = await getJson(`${inventory.url}/rooms/R101/availability`);
      assert.equal(availability.available, false);
      // Efecto en el consumidor: la reserva queda registrada una sola vez.
      const bookings = await getJson(`${booking.url}/bookings`);
      assert.deepEqual(bookings.data.map(b => b.id), [result.body.data.id]);
    });

    it("IT-02 habitación no disponible: rechaza con 409 sin intentar reservar", async () => {
      const result = await postBooking(booking.url, { customerName: "Luis Rojas", roomId: "R103", nights: 1 });

      assert.equal(result.status, 409);
      assert.equal(result.body.error.code, "ROOM_UNAVAILABLE");
      assert.equal(typeof result.body.error.message, "string");
      assert.deepEqual(callsTo(spy), ["GET /rooms/R103/availability"]);
      assert.deepEqual((await getJson(`${booking.url}/bookings`)).data, []);
    });

    it("IT-03 habitación inexistente: propaga el 404 ROOM_NOT_FOUND del inventario", async () => {
      const result = await postBooking(booking.url, { customerName: "Luis Rojas", roomId: "R999", nights: 1 });

      assert.equal(result.status, 404);
      assert.deepEqual(result.body, { error: { code: "ROOM_NOT_FOUND", message: "Habitación no encontrada" } });
      assert.deepEqual(callsTo(spy), ["GET /rooms/R999/availability"]);
      assert.deepEqual((await getJson(`${booking.url}/bookings`)).data, []);
    });

    const invalidPayloads = [
      ["sin customerName", { roomId: "R101", nights: 2 }],
      ["customerName vacío", { customerName: "   ", roomId: "R101", nights: 2 }],
      ["sin roomId", { customerName: "Ana", nights: 2 }],
      ["nights = 0", { customerName: "Ana", roomId: "R101", nights: 0 }],
      ["nights = 31", { customerName: "Ana", roomId: "R101", nights: 31 }],
      ["nights como texto", { customerName: "Ana", roomId: "R101", nights: "2" }],
      ["nights decimal", { customerName: "Ana", roomId: "R101", nights: 1.5 }],
    ];
    it("IT-04 datos inválidos: responde 400 VALIDATION_ERROR sin invocar Inventory API", async () => {
      for (const [caso, payload] of invalidPayloads) {
        const result = await postBooking(booking.url, payload);
        assert.equal(result.status, 400, `caso: ${caso}`);
        assert.equal(result.body.error.code, "VALIDATION_ERROR", `caso: ${caso}`);
      }
      assert.deepEqual(spy.calls, [], "Booking no debe llamar al inventario si la solicitud es inválida");
      assert.equal((await getJson(`${inventory.url}/rooms/R101/availability`)).available, true);
      assert.deepEqual((await getJson(`${booking.url}/bookings`)).data, []);
    });

    it("IT-06 concurrencia: 5 reservas simultáneas de la misma habitación producen una sola confirmación", async () => {
      const attempts = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          postBooking(booking.url, { customerName: `Cliente ${i + 1}`, roomId: "R102", nights: 1 })
        )
      );
      const statuses = attempts.map(a => a.status).sort();
      assert.deepEqual(statuses, [201, 409, 409, 409, 409]);
      attempts.filter(a => a.status === 409).forEach(a => assert.equal(a.body.error.code, "ROOM_UNAVAILABLE"));

      const bookings = (await getJson(`${booking.url}/bookings`)).data;
      assert.equal(bookings.length, 1, "no deben existir reservas duplicadas");
      assert.equal(bookings[0].roomId, "R102");
      assert.equal((await getJson(`${inventory.url}/rooms/R102/availability`)).available, false);
    });

    it("IT-07 doble intento secuencial: la segunda reserva de la misma habitación se rechaza", async () => {
      const first = await postBooking(booking.url, { customerName: "Ana", roomId: "R101", nights: 2 });
      const second = await postBooking(booking.url, { customerName: "Ana", roomId: "R101", nights: 2 });

      assert.equal(first.status, 201);
      assert.equal(second.status, 409);
      assert.equal(second.body.error.code, "ROOM_UNAVAILABLE");
      assert.equal((await getJson(`${booking.url}/bookings`)).data.length, 1);
    });
  });

  it("IT-05 Inventory API caído: responde 503 controlado y no registra reservas", async () => {
    const unusedPort = await freePort();
    booking = await startBooking(`http://127.0.0.1:${unusedPort}`);

    const result = await postBooking(booking.url, { customerName: "Ana", roomId: "R101", nights: 2 });

    assert.equal(result.status, 503);
    assert.deepEqual(result.body, {
      error: { code: "INVENTORY_SERVICE_UNAVAILABLE", message: "No fue posible comunicarse con Inventario" },
    });
    assert.deepEqual((await getJson(`${booking.url}/bookings`)).data, []);
  });

  it("IT-08 fallo parcial: si Inventory falla al reservar (500 no JSON), no se confirma la reserva", async () => {
    await setup({
      fault: (req) => req.method === "POST" && req.url.endsWith("/reserve")
        ? { status: 500, contentType: "text/html", body: "<h1>Internal Server Error</h1>" }
        : null,
    });

    const result = await postBooking(booking.url, { customerName: "Ana", roomId: "R101", nights: 2 });

    assert.equal(result.status, 503);
    assert.equal(result.body.error.code, "INVENTORY_SERVICE_UNAVAILABLE");
    assert.deepEqual(callsTo(spy), ["GET /rooms/R101/availability", "POST /rooms/R101/reserve"]);
    assert.deepEqual((await getJson(`${booking.url}/bookings`)).data, []);
  });
});
