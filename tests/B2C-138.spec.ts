import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { LoadedTestData } from './support/testData';
import { LoginModal } from './pages/LoginModal';
import { esperarOtp, marcaOtp } from './support/otp';
import { DESKTOP, MOBILE } from './support/viewports';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { PDPPage } from './pages/PDPPage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';

/**
 * B2C-138 — Store Locator sin método de entrega: el header y el modal "Elige tu método de entrega".
 *
 * Corren como invitado los TC cuya precondición acepta "invitado o con sesión activa" (el `read`
 * los marca `cuenta_no_declarada`, pero la rama invitado no usa cuenta). Quedan sin `test()`:
 * Los logueados (D/M-002, D/M-005 y el paso 4 de M-003) usan {COMPRADOR_SIN_DIRECCION_USER}, por correo
 * + OTP; la sesión queda en `.qa/auth/b138-sin-direccion.json` para no pedir un OTP por caso.
 * - D/M-010 y 011 (declarados 2026-12-17): con {COMPRADOR_SIN_DIRECCION_USER} logueado, el drawer pide el
 *   customer ({STORE_LOCATOR_CUSTOMER_API_ENDPOINT}) al abrirse; ese GET con 500 es el error de carga.
 */

/** El Store Locator del header en estado "sin método": ícono, texto y V (como B2C-70). */
async function sinMetodoEn(pagina: PaginaHabilitada | PDPPage, nombre: string, cp: string, paso: number): Promise<void> {
  const header = pagina.header;
  await expect(header.storeLocator, `Store Locator visible en ${nombre}`).toBeVisible();
  await pagina.capturarEvidencia(cp, paso, `Store Locator en ${nombre}`, { elemento: header.barraDelSitio });
  const c = await header.composicionDelStoreLocator();
  expect(c.texto, `texto en ${nombre}`).toMatch(/^elige una forma de entrega$/i);
  expect(c.iconos.filter((i) => i.dx < c.textoDx).length, `ícono a la izquierda en ${nombre}`).toBeGreaterThan(0);
  const v = c.iconos[c.iconos.length - 1];
  expect(v.dx, `chevron a la derecha en ${nombre}`).toBeGreaterThan(c.textoDx);
  expect(v.puntos).toHaveLength(3);
  expect(v.puntos[1].y, `chevron hacia abajo en ${nombre}`).toBeGreaterThan(v.puntos[0].y);
  expect(v.puntos[1].y).toBeGreaterThan(v.puntos[2].y);
}

/** Abre el Home y el modal desde el Store Locator. */
async function abrirModal(page: Page): Promise<{ home: PaginaHabilitada; modal: MetodoEntregaModal }> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  return { home, modal };
}

/** El header sigue sin método y la sesión no guardó ninguna forma de entrega. */
async function headerSinCambios(page: Page, home: PaginaHabilitada): Promise<void> {
  expect(await home.header.direccionDelStoreLocator()).toMatch(/^elige una forma de entrega$/i);
  // Tras recargar, el estado del invitado sigue siendo "sin método": nada quedó configurado.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await home.waitUntilReady();
  await expect(home.header.storeLocator).toContainText(/elige una forma de entrega/i, { timeout: 30000 });
}

/** Sesión de {COMPRADOR_SIN_DIRECCION_USER}. No se commitea. */
const SESION = path.resolve('.qa/auth/b138-sin-direccion.json');

/**
 * Inicia sesión con {COMPRADOR_SIN_DIRECCION_USER}: reusa la sesión guardada y, si no sirve, entra
 * por correo + OTP desde "Ingresa aquí" (atendiendo la oferta de passkey y un posible segundo OTP).
 */
async function iniciarSesion(page: Page, testData: LoadedTestData): Promise<PaginaHabilitada> {
  const correo = token(testData, 'COMPRADOR_SIN_DIRECCION_USER')!.trim();
  if (fs.existsSync(SESION)) {
    await page.context().addCookies(JSON.parse(fs.readFileSync(SESION, 'utf-8')).cookies ?? []);
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  // En Mobile el header logueado a veces muestra solo el avatar (iniciales), sin "Hola,".
  await home.header.saludo.or(login.disparador).first().waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  const conSesion =
    (await home.header.saludo.isVisible().catch(() => false)) || !(await login.disparador.isVisible().catch(() => false));
  if (!conSesion) {
    const desde = marcaOtp();
    await login.pedirCodigo(correo);
    const codigo = await esperarOtp(correo, desde, { digitos: 6 });
    const desde2 = marcaOtp();
    await login.escribirCodigo(codigo);
    await login.disparador.first().waitFor({ state: 'hidden', timeout: 45000 });
    const otp = page.getByRole('dialog').filter({ hasText: /autenticaci[óo]n requerida/i });
    const ahoraNo = login.ofertaPasskey.getByRole('button', { name: /^ahora no$/i });
    let otpRespondido = false;
    const fin = Date.now() + 20000;
    while (Date.now() < fin) {
      if (!otpRespondido && (await otp.isVisible().catch(() => false))) {
        await login.escribirCodigo(await esperarOtp(correo, desde2, { digitos: 6 }));
        await otp.waitFor({ state: 'hidden', timeout: 30000 });
        otpRespondido = true;
        continue;
      }
      if (await ahoraNo.isVisible().catch(() => false)) await ahoraNo.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(500);
    }
  }
  await login.descartarPasskey();
  await expect(login.disparador.first(), 'sesión iniciada (sin «Ingresa aquí»)').toBeHidden({ timeout: 30000 });
  fs.mkdirSync(path.dirname(SESION), { recursive: true });
  await page.context().storageState({ path: SESION });
  return home;
}

function rel(url: string): string {
  const u = new URL(url);
  return (u.pathname + u.search).replace(/^\//, '');
}

const ROJO = 'rgb(218, 41, 28)';

test.describe('B2C-138 — Store Locator sin método de entrega', () => {
  for (const [ff, vp, sufijo, L] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'D'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'M'],
  ] as const) {
    test.describe(ff, () => {
      test.use(vp);

      test(`TC-B2C138-${L}-001 · Header muestra «Elige una forma de entrega» + ícono ∨ sin método seleccionado [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C138-${L}-001`;
        const home = await new PaginaHabilitada(page).goto();
        await home.cookies.aceptarSiAparece();
        await sinMetodoEn(home, 'Home', cp, 2);

        const plp = await new PaginaHabilitada(page, rel(token(testData, 'PLP_URL')!), 'PLP').goto();
        await sinMetodoEn(plp, 'PLP', cp, 3);

        const pdp = await new PDPPage(page).abrir(token(testData, 'SKU_VALID_001')!);
        await sinMetodoEn(pdp, 'PDP', cp, 4);
        await pdp.capturarEvidencia(cp);
      });

      test(`TC-B2C138-${L}-002 · Header muestra «Elige una forma de entrega» + ícono ∨ sin método seleccionado [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = `TC-B2C138-${L}-002`;
        const home = await iniciarSesion(page, testData);
        await sinMetodoEn(home, 'Home', cp, 2);

        const plp = await new PaginaHabilitada(page, rel(token(testData, 'PLP_URL')!), 'PLP').goto();
        await sinMetodoEn(plp, 'PLP', cp, 3);

        const pdp = await new PDPPage(page).abrir(token(testData, 'SKU_VALID_001')!);
        await sinMetodoEn(pdp, 'PDP', cp, 4);
        await pdp.capturarEvidencia(cp);
      });

      test(`TC-B2C138-${L}-005 · Estructura del modal para logueado: tabs, imagen y «sin direcciones guardadas» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = `TC-B2C138-${L}-005`;
        const home = await iniciarSesion(page, testData);
        await home.capturarEvidencia(cp, 1, 'sesión iniciada sin método de entrega', { elemento: home.header.barraDelSitio });
        await home.header.storeLocator.click();
        const modal = await new MetodoEntregaModal(page).esperarAbierto();
        await modal.capturarModal(cp, 2, 'modal abierto');

        const despacho = await modal.estiloTab(modal.tabDespachoDomicilio);
        const retiro = await modal.estiloTab(modal.tabRetiroEnTienda);
        expect(despacho.activa, '«Despacho a domicilio» activa por defecto').toBe(true);
        expect(despacho.icono, 'ícono de Despacho en rojo').toBe(ROJO);
        expect(retiro.activa, '«Retiro en tienda» inactiva').toBe(false);
        expect(retiro.icono, 'Retiro en gris (no rojo)').not.toBe(ROJO);
        expect(retiro.icono, 'ícono de Retiro presente').not.toBeNull();
        expect(despacho.icono, 'ícono de Despacho presente').not.toBeNull();
        await modal.capturarModal(cp, 4, 'pestañas Despacho (activa) y Retiro (inactiva)', modal.tabDespachoDomicilio.locator('..'));

        await expect(modal.imagenContenido, 'imagen en el área de contenido').toBeVisible();
        await expect(modal.mensajeSinDirecciones).toBeVisible();
        await expect(modal.textoAyuda, 'texto de ayuda').toBeVisible();
        await modal.capturarModal(cp);
      });

      if (L === 'M') {
        test(`TC-B2C138-M-003 · Tap en el Store Locator abre el modal «Elige tu método de entrega» con botón X (Mobile)`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = 'TC-B2C138-M-003';
          // Pasos 1-3 como invitado.
          const { home, modal } = await abrirModal(page);
          await expect(modal.encabezado).toBeVisible();
          await expect(modal.botonCerrar, 'botón X (invitado)').toBeVisible();
          await expect(modal.botonCerrar).toBeEnabled();
          await modal.capturarModal(cp, 2, 'invitado: modal «Elige tu método de entrega» con X', page);
          await modal.cerrarConX();
          await expect(modal.root, 'modal cerrado').toBeHidden();

          // Paso 4: lo mismo con un usuario logueado sin dirección.
          await iniciarSesion(page, testData);
          await sinMetodoEn(home, 'Home', cp, 4);
          await home.header.storeLocator.click();
          const modal2 = await new MetodoEntregaModal(page).esperarAbierto();
          await expect(modal2.encabezado).toBeVisible();
          await expect(modal2.botonCerrar, 'botón X (logueado)').toBeVisible();
          await expect(modal2.botonCerrar).toBeEnabled();
          await modal2.capturarModal(cp, 4, 'logueado sin dirección: modal con X', page);
          await modal2.capturarModal(cp, undefined, undefined, page);
        });
      }

      if (L === 'D') {
        test(`TC-B2C138-D-003 · Clic en el Store Locator abre el modal «Elige tu método de entrega» con botón X (Desktop)`, async ({ page }) => {
          const cp = 'TC-B2C138-D-003';
          const home = await new PaginaHabilitada(page).goto();
          await home.cookies.aceptarSiAparece();
          await home.capturarEvidencia(cp, 1, 'header sin método de entrega', { elemento: home.header.barraDelSitio });
          await home.header.storeLocator.click();
          const modal = await new MetodoEntregaModal(page).esperarAbierto();
          await expect(modal.encabezado).toBeVisible();
          await modal.capturarModal(cp, 2, 'modal «Elige tu método de entrega» abierto');
          await expect(modal.botonCerrar, 'botón X').toBeVisible();
          await expect(modal.botonCerrar).toBeEnabled();
          await modal.capturarModal(cp, undefined, undefined, page);
        });
      }

      test(`TC-B2C138-${L}-004 · Estructura del modal para invitado: tabs, imagen y «sin direcciones guardadas» [Guest] (${sufijo})`, async ({ page }) => {
        const cp = `TC-B2C138-${L}-004`;
        const { modal } = await abrirModal(page);
        await modal.capturarModal(cp, 1, 'modal abierto');

        const despacho = await modal.estiloTab(modal.tabDespachoDomicilio);
        const retiro = await modal.estiloTab(modal.tabRetiroEnTienda);
        expect(despacho.activa, '«Despacho a domicilio» activa por defecto').toBe(true);
        expect(despacho.icono, 'ícono de Despacho en rojo').toBe(ROJO);
        expect(retiro.activa, '«Retiro en tienda» inactiva').toBe(false);
        expect(retiro.icono, 'Retiro en gris (no rojo)').not.toBe(ROJO);
        expect(retiro.icono, 'ícono de Retiro presente').not.toBeNull();
        expect(despacho.icono, 'ícono de Despacho presente').not.toBeNull();
        await modal.capturarModal(cp, 4, 'pestañas Despacho (activa) y Retiro (inactiva)', modal.tabDespachoDomicilio.locator('..'));

        await expect(modal.imagenContenido, 'imagen en el área de contenido').toBeVisible();
        await expect(modal.mensajeSinDirecciones).toBeVisible();
        await expect(modal.textoAyuda, 'texto de ayuda').toBeVisible();
        await modal.capturarModal(cp);
      });

      test(`TC-B2C138-${L}-006 · Buscador o «Activar ubicación actual» inicia el flujo B2C-26 (Despacho) (${sufijo})`, async ({ page }) => {
        const cp = `TC-B2C138-${L}-006`;
        const { modal } = await abrirModal(page);

        await modal.campoBusqueda.click();
        await expect(modal.campoBusqueda, 'buscador de dirección enfocado y editable').toBeFocused();
        await expect(modal.campoBusqueda).toBeEditable();
        await modal.capturarModal(cp, 1, 'buscador de dirección activo');

        // Sin permiso de geolocalización concedido: lo que se verifica es que el clic dispara la
        // obtención de la ubicación ("Buscando tu ubicación…"), que es la entrada al flujo B2C-26.
        await modal.observarCarga();
        await modal.tocarUbicacionActual();
        await expect
          .poll(async () => (await modal.cargaObservada()).texto, { message: '«Buscando tu ubicación…» tras el clic', timeout: 15000 })
          .toBe(true);
        await modal.capturarModal(cp, 3, 'flujo de ubicación iniciado', page);
        await modal.capturarModal(cp, undefined, undefined, page);
      });

      test(`TC-B2C138-${L}-007 · «Retiro en tienda» activa la pestaña e inicia el flujo B2C-121 (${sufijo})`, async ({ page }) => {
        const cp = `TC-B2C138-${L}-007`;
        const { modal } = await abrirModal(page);
        await modal.capturarModal(cp, 1, 'Despacho a domicilio activo');
        await modal.tabRetiroEnTienda.click();

        await expect.poll(async () => (await modal.estiloTab(modal.tabRetiroEnTienda)).activa, { message: 'Retiro activa' }).toBe(true);
        const retiro = await modal.estiloTab(modal.tabRetiroEnTienda);
        const despacho = await modal.estiloTab(modal.tabDespachoDomicilio);
        expect(retiro.icono, 'ícono de Retiro en rojo').toBe(ROJO);
        expect(despacho.activa, 'Despacho inactiva').toBe(false);
        expect(despacho.icono, 'Despacho en gris (no rojo)').not.toBe(ROJO);
        await modal.capturarModal(cp, 3, 'Retiro en tienda activo');

        await expect(modal.tituloSeleccionTienda, 'entrada del flujo B2C-121').toBeVisible();
        await expect(modal.campoBuscarTienda).toBeVisible();
        await modal.capturarModal(cp);
      });

      test(`TC-B2C138-${L}-008 · Cerrar el modal con el botón X deja el header en estado inicial (${sufijo})`, async ({ page }) => {
        const cp = `TC-B2C138-${L}-008`;
        const { home, modal } = await abrirModal(page);
        await modal.capturarModal(cp, 1, 'modal abierto sin selección');
        await modal.cerrarConX();
        await expect(modal.root, 'modal cerrado').toBeHidden();
        await sinMetodoEn(home, 'Home', cp, 3);
        await headerSinCambios(page, home);
        await home.capturarEvidencia(cp);
      });

      test(`TC-B2C138-${L}-009 · ${L === 'D' ? 'Clic fuera del modal lo cierra' : 'Swipe hacia abajo o tap fuera del modal lo cierra'} sin configurar método (${sufijo})`, async ({ page }) => {
        const cp = `TC-B2C138-${L}-009`;
        let { home, modal } = await abrirModal(page);
        await modal.capturarModal(cp, 1, 'modal abierto sin selección', page);

        if (L === 'M') {
          // Paso 1-2 — swipe down.
          await modal.swipeAbajo();
          await page.waitForTimeout(1500);
          await modal.capturarModal(cp, 2, 'tras el swipe hacia abajo', page);
          await expect(modal.root, 'el swipe hacia abajo cierra el modal').toBeHidden({ timeout: 5000 });
          await sinMetodoEn(home, 'Home', cp, 3);
          ({ home, modal } = await abrirModal(page));
        }

        const punto = await modal.clicFuera();
        const caja = await modal.root.boundingBox();
        expect(
          punto,
          `hay un área fuera del modal donde hacer ${L === 'D' ? 'clic' : 'tap'} (el modal mide ${Math.round(caja?.width ?? 0)}x${Math.round(caja?.height ?? 0)})`,
        ).not.toBeNull();
        await expect(modal.root, 'el clic fuera cierra el modal').toBeHidden({ timeout: 5000 });
        await sinMetodoEn(home, 'Home', cp, L === 'D' ? 3 : 6);
        await headerSinCambios(page, home);
        await home.capturarEvidencia(cp);
      });

      // 010 / 011: con sesión, el drawer pide el customer ({STORE_LOCATOR_CUSTOMER_API_ENDPOINT}) al
      // abrirse; ese GET respondiendo 500 es el "error al cargar el modal". En WebKit el service worker
      // saltea page.route, así que se bloquea.
      test.describe('error al cargar el modal', () => {
        test.use({ serviceWorkers: 'block' });

        for (const n of ['010', '011'] as const) {
          const titulo = n === '010'
            ? 'Error al cargar el modal: pantalla de error interna con «Reintentar» y «Volver al Inicio»'
            : '«Reintentar» en la pantalla de error recarga el modal del Store Locator';
          test(`TC-B2C138-${L}-${n} · ${titulo} [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
            const cp = `TC-B2C138-${L}-${n}`;
            const ruta = token(testData, 'STORE_LOCATOR_CUSTOMER_API_ENDPOINT')!.replace(/^[A-Z]+\s+/, '').split('?')[0];
            const patron = new RegExp('^' + ruta.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{id\\}', '[^/]+') + '$');
            const esCustomer = (r: import('@playwright/test').Request) => r.method() === 'GET' && patron.test(new URL(r.url()).pathname);

            const home = await iniciarSesion(page, testData);
            await expect(home.header.storeLocator).toContainText(/elige una forma de entrega/i, { timeout: 30000 });
            await home.capturarEvidencia(cp, 0, 'header sin método de entrega');

            // Solo falla la carga del modal: la primera lectura del customer DESPUÉS del clic. Cortarlas
            // todas tumba también la página de fondo ("No logramos cargar la información mi cuenta", MC094)
            // y el header, que el TC no pide (2026-12-17).
            await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
            let fallidas = 0;
            const coincide = (u: URL) => patron.test(u.pathname);
            await page.route(coincide, (r) =>
              r.request().method() === 'GET' && fallidas === 0
                ? (fallidas++, r.fulfill({ status: 500, contentType: 'application/json', body: '{"fault":"forzado"}' }))
                : r.continue());

            // Pasos 1–3 — el modal se abre y muestra la pantalla de error.
            await home.header.storeLocator.click();
            const modal = new MetodoEntregaModal(page);
            await expect(modal.tituloError, 'pantalla de error dentro del modal').toBeVisible({ timeout: 30000 });
            expect(fallidas, 'se simuló el error al cargar el customer').toBeGreaterThan(0);
            await expect(modal.root, 'el modal sigue abierto').toBeVisible();
            await expect(modal.botonReintentar, '«Reintentar»').toBeVisible();
            await expect(modal.botonVolverAlInicio, '«Volver al Inicio»').toBeVisible();
            await modal.capturarModal(cp, 3, 'pantalla de error dentro del modal', page);

            if (n === '010') {
              // Paso 4 — el header no cambió. Paso 5 — «Volver al Inicio» lleva al Home.
              // Con el modal abierto el resto de la página queda aria-hidden: se lee el texto del header en el DOM.
              const textoHeader = await page.locator('header').first().evaluate((h) => (h as HTMLElement).innerText);
              expect(textoHeader, 'header sin cambios: «Elige una forma de entrega»').toMatch(/elige una forma de entrega/i);
              await page.unroute(coincide);
              await modal.botonVolverAlInicio.click();
              await page.waitForURL((u) => u.pathname === '/' || u.pathname === '', { timeout: 30000 });
              await expect(modal.root, 'el modal se cierra al volver al inicio').toBeHidden({ timeout: 15000 });
              await expect(home.header.storeLocator).toContainText(/elige una forma de entrega/i);
              await home.capturarEvidencia(cp, 5, 'Home tras «Volver al Inicio»');
            } else {
              // Pasos 1–3 — con el servicio restablecido, «Reintentar» vuelve a cargar el modal.
              await page.unroute(coincide);
              const recarga = page.waitForRequest(esCustomer, { timeout: 30000 });
              await modal.botonReintentar.click();
              await recarga;
              await expect(modal.tituloError, 'la pantalla de error desaparece').toBeHidden({ timeout: 30000 });
              await expect(modal.tabDespachoDomicilio, 'tab Despacho a domicilio').toBeVisible({ timeout: 30000 });
              await expect(modal.tabRetiroEnTienda, 'tab Retiro en tienda').toBeVisible();
              await expect(modal.root.getByText(/a[uú]n no tienes direcciones guardadas/i).first(), 'mensaje sin direcciones').toBeVisible();
              await modal.capturarModal(cp, 3, 'modal recargado tras «Reintentar»', page);
            }
            await home.capturarEvidencia(cp);
          });
        }
      });
    });
  }
});
