import * as fs from 'fs';
import * as path from 'path';
import { Page, chromium, devices } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { LoadedTestData } from './support/testData';
import { esperarOtp, marcaOtp } from './support/otp';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { LoginModal } from './pages/LoginModal';
import { PDPPage } from './pages/PDPPage';
import { CarroPage } from './pages/CarroPage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { capturarEvidencia } from './support/evidencia';

/**
 * B2C-38 — Controles de cantidad y eliminación en el carro.
 *
 * Solo D-014 y M-016 tienen `test()`. El resto queda sin código, y conviene que se entienda por qué:
 * - La mayoría (D-001 a D-009, M-002 a M-010, D-015, M-017) se ejecuta con sesión iniciada y su
 *   columna Test data no declara la cuenta.
 * - D/M-011 a 015: {CART_ITEM_API_ENDPOINT} en TBD.
 * - D-010, M-011 y M-012: {SKU_NO_DISPONIBLE} figura «Pronto disponible» también en el despacho
 *   activo, así que no hay cómo dejarlo en el carro antes de pasar a {TIENDA_SIN_STOCK}.
 * - M-001 (invitado): armar el carro exige una dirección que la fila no declara.
 *
 * 2026-12-13: con {USER_AUTH_001} declarado en las filas y {CART_ITEM_API_ENDPOINT} como patrón genérico,
 * el bloque «Cantidad, máximo y eliminación» cubre D-001…013/015 y M-001…015/017. Precondiciones de
 * ambiente (no las arma el spec): la cuenta en despacho a «Calle Uno 23» (inventario smu-inv-uni-581, donde
 * {SKU_STOCK_LIMITADO} tiene stock 5 y {SKU_PESABLE_STOCK_LIMITADO} 4) y, para D-010/M-011/M-012, la cuenta
 * en retiro {TIENDA_SIN_STOCK} con {SKU_NO_DISPONIBLE} ya en el carro con stock 0 (se prepara en BM).
 * La tarjeta del ítem muestra solo el precio unitario («$X c/u»): «el precio se actualiza» se mide en el subtotal.
 */

/** Sesión de {USER_AUTH_001}, compartida con B2C-190 (misma cuenta). No se commitea. */
const SESION = path.resolve('.qa/auth/b190-user.json');

function declarado(testData: LoadedTestData, nombre: string): string {
  const valor = token(testData, nombre);
  if (!valor) throw new Error(`Falta {${nombre}} en el Excel de data: el TC lo declara en su Test data`);
  return valor;
}

async function iniciarSesion(page: Page, testData: LoadedTestData): Promise<PaginaHabilitada> {
  const correo = declarado(testData, 'USER_AUTH_001').split('/')[0].trim();
  if (fs.existsSync(SESION)) {
    // La sesión de SLAS vive en localStorage además de las cookies: sin restaurarla, cada caso pide OTP.
    const g = JSON.parse(fs.readFileSync(SESION, 'utf-8'));
    await page.context().addCookies(g.cookies ?? []);
    const ls: Record<string, string> = {};
    for (const o of g.origins ?? []) for (const e of o.localStorage ?? []) ls[e.name] = e.value;
    await page.addInitScript((d) => {
      for (const [k, v] of Object.entries(d)) {
        try {
          if (localStorage.getItem(k) === null) localStorage.setItem(k, v as string);
        } catch {
          /* sin acceso */
        }
      }
    }, ls);
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  if (await login.disparador.isVisible().catch(() => false)) {
    const desde = marcaOtp();
    await login.pedirCodigo(correo);
    await login.ingresarCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
  }
  await login.descartarPasskey();
  fs.mkdirSync(path.dirname(SESION), { recursive: true });
  await page.context().storageState({ path: SESION });
  return home;
}

/** El valor en pesos de un texto "$27.390". */
function pesos(texto: string): number {
  return Number(texto.replace(/[^\d]/g, ''));
}

test.describe('B2C-38 — Cantidad y eliminación en el carro', () => {
  for (const [ff, vp, L, sufijo, cpN] of [
    ['Desktop 1440x900', DESKTOP, 'D', 'Desktop', '014'],
    // M-016 se lleva a mano (planilla): ya no se automatiza aquí.
  ] as const) {
    test.describe(ff, () => {
      test.use(vp);

      test(`TC-B2C38-${L}-${cpN} · Al quedar bajo el mínimo de compra se deshabilita «Continuar con la entrega» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        test.setTimeout(300000);
        const cp = `TC-B2C38-${L}-${cpN}`;
        const minimo = Number(declarado(testData, 'MONTO_MINIMO_COMPRA'));
        await iniciarSesion(page, testData);

        // Precondición: {SKU_VALID_001} x {UNIDADES_SOBRE_MINIMO}, subtotal sobre el mínimo.
        const pdp = await new PDPPage(page).abrir(declarado(testData, 'SKU_VALID_001'));
        const nombre = (await pdp.nombreDelProducto.innerText()).trim();
        await pdp.fijarCantidad(Number(declarado(testData, 'UNIDADES_SOBRE_MINIMO')));

        // Pasos 1–2: el carro.
        const carro = await new CarroPage(page).goto();
        await expect(carro.botonContinuarEntrega, 'con el subtotal sobre el mínimo, «Continuar con la entrega» está habilitado').toBeEnabled({ timeout: 30000 });
        expect(pesos(await carro.subtotal.innerText()), 'subtotal inicial sobre el mínimo').toBeGreaterThanOrEqual(minimo);
        await carro.capturarEvidencia(cp, 2, 'carro sobre el mínimo de compra');

        // Paso 3: "−" del ítem hasta quedar bajo el mínimo.
        const restar = page.getByRole('button', { name: new RegExp(`^restar ${nombre.split(' ')[0]}`, 'i') }).first();
        for (let i = 0; i < 15 && pesos(await carro.subtotal.innerText()) >= minimo; i++) {
          await restar.click();
          await page.waitForTimeout(2500);
        }
        const subtotal = pesos(await carro.subtotal.innerText());
        test.info().annotations.push({ type: 'subtotal final', description: String(subtotal) });
        expect(subtotal, 'el subtotal queda bajo el mínimo').toBeLessThan(minimo);

        // Paso 4 y esperado: CTA deshabilitado y mensaje de mínimo de compra sobre el subtotal.
        const cta = page.getByRole('button', { name: /continuar con la entrega|m[íi]nimo de compra/i }).first();
        await carro.capturarEvidencia(cp, 4, 'carro bajo el mínimo de compra');
        test.info().annotations.push({ type: 'CTA', description: (await cta.innerText()).replace(/\s+/g, ' ') });
        await expect.soft(cta, 'el CTA del carro queda deshabilitado').toBeDisabled();
        await expect.soft(carro.botonContinuarEntrega, '«Continuar con la entrega» se muestra deshabilitado').toBeDisabled({ timeout: 5000 });
        await expect
          .soft(page.locator('main').last().getByText(/m[íi]nimo de compra/i).filter({ hasNot: page.getByRole('button') }).first(), 'mensaje informativo de mínimo de compra')
          .toBeVisible({ timeout: 5000 });
        await carro.capturarEvidencia(cp);
      });
    });
  }
});

// ============================================================================ cantidad, máximo y eliminación

function escapar(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Nombre con que el carro rotula los botones del ítem ("Sumar <nombre>"), a partir del de la PDP. */
async function nombreEnCarro(page: Page, nombrePdp: string): Promise<string> {
  const etiquetas = await page
    .locator('main')
    .last()
    .getByRole('button', { name: /^(sumar|restar|eliminar) .+/i })
    .evaluateAll((bs) => bs.map((b) => (b.getAttribute('aria-label') ?? '').replace(/^(sumar|restar|eliminar)\s+/i, '').trim()));
  const clave = nombrePdp.toLowerCase().split(/\s+/).slice(0, 3).join(' ');
  const n = etiquetas.find((e) => e.toLowerCase().includes(clave)) ?? etiquetas.find((e) => nombrePdp.toLowerCase().includes(e.toLowerCase()));
  if (!n) throw new Error(`«${nombrePdp}» no está en el carro (ítems: ${[...new Set(etiquetas)].join(' · ')})`);
  return n;
}

/** El shelf del ítem: el contenedor más interno con su «Eliminar» y su cantidad. */
function shelf(page: Page, nombre: string) {
  return page
    .locator('main div')
    .filter({ has: page.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }) })
    .filter({ hasText: /\d+(,\d+)? (un|kg)\./ })
    .last();
}

async function cantidad(page: Page, nombre: string): Promise<number> {
  const t = (await shelf(page, nombre).getByText(/^\d+(,\d+)? (un|kg)\.$/).first().innerText({ timeout: 15000 })).trim();
  return Number(t.replace(/[^\d,]/g, '').replace(',', '.'));
}

/** El «−» con forma de tacho (1 unidad o mínimo pesable): un «Eliminar <nombre>» sin texto visible. */
function tacho(page: Page, nombre: string) {
  return page.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }).filter({ hasNotText: /eliminar/i }).first();
}

/** El ícono/enlace «Eliminar» del ítem. */
function enlaceEliminar(page: Page, nombre: string) {
  return page.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }).filter({ hasText: /^\s*eliminar\s*$/i }).first();
}

function toast(page: Page, texto: RegExp) {
  return page.getByText(texto).locator('visible=true').first();
}

/** Botón X del toast que contiene `texto`. */
function cerrarToast(page: Page, texto: RegExp) {
  // La X es el botón del ancestro más cercano al texto que tiene uno (el toast no expone role).
  return page.getByText(texto).locator('visible=true').first().locator('xpath=ancestor::*[.//button][1]').locator('button').first();
}

/** Registra si aparece un loading (spinner, skeleton o aria-busy) en el carro a partir de ahora. */
async function observarLoading(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __loadingCarro?: boolean };
    w.__loadingCarro = false;
    const hay = () =>
      !!document.querySelector('main .chakra-spinner, main [aria-busy="true"], main [class*="spinner"], main [class*="skeleton"], main [data-loading]');
    const obs = new MutationObserver(() => {
      if (hay()) {
        w.__loadingCarro = true;
        obs.disconnect();
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, attributes: true });
  });
}

async function huboLoading(page: Page): Promise<boolean> {
  return page.evaluate(() => !!(window as unknown as { __loadingCarro?: boolean }).__loadingCarro);
}

async function subtotal(carro: CarroPage): Promise<number> {
  return pesos(await carro.subtotal.innerText({ timeout: 15000 }));
}

/** Espera a que el subtotal deje de ser `antes` y lo devuelve. */
async function nuevoSubtotal(carro: CarroPage, antes: number): Promise<number> {
  await expect.poll(() => subtotal(carro), { timeout: 30000, message: 'el resumen de precios se recalcula' }).not.toBe(antes);
  return subtotal(carro);
}

type Item = { sku: string; unidades?: number; peso?: RegExp };

/** Deja el carro con exactamente `items` y lo abre. Devuelve el carro y el nombre de cada SKU en el carro. */
async function armarCarro(page: Page, items: Item[]): Promise<{ carro: CarroPage; nombres: Record<string, string> }> {
  let carro = await new CarroPage(page).goto();
  await expect(carro.carroVacio.or(carro.totalUnidades)).toBeVisible({ timeout: 30000 });
  if (!(await carro.carroVacio.isVisible())) await carro.vaciar();
  const pdpNombres: Record<string, string> = {};
  for (const it of items) {
    const pdp = await new PDPPage(page).abrir(it.sku);
    pdpNombres[it.sku] = (await pdp.nombreDelProducto.innerText()).trim();
    if (it.peso) await pdp.fijarPeso(it.peso);
    else await pdp.fijarCantidad(it.unidades ?? 1);
  }
  carro = await new CarroPage(page).goto();
  await expect(carro.totalUnidades, 'carro con los ítems de la precondición').toBeVisible({ timeout: 30000 });
  const nombres: Record<string, string> = {};
  for (const it of items) nombres[it.sku] = await nombreEnCarro(page, pdpNombres[it.sku]);
  test.info().annotations.push({
    type: 'carro',
    description: items.map((it) => `${nombres[it.sku]} (${it.sku}) ${it.peso ? it.peso.source : `x${it.unidades ?? 1}`}`).join(' · '),
  });
  return { carro, nombres };
}

/** Invitado con dirección de despacho (sin dirección «Agregar» abre el drawer de entrega). */
async function invitadoConDireccion(page: Page, direccion: string): Promise<void> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.campoBusqueda.click();
  await modal.campoBusqueda.pressSequentially(direccion, { delay: 50 });
  const calle = direccion.split(',')[0].trim();
  const sug = modal.sugerencias.filter({ hasText: new RegExp(escapar(calle), 'i') }).first();
  await sug.waitFor({ state: 'visible', timeout: 30000 });
  await sug.click();
  const detalles = modal.confirmacionPin.getByRole('button', { name: /continuar con detalles de la direcci[óo]n/i });
  if (await detalles.isVisible({ timeout: 15000 }).catch(() => false)) await detalles.click();
  await modal.confirmacionPin.getByRole('button', { name: /^agregar direcci[óo]n$/i }).click();
  await home.header.esperarDireccionEnStoreLocator(45000);
}

/** Bloquea las escrituras al endpoint de ítems del carro ({CART_ITEM_API_ENDPOINT}), como el bloqueo de DevTools. */
async function bloquearItems(page: Page, testData: LoadedTestData): Promise<void> {
  const patron = declarado(testData, 'CART_ITEM_API_ENDPOINT');
  await page.route(patron, (r) => (r.request().method() === 'GET' ? r.fallback() : r.abort('failed')));
  test.info().annotations.push({ type: 'bloqueo', description: patron });
}

/** Desliza el ítem hacia la izquierda con un gesto táctil (touch y pointer events sintéticos). */
async function deslizar(page: Page, nombre: string): Promise<void> {
  const caja = await shelf(page, nombre).boundingBox();
  if (!caja) throw new Error(`Sin caja para «${nombre}»`);
  const y = caja.y + caja.height / 2;
  const x0 = caja.x + caja.width - 20;
  const x1 = caja.x + 20;
  // Gesto táctil real (CDP) cuando el motor lo permite: es lo único que dispara el swipe del carro.
  const cdp = await page.context().newCDPSession(page).catch(() => null);
  if (cdp) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let x = x0; x >= x1; x -= 12) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(1200);
    return;
  }
  await page.evaluate(
    async ({ x0, x1, y }) => {
      const objetivo = (document.elementFromPoint(x0, y) as HTMLElement) ?? document.body;
      // WebKit no construye Touch ni TouchEvent con toques sintéticos ("Illegal constructor" / "Type error"):
      // ahí se despacha un Event con touches/targetTouches/changedTouches definidos, que es lo que lee React.
      const toque = (x: number) => ({ identifier: 1, target: objetivo, clientX: x, clientY: y, pageX: x + window.scrollX, pageY: y + window.scrollY, screenX: x, screenY: y });
      const ev = (tipo: string, x: number, fin = false) => {
        let e: Event;
        try {
          const t = new Touch({ identifier: 1, target: objetivo, clientX: x, clientY: y, pageX: x, pageY: y });
          e = new TouchEvent(tipo, { bubbles: true, cancelable: true, touches: fin ? [] : [t], targetTouches: fin ? [] : [t], changedTouches: [t] });
        } catch {
          e = new Event(tipo, { bubbles: true, cancelable: true });
          const lista = [toque(x)];
          Object.defineProperty(e, 'touches', { value: fin ? [] : lista });
          Object.defineProperty(e, 'targetTouches', { value: fin ? [] : lista });
          Object.defineProperty(e, 'changedTouches', { value: lista });
        }
        objetivo.dispatchEvent(e);
      };
      const pev = (tipo: string, x: number) =>
        objetivo.dispatchEvent(new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerType: 'touch', clientX: x, clientY: y, pointerId: 1, isPrimary: true }));
      ev('touchstart', x0);
      pev('pointerdown', x0);
      for (let x = x0; x >= x1; x -= 15) {
        ev('touchmove', x);
        pev('pointermove', x);
        await new Promise((r) => setTimeout(r, 16));
      }
      ev('touchend', x1, true);
      pev('pointerup', x1);
    },
    { x0, x1, y },
  );
  await page.waitForTimeout(1200);
}

/**
 * El botón rojo «Eliminar» que revela el swipe. Se llama igual que el enlace y el tacho («Eliminar <nombre>»):
 * es el único de los tres que tiene a la vez el texto «Eliminar» y el ícono (svg).
 */
function eliminarRevelado(page: Page, nombre: string) {
  return page
    .getByRole('button', { name: `Eliminar ${nombre}`, exact: true })
    .filter({ hasText: /eliminar/i })
    .filter({ has: page.locator('svg') })
    .locator('visible=true')
    .first();
}

async function sinConfirmacion(page: Page): Promise<boolean> {
  return !(await page.getByRole('alertdialog').waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false));
}

const NUM = (n: number) => String(n).padStart(3, '0');

/**
 * Corre `fn` en Chromium con emulación de teléfono (Pixel 7) y la sesión guardada. WebKit en Windows no permite
 * generar eventos táctiles (ni CDP ni Touch sintéticos) y el swipe del carro solo responde a toques reales.
 */
async function enChromiumMovil<T>(testData: LoadedTestData, fn: (p: Page) => Promise<T>): Promise<T> {
  const nav = await chromium.launch();
  try {
    const ctx = await nav.newContext({
      ...devices['Pixel 7'],
      baseURL: token(testData, 'BASE_URL')!,
      serviceWorkers: 'block',
      storageState: fs.existsSync(SESION) ? SESION : undefined,
    });
    const p = await ctx.newPage();
    test.info().annotations.push({ type: 'motor', description: 'Chromium con emulación Pixel 7 (gesto táctil real por CDP)' });
    return await fn(p);
  } finally {
    await nav.close();
  }
}

test.describe('B2C-38 — Cantidad, máximo y eliminación', () => {
  for (const [ff, vp, L, sufijo, movil] of [
    ['Desktop 1440x900', DESKTOP, 'D', 'Desktop', false],
    ['Mobile 390x844', MOBILE, 'M', 'Mobile', true],
  ] as const) {
    test.describe(ff, () => {
      // En WebKit page.route no intercepta lo que pasa por el service worker de la PWA (B2C-190): se bloquea.
      test.use(movil ? { ...vp, serviceWorkers: 'block' } : vp);
      // Numeración de la planilla: en Mobile el 001 es invitado, el 010/012 son swipe y desde el 011 corre +2.
      const id = (d: number, m: number) => `TC-B2C38-${L}-${NUM(movil ? m : d)}`;

      for (const [d, m] of [[1, 0], [2, 2]] as const) {
        if (movil && m === 0) continue;
        test(`${id(d, m)} · El ${d === 1 ? '+' : '−'} de un producto estándar ${d === 1 ? 'suma' : 'resta'} 1 unidad [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          test.setTimeout(420000);
          const cp = id(d, m);
          const sku = declarado(testData, 'SKU_VALID_001');
          await iniciarSesion(page, testData);
          const { carro, nombres } = await armarCarro(page, [{ sku, unidades: d === 1 ? 1 : 2 }]);
          const n = nombres[sku];
          const antes = await subtotal(carro);
          await carro.capturarEvidencia(cp, 2, `carro con ${await cantidad(page, n)} un.`);
          await observarLoading(page);
          await page.getByRole('button', { name: `${d === 1 ? 'Sumar' : 'Restar'} ${n}`, exact: true }).click();
          await expect.poll(() => cantidad(page, n), { timeout: 30000, message: `la cantidad pasa a ${d === 1 ? 2 : 1}` }).toBe(d === 1 ? 2 : 1);
          const despues = await nuevoSubtotal(carro, antes);
          expect.soft(await huboLoading(page), 'loading en el shelf mientras procesa').toBe(true);
          if (d === 1) expect(despues, 'el subtotal sube en un precio unitario').toBeGreaterThan(antes);
          else {
            expect(despues, 'el subtotal baja en un precio unitario').toBeLessThan(antes);
            await expect(tacho(page, n), 'con 1 unidad el «−» se muestra como tacho').toBeVisible();
          }
          test.info().annotations.push({ type: 'subtotal', description: `${antes} → ${despues}` });
          await carro.capturarEvidencia(cp, 4, `${await cantidad(page, n)} un., subtotal $${despues}`);
          await carro.capturarEvidencia(cp);
        });
      }

      test(`${id(3, 3)} · Con 1 unidad el − es un tacho y elimina sin confirmar [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        test.setTimeout(420000);
        const cp = id(3, 3);
        const sku = declarado(testData, 'SKU_VALID_001');
        const otro = declarado(testData, 'SKU_UNITARIO');
        await iniciarSesion(page, testData);
        const { carro, nombres } = await armarCarro(page, [{ sku, unidades: 1 }, { sku: otro, unidades: 1 }]);
        const n = nombres[sku];
        const antes = await subtotal(carro);
        await expect(tacho(page, n), 'el «−» con 1 unidad es el ícono de tacho').toBeVisible();
        await carro.capturarEvidencia(cp, 3, 'tacho en el control de cantidad');
        await observarLoading(page);
        await tacho(page, n).click();
        expect(await sinConfirmacion(page), 'no se pide confirmación').toBe(true);
        await expect(page.getByRole('button', { name: `Eliminar ${n}`, exact: true }), `«${n}» sale del carro`).toHaveCount(0, { timeout: 30000 });
        const despues = await nuevoSubtotal(carro, antes);
        expect.soft(await huboLoading(page), 'loading en el shelf').toBe(true);
        await expect(page.getByRole('button', { name: `Eliminar ${nombres[otro]}`, exact: true }).first(), 'el otro ítem sigue').toBeVisible();
        test.info().annotations.push({ type: 'subtotal', description: `${antes} → ${despues}` });
        await carro.capturarEvidencia(cp);
      });

      for (const [d, m] of [[4, 4], [5, 5]] as const) {
        test(`${id(d, m)} · El ${d === 4 ? '+' : '−'} de un pesable ${d === 4 ? 'suma' : 'resta'} 0,5 kg [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          test.setTimeout(420000);
          const cp = id(d, m);
          const sku = declarado(testData, 'SKU_PESABLE');
          await iniciarSesion(page, testData);
          const { carro, nombres } = await armarCarro(page, [{ sku, peso: /^1(,0)?\s*kg/i }]);
          const n = nombres[sku];
          const antes = await subtotal(carro);
          const kg0 = await cantidad(page, n);
          const kg1 = d === 4 ? kg0 + 0.5 : kg0 - 0.5;
          await carro.capturarEvidencia(cp, 2, `pesable en ${kg0} kg`);
          await observarLoading(page);
          await page.getByRole('button', { name: `${d === 4 ? 'Sumar' : 'Restar'} ${n}`, exact: true }).click();
          await expect.poll(() => cantidad(page, n), { timeout: 30000, message: `pasa de ${kg0} kg a ${kg1} kg` }).toBe(kg1);
          const despues = await nuevoSubtotal(carro, antes);
          expect.soft(await huboLoading(page), 'loading en el shelf').toBe(true);
          expect(d === 4 ? despues > antes : despues < antes, `el subtotal se actualiza según el peso (${antes} → ${despues})`).toBe(true);
          if (d === 5) await expect(tacho(page, n), 'en el mínimo (0,5 kg) el «−» es tacho').toBeVisible();
          test.info().annotations.push({ type: 'subtotal', description: `${antes} → ${despues}` });
          await carro.capturarEvidencia(cp);
        });
      }

      test(`${id(6, 6)} · Un pesable en el mínimo muestra el tacho y se elimina sin confirmar [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        test.setTimeout(420000);
        const cp = id(6, 6);
        const sku = declarado(testData, 'SKU_PESABLE');
        const otro = declarado(testData, 'SKU_VALID_001');
        await iniciarSesion(page, testData);
        const { carro, nombres } = await armarCarro(page, [{ sku, peso: /^0,5\s*kg/i }, { sku: otro, unidades: 1 }]);
        const n = nombres[sku];
        const antes = await subtotal(carro);
        await expect(tacho(page, n), 'en 0,5 kg el «−» es el tacho').toBeVisible();
        await carro.capturarEvidencia(cp, 3, 'pesable en el mínimo con tacho');
        await observarLoading(page);
        await tacho(page, n).click();
        expect(await sinConfirmacion(page), 'sin confirmación').toBe(true);
        await expect(page.getByRole('button', { name: `Eliminar ${n}`, exact: true }), `«${n}» sale del carro`).toHaveCount(0, { timeout: 30000 });
        const despues = await nuevoSubtotal(carro, antes);
        expect.soft(await huboLoading(page), 'loading en el shelf').toBe(true);
        test.info().annotations.push({ type: 'subtotal', description: `${antes} → ${despues}` });
        await carro.capturarEvidencia(cp);
      });

      for (const [d, m, tk, peso] of [
        [7, 7, 'SKU_CAR_LIMIT', false],
        [8, 8, 'SKU_STOCK_LIMITADO', false],
        [15, 17, 'SKU_PESABLE_STOCK_LIMITADO', true],
      ] as const) {
        const que = tk === 'SKU_CAR_LIMIT' ? 'cartlimit' : peso ? 'stock disponible de un pesable' : 'stock disponible';
        test(`${id(d, m)} · Al llegar al ${que} aparece el toast de máximo y «Máx» deshabilitado [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          test.setTimeout(480000);
          const cp = id(d, m);
          const sku = declarado(testData, tk);
          // cartlimit 5 (fila) · stock 5 y 4 en smu-inv-uni-581 (leído en BM el 2026-12-13)
          // El pesable se vende de a 0,5 kg: stock 4 unidades = 2,0 kg (la PDP topa en 2,0 kg).
          const tope = tk === 'SKU_CAR_LIMIT' ? 5 : peso ? 2 : 5;
          await iniciarSesion(page, testData);
          const item: Item = peso ? { sku, peso: /^1,5\s*kg/i } : { sku, unidades: tope - 1 };
          const { carro, nombres } = await armarCarro(page, [item]);
          const n = nombres[sku];
          await carro.capturarEvidencia(cp, 2, `${await cantidad(page, n)} ${peso ? 'kg' : 'un.'} (un paso bajo el máximo)`);
          await page.getByRole('button', { name: `Sumar ${n}`, exact: true }).click();
          const maximo = /alcanzaste el m[áa]ximo de productos/i;
          await expect(toast(page, maximo), 'toast «Alcanzaste el máximo de productos»').toBeVisible({ timeout: 30000 });
          await expect.poll(() => cantidad(page, n), { timeout: 20000, message: `la cantidad queda en ${tope}` }).toBe(tope);
          // «Máx» no es un <button>: es un texto con forma de botón gris en el lugar del «+» (el «Sumar» desaparece).
          const max = page.locator('main').last().getByText(/^\s*m[áa]x\s*$/i).locator('visible=true').first();
          await expect(max, 'el + se reemplaza por «Máx»').toBeVisible({ timeout: 15000 });
          await expect(page.getByRole('button', { name: `Sumar ${n}`, exact: true }), '«Máx» no deja agregar: ya no hay «Sumar»').toHaveCount(0);
          test.info().annotations.push({ type: 'Máx', description: `elemento ${await max.evaluate((e) => e.tagName)} sin rol de botón (deshabilitado de hecho: no hay «+»)` });
          await expect.soft(cerrarToast(page, maximo), 'el toast tiene X de cierre').toBeVisible();
          await carro.capturarEvidencia(cp, 4, 'toast de máximo y «Máx»');
          await max.click({ force: true }).catch(() => {});
          await page.waitForTimeout(3000);
          expect(await cantidad(page, n), '«Máx» no agrega unidades').toBe(tope);
          await carro.capturarEvidencia(cp);
        });
      }

      test(`${id(9, 9)} · El ícono de eliminar quita un ítem disponible sin confirmación [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        test.setTimeout(420000);
        const cp = id(9, 9);
        const sku = declarado(testData, 'SKU_VALID_001');
        const quitar = declarado(testData, 'SKU_UNITARIO');
        await iniciarSesion(page, testData);
        const { carro, nombres } = await armarCarro(page, [{ sku, unidades: 1 }, { sku: quitar, unidades: 2 }]);
        const antes = await subtotal(carro);
        await carro.capturarEvidencia(cp, 2, 'carro con los dos ítems');
        await observarLoading(page);
        await enlaceEliminar(page, nombres[quitar]).click();
        expect(await sinConfirmacion(page), 'sin confirmación').toBe(true);
        await expect(page.getByRole('button', { name: `Eliminar ${nombres[quitar]}`, exact: true }), 'el ítem sale del carro').toHaveCount(0, { timeout: 30000 });
        const despues = await nuevoSubtotal(carro, antes);
        expect.soft(await huboLoading(page), 'loading en el shelf').toBe(true);
        expect(await cantidad(page, nombres[sku]), `${nombres[sku]} se mantiene`).toBe(1);
        test.info().annotations.push({ type: 'subtotal', description: `${antes} → ${despues}` });
        await carro.capturarEvidencia(cp);
      });

      // Precondición de ambiente (fuera del spec): retiro en {TIENDA_SIN_STOCK} con {SKU_NO_DISPONIBLE} ya en el carro, sin stock.
      for (const [d, m, swipe] of [[10, 11, false], [0, 12, true]] as const) {
        if (!movil && swipe) continue;
        test(`${id(d, m)} · ${swipe ? 'El swipe to delete' : 'El ícono de eliminar'} quita un ítem no disponible sin confirmación [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          test.fixme(swipe, 'Swipe: se conduce con playwright-cli (--mobile, toques reales por CDP); ver M-010.');
          test.setTimeout(900000);
          const cp = id(d, m);
          const sku = declarado(testData, 'SKU_VALID_001');
          const nd = declarado(testData, 'SKU_NO_DISPONIBLE');
          await iniciarSesion(page, testData);
          const cuerpo = async (p: Page) => {
            const pdpND = await new PDPPage(p).abrir(nd);
            const nombrePdpND = (await pdpND.nombreDelProducto.innerText()).trim();
            let carro = await new CarroPage(p).goto();
            await expect(p.getByText(/productos no disponibles/i).first(), 'precondición: el carro tiene una sección de no disponibles').toBeVisible({ timeout: 30000 });
            const nND = await nombreEnCarro(p, nombrePdpND);
            const tieneValido = await p.getByRole('button', { name: /^(sumar|restar|eliminar) /i }).evaluateAll((bs) => bs.length);
            if (tieneValido < 3) {
              const pdp = await new PDPPage(p).abrir(sku);
              await pdp.fijarCantidad(1);
              carro = await new CarroPage(p).goto();
            }
            const antes = await subtotal(carro);
            await carro.capturarEvidencia(cp, 2, 'carro con el ítem no disponible', { fullPage: true });
            await observarLoading(p);
            if (swipe) {
              await deslizar(p, nND);
              await capturarEvidencia(p, cp, 3, 'tras deslizar el ítem no disponible');
              const rojo = eliminarRevelado(p, nND);
              await expect(rojo, 'el swipe revela el botón rojo «Eliminar»').toBeVisible({ timeout: 10000 });
              await rojo.click();
            } else {
              await enlaceEliminar(p, nND).click();
            }
            expect(await sinConfirmacion(p), 'sin confirmación').toBe(true);
            await expect(p.getByRole('button', { name: `Eliminar ${nND}`, exact: true }), 'el ítem no disponible sale del carro').toHaveCount(0, { timeout: 30000 });
            expect.soft(await huboLoading(p), 'loading en el shelf').toBe(true);
            await p.waitForTimeout(3000);
            const despues = await subtotal(carro);
            test.info().annotations.push({ type: 'subtotal', description: `${antes} → ${despues} (el no disponible no suma al subtotal)` });
            await carro.capturarEvidencia(cp);
          };
          // El swipe solo responde a toques reales: en Mobile se hace en Chromium con emulación de teléfono.
          if (swipe) await enChromiumMovil(testData, cuerpo);
          else await cuerpo(page);
        });
      }

      for (const [d, m, accion, unidades, cod, msg] of [
        [11, 13, 'eliminar', 1, 'CRT-021', /no pudimos eliminar el producto del carro/i],
        [12, 14, 'sumar', 1, 'CRT-022', /no pudimos sumar el producto a tu carro/i],
        [13, 15, 'restar', 2, 'CRT-023', /no pudimos disminuir la cantidad de tu producto/i],
      ] as const) {
        const verbo = accion === 'restar' ? 'disminuir' : accion === 'sumar' ? 'incrementar' : 'eliminar';
        test(`${id(d, m)} · Un error al ${verbo} muestra el toast ${cod} y nada cambia [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          test.setTimeout(420000);
          const cp = id(d, m);
          const sku = declarado(testData, 'SKU_VALID_001');
          const unit = declarado(testData, 'SKU_UNITARIO');
          await iniciarSesion(page, testData);
          const items: Item[] = accion === 'eliminar' ? [{ sku, unidades: 1 }, { sku: unit, unidades: 1 }] : [{ sku, unidades }];
          const { carro, nombres } = await armarCarro(page, items);
          const objetivo = accion === 'eliminar' ? nombres[unit] : nombres[sku];
          const cant0 = await cantidad(page, objetivo);
          const antes = await subtotal(carro);
          await bloquearItems(page, testData);
          await carro.capturarEvidencia(cp, 2, 'carro antes de la acción (request bloqueada)');
          if (accion === 'eliminar') await enlaceEliminar(page, objetivo).click();
          else await page.getByRole('button', { name: `${accion === 'sumar' ? 'Sumar' : 'Restar'} ${objetivo}`, exact: true }).click();
          const t = toast(page, msg);
          await expect(t, `toast de error ${cod}`).toBeVisible({ timeout: 30000 });
          await expect(t, `el toast trae el código [${cod}]`).toContainText(cod);
          await carro.capturarEvidencia(cp, 4, `toast ${cod}`);
          await page.waitForTimeout(5000);
          await expect(t, 'el toast de error sigue a los 5 s (cierre manual)').toBeVisible();
          await page.unrouteAll({ behavior: 'ignoreErrors' });
          expect(await cantidad(page, objetivo), 'la cantidad no cambia').toBe(cant0);
          expect(await subtotal(carro), 'el total no se actualiza').toBe(antes);
          await expect(cerrarToast(page, msg), 'X de cierre del toast').toBeVisible();
          await cerrarToast(page, msg).click();
          await expect(t, 'el toast se cierra con la X').toBeHidden({ timeout: 10000 });
          await carro.capturarEvidencia(cp);
        });
      }

      if (movil) {
        test('TC-B2C38-M-001 · El + de un producto estándar suma 1 unidad [Guest] (Mobile)', async ({ page, testData }) => {
          test.setTimeout(300000);
          const cp = 'TC-B2C38-M-001';
          const sku = declarado(testData, 'SKU_VALID_001');
          await invitadoConDireccion(page, declarado(testData, 'DIRECCION_DESPACHO_001'));
          const { carro, nombres } = await armarCarro(page, [{ sku, unidades: 1 }]);
          const n = nombres[sku];
          const antes = await subtotal(carro);
          await carro.capturarEvidencia(cp, 2, 'carro del invitado con 1 un.');
          await observarLoading(page);
          await page.getByRole('button', { name: `Sumar ${n}`, exact: true }).click();
          await expect.poll(() => cantidad(page, n), { timeout: 30000, message: 'la cantidad pasa a 2' }).toBe(2);
          const despues = await nuevoSubtotal(carro, antes);
          expect.soft(await huboLoading(page), 'loading en el shelf').toBe(true);
          expect(despues, 'el subtotal sube').toBeGreaterThan(antes);
          test.info().annotations.push({ type: 'subtotal', description: `${antes} → ${despues}` });
          await carro.capturarEvidencia(cp);
        });

        test('TC-B2C38-M-010 · El swipe to delete quita un ítem disponible sin confirmación [Logueado] (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
          test.fixme(true, 'El swipe solo responde a toques reales: WebKit en Windows no los genera y en Chromium móvil el caso se cuelga tras armar el carro. Se conduce con playwright-cli (--mobile, CDP Input.dispatchTouchEvent).');
          test.setTimeout(900000);
          const cp = 'TC-B2C38-M-010';
          const sku = declarado(testData, 'SKU_VALID_001');
          const quitar = declarado(testData, 'SKU_UNITARIO');
          await iniciarSesion(page, testData);
          await enChromiumMovil(testData, async (p) => {
            const { carro, nombres } = await armarCarro(p, [{ sku, unidades: 1 }, { sku: quitar, unidades: 2 }]);
            const antes = await subtotal(carro);
            await carro.capturarEvidencia(cp, 2, 'carro con los dos ítems');
            await deslizar(p, nombres[quitar]);
            const rojo = eliminarRevelado(p, nombres[quitar]);
            await expect(rojo, 'el swipe revela el botón rojo «Eliminar»').toBeVisible({ timeout: 10000 });
            await capturarEvidencia(p, cp, 3, 'el swipe revela «Eliminar»');
            await observarLoading(p);
            await rojo.click();
            expect(await sinConfirmacion(p), 'sin confirmación').toBe(true);
            await expect(p.getByRole('button', { name: `Eliminar ${nombres[quitar]}`, exact: true }), 'el ítem sale del carro').toHaveCount(0, { timeout: 30000 });
            const despues = await nuevoSubtotal(carro, antes);
            expect.soft(await huboLoading(p), 'loading en el shelf').toBe(true);
            test.info().annotations.push({ type: 'subtotal', description: `${antes} → ${despues}` });
            await carro.capturarEvidencia(cp);
          });
        });
      }
    });
  }
});
