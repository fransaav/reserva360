# Resultados de rendimiento con k6 – Reserva360

**Fecha de ejecución:** 10 de diciembre de 2026.
**Ambiente:** ejecución local en Windows 11 con 16 núcleos lógicos, Node.js 24.1.0 y k6 v2.4.0.
**Objetivo de las pruebas:** el Gateway en el puerto 3000, que enruta hacia Booking API (4002) e Inventory API (4001). Generador y servicios corren en la misma máquina.

Los archivos de cada ejecución (resumen JSON y salida de consola) están en [`resultados-k6/`](resultados-k6/).

## 1. Escenarios y supuestos

| Escenario | Script | Carga | Duración | Tiempo de espera |
|---|---|---|---|---|
| Smoke | `performance/smoke.js` | 1 VU constante | 1 min | 1 s |
| Load | `performance/load.js` | Rampa 0 → 10 → 20 VUs, meseta de 4 min y bajada | 7 min | 1 s |
| Stress | `performance/stress.js` | Escalones de 20, 40 y 60 VUs (1 min de rampa y 1,5 min de meseta cada uno) | 8,5 min | 0,3 s |
| Spike | `performance/spike.js` | Base de 5 VUs, pico a 40 VUs en 10 s, 1 min en pico y vuelta a 5 | ~4 min | 1 s |

**Flujo por iteración** (`performance/lib/reserva360.js`):
1. `GET /api/inventory/rooms`
2. `GET /api/inventory/rooms/:id/availability`, con una habitación al azar
3. `POST /api/bookings/bookings`, sobre R101 o R102
4. `GET /api/bookings/bookings`

Las solicitudes llevan la etiqueta `tipo:consulta` (los tres GET) o `tipo:reserva` (el POST), para medir y fijar umbrales por separado.

**Supuestos:**

- **Carga sugerida en el enunciado:** se usaron los VUs indicados (20 / 40–60 / 40) porque la máquina local los soporta sin saturarse; el generador nunca superó el 11 % de CPU.
- **Inventario agotado:** el inventario inicial solo tiene dos habitaciones reservables. Después de las dos primeras reservas confirmadas, cada `POST /bookings` responde **409 `ROOM_UNAVAILABLE`**, que es el resultado funcional correcto.
  - Por eso k6 trata los códigos 200, 201 y 409 como esperados (`http.expectedStatuses`).
  - Además, un check valida que el cuerpo sea coherente: `CONFIRMED` si la respuesta es 201 y `ROOM_UNAVAILABLE` si es 409.
  - Con este diseño, un 500, un 503 o un 409 con otro código sí cuentan como fallo.
- **Stress con menos espera:** usa 0,3 s entre iteraciones para multiplicar la presión. Con 1 s también se ejecutó: 139 req/s y un p95 de 5,74 / 7,54 ms. Se conserva en `stress-think1s-summary.json`.

## 2. Thresholds

```js
http_req_failed: ["rate<0.01"],                    // menos del 1 % de errores
"http_req_duration{tipo:consulta}": ["p(95)<800"], // p95 de consultas GET < 800 ms
"http_req_duration{tipo:reserva}": ["p(95)<1500"], // p95 del flujo de reserva < 1500 ms
checks: ["rate>0.99"],                             // más del 99 % de checks OK
```

Son objetivos de laboratorio del enunciado, no SLA productivos. El smoke se ejecuta en cada PR y bloquea el pipeline si algún umbral falla. Los demás escenarios corren bajo demanda o de forma programada.

## 3. Resultados

Duraciones en milisegundos, expresadas como promedio / p90 / p95 / máximo.

| Escenario | VUs máx. | Solicitudes | req/s | Iteraciones | Consultas | Reserva | Fallidas | Checks | Reservas 201 / 409 |
|---|---|---|---|---|---|---|---|---|---|
| Smoke | 1 | 236 | 3,93 | 59 | 3,36 / 5,84 / **8,22** / 30,95 | 7,12 / 10,02 / **14,43** / 98,54 | 0,00 % | 100 % | 2 / 57 |
| Load | 20 | 25 936 | 61,75 | 6 484 | 3,05 / 5,21 / **7,99** / 186,40 | 4,46 / 7,83 / **11,63** / 179,16 | 0,00 % | 100 % | 2 / 6 482 |
| Stress | 60 | 225 876 | 442,82 | 56 469 | 4,13 / 8,30 / **15,32** / 147,57 | 4,60 / 8,95 / **15,28** / 147,57 | 0,00 % | 100 % | 2 / 56 467 |
| Spike | 40 | 14 064 | 58,40 | 3 516 | 2,67 / 4,27 / **6,50** / 193,87 | 3,69 / 5,62 / **8,28** / 76,08 | 0,00 % | 100 % | 2 / 3 514 |

![p95 por escenario](img/k6_p95_por_escenario.png)

**Los cuatro escenarios cumplieron todos los thresholds** y k6 terminó con código 0 en todos.

En GitHub Actions, el smoke del pipeline (runner `ubuntu-latest`) también los cumplió: ver la ejecución [48561026438](https://github.com/fransaav/reserva360/actions/runs/48561026438).

**Uso de CPU durante el stress:** los procesos Node (los tres servicios) más k6 promediaron 4,5 % de la CPU total de la máquina, con un máximo de 11,1 %, es decir, menos de 2 núcleos de 16. Los datos están en `cpu-node-stress.csv`.

## 4. Análisis

1. **Load (carga esperada) y estabilidad.**
   - Con 20 VUs, el p95 fue de 8 ms en consultas y 12 ms en reservas, dos órdenes de magnitud por debajo de los objetivos.
   - No hubo errores en 25 936 solicitudes.
   - El sistema es estable con la carga esperada.
2. **Stress y punto de degradación.**
   - Al pasar de 62 a 443 req/s (×7), el p95 solo se duplicó: de 8 a 15 ms. La mediana apenas cambió (2,0 → 2,1 ms).
   - Esa es la señal de degradación: aparece primero en la cola (p90 y p95), no en la mediana. Indica espera en la cola del event loop y no saturación de CPU.
   - **No se alcanzó el punto de quiebre:** ni errores ni violación de umbrales con 60 VUs.
   - El límite observado fue del **generador** (VUs con tiempo de espera fijo), no del sistema. Para encontrar el quiebre habría que usar un ejecutor de tasa constante (`ramping-arrival-rate`) que suba las req/s hasta que el p95 se dispare.
3. **Spike.**
   - El salto brusco de 5 a 40 VUs no produjo errores y el p95 se mantuvo en 6,5 / 8,3 ms.
   - Los máximos de alrededor de 190 ms coinciden con el pico: son conexiones nuevas y la cola momentánea, y el sistema se recuperó sin arrastre.
4. **Smoke frente a load.**
   - El smoke tuvo un p95 más alto (8 / 14 ms) que load, aunque con muchas menos solicitudes.
   - Es un efecto de muestra pequeña (236 solicitudes) que incluye el arranque en frío: la primera solicitud de cada proceso Node compila código y abre conexiones; máximo de 98 ms en la reserva.
   - Con tan pocas muestras, el p95 es sensible a 2 o 3 valores altos. Por eso el smoke se usa como verificación funcional y de umbrales amplios, no como referencia de latencia.
5. **Reserva frente a consulta.**
   - La reserva es más lenta porque Booking hace dos llamadas en serie a Inventory (disponibilidad y luego bloqueo): son tres saltos de red frente a dos de una consulta.
   - Con el inventario agotado, la mayoría de los POST terminan tras la primera llamada (409 por `available=false`), así que **la medición subestima el costo de una reserva exitosa**. Ver la limitación L1.

### 4.1 Errores funcionales, saturación y limitaciones del entorno

- **Errores funcionales:** ninguno.
  - Los 409 son el comportamiento esperado y su cuerpo se verificó con checks (100 %).
  - Solo se confirmaron 2 reservas por ejecución, lo que demuestra bajo carga que **no hubo sobreventa** (riesgo R1).
- **Saturación:** no se observó. La CPU estuvo baja, no hubo errores y la mediana fue estable.
- **Limitaciones del entorno:**
  - **L1:** el inventario agotado acorta el flujo de reserva.
  - **L2:** generador y servicios comparten máquina y red loopback, por lo que no hay latencia de red real.
  - **L3:** los datos están en memoria, sin base de datos ni disco.
  - **L4:** es una sola instancia por servicio.
  - Los números son válidos para comparar versiones en el mismo entorno, no como capacidad productiva.

## 5. Cuellos de botella probables y recomendaciones

| Hallazgo o riesgo | Recomendación |
|---|---|
| Cada reserva hace dos llamadas en serie (disponibilidad y luego bloqueo): check-then-act | Unificar en una sola llamada `POST /rooms/:id/reserve` condicional, que ya devuelve 409, y eliminar la consulta previa. Reduce la latencia y elimina la ventana de carrera cuando haya varias instancias o una base de datos. |
| `fetch` sin timeout entre Booking e Inventory: un Inventory lento bloquearía Booking indefinidamente | Agregar timeout (`AbortSignal.timeout`), reintento acotado con backoff para lecturas y circuit breaker. Medirlo con un escenario de latencia inyectada. |
| El Gateway reenvía cada solicitud y serializa el cuerpo de nuevo (`JSON.stringify(req.body)`) | Usar un proxy en streaming, keep-alive con un agente HTTP con pool, o cachear `GET /rooms` por unos segundos. |
| No se puede sembrar ni restablecer el inventario (L1) | Exponer un endpoint de seed solo en entornos de prueba, o un inventario configurable, para medir reservas exitosas reales bajo carga. |
| El stress no encontró el punto de quiebre | Escenario `ramping-arrival-rate` (por ejemplo, de 100 a 2000 req/s) en un runner dedicado, con el generador separado de los servicios. |
| No hay métricas del lado del servidor | Instrumentar los servicios (histogramas por ruta tipo Prometheus u OpenTelemetry, y logs con requestId) para correlacionar el p95 de k6 con el servicio responsable. |
