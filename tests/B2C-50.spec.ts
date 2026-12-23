import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { LoadedTestData } from './support/testData';
import { DESKTOP, MOBILE } from './support/viewports';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { CarroPage } from './pages/CarroPage';
import { ShelfCarro } from './pages/ShelfCarro';
import { LoginModal } from './pages/LoginModal';
import { PDPPage } from './pages/PDPPage';
import { MiniCarro } from './pages/MiniCarro';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { CombinaLaPromoModal } from './pages/CombinaLaPromoModal';
import { esperarOtp, marcaOtp } from './support/otp';

/**
 * B2C-50 — Mensaje "Te faltan N para la promo" en el carro y el minicarro.
 *
 * Logueados (D-003 y M-002): {USER_AUTH_001} (correo + OTP; la sesión se reutiliza de `.qa/auth/`).
 *
 * Invitados (desde 2026-12-22): las filas declaran {DIRECCION_DESPACHO_001}, que el invitado fija
 * desde el Store Locator antes de agregar (sin dirección "Agregar" abre "Elige tu método de entrega"
 * y no suma). {SKU_COMBINA_PROMO} = carne molida 666200-UN, Combina "2 x $12.490" con 2 variantes
 * ({CANTIDAD_PROMO_COMBINA} = 2). {SKU_COMPLETA_PROMO_3X2} = QA-B2C31-COMPLETA (producto QA de
 * B2C-31, 3x2 sobre el mismo SKU): su mensaje es texto, sin CTA. 641229001 (Lay's Stax) NO sirve
 * para Completa: su 3x2 es Combina entre 3 variantes. Sin sesión, cada `test()` arranca con el
 * carro vacío. El minicarro (D-002, D-006) solo existe en Desktop: en Mobile el ícono va a /cart.
 */

const SESION = path.resolve('.qa/auth/b50-user.json');
/** Sesión de la misma cuenta guardada por B2C-189: sirve de semilla y ahorra un OTP. */
const SESION_SEMILLA = path.resolve('.qa/auth/b189-user.json');

function correo(testData: LoadedTestData): string {
  return token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
}

/** Inicia sesión reutilizando el storageState guardado; si no sirve, por correo + OTP. */
async function iniciarSesion(page: Page, testData: LoadedTestData): Promise<PaginaHabilitada> {
  const archivo = fs.existsSync(SESION) ? SESION : fs.existsSync(SESION_SEMILLA) ? SESION_SEMILLA : null;
  if (archivo) {
    const estado = JSON.parse(fs.readFileSync(archivo, 'utf-8'));
    await page.context().addCookies(estado.cookies ?? []);
    const origen = (estado.origins ?? [])[0];
    if (origen?.localStorage?.length) {
      await page.addInitScript((items: { name: string; value: string }[]) => {
        if (sessionStorage.getItem('__b50_ls')) return;
        for (const { name, value } of items) localStorage.setItem(name, value);
        sessionStorage.setItem('__b50_ls', '1');
      }, origen.localStorage);
    }
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  const conSesion = await home.header.saludo
    .waitFor({ state: 'visible', timeout: 20000 })
    .then(() => true, () => false);
  if (!conSesion) {
    const desde = marcaOtp();
    await login.pedirCodigo(correo(testData));
    await login.ingresarCodigo(await esperarOtp(correo(testData), desde, { digitos: 6 }));
  }
  await login.descartarPasskey();
  await expect(home.header.saludo, 'sesión iniciada').toBeVisible({ timeout: 30000 });
  fs.mkdirSync(path.dirname(SESION), { recursive: true });
  await page.context().storageState({ path: SESION });
  return home;
}

/** Deja el SKU en el carro con exactamente 1 unidad: lo quita si ya estaba y lo agrega desde la SRP. */
async function carroConUnaUnidad(page: Page, sku: string): Promise<string> {
  const carro = await new CarroPage(page).goto();
  await carro.titulo.or(carro.carroVacio).first().waitFor({ state: 'visible', timeout: 45000 });
  const nombre = await ShelfCarro.agregarDesdeBusqueda(page, sku);
  const enCarro = new ShelfCarro(page, nombre);
  await new CarroPage(page).goto();
  await enCarro.root.waitFor({ state: 'visible', timeout: 45000 });
  // Si el SKU ya estaba en el carro, la SRP mostró el stepper: se deja en 1 restando.
  for (let i = 0; i < 20 && !/^\s*1\s*un/i.test(await enCarro.cantidad.innerText()); i++) {
    const antes = await enCarro.cantidad.innerText();
    await enCarro.botonRestarOEliminar.click();
    await expect(enCarro.cantidad).not.toHaveText(antes, { timeout: 15000 });
  }
  return nombre;
}

test.describe('B2C-50 — Te faltan N para la promo en el carro', () => {
  for (const [ff, vp, sufijo, cp] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'TC-B2C50-D-003'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'TC-B2C50-M-002'],
  ] as const) {
    test.describe(ff, () => {
      test.use(vp);

      test(`${cp} · Logueado ve el mensaje Te faltan N de la promo Combina en el carro [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const sku = token(testData, 'SKU_COMBINA_PROMO')!;
        await iniciarSesion(page, testData);
        const nombre = await carroConUnaUnidad(page, sku);

        // Paso 1-2: ingresa a {CART_URL} y el carro carga.
        const carro = await new CarroPage(page).goto();
        const shelf = new ShelfCarro(page, nombre);
        await expect(carro.titulo).toBeVisible({ timeout: 45000 });
        await expect(shelf.root).toBeVisible({ timeout: 45000 });
        await expect(shelf.cantidad).toHaveText(/^\s*1\s*un/i);
        await carro.capturarEvidencia(cp, 2, 'carro con el producto de la promo Combina');

        // Paso 3: shelf del SKU con "Te faltan N para la promo" y el CTA "›".
        await expect(shelf.mensajePromo).toBeVisible();
        await expect(shelf.mensajePromo).toHaveText(/^te faltan \d+ para la promo$/i);
        await expect(shelf.chevronPromo, 'CTA "›" en el mensaje').toHaveCount(1);
        await expect(shelf.mensajePromo).toBeEnabled();
        await carro.capturarEvidencia(cp, 3, 'mensaje Te faltan N con CTA', { elemento: shelf.root });
        await carro.capturarEvidencia(cp);

        // Se deja el carro de la cuenta como estaba.
        await shelf.linkEliminar.click();
        await expect(shelf.root).toBeHidden({ timeout: 30000 });
      });
    });
  }
});

// ---------------------------------------------------------------------------------------------
// Invitados
// ---------------------------------------------------------------------------------------------

const MENSAJE = /^\s*te faltan (\d+) para la promo\s*$/i;

/** Fija como invitado {DIRECCION_DESPACHO_001} ("Calle, Comuna") desde el Store Locator del header. */
async function fijarDireccionInvitado(page: Page, direccion: string): Promise<void> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.campoBusqueda.fill(direccion);
  const [calle, comuna] = direccion.split(',').map((s) => s.trim());
  await modal.sugerencias.filter({ hasText: calle }).filter({ hasText: comuna ?? '' }).first().click();
  // A veces hay un paso intermedio "Continuar con detalles de la dirección"; otras va directo.
  const continuar = page.getByRole('button', { name: /continuar con detalles de la direcci[óo]n/i });
  const agregar = page.getByRole('button', { name: /^agregar direcci[óo]n$/i });
  await continuar.or(agregar).first().waitFor({ state: 'visible', timeout: 30000 });
  if (await continuar.isVisible()) await continuar.click();
  await agregar.click();
  await home.header.storeLocator.filter({ hasText: calle }).waitFor({ state: 'visible', timeout: 30000 });
}

/** Agrega `sku` desde su PDP (1 unidad) y devuelve su nombre, que identifica el ítem en el carro. */
async function agregarDesdePdp(page: Page, sku: string): Promise<string> {
  const pdp = await new PDPPage(page).abrir(sku);
  const nombre = (await pdp.nombreDelProducto.first().innerText()).trim();
  await pdp.agregarVisible.click();
  await expect(pdp.cantidadEnCarro, `"${nombre}" en el carro`).toBeVisible({ timeout: 30000 });
  return nombre;
}

/** Invitado con {DIRECCION_DESPACHO_001} y una unidad de cada SKU; abre /cart y devuelve los nombres. */
async function carroInvitado(page: Page, testData: LoadedTestData, skus: string[]): Promise<{ carro: CarroPage; nombres: string[] }> {
  await fijarDireccionInvitado(page, token(testData, 'DIRECCION_DESPACHO_001')!);
  const nombres: string[] = [];
  for (const sku of skus) nombres.push(await agregarDesdePdp(page, sku));
  const carro = await new CarroPage(page).goto();
  await expect(carro.titulo).toBeVisible({ timeout: 45000 });
  for (const n of nombres) await expect(new ShelfCarro(page, n).root, `"${n}" en el carro`).toBeVisible({ timeout: 45000 });
  return { carro, nombres };
}

/** Texto "Te faltan N para la promo" del ítem (Combina: botón con "›"; Completa: texto). */
function mensaje(shelf: ShelfCarro) {
  return shelf.root.getByText(MENSAJE).first();
}

/** Marca el documento: si sigue marcado después, no hubo recarga. */
async function marcarSinRecarga(page: Page): Promise<() => Promise<boolean>> {
  await page.evaluate(() => ((window as unknown as { __b50SinRecarga?: number }).__b50SinRecarga = 1));
  return async () => (await page.evaluate(() => (window as unknown as { __b50SinRecarga?: number }).__b50SinRecarga)) === 1;
}

/** Suma unidades con "+" hasta `n` y espera la cantidad en pantalla. */
async function sumarHasta(shelf: ShelfCarro, n: number): Promise<void> {
  for (let i = 0; i < 10; i++) {
    const actual = Number(((await shelf.cantidad.innerText()).match(/\d+/) ?? ['0'])[0]);
    if (actual >= n) break;
    await shelf.botonSumar.click();
    await expect(shelf.cantidad).toHaveText(new RegExp(`^\\s*${actual + 1}\\s*un`), { timeout: 20000 });
  }
  await expect(shelf.cantidad).toHaveText(new RegExp(`^\\s*${n}\\s*un`));
}

function pesos(texto: string): number {
  return Number(texto.replace(/[^\d]/g, ''));
}

test.describe('B2C-50 — Te faltan N para la promo [Guest]', () => {
  for (const [ff, vp, sufijo, L] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'D'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'M'],
  ] as const) {
    test.describe(ff, () => {
      test.use(vp);
      test.describe.configure({ timeout: 240000 });
      const id = (d: string, m: string) => `TC-B2C50-${L}-${L === 'D' ? d : m}`;
      const combina = (t: LoadedTestData) => token(t, 'SKU_COMBINA_PROMO')!;
      const completa = (t: LoadedTestData) => token(t, 'SKU_COMPLETA_PROMO_3X2')!;
      const m = (t: LoadedTestData) => Number(token(t, 'CANTIDAD_PROMO_COMBINA'));

      test(`${id('001', '001')} · Combina incompleta muestra Te faltan N con CTA en el carro [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('001', '001');
        const { carro, nombres } = await carroInvitado(page, testData, [combina(testData)]);
        const shelf = new ShelfCarro(page, nombres[0]);
        await carro.capturarEvidencia(cp, 2, 'carro con el producto de la promo Combina x1');
        await expect(mensaje(shelf), `"Te faltan ${m(testData) - 1} para la promo"`).toHaveText(new RegExp(`te faltan ${m(testData) - 1} para la promo`, 'i'));
        await expect(shelf.mensajePromo, 'el mensaje es un CTA').toBeVisible();
        await expect(shelf.chevronPromo, 'CTA "›"').toHaveCount(1);
        await carro.capturarEvidencia(cp, 3, 'Te faltan N con CTA', { elemento: shelf.root });
        await carro.capturarEvidencia(cp);
      });

      if (L === 'D') {
        test(`TC-B2C50-D-002 · Combina incompleta muestra Te faltan N con CTA en el minicarro [Guest] (Desktop)`, async ({ page, testData }) => {
          const cp = 'TC-B2C50-D-002';
          const { nombres } = await carroInvitado(page, testData, [combina(testData)]);
          const home = await new PaginaHabilitada(page).goto();
          const mini = new MiniCarro(page);
          await mini.abrir();
          // El minicarro tiene un solo producto: su mensaje es el único "Te faltan N" del panel.
          const item = mini.root;
          await expect(item.getByText(MENSAJE).first(), 'mensaje en el minicarro').toHaveText(new RegExp(`te faltan ${m(testData) - 1} para la promo`, 'i'));
          await expect(item.getByTestId('sf-cart-promo-cta').locator('svg polyline'), 'CTA "›" en el minicarro').toHaveCount(1);
          await home.capturarEvidencia(cp, 3, 'minicarro desplegado');
          await home.capturarEvidencia(cp, 4, 'Te faltan N con CTA en el minicarro', { elemento: mini.root });
          await home.capturarEvidencia(cp);
        });
      }

      test(`${id('004', '003')} · El CTA de la promo Combina abre el modal Combina la promo [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('004', '003');
        const { carro, nombres } = await carroInvitado(page, testData, [combina(testData)]);
        const shelf = new ShelfCarro(page, nombres[0]);
        await carro.capturarEvidencia(cp, 2, 'carro con la promo Combina incompleta', { elemento: shelf.root });
        await shelf.mensajePromo.click();
        const modal = new CombinaLaPromoModal(page);
        await expect(modal.root, 'modal "Combina la promo"').toBeVisible({ timeout: 30000 });
        await expect(modal.titulo).toBeVisible();
        // Una card por producto combinable: cada una tiene su corazón "Guardar en favoritos".
        await expect
          .poll(() => modal.root.getByRole('button', { name: /guardar en favoritos|quitar de favoritos/i }).count(), { timeout: 20000, message: 'productos combinables de la promo' })
          .toBeGreaterThanOrEqual(2);
        await carro.capturarEvidencia(cp, 3, 'modal Combina la promo con los productos combinables');
        await carro.capturarEvidencia(cp);
      });

      test(`${id('005', '004')} · Completa incompleta muestra Te faltan N sin CTA en el carro [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('005', '004');
        const { carro, nombres } = await carroInvitado(page, testData, [completa(testData)]);
        const shelf = new ShelfCarro(page, nombres[0]);
        await carro.capturarEvidencia(cp, 2, 'carro con el producto 3x2 x1');
        await expect(mensaje(shelf), '"Te faltan 2 para la promo"').toHaveText(/te faltan 2 para la promo/i);
        await expect(shelf.root.getByRole('button', { name: MENSAJE }), 'sin CTA: no es un botón').toHaveCount(0);
        await expect(shelf.chevronPromo, 'sin "›"').toHaveCount(0);
        await mensaje(shelf).click({ force: true });
        await page.waitForTimeout(1500);
        await expect(new CombinaLaPromoModal(page).root, 'no abre un modal').toHaveCount(0);
        await expect(page.getByRole('dialog').locator('visible=true'), 'no abre ningún modal').toHaveCount(0);
        await carro.capturarEvidencia(cp, 3, 'Te faltan 2 sin CTA; el clic no abre nada', { elemento: shelf.root });
        await carro.capturarEvidencia(cp);
      });

      if (L === 'D') {
        test(`TC-B2C50-D-006 · Completa incompleta muestra Te faltan N en el minicarro [Guest] (Desktop)`, async ({ page, testData }) => {
          const cp = 'TC-B2C50-D-006';
          const { nombres } = await carroInvitado(page, testData, [completa(testData)]);
          const home = await new PaginaHabilitada(page).goto();
          const mini = new MiniCarro(page);
          await mini.abrir();
          // El minicarro tiene un solo producto: su mensaje es el único "Te faltan N" del panel.
          const item = mini.root;
          await expect(item.getByText(MENSAJE).first(), 'mensaje en el minicarro').toHaveText(/te faltan 2 para la promo/i);
          await expect(item.getByRole('button', { name: MENSAJE }), 'sin CTA').toHaveCount(0);
          await expect(item.locator('[data-testid="sf-cart-promo-cta"] svg polyline'), 'sin "›"').toHaveCount(0);
          await home.capturarEvidencia(cp, 3, 'minicarro desplegado');
          await home.capturarEvidencia(cp, 4, 'Te faltan 2 sin CTA en el minicarro', { elemento: mini.root });
          await home.capturarEvidencia(cp);
        });
      }

      test(`${id('007', '005')} · Al sumar una unidad el contador Te faltan N baja en 1 sin recargar [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('007', '005');
        const { carro, nombres } = await carroInvitado(page, testData, [completa(testData)]);
        const shelf = new ShelfCarro(page, nombres[0]);
        await expect(mensaje(shelf)).toHaveText(/te faltan 2 para la promo/i);
        await carro.capturarEvidencia(cp, 2, '1 un.: Te faltan 2', { elemento: shelf.root });
        const sinRecarga = await marcarSinRecarga(page);
        await shelf.botonSumar.click();
        await expect(shelf.cantidad, 'cantidad 2').toHaveText(/^\s*2\s*un/, { timeout: 20000 });
        await expect(mensaje(shelf), '"Te faltan 1 para la promo"').toHaveText(/te faltan 1 para la promo/i, { timeout: 15000 });
        expect(await sinRecarga(), 'sin recargar la página').toBe(true);
        await carro.capturarEvidencia(cp, 3, '2 un.: Te faltan 1, sin recargar', { elemento: shelf.root });
        await carro.capturarEvidencia(cp);
      });

      test(`${id('009', '007')} · Al completar la promo el precio unitario se recalcula con el descuento [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('009', '007');
        const { carro, nombres } = await carroInvitado(page, testData, [completa(testData)]);
        const shelf = new ShelfCarro(page, nombres[0]);
        const antes = pesos(await shelf.precioUnitario.innerText());
        await carro.capturarEvidencia(cp, 2, `1 un. a $${antes} c/u`, { elemento: shelf.root });
        await sumarHasta(shelf, 3);
        await expect
          .poll(async () => pesos(await shelf.precioUnitario.innerText()), { timeout: 20000, message: 'el precio unitario cambia' })
          .not.toBe(antes);
        const despues = pesos(await shelf.precioUnitario.innerText());
        test.info().annotations.push({ type: 'precio unitario', description: `${antes} → ${despues} (3x2: ${Math.round((antes * 2) / 3)})` });
        expect(despues, 'precio unitario con el 3x2 aplicado').toBeLessThan(antes);
        expect(Math.abs(despues - (antes * 2) / 3), 'equivale a pagar 2 de 3').toBeLessThanOrEqual(1);
        await carro.capturarEvidencia(cp, 4, `3 un.: $${despues} c/u`, { elemento: shelf.root });
        await carro.capturarEvidencia(cp);
      });

      test(`${id('010', '008')} · Al completar la promo Combina desaparece el CTA de Combina [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('010', '008');
        const { carro, nombres } = await carroInvitado(page, testData, [combina(testData)]);
        const shelf = new ShelfCarro(page, nombres[0]);
        await carro.capturarEvidencia(cp, 2, '1 un.: Te faltan con CTA', { elemento: shelf.root });
        await sumarHasta(shelf, m(testData));
        await expect(shelf.root.getByText(/llevas la promo/i), '"Llevas la promo ✓"').toBeVisible({ timeout: 20000 });
        await expect(shelf.root.getByText(MENSAJE), 'sin "Te faltan N"').toHaveCount(0);
        await expect(shelf.chevronPromo, 'sin CTA "›"').toHaveCount(0);
        await carro.capturarEvidencia(cp, 3, `${m(testData)} un.: Llevas la promo`, { elemento: shelf.root });
        await carro.capturarEvidencia(cp);
      });

      test(`${id('011', '009')} · Al superar el umbral de Completa el contador inicia un nuevo ciclo [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('011', '009');
        const { carro, nombres } = await carroInvitado(page, testData, [completa(testData)]);
        const shelf = new ShelfCarro(page, nombres[0]);
        await sumarHasta(shelf, 4);
        await expect(mensaje(shelf), '4 un.: "Te faltan 2 para la promo" (siguiente umbral 6)').toHaveText(/te faltan 2 para la promo/i, { timeout: 20000 });
        await carro.capturarEvidencia(cp, 3, '4 un.: Te faltan 2', { elemento: shelf.root });
        await carro.capturarEvidencia(cp);
      });

      test(`${id('012', '010')} · Al superar el umbral de Combina el contador inicia un nuevo ciclo [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('012', '010');
        const { carro, nombres } = await carroInvitado(page, testData, [combina(testData)]);
        const shelf = new ShelfCarro(page, nombres[0]);
        const n = m(testData) + 1;
        await sumarHasta(shelf, n);
        const falta = m(testData) * 2 - n;
        await expect(mensaje(shelf), `${n} un.: "Te faltan ${falta} para la promo"`).toHaveText(new RegExp(`te faltan ${falta} para la promo`, 'i'), { timeout: 20000 });
        await expect(shelf.chevronPromo, 'con CTA "›"').toHaveCount(1);
        await carro.capturarEvidencia(cp, 3, `${n} un.: Te faltan ${falta} con CTA`, { elemento: shelf.root });
        await carro.capturarEvidencia(cp);
      });

      test(`${id('013', '011')} · Agregar desde el modal Combina la promo actualiza el mensaje del carro [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('013', '011');
        const { carro, nombres } = await carroInvitado(page, testData, [combina(testData)]);
        const shelf = new ShelfCarro(page, nombres[0]);
        await expect(mensaje(shelf)).toHaveText(new RegExp(`te faltan ${m(testData) - 1} para la promo`, 'i'));
        await carro.capturarEvidencia(cp, 2, 'Te faltan antes de abrir el modal', { elemento: shelf.root });
        const sinRecarga = await marcarSinRecarga(page);
        await shelf.mensajePromo.click();
        const modal = new CombinaLaPromoModal(page);
        await expect(modal.root).toBeVisible({ timeout: 30000 });
        await carro.capturarEvidencia(cp, 4, 'modal Combina la promo');
        await modal.root.getByRole('button', { name: /^agregar$/i }).first().click();
        await expect(modal.root.getByText(/en carro/i), 'el otro combinable queda en el carro').toHaveCount(2, { timeout: 20000 });
        await carro.capturarEvidencia(cp, 5, 'otro combinable agregado desde el modal');
        await modal.cerrarConX();
        await expect(modal.root).toBeHidden({ timeout: 15000 });
        if (m(testData) - 1 <= 1) await expect(shelf.root.getByText(/llevas la promo/i), '"Llevas la promo ✓" (se completó)').toBeVisible({ timeout: 20000 });
        else await expect(mensaje(shelf)).toHaveText(new RegExp(`te faltan ${m(testData) - 2} para la promo`, 'i'), { timeout: 20000 });
        expect(await sinRecarga(), 'sin recargar la página').toBe(true);
        await carro.capturarEvidencia(cp, 5, 'mensaje del shelf actualizado al cerrar el modal', { elemento: shelf.root });
        await carro.capturarEvidencia(cp);
      });

      test(`${id('014', '012')} · Al eliminar los productos de la promo el mensaje desaparece [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('014', '012');
        const { carro, nombres } = await carroInvitado(page, testData, [completa(testData), token(testData, 'SKU_VALID_001')!]);
        const promo = new ShelfCarro(page, nombres[0]);
        const otro = new ShelfCarro(page, nombres[1]);
        await expect(mensaje(promo)).toHaveText(/te faltan 2 para la promo/i);
        await expect(otro.root.getByText(MENSAJE), `"${nombres[1]}" sin mensaje de promo`).toHaveCount(0);
        await carro.capturarEvidencia(cp, 2, 'carro con el 3x2 y un producto sin promo');
        await promo.linkEliminar.click();
        const confirmar = page.getByRole('alertdialog').getByRole('button', { name: /^s[íi], eliminar$/i });
        if (await confirmar.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) await confirmar.click();
        await expect(promo.root, 'el producto de la promo sale del carro').toBeHidden({ timeout: 30000 });
        await expect(page.getByText(MENSAJE), 'el mensaje desaparece con el producto').toHaveCount(0);
        await expect(otro.root).toBeVisible();
        await expect(otro.root.getByText(MENSAJE), `"${nombres[1]}" sigue sin mensaje de promo`).toHaveCount(0);
        await carro.capturarEvidencia(cp, 3, 'tras eliminar: sin mensaje de promo');
        await carro.capturarEvidencia(cp);
      });
    });
  }
});
