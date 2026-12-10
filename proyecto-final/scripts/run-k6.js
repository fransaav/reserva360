// Ejecuta un escenario k6 contra una instancia nueva de Reserva360.
// Uso: node scripts/run-k6.js <smoke|load|stress|spike> [args extra de k6]
// Levanta Inventory + Booking + Gateway en puertos libres, corre k6 y guarda:
//   reports/k6/<escenario>-summary.json  (métricas agregadas)
//   reports/k6/<escenario>.txt           (salida de consola)
// El código de salida es el de k6: distinto de 0 si se incumple algún threshold.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { startStack } = require("../tests/support/stack");

const [scenario, ...extra] = process.argv.slice(2);
const valid = ["smoke", "load", "stress", "spike"];
if (!valid.includes(scenario)) {
  console.error(`Escenario inválido. Usa uno de: ${valid.join(", ")}`);
  process.exit(2);
}

(async () => {
  const outDir = path.join(__dirname, "..", "reports", "k6");
  fs.mkdirSync(outDir, { recursive: true });
  const stack = await startStack();
  console.log(`Reserva360 levantado en ${stack.url}`);
  const log = fs.createWriteStream(path.join(outDir, `${scenario}.txt`));
  const k6 = spawn(process.env.K6_BIN || "k6", [
    "run", "--no-color",
    "--summary-export", path.join(outDir, `${scenario}-summary.json`),
    "-e", `BASE_URL=${stack.url}`,
    ...extra,
    path.join(__dirname, "..", "performance", `${scenario}.js`),
  ], { stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [k6.stdout, k6.stderr]) {
    stream.on("data", chunk => { process.stdout.write(chunk); log.write(chunk); });
  }
  const code = await new Promise(resolve => k6.on("close", resolve));
  log.end();
  await stack.stop();
  console.log(`k6 terminó con código ${code}`);
  process.exit(code ?? 1);
})().catch(error => { console.error(error); process.exit(1); });
