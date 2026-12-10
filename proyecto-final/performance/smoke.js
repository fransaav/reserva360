// Smoke: 1 VU durante 1 minuto. Comprueba que el flujo y los endpoints funcionan.
// Se ejecuta en cada pull request como Quality Gate de rendimiento.
import { userJourney, THRESHOLDS } from "./lib/reserva360.js";

export const options = {
  scenarios: { smoke: { executor: "constant-vus", vus: 1, duration: __ENV.DURATION || "1m" } },
  thresholds: THRESHOLDS,
};
export default userJourney;
