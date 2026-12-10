// Stress: escalones de 20, 40 y 60 VUs (8,5 min) para buscar el punto de degradación.
// Usa un tiempo de espera menor (THINK_TIME=0.3 por defecto) para aumentar la presión.
import { userJourney, THRESHOLDS } from "./lib/reserva360.js";

export const options = {
  scenarios: {
    stress: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "1m", target: 20 },
        { duration: "1m30s", target: 20 },
        { duration: "1m", target: 40 },
        { duration: "1m30s", target: 40 },
        { duration: "1m", target: 60 },
        { duration: "1m30s", target: 60 },
        { duration: "1m", target: 0 },
      ],
      gracefulRampDown: "30s",
    },
  },
  // Los mismos umbrales, pero sin abortar: interesa ver hasta dónde se cumplen.
  thresholds: THRESHOLDS,
};
export default userJourney;
