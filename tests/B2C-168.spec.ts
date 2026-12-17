import * as fs from 'fs';
import * as path from 'path';
import { Browser, Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { LoadedTestData } from './support/testData';
import { DESKTOP, MOBILE } from './support/viewports';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { PDPPage } from './pages/PDPPage';
import { CarroPage } from './pages/CarroPage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { LoginModal } from './pages/LoginModal';
import { esperarOtp, marcaOtp } from './support/otp';
import { exigir } from './support/precondicion';
import { pasoBM } from './support/pasoBM';
import { AgotarseModal } from './pages/AgotarseModal';
import { CarroSecciones } from './pages/CarroSecciones';

/**
 * B2C-168 — Fusión del carro invitado con el carro guardado de la cuenta al iniciar sesión.
 *
 * Cada caso arma su precondición en dos contextos:
 *  1. **El carro guardado de {USER_AUTH_001}**, con la sesión de la cuenta guardada en
 *     `.qa/auth/b148-user.json` (otro contexto del navegador): se vacía y se cargan los productos
 *     del TC. Equivale a "iniciar sesión, armar el carro y cerrar sesión", sin gastar un OTP.
 *  2. **La sesión de invitado** es la `page` del caso, un contexto limpio. Como invitado "Agregar"
 *     exige un método de entrega (abre "Elige tu método de entrega"), así que solo se arma un carro
 *     de invitado con productos cuando la fila declara la dirección (D/M-007).
 * Después el invitado inicia sesión con correo + OTP desde "Ingresa aquí" y el caso mira el carro.
 *
 * Quedan sin `test()`, por data (ver la Observación de cada fila; re-verificado 2026-10-15):
 *  - 001 y 002: {SKU_VALID_001} × 1 queda bajo el mínimo de $20.000 y el carro no ofrece botón de login.
 *  - 003, 006, 009 y 015: {SKU_UNITARIO} está "Pronto disponible" para {DIRECCION_DESPACHO_001}.
 *  - 010 y 011: {SKU_NO_DISPONIBLE} tiene stock en {TIENDA_SIN_STOCK}.
 *  - 013: {APP_BUILD} no es un build. 014: el registro pide nombre, RUT y teléfono no declarados.
 *  - M-015: el header del carro en Mobile no ofrece "Ingresa" (re-verificado 2026-12-17).
 */

const SESION = path.resolve('.qa/auth/b148-user.json');

function correo(testData: LoadedTestData): string {
  return token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
}

/** Login por correo + OTP en `page`. Responde también el "Autenticación requerida" que puede seguirle. */
async function iniciarSesionConOtp(page: Page, testData: LoadedTestData): Promise<void> {
  const login = new LoginModal(page);
  const desde = marcaOtp();
  await login.pedirCodigo(correo(testData));
  const codigo = await esperarOtp(correo(testData), desde, { digitos: 6 });
  const desde2 = marcaOtp();
  await login.escribirCodigo(codigo);
  await login.disparador.first().waitFor({ state: 'hidden', timeout: 45000 });
  // Tras el login pueden aparecer, en cualquier orden, la oferta de passkey y el "Autenticación
  // requerida" (otro OTP). En Mobile/webkit el segundo llega después de la oferta y la tapa: se
  // atienden los dos durante una ventana, el OTP antes que la oferta.
  const otp = page.getByRole('dialog').filter({ hasText: /autenticaci[óo]n requerida/i });
  const ahoraNo = login.ofertaPasskey.getByRole('button', { name: /^ahora no$/i });
  let otpRespondido = false;
  const fin = Date.now() + 25000;
  while (Date.now() < fin) {
    if (!otpRespondido && (await otp.isVisible().catch(() => false))) {
      await login.escribirCodigo(await esperarOtp(correo(testData), desde2, { digitos: 6 }));
      await otp.waitFor({ state: 'hidden', timeout: 30000 });
      otpRespondido = true;
      continue;
    }
    if (await ahoraNo.isVisible().catch(() => false)) {
      await ahoraNo.click({ timeout: 5000 }).catch(() => {});
    }
    await page.waitForTimeout(500);
  }
  await login.descartarPasskey();
}

/**
 * Deja el carro guardado de la cuenta con exactamente `items` ([token del SKU, unidades]). Devuelve
 * el nombre con que el carro muestra cada SKU.
 */
async function prepararCarroGuardado(
  browser: Browser,
  testData: LoadedTestData,
  items: [string, number][],
  antes?: (page: Page) => Promise<void>,
): Promise<Record<string, string>> {
  const ctx = await browser.newContext(fs.existsSync(SESION) ? { storageState: SESION } : {});
  const page = await ctx.newPage();
  const nombres: Record<string, string> = {};
  try {
    const home = await new PaginaHabilitada(page).goto();
    await home.cookies.aceptarSiAparece();
    const conSesion = await home.header.saludo.waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false);
    if (!conSesion) {
      await iniciarSesionConOtp(page, testData);
      await ctx.storageState({ path: SESION });
    }
    if (antes) await antes(page);
    await (await new CarroPage(page).goto()).vaciar();
    for (const [tk, n] of items) {
      const pdp = await new PDPPage(page).abrir(token(testData, tk)!);
      nombres[tk] = await pdp.nombreParaElCarro();
      await pdp.fijarCantidad(n);
    }
    const carro = await new CarroPage(page).goto();
    if (items.length) {
      await expect(carro.botonesEliminar.first()).toBeVisible({ timeout: 30000 });
      for (const [tk, n] of items) {
        await expect(carro.cantidadDe(nombres[tk]), `carro guardado: ${tk}`).toHaveText(`${n} un.`, { timeout: 15000 });
      }
      expect((await carro.productos()).length, 'carro guardado sin productos de más').toBe(items.length);
    } else {
      await expect(carro.carroVacio).toBeVisible({ timeout: 30000 });
    }
  } finally {
    await ctx.close();
  }
  return nombres;
}

// --- 010 / 011: productos no disponibles en {TIENDA_SIN_STOCK} -------------------------------------
// QA-B2C35-01 ({SKU_NO_DISPONIBLE}) tiene stock en la tienda de Calle Uno 23 (smu-inv-uni-581) y ningún
// registro en Los Leones (smu-inv-uni-333): ahí es "Pronto disponible". Para que el INVITADO lo tenga en el
// carro estando en Los Leones (010) se crea el registro con 50, se agrega y se baja a 0 (pasoBM, el agente
// lo hace en Business Manager); al final se borra el registro.
const LISTA_SIN_STOCK = process.env.QA_INV_TIENDA_SIN_STOCK ?? 'smu-inv-uni-333';

/** Retiro en `tienda` desde el header; atiende el aviso de agotarse y, logueado, el OTP. */
async function cambiarTienda(page: Page, testData: LoadedTestData, tienda: string, logueado: boolean): Promise<void> {
  const corto = tienda.replace(/^unimarc\s+/i, '');
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(2000);
  if (new RegExp(corto, 'i').test(await home.header.storeLocator.innerText().catch(() => ''))) return;
  await home.header.storeLocator.click();
  // En Mobile el primer clic a veces no abre el modal (header todavía hidratando, 2026-12-17): se reintenta.
  const abierto = await page.locator('[role="dialog"]').filter({ hasText: /elige tu m[ée]todo de entrega/i }).locator('visible=true').first()
    .waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false);
  if (!abierto) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await home.header.storeLocator.waitFor({ state: 'visible', timeout: 30000 });
    await page.waitForTimeout(3000);
    await home.header.storeLocator.click();
  }
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.tabRetiroEnTienda.click();
  await modal.campoBuscarTienda.fill(corto);
  await modal.root.getByText(new RegExp(`^(unimarc\\s+)?${corto}$`, 'i')).first().click();
  const desde = marcaOtp();
  await modal.root.getByRole('button', { name: /^confirmar tienda$/i }).click();
  const agotarse = new AgotarseModal(page);
  if (await agotarse.root.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)) await agotarse.botonSi.click();
  if (logueado && (await modal.modalOtp.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false))) {
    await new LoginModal(page).escribirCodigo(await esperarOtp(correo(testData), desde, { digitos: 6 }));
    await modal.modalOtp.waitFor({ state: 'hidden', timeout: 30000 });
  }
  if (!logueado) {
    const aviso = page.locator('[role="dialog"]').filter({ hasText: /hola, ingresa aqu/i }).locator('visible=true').first();
    if (await aviso.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)) await aviso.getByRole('button', { name: /^cerrar$/i }).click();
  }
  await page.waitForTimeout(3000);
}

/** Despacho a la dirección guardada que contiene `calle` (logueado), desde el header. */
async function despachoGuardado(page: Page, testData: LoadedTestData, calle: string): Promise<void> {
  const home = await new PaginaHabilitada(page).goto();
  await home.header.storeLocator.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(2000);
  if ((await home.header.storeLocator.innerText().catch(() => '')).toLowerCase().includes(calle.toLowerCase())) return;
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.tabDespachoDomicilio.click();
  const desde = marcaOtp();
  await modal.root.getByRole('button').filter({ hasText: calle }).first().click();
  const agotarse = new AgotarseModal(page);
  if (await agotarse.root.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)) await agotarse.botonSi.click();
  if (await modal.modalOtp.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
    await new LoginModal(page).escribirCodigo(await esperarOtp(correo(testData), desde, { digitos: 6 }));
    await modal.modalOtp.waitFor({ state: 'hidden', timeout: 30000 });
  }
  await page.waitForTimeout(3000);
}

/** Espera a que la PDP muestre (o deje de mostrar) "Pronto disponible" tras un cambio de BM. */
async function esperarStockEnPDP(page: Page, sku: string, sinStock: boolean, minutos = 10): Promise<void> {
  const limite = Date.now() + minutos * 60_000;
  test.info().setTimeout(test.info().timeout + minutos * 60_000);
  for (;;) {
    const pdp = await new PDPPage(page).abrir(sku);
    const pronto = await pdp.prontoDisponible.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false);
    if (pronto === sinStock) return;
    if (Date.now() > limite) throw new Error(`PRECONDICION_NO_DISPONIBLE: la PDP de ${sku} no quedó ${sinStock ? 'sin' : 'con'} stock en ${minutos} min`);
    await page.waitForTimeout(10000);
  }
}

const seccionNoDisponibles = (p: Page) => p.getByText(/^productos no disponibles$/i).locator('visible=true').first();
const botonReemplazar = (p: Page) => p.getByRole('button', { name: /^reemplazar$/i }).locator('visible=true').first();
/** Nombres de los ítems disponibles del carro (los que tienen "Sumar <nombre>"). */
async function disponiblesEnCarro(page: Page): Promise<string[]> {
  return page.locator('button[aria-label^="Sumar "]').evaluateAll((bs) => [...new Set(bs.map((b) => b.getAttribute('aria-label')!.slice(6)))]);
}

/** Abre el carro (cerrando "Están de vuelta") hasta que muestre "Productos no disponibles" (máx. 5 min). */
async function carroConNoDisponibles(page: Page): Promise<CarroPage> {
  const carro = new CarroPage(page);
  const inicio = Date.now();
  for (;;) {
    await page.goto('/cart', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await new CarroSecciones(page).cerrarEstanDeVueltaSiEsta();
    await carro.waitUntilReady();
    if (await seccionNoDisponibles(page).waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) return carro;
    if (Date.now() - inicio > 5 * 60_000) return carro;
    await page.waitForTimeout(10000);
  }
}

/** Fija como invitado la dirección `direccion` ("Calle, Comuna") desde el Store Locator del header. */
async function fijarDireccionInvitado(page: Page, direccion: string): Promise<PaginaHabilitada> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.campoBusqueda.fill(direccion);
  const [calle, comuna] = direccion.split(',').map((s) => s.trim());
  await modal.sugerencias.filter({ hasText: calle }).filter({ hasText: comuna ?? '' }).first().click();
  // Desde 2026-12-17 la sugerencia lleva directo a "Detalles de la dirección" (sin "Continuar con detalles").
  const continuar = page.getByRole('button', { name: /continuar con detalles de la direcci[óo]n/i });
  const agregar = page.getByRole('button', { name: /^agregar direcci[óo]n$/i });
  await continuar.or(agregar).first().waitFor({ state: 'visible', timeout: 30000 });
  if (await continuar.isVisible().catch(() => false)) await continuar.click();
  await agregar.click();
  await home.header.storeLocator.filter({ hasText: calle }).waitFor({ state: 'visible', timeout: 30000 });
  return home;
}

test.describe('B2C-168 — Fusión de carros al iniciar sesión', () => {
  test.describe.configure({ timeout: 300000 });

  for (const [ff, vp, sufijo, L] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'D'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'M'],
  ] as const) {
    test.describe(ff, () => {
      test.use(vp);

      test(`TC-B2C168-${L}-004 · Un carro invitado vacío no altera el carro guardado del logueado [Guest] (${sufijo})`, { tag: '@otp' }, async ({ page, browser, testData }) => {
        const cp = `TC-B2C168-${L}-004`;
        const nombres = await prepararCarroGuardado(browser, testData, [['SKU_NOMBRE_CORTO', 2], ['SKU_CROSS_SELLING', 1]]);

        const invitado = await new CarroPage(page).goto();
        await expect(invitado.carroVacio, 'carro de invitado vacío').toBeVisible({ timeout: 30000 });
        await invitado.capturarEvidencia(cp, 0, 'carro de invitado vacío');

        const home = await new PaginaHabilitada(page).goto();
        await iniciarSesionConOtp(page, testData);
        await expect(home.header.saludo).toBeVisible({ timeout: 30000 });
        await home.capturarEvidencia(cp, 2, 'sesión iniciada');

        const carro = await new CarroPage(page).goto();
        await expect(carro.botonesEliminar.first()).toBeVisible({ timeout: 30000 });
        await carro.capturarEvidencia(cp, 4, 'carro tras la fusión');
        await expect(carro.cantidadDe(nombres.SKU_NOMBRE_CORTO), '{SKU_NOMBRE_CORTO} × 2').toHaveText('2 un.');
        await expect(carro.cantidadDe(nombres.SKU_CROSS_SELLING), '{SKU_CROSS_SELLING} × 1').toHaveText('1 un.');
        expect((await carro.productos()).sort(), 'solo los productos del carro guardado').toEqual(
          [nombres.SKU_NOMBRE_CORTO, nombres.SKU_CROSS_SELLING].sort(),
        );
        await carro.capturarEvidencia(cp);
      });

      test(`TC-B2C168-${L}-005 · Con ambos carros vacíos se muestra el estado de carro vacío [Guest] (${sufijo})`, { tag: '@otp' }, async ({ page, browser, testData }) => {
        const cp = `TC-B2C168-${L}-005`;
        await prepararCarroGuardado(browser, testData, []);

        const invitado = await new CarroPage(page).goto();
        await expect(invitado.carroVacio, 'carro de invitado vacío').toBeVisible({ timeout: 30000 });
        await invitado.capturarEvidencia(cp, 0, 'carro de invitado vacío');

        const home = await new PaginaHabilitada(page).goto();
        await iniciarSesionConOtp(page, testData);
        await expect(home.header.saludo).toBeVisible({ timeout: 30000 });
        await home.capturarEvidencia(cp, 2, 'sesión iniciada');

        const carro = await new CarroPage(page).goto();
        await expect(carro.carroVacio, 'estado de carro vacío').toBeVisible({ timeout: 30000 });
        await expect(carro.botonesEliminar).toHaveCount(0);
        await carro.capturarEvidencia(cp);
      });

      test(`TC-B2C168-${L}-007 · Tras la fusión se reconsulta la ventana horaria de la tienda del invitado [Guest] (${sufijo})`, { tag: '@otp' }, async ({ page, browser, testData }) => {
        const cp = `TC-B2C168-${L}-007`;
        const direccion = token(testData, 'DIRECCION_DESPACHO_001')!;
        const calle = direccion.split(',')[0].trim();
        await prepararCarroGuardado(browser, testData, [['SKU_NOMBRE_CORTO', 1]]);

        const home = await fijarDireccionInvitado(page, direccion);
        const pdp = await new PDPPage(page).abrir(token(testData, 'SKU_VALID_001')!);
        await pdp.fijarCantidad(1);
        await new PaginaHabilitada(page).goto();
        await expect(home.header.storeLocator).toContainText(/desde:/i, { timeout: 30000 });
        const antes = await home.header.textoStoreLocator();
        const ventanaInvitado = antes.match(/desde:\s*[^$]+?hrs\.?/i)?.[0];
        expect(ventanaInvitado, 'ventana del invitado en el Store Locator').toBeTruthy();
        await home.capturarEvidencia(cp, 0, 'Store Locator del invitado', { elemento: home.header.storeLocator });

        await iniciarSesionConOtp(page, testData);
        await expect(home.header.saludo).toBeVisible({ timeout: 30000 });
        await home.capturarEvidencia(cp, 2, 'sesión iniciada');

        await expect(home.header.storeLocator, 'dirección de la sesión de invitado').toContainText(calle, { timeout: 30000 });
        await expect(home.header.storeLocator, 'próxima ventana vigente').toContainText(/desde:\s*\S+ \d{2}\/\d{2}, \d{2}:\d{2} hrs/i);
        const despues = await home.header.textoStoreLocator();
        expect(despues.match(/desde:\s*[^$]+?hrs\.?/i)?.[0], 'misma ventana que la del invitado').toBe(ventanaInvitado);
        await home.capturarEvidencia(cp, 3, 'Store Locator tras la fusión', { elemento: home.header.storeLocator });
        await home.capturarEvidencia(cp);
      });

      test(`TC-B2C168-${L}-008 · Un producto duplicado queda con la cantidad del carro invitado [Guest] (${sufijo})`, { tag: '@otp' }, async ({ page, browser, testData }) => {
        const cp = `TC-B2C168-${L}-008`;
        const nombres = await prepararCarroGuardado(browser, testData, [['SKU_VALID_001', 5]]);

        await fijarDireccionInvitado(page, token(testData, 'DIRECCION_DESPACHO_001')!);
        const pdp = await new PDPPage(page).abrir(token(testData, 'SKU_VALID_001')!);
        await pdp.fijarCantidad(2);
        const invitado = await new CarroPage(page).goto();
        await expect(invitado.cantidadDe(nombres.SKU_VALID_001), 'carro invitado: {SKU_VALID_001} × 2').toHaveText('2 un.', { timeout: 30000 });
        await invitado.capturarEvidencia(cp, 0, 'carro de invitado con {SKU_VALID_001} × 2');

        const home = await new PaginaHabilitada(page).goto();
        await iniciarSesionConOtp(page, testData);
        await expect(home.header.saludo).toBeVisible({ timeout: 30000 });
        await home.capturarEvidencia(cp, 1, 'sesión iniciada');

        const carro = await new CarroPage(page).goto();
        await expect(carro.botonesEliminar.first()).toBeVisible({ timeout: 30000 });
        await carro.capturarEvidencia(cp, 4, 'carro tras la fusión');
        await expect(carro.cantidadDe(nombres.SKU_VALID_001), '{SKU_VALID_001} con la cantidad del invitado (2, no 5 ni 7)').toHaveText('2 un.');
        expect(await carro.productos(), 'solo {SKU_VALID_001}').toEqual([nombres.SKU_VALID_001]);
        await carro.capturarEvidencia(cp);
      });

      test(`TC-B2C168-${L}-012 · Tras la fusión se recalculan precios, promociones y subtotal con Unipay [Guest] (${sufijo})`, { tag: '@otp' }, async ({ page, browser, testData }) => {
        const cp = `TC-B2C168-${L}-012`;
        const guardado = await prepararCarroGuardado(browser, testData, [['SKU_VALID_001', 2]]);

        // Invitado: {SKU_PROM_NxM} × 1 y {SKU_UNIPAY_001} × 1 con {DIRECCION_DESPACHO_001}.
        await fijarDireccionInvitado(page, token(testData, 'DIRECCION_DESPACHO_001')!);
        const nombres: Record<string, string> = { ...guardado };
        for (const k of ['SKU_PROM_NxM', 'SKU_UNIPAY_001']) {
          const pdp = await new PDPPage(page).abrir(token(testData, k)!);
          if (k === 'SKU_UNIPAY_001') {
            // Sin c_unipayPrice no hay "Subtotal con Unipay" que verificar (2026-12-17: 661945 solo trae
            // la etiqueta "Promoción % Unipay"; el ambiente vacía ese atributo solo).
            const conUnipay = await page.getByText(/unipay\s*\$[\d.]+/i).locator('visible=true').first()
              .waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
            exigir(conUnipay, `{SKU_UNIPAY_001} (${token(testData, k)}) no tiene precio Unipay vigente (c_unipayPrice vacío): la ficha muestra un solo precio`);
          }
          nombres[k] = await pdp.nombreParaElCarro();
          await pdp.fijarCantidad(1);
        }
        const invitado = await new CarroPage(page).goto();
        await expect(invitado.botonesEliminar.first()).toBeVisible({ timeout: 30000 });
        await invitado.capturarEvidencia(cp, 0, 'carro de invitado con NxM y Unipay');

        // Pasos 1–2: login y fusión.
        const home = await new PaginaHabilitada(page).goto();
        await iniciarSesionConOtp(page, testData);
        await expect(new LoginModal(page).disparador.first(), 'sesión iniciada (sin "Ingresa aquí")').toBeHidden({ timeout: 30000 });
        await home.capturarEvidencia(cp, 2, 'sesión iniciada');

        // Pasos 3–5: el carro fusionado y sus totales.
        const carro = await new CarroPage(page).goto();
        await expect(carro.botonesEliminar.first()).toBeVisible({ timeout: 30000 });
        await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
        const cantidades: Record<string, number> = { SKU_VALID_001: 2, SKU_PROM_NxM: 1, SKU_UNIPAY_001: 1 };
        for (const [k, n] of Object.entries(cantidades)) {
          await expect(carro.cantidadDe(nombres[k]), `${k} × ${n} en el carro fusionado`).toHaveText(`${n} un.`, { timeout: 15000 });
        }
        expect((await carro.productos()).length, 'los tres productos fusionados').toBe(3);
        await carro.capturarEvidencia(cp, 4, 'carro fusionado');

        const shelf = (k: string) =>
          page.locator('main div')
            .filter({ has: page.getByRole('button', { name: `Eliminar ${nombres[k]}`, exact: true }) })
            .filter({ hasText: /\d+\s*un/i })
            .filter({ hasText: /\$[\d.]+/ })
            .last();
        const pesosDe = (s: string) => Number(s.replace(/[^\d]/g, ''));
        let subtotal = 0;
        let subtotalUnipay = 0;
        for (const [k, n] of Object.entries(cantidades)) {
          const texto = (await shelf(k).innerText()).replace(/\s+/g, ' ');
          // "$X c/u" y, si tiene precio Unipay, debajo el tag Unipay "$Y c/u" (B2C-44): el segundo es el Unipay.
          const porUnidad = [...texto.matchAll(/\$([\d.]+) c\/u/g)].map((m) => m[1]);
          const precio = pesosDe(porUnidad[0]);
          const unipay = porUnidad[1];
          subtotal += n * precio;
          subtotalUnipay += n * (unipay ? pesosDe(unipay) : precio);
          test.info().annotations.push({ type: k, description: `${n} × $${precio}${unipay ? ` (Unipay $${unipay})` : ''}` });
        }
        // Promoción vigente de cada producto: el NxM incompleto muestra su mensaje y el Unipay su precio.
        await expect(shelf('SKU_PROM_NxM').getByText(/te faltan \d+ para la promo|\d+ por \d+/i).first(), 'promoción NxM vigente en el shelf').toBeVisible();
        await carro.capturarEvidencia(cp, 5, 'shelf de {SKU_PROM_NxM}', { elemento: shelf('SKU_PROM_NxM') });
        // El tag Unipay es un ícono (sin texto) + "$Y c/u": se reconoce por el segundo precio por unidad.
        await expect.poll(async () => [...(await shelf('SKU_UNIPAY_001').innerText()).matchAll(/\$[\d.]+ c\/u/g)].length,
          { message: 'precio regular y precio Unipay en el shelf', timeout: 10000 }).toBe(2);
        await carro.capturarEvidencia(cp, 5, 'shelf de {SKU_UNIPAY_001}', { elemento: shelf('SKU_UNIPAY_001') });

        const tarjeta = ((await page.locator('main').last().innerText()) ?? '').replace(/\s+/g, ' ');
        const totalLeido = pesosDe(tarjeta.match(/subtotal \$[\d.]+/i)![0]);
        const unipayLeido = pesosDe(tarjeta.match(/subtotal con unipay \$[\d.]+/i)?.[0] ?? '0');
        await carro.capturarEvidencia(cp);
        expect(totalLeido, 'Subtotal = suma de los productos fusionados').toBe(subtotal);
        expect(unipayLeido, '"Subtotal con Unipay" sobre todos los productos fusionados').toBe(subtotalUnipay);
      });

      test(`TC-B2C168-${L}-010 · Un producto del carro invitado sin stock se agrega marcado como no disponible [Guest] (${sufijo})`, { tag: ['@otp', '@bm'] }, async ({ page, browser, testData }) => {
        const cp = `TC-B2C168-${L}-010`;
        const tienda = token(testData, 'TIENDA_SIN_STOCK')!;
        const nd = token(testData, 'SKU_NO_DISPONIBLE')!;
        await prepararCarroGuardado(browser, testData, []);

        // Invitado en {TIENDA_SIN_STOCK} con {SKU_VALID_001} × 1 y {SKU_NO_DISPONIBLE} × 1: el ND se agrega
        // con stock (registro creado en BM) y después su stock baja a 0.
        await new PaginaHabilitada(page).goto();
        await cambiarTienda(page, testData, tienda, false);
        await pasoBM({ lista: LISTA_SIN_STOCK, sku: nd, accion: 'crear:50' });
        try {
          await esperarStockEnPDP(page, nd, false);
          const nombres: Record<string, string> = {};
          for (const k of ['SKU_VALID_001', 'SKU_NO_DISPONIBLE']) {
            const pdp = await new PDPPage(page).abrir(token(testData, k)!);
            nombres[k] = await pdp.nombreParaElCarro();
            // Recién repuesto el stock, el primer "Agregar" a veces no hidrata el stepper (M-010, 2026-12-17).
            await pdp.fijarCantidad(1).catch(async () => {
              const otra = await new PDPPage(page).abrir(token(testData, k)!);
              await page.waitForTimeout(3000);
              await otra.fijarCantidad(1);
            });
          }
          await pasoBM({ lista: LISTA_SIN_STOCK, sku: nd, accion: '0', captura: `test-results/evidence/${cp}-p00-bm-stock-0.png` });
          await esperarStockEnPDP(page, nd, true);
          const invitado = await new CarroPage(page).goto().catch(async () => { await new CarroSecciones(page).cerrarEstanDeVueltaSiEsta(); return new CarroPage(page); });
          await invitado.capturarEvidencia(cp, 0, 'carro de invitado en la tienda sin stock');

          // Pasos 1–2: login y fusión.
          const home = await new PaginaHabilitada(page).goto();
          await iniciarSesionConOtp(page, testData);
          await expect(new LoginModal(page).disparador.first(), 'sesión iniciada').toBeHidden({ timeout: 30000 });
          await home.capturarEvidencia(cp, 2, 'sesión iniciada');

          // Pasos 3–4: el carro fusionado.
          const carro = await carroConNoDisponibles(page);
          await carro.capturarEvidencia(cp, 4, 'carro fusionado');
          await expect(seccionNoDisponibles(page), 'sección «Productos no disponibles»').toBeVisible();
          const disponibles = await disponiblesEnCarro(page);
          expect(disponibles, '{SKU_VALID_001} en disponibles').toContain(nombres.SKU_VALID_001);
          expect(disponibles, '{SKU_NO_DISPONIBLE} no está entre los disponibles').not.toContain(nombres.SKU_NO_DISPONIBLE);
          await expect(page.getByText(nombres.SKU_NO_DISPONIBLE, { exact: true }).locator('visible=true').first(), '{SKU_NO_DISPONIBLE} en el carro').toBeVisible();
          await expect(botonReemplazar(page), 'el no disponible ofrece «Reemplazar»').toBeVisible();
          await carro.capturarEvidencia(cp);
        } finally {
          await pasoBM({ lista: LISTA_SIN_STOCK, sku: nd, accion: 'borrar' }).catch(() => {});
        }
      });

      test(`TC-B2C168-${L}-011 · Un producto del carro logueado sin stock permanece como no disponible [Guest] (${sufijo})`, { tag: '@otp' }, async ({ page, browser, testData }) => {
        const cp = `TC-B2C168-${L}-011`;
        const tienda = token(testData, 'TIENDA_SIN_STOCK')!;
        const nd = token(testData, 'SKU_NO_DISPONIBLE')!;
        // Carro guardado: {SKU_NOMBRE_CORTO} × 1 y {SKU_NO_DISPONIBLE} × 1, armado con despacho a Calle Uno 23
        // (allí el ND tiene stock).
        const calle = token(testData, 'DIRECCION_DESPACHO_001')!.split(',')[0].trim();
        const nombres = await prepararCarroGuardado(browser, testData, [['SKU_NOMBRE_CORTO', 1], ['SKU_NO_DISPONIBLE', 1]],
          (p) => despachoGuardado(p, testData, calle));

        // Invitado en {TIENDA_SIN_STOCK}, donde el ND no tiene stock, con {SKU_VALID_001} × 1.
        await new PaginaHabilitada(page).goto();
        await cambiarTienda(page, testData, tienda, false);
        await esperarStockEnPDP(page, nd, true, 2);
        const pdp = await new PDPPage(page).abrir(token(testData, 'SKU_VALID_001')!);
        nombres.SKU_VALID_001 = await pdp.nombreParaElCarro();
        await pdp.fijarCantidad(1);
        const invitado = await new CarroPage(page).goto();
        await invitado.capturarEvidencia(cp, 0, 'carro de invitado en la tienda sin stock');

        // Pasos 1–2: login y fusión.
        const home = await new PaginaHabilitada(page).goto();
        await iniciarSesionConOtp(page, testData);
        await expect(new LoginModal(page).disparador.first(), 'sesión iniciada').toBeHidden({ timeout: 30000 });
        await home.capturarEvidencia(cp, 2, 'sesión iniciada');

        // Pasos 3–4.
        const carro = await carroConNoDisponibles(page);
        await carro.capturarEvidencia(cp, 4, 'carro fusionado');
        await expect(seccionNoDisponibles(page), 'sección «Productos no disponibles»').toBeVisible();
        const disponibles = await disponiblesEnCarro(page);
        expect(disponibles, '{SKU_NOMBRE_CORTO} y {SKU_VALID_001} disponibles').toEqual(expect.arrayContaining([nombres.SKU_NOMBRE_CORTO, nombres.SKU_VALID_001]));
        expect(disponibles, '{SKU_NO_DISPONIBLE} no está entre los disponibles').not.toContain(nombres.SKU_NO_DISPONIBLE);
        await expect(page.getByText(nombres.SKU_NO_DISPONIBLE, { exact: true }).locator('visible=true').first(), '{SKU_NO_DISPONIBLE} sigue en el carro').toBeVisible();
        await carro.capturarEvidencia(cp);
      });
    });
  }
});
