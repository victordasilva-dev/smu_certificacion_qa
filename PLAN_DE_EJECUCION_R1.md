# Plan de Ejecución — Release 1
## Ecommerce B2C (Unimarc y Alvi) · Complemento del Plan Maestro de Pruebas

| Campo | Valor |
|---|---|
| Cliente | SMU |
| Alcance | Release 1: HU de los sprints SP1, SP2 y SP3 |
| Versión | Por confirmar |
| Fecha | 2026-12-10 |
| Documento relacionado | `PLAN_DE_PRUEBAS_UAT.md` (Plan Maestro) |

## 1. Propósito

El Plan Maestro define qué se prueba y con qué criterios. Este documento define **en qué orden se ejecuta**: primero se termina de automatizar la Release 1, luego se ejecuta completa en QA y, por último, se fija un subconjunto de casos críticos que se re-ejecuta como regresión en cada despliegue, en UAT y en las releases siguientes.

Las cifras de trabajo pendiente son la línea base al 2026-12-10; se recalculan desde las planillas al inicio de cada fase.

## 2. Tipos de ejecución

| Tipo | Objetivo | Alcance | Disparador | Ambiente |
|---|---|---|---|---|
| Automatización | Construir el script de cada CP | CP sin script | Plan de la fase 1 | QA |
| Ejecución completa (certificación) | Emitir el veredicto de todos los CP de la release | Todos los CP del alcance | Fin de la automatización | QA |
| Verificación de defectos | Confirmar la corrección de un defecto | Los pasos del defecto y sus CP asociados | El defecto pasa a «LISTO EN DEVELOPMENT» | QA |
| Regresión R1 — Humo crítico | Detectar rápido si se rompió un flujo principal | Casos de humo (Anexo A) | Cada despliegue | QA y UAT |
| Regresión R2 — Defectos corregidos | Evitar que vuelva un defecto ya corregido | Casos de defectos corregidos (Anexo B) | Cada candidata a release | QA y UAT |
| Regresión R3 — Ampliada | Confirmar los flujos críticos completos | R1 + R2 + todos los CP aprobados de HU críticas | Antes de UAT y antes de cada salida a producción | QA y UAT |

## 3. Criterio de criticidad

Cada HU se clasifica por el impacto que tendría una falla en el negocio y en el cliente final:

| Nivel | Qué cubre | HU | Por qué |
|---|---|---|---|
| Crítica | Compra, pago, carro y entrega | 43: B2C-26, B2C-37, B2C-38, B2C-39, B2C-41, B2C-53, B2C-70, B2C-89, B2C-99, B2C-121, B2C-123, B2C-125, B2C-144, B2C-147, B2C-148, B2C-168, B2C-189, B2C-190, B2C-192, B2C-193, B2C-194, B2C-195, B2C-196, B2C-197, B2C-198, B2C-199, B2C-200, B2C-201, B2C-202, B2C-203, B2C-205, B2C-206, B2C-210, B2C-212, B2C-213, B2C-215, B2C-216, B2C-217, B2C-218, B2C-219, B2C-220, B2C-221, B2C-288 | Una falla impide comprar, cobrar o entregar el pedido |
| Alta | Búsqueda, catálogo, precio y promociones | 21: B2C-17, B2C-18, B2C-29, B2C-31, B2C-35, B2C-36, B2C-44, B2C-50, B2C-51, B2C-62, B2C-63, B2C-69, B2C-74, B2C-100, B2C-101, B2C-104, B2C-122, B2C-124, B2C-126, B2C-127, B2C-138 | Una falla impide encontrar productos o muestra precios o promociones incorrectos |
| Media | Filtros, navegación y componentes de apoyo | 30: B2C-6, B2C-19, B2C-20, B2C-21, B2C-22, B2C-23, B2C-24, B2C-25, B2C-30, B2C-40, B2C-45, B2C-46, B2C-47, B2C-55, B2C-59, B2C-61, B2C-64, B2C-65, B2C-67, B2C-71, B2C-73, B2C-85, B2C-87, B2C-95, B2C-96, B2C-97, B2C-98, B2C-103, B2C-105, B2C-149 | Una falla degrada la experiencia, pero existe un camino alternativo |
| Baja | Layouts de contenido (Page Designer) y look&feel Alvi | 20: B2C-52, B2C-72, B2C-75, B2C-77, B2C-78, B2C-79, B2C-80, B2C-81, B2C-82, B2C-83, B2C-171, B2C-172, B2C-173, B2C-174, B2C-175, B2C-176, B2C-178, B2C-179, B2C-180, B2C-191 | Una falla afecta la presentación de contenido administrable o la apariencia |

## 4. Fases de la Release 1

```mermaid
flowchart LR
    F1[F1 Completar automatización] --> F2[F2 Ejecución completa en QA]
    F2 --> F3[F3 Verificación de defectos]
    F3 --> F4[F4 Fijar suite de regresión]
    F4 --> F5[F5 Traspaso y regresión en UAT]
    F3 -. defecto corregido .-> F4
```

| Fase | Entrada | Actividades | Salida | Responsable | Fecha |
|---|---|---|---|---|---|
| F1 Completar automatización | 3.112 CP de web y app sin script | Automatizar por nivel de criticidad (sección 4.1) | Todos los CP de web y app con script, o con motivo documentado para quedar manuales | QA (proveedor) | Por confirmar |
| F2 Ejecución completa en QA | Suite completa | Ejecutar Web Desktop, Web Mobile, Android e iOS; emitir veredictos | Matriz de trazabilidad con veredicto por CP y plataforma | QA (proveedor) | Por confirmar |
| F3 Verificación de defectos | Defectos en «LISTO EN DEVELOPMENT» | Re-ejecutar los pasos de cada defecto y sus CP | Defecto en «TESTEADO OK» o «REBOTADO» | QA (proveedor) | Continua |
| F4 Fijar suite de regresión | Resultados de F2 y F3 | Confirmar los casos de R1, R2 y R3 con el cliente | Lista de regresión aprobada | QA y cliente | Por confirmar |
| F5 Traspaso y regresión en UAT | Repositorio, data de UAT | Transferencia; el cliente ejecuta R1 → R2 → R3 en UAT | Veredictos de UAT | Cliente, con apoyo del proveedor | Por confirmar |

### 4.1 F1 — Orden de automatización

Se automatiza por nivel de criticidad y, dentro de cada nivel, por sprint (SP1 → SP3). Una HU se da por terminada cuando todos sus CP de web y app tienen script o tienen documentado por qué quedan manuales.

| Orden | Nivel | HU con CP pendientes | CP pendientes de automatizar |
|---|---|---|---|
| 1 | Crítica | 42 de 43 | 1.162 |
| 2 | Alta | 20 de 21 | 340 |
| 3 | Media | 28 de 30 | 384 |
| 4 | Baja | 20 de 20 | 1.226 |
| | **Total** | **110 de 114** | **3.112** |

Prioridad inmediata dentro del nivel Crítica: el **flujo de compra de extremo a extremo** (checkout, pago y confirmación, HU B2C-192 a B2C-221 y B2C-288), que hoy casi no tiene casos automatizados (solo B2C-193, reintento de carga del checkout, en web) y es el que más riesgo cubre en regresión.

El detalle por HU está en el Anexo C.

### 4.2 F2 — Ejecución completa

- Orden: Web Desktop y Web Mobile → App Android → App iOS (en macOS).
- Antes de ejecutar: `npm run preflight` para validar la data.
- Los fallos de ambiente se reintentan aparte (`npm run test:reintentar-ambiente`), no con reintentos globales.
- Criterio de salida: todos los CP con veredicto (Aprobado, Fallido o Bloqueado), cada Fallido con su defecto en Jira y cada Bloqueado con causa y responsable.

### 4.3 F3 — Verificación de defectos

Cuando un defecto pasa a «LISTO EN DEVELOPMENT» se re-ejecutan sus pasos y sus CP asociados. A la línea base hay 165 CP automatizados con veredicto Fallido que entran en este flujo a medida que se corrigen sus defectos. Cada defecto corregido suma sus CP a la regresión R2.

## 5. Suite de regresión

### 5.1 Criterios de selección

| Nivel | Regla de selección | Casos | Duración estimada |
|---|---|---|---|
| R1 Humo crítico | En cada HU de nivel Crítica o Alta y en cada plataforma, los 2 primeros CP automatizados y aprobados (en las planillas, los primeros CP de cada HU suelen cubrir su estructura y su camino principal; QA revisa la selección en la fase F4) | 179 (Web Desktop 70, Web Mobile 66, App 43) | Por confirmar |
| R2 Defectos corregidos | CP aprobados en un re-test que cerró un defecto (no incluidos ya en R1) | 82 | Por confirmar |
| R3 Ampliada | R1 + R2 + todos los CP automatizados y aprobados de HU de nivel Crítica | 613 | Por confirmar |

Reglas:

- Solo entran casos **automatizados y aprobados**: un caso de regresión necesita un resultado de referencia contra el cual comparar.
- Un caso que falla en regresión se analiza antes de reportarlo: si el ambiente o la data cambió, es Bloqueado; si el comportamiento cambió, es Fallido y se registra el defecto.
- La lista se revisa al cierre de cada release: entran los CP críticos nuevos y los de defectos corregidos; salen los de funcionalidades retiradas.
- Las HU críticas sin casos automatizados (42 con CP pendientes) entran a R1 a medida que la fase F1 las automatiza.

### 5.2 Ejecución

La suite no tiene todavía una etiqueta de regresión. Mientras se agrega, la regresión se ejecuta por los ID de CP de los Anexos A y B (`-g` en web, `--grep` en app). Se recomienda agregar las etiquetas `@regresion-r1`, `@regresion-r2` y `@regresion-r3` a los `test()` seleccionados, para ejecutar cada nivel con un solo comando:

```bash
npx playwright test --grep @regresion-r1        # web, cuando existan las etiquetas
npx mobilewright test --grep @regresion-r1      # app Android
npx playwright test -g "TC-B2C26-D-001|TC-B2C26-D-002"   # mientras tanto, por ID de CP
```

Orden en UAT: R1 primero; si R1 no pasa, no se continúa con R2 ni R3 hasta resolver la causa.

## 6. Modelo para las releases siguientes

Cada release repite las fases F1 a F5 sobre sus HU nuevas. La regresión es acumulativa:

| Release | Automatización y ejecución completa | Regresión |
|---|---|---|
| Release 1 | HU de SP1 a SP3 | R1, R2 y R3 de la Release 1 |
| Release N | HU nuevas de la release N | R1 a R3 de la release N + R1 y R2 acumulados de las releases anteriores; R3 anterior solo si la release toca esos flujos |

## 7. Riesgos de la ejecución

| Riesgo | Mitigación |
|---|---|
| La data del ambiente cambia (stock, promociones, tiendas) y los casos fallan sin defecto real | `npm run preflight` antes de cada ejecución; análisis de cada fallo antes de reportarlo |
| Casos que requieren código OTP por correo | Ejecutarlos atendidos o definir un código fijo para el ambiente |
| La regresión crece con cada release y deja de caber en la ventana de ejecución | Revisar la lista al cierre de cada release y mantener R1 corto |
| iOS solo se ejecuta en macOS | Reservar una Mac para F2 y para UAT |

## Anexo A. Regresión R1 — Humo crítico

| # | ID CP | HU | Nivel | Plataforma | Caso | Script |
|---|---|---|---|---|---|---|
| 1 | TC-B2C26-APP-003 | B2C-26 | Crítica | App Android/iOS | Verificar que una búsqueda sin resultados ofrece "Agregar" y abre el formulario manual vacío [App] [Guest] | `tests-app/B2C-26.spec.ts` |
| 2 | TC-B2C26-APP-006 | B2C-26 | Crítica | App Android/iOS | Verificar que un resultado de Google sin calle usa el texto escrito como Calle y continúa al PIN [App] [Guest] | `tests-app/B2C-26-pendientes.spec.ts` |
| 3 | TC-B2C26-D-001 | B2C-26 | Crítica | Web Desktop | Al escribir 3 o mas caracteres en el buscador de Google se muestran sugerencias en tiempo real, y al elegir un | `tests/B2C-26.spec.ts` |
| 4 | TC-B2C26-D-002 | B2C-26 | Crítica | Web Desktop | Con menos de 3 caracteres no se consulta a Google y se ofrece agregar manualmente; sin resultados o con la API | `tests/B2C-26.spec.ts` |
| 5 | TC-B2C26-M-001 | B2C-26 | Crítica | Web Mobile | Verificar que con 3 o más caracteres se sugieren direcciones de Google y una completa lleva al PIN [Mobile] [G | `tests/B2C-26.spec.ts` |
| 6 | TC-B2C26-M-002 | B2C-26 | Crítica | Web Mobile | Verificar que con menos de 3 caracteres no se muestran sugerencias y se ofrece agregar manualmente [Mobile] [G | `tests/B2C-26.spec.ts` |
| 7 | TC-B2C37-APP-001 | B2C-37 | Crítica | App Android/iOS | Verificar que el carrito muestra el layout con ítems disponibles y totales fijos sin Unipay [App] [Logueado] | `tests-app/B2C-37.spec.ts` |
| 8 | TC-B2C37-APP-003 | B2C-37 | Crítica | App Android/iOS | Verificar que el menú ⋯ muestra "Guardar como lista" y "Vaciar carro" [App] [Logueado] | `tests-app/B2C-37.spec.ts` |
| 9 | TC-B2C37-D-001 | B2C-37 | Crítica | Web Desktop | Verificar que el carrito muestra el layout de dos columnas con ítems disponibles sin Unipay [Desktop] [Loguead | `tests/B2C-37.spec.ts` |
| 10 | TC-B2C37-D-002 | B2C-37 | Crítica | Web Desktop | Verificar que el carrito no muestra "Guardar como lista" al usuario invitado [Desktop] [Guest] | `tests/B2C-37.spec.ts` |
| 11 | TC-B2C37-M-001 | B2C-37 | Crítica | Web Mobile | Verificar que el carrito muestra el layout con ítems disponibles y totales fijos sin Unipay [Mobile] [Logueado | `tests/B2C-37.spec.ts` |
| 12 | TC-B2C37-M-003 | B2C-37 | Crítica | Web Mobile | Verificar que el menú ⋯ muestra "Guardar como lista" y "Vaciar carro" [Mobile] [Logueado] | `tests/B2C-37.spec.ts` |
| 13 | TC-B2C38-APP-001 | B2C-38 | Crítica | App Android/iOS | Verificar que el + de un producto estándar suma 1 unidad y actualiza el precio [App] [Guest] | `tests-app/B2C-38.spec.ts` |
| 14 | TC-B2C38-APP-002 | B2C-38 | Crítica | App Android/iOS | Verificar que el − de un producto estándar con 2 unidades resta 1 unidad [App] [Guest] | `tests-app/B2C-38.spec.ts` |
| 15 | TC-B2C38-D-014 | B2C-38 | Crítica | Web Desktop | Verificar que al quedar bajo el mínimo de compra se deshabilita Continuar con la entrega [Desktop] [Logueado] | `tests/B2C-38.spec.ts` |
| 16 | TC-B2C41-APP-001 | B2C-41 | Crítica | App Android/iOS | Verificar que Continuar con la entrega abre el modal de sugeridos cuando hay sugerencias [App] [Logueado] | `tests-app/B2C-41.spec.ts` |
| 17 | TC-B2C41-APP-003 | B2C-41 | Crítica | App Android/iOS | Verificar que con My Usuals y favoritos se ven ambas pestañas en orden [App] [Logueado] | `tests-app/B2C-41.spec.ts` |
| 18 | TC-B2C41-D-001 | B2C-41 | Crítica | Web Desktop | Verificar que Continuar con la entrega abre el modal de sugeridos cuando hay sugerencias [Desktop] [Logueado] | `tests/B2C-41.spec.ts` |
| 19 | TC-B2C41-D-003 | B2C-41 | Crítica | Web Desktop | Verificar que con My Usuals y favoritos se ven ambas pestañas en orden [Desktop] [Logueado] | `tests/B2C-41.spec.ts` |
| 20 | TC-B2C41-M-001 | B2C-41 | Crítica | Web Mobile | Verificar que Continuar con la entrega abre el modal de sugeridos cuando hay sugerencias [Mobile] [Logueado] | `tests/B2C-41.spec.ts` |
| 21 | TC-B2C41-M-003 | B2C-41 | Crítica | Web Mobile | Verificar que con My Usuals y favoritos se ven ambas pestañas en orden [Mobile] [Logueado] | `tests/B2C-41.spec.ts` |
| 22 | TC-B2C53-D-001 | B2C-53 | Crítica | Web Desktop | Verificar que al abrir el minicarro se muestra un skeleton mientras carga el carrito [Desktop] [Guest] | `tests/B2C-53.spec.ts` |
| 23 | TC-B2C53-D-002 | B2C-53 | Crítica | Web Desktop | Verificar que el minicarro lista los productos con thumbnail, nombre, unidad, precio y cantidad [Desktop] [Gue | `tests/B2C-53.spec.ts` |
| 24 | TC-B2C70-D-001 | B2C-70 | Crítica | Web Desktop | Sin metodo de entrega seleccionado, el Store Locator muestra el icono, el texto Elige una forma de entrega y e | `tests/B2C-70.spec.ts` |
| 25 | TC-B2C70-D-002 | B2C-70 | Crítica | Web Desktop | Con metodo de entrega activo, el Store Locator muestra el icono del metodo, la direccion o tienda seleccionada | `tests/B2C-70.spec.ts` |
| 26 | TC-B2C70-M-001 | B2C-70 | Crítica | Web Mobile | Verificar que el Store Locator muestra "Elige una forma de entrega" sin método seleccionado [Mobile] [Guest] | `tests/B2C-70.spec.ts` |
| 27 | TC-B2C70-M-002 | B2C-70 | Crítica | Web Mobile | Verificar que el Store Locator muestra "Elige una forma de entrega" sin método seleccionado [Mobile] [Logueado | `tests/B2C-70.spec.ts` |
| 28 | TC-89-D-001 | B2C-89 | Crítica | Web Desktop | Agregar producto al carro desde la shelf con usuario logueado y dirección configurada | `tests/B2C-89.spec.ts` |
| 29 | TC-89-D-002 | B2C-89 | Crítica | Web Desktop | Clic en 'Agregar' sin método de entrega configurado abre el Store Locator | `tests/B2C-89.spec.ts` |
| 30 | TC-89-M-001 | B2C-89 | Crítica | Web Mobile | Agregar producto al carro desde la shelf con usuario logueado y dirección configurada | `tests/B2C-89.spec.ts` |
| 31 | TC-89-M-002 | B2C-89 | Crítica | Web Mobile | Tap en 'Agregar' sin método de entrega configurado abre el Store Locator | `tests/B2C-89.spec.ts` |
| 32 | TC-B2C99-APP-001 | B2C-99 | Crítica | App Android/iOS | Verificar que la pantalla Detalles de la dirección muestra todos sus elementos [App] [Guest] | `tests-app/B2C-99.spec.ts` |
| 33 | TC-B2C99-APP-002 | B2C-99 | Crítica | App Android/iOS | Verificar que los campos opcionales de Detalles de la dirección muestran sus placeholders [App] [Guest] | `tests-app/B2C-99.spec.ts` |
| 34 | TC-B2C99-D-001 | B2C-99 | Crítica | Web Desktop | Verificar que la pantalla Detalles de la dirección muestra todos sus elementos [Desktop] [Guest] | `tests/B2C-99.spec.ts` |
| 35 | TC-B2C99-D-002 | B2C-99 | Crítica | Web Desktop | Verificar que los campos opcionales de Detalles de la dirección muestran sus placeholders [Desktop] [Guest] | `tests/B2C-99.spec.ts` |
| 36 | TC-B2C99-M-001 | B2C-99 | Crítica | Web Mobile | Verificar que la pantalla Detalles de la dirección muestra todos sus elementos [Mobile] [Guest] | `tests/B2C-99.spec.ts` |
| 37 | TC-B2C99-M-002 | B2C-99 | Crítica | Web Mobile | Verificar que los campos opcionales de Detalles de la dirección muestran sus placeholders [Mobile] [Guest] | `tests/B2C-99.spec.ts` |
| 38 | TC-B2C121-APP-001 | B2C-121 | Crítica | App Android/iOS | Verificar que sin tienda de retiro seteada se muestra el buscador, el mapa y el listado de tiendas [App] [Gues | `tests-app/B2C-121.spec.ts` |
| 39 | TC-B2C121-APP-003 | B2C-121 | Crítica | App Android/iOS | Verificar que con tienda de retiro seteada esta aparece marcada al inicio del listado [App] [Guest] | `tests-app/B2C-121.spec.ts` |
| 40 | TC-B2C121-D-001 | B2C-121 | Crítica | Web Desktop | Verificar que sin tienda de retiro seteada se muestra el buscador, el mapa y el listado de tiendas [Desktop] [ | `tests/B2C-121.spec.ts` |
| 41 | TC-B2C121-D-003 | B2C-121 | Crítica | Web Desktop | Verificar que con tienda de retiro seteada esta aparece marcada al inicio del listado [Desktop] [Guest] | `tests/B2C-121.spec.ts` |
| 42 | TC-B2C121-M-001 | B2C-121 | Crítica | Web Mobile | Verificar que sin tienda de retiro seteada se muestra el buscador, el mapa y el listado de tiendas [Mobile] [G | `tests/B2C-121.spec.ts` |
| 43 | TC-B2C121-M-003 | B2C-121 | Crítica | Web Mobile | Verificar que con tienda de retiro seteada esta aparece marcada al inicio del listado [Mobile] [Guest] | `tests/B2C-121.spec.ts` |
| 44 | TC-B2C123-APP-001 | B2C-123 | Crítica | App Android/iOS | Verificar que una dirección nueva fuera de zona muestra el modal Aún no llegamos con sus opciones [App] [Guest | `tests-app/B2C-123.spec.ts` |
| 45 | TC-B2C123-APP-003 | B2C-123 | Crítica | App Android/iOS | Verificar que continuar sin carro setea la dirección con la etiqueta Despacho sin cobertura [App] [Guest] | `tests-app/B2C-123.spec.ts` |
| 46 | TC-B2C123-D-001 | B2C-123 | Crítica | Web Desktop | Verificar que una dirección nueva fuera de zona muestra el modal Aún no llegamos con sus opciones [Desktop] [G | `tests/B2C-123.spec.ts` |
| 47 | TC-B2C123-D-003 | B2C-123 | Crítica | Web Desktop | Verificar que continuar sin carro setea la dirección con la etiqueta Despacho sin cobertura [Desktop] [Guest] | `tests/B2C-123.spec.ts` |
| 48 | TC-B2C123-M-001 | B2C-123 | Crítica | Web Mobile | Verificar que una dirección nueva fuera de zona muestra el modal Aún no llegamos con sus opciones [Mobile] [Gu | `tests/B2C-123.spec.ts` |
| 49 | TC-B2C123-M-003 | B2C-123 | Crítica | Web Mobile | Verificar que continuar sin carro setea la dirección con la etiqueta Despacho sin cobertura [Mobile] [Guest] | `tests/B2C-123.spec.ts` |
| 50 | TC-B2C125-APP-018 | B2C-125 | Crítica | App Android/iOS | Verificar que al confirmar un cambio de tienda de retiro se envía el OTP y se muestra el modal con el toast de | `tests-app/B2C-125-retiro.spec.ts` |
| 51 | TC-B2C125-D-001 | B2C-125 | Crítica | Web Desktop | Verificar que al confirmar un cambio a una dirección nueva (no guardada) se envía el OTP y se muestra el toast | `tests/B2C-125.spec.ts` |
| 52 | TC-B2C125-D-002 | B2C-125 | Crítica | Web Desktop | Verificar que el modal Autenticación requerida muestra todos sus elementos [Desktop] [Logueado] | `tests/B2C-125.spec.ts` |
| 53 | TC-B2C125-M-001 | B2C-125 | Crítica | Web Mobile | Verificar que al confirmar un cambio a una dirección nueva (no guardada) se envía el OTP y se muestra el toast | `tests/B2C-125.spec.ts` |
| 54 | TC-B2C125-M-002 | B2C-125 | Crítica | Web Mobile | Verificar que el modal Autenticación requerida muestra todos sus elementos [Mobile] [Logueado] | `tests/B2C-125.spec.ts` |
| 55 | TC-B2C144-APP-026 | B2C-144 | Crítica | App Android/iOS | Verificar que un invitado sin dirección que inicia sesión carga la última dirección del perfil [App] [Guest] | `tests-app/B2C-144.spec.ts` |
| 56 | TC-B2C144-APP-027 | B2C-144 | Crítica | App Android/iOS | Verificar que al iniciar sesión en una cuenta sin direcciones se ve Elige una forma de entrega [App] [Guest] | `tests-app/B2C-144-123-pendientes.spec.ts` |
| 57 | TC-B2C144-D-001 | B2C-144 | Crítica | Web Desktop | Verificar que al setear una dirección con cobertura el header muestra dirección, ventana y chip [Desktop] [Gue | `tests/B2C-144.spec.ts` |
| 58 | TC-B2C144-D-002 | B2C-144 | Crítica | Web Desktop | Verificar que la dirección de un invitado persiste al navegar y recargar en la misma sesión [Desktop] [Guest] | `tests/B2C-144.spec.ts` |
| 59 | TC-B2C144-M-001 | B2C-144 | Crítica | Web Mobile | Verificar que al setear una dirección con cobertura el header muestra dirección, ventana y chip [Mobile] [Gues | `tests/B2C-144.spec.ts` |
| 60 | TC-B2C144-M-002 | B2C-144 | Crítica | Web Mobile | Verificar que la dirección de un invitado persiste al navegar y recargar en la misma sesión [Mobile] [Guest] | `tests/B2C-144.spec.ts` |
| 61 | TC-B2C147-APP-003 | B2C-147 | Crítica | App Android/iOS | Verificar que con despacho a domicilio la página Datos de entrega muestra todos sus elementos [App] [Logueado] | `tests-app/B2C-147.spec.ts` |
| 62 | TC-B2C147-D-001 | B2C-147 | Crítica | Web Desktop | Verificar que al continuar desde el carro Mis Envíos muestra el skeleton y luego Datos de entrega [Desktop] [L | `tests/B2C-147.spec.ts` |
| 63 | TC-B2C147-D-002 | B2C-147 | Crítica | Web Desktop | Verificar que un usuario sin sesión que intenta ir a Mis Envíos es redirigido al inicio de sesión [Desktop] [G | `tests/B2C-147.spec.ts` |
| 64 | TC-B2C147-M-001 | B2C-147 | Crítica | Web Mobile | Verificar que al continuar desde el carro Mis Envíos muestra el skeleton y luego Datos de entrega [Mobile] [Lo | `tests/B2C-147.spec.ts` |
| 65 | TC-B2C147-M-002 | B2C-147 | Crítica | Web Mobile | Verificar que un usuario sin sesión que intenta ir a Mis Envíos es redirigido al inicio de sesión [Mobile] [Gu | `tests/B2C-147.spec.ts` |
| 66 | TC-B2C148-D-001 | B2C-148 | Crítica | Web Desktop | Verificar que en despacho cambiar solo la fecha refresca los horarios sin confirmar la ventana [Desktop] [Logu | `tests/B2C-148.spec.ts` |
| 67 | TC-B2C148-D-002 | B2C-148 | Crítica | Web Desktop | Verificar que en despacho elegir otro horario lo guarda y muestra el toast de confirmación [Desktop] [Logueado | `tests/B2C-148.spec.ts` |
| 68 | TC-B2C148-M-001 | B2C-148 | Crítica | Web Mobile | Verificar que en despacho cambiar solo la fecha refresca los horarios sin confirmar la ventana [Mobile] [Logue | `tests/B2C-148.spec.ts` |
| 69 | TC-B2C148-M-002 | B2C-148 | Crítica | Web Mobile | Verificar que en despacho elegir otro horario lo guarda y muestra el toast de confirmación [Mobile] [Logueado] | `tests/B2C-148.spec.ts` |
| 70 | TC-B2C168-D-004 | B2C-168 | Crítica | Web Desktop | Verificar que un carro invitado vacío no altera el carro guardado del logueado [Desktop] [Guest] | `tests/B2C-168.spec.ts` |
| 71 | TC-B2C168-D-005 | B2C-168 | Crítica | Web Desktop | Verificar que con ambos carros vacíos se muestra el estado de carro vacío [Desktop] [Guest] | `tests/B2C-168.spec.ts` |
| 72 | TC-B2C168-M-004 | B2C-168 | Crítica | Web Mobile | Verificar que un carro invitado vacío no altera el carro guardado del logueado [Mobile] [Guest] | `tests/B2C-168.spec.ts` |
| 73 | TC-B2C168-M-005 | B2C-168 | Crítica | Web Mobile | Verificar que con ambos carros vacíos se muestra el estado de carro vacío [Mobile] [Guest] | `tests/B2C-168.spec.ts` |
| 74 | TC-B2C189-D-001 | B2C-189 | Crítica | Web Desktop | Verificar que el ícono de la tarjeta de dirección abre el Store Locator de despacho [Desktop] [Logueado] | `tests/B2C-189.spec.ts` |
| 75 | TC-B2C189-D-002 | B2C-189 | Crítica | Web Desktop | Verificar que al cancelar el Store Locator Mis Envíos mantiene la dirección y la ventana [Desktop] [Logueado] | `tests/B2C-189.spec.ts` |
| 76 | TC-B2C189-M-001 | B2C-189 | Crítica | Web Mobile | Verificar que el ícono de la tarjeta de dirección abre el Store Locator de despacho [Mobile] [Logueado] | `tests/B2C-189.spec.ts` |
| 77 | TC-B2C189-M-002 | B2C-189 | Crítica | Web Mobile | Verificar que al cancelar el Store Locator Mis Envíos mantiene la dirección y la ventana [Mobile] [Logueado] | `tests/B2C-189.spec.ts` |
| 78 | TC-B2C190-D-001 | B2C-190 | Crítica | Web Desktop | Verificar que con despacho sin tercero se muestra la opción Recibe alguien más [Desktop] [Logueado] | `tests/B2C-190.spec.ts` |
| 79 | TC-B2C190-D-002 | B2C-190 | Crítica | Web Desktop | Verificar que con retiro en tienda sin tercero se muestra la opción Recibe alguien más [Desktop] [Logueado] | `tests/B2C-190.spec.ts` |
| 80 | TC-B2C190-M-001 | B2C-190 | Crítica | Web Mobile | Verificar que con despacho sin tercero se muestra la opción Recibe alguien más [Mobile] [Logueado] | `tests/B2C-190.spec.ts` |
| 81 | TC-B2C190-M-002 | B2C-190 | Crítica | Web Mobile | Verificar que con retiro en tienda sin tercero se muestra la opción Recibe alguien más [Mobile] [Logueado] | `tests/B2C-190.spec.ts` |
| 82 | TC-B2C17-D-001 | B2C-17 | Alta | Web Desktop | Estructura del Header en Desktop: 2 filas con sus elementos | `tests/B2C-17.spec.ts` |
| 83 | TC-B2C17-D-002 | B2C-17 | Alta | Web Desktop | Clic en el logo redirige al Home en Desktop | `tests/B2C-17.spec.ts` |
| 84 | TC-B2C17-M-001 | B2C-17 | Alta | Web Mobile | Estructura del Header en Mobile: 3 filas con sus elementos | `tests/B2C-17.spec.ts` |
| 85 | TC-B2C17-M-002 | B2C-17 | Alta | Web Mobile | Clic en el logo redirige al Home en Mobile | `tests/B2C-17.spec.ts` |
| 86 | TC-B2C18-APP-001 | B2C-18 | Alta | App Android/iOS | Verificar que tocar "Buscar" en el teclado desde el buscador abre la SRP con filtros y chips de categorías [Ap | `tests-app/B2C-18.spec.ts` |
| 87 | TC-B2C18-APP-003 | B2C-18 | Alta | App Android/iOS | Verificar que la SRP muestra término, cantidad de resultados, chips, grilla, filtros y ordenamiento [App] [Gue | `tests-app/B2C-18.spec.ts` |
| 88 | TC-B2C18-D-001 | B2C-18 | Alta | Web Desktop | Verificar que presionar Enter desde el modal de sugerencias navega a la SRP con URL /search?q=[término] y mues | `tests/B2C-18.spec.ts` |
| 89 | TC-B2C18-D-002 | B2C-18 | Alta | Web Desktop | Verificar que el clic en 'Ver todos los productos' desde el modal de sugerencias navega a la SRP con URL corre | `tests/B2C-18.spec.ts` |
| 90 | TC-B2C18-M-001 | B2C-18 | Alta | Web Mobile | Verificar que presionar la tecla de búsqueda desde la vista full-screen navega a la SRP con URL /search?q=[tér | `tests/B2C-18.spec.ts` |
| 91 | TC-B2C18-M-002 | B2C-18 | Alta | Web Mobile | Verificar que el tap en 'Ver todos los productos' desde la vista full-screen navega a la SRP con URL correcta  | `tests/B2C-18.spec.ts` |
| 92 | TC-B2C29-APP-001 | B2C-29 | Alta | App Android/iOS | Verificar que la Home carga sin iniciar sesión y muestra los componentes de Page Designer [App] [Guest] | `tests-app/B2C-29.spec.ts` |
| 93 | TC-B2C29-APP-002 | B2C-29 | Alta | App Android/iOS | Verificar que los componentes de la Home tienen padding lateral y los fondos ocupan todo el ancho [App] [Guest | `tests-app/B2C-29.spec.ts` |
| 94 | TC-B2C29-D-001 | B2C-29 | Alta | Web Desktop | Home Desktop carga sin autenticacion y muestra los componentes configurados en PD | `tests/B2C-29.spec.ts` |
| 95 | TC-B2C29-D-010 | B2C-29 | Alta | Web Desktop | My Usuals no se muestra para usuario logueado sin productos frecuentes | `tests/B2C-29.spec.ts` |
| 96 | TC-B2C29-M-001 | B2C-29 | Alta | Web Mobile | Home Mobile carga sin autenticacion y muestra los componentes configurados en PD | `tests/B2C-29.spec.ts` |
| 97 | TC-B2C29-M-002 | B2C-29 | Alta | Web Mobile | Verificar que los componentes de la Home tienen padding lateral y los fondos ocupan todo el ancho [Mobile] [Gu | `tests/B2C-29.spec.ts` |
| 98 | TC-B2C31-APP-002 | B2C-31 | Alta | App Android/iOS | Verificar que tocar un producto en la búsqueda abre su PDP en pantalla completa [App] [Guest] | `tests-app/B2C-31.spec.ts` |
| 99 | TC-B2C31-APP-003 | B2C-31 | Alta | App Android/iOS | Verificar que tocar un producto de un carrusel del Home abre su PDP en pantalla completa [App] [Guest] | `tests-app/B2C-31.spec.ts` |
| 100 | TC-B2C31-D-001 | B2C-31 | Alta | Web Desktop | La PDP abre como pagina completa con el breadcrumb segun el origen, y su estructura respeta el orden por plata | `tests/B2C-31.spec.ts` |
| 101 | TC-B2C31-D-002 | B2C-31 | Alta | Web Desktop | La PDP muestra skeleton en la carga, contenido completo al exito, error con Reintentar en fallo, y 404 en URL  | `tests/B2C-31.spec.ts` |
| 102 | TC-B2C31-M-001 | B2C-31 | Alta | Web Mobile | Verificar que tocar un producto en la PLP abre la PDP con el breadcrumb completo [Mobile] [Guest] | `tests/B2C-31.spec.ts` |
| 103 | TC-B2C31-M-002 | B2C-31 | Alta | Web Mobile | Verificar que tocar un producto en la SRP abre la PDP con el breadcrumb de su categoría [Mobile] [Guest] | `tests/B2C-31.spec.ts` |
| 104 | TC-B2C35-APP-001 | B2C-35 | Alta | App Android/iOS | Verificar que el menu de categorias abre la PLP N2 seleccionada [App] [Guest] | `tests-app/B2C-35.spec.ts` |
| 105 | TC-B2C35-APP-002 | B2C-35 | Alta | App Android/iOS | Verificar que un banner del Home vinculado a una categoria abre su PLP [App] [Guest] | `tests-app/B2C-35.spec.ts` |
| 106 | TC-B2C35-D-001 | B2C-35 | Alta | Web Desktop | La PLP N2/N3 carga desde menu, URL directa, banner del Home o carrusel del Home | `tests/B2C-35.spec.ts` |
| 107 | TC-B2C35-D-002 | B2C-35 | Alta | Web Desktop | La PLP N2/N3 muestra su estructura completa en el orden definido | `tests/B2C-35.spec.ts` |
| 108 | TC-B2C35-M-001 | B2C-35 | Alta | Web Mobile | Verificar que el menú de categorías abre la PLP N2 seleccionada [Mobile] [Guest] | `tests/B2C-35.spec.ts` |
| 109 | TC-B2C35-M-002 | B2C-35 | Alta | Web Mobile | Verificar que una URL directa de categoría N3 abre su PLP [Mobile] [Guest] | `tests/B2C-35.spec.ts` |
| 110 | TC-B2C36-D-001 | B2C-36 | Alta | Web Desktop | La PLP N1 muestra breadcrumb, titulo con contador, pildoras, carrusel N2 y shelf, cada uno renderizado de form | `tests/B2C-36.spec.ts` |
| 111 | TC-B2C36-D-002 | B2C-36 | Alta | Web Desktop | La PLP N1 se carga correctamente desde el menu de categorias, URL directa, banner del Home o carrusel del Home | `tests/B2C-36.spec.ts` |
| 112 | TC-B2C36-M-004 | B2C-36 | Alta | Web Mobile | Verificar que la PLP N1 muestra breadcrumb, título con contador, píldoras, carruseles N2 y shelf en orden, car | `tests/B2C-36.spec.ts` |
| 113 | TC-B2C36-M-005 | B2C-36 | Alta | Web Mobile | Verificar que la PLP N1 se carga desde el menú, una URL directa, un banner del Home y un carrusel del Home [Mo | `tests/B2C-36.spec.ts` |
| 114 | TC-B2C44-APP-002 | B2C-44 | Alta | App Android/iOS | Verificar que un nombre de producto largo se trunca con puntos suspensivos [App] [Guest] | `tests-app/B2C-44.spec.ts` |
| 115 | TC-B2C44-APP-006 | B2C-44 | Alta | App Android/iOS | Verificar que un ítem con promoción de precio fijo muestra precio final y precio anterior [App] [Guest] | `tests-app/B2C-44.spec.ts` |
| 116 | TC-B2C44-D-002 | B2C-44 | Alta | Web Desktop | Verificar que un nombre de producto largo se trunca con puntos suspensivos [Desktop] [Guest] | `tests/B2C-44.spec.ts` |
| 117 | TC-B2C44-D-004 | B2C-44 | Alta | Web Desktop | Verificar que un invitado ve Agregar instrucciones y al tocarlo se abre el modal de instrucciones [Desktop] [G | `tests/B2C-44.spec.ts` |
| 118 | TC-B2C44-M-002 | B2C-44 | Alta | Web Mobile | Verificar que un nombre de producto largo se trunca con puntos suspensivos [Mobile] [Guest] | `tests/B2C-44.spec.ts` |
| 119 | TC-B2C44-M-004 | B2C-44 | Alta | Web Mobile | Verificar que un invitado ve Agregar instrucciones y al tocarlo se abre el modal de instrucciones [Mobile] [Gu | `tests/B2C-44.spec.ts` |
| 120 | TC-B2C50-APP-002 | B2C-50 | Alta | App Android/iOS | Verificar que un logueado ve el mensaje Te faltan N de la promo Combina en el carro [App] [Logueado] | `tests-app/B2C-63-50-pendientes.spec.ts` |
| 121 | TC-B2C50-APP-003 | B2C-50 | Alta | App Android/iOS | Verificar que el CTA de la promo Combina abre el modal Combina la promo [App] [Guest] | `tests-app/B2C-50.spec.ts` |
| 122 | TC-B2C50-D-003 | B2C-50 | Alta | Web Desktop | Verificar que un logueado ve el mensaje Te faltan N de la promo Combina en el carro [Desktop] [Logueado] | `tests/B2C-50.spec.ts` |
| 123 | TC-B2C50-M-002 | B2C-50 | Alta | Web Mobile | Verificar que un logueado ve el mensaje Te faltan N de la promo Combina en el carro [Mobile] [Logueado] | `tests/B2C-50.spec.ts` |
| 124 | TC-B2C51-APP-001 | B2C-51 | Alta | App Android/iOS | Verificar que sin promoción el bloque de precios muestra solo el precio lista sin tachar [App] [Guest] | `tests-app/B2C-51.spec.ts` |
| 125 | TC-B2C51-APP-002 | B2C-51 | Alta | App Android/iOS | Verificar que con oferta activa se muestran "Antes" tachado, badge % y precio oferta [App] [Guest] | `tests-app/B2C-51.spec.ts` |
| 126 | TC-B2C51-D-001 | B2C-51 | Alta | Web Desktop | Sin promocion activa, el bloque de precios muestra solo el precio lista destacado sin tachado, con el PPUM deb | `tests/B2C-51.spec.ts` |
| 127 | TC-B2C51-D-002 | B2C-51 | Alta | Web Desktop | Con precio de oferta activo se muestra el precio lista tachado, el badge de descuento y el precio oferta desta | `tests/B2C-51.spec.ts` |
| 128 | TC-B2C51-M-001 | B2C-51 | Alta | Web Mobile | Verificar que sin promoción el bloque de precios muestra solo el precio lista sin tachar [Mobile] [Guest] | `tests/B2C-51.spec.ts` |
| 129 | TC-B2C51-M-005 | B2C-51 | Alta | Web Mobile | Verificar que con precio membresía se muestra como 1er precio con badge Membresía [Mobile] [Logueado] | `tests/B2C-51.spec.ts` |
| 130 | TC-B2C62-APP-001 | B2C-62 | Alta | App Android/iOS | Verificar que sin promoción el shelf muestra el precio normal en CLP [App] [Guest] | `tests-app/B2C-62.spec.ts` |
| 131 | TC-B2C62-APP-003 | B2C-62 | Alta | App Android/iOS | Verificar que el PPUM se calcula sobre el precio efectivo mostrado [App] [Guest] | `tests-app/B2C-62.spec.ts` |
| 132 | TC-B2C62-D-001 | B2C-62 | Alta | Web Desktop | Mostrar precio normal formateado en CLP sin promo (Desktop) | `tests/B2C-62.spec.ts` |
| 133 | TC-B2C62-D-002 | B2C-62 | Alta | Web Desktop | Mostrar PPUM con unidad estandar sin promo (Desktop) | `tests/B2C-62.spec.ts` |
| 134 | TC-B2C62-M-001 | B2C-62 | Alta | Web Mobile | Mostrar precio normal formateado en CLP sin promo (Mobile) | `tests/B2C-62.spec.ts` |
| 135 | TC-B2C62-M-002 | B2C-62 | Alta | Web Mobile | Mostrar PPUM con unidad estandar sin promo (Mobile) | `tests/B2C-62.spec.ts` |
| 136 | TC-63-D-001 | B2C-63 | Alta | Web Desktop | Verificar que el toast 'Agrega N y ahorra mas' aparece al agregar la 1a unidad desde PLP [Desktop] [Guest] | `tests/B2C-63-pendientes.spec.ts` |
| 137 | TC-63-D-002 | B2C-63 | Alta | Web Desktop | Verificar que el toast 'Completaste la promo' aparece al completar el umbral desde PLP [Desktop] [Guest] | `tests/B2C-63-pendientes.spec.ts` |
| 138 | TC-63-M-001 | B2C-63 | Alta | Web Mobile | Verificar que el toast 'Agrega N y ahorra mas' aparece al agregar la 1a unidad desde PLP [Mobile] [Guest] | `tests/B2C-63-pendientes.spec.ts` |
| 139 | TC-63-M-002 | B2C-63 | Alta | Web Mobile | Verificar que el toast 'Completaste la promo' aparece al completar el umbral desde PLP [Mobile] [Guest] | `tests/B2C-63-pendientes.spec.ts` |
| 140 | TC-B2C69-D-001 | B2C-69 | Alta | Web Desktop | Header Desktop muestra el boton 'Ingresa aqui' para usuario no logueado | `tests/B2C-69.spec.ts` |
| 141 | TC-B2C69-D-002 | B2C-69 | Alta | Web Desktop | Clic en 'Ingresa aqui' abre el modal de Login en Desktop | `tests/B2C-69.spec.ts` |
| 142 | TC-B2C69-M-001 | B2C-69 | Alta | Web Mobile | Header Mobile muestra el boton 'Ingresa aqui' para usuario no logueado | `tests/B2C-69.spec.ts` |
| 143 | TC-B2C69-M-002 | B2C-69 | Alta | Web Mobile | Clic en 'Ingresa aqui' abre el modal de Login en Mobile | `tests/B2C-69.spec.ts` |
| 144 | TC-74-D-001 | B2C-74 | Alta | Web Desktop | Apertura del sidebar 'Combina la Promo' en Desktop: drawer lateral derecho con overlay | `tests/B2C-74.spec.ts` |
| 145 | TC-74-D-002 | B2C-74 | Alta | Web Desktop | Botón 'Combina la Promo' no se muestra si todas las variantes combinables están sin stock | `tests/B2C-74.spec.ts` |
| 146 | TC-74-M-001 | B2C-74 | Alta | Web Mobile | Apertura del bottom sheet 'Combina la Promo' en Mobile: desde parte inferior con overlay | `tests/B2C-74.spec.ts` |
| 147 | TC-74-M-002 | B2C-74 | Alta | Web Mobile | Botón 'Combina la Promo' no se muestra si todas las variantes combinables están sin stock | `tests/B2C-74.spec.ts` |
| 148 | TC-100-APP-002 | B2C-100 | Alta | App Android/iOS | Verificar que la pantalla de búsqueda muestra las 3 secciones en orden a pantalla completa [App] [Logueado] | `tests-app/B2C-100-pendientes.spec.ts` |
| 149 | TC-100-APP-003 | B2C-100 | Alta | App Android/iOS | Verificar que "Tus búsquedas recientes" muestra los términos de la sesión como chips horizontales [App] [Logue | `tests-app/B2C-100-pendientes.spec.ts` |
| 150 | TC-100-D-001 | B2C-100 | Alta | Web Desktop |  | `tests/B2C-100.spec.ts` |
| 151 | TC-100-D-002 | B2C-100 | Alta | Web Desktop |  | `tests/B2C-100.spec.ts` |
| 152 | TC-100-M-001 | B2C-100 | Alta | Web Mobile |  | `tests/B2C-100.spec.ts` |
| 153 | TC-100-M-002 | B2C-100 | Alta | Web Mobile |  | `tests/B2C-100.spec.ts` |
| 154 | TC-104-D-001 | B2C-104 | Alta | Web Desktop | Verificar que la URL de la SRP sigue el formato /search?q=[termino] con el termino correctamente codificado [D | `tests/B2C-104.spec.ts` |
| 155 | TC-104-D-002 | B2C-104 | Alta | Web Desktop | Verificar que la URL de la SRP puede copiarse, compartirse y navegarse directamente desde el browser [Desktop] | `tests/B2C-104.spec.ts` |
| 156 | TC-104-M-001 | B2C-104 | Alta | Web Mobile | Verificar que la URL de la SRP sigue el formato /search?q=[termino] con el termino correctamente codificado [M | `tests/B2C-104.spec.ts` |
| 157 | TC-104-M-002 | B2C-104 | Alta | Web Mobile | Verificar que la URL de la SRP puede copiarse, compartirse y navegarse directamente desde el browser movil [Mo | `tests/B2C-104.spec.ts` |
| 158 | TC-B2C122-APP-001 | B2C-122 | Alta | App Android/iOS | Verificar que al cambiar a una dirección de otra tienda abastecedora con carro aparece el modal [App] [Guest] | `tests-app/B2C-122.spec.ts` |
| 159 | TC-B2C122-APP-003 | B2C-122 | Alta | App Android/iOS | Verificar que No, gracias cierra el modal sin aplicar el cambio [App] [Guest] | `tests-app/B2C-122.spec.ts` |
| 160 | TC-B2C122-D-004 | B2C-122 | Alta | Web Desktop | Verificar que la X del modal cierra sin aplicar el cambio [Desktop] [Guest] | `tests/B2C-122.spec.ts` |
| 161 | TC-B2C122-D-005 | B2C-122 | Alta | Web Desktop | Verificar que Sí, continuar reemplaza el botón por un spinner mientras procesa [Desktop] [Guest] | `tests/B2C-122.spec.ts` |
| 162 | TC-B2C122-M-001 | B2C-122 | Alta | Web Mobile | Verificar que al cambiar a una dirección de otra tienda abastecedora con carro aparece el modal [Mobile] [Gues | `tests/B2C-122.spec.ts` |
| 163 | TC-B2C122-M-003 | B2C-122 | Alta | Web Mobile | Verificar que No, gracias cierra el modal sin aplicar el cambio [Mobile] [Guest] | `tests/B2C-122.spec.ts` |
| 164 | TC-B2C124-APP-001 | B2C-124 | Alta | App Android/iOS | Verificar que la dirección del invitado se mantiene activa tras iniciar sesión y validar OTP [App] [Guest] | `tests-app/B2C-124.spec.ts` |
| 165 | TC-B2C124-APP-003 | B2C-124 | Alta | App Android/iOS | Verificar que al iniciar sesión con dirección heredada se solicita la validación OTP [App] [Guest] | `tests-app/B2C-124.spec.ts` |
| 166 | TC-B2C124-D-001 | B2C-124 | Alta | Web Desktop | Verificar que la dirección del invitado se mantiene activa tras iniciar sesión y validar OTP [Desktop] [Guest] | `tests/B2C-124.spec.ts` |
| 167 | TC-B2C124-D-003 | B2C-124 | Alta | Web Desktop | Verificar que al iniciar sesión con dirección heredada se solicita la validación OTP [Desktop] [Guest] | `tests/B2C-124.spec.ts` |
| 168 | TC-B2C124-M-004 | B2C-124 | Alta | Web Mobile | Verificar que salir del OTP sin validar inicia sesión sin aplicar la dirección del invitado [Mobile] [Guest] | `tests/B2C-124.spec.ts` |
| 169 | TC-B2C126-APP-009 | B2C-126 | Alta | App Android/iOS | Verificar que al cambiar a una tienda de retiro donde todos los productos siguen disponibles no se elimina nad | `tests-app/B2C-126.spec.ts` |
| 170 | TC-B2C126-D-002 | B2C-126 | Alta | Web Desktop | Verificar que tras el cambio con productos no disponibles el Home muestra el toast con Revisar [Desktop] [Gues | `tests/B2C-126.spec.ts` |
| 171 | TC-B2C126-D-010 | B2C-126 | Alta | Web Desktop | Verificar que al cambiar a una tienda de retiro donde todos los productos siguen disponibles no se elimina nad | `tests/B2C-126.spec.ts` |
| 172 | TC-B2C126-M-002 | B2C-126 | Alta | Web Mobile | Verificar que tras el cambio con productos no disponibles el Home muestra el toast con Revisar [Mobile] [Guest | `tests/B2C-126.spec.ts` |
| 173 | TC-B2C126-M-010 | B2C-126 | Alta | Web Mobile | Verificar que al cambiar a una tienda de retiro donde todos los productos siguen disponibles no se elimina nad | `tests/B2C-126.spec.ts` |
| 174 | TC-B2C138-APP-003 | B2C-138 | Alta | App Android/iOS | Verificar que tocar el chevron del Store Locator abre el modal "Elige tu método de entrega" con X [App] [Guest | `tests-app/B2C-138.spec.ts` |
| 175 | TC-B2C138-APP-004 | B2C-138 | Alta | App Android/iOS | Verificar que el modal muestra las pestañas y el mensaje "Aún no tienes direcciones guardadas" [App] [Guest] | `tests-app/B2C-138.spec.ts` |
| 176 | TC-B2C138-D-001 | B2C-138 | Alta | Web Desktop | Header muestra «Elige una forma de entrega» + ícono ∨ cuando no hay método seleccionado [Guest][Desktop] | `tests/B2C-138.spec.ts` |
| 177 | TC-B2C138-D-002 | B2C-138 | Alta | Web Desktop | Header muestra «Elige una forma de entrega» + ícono ∨ cuando no hay método seleccionado [Logueado][Desktop] | `tests/B2C-138.spec.ts` |
| 178 | TC-B2C138-M-001 | B2C-138 | Alta | Web Mobile | Header muestra «Elige una forma de entrega» + ícono ∨ cuando no hay método seleccionado[Guest][Mobile] | `tests/B2C-138.spec.ts` |
| 179 | TC-B2C138-M-002 | B2C-138 | Alta | Web Mobile | Header muestra «Elige una forma de entrega» + ícono ∨ cuando no hay método seleccionado[Logueado][Mobile] | `tests/B2C-138.spec.ts` |

## Anexo B. Regresión R2 — Defectos corregidos

| # | ID CP | HU | Nivel | Plataforma | Caso | Defecto | Script |
|---|---|---|---|---|---|---|---|
| 1 | TC-B2C26-APP-017 | B2C-26 | Crítica | App Android/iOS | Verificar que los dropdown de Región y Comuna muestran los catálogos de Chile [App] [Guest] | B2C-1164 | `tests-app/B2C-26.spec.ts` |
| 2 | TC-B2C26-APP-036 | B2C-26 | Crítica | App Android/iOS | Verificar que una dirección manual sin numeración se visualiza con "S/N" [App] [Guest] | B2C-1224 | `tests-app/B2C-26.spec.ts` |
| 3 | TC-B2C26-APP-037 | B2C-26 | Crítica | App Android/iOS | Verificar que una dirección sin numeración se guarda en el perfil con "S/N" [App] [Logueado] | B2C-1361 | `tests-app/B2C-26-pendientes.spec.ts` |
| 4 | TC-B2C26-M-010 | B2C-26 | Crítica | Web Mobile | Verificar que "Reintentar" vuelve a cargar los métodos de entrega [Mobile] [Logueado] | B2C-845 | `tests/B2C-26.spec.ts` |
| 5 | TC-B2C26-M-028 | B2C-26 | Crítica | Web Mobile | Verificar que "Aceptar" elimina la dirección y muestra el toast de éxito [Mobile] [Logueado] | B2C-1216 | `tests/B2C-26.spec.ts` |
| 6 | TC-B2C26-M-032 | B2C-26 | Crítica | Web Mobile | Verificar que el header del invitado muestra la dirección de la sesión con el formato definido [Mobile] [Guest | B2C-1159 | `tests/B2C-26.spec.ts` |
| 7 | TC-B2C37-D-014 | B2C-37 | Crítica | Web Desktop | Verificar que los ítems disponibles se ordenan del agregado más reciente al más antiguo [Desktop] [Logueado] | B2C-1257 | `tests/B2C-37.spec.ts` |
| 8 | TC-B2C37-D-026 | B2C-37 | Crítica | Web Desktop | Verificar que el toast de restricción de alcohol desaparece a los 4 segundos [Desktop] [Logueado] | B2C-1266 | `tests/B2C-37.spec.ts` |
| 9 | TC-B2C37-M-004 | B2C-37 | Crítica | Web Mobile | Verificar que el menú ⋯ muestra solo "Vaciar carro" al usuario invitado [Mobile] [Guest] | B2C-1265 | `tests/B2C-37.spec.ts` |
| 10 | TC-B2C37-M-015 | B2C-37 | Crítica | Web Mobile | Verificar que los ítems disponibles se ordenan del agregado más reciente al más antiguo [Mobile] [Logueado] | B2C-1258 | `tests/B2C-37.spec.ts` |
| 11 | TC-B2C37-M-026 | B2C-37 | Crítica | Web Mobile | Verificar que el toast de restricción de alcohol desaparece a los 4 segundos [Mobile] [Logueado] | B2C-1267 | `tests/B2C-37.spec.ts` |
| 12 | TC-B2C53-D-005 | B2C-53 | Crítica | Web Desktop | Verificar que con el carro vacío el minicarro muestra el estado vacío e Ir a comprar [Desktop] [Guest] | B2C-1260 | `tests/B2C-53.spec.ts` |
| 13 | TC-89-D-006 | B2C-89 | Crítica | Web Desktop | Cartlimit: botón '+' deshabilitado al alcanzar el límite de compra con mensaje informativo | B2C-870 | `tests/B2C-89.spec.ts` |
| 14 | TC-89-M-006 | B2C-89 | Crítica | Web Mobile | Cartlimit: botón '+' deshabilitado al alcanzar el límite de compra con mensaje | B2C-871 | `tests/B2C-89.spec.ts` |
| 15 | TC-B2C99-D-014 | B2C-99 | Crítica | Web Desktop | Verificar que al seleccionar el mapa se abre Agregar nueva dirección con todos sus elementos [Desktop] [Guest] | B2C-1336 | `tests/B2C-99.spec.ts` |
| 16 | TC-B2C99-D-019 | B2C-99 | Crítica | Web Desktop | Verificar que Ajustar devuelve el PIN a su posición original y habilita Continuar [Desktop] [Guest] | B2C-1338 | `tests/B2C-99.spec.ts` |
| 17 | TC-B2C99-D-034 | B2C-99 | Crítica | Web Desktop | Verificar que si Google Maps no carga se muestra el error del mapa y la dirección en lectura [Desktop] [Guest] | B2C-1346 | `tests/B2C-99.spec.ts` |
| 18 | TC-B2C99-D-036 | B2C-99 | Crítica | Web Desktop | Verificar que si Google Maps no carga Confirmar dirección continúa con las coordenadas geocodificadas [Desktop | B2C-1348 | `tests/B2C-99.spec.ts` |
| 19 | TC-B2C99-D-037 | B2C-99 | Crítica | Web Desktop | Verificar que si Google Maps no carga el botón atrás vuelve al buscador de direcciones [Desktop] [Guest] | B2C-1350 | `tests/B2C-99.spec.ts` |
| 20 | TC-B2C99-M-014 | B2C-99 | Crítica | Web Mobile | Verificar que al seleccionar el mapa se abre Agregar nueva dirección con todos sus elementos [Mobile] [Guest] | B2C-1337 | `tests/B2C-99.spec.ts` |
| 21 | TC-B2C99-M-019 | B2C-99 | Crítica | Web Mobile | Verificar que Ajustar devuelve el PIN a su posición original y habilita Continuar [Mobile] [Guest] | B2C-1339 | `tests/B2C-99.spec.ts` |
| 22 | TC-B2C99-M-034 | B2C-99 | Crítica | Web Mobile | Verificar que si Google Maps no carga se muestra el error del mapa y la dirección en lectura [Mobile] [Guest] | B2C-1347 | `tests/B2C-99.spec.ts` |
| 23 | TC-B2C99-M-036 | B2C-99 | Crítica | Web Mobile | Verificar que si Google Maps no carga Confirmar dirección continúa con las coordenadas geocodificadas [Mobile] | B2C-1349 | `tests/B2C-99.spec.ts` |
| 24 | TC-B2C99-M-037 | B2C-99 | Crítica | Web Mobile | Verificar que si Google Maps no carga el botón atrás vuelve al buscador de direcciones [Mobile] [Guest] | B2C-1351 | `tests/B2C-99.spec.ts` |
| 25 | TC-B2C121-D-010 | B2C-121 | Crítica | Web Desktop | Verificar que al seleccionar una tienda se abre su tarjeta con mapa, distancia y Confirmar tienda [Desktop] [G | B2C-1393 | `tests/B2C-121.spec.ts` |
| 26 | TC-B2C121-D-012 | B2C-121 | Crítica | Web Desktop | Verificar que al seleccionar un pin del mapa se muestra la tienda y el botón Confirmar [Desktop] [Guest] | B2C-1395 | `tests/B2C-121.spec.ts` |
| 27 | TC-B2C121-M-012 | B2C-121 | Crítica | Web Mobile | Verificar que al seleccionar un pin del mapa se muestra la tienda y el botón Confirmar [Mobile] [Guest] | B2C-1396 | `tests/B2C-121.spec.ts` |
| 28 | TC-B2C123-D-007 | B2C-123 | Crítica | Web Desktop | Verificar que con dirección sin cobertura agregar un producto se bloquea con un toast [Desktop] [Guest] | B2C-1186 | `tests/B2C-123.spec.ts` |
| 29 | TC-B2C123-D-013 | B2C-123 | Crítica | Web Desktop | Verificar que seleccionar una tienda de retiro sin cobertura de despacho muestra el modal Aún no llegamos [Des | B2C-1185 | `tests/B2C-123.spec.ts` |
| 30 | TC-B2C123-M-007 | B2C-123 | Crítica | Web Mobile | Verificar que con dirección sin cobertura agregar un producto se bloquea con un toast [Mobile] [Guest] | B2C-1186 | `tests/B2C-123.spec.ts` |
| 31 | TC-B2C123-M-013 | B2C-123 | Crítica | Web Mobile | Verificar que seleccionar una tienda de retiro sin cobertura de despacho muestra el modal Aún no llegamos [Mob | B2C-1185 | `tests/B2C-123.spec.ts` |
| 32 | TC-B2C125-D-012 | B2C-125 | Crítica | Web Desktop | Verificar que un código expirado muestra Código inválido y el toast con Solicitar [Desktop] [Logueado] | B2C-1430 | `tests/B2C-125.spec.ts` |
| 33 | TC-B2C125-D-014 | B2C-125 | Crítica | Web Desktop | Verificar que Reenviar envía un código nuevo, reinicia el temporizador y el nuevo código funciona [Desktop] [L | B2C-1432 | `tests/B2C-125.spec.ts` |
| 34 | TC-B2C125-M-012 | B2C-125 | Crítica | Web Mobile | Verificar que un código expirado muestra Código inválido y el toast con Solicitar [Mobile] [Logueado] | B2C-1431 | `tests/B2C-125.spec.ts` |
| 35 | TC-B2C147-D-010 | B2C-147 | Crítica | Web Desktop | Verificar que con retiro en tienda la página muestra la tienda y horarios sin precio [Desktop] [Logueado] | B2C-1222 | `tests/B2C-147.spec.ts` |
| 36 | TC-B2C147-M-010 | B2C-147 | Crítica | Web Mobile | Verificar que con retiro en tienda la página muestra la tienda y horarios sin precio [Mobile] [Logueado] | B2C-1222 | `tests/B2C-147.spec.ts` |
| 37 | TC-B2C148-D-005 | B2C-148 | Crítica | Web Desktop | Verificar que en retiro elegir otro horario lo guarda y muestra el toast de confirmación [Desktop] [Logueado] | B2C-1200 | `tests/B2C-148.spec.ts` |
| 38 | TC-B2C148-M-005 | B2C-148 | Crítica | Web Mobile | Verificar que en retiro elegir otro horario lo guarda y muestra el toast de confirmación [Mobile] [Logueado] | B2C-1201 | `tests/B2C-148.spec.ts` |
| 39 | TC-B2C189-D-005 | B2C-189 | Crítica | Web Desktop | Verificar que una nueva dirección con todo disponible actualiza la tarjeta y las ventanas [Desktop] [Logueado] | B2C-1204 | `tests/B2C-189.spec.ts` |
| 40 | TC-B2C189-M-005 | B2C-189 | Crítica | Web Mobile | Verificar que una nueva dirección con todo disponible actualiza la tarjeta y las ventanas [Mobile] [Logueado] | B2C-1204, B2C-1682 | `tests/B2C-189.spec.ts` |
| 41 | TC-B2C190-D-003 | B2C-190 | Crítica | Web Desktop | Verificar que el modal Recibe alguien más muestra todos sus elementos [Desktop] [Logueado] | B2C-1246 | `tests/B2C-190.spec.ts` |
| 42 | TC-B2C190-M-003 | B2C-190 | Crítica | Web Mobile | Verificar que el modal Recibe alguien más muestra todos sus elementos [Mobile] [Logueado] | B2C-1247 | `tests/B2C-190.spec.ts` |
| 43 | TC-B2C31-D-006 | B2C-31 | Alta | Web Desktop | Compartir despliega modal en Desktop y share nativo en Mobile/App; el corazon agrega a favoritos o redirige al | B2C-1533 | `tests/B2C-31.spec.ts` |
| 44 | TC-B2C31-M-033 | B2C-31 | Alta | Web Mobile | Verificar que tocar una pill ancla el scroll a su sección y la marca como activa [Mobile] [Guest] | B2C-1240 | `tests/B2C-31.spec.ts` |
| 45 | TC-B2C35-D-012 | B2C-35 | Alta | Web Desktop | La PLP muestra skeletons por componente y, tras 8s sin respuesta, el error NAV-005 con Reintentar | B2C-762 | `tests/B2C-35.spec.ts` |
| 46 | TC-B2C35-D-015 | B2C-35 | Alta | Web Desktop | Al volver de la PDP con atras del navegador, la PLP restaura el scroll exacto sin recargar | B2C-763 | `tests/B2C-35.spec.ts` |
| 47 | TC-B2C35-M-005 | B2C-35 | Alta | Web Mobile | Verificar que la PLP N2 muestra sus componentes en el orden definido [Mobile] [Guest] | B2C-1138 | `tests/B2C-35.spec.ts` |
| 48 | TC-B2C35-M-008 | B2C-35 | Alta | Web Mobile | Verificar que la PLP muestra el título de la categoría y la cantidad de productos [Mobile] [Guest] | B2C-1138 | `tests/B2C-35.spec.ts` |
| 49 | TC-B2C35-M-011 | B2C-35 | Alta | Web Mobile | Verificar que la píldora "Todas" de la PLP N2 vuelve a la PLP N1 padre [Mobile] [Guest] | B2C-1139 | `tests/B2C-35.spec.ts` |
| 50 | TC-B2C35-M-013 | B2C-35 | Alta | Web Mobile | Verificar que tocar una píldora N3 navega a su PLP y resetea los filtros [Mobile] [Guest] | B2C-1138 | `tests/B2C-35.spec.ts` |
| 51 | TC-63-D-020 | B2C-63 | Alta | Web Desktop | Verificar que disminuir unidades desde un modal actualiza el progreso y el mensaje promocional [Desktop] [Gues | B2C-1386 | `tests/B2C-63.spec.ts` |
| 52 | TC-63-M-020 | B2C-63 | Alta | Web Mobile | Verificar que disminuir unidades desde modal "Ver similares" actualiza el progreso y el mensaje promocional [M | B2C-1387 | `tests/B2C-63.spec.ts` |
| 53 | TC-74-D-004 | B2C-74 | Alta | Web Desktop | Contenido del modal 'Combina la Promo': header, barra de progreso, contador y grid de productos | B2C-1478 | `tests/B2C-74.spec.ts` |
| 54 | TC-74-M-004 | B2C-74 | Alta | Web Mobile | Contenido del bottom sheet: header, barra de progreso, contador y grid de 2 columnas | B2C-1478 | `tests/B2C-74.spec.ts` |
| 55 | TC-B2C122-D-009 | B2C-122 | Alta | Web Desktop | Verificar que tras el cambio el invitado ve el prompt de login y puede seguir como invitado [Desktop] [Guest] | B2C-1198 | `tests/B2C-122.spec.ts` |
| 56 | TC-B2C122-D-010 | B2C-122 | Alta | Web Desktop | Verificar que un invitado que inicia sesión desde el prompt pasa al flujo invitado a logueado [Desktop] [Guest | B2C-1198 | `tests/B2C-122.spec.ts` |
| 57 | TC-B2C122-M-009 | B2C-122 | Alta | Web Mobile | Verificar que tras el cambio el invitado ve el prompt de login y puede seguir como invitado [Mobile] [Guest] | B2C-1199 | `tests/B2C-122.spec.ts` |
| 58 | TC-B2C122-M-010 | B2C-122 | Alta | Web Mobile | Verificar que un invitado que inicia sesión desde el prompt pasa al flujo invitado a logueado [Mobile] [Guest] | B2C-1199 | `tests/B2C-122.spec.ts` |
| 59 | TC-B2C22-APP-013 | B2C-22 | Media | App Android/iOS | Tap en el buscador del TapBar abre la pantalla de busqueda con el campo activo | B2C-1126 | `tests-app/B2C-22.spec.ts` |
| 60 | TC-B2C59-D-004 | B2C-59 | Media | Web Desktop | Mostrar 'Patrocinado' cuando isSponsored=true (Desktop) | B2C-1142 | `tests/B2C-59.spec.ts` |
| 61 | TC-B2C59-D-007 | B2C-59 | Media | Web Desktop | Galeria: hover rota la imagen cuando N>1 (Desktop) | B2C-1241 | `tests/B2C-59.spec.ts` |
| 62 | TC-B2C59-D-015 | B2C-59 | Media | Web Desktop | Truncamiento de marca y descripcion a 60 caracteres (Desktop) | B2C-767 | `tests/B2C-59.spec.ts` |
| 63 | TC-B2C59-D-022 | B2C-59 | Media | Web Desktop | Sin truncamiento cuando el texto esta dentro del limite de 60 caracteres (Desktop) | B2C-769 | `tests/B2C-59.spec.ts` |
| 64 | TC-B2C59-M-004 | B2C-59 | Media | Web Mobile | Mostrar 'Patrocinado' cuando isSponsored=true (Mobile) | B2C-1142 | `tests/B2C-59.spec.ts` |
| 65 | TC-B2C59-M-007 | B2C-59 | Media | Web Mobile | Galeria: scroll horizontal cuando N>1 (Mobile) | B2C-1242 | `tests/B2C-59.spec.ts` |
| 66 | TC-B2C59-M-015 | B2C-59 | Media | Web Mobile | Truncamiento de marca y descripcion a 40 caracteres (Mobile) | B2C-768 | `tests/B2C-59.spec.ts` |
| 67 | TC-64-D-003 | B2C-64 | Media | Web Desktop |  | B2C-1245 | `tests/B2C-64.spec.ts` |
| 68 | TC-65-D-009 | B2C-65 | Media | Web Desktop | Texto de cucarda >20 caracteres se trunca con '...' en Desktop | B2C-1243 | `tests/B2C-65.spec.ts` |
| 69 | TC-65-M-009 | B2C-65 | Media | Web Mobile | Texto de cucarda >15 caracteres se trunca con '...' en Mobile | B2C-1244 | `tests/B2C-65.spec.ts` |
| 70 | TC-B2C71-APP-016 | B2C-71 | Media | App Android/iOS | Verificar que la X cierra el panel y mantiene los filtros seleccionados [App] [Guest] | B2C-1299 | `tests-app/B2C-71.spec.ts` |
| 71 | TC-B2C85-D-008 | B2C-85 | Media | Web Desktop | Error al cargar los datos del atributo myUsuals muestra mensaje y boton Reintentar | B2C-1144 | `tests/B2C-85.spec.ts` |
| 72 | TC-B2C87-D-003 | B2C-87 | Media | Web Desktop | Opciones de ordenamiento nativo disponibles, en orden y de seleccion unica | B2C-1211 | `tests/B2C-87.spec.ts` |
| 73 | TC-B2C87-D-004 | B2C-87 | Media | Web Desktop | Seleccion y confirmacion del orden desde el modal de filtros en Desktop | B2C-793 | `tests/B2C-87.spec.ts` |
| 74 | TC-B2C87-D-008 | B2C-87 | Media | Web Desktop | Ordenamiento por 'Precio mas bajo' (ascendente) | B2C-794 | `tests/B2C-87.spec.ts` |
| 75 | TC-B2C87-D-009 | B2C-87 | Media | Web Desktop | Ordenamiento por 'Precio mas alto' (descendente) | B2C-794 | `tests/B2C-87.spec.ts` |
| 76 | TC-B2C87-D-016 | B2C-87 | Media | Web Desktop | El icono de filtros muestra indicador bullet cuando hay un ordenamiento distinto al default | B2C-796 | `tests/B2C-87.spec.ts` |
| 77 | TC-B2C87-M-002 | B2C-87 | Media | Web Mobile | Seleccion y confirmacion del orden desde el modal de filtros en Mobile | B2C-793 | `tests/B2C-87.spec.ts` |
| 78 | TC-B2C72-APP-012 | B2C-72 | Baja | App Android/iOS | Verificar que un usuario logueado ve el carrusel sin segmentación [App] [Logueado] | B2C-1363 | `tests-app/B2C-72-pendientes.spec.ts` |
| 79 | TC-B2C77-M-012 | B2C-77 | Baja | Web Mobile | Verificar que una tab sin label se oculta [Mobile] [Guest] | B2C-1409 | `tests/B2C-77.spec.ts` |
| 80 | TC-B2C77-M-015 | B2C-77 | Baja | Web Mobile | Verificar que el carrusel de la tab activa no supera el máximo de productos [Mobile] [Guest] | B2C-1138 | `tests/B2C-77.spec.ts` |
| 81 | TC-B2C78-D-012 | B2C-78 | Baja | Web Desktop | Error en la carga de una imagen (logo, fondo o badge) muestra estado 'imagen no disponible' | B2C-1143 | `tests/B2C-78.spec.ts` |
| 82 | TC-B2C83-D-009 | B2C-83 | Baja | Web Desktop | Error en la carga de imagen de un banner muestra estado 'imagen no disponible' | B2C-783 | `tests/B2C-83.spec.ts` |

## Anexo C. Pendiente de automatización por HU (línea base)

| Orden | ID HU | Título | Nivel | Sprint | Marca | Web con script | App con script | CP pendientes |
|---|---|---|---|---|---|---|---|---|
| 1 | B2C-89 | Add to Cart | Crítica | SP1 | Unimarc | 11 de 14 | 0 de 0 | 3 |
| 2 | B2C-26 | Setear método de entrega con Despacho a domicilio | Crítica | SP2 | Unimarc | 49 de 59 | 16 de 36 | 30 |
| 3 | B2C-37 | Visualizar el carrito de compra | Crítica | SP2 | Unimarc | 86 de 87 | 37 de 46 | 10 |
| 4 | B2C-38 | Editar y eliminar productos del carrito | Crítica | SP2 | Unimarc | 1 de 32 | 13 de 17 | 35 |
| 5 | B2C-39 | Eliminar o reemplazar ítems no disponibles en el carrito | Crítica | SP2 | Unimarc | 18 de 20 | 0 de 10 | 12 |
| 6 | B2C-41 | Agregar productos sugeridos al carrito antes de finalizar la compra | Crítica | SP2 | Unimarc | 17 de 23 | 6 de 12 | 12 |
| 7 | B2C-70 | Header full - Seteo de dirección de despacho | Crítica | SP2 | Unimarc | 12 de 18 | 0 de 0 | 6 |
| 8 | B2C-99 | Confirmar dirección con PIN en mapa | Crítica | SP2 | Unimarc | 76 de 78 | 27 de 39 | 14 |
| 9 | B2C-121 | Setear método de entrega con Retiro en tienda | Crítica | SP2 | Unimarc | 42 de 50 | 19 de 25 | 14 |
| 10 | B2C-123 | Sin cobertura de despacho | Crítica | SP2 | Unimarc | 20 de 26 | 9 de 13 | 10 |
| 11 | B2C-125 | Validación OTP para confirmar cambio de dirección o tienda | Crítica | SP2 | Unimarc | 34 de 40 | 1 de 20 | 25 |
| 12 | B2C-144 | Consultar y visualizar método, ventana disponible y costo de entrega | Crítica | SP2 | Unimarc | 56 de 90 | 4 de 43 | 73 |
| 13 | B2C-147 | Ver y seleccionar la ventana de despacho o retiro | Crítica | SP2 | Unimarc | 14 de 41 | 2 de 20 | 45 |
| 14 | B2C-148 | Cambiar la ventana de entrega | Crítica | SP2 | Unimarc | 8 de 12 | 0 de 6 | 10 |
| 15 | B2C-168 | Fusión de carrito al loguearse (guest → logueado) | Crítica | SP2 | Unimarc | 8 de 30 | 1 de 14 | 35 |
| 16 | B2C-189 | Cambiar la dirección o tienda desde Mis Envíos | Crítica | SP2 | Unimarc | 28 de 36 | 0 de 18 | 26 |
| 17 | B2C-190 | Registrar un tercero que recibe o retira el pedido | Crítica | SP2 | Unimarc | 20 de 44 | 0 de 22 | 46 |
| 18 | B2C-192 | Checkout en modo invitado | Crítica | SP3 | Unimarc | 0 de 57 | 0 de 0 | 57 |
| 19 | B2C-193 | Reintentar la carga del Checkout ante un error | Crítica | SP3 | Unimarc | 10 de 10 | 0 de 5 | 5 |
| 20 | B2C-194 | Aceptar los Términos y Condiciones en el Checkout | Crítica | SP3 | Unimarc | 0 de 26 | 0 de 13 | 39 |
| 21 | B2C-195 | Visualizar el Checkout sin medios de pago enrolados | Crítica | SP3 | Unimarc | 0 de 13 | 0 de 7 | 20 |
| 22 | B2C-196 | Visualizar el Checkout con medios de pago enrolados | Crítica | SP3 | Unimarc | 0 de 26 | 0 de 12 | 38 |
| 23 | B2C-197 | Visualizar el carrusel de productos del Checkout | Crítica | SP3 | Unimarc | 0 de 11 | 0 de 7 | 18 |
| 24 | B2C-198 | Visualizar el resumen y total de la compra | Crítica | SP3 | Unimarc | 0 de 23 | 0 de 12 | 35 |
| 25 | B2C-199 | Agregar los datos de factura a la compra | Crítica | SP3 | Unimarc | 0 de 32 | 0 de 14 | 46 |
| 26 | B2C-200 | Editar o quitar la factura de la compra | Crítica | SP3 | Unimarc | 0 de 12 | 0 de 6 | 18 |
| 27 | B2C-201 | Seleccionar la preferencia de bolsas en retiro en tienda | Crítica | SP3 | Unimarc | 0 de 16 | 0 de 8 | 24 |
| 28 | B2C-202 | Gestionar el código de descuento en el Checkout | Crítica | SP3 | Unimarc | 0 de 24 | 0 de 12 | 36 |
| 29 | B2C-203 | Pagar la compra | Crítica | SP3 | Unimarc | 0 de 18 | 0 de 9 | 27 |
| 30 | B2C-205 | Gestionar los errores al intentar pagar | Crítica | SP3 | Unimarc | 0 de 20 | 0 de 10 | 30 |
| 31 | B2C-206 | Visualizar la página de confirmación de compra | Crítica | SP3 | Unimarc | 0 de 16 | 0 de 7 | 23 |
| 32 | B2C-210 | Seleccionar el número de cuotas al pagar con una tarjeta de crédito OneClick | Crítica | SP3 | Unimarc | 0 de 12 | 0 de 6 | 18 |
| 33 | B2C-212 | Cambiar la tarjeta activa desde Mis Tarjetas | Crítica | SP3 | Unimarc | 0 de 24 | 0 de 12 | 36 |
| 34 | B2C-213 | Eliminar una tarjeta guardada | Crítica | SP3 | Unimarc | 0 de 24 | 0 de 12 | 36 |
| 35 | B2C-215 | Pagar con Unipay — validar RUT, cuotas y costo de despacho | Crítica | SP3 | Unimarc | 0 de 26 | 0 de 13 | 39 |
| 36 | B2C-216 | Autenticar el pago Unipay con OTP | Crítica | SP3 | Unimarc | 0 de 20 | 0 de 10 | 30 |
| 37 | B2C-217 | Agregar una Giftcard como medio de pago | Crítica | SP3 | Unimarc | 0 de 22 | 0 de 11 | 33 |
| 38 | B2C-218 | Cambiar o eliminar una Giftcard | Crítica | SP3 | Unimarc | 0 de 18 | 0 de 9 | 27 |
| 39 | B2C-219 | Complementar el pago de una Giftcard con tarjeta (Copago) | Crítica | SP3 | Unimarc | 0 de 26 | 0 de 13 | 39 |
| 40 | B2C-220 | Usar una Giftcard nominativa | Crítica | SP3 | Unimarc | 0 de 24 | 0 de 12 | 36 |
| 41 | B2C-221 | Gestionar productos restringidos al pagar con Giftcard de la iglesia | Crítica | SP3 | Unimarc | 0 de 18 | 0 de 9 | 27 |
| 42 | B2C-288 | Checkout — Bloqueo de medios de pago por monto mínimo en el Checkout | Crítica | SP3 | Unimarc | 0 de 19 | 0 de 0 | 19 |
| 43 | B2C-63 | Completa la promo | Alta | SP1 | Unimarc | 45 de 52 | 1 de 18 | 24 |
| 44 | B2C-69 | Header full - Accesos dinámicos | Alta | SP1 | Unimarc | 20 de 26 | 0 de 0 | 6 |
| 45 | B2C-74 | Combina la promo | Alta | SP1 | Unimarc | 51 de 55 | 0 de 29 | 33 |
| 46 | B2C-104 | SRP — Configurar comportamiento de buscador y página de resultados | Alta | SP1 | Unimarc | 6 de 6 | 0 de 4 | 4 |
| 47 | B2C-18 | SRP - Página de resultado de búsqueda | Alta | SP2 | Unimarc | 39 de 71 | 18 de 34 | 48 |
| 48 | B2C-29 | Home - APP y Web (Mobile y Desktop) | Alta | SP2 | Unimarc | 20 de 35 | 15 de 17 | 17 |
| 49 | B2C-31 | PDP — Página de detalle del producto | Alta | SP2 | Unimarc | 55 de 60 | 31 de 50 | 24 |
| 50 | B2C-35 | Product List Page (PLP) — N2 y N3 | Alta | SP2 | Unimarc | 56 de 67 | 26 de 35 | 20 |
| 51 | B2C-36 | Product List Page (PLP) - N1 | Alta | SP2 | Unimarc | 23 de 25 | 0 de 15 | 17 |
| 52 | B2C-44 | Shelves de cart y mecánicas de promociones | Alta | SP2 | Unimarc | 32 de 34 | 16 de 17 | 3 |
| 53 | B2C-50 | Mensaje dinámico de avance de promoción "Combina y Completa" en shelf del carrito y minicarro | Alta | SP2 | Unimarc | 2 de 26 | 3 de 12 | 33 |
| 54 | B2C-51 | Visualización de mecánicas de promociones en la PDP | Alta | SP2 | Unimarc | 23 de 23 | 7 de 16 | 9 |
| 55 | B2C-62 | Precio y promociones | Alta | SP2 | Unimarc | 46 de 50 | 17 de 22 | 9 |
| 56 | B2C-100 | SRP — Comportamiento de buscador | Alta | SP2 | Unimarc | 52 de 54 | 14 de 29 | 17 |
| 57 | B2C-101 | SRP — Buscador avanzado con tolerancia a errores | Alta | SP2 | Unimarc | 0 de 0 | 0 de 9 | 9 |
| 58 | B2C-122 | Modal "No se te escapen" | Alta | SP2 | Unimarc | 20 de 26 | 8 de 13 | 11 |
| 59 | B2C-124 | Transición de modo invitado a logueado en flujo Store Locator | Alta | SP2 | Unimarc | 8 de 18 | 4 de 9 | 15 |
| 60 | B2C-126 | Productos no disponibles al cambiar dirección o tienda | Alta | SP2 | Unimarc | 20 de 26 | 3 de 12 | 15 |
| 61 | B2C-127 | Sin horarios disponibles (Sin SLAs) — Advertencia y continuación | Alta | SP2 | Unimarc | 14 de 26 | 5 de 12 | 19 |
| 62 | B2C-138 | Store Locator sin dirección seteada | Alta | SP2 | Unimarc | 17 de 21 | 9 de 12 | 7 |
| 63 | B2C-6 | PDP — Carrusel de productos "similares" y "recomendados" (Einstein Recommendations) | Media | SP1 | Unimarc | 1 de 22 | 0 de 0 | 21 |
| 64 | B2C-19 | Footer Full | Media | SP1 | Unimarc | 18 de 24 | 0 de 0 | 6 |
| 65 | B2C-20 | Footer Simplificado | Media | SP1 | Unimarc | 4 de 7 | 0 de 0 | 3 |
| 66 | B2C-21 | Menú de categorías - Mobile web / APP | Media | SP1 | Unimarc | 18 de 18 | 17 de 19 | 2 |
| 67 | B2C-22 | TapBar (APP) | Media | SP1 | Unimarc | 0 de 0 | 20 de 25 | 5 |
| 68 | B2C-23 | NavBar (APP) | Media | SP1 | Unimarc | 0 de 0 | 6 de 27 | 21 |
| 69 | B2C-24 | Header Sticky | Media | SP1 | Unimarc | 3 de 7 | 0 de 0 | 4 |
| 70 | B2C-25 | Header simplificado | Media | SP1 | Unimarc | 3 de 5 | 0 de 0 | 2 |
| 71 | B2C-30 | Home - Consentimiento y gestión de cookies | Media | SP1 | Unimarc | 13 de 19 | 0 de 0 | 6 |
| 72 | B2C-55 | Carrusel My Usuals (Productos frecuentes) | Media | SP1 | Unimarc | 16 de 23 | 6 de 11 | 12 |
| 73 | B2C-64 | Shelf simplificada (Modal) | Media | SP1 | Unimarc | 44 de 54 | 0 de 23 | 33 |
| 74 | B2C-65 | Configuración admin de cucardas (label) | Media | SP1 | Unimarc | 30 de 32 | 11 de 14 | 5 |
| 75 | B2C-67 | Splash (APP) | Media | SP1 | Unimarc | 0 de 0 | 3 de 6 | 3 |
| 76 | B2C-73 | Menú de categorías - Desktop | Media | SP1 | Unimarc | 22 de 24 | 0 de 0 | 2 |
| 77 | B2C-87 | Ordenamiento en PLP N2, N3, SRP y Colecciones | Media | SP1 | Unimarc | 47 de 59 | 16 de 28 | 24 |
| 78 | B2C-97 | Filtro Precio | Media | SP1 | Unimarc | 16 de 16 | 0 de 8 | 8 |
| 79 | B2C-40 | Modal "Ver Similares" para productos no disponibles | Media | SP2 | Unimarc | 34 de 34 | 0 de 17 | 17 |
| 80 | B2C-45 | Gestionar comentarios al picker desde el carro | Media | SP2 | Unimarc | 22 de 28 | 2 de 14 | 18 |
| 81 | B2C-46 | Mostrar modal "Están de Vuelta" al detectar restock en el carrito | Media | SP2 | Unimarc | 4 de 12 | 1 de 4 | 11 |
| 82 | B2C-47 | Reincorporar productos al carrito desde "Están de vuelta" | Media | SP2 | Unimarc | 0 de 32 | 0 de 16 | 48 |
| 83 | B2C-59 | Shelf de Navegación - Estructura | Media | SP2 | Unimarc | 43 de 44 | 20 de 20 | 1 |
| 84 | B2C-61 | Reglas de Navegación | Media | SP2 | Unimarc | 22 de 50 | 9 de 25 | 44 |
| 85 | B2C-71 | Filtros en PLP, SRP y Colecciones | Media | SP2 | Unimarc | 38 de 43 | 19 de 22 | 8 |
| 86 | B2C-95 | Filtro Ofertas | Media | SP2 | Unimarc | 17 de 18 | 5 de 8 | 4 |
| 87 | B2C-96 | Filtro Estilos de alimentación (Ok to Shop) | Media | SP2 | Unimarc | 12 de 14 | 0 de 7 | 9 |
| 88 | B2C-98 | Filtro Marca, tipo de envase y formato | Media | SP2 | Unimarc | 33 de 43 | 0 de 21 | 31 |
| 89 | B2C-105 | SRP — Configurar sinónimos | Media | SP2 | Unimarc | 0 de 10 | 0 de 5 | 15 |
| 90 | B2C-149 | Seleccionar una ventana de despacho express | Media | SP2 | Unimarc | 0 de 14 | 0 de 7 | 21 |
| 91 | B2C-81 | Layout Módulo Bomba con Banners | Baja | SP1 | Unimarc | 24 de 25 | 0 de 25 | 26 |
| 92 | B2C-52 | Alvi — Floating Cart | Baja | SP2 | Alvi | 0 de 0 | 0 de 23 | 23 |
| 93 | B2C-72 | Layout Carrusel + imagen circular con título slider (Nativo) | Baja | SP2 | Unimarc | 6 de 15 | 7 de 19 | 21 |
| 94 | B2C-75 | Layout Carrusel de productos — Variantes T1 / T2 / T3 | Baja | SP2 | Unimarc | 20 de 27 | 9 de 16 | 14 |
| 95 | B2C-77 | Layout Carrusel de productos con Tabs (T4) | Baja | SP2 | Unimarc | 19 de 29 | 0 de 16 | 26 |
| 96 | B2C-78 | Layout Módulo Bomba — Variantes T5 / T6 | Baja | SP2 | Unimarc | 25 de 25 | 0 de 14 | 14 |
| 97 | B2C-79 | Layout Banner Carousel — Variantes T1 / T2 / T4 | Baja | SP2 | Unimarc | 25 de 25 | 0 de 18 | 18 |
| 98 | B2C-80 | Layout Carrusel de Banners — Banner Promo lateral + Slider de banners | Baja | SP2 | Unimarc | 18 de 18 | 0 de 15 | 15 |
| 99 | B2C-82 | Layout Slider de Banners con Título - Variante T7 | Baja | SP2 | Unimarc | 7 de 14 | 0 de 13 | 20 |
| 100 | B2C-83 | Layout Collage de Banners — Variantes T1 / T2 / T4 / T5 | Baja | SP2 | Unimarc | 4 de 26 | 0 de 17 | 39 |
| 101 | B2C-171 | Alvi — NavBar APP | Baja | SP2 | Alvi | 0 de 0 | 0 de 26 | 26 |
| 102 | B2C-172 | Alvi — TapBar APP | Baja | SP2 | Alvi | 0 de 0 | 0 de 25 | 25 |
| 103 | B2C-173 | Alvi — Header Web: Look&Feel | Baja | SP2 | Alvi | 0 de 65 | 0 de 0 | 65 |
| 104 | B2C-174 | Alvi — Footer Web: Look&Feel | Baja | SP2 | Alvi | 0 de 30 | 0 de 0 | 30 |
| 105 | B2C-175 | Alvi — Navegación de categorías: Look&Feel | Baja | SP2 | Alvi | 0 de 38 | 0 de 6 | 44 |
| 106 | B2C-176 | Alvi — Home Web y APP: Look&Feel | Baja | SP2 | Alvi | 0 de 51 | 0 de 16 | 67 |
| 107 | B2C-178 | Alvi — PDP: Look&Feel | Baja | SP2 | Alvi | 0 de 82 | 0 de 62 | 144 |
| 108 | B2C-179 | Alvi — PLP: Look&Feel | Baja | SP2 | Alvi | 0 de 199 | 0 de 77 | 276 |
| 109 | B2C-180 | Alvi — SRP / Buscador: Look&Feel | Baja | SP2 | Alvi | 0 de 237 | 0 de 76 | 313 |
| 110 | B2C-191 | Popular Categories Layout + imagen circular con título slider (Nativo) | Baja | SP2 | Unimarc | 3 de 12 | 0 de 11 | 20 |
