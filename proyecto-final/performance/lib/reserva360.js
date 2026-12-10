// Flujo de usuario compartido por todos los escenarios k6.
// Recorre la aplicación a través del Gateway (puerto 3000), igual que el navegador:
//   consulta de habitaciones -> consulta de disponibilidad -> creación de reserva -> listado.
import http from "k6/http";
import { check, group, sleep } from "k6";
import { Counter } from "k6/metrics";

export const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";
const THINK_TIME = Number(__ENV.THINK_TIME || 1);
const BOOKABLE_ROOMS = ["R101", "R102"];
const ALL_ROOMS = ["R101", "R102", "R103"];

// 409 ROOM_UNAVAILABLE es una respuesta funcional válida: el inventario inicial
// solo tiene dos habitaciones reservables, así que tras las primeras reservas el
// resto de intentos se rechaza correctamente. No se cuenta como error HTTP.
http.setResponseCallback(http.expectedStatuses(200, 201, 409));

export const bookingsConfirmed = new Counter("bookings_confirmed");
export const bookingsRejected = new Counter("bookings_rejected_unavailable");

const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Umbrales comunes (objetivos de laboratorio del enunciado).
export const THRESHOLDS = {
  http_req_failed: ["rate<0.01"],
  "http_req_duration{tipo:consulta}": ["p(95)<800"],
  "http_req_duration{tipo:reserva}": ["p(95)<1500"],
  checks: ["rate>0.99"],
};

export function userJourney(thinkTime = THINK_TIME) {
  group("consulta", () => {
    const rooms = http.get(`${BASE_URL}/api/inventory/rooms`, { tags: { name: "GET /rooms", tipo: "consulta" } });
    check(rooms, {
      "GET /rooms responde 200": (r) => r.status === 200,
      "GET /rooms devuelve 3 habitaciones": (r) => (r.json("data") || []).length === 3,
    });

    const roomId = pick(ALL_ROOMS);
    const availability = http.get(`${BASE_URL}/api/inventory/rooms/${roomId}/availability`, {
      tags: { name: "GET /rooms/:id/availability", tipo: "consulta" },
    });
    check(availability, {
      "GET availability responde 200": (r) => r.status === 200,
      "GET availability incluye available booleano": (r) => typeof r.json("available") === "boolean",
    });
  });

  group("reserva", () => {
    const payload = JSON.stringify({ customerName: `k6 VU${__VU}-${__ITER}`, roomId: pick(BOOKABLE_ROOMS), nights: 2 });
    const res = http.post(`${BASE_URL}/api/bookings/bookings`, payload, {
      headers: { "Content-Type": "application/json" },
      tags: { name: "POST /bookings", tipo: "reserva" },
    });
    check(res, {
      "POST /bookings responde 201 o 409": (r) => r.status === 201 || r.status === 409,
      "POST /bookings con cuerpo coherente": (r) =>
        r.status === 201 ? r.json("data.status") === "CONFIRMED" : r.json("error.code") === "ROOM_UNAVAILABLE",
    });
    if (res.status === 201) bookingsConfirmed.add(1);
    if (res.status === 409) bookingsRejected.add(1);

    const list = http.get(`${BASE_URL}/api/bookings/bookings`, { tags: { name: "GET /bookings", tipo: "consulta" } });
    check(list, { "GET /bookings responde 200": (r) => r.status === 200 });
  });

  sleep(thinkTime);
}
