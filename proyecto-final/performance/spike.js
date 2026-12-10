// Spike: base de 5 VUs, pico brusco a 40 VUs durante 1 minuto y recuperación (~4 min).
import { userJourney, THRESHOLDS } from "./lib/reserva360.js";

export const options = {
  scenarios: {
    spike: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: 5 },
        { duration: "1m", target: 5 },
        { duration: "10s", target: 40 },
        { duration: "1m", target: 40 },
        { duration: "10s", target: 5 },
        { duration: "1m", target: 5 },
        { duration: "10s", target: 0 },
      ],
      gracefulRampDown: "30s",
    },
  },
  thresholds: THRESHOLDS,
};
export default userJourney;
