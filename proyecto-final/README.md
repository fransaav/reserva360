# Reserva360 – Proyecto final de QA Automation

Estrategia integral de aseguramiento de calidad para Reserva360. Incluye la aplicación base entregada por el docente y lo construido sobre ella:

- Pruebas de integración: Booking API ↔ Inventory API.
- Pruebas de contrato con Pact: consumidor Booking API, proveedor Inventory API.
- Pruebas UI con Playwright.
- Pruebas de rendimiento con k6: smoke, load, stress y spike.
- Pipeline CI/CD con Quality Gates en GitHub Actions.

Documentación:

- [Test Strategy](docs/TEST_STRATEGY.md): riesgos, enfoque por nivel, ambientes, criterios, Quality Gates y trazabilidad.
- [Resultados de rendimiento](docs/RESULTADOS_RENDIMIENTO.md): métricas k6, cuellos de botella y recomendaciones.

## Arquitectura

| Componente | Responsabilidad | Puerto |
|---|---|---|
| Frontend + Gateway (`src/gateway.js`, `public/`) | Interfaz web y enrutamiento de las llamadas del navegador | 3000 |
| Inventory API (`src/inventory.js`) | Habitaciones, disponibilidad y bloqueo de habitación | 4001 |
| Booking API (`src/booking.js`) | Valida y registra reservas; consume Inventory API | 4002 |

Booking API llama a Inventory API a través de `src/clients/inventoryClient.js`. Este cliente se extrajo de `booking.js` sin cambiar su comportamiento, para poder verificarlo con Pact.

Datos iniciales, en memoria: R101 y R102 disponibles; R103 no disponible. Al reiniciar los procesos se restablecen.

## Requisitos

- Node.js 20 o superior (en CI se usa Node 22).
- npm.
- k6, solo para las pruebas de rendimiento: <https://grafana.com/docs/k6/latest/set-up/install-k6/>.
  - En Windows: `winget install GrafanaLabs.k6`.
  - En macOS: `brew install k6`.

## Instalación y ejecución

```bash
cd proyecto-final
npm ci
npm start            # abre http://localhost:3000
```

## Ejecutar las pruebas

```bash
npx playwright install chromium   # solo la primera vez

npm run test:integration          # 8 pruebas de integración
npm run test:contract             # 6 interacciones Pact + verificación del proveedor
npm run test:ui                   # 9 escenarios UI
npm test                          # las tres suites en orden

npm run perf:smoke                # k6 smoke: 1 VU, 1 min (Quality Gate de PR)
npm run perf:load                 # k6 load: hasta 20 VUs, 7 min
npm run perf:stress               # k6 stress: 20/40/60 VUs, 8,5 min
npm run perf:spike                # k6 spike: pico a 40 VUs, ~4 min
```

Las suites no necesitan que la aplicación esté corriendo. Cada prueba levanta sus propios procesos en puertos libres (`tests/support/stack.js`), así que los datos siempre parten del estado inicial y las pruebas pueden correr en paralelo. Los scripts `perf:*` hacen lo mismo y le pasan la URL a k6 con `BASE_URL`.

Si k6 no está en el PATH, indica su ruta con la variable `K6_BIN`, por ejemplo `K6_BIN="C:\Program Files\k6\k6.exe"`.

### Reportes generados

| Ruta | Contenido |
|---|---|
| `reports/junit/*.xml` | Resultados JUnit de integración, contrato y UI |
| `reports/playwright/` | Reporte HTML de Playwright (trazas y capturas si algo falla) |
| `pacts/BookingAPI-InventoryAPI.json` | Contrato generado por el consumidor |
| `reports/k6/<escenario>-summary.json` y `.txt` | Métricas agregadas y salida de consola de k6 |

## Estructura

```
proyecto-final/
├── src/                      aplicación base (+ clients/inventoryClient.js)
├── public/                   frontend
├── tests/
│   ├── support/stack.js      arranque de servicios en puertos libres + proxy espía
│   ├── integration/          IT-01 … IT-08 (node:test)
│   ├── contract/             CT-01 … CT-06 consumidor + verificación del proveedor (Pact)
│   └── ui/                   UI-01 … UI-07 (Playwright + Page Object)
├── performance/              smoke.js, load.js, stress.js, spike.js + lib/reserva360.js
├── scripts/run-k6.js         levanta la app y ejecuta un escenario k6
└── docs/                     Test Strategy y resultados de rendimiento
```

## CI/CD

| Workflow | Disparador | Qué hace |
|---|---|---|
| `.github/workflows/proyecto-final.yml` | PR hacia `main`, push a `main` (cambios en `proyecto-final/`) y manual | Pipeline principal (ver abajo) |
| `.github/workflows/proyecto-final-performance.yml` | Manual, con el escenario `load`, `stress` o `spike`; también los lunes (load) | Pruebas largas de k6 y sus resultados |

Pasos del pipeline principal:

1. **Build y validación:** `npm ci`, validación de sintaxis y comprobación de que los 3 servicios arrancan.
2. **En paralelo:** integración, contrato Pact (consumidor y luego proveedor), UI con Playwright y smoke de k6 con thresholds.
3. **Quality Gate:** falla si cualquiera de los controles anteriores no pasó.
4. **Despliegue a demo:** opcional. Solo en push a `main` y después del Quality Gate.

Cada job publica sus reportes como artifacts.
