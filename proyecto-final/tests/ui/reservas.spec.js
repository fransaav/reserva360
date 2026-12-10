// Pruebas UI end-to-end de Reserva360 con Playwright.
// Cada prueba usa una instancia propia de la aplicación (fixture "app").
const { test, expect } = require("./fixtures");
const { ReservaPage } = require("./pages/ReservaPage");

test.describe("Reserva360 - flujos críticos de la interfaz", () => {
  let ui;
  test.beforeEach(async ({ page, app }) => {
    ui = new ReservaPage(page);
    await ui.open(app.url);
  });

  test("UI-01 la pantalla carga y presenta las habitaciones con su estado", async () => {
    await expect(ui.status).toHaveText("Servicios operativos");
    await expect(ui.roomCards).toHaveCount(3);
    await expect(ui.roomCard("R101")).toContainText("Suite Andina");
    await expect(ui.roomCard("R101").getByText("Disponible", { exact: true })).toBeVisible();
    await expect(ui.roomCard("R102").getByText("Disponible", { exact: true })).toBeVisible();
    await expect(ui.roomCard("R103").getByText("No disponible")).toBeVisible();
    await expect(ui.bookingList).toHaveText("Todavía no hay reservas.");
  });

  test("UI-02 la habitación no disponible no puede seleccionarse", async () => {
    const options = ui.room.locator("option");
    await expect(options).toHaveText(["Selecciona una habitación", "R101 – Suite Andina", "R102 – Habitación Ejecutiva"]);
    await expect(ui.room.locator('option[value="R103"]')).toHaveCount(0);
    await expect(ui.room.selectOption("R103", { timeout: 1000 })).rejects.toThrow();
  });

  test("UI-03 un usuario completa una reserva válida y recibe confirmación", async () => {
    await ui.book({ name: "Ana Pérez", roomId: "R101", nights: 3 });

    await expect(ui.message).toHaveText("Reserva B0001 confirmada correctamente.");
    // El formulario se limpia para una nueva reserva.
    await expect(ui.guestName).toHaveValue("");
    await expect(ui.nights).toHaveValue("2");
  });

  test("UI-04a un formulario incompleto muestra la validación del navegador y no envía la reserva", async ({ page }) => {
    let bookingRequests = 0;
    page.on("request", req => { if (req.method() === "POST" && req.url().includes("/bookings")) bookingRequests++; });

    await ui.book({ roomId: "R101" }); // sin nombre del huésped

    await expect(ui.guestName).toHaveJSProperty("validity.valueMissing", true);
    expect(await ui.guestName.evaluate(el => el.validationMessage)).not.toBe("");
    await expect(ui.message).toHaveText("");
    await expect(ui.bookingList).toHaveText("Todavía no hay reservas.");
    expect(bookingRequests).toBe(0);
  });

  test("UI-04b noches fuera de rango (31) se bloquea con un mensaje de validación", async () => {
    await ui.book({ name: "Ana Pérez", roomId: "R101", nights: 31 });

    await expect(ui.nights).toHaveJSProperty("validity.rangeOverflow", true);
    expect(await ui.nights.evaluate(el => el.validationMessage)).not.toBe("");
    await expect(ui.bookingList).toHaveText("Todavía no hay reservas.");
  });

  test("UI-04c un nombre solo con espacios lo rechaza el servidor y la UI muestra el error", async () => {
    await ui.book({ name: "   ", roomId: "R101", nights: 2 });

    await expect(ui.message).toHaveText("customerName, roomId y nights (1-30) son obligatorios");
    await expect(ui.bookingList).toHaveText("Todavía no hay reservas.");
  });

  test("UI-05 tras confirmar, la habitación deja de estar disponible y la reserva aparece en el listado", async () => {
    await ui.book({ name: "Carlos Vaca", roomId: "R102", nights: 4 });

    await expect(ui.message).toHaveText("Reserva B0001 confirmada correctamente.");
    await expect(ui.roomCard("R102").getByText("No disponible")).toBeVisible();
    await expect(ui.room.locator('option[value="R102"]')).toHaveCount(0);
    await expect(ui.bookingList.locator(".booking-row")).toHaveCount(1);
    await expect(ui.bookingList.locator(".booking-row")).toHaveText("B0001 · Carlos Vaca · R102 · 4 noches · CONFIRMED");
  });

  test("UI-06 si otro usuario reserva la habitación antes, la UI informa que ya no está disponible", async ({ app }) => {
    // Otro cliente reserva R101 por la API mientras la página sigue abierta.
    const other = await fetch(`${app.url}/api/bookings/bookings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerName: "Otro cliente", roomId: "R101", nights: 1 }),
    });
    expect(other.status).toBe(201);

    await ui.book({ name: "Ana Pérez", roomId: "R101", nights: 2 });

    await expect(ui.message).toHaveText("La habitación no está disponible");
  });
});

test.describe("Reserva360 - degradación controlada", () => {
  test.use({ appOptions: { inventory: false } });

  test("UI-07 con Inventory API caído, la UI informa que el servicio no está disponible", async ({ page, app }) => {
    const ui = new ReservaPage(page);
    await ui.open(app.url);

    await expect(ui.status).toHaveText("Servicio no disponible");
    await expect(ui.message).toHaveText("Servicio temporalmente no disponible");
    await expect(ui.roomCards).toHaveCount(0);
  });
});
