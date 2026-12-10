// Utilidades para levantar los servicios reales de Reserva360 en puertos libres.
// Cada prueba arranca procesos nuevos: como los datos viven en memoria,
// esto restablece el estado inicial (R101 y R102 disponibles, R103 no) y
// permite ejecutar pruebas en paralelo sin interferencias.
const { spawn } = require("node:child_process");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const SRC = path.join(__dirname, "..", "..", "src");

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(url, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`El servicio no respondió en ${url}: ${lastError?.message ?? "timeout"}`);
}

function stopProcess(child) {
  return new Promise(resolve => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once("exit", () => resolve());
    child.kill();
  });
}

/** Arranca un servicio (inventory | booking | gateway) y espera a su endpoint de salud. */
async function startService(name, env, healthPath = "/health") {
  const portVar = { inventory: "INVENTORY_PORT", booking: "BOOKING_PORT", gateway: "PORT" }[name];
  const port = env[portVar] ? Number(env[portVar]) : await freePort();
  const child = spawn(process.execPath, [path.join(SRC, `${name}.js`)], {
    env: { ...process.env, ...env, [portVar]: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const output = [];
  child.stdout.on("data", chunk => output.push(chunk.toString()));
  child.stderr.on("data", chunk => output.push(chunk.toString()));
  const url = `http://127.0.0.1:${port}`;
  try {
    await waitFor(`${url}${healthPath}`);
  } catch (error) {
    await stopProcess(child);
    throw new Error(`${error.message}\n${output.join("")}`);
  }
  return { name, port, url, output, stop: () => stopProcess(child) };
}

const startInventory = (port) => startService("inventory", port ? { INVENTORY_PORT: String(port) } : {});
const startBooking = (inventoryUrl) => startService("booking", { INVENTORY_URL: inventoryUrl });

/**
 * Levanta la aplicación completa (Inventory + Booking + Gateway/UI).
 * Con { inventory: false } se simula Inventory API caído: Booking y Gateway
 * apuntan a un puerto donde no escucha nadie.
 */
async function startStack({ inventory = true } = {}) {
  const services = [];
  try {
    let inventoryUrl;
    if (inventory) {
      const inv = await startInventory();
      services.push(inv);
      inventoryUrl = inv.url;
    } else {
      inventoryUrl = `http://127.0.0.1:${await freePort()}`;
    }
    const booking = await startBooking(inventoryUrl);
    services.push(booking);
    const gateway = await startService(
      "gateway",
      { INVENTORY_URL: inventoryUrl, BOOKING_URL: booking.url },
      "/api/health"
    );
    services.push(gateway);
    return {
      url: gateway.url,
      inventoryUrl,
      bookingUrl: booking.url,
      stop: () => Promise.all(services.map(s => s.stop())),
    };
  } catch (error) {
    await Promise.all(services.map(s => s.stop()));
    throw error;
  }
}

/**
 * Proxy espía delante de Inventory API: registra cada llamada que recibe y
 * permite inyectar fallos en rutas concretas. Sirve para comprobar CÓMO
 * colabora Booking API con Inventory API, no solo el resultado final.
 */
async function startInventorySpy(targetUrl, { fault } = {}) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    calls.push({ method: req.method, path: req.url });
    const injected = fault && fault(req);
    if (injected) {
      res.writeHead(injected.status, { "content-type": injected.contentType || "application/json" });
      return res.end(injected.body);
    }
    try {
      const upstream = await fetch(`${targetUrl}${req.url}`, { method: req.method });
      const body = await upstream.text();
      res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") || "application/json" });
      res.end(body);
    } catch {
      res.writeHead(502);
      res.end();
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    stop: () => new Promise(resolve => server.close(() => resolve())),
  };
}

module.exports = { freePort, startService, startInventory, startBooking, startStack, startInventorySpy, stopProcess };
