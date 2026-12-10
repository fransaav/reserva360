// Cliente HTTP que Booking API usa para hablar con Inventory API.
// Se extrajo de booking.js (sin cambiar el comportamiento) para poder
// verificarlo con pruebas de contrato del lado consumidor.
async function call(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  return { ok: response.ok, status: response.status, body };
}

function checkAvailability(baseUrl, roomId) {
  return call(`${baseUrl}/rooms/${encodeURIComponent(roomId)}/availability`);
}

function reserveRoom(baseUrl, roomId) {
  return call(`${baseUrl}/rooms/${encodeURIComponent(roomId)}/reserve`, { method: "POST" });
}

module.exports = { checkAvailability, reserveRoom };
