// Page Object de la pantalla principal de Reserva360.
// Selectores basados en roles, etiquetas accesibles e ids estables.
class ReservaPage {
  constructor(page) {
    this.page = page;
    this.status = page.locator("#system-status");
    this.roomCards = page.locator("#room-list article.room");
    this.guestName = page.getByLabel("Nombre del huésped");
    this.room = page.getByLabel("Habitación");
    this.nights = page.getByLabel("Noches");
    this.submit = page.getByRole("button", { name: "Confirmar reserva" });
    this.message = page.getByRole("status");
    this.bookingList = page.locator("#booking-list");
  }

  async open(baseUrl) {
    await this.page.goto(baseUrl);
    await this.page.getByText("Servicios operativos").or(this.page.getByText("Servicio no disponible")).waitFor();
  }

  roomCard(roomId) {
    return this.roomCards.filter({ hasText: roomId });
  }

  async book({ name, roomId, nights }) {
    if (name !== undefined) await this.guestName.fill(name);
    if (roomId !== undefined) await this.room.selectOption(roomId);
    if (nights !== undefined) await this.nights.fill(String(nights));
    await this.submit.click();
  }
}
module.exports = { ReservaPage };
