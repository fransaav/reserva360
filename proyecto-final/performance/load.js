// Load: rampa hasta 20 VUs y meseta. Evalúa la carga esperada y la estabilidad (7 min).
import { userJourney, THRESHOLDS } from "./lib/reserva360.js";

export const options = {
  scenarios: {
    load: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "1m", target: 10 },
        { duration: "1m", target: 20 },
        { duration: "4m", target: 20 },
        { duration: "1m", target: 0 },
      ],
      gracefulRampDown: "30s",
    },
  },
  thresholds: THRESHOLDS,
};
export default userJourney;
