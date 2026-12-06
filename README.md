# Suite QA — Playwright + mobilewright

Proyecto de automatización generado por el plugin **qa-executor**. La web corre con Playwright (`tests/`); los TC de app nativa (`-APP-`), con mobilewright (`tests-app/`): Android en el emulador o equipo local, e iOS en el simulador de una Mac con Xcode (p. ej. MacinCloud), donde se clona y se corre la suite. Los Test Cases y la data de prueba **no viven aquí**: viven en Excel, en el workspace QA que apunta `QA_WORKSPACE_DIR` del `.env`. Este repositorio guarda el código que ejecuta esos casos.

El flujo completo —leer la planilla, explorar, generar los specs, correr, escribir el veredicto de vuelta, actualizar el reporte de evidencia de la HU (`evidencias/<HU> Evidencias.md`) y abrir los bugs en Jira— lo conduce la skill. Aquí solo está lo que la skill produce y lo que hace falta para correrlo a mano.

## Puesta en marcha

Si estás leyendo esto en un clon nuevo (requiere **Node ≥ 22.18**: mobilewright pide ≥ 22.12 y `app:explorar` ejecuta `.ts` sin transpilar):

```bash
npm install                       # Playwright + mobilewright + los tres motores (via postinstall)
pip install openpyxl python-docx  # los scripts de la skill (python-docx, para pasar el reporte a Word)
cp .env.example .env              # y completar QA_WORKSPACE_DIR
```

`tests/data.json` no se commitea (lleva credenciales). Lo regenera la skill desde el Excel de data en cada corrida; `tests/data_ejemplo.json` es la plantilla versionada con las mismas claves.

## Configuración (`.env`)

| Variable | Qué hace |
|---|---|
| `QA_WORKSPACE_DIR` | Carpeta con los Excel de Test Cases y de data, y donde se deja el Word de evidencia cuando se pide |
| `HEADED` | `true` (por defecto) corre con el navegador visible; `false` para CI |
| `DESKTOP_BROWSER` / `MOBILE_BROWSER` | Motor por form-factor: `chromium`, `firefox`, `webkit`. `MOBILE_BROWSER` no admite firefox |
| `IOS_DEVICE_NAME` / `IOS_OS_VERSION` / `ANDROID_DEVICE_NAME` / `ANDROID_OS_VERSION` | Filtro opcional de dispositivo (regex de modelo; `17`, `26.0` o `>=17 <19`) |
| `APP_ANIMACIONES` | `off` apaga las animaciones del sistema en el dispositivo (vacío = no se tocan) |
| `APP_YA_INSTALADA` (por comando) | `1` no reinstala el build antes de cada caso ni al explorar (`npm run app:explorar`): usa la app ya instalada en el dispositivo |

El **ambiente no está aquí**: `BASE_URL` es data de la suite y sale del Excel vía `tests/data.json`. Definirlo en dos sitios los desincroniza en silencio y la suite termina certificando el ambiente equivocado.

## Estructura

```
tests/
├── pages/          Page Objects — la única capa que conoce selectores
│   └── BasePage.ts     (del molde del plugin)
├── support/        (del molde del plugin) fixtures, carga de data, viewports, capturas de evidencia
├── data.json       data resuelta — generada, NO se commitea
├── data_ejemplo.json  plantilla versionada con las mismas claves
└── <SUITE>.spec.ts un archivo por suite: un describe, un test() por CP-ID
tests-app/          TC de app nativa (mobilewright)
├── pages/          Screen Objects — la única capa que conoce locators de la app
│   └── BaseScreen.ts   (del molde del plugin)
├── support/        (del molde del plugin) config por plataforma, fixtures, evidencia, explorar.ts
└── <SUITE>.spec.ts un test() por CP-ID y plataforma, con sufijo (iOS) / (Android)
mobilewright.config.ts      Android (emulador o equipo local por ADB)
mobilewright.ios.config.ts  iOS (simulador de una Mac con Xcode; se corre en la Mac)
evidencias/         reporte de evidencia por HU — local, NO se commitea
├── <HU> Evidencias.md   uno por HU; cada corrida lo actualiza (no se edita a mano)
└── <HU> Evidencias/     las capturas que el .md referencia
.qa/
├── knowledge/      lo aprendido de cada flujo, para no re-explorar cada corrida
└── scaffold-version.json   qué versión del molde del plugin se depositó aquí
```

Los archivos marcados *(del molde del plugin)* los deposita el bootstrap. Se pueden adaptar —el `check` del plugin detecta que los editaste y los respeta—, pero si el plugin publica una versión nueva del mismo archivo tendrás que fusionar a mano.

## Ejecución manual

```bash
npx playwright test                                    # todo
npx playwright test tests/<SUITE>.spec.ts              # una suite
npx playwright test tests/<SUITE>.spec.ts -g TC-XXX-D-001  # un TC, por CP-ID
npx playwright test --project=mobile                   # un form-factor
npx playwright test --workers=1                        # secuencial, para mirar
HEADED=false npx playwright test                       # headless puntual
npx playwright test --ui                               # modo UI interactivo
```

Casos con **OTP por correo** (etiqueta `@otp`): el caso pide el código en el login y lo anuncia en la terminal, con el correo y el comando para responder. Buscas el código en ese buzón y lo dejas en el archivo que indica, antes de que venzan los 3 min:

```bash
npx playwright test --grep @otp --workers=1             # un pedido por vez
# ┌─ OTP pedido · TC-B2C62-D-017 (desktop)
# │  Correo: qa+…@…  ·  enviado después de las 14:02:10
# │  Escribe el código de 6 dígitos en .qa/otp/codigos/<id>.txt, por ejemplo:
# │    echo 123456 > ".qa/otp/codigos/<id>.txt"
echo 482913 > ".qa/otp/codigos/<id>.txt"                # en otra terminal, con el código del correo
npx playwright test --grep-invert @otp                  # o todo lo que no pide OTP
```

`OTP_TIMEOUT_MS` cambia la espera. Las sondas de diagnóstico (`tests/zz-*.spec.ts`, `*-sonda.spec.ts`) no corren: los configs las ignoran.

App nativa, una plataforma por comando (nunca encadenadas con `&&`: un TC rechazado en una dejaría a la otra sin correr):

```bash
npx mobilewright test                                         # Android
npx mobilewright test -c mobilewright.ios.config.ts           # iOS, en la Mac (simulador)
npx mobilewright test --grep TC-XXX-APP-001                   # un TC (no hay -g)
npx mobilewright-cli snapshot                                 # explorar: árbol con refs eN
npx mobilewright-cli tap e12                                  #   tocar por ref (solo para explorar)
npm run app:explorar -- ios login <guion.ts>                  # recorrer un flujo largo con un guion
npm run app:doctor                                            # diagnóstico del SDK / emulador
```

Ver resultados:

```bash
npx playwright show-report
npx playwright show-trace test-results/<carpeta>/trace.zip
```

Apuntar a otro ambiente en una corrida puntual, sin tocar el Excel:

```bash
BASE_URL=https://otro-ambiente.example.com npx playwright test
```

La variable de entorno gana sobre `tests/data.json`. Es un escape deliberado; la verdad del workspace sigue siendo la planilla.

## Problemas frecuentes

**`No hay ambiente: falta tests/data.json`**
No se ha generado el archivo de data y tampoco pasaste `BASE_URL` inline. Que la corrida se detenga es intencional: un ambiente ausente mandaría la suite entera a otro sitio, con los TC fallando por un motivo inventado.

**`La suite <SUITE> no tiene {BASE_URL}`**
El archivo se generó, pero el Excel de data no trae ese token (o está en TBD). Cárgalo en la planilla y vuelve a correr el `read`.

**Un TC falla y la captura muestra una pantalla que no es tu aplicación**
Casi siempre `BASE_URL` apunta a otro ambiente. `test-results/<carpeta>/error-context.md` trae la URL real a la que llegó el navegador, más fiable que deducirla de la captura.

**`No pude leer: ...xlsx (abierto en Excel o bloqueado por otro proceso)`**
Ciérralo. No es un TC bloqueado, y no se trabaja sobre una copia para esquivarlo: esperas *tu* archivo actualizado.

**El dashboard de `RESULTADOS` no cuenta lo que se escribió**
El literal del estado no coincide con el de la fórmula, casi siempre por una tilde. No arregles la fórmula: escribe el estado con el literal que `allowed_states` devuelve.

**`Chromium distribution 'chrome' is not found`**
En `playwright-cli`, `--browser=chrome` significa el Chrome de Google instalado, no el motor Chromium. Pasa el mismo nombre que usa `.env` (`chromium`) sin traducirlo.

**`Browser "chrome-for-testing" is not installed`**
`playwright-cli` usa binarios propios: `npx playwright-cli install-browser chrome-for-testing`.

**`iOS corre en el simulador de iOS, que solo existe en macOS con Xcode`**
El config de iOS se niega a arrancar fuera de una Mac a propósito. Clona la suite en la Mac (p. ej. MacinCloud), arranca un simulador (`xcrun simctl boot "<nombre>"`) y corre ahí.

**`device allocation timed out after …ms (use.allocationTimeout)`**
No hay un dispositivo disponible que cumpla el filtro: emulador o simulador apagado, o un `*_DEVICE_NAME`/`*_OS_VERSION` que nada cumple. `npx mobilewright devices` lista lo que se ve. Es un impedimento de ambiente, no un defecto de la app.

**`failed to dump UI … no XML content found in uiautomator dump`**
Android no pudo leer el árbol de la pantalla porque algo animaba (un splash, un carrusel). Es de ambiente y suele resolverlo el reintento; si se repite, `APP_ANIMACIONES=off` en `.env`.

**El caso de Android pasa pero no hay video**
Con `DEBUG=mw:*` se ve `adb: error: cannot create …mp4: Not a directory`: la ruta supera los 260 caracteres que admite `adb` en Windows. Mueve el proyecto a una ruta más corta (≤ 110 caracteres).

**`ENOENT … .apk` al arrancar cada caso de Android**
El build de `{ANDROID_APP_BUILD}` no está en la ruta indicada. Si la app correcta ya está instalada en el dispositivo, corre con `APP_YA_INSTALADA=1`.

**`Playwright Test did not expect test.describe() to be called here` después de subir mobilewright**
Quedaron dos versiones de Playwright: alinea `@playwright/test` con la que fija `@mobilewright/test` (`npm ls playwright-core` debe mostrar una sola).

**Un TC no corre y no aparece en ningún project**
Perdió el sufijo `(Desktop)` / `(Mobile)` —o `(iOS)` / `(Android)` en la app— del título. Sin él no matchea el `grep` de ningún project. El enrutado es por `test()`, no por archivo: en el archivo de una suite conviven casos de los dos projects.

**Tras el primer TC rojo, los demás quedan en `did not run`**
El describe tiene `mode: 'serial'`. En serial el primer fallo salta a los siguientes, y un TC que no corrió no tiene veredicto que escribir en la planilla. Quítalo: por defecto cada `test()` corre con su propio contexto y un fallo no arrastra a los demás.

**Un locator no encuentra un elemento que se ve en pantalla**
Dos causas habituales:
- **Tildes.** La planilla escribe `"Ingresa aqui"` y la UI real es `"Ingresa aquí"`. Usa regex tolerante (`/ingresa aqu[ií]/i`), no el literal del Excel.
- **`aria-hidden`.** Los iconos suelen ser `<svg aria-hidden="true">`: no están en el árbol de accesibilidad y ningún `getByRole` los alcanza. Para verificarlos hace falta un locator de DOM (`boton.locator('svg')`).

**Un TC pasa pero validó el componente equivocado**
Si dos componentes comparten `role` —dos modales son ambos `dialog`—, un `getByRole('dialog')` pelado da por bueno cualquiera. Filtra por contenido propio: `.filter({ hasText: /…/ })`.
