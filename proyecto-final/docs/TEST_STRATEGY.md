# Test Strategy – Reserva360

**Proyecto:** Proyecto final – QA Automation y Estrategias de Testing Modernas
**Autor:** Franco Antonio Saavedra Peña
**Versión:** 1.0 – 10 de diciembre de 2026

## 1. Descripción del sistema

Reserva360 permite consultar habitaciones y registrar reservas hoteleras. Tiene tres procesos Node.js/Express independientes:

| Componente | Responsabilidad | Puerto |
|---|---|---|
| Frontend + Gateway | Sirve la UI y enruta `/api/inventory/*` y `/api/bookings/*` | 3000 |
| Inventory API | Lista habitaciones, consulta disponibilidad y bloquea la habitación (`POST /rooms/:id/reserve`) | 4001 |
| Booking API | Valida la solicitud, consulta disponibilidad, pide el bloqueo al inventario y registra la reserva | 4002 |

**Flujo crítico:**
1. La UI llama a `POST /api/bookings/bookings`.
2. Booking valida los datos.
3. Booking llama a `GET /rooms/:id/availability`.
4. Si la habitación está disponible, Booking llama a `POST /rooms/:id/reserve`.
5. Booking registra la reserva `CONFIRMED` y responde 201.

Errores esperados: 400 `VALIDATION_ERROR`, 404 `ROOM_NOT_FOUND`, 409 `ROOM_UNAVAILABLE` y 503 `INVENTORY_SERVICE_UNAVAILABLE`.

### 1.1 Alcance

- Colaboración Booking ↔ Inventory: éxito, errores funcionales, fallos del proveedor y concurrencia.
- Compatibilidad de la interfaz entre Booking (consumidor) e Inventory (proveedor): método, ruta, códigos, cabeceras y estructura de request y response.
- Flujos críticos de la UI: carga, selección, reserva, validación, actualización del estado y degradación.
- Rendimiento del flujo de consulta y reserva a través del Gateway.
- Automatización en CI/CD con Quality Gates.

### 1.2 Fuera de alcance

- Pruebas unitarias de lógica aislada. La lógica de dominio es mínima y se cubre en integración.
- Seguridad (autenticación, autorización, OWASP), accesibilidad formal y compatibilidad entre navegadores. Solo se usa Chromium.
- Persistencia, alta disponibilidad y escalado horizontal: la aplicación es en memoria y de una sola instancia.
- Capacidad productiva real. Las cargas de k6 son académicas y se ejecutan en local o en runners de CI.

## 2. Análisis de riesgos

Probabilidad (P) e Impacto (I) en escala de 1 a 3. Prioridad = P × I: **Alta** si es 6 o más, **Media** si está entre 3 y 5, **Baja** si es 2 o menos.

| ID | Riesgo | P | I | Prioridad | Mitigación (pruebas) |
|---|---|---|---|---|---|
| R1 | Sobreventa: dos reservas confirmadas para la misma habitación por concurrencia o doble envío | 2 | 3 | **Alta (6)** | IT-06, IT-07, UI-06 |
| R2 | Cambio incompatible en Inventory API (campos, tipos, códigos o estructura de error) que rompe Booking | 2 | 3 | **Alta (6)** | CT-01 a CT-06 en el pipeline |
| R3 | Inventory API caído o con fallo parcial: errores no controlados o reservas inconsistentes | 2 | 3 | **Alta (6)** | IT-05, IT-08, UI-07 |
| R4 | Validación insuficiente: se aceptan reservas con datos inválidos | 3 | 2 | **Alta (6)** | IT-04 (7 variantes), UI-04a, UI-04b, UI-04c |
| R5 | Degradación del tiempo de respuesta o errores bajo carga y picos | 2 | 3 | **Alta (6)** | k6 smoke (en cada PR), load, stress y spike |
| R6 | La UI muestra un estado desactualizado (habitación ocupada como reservable o reserva que no aparece) | 2 | 2 | Media (4) | UI-01, UI-02, UI-05 |
| R7 | Errores del proveedor mal propagados o poco comprensibles para el usuario | 2 | 2 | Media (4) | IT-02, IT-03, CT-03, CT-05, CT-06, UI-04c, UI-06 |
| R8 | Pérdida de datos al reiniciar (almacenamiento en memoria) | 3 | 1 | Media (3) | Aceptado: fuera de alcance, documentado |

## 3. Enfoque por nivel

| Nivel | Qué se prueba y por qué | Herramienta | Casos |
|---|---|---|---|
| **Integración** | Colaboración real entre los procesos Booking e Inventory. Entre ambos se coloca un proxy espía que registra las llamadas, para verificar qué endpoints del inventario se invocan (y cuáles no) y además el resultado final y los efectos en ambos servicios. El proxy también permite inyectar fallos. Es el nivel más barato para cubrir R1, R3 y R4. | `node:test` + `fetch` | 8 (IT-01 a IT-08) |
| **Contrato** | Consumer-driven contracts. Booking declara lo que espera de Inventory y el contrato se verifica contra el Inventory real. Detecta R2 antes de integrar, sin levantar todo el sistema. Se usan matchers de tipo y formato, no solo valores. | Pact JS v13 (spec V3) | 6 interacciones (CT-01 a CT-06) + verificación del proveedor |
| **UI / E2E** | Flujos del usuario con la aplicación completa. Usa Page Object, selectores por rol y etiqueta, aserciones con reintento automático y ninguna espera fija. Cubre R6 y la presentación de errores (R7). | Playwright | 9 (UI-01 a UI-07) |
| **Rendimiento** | El flujo consulta → reserva → listado a través del Gateway, con métricas separadas para consultas y reservas. Cubre R5. | k6 | 4 escenarios: smoke, load, stress y spike |

Pirámide aplicada: la mayor cantidad y variedad de casos está en integración y contrato, que son rápidos y deterministas. La UI se limita a los flujos críticos. Rendimiento corre como smoke en cada PR y el resto bajo demanda.

### 3.1 Catálogo de casos

**Integración**

| ID | Caso |
|---|---|
| IT-01 | Reserva exitosa: el orden de llamadas es disponibilidad y luego reserva, el inventario queda no disponible y hay una sola reserva |
| IT-02 | Habitación no disponible (R103): 409 sin llamar a `reserve` |
| IT-03 | Habitación inexistente (R999): propaga el 404 `ROOM_NOT_FOUND` |
| IT-04 | Siete payloads inválidos: 400 `VALIDATION_ERROR` sin ninguna llamada al inventario |
| IT-05 | Inventory caído: 503 `INVENTORY_SERVICE_UNAVAILABLE` sin reserva |
| IT-06 | Cinco reservas simultáneas de R102: un 201 y cuatro 409, una sola reserva |
| IT-07 | Doble intento secuencial: la segunda reserva recibe 409 |
| IT-08 | Fallo parcial (el inventario responde 500 HTML en `reserve`): 503 sin reserva |

**Contrato**

| ID | Interacción |
|---|---|
| CT-01 | `GET /rooms/R101/availability` responde 200 con `available=true` y `checkedAt` en formato ISO |
| CT-02 | `GET /rooms/R103/availability` responde 200 con `available=false` |
| CT-03 | `GET /rooms/R999/availability` responde 404 `{error:{code,message}}` |
| CT-04 | `POST /rooms/R101/reserve` responde 200 `{roomId, reserved:true, status:"HELD"}` |
| CT-05 | `POST /rooms/R103/reserve` responde 409 `ROOM_UNAVAILABLE` |
| CT-06 | `POST /rooms/R999/reserve` responde 404 con la estructura de error estable |

**UI**

| ID | Escenario |
|---|---|
| UI-01 | Carga con 3 habitaciones y su estado |
| UI-02 | R103 no aparece en el selector |
| UI-03 | Reserva válida con confirmación |
| UI-04a | Nombre vacío: validación del navegador |
| UI-04b | 31 noches: validación de rango |
| UI-04c | Nombre solo con espacios: el servidor lo rechaza y la UI muestra el error |
| UI-05 | Tras reservar, la habitación pasa a «No disponible» y la reserva aparece en el listado |
| UI-06 | Otra persona reservó antes: aviso de no disponible |
| UI-07 | Inventory caído: «Servicio no disponible» |

## 4. Herramientas y justificación

| Herramienta | Justificación |
|---|---|
| `node:test` | Viene incluido en Node 20+, no añade dependencias, permite pruebas asíncronas, `describe`/`it`/hooks y genera reportes JUnit para CI. |
| Pact JS | Estándar de facto para contratos dirigidos por el consumidor. Genera un artefacto versionable (el pact) y lo verifica contra el proveedor real con provider states. Valida tipos y formatos, no solo que haya algún JSON. |
| Playwright | Auto-wait y aserciones con reintento (evita esperas fijas), selectores por rol, trazas y capturas al fallar, reporte HTML y JUnit. Se instala fácil en CI con `--with-deps`. |
| k6 | Scripts en JavaScript, escenarios declarativos (`ramping-vus`), thresholds que devuelven un código de salida distinto de 0 (Quality Gate directo) y métricas etiquetadas por tipo de solicitud. |
| GitHub Actions | Está integrado con el repositorio. Permite jobs en paralelo con `needs`, artifacts, ejecución manual y programada, y la acción oficial `grafana/setup-k6-action`. |

## 5. Ambientes, datos y aislamiento

- **Local:** Windows 11, Node 24, Chromium de Playwright y k6 v2.4.0.
- **CI:** `ubuntu-latest`, Node 22 y `npm ci` con `package-lock.json` para instalaciones reproducibles.
- **Datos de prueba:** se usa el inventario inicial conocido (R101 y R102 disponibles, R103 no) y las habitaciones inexistentes R999. Los nombres de cliente son sintéticos.
- **Aislamiento y restablecimiento:**
  - `tests/support/stack.js` levanta procesos nuevos en puertos libres para cada prueba de integración y de UI. Como los datos viven en memoria, cada prueba parte del estado inicial y las pruebas pueden correr en paralelo sin interferirse.
  - En contrato, cada provider state reinicia Inventory API.
  - En k6, cada ejecución usa una instancia nueva.
- **Restricción:** las pruebas de carga se ejecutan solo contra instancias locales o efímeras de CI, nunca contra servicios compartidos.

## 6. Criterios

| Tipo | Criterio |
|---|---|
| **Entrada** | El código compila (`npm run check`), las dependencias se instalan con `npm ci` y los 3 servicios responden en `/health`. Si se modifica Inventory API, debe existir un pact vigente generado por el consumidor. |
| **Salida** | 100 % de las suites obligatorias en verde: integración, contrato (consumidor y proveedor) y UI. El smoke de k6 cumple sus thresholds. No quedan defectos abiertos de severidad alta en los riesgos de prioridad alta. |
| **Suspensión** | El build o el arranque fallan; Inventory API no puede levantarse; más del 20 % de las pruebas UI fallan por causas de ambiente; o el runner está saturado e invalida las mediciones de rendimiento. |
| **Reanudación** | Se corrige la causa, se vuelve a ejecutar el smoke de arranque y se repiten primero las suites afectadas, luego el pipeline completo. |

## 7. Quality Gates y métricas

| Gate | Condición de bloqueo | Dónde |
|---|---|---|
| G1 Build | Falla `npm ci`, la validación de sintaxis o el arranque | Job `build` |
| G2 Integración | Cualquier prueba IT falla | Job `integration` |
| G3 Contrato | Falla la generación del pact o la verificación del proveedor | Job `contract` |
| G4 UI | Cualquier escenario UI falla (con 1 reintento en CI para separar inestabilidad de defectos) | Job `ui` |
| G5 Rendimiento (smoke) | `http_req_failed` ≥ 1 %, p95 de consultas ≥ 800 ms, p95 de reservas ≥ 1500 ms o `checks` ≤ 99 % | Job `perf-smoke` |
| Gate final | Si cualquiera de G1 a G5 no es `success`, el job `quality-gate` falla y `deploy-demo` no se ejecuta | Jobs `quality-gate` y `deploy-demo` |

Load, stress y spike usan los mismos thresholds, pero corren bajo demanda o de forma programada y no bloquean los PR.

**Métricas de calidad que se siguen:**
- Tasa de aprobación por suite y tiempo del pipeline.
- Casos por riesgo cubierto.
- p95 y p90 por tipo de solicitud, tasa de errores, throughput (`http_reqs`) y `checks` de k6.
- Defectos encontrados por nivel.

## 8. Trazabilidad riesgo → prueba → gate

| Riesgo | Pruebas | Gate |
|---|---|---|
| R1 Sobreventa | IT-06, IT-07, UI-06 | G2, G4 |
| R2 Contrato | CT-01 a CT-06 | G3 |
| R3 Fallo de Inventory | IT-05, IT-08, UI-07 | G2, G4 |
| R4 Validación | IT-04, UI-04a, UI-04b, UI-04c | G2, G4 |
| R5 Rendimiento | k6 smoke, load, stress y spike | G5 (smoke) + ejecución programada |
| R6 Estado de la UI | UI-01, UI-02, UI-05 | G4 |
| R7 Propagación de errores | IT-02, IT-03, CT-03, CT-05, CT-06, UI-04c, UI-06 | G2, G3, G4 |

## 9. Hallazgos durante la ejecución

| ID | Hallazgo | Severidad | Evidencia |
|---|---|---|---|
| H1 | La UI acepta un nombre formado solo por espacios: `minlength=2` cuenta los espacios. El servidor lo rechaza, pero el mensaje que ve el usuario es técnico («customerName, roomId y nights (1-30) son obligatorios»). | Baja (usabilidad) | UI-04c |
| H2 | Si Inventory responde un error con JSON y un código distinto de 404 o 409 (por ejemplo, 500), Booking reenvía ese código y ese cuerpo al cliente en lugar de normalizarlo a 503. Con cuerpo no JSON sí responde 503. | Baja | Análisis de código; IT-08 cubre el caso no JSON |
| H3 | No hay forma de restablecer o sembrar datos sin reiniciar: tras 2 reservas el inventario se agota y, bajo carga, el flujo de reserva termina en 409. Se tuvo en cuenta en el diseño de k6. | Media (testabilidad) | Resultados de k6 |
| H4 | La consulta de disponibilidad y el bloqueo son dos llamadas separadas (check-then-act). Hoy no hay sobreventa porque `reserve` es atómico en un solo proceso. Con varias instancias o una base de datos se necesitaría un bloqueo condicional o idempotencia. | Media (diseño) | IT-06 |

## 10. Resultados de ejecución

| Suite | Resultado local | Resultado en CI |
|---|---|---|
| Integración | 8/8 | ✅ |
| Contrato Pact | 6 interacciones del consumidor + verificación del proveedor | ✅ |
| UI Playwright | 9/9; 27/27 con `--repeat-each=3`, sin fallos intermitentes | ✅ |
| k6 smoke / load / stress / spike | Todos los thresholds cumplidos (ver [RESULTADOS_RENDIMIENTO.md](RESULTADOS_RENDIMIENTO.md)) | Smoke ✅ |

**Evidencia en GitHub Actions:**

- **Ejecución exitosa** (push a `main`): [run 48561026438](https://github.com/fransaav/reserva360/actions/runs/48561026438). Los 7 jobs están en verde y se ejecuta el despliegue opcional.
- **Ejecución fallida** (PR de demostración [#2](https://github.com/fransaav/reserva360/pull/2)): [run 48561572976](https://github.com/fransaav/reserva360/actions/runs/48561572976).
  - El PR cambia `checkedAt` de Inventory de fecha ISO a número (epoch).
  - Booking no usa ese campo, así que integración, UI y smoke **pasan**, pero la verificación Pact del proveedor **falla**:
    - `$.checkedAt -> Expected '1796910908588' to match a timestamp pattern`
    - `Expected 1796910908854 (Integer) to be the same type as '2026-12-10T12:00:00.000Z' (String)`
  - El Quality Gate bloquea y el despliegue se omite.
  - Esto demuestra que el contrato detecta un cambio incompatible que las demás suites no ven.
