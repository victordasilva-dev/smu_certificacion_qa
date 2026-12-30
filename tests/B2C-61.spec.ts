import * as fs from 'fs';
import { Page, Response } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { capturarEvidencia } from './support/evidencia';
import { HomePage } from './pages/HomePage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { AgotarseModal } from './pages/AgotarseModal';
import { PDPPage } from './pages/PDPPage';
import { ShelfProducto } from './pages/ShelfProducto';
import { BuscadorModal } from './pages/BuscadorModal';
import { CarroPage } from './pages/CarroPage';
import { LoginModal } from './pages/LoginModal';
import { loginConOtp } from './support/loginOtp';
import { esperarOtp, marcaOtp } from './support/otp';

/**
 * B2C-61 — Contenido, disponibilidad y promociones según la tienda activa (Store Locator).
 *
 * Se ejecutan solo los TC cuyos tokens de `Test data` tienen valor en el Excel de data. Cada TC usa
 * únicamente los SKU y direcciones que su fila declara.
 */
type TD = Parameters<typeof token>[0];
const tk = (td: TD, n: string) => token(td, n)!;

/** Dirección elegida como invitado desde un Home recién cargado (sin dirección previa). */
async function conDireccion(page: Page, direccion: string): Promise<void> {
  const home = new HomePage(page);
  await home.goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  const numero = direccion.match(/\d+/)?.[0] ?? '';
  await modal.fijarDireccionComoInvitado(direccion, new RegExp(`(?<!\\d)${numero}(?!\\d)`));
}

/**
 * Cambia la dirección desde el Store Locator del Home. Con el carro cargado en otra tienda el sitio
 * abre "Algunos productos podrían agotarse" (B2C-122): devuelve el modal para que el TC lo verifique.
 */
async function cambiarDireccion(page: Page, direccion: string, evidencia?: (e: string) => Promise<void>): Promise<boolean> {
  const home = new HomePage(page);
  await home.goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const m = await new MetodoEntregaModal(page).esperarAbierto();
  const numero = direccion.match(/\d+/)?.[0] ?? '';
  await m.elegirSugerencia(direccion, new RegExp(`(?<!\\d)${numero}(?!\\d)`));
  // El paso "Continuar con detalles de la dirección" a veces no aparece y se va directo a "Agregar dirección".
  const continuar = m.confirmacionPin.getByRole('button', { name: /continuar con detalles de la direcci[óo]n/i });
  const agregarDir = m.confirmacionPin.getByRole('button', { name: /^agregar direcci[óo]n$/i });
  await continuar.or(agregarDir).first().waitFor({ state: 'visible', timeout: 30000 });
  if (await continuar.isVisible()) await continuar.click();
  await agregarDir.click();
  const ag = new AgotarseModal(page);
  const modal = await ag.titulo.waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false);
  if (modal) {
    await evidencia?.('modal «Algunos productos podrían agotarse»');
    await ag.botonSi.click();
  }
  await m.root.waitFor({ state: 'hidden', timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(3000);
  return modal;
}

async function buscar(page: Page, ff: 'desktop' | 'mobile', termino: string): Promise<void> {
  const b = new BuscadorModal(page, ff);
  await b.abrir();
  await b.escribir(termino);
  await b.input.press('Enter');
  await page.waitForURL(/\/search\?/, { timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2500);
}

const txt = async (l: import('@playwright/test').Locator) => (await l.innerText()).replace(/\s+/g, ' ');
const NO_DISP = /no est[aá] disponible|no disponible|pronto disponible|agotad|sin stock/i;

/** Candado atómico por cuenta: otro co-worker usa la misma. */
async function conCandado<T>(correo: string, fn: () => Promise<T>): Promise<T> {
  const dir = `.qa/otp/lock-${correo.replace(/[^a-z0-9]/gi, '_')}`;
  fs.mkdirSync('.qa/otp', { recursive: true });
  const fin = Date.now() + 10 * 60000;
  for (;;) {
    try { fs.mkdirSync(dir); break; } catch { if (Date.now() > fin) throw new Error('candado de cuenta no disponible'); await new Promise((r) => setTimeout(r, 20000)); }
  }
  try { return await fn(); } finally { try { fs.rmdirSync(dir); } catch { /* ya liberado */ } }
}

/** Login Mobile: la pantalla del código es «Autenticación requerida» (no es un diálogo; botón «Validar»). */
async function loginMobile(page: Page, correo: string): Promise<void> {
  const login = new LoginModal(page);
  const boton = page.getByRole('button', { name: /^(validar|continuar)$/i }).locator('visible=true').first();
  const desde = marcaOtp();
  await login.pedirCodigo(correo);
  const codigo = await esperarOtp(correo, desde, { digitos: 6 });
  const desde2 = marcaOtp();
  await login.primerDigito.click();
  await page.keyboard.type(codigo, { delay: 80 });
  await boton.click();
  await login.primerDigito.waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  const ahoraNo = login.ofertaPasskey.getByRole('button', { name: /^ahora no$/i });
  let segundo = false;
  const fin = Date.now() + 25000;
  while (Date.now() < fin) {
    if (!segundo && (await login.primerDigito.isVisible().catch(() => false))) {
      const c2 = await esperarOtp(correo, desde2, { digitos: 6 });
      await login.primerDigito.click();
      await page.keyboard.type(c2, { delay: 80 });
      await boton.click();
      segundo = true;
    }
    if (await ahoraNo.isVisible().catch(() => false)) await ahoraNo.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
  await login.descartarPasskey();
}

test.describe.configure({ timeout: 240000 });
test.describe('B2C-61 — Store Locator: disponibilidad y promociones por tienda', () => {
  const casos: Array<['D' | 'M', typeof DESKTOP, 'Desktop' | 'Mobile', 'desktop' | 'mobile']> = [
    ['D', DESKTOP, 'Desktop', 'desktop'],
    ['M', MOBILE, 'Mobile', 'mobile'],
  ];
  for (const [tipo, vp, ff, ffl] of casos) {
    test.describe(`${ff}`, () => {
      test.use(vp);
      const id = (n: string) => `TC-B2C61-${tipo}-${n}`;

      test(`${id('008')} · Producto con stock en la tienda activa se muestra disponible (${ff})`, async ({ page, testData }) => {
        const cp = id('008');
        await conDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        const pdp = new PDPPage(page);
        await pdp.abrir(tk(testData, 'SKU_STOCK_SOLO_TIENDA_A'));
        await page.waitForTimeout(2000);
        await pdp.capturarEvidencia(cp, 1, 'PDP con Agregar habilitado');
        await expect(pdp.agregarVisible).toBeVisible();
        await expect(pdp.agregarVisible).toBeEnabled();
        expect(await txt(pdp.core)).not.toMatch(NO_DISP);
      });

      test(`${id('009')} · Producto sin stock en la tienda activa se muestra no disponible y sin Agregar (${ff})`, async ({ page, testData }) => {
        const cp = id('009');
        const sku = tk(testData, 'SKU_STOCK_SOLO_TIENDA_A');
        await conDireccion(page, tk(testData, 'DIRECCION_OTRA_TIENDA'));
        await buscar(page, ffl, tk(testData, 'SEARCH_TERM_SKU_TIENDA_A'));
        const sh = ShelfProducto.porEnlaceOImagen(page, sku);
        await sh.root.scrollIntoViewIfNeeded().catch(() => {});
        await capturarEvidencia(page, cp, 2, 'resultados con el shelf del SKU');
        await expect(sh.root).toBeVisible();
        const texto = await t(sh);
        expect(texto, 'etiqueta de no disponible visible').toMatch(NO_DISP);
        expect(await sh.agregar.count(), 'sin botón Agregar').toBe(0);
      });

      test(`${id('010')} · Producto inactivo para la tienda activa no aparece en catálogo ni en PDP (${ff})`, async ({ page, testData }) => {
        const cp = id('010');
        const sku = tk(testData, 'SKU_INACTIVO_TIENDA_A');
        await conDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        await capturarEvidencia(page, cp, 0, 'dirección de la tienda A aplicada');
        await buscar(page, ffl, sku);
        const sh = ShelfProducto.porEnlaceOImagen(page, sku);
        await sh.root.scrollIntoViewIfNeeded().catch(() => {});
        await capturarEvidencia(page, cp, 1, 'resultados de la búsqueda del SKU');
        const enResultados = await sh.root.isVisible().catch(() => false);
        const pdp = new PDPPage(page);
        await pdp.irA(sku);
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(3000);
        await capturarEvidencia(page, cp, 2, 'PDP del SKU');
        const fichaVisible = await pdp.nombreDelProducto.isVisible().catch(() => false);
        const ficha = fichaVisible ? (await pdp.textosDeLaFicha()).join(' · ') : '';
        test.info().annotations.push({ type: 'observado', description: `en resultados=${enResultados}; PDP=${fichaVisible ? ficha.slice(0, 200) : 'no se muestra'}; URL=${page.url()}` });
        expect(enResultados, 'el SKU no aparece en los resultados').toBe(false);
        expect(fichaVisible, 'la PDP del SKU no se muestra').toBe(false);
      });

      test(`${id('011')} · Al cambiar de tienda un producto sin stock en la nueva tienda queda no disponible (${ff})`, async ({ page, testData }) => {
        const cp = id('011');
        const sku = tk(testData, 'SKU_STOCK_SOLO_TIENDA_A');
        await conDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        await buscar(page, ffl, tk(testData, 'SEARCH_TERM_SKU_TIENDA_A'));
        const shA = ShelfProducto.porEnlaceOImagen(page, sku);
        await shA.agregar.click();
        await shA.esperarCantidad(1);
        await capturarEvidencia(page, cp, 0, 'SKU en el carro con la tienda de origen');
        const modal = await cambiarDireccion(page, tk(testData, 'DIRECCION_OTRA_TIENDA'), async (e) => {
          await capturarEvidencia(page, cp, 6, e);
        });
        await page.goto(tk(testData, 'CART_URL'), { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(4000);
        await capturarEvidencia(page, cp, 8, 'carro tras el cambio de tienda');
        expect(modal, 'se muestra el modal de B2C-122').toBe(true);
        const main = await txt(page.locator('main').first());
        expect(main, 'el SKU queda no disponible para la nueva tienda').toMatch(NO_DISP);
      });

      test(`${id('012')} · Al cambiar de tienda un producto que ahora tiene stock se habilita (${ff})`, async ({ page, testData }) => {
        const cp = id('012');
        const sku = tk(testData, 'SKU_STOCK_SOLO_TIENDA_A');
        await conDireccion(page, tk(testData, 'DIRECCION_OTRA_TIENDA'));
        const pdp0 = new PDPPage(page);
        await pdp0.abrir(sku);
        await pdp0.capturarEvidencia(cp, 0, 'PDP en la tienda sin stock (estado previo)');
        const prev = { agregar: await pdp0.agregarVisible.isVisible().catch(() => false), texto: NO_DISP.test(await txt(pdp0.core)) };
        test.info().annotations.push({ type: 'estado-previo', description: `en la tienda "sin stock": Agregar visible=${prev.agregar}, etiqueta no disponible=${prev.texto}` });
        if (prev.agregar && !prev.texto) {
          throw new Error('PRECONDICION_NO_DISPONIBLE: el SKU declarado tiene stock (Agregar habilitado) en la dirección de partida, donde la precondición dice que no tiene');
        }
        await cambiarDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        await capturarEvidencia(page, cp, 5, 'dirección de la tienda con stock aplicada');
        const pdp = new PDPPage(page);
        await pdp.abrir(sku);
        await page.waitForTimeout(2000);
        await pdp.capturarEvidencia(cp, 6, 'PDP con Agregar habilitado');
        await expect(pdp.agregarVisible).toBeVisible();
        await expect(pdp.agregarVisible).toBeEnabled();
      });

      test(`${id('013')} · PDP sin stock en la tienda activa deshabilita Agregar con mensaje (${ff})`, async ({ page, testData }) => {
        const cp = id('013');
        await conDireccion(page, tk(testData, 'DIRECCION_OTRA_TIENDA'));
        const pdp = new PDPPage(page);
        await pdp.abrir(tk(testData, 'SKU_STOCK_SOLO_TIENDA_A'));
        await page.waitForTimeout(2000);
        await pdp.capturarEvidencia(cp, 1, 'PDP en la tienda sin stock');
        const t0 = await txt(pdp.core);
        expect(t0, 'mensaje de no disponible').toMatch(/este producto no est[aá] disponible para tu direcci[oó]n/i);
        expect(await pdp.agregar.isEnabled().catch(() => false), 'Agregar deshabilitado').toBe(false);
        expect(t0).not.toMatch(/disponible en otras tiendas|otras tiendas/i);
      });

      test(`${id('014')} · Solo se muestran las promociones vigentes de la tienda activa (${ff})`, async ({ page, testData }) => {
        const cp = id('014');
        await conDireccion(page, tk(testData, 'DIRECCION_OTRA_TIENDA'));
        const pdp = new PDPPage(page);
        await pdp.abrir(tk(testData, 'SKU_PROMO_SOLO_TIENDA_A'));
        await page.waitForTimeout(2000);
        await pdp.capturarEvidencia(cp, 1, 'PDP en la tienda sin la promoción');
        const d = await pdp.datosDelProducto();
        test.info().annotations.push({ type: 'precios', description: d.precios.join(' / ') });
        expect(d.precios.length, 'solo el precio base').toBe(1);
        expect(await txt(pdp.core)).not.toMatch(/promoci[oó]n|\d+\s?% dto|-\s?\d+\s?%/i);
      });

      test(`${id('015')} · La promoción de la tienda activa se refleja en el precio con descuento (${ff})`, async ({ page, testData }) => {
        const cp = id('015');
        await conDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        const pdp = new PDPPage(page);
        await pdp.abrir(tk(testData, 'SKU_PROMO_SOLO_TIENDA_A'));
        await page.waitForTimeout(2000);
        await pdp.capturarEvidencia(cp, 1, 'PDP en la tienda con la promoción');
        const d = await pdp.datosDelProducto();
        test.info().annotations.push({ type: 'precios', description: d.precios.join(' / ') });
        expect(d.precios.length, 'precio con descuento y precio base').toBeGreaterThanOrEqual(2);
      });

      test(`${id('016')} · Usuario sin Unipay ve el ahorro potencial de la promoción Unipay (${ff})`, async ({ page, testData }) => {
        const cp = id('016');
        await conDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        const pdp = new PDPPage(page);
        await pdp.abrir(tk(testData, 'SKU_UNIPAY_001'));
        await page.waitForTimeout(2000);
        await pdp.capturarEvidencia(cp, 1, 'PDP con precio Unipay');
        const t0 = await txt(pdp.core);
        expect(t0, 'promoción Unipay visible').toMatch(/unipay/i);
        const d = await pdp.datosDelProducto();
        expect(d.precios.length, 'precio Unipay y precio normal').toBeGreaterThanOrEqual(2);
      });

      test(`${id('017')} · Datos de entrega asociados al basket con su warehouseId (${ff})`, async ({ page, testData }) => {
        const cp = id('017');
        const sku = tk(testData, 'SKU_VALID_001');
        const dir = tk(testData, 'DIRECCION_DESPACHO_004');
        const wh =tk(testData, 'WAREHOUSE_ID_DESPACHO_001');
        const baskets: string[] = [];
        page.on('response', async (r: Response) => {
          if (!/\/baskets/.test(r.url()) || !/json/.test(r.headers()['content-type'] ?? '')) return;
          try { const j = await r.json(); if (j.productItems || j.baskets) baskets.push(JSON.stringify(j.baskets ?? j)); } catch { /* sin cuerpo */ }
        });
        await conDireccion(page, dir);
        await capturarEvidencia(page, cp, 5, 'dirección aplicada en el header');
        await buscar(page, ffl, sku);
        const sh = ShelfProducto.porEnlaceOImagen(page, sku);
        await sh.agregar.click();
        await sh.esperarCantidad(1);
        await capturarEvidencia(page, cp, 6, 'producto agregado');
        await page.goto(tk(testData, 'CART_URL'), { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(5000);
        await capturarEvidencia(page, cp, 7, 'carro con el producto');
        const antes = baskets.slice(-1)[0] ?? '';
        // El basket guarda la calle como la devuelve el autocompletado ("Avenida Perú 760" para "Av. Perú 760").
        const calle = new RegExp(dir.split(',')[0].replace(/^(av\.?|avenida|calle)\s+/i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        test.info().annotations.push({ type: 'basket', description: (antes.match(/"c_(deliveryAddressLabel|supplyingStoreId)":"[^"]*"/g) ?? []).join(' ') });
        expect(antes, 'basket con el SKU').toContain(sku.split('-')[0]);
        expect(antes, 'dirección de envío en el basket').toMatch(calle);
        expect(antes, `warehouseId ${wh} en el basket`).toMatch(new RegExp(`"(c_)?(warehouseId|supplyingStoreId|supplyingWarehouseId)":"?${wh}"?[,}]`));
        baskets.length = 0;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(5000);
        await capturarEvidencia(page, cp, 9, 'carro tras recargar');
        const despues = baskets.slice(-1)[0] ?? antes;
        expect(despues).toMatch(calle);
        expect(despues).toMatch(new RegExp(`"(c_)?(warehouseId|supplyingStoreId|supplyingWarehouseId)":"?${wh}"?[,}]`));
      });
    });
  }

  /** Logueados al final y en serie. */
  test.describe.serial('Logueados', () => {
    for (const [tipo, vp, ff] of [['D', DESKTOP, 'Desktop'], ['M', MOBILE, 'Mobile']] as const) {
      test.describe(`${ff} (logueado)`, () => {
        test.use(vp);
        test(`TC-B2C61-${tipo}-019 · Usuario sin dirección con productos en el carro no puede avanzar al pago (${ff})`, { tag: '@otp' }, async ({ page, testData }) => {
          test.setTimeout(300000);
          const cp = `TC-B2C61-${tipo}-019`;
          const correo = tk(testData, 'SIN_DIRECCION_USER').split(' / ')[0];
          const sku = tk(testData, 'SKU_VALID_001');
          const ffl = ff === 'Desktop' ? 'desktop' : 'mobile';
          const home = new HomePage(page);
          await home.goto();
          await home.cookies.aceptarSiAparece();
          await conCandado(correo, async () => {
            if (ff === 'Desktop') {
              await loginConOtp(page, correo);
            } else {
              await loginMobile(page, correo);
            }
          });
          await page.goto('/', { waitUntil: 'domcontentloaded' });
          await page.waitForTimeout(3000);
          await capturarEvidencia(page, cp, 3, 'Store Locator sin dirección ni tienda');
          const header = await txt(page.locator('body'));
          test.info().annotations.push({ type: 'header', description: header.slice(0, 200) });
          await buscar(page, ffl, sku);
          const sh = ShelfProducto.porEnlaceOImagen(page, sku);
          const errorSrp = page.getByText(/SRP-012/);
          for (let i = 0; i < 2 && (await errorSrp.isVisible().catch(() => false)); i++) {
            await capturarEvidencia(page, cp, 4, 'la búsqueda devuelve error SRP-012 (intento ' + (i + 1) + ')');
            await page.getByRole('button', { name: /reintentar/i }).click();
            await page.waitForTimeout(6000);
          }
          if (await errorSrp.isVisible().catch(() => false)) {
            test.info().annotations.push({ type: 'srp-012', description: 'La búsqueda del SKU con sesión sin dirección responde SRP-012; se agrega desde su PDP' });
            const pdp = new PDPPage(page);
            await pdp.abrir(sku);
            await pdp.agregarVisible.click({ timeout: 30000 });
            await page.waitForTimeout(3000);
          } else {
            await sh.agregar.click({ timeout: 30000 });
            await sh.esperarCantidad(1);
          }
          await capturarEvidencia(page, cp, 4, 'producto agregado');
          await page.goto(tk(testData, 'CART_URL'), { waitUntil: 'domcontentloaded' });
          const carro = new CarroPage(page);
          await carro.botonContinuarEntrega.waitFor({ state: 'visible', timeout: 30000 });
          await capturarEvidencia(page, cp, 5, 'carro');
          await carro.botonContinuarEntrega.click();
          await page.waitForTimeout(3000);
          if (await carro.modalSugeridos.isVisible().catch(() => false)) await carro.continuarSugeridos.click();
          await page.waitForTimeout(4000);
          await capturarEvidencia(page, cp, 7, 'intento de avanzar sin dirección ni tienda');
          const url = page.url();
          const body = await txt(page.locator('body'));
          test.info().annotations.push({ type: 'tras-continuar', description: `${new URL(url).pathname} :: ${body.slice(0, 400)}` });
          expect(url, 'no llega al pago').not.toMatch(/checkout\/(pago|payment)/);
          expect(body, 'solicita dirección o tienda').toMatch(/direcci[oó]n|tienda|elige/i);
        });

        test(`TC-B2C61-${tipo}-022 · Con retiro en tienda el stock mostrado corresponde a la tienda de retiro (${ff})`, { tag: '@otp' }, async ({ page, testData }) => {
          test.setTimeout(300000);
          const cp = `TC-B2C61-${tipo}-022`;
          const correo = tk(testData, 'USER_AUTH_001').split(' / ')[0];
          const sku = tk(testData, 'SKU_STOCK_SOLO_TIENDA_RETIRO_001');
          const tienda = tk(testData, 'TIENDA_RETIRO_001');
          const ffl = ff === 'Desktop' ? 'desktop' : 'mobile';
          const home = new HomePage(page);
          await home.goto();
          await home.cookies.aceptarSiAparece();
          await conCandado(correo, async () => {
            if (ff === 'Desktop') await loginConOtp(page, correo);
            else await loginMobile(page, correo);

            // Precondición: carro vacío.
            const carro = new CarroPage(page);
            await carro.goto();
            await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
            if (await carro.botonVaciarCarro.isVisible().catch(() => false)) await carro.vaciar();

            // Precondición: método de entrega activo = Retiro en tienda en {TIENDA_RETIRO_001}.
            await home.goto();
            await home.header.storeLocator.click();
            const modal = await new MetodoEntregaModal(page).esperarAbierto();
            await modal.tabRetiroEnTienda.click();
            const desde = marcaOtp();
            await modal.elegirTienda(tienda);
            // Cambiar de tienda con sesión puede pedir «Autenticación requerida» (OTP) o avisar que algunos productos podrían agotarse.
            const agotarse = new AgotarseModal(page);
            const fin = Date.now() + 30000;
            while (Date.now() < fin) {
              if (await modal.modalOtp.isVisible().catch(() => false)) {
                const login = new LoginModal(page);
                await login.escribirCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
                await modal.modalOtp.waitFor({ state: 'hidden', timeout: 30000 });
              }
              if (await agotarse.botonSi.isVisible().catch(() => false)) await agotarse.botonSi.click();
              if (await home.header.storeLocator.filter({ hasText: new RegExp(tienda.replace(/^unimarc\s+/i, ''), 'i') }).isVisible().catch(() => false)) break;
              await page.waitForTimeout(700);
            }
          });
          await expect(home.header.storeLocator, `retiro en ${tienda} activo`).toContainText(new RegExp(tienda.replace(/^unimarc\s+/i, ''), 'i'), { timeout: 30000 });
          await capturarEvidencia(page, cp, 0, `retiro en ${tienda} activo`);

          // Pasos 1-2: busca el SKU.
          await buscar(page, ffl, sku);
          const sh = ShelfProducto.porEnlaceOImagen(page, sku);
          await sh.root.scrollIntoViewIfNeeded().catch(() => {});
          await capturarEvidencia(page, cp, 2, 'resultado de búsqueda');
          // Pasos 3-5: abre la PDP y revisa la disponibilidad.
          const pdp = new PDPPage(page);
          await pdp.abrir(sku);
          await page.waitForTimeout(2000);
          await pdp.capturarEvidencia(cp, 5, `PDP con retiro en ${tienda}`);
          await expect(pdp.agregarVisible, '"Agregar" visible').toBeVisible({ timeout: 20000 });
          await expect(pdp.agregarVisible, '"Agregar" habilitado').toBeEnabled();
          expect(await txt(pdp.core), 'sin etiqueta de no disponible').not.toMatch(NO_DISP);
          await pdp.capturarEvidencia(cp);
        });
      });
    }
  });
});

// --- Contenido de Page Designer por segmento de tienda (CA1–CA4) -------------------------------

/**
 * Landing {PD_LANDING_SEGMENTO_URL}: cada contenido QA es el título (h2) de un banner propio. El
 * default «QA B2C-61» es prefijo de los otros, por eso se compara línea por línea y no con includes.
 */
async function contenidosLanding(page: Page, url: string, recargar = true): Promise<string[]> {
  if (recargar) await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(3000);
  // Un invitado que confirma tienda puede quedar con el login abierto encima: no es parte del caso.
  await page.keyboard.press('Escape').catch(() => {});
  const lineas = (await page.locator('main').innerText().catch(() => page.locator('body').innerText())).split('\n').map((l) => l.trim());
  return [...new Set(lineas.filter((l) => /^QA B2C-61\b/.test(l)))];
}

async function capturarLanding(page: Page, cp: string, paso: number, etiqueta: string): Promise<void> {
  await page.getByRole('heading', { name: /^QA B2C-61/ }).first().scrollIntoViewIfNeeded().catch(() => {});
  await page.evaluate(() => window.scrollBy(0, -120)).catch(() => {});
  await capturarEvidencia(page, cp, paso, etiqueta);
}

function anotarLanding(vistos: string[], momento: string): void {
  test.info().annotations.push({ type: `landing ${momento}`, description: vistos.join(' | ') || '(ningún contenido QA)' });
}

/** Store Locator desde la página actual (sin pasar por el Home), para "revisar la landing sin recargar". */
async function abrirStoreLocatorAqui(page: Page): Promise<MetodoEntregaModal> {
  await new HomePage(page).header.storeLocator.click();
  return new MetodoEntregaModal(page).esperarAbierto();
}

/** Despacho como invitado a otra dirección desde el modal abierto; con carro vacío no hay modal de agotarse. */
async function invitadoADireccion(page: Page, m: MetodoEntregaModal, direccion: string): Promise<void> {
  const numero = direccion.match(/\d+/)?.[0] ?? '';
  await m.elegirSugerencia(direccion, new RegExp(`(?<!\\d)${numero}(?!\\d)`));
  const continuar = m.confirmacionPin.getByRole('button', { name: /continuar con detalles de la direcci[óo]n/i });
  const agregar = m.confirmacionPin.getByRole('button', { name: /^agregar direcci[óo]n$/i });
  await continuar.or(agregar).first().waitFor({ state: 'visible', timeout: 30000 });
  if (await continuar.isVisible()) await continuar.click();
  await agregar.click();
}

/**
 * Tras un cambio de método de entrega con sesión: responde el OTP de «Autenticación requerida», acepta
 * «Algunos productos podrían agotarse» y, si se pide, «Continuar con esta dirección» del modal sin
 * horarios, hasta que `listo()` sea verdadero o aparezca «Aún no llegamos a esta dirección».
 */
async function resolverCambio(page: Page, m: MetodoEntregaModal, correo: string, desde: Date, listo: () => Promise<boolean>, eventos: string[]): Promise<void> {
  const agotarse = new AgotarseModal(page);
  const sinHorarios = page.getByRole('dialog').filter({ hasText: /por ahora no hay horarios/i }).locator('visible=true').first();
  let otp = 0;
  const fin = Date.now() + 90000;
  while (Date.now() < fin) {
    if (await m.modalOtp.isVisible().catch(() => false)) {
      const login = new LoginModal(page);
      await login.escribirCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
      await m.modalOtp.waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
      eventos.push('otp'); otp++; desde = marcaOtp();
    }
    if (await agotarse.botonSi.isVisible().catch(() => false)) { await agotarse.botonSi.click(); eventos.push('agotarse'); }
    if (await sinHorarios.isVisible().catch(() => false)) { eventos.push('sin-horarios'); return; }
    if (await m.modalSinCobertura.isVisible().catch(() => false)) { eventos.push('sin-cobertura'); return; }
    if (await listo()) return;
    await page.waitForTimeout(700);
  }
}

test.describe('B2C-61 — Contenido por segmento de tienda (invitado)', () => {
  test.describe.configure({ timeout: 420000 });
  for (const [tipo, vp, ff] of [['D', DESKTOP, 'Desktop'], ['M', MOBILE, 'Mobile']] as const) {
    test.describe(`${ff} segmentos`, () => {
      test.use(vp);

      test(`TC-B2C61-${tipo}-001 · Al setear una dirección se muestra el contenido del segmento de su tienda (${ff})`, async ({ page, testData }) => {
        const cp = `TC-B2C61-${tipo}-001`;
        await conDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        await capturarEvidencia(page, cp, 5, 'dirección confirmada');
        const vistos = await contenidosLanding(page, tk(testData, 'PD_LANDING_SEGMENTO_URL'));
        anotarLanding(vistos, 'con la dirección');
        await capturarLanding(page, cp, 6, 'landing de segmentos');
        expect(vistos, `muestra {CONTENIDO_SEGMENTO_A}`).toContain(tk(testData, 'CONTENIDO_SEGMENTO_A'));
      });

      test(`TC-B2C61-${tipo}-002 · Si el segmento de la tienda no tiene contenido se muestra el contenido por defecto (${ff})`, async ({ page, testData }) => {
        const cp = `TC-B2C61-${tipo}-002`;
        await conDireccion(page, tk(testData, 'DIRECCION_TIENDA_SIN_SEGMENTO'));
        await capturarEvidencia(page, cp, 5, 'dirección confirmada');
        const vistos = await contenidosLanding(page, tk(testData, 'PD_LANDING_SEGMENTO_URL'));
        anotarLanding(vistos, 'con la dirección');
        await capturarLanding(page, cp, 6, 'landing de segmentos');
        expect(vistos, 'muestra {CONTENIDO_DEFAULT}').toContain(tk(testData, 'CONTENIDO_DEFAULT'));
        expect(vistos, 'no muestra {CONTENIDO_SEGMENTO_A}').not.toContain(tk(testData, 'CONTENIDO_SEGMENTO_A'));
        expect(vistos, 'no muestra {CONTENIDO_SEGMENTO_B}').not.toContain(tk(testData, 'CONTENIDO_SEGMENTO_B'));
      });

      test(`TC-B2C61-${tipo}-003 · Sin tienda asignada se muestra el contenido por defecto (${ff})`, async ({ page, testData }) => {
        const cp = `TC-B2C61-${tipo}-003`;
        const vistos = await contenidosLanding(page, tk(testData, 'PD_LANDING_SEGMENTO_URL'));
        anotarLanding(vistos, 'sin tienda');
        await new HomePage(page).cookies.aceptarSiAparece();
        await capturarLanding(page, cp, 1, 'landing sin tienda');
        expect(vistos, 'muestra {CONTENIDO_DEFAULT}').toContain(tk(testData, 'CONTENIDO_DEFAULT'));
        expect(vistos, 'no muestra {CONTENIDO_SEGMENTO_A}').not.toContain(tk(testData, 'CONTENIDO_SEGMENTO_A'));
        expect(vistos, 'no muestra {CONTENIDO_SEGMENTO_B}').not.toContain(tk(testData, 'CONTENIDO_SEGMENTO_B'));
      });

      test(`TC-B2C61-${tipo}-004 · Al cambiar a otra tienda el contenido cambia en la siguiente carga de página (${ff})`, async ({ page, testData }) => {
        const cp = `TC-B2C61-${tipo}-004`;
        const url = tk(testData, 'PD_LANDING_SEGMENTO_URL');
        const A = tk(testData, 'CONTENIDO_SEGMENTO_A'), B = tk(testData, 'CONTENIDO_SEGMENTO_B');
        await conDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        const v1 = await contenidosLanding(page, url);
        anotarLanding(v1, 'paso 2');
        await capturarLanding(page, cp, 2, 'landing con la dirección activa');
        expect(v1, 'paso 2: muestra {CONTENIDO_SEGMENTO_A}').toContain(A);
        const m = await abrirStoreLocatorAqui(page);
        await invitadoADireccion(page, m, tk(testData, 'DIRECCION_OTRA_TIENDA'));
        await m.root.waitFor({ state: 'hidden', timeout: 45000 }).catch(() => {});
        const v2 = await contenidosLanding(page, url, false);
        anotarLanding(v2, 'sin recargar');
        await capturarLanding(page, cp, 5, 'landing sin recargar');
        expect(v2, 'sin recargar sigue {CONTENIDO_SEGMENTO_A}').toContain(A);
        const v3 = await contenidosLanding(page, url);
        anotarLanding(v3, 'al recargar');
        await capturarLanding(page, cp, 6, 'landing al volver a cargar');
        expect(v3, 'al recargar muestra {CONTENIDO_SEGMENTO_B}').toContain(B);
      });

      test(`TC-B2C61-${tipo}-005 · Al cambiar a una dirección sin cobertura se activa Sin cobertura sin re-asignar segmento (${ff})`, async ({ page, testData }) => {
        const cp = `TC-B2C61-${tipo}-005`;
        await conDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        const home = new HomePage(page);
        await home.goto();
        await home.header.storeLocator.click();
        const m = await new MetodoEntregaModal(page).esperarAbierto();
        await invitadoADireccion(page, m, tk(testData, 'DIRECCION_SIN_COBERTURA'));
        await expect(m.modalSinCobertura, 'modal «Aún no llegamos a esta dirección»').toBeVisible({ timeout: 45000 });
        await capturarEvidencia(page, cp, 6, 'modal sin cobertura');
        await m.modalSinCobertura.getByRole('button', { name: /^close$|^cerrar$/i }).first().click().catch(async () => page.keyboard.press('Escape'));
        await page.waitForTimeout(2000);
        const vistos = await contenidosLanding(page, tk(testData, 'PD_LANDING_SEGMENTO_URL'));
        anotarLanding(vistos, 'tras sin cobertura');
        await capturarLanding(page, cp, 8, 'landing tras cerrar sin cobertura');
        expect(vistos, 'sigue {CONTENIDO_SEGMENTO_A}').toContain(tk(testData, 'CONTENIDO_SEGMENTO_A'));
      });

      test(`TC-B2C61-${tipo}-006 · El segmento del invitado persiste al navegar durante la sesión (${ff})`, async ({ page, testData }) => {
        const cp = `TC-B2C61-${tipo}-006`;
        await conDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        const home = new HomePage(page);
        await home.goto();
        // Paso 2: una PLP (la primera categoría enlazada desde el Home).
        const cat = page.locator('a[href*="/category/"]').locator('visible=true').first();
        await cat.click();
        await page.waitForURL(/\/category\//, { timeout: 30000 });
        await page.waitForTimeout(3000);
        await capturarEvidencia(page, cp, 2, 'PLP');
        const vistos = await contenidosLanding(page, tk(testData, 'PD_LANDING_SEGMENTO_URL'));
        anotarLanding(vistos, 'tras navegar');
        await capturarLanding(page, cp, 3, 'landing tras navegar');
        expect(vistos, 'sigue {CONTENIDO_SEGMENTO_A}').toContain(tk(testData, 'CONTENIDO_SEGMENTO_A'));
      });

      test(`TC-B2C61-${tipo}-018 · Al cambiar a una tienda válida sin segmento configurado se aplica el contenido por defecto (${ff})`, async ({ page, testData }) => {
        const cp = `TC-B2C61-${tipo}-018`;
        const url = tk(testData, 'PD_LANDING_SEGMENTO_URL');
        const A = tk(testData, 'CONTENIDO_SEGMENTO_A');
        const sinSeg = tk(testData, 'DIRECCION_TIENDA_SIN_SEGMENTO');
        await conDireccion(page, tk(testData, 'DIRECCION_DESPACHO_001'));
        const v1 = await contenidosLanding(page, url);
        anotarLanding(v1, 'paso 2');
        await capturarLanding(page, cp, 2, 'landing con la dirección activa');
        expect(v1, 'paso 2: muestra {CONTENIDO_SEGMENTO_A}').toContain(A);
        const m = await abrirStoreLocatorAqui(page);
        await invitadoADireccion(page, m, sinSeg);
        await m.root.waitFor({ state: 'hidden', timeout: 45000 }).catch(() => {});
        await capturarEvidencia(page, cp, 6, 'dirección sin segmento seteada');
        expect(await m.modalSinCobertura.isVisible().catch(() => false), 'sin modal «Aún no llegamos»').toBe(false);
        await expect(new HomePage(page).header.storeLocator, 'la dirección queda seteada').toContainText(new RegExp(sinSeg.split(',')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/u/g, '[uú]'), 'i'), { timeout: 20000 });
        const v2 = await contenidosLanding(page, url);
        anotarLanding(v2, 'al recargar');
        await capturarLanding(page, cp, 7, 'landing al volver a cargar');
        expect(v2, 'muestra {CONTENIDO_DEFAULT}').toContain(tk(testData, 'CONTENIDO_DEFAULT'));
        expect(v2, 'no muestra {CONTENIDO_SEGMENTO_A}').not.toContain(A);
      });
    });
  }
});

test.describe('B2C-61 — Contenido por segmento de tienda (logueado)', () => {
  for (const [tipo, vp, ff] of [['D', DESKTOP, 'Desktop'], ['M', MOBILE, 'Mobile']] as const) {
    test.describe(`${ff} segmentos logueado`, () => {
      test.use(vp);

      /** Login + carro vacío + método de entrega de partida (precondición de cada caso). */
      async function preparar(page: Page, correo: string, inicio: { despacho?: string; retiro?: string }): Promise<{ home: HomePage }> {
        const home = new HomePage(page);
        await home.goto();
        await home.cookies.aceptarSiAparece();
        if (ff === 'Desktop') await loginConOtp(page, correo);
        else await loginMobile(page, correo);
        const carro = new CarroPage(page);
        await carro.goto();
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        if (await carro.botonVaciarCarro.isVisible().catch(() => false)) await carro.vaciar();
        await home.goto();
        const objetivo = (inicio.despacho ?? inicio.retiro)!.split(',')[0].replace(/^unimarc\s+/i, '');
        const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // En Mobile el header muestra la ETIQUETA de la dirección guardada («Casa»), no la calle.
        let activo = home.header.storeLocator.filter({ hasText: new RegExp(esc(objetivo), 'i') });
        if (await activo.isVisible().catch(() => false)) return { home };
        await home.header.storeLocator.click();
        const m = await new MetodoEntregaModal(page).esperarAbierto();
        const desde = marcaOtp();
        if (inicio.retiro) {
          await m.tabRetiroEnTienda.click();
          await m.elegirTienda(inicio.retiro);
        } else {
          await m.tabDespachoDomicilio.click();
          const g = (await m.direccionesGuardadas()).find((x) => x.direccion.toLowerCase().startsWith(objetivo.toLowerCase()));
          if (g) activo = home.header.storeLocator.filter({ hasText: new RegExp(`${esc(objetivo)}|^\\s*${esc(g.etiqueta)}(?=\\s|Desde|$)`, 'i') });
          if (g) {
            await m.elegirGuardada(g.etiqueta);
            await m.root.getByRole('button', { name: /^confirmar/i }).locator('visible=true').first().click({ timeout: 8000 }).catch(() => {});
          } else {
            const numero = inicio.despacho!.match(/\d+/)?.[0] ?? '';
            await m.agregarDireccion(inicio.despacho!, new RegExp(`(?<!\\d)${numero}(?!\\d)`));
          }
        }
        await resolverCambio(page, m, correo, desde, () => activo.isVisible().catch(() => false), []);
        await expect(activo, `método de entrega de partida: ${objetivo}`).toBeVisible({ timeout: 30000 });
        return { home };
      }

      test(`TC-B2C61-${tipo}-007 · El segmento del logueado persiste en su perfil durante la sesión (${ff})`, { tag: '@otp' }, async ({ page, testData }) => {
        test.setTimeout(360000);
        const cp = `TC-B2C61-${tipo}-007`;
        const correo = tk(testData, 'USER_AUTH_001').split(' / ')[0];
        await conCandado(correo, async () => {
          await preparar(page, correo, { despacho: tk(testData, 'DIRECCION_DESPACHO_001') });
          await capturarEvidencia(page, cp, 1, 'sesión con la dirección de la cuenta');
          const cat = page.locator('a[href*="/category/"]').locator('visible=true').first();
          await cat.click();
          await page.waitForURL(/\/category\//, { timeout: 30000 });
          await page.waitForTimeout(3000);
          await capturarEvidencia(page, cp, 2, 'PLP');
          const vistos = await contenidosLanding(page, tk(testData, 'PD_LANDING_SEGMENTO_URL'));
          anotarLanding(vistos, 'tras navegar');
          await capturarLanding(page, cp, 3, 'landing tras navegar');
          expect(vistos, 'muestra {CONTENIDO_SEGMENTO_A}').toContain(tk(testData, 'CONTENIDO_SEGMENTO_A'));
        });
      });

      test(`TC-B2C61-${tipo}-020 · Al pasar de retiro en tienda a despacho a domicilio se asigna el segmento de la tienda abastecedora (${ff})`, { tag: '@otp' }, async ({ page, testData }) => {
        test.setTimeout(420000);
        const cp = `TC-B2C61-${tipo}-020`;
        const correo = tk(testData, 'USER_AUTH_001').split(' / ')[0];
        const url = tk(testData, 'PD_LANDING_SEGMENTO_URL');
        const dir = tk(testData, 'DIRECCION_DESPACHO_001');
        await conCandado(correo, async () => {
          await preparar(page, correo, { retiro: tk(testData, 'TIENDA_RETIRO_001') });
          const v1 = await contenidosLanding(page, url);
          anotarLanding(v1, 'paso 2');
          await capturarLanding(page, cp, 2, 'landing con retiro activo');
          expect(v1, 'paso 2: muestra {CONTENIDO_SEGMENTO_RETIRO}').toContain(tk(testData, 'CONTENIDO_SEGMENTO_RETIRO'));
          const m = await abrirStoreLocatorAqui(page);
          await m.tabDespachoDomicilio.click();
          const calle = dir.split(',')[0];
          const g = (await m.direccionesGuardadas()).find((x) => x.direccion.toLowerCase().startsWith(calle.toLowerCase()));
          expect(g, `${dir} es una dirección guardada de la cuenta`).toBeTruthy();
          const desde = marcaOtp();
          await m.elegirGuardada(g!.etiqueta);
          await m.root.getByRole('button', { name: /^confirmar/i }).locator('visible=true').first().click({ timeout: 8000 }).catch(() => {});
          const eventos: string[] = [];
          const activo = new HomePage(page).header.storeLocator.filter({ hasText: new RegExp(`${calle}|^\\s*${g!.etiqueta}(?=\\s|Desde|$)`, 'i') });
          await resolverCambio(page, m, correo, desde, () => activo.isVisible().catch(() => false), eventos);
          test.info().annotations.push({ type: 'eventos', description: eventos.join(',') || 'ninguno' });
          await capturarEvidencia(page, cp, 5, 'despacho a la dirección guardada');
          await expect(activo, 'la dirección queda activa').toBeVisible({ timeout: 30000 });
          expect(eventos, 'sin pedir OTP').not.toContain('otp');
          const v2 = await contenidosLanding(page, url);
          anotarLanding(v2, 'al recargar');
          await capturarLanding(page, cp, 6, 'landing al volver a cargar');
          expect(v2, 'muestra {CONTENIDO_SEGMENTO_A}').toContain(tk(testData, 'CONTENIDO_SEGMENTO_A'));
        });
      });

      for (const [n, titulo, destino] of [
        ['021', 'Al pasar de despacho a domicilio a retiro en tienda se asigna el segmento de la tienda de retiro', 'retiro'],
        ['023', 'Al elegir una tienda de retiro sin cobertura se activa Sin cobertura sin re-asignar segmento', 'sin-cobertura'],
        ['024', 'Al continuar con una dirección de despacho sin horarios se asigna el segmento de su tienda abastecedora', 'sin-sla'],
      ] as const) {
        test(`TC-B2C61-${tipo}-${n} · ${titulo} (${ff})`, { tag: '@otp' }, async ({ page, testData }) => {
          test.setTimeout(420000);
          const cp = `TC-B2C61-${tipo}-${n}`;
          const correo = tk(testData, 'USER_AUTH_001').split(' / ')[0];
          const url = tk(testData, 'PD_LANDING_SEGMENTO_URL');
          const A = tk(testData, 'CONTENIDO_SEGMENTO_A');
          await conCandado(correo, async () => {
            await preparar(page, correo, { despacho: tk(testData, 'DIRECCION_DESPACHO_001') });
            const v1 = await contenidosLanding(page, url);
            anotarLanding(v1, 'paso 2');
            await capturarLanding(page, cp, 2, 'landing con despacho activo');
            expect(v1, 'paso 2: muestra {CONTENIDO_SEGMENTO_A}').toContain(A);
            const m = await abrirStoreLocatorAqui(page);
            const desde = marcaOtp();
            let objetivo: string;
            if (destino === 'sin-sla') {
              const dir = tk(testData, 'DIRECCION_SIN_SLA');
              objetivo = dir.split(',')[0];
              await m.tabDespachoDomicilio.click();
              await m.agregarDireccion(dir, new RegExp(`(?<!\\d)${dir.match(/\d+/)![0]}(?!\\d)`));
            } else {
              const tienda = tk(testData, destino === 'retiro' ? 'TIENDA_RETIRO_001' : 'TIENDA_RETIRO_SIN_COBERTURA');
              objetivo = tienda.replace(/^unimarc\s+/i, '');
              await m.tabRetiroEnTienda.click();
              await m.elegirTienda(tienda);
            }
            const eventos: string[] = [];
            const activo = new HomePage(page).header.storeLocator.filter({ hasText: new RegExp(objetivo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') });
            await resolverCambio(page, m, correo, desde, () => activo.isVisible().catch(() => false), eventos);
            test.info().annotations.push({ type: 'eventos', description: eventos.join(',') || 'ninguno' });
            if (destino === 'sin-cobertura') {
              await capturarEvidencia(page, cp, 8, 'modal sin cobertura');
              expect(eventos, 'flujo Sin cobertura (B2C-123)').toContain('sin-cobertura');
              await m.modalSinCobertura.getByRole('button', { name: /^close$|^cerrar$/i }).first().click().catch(async () => page.keyboard.press('Escape'));
            } else if (destino === 'sin-sla') {
              await capturarEvidencia(page, cp, 8, 'modal sin horarios');
              expect(eventos, 'modal «Por ahora no hay horarios disponibles»').toContain('sin-horarios');
              await page.getByRole('button', { name: /continuar con esta direcci[óo]n/i }).click();
              const fin = Date.now() + 60000;
              while (Date.now() < fin && !(await activo.isVisible().catch(() => false))) {
                await resolverCambio(page, m, correo, new Date(Date.now() - 5000), () => activo.isVisible().catch(() => false), eventos);
                await page.waitForTimeout(500);
              }
              await capturarEvidencia(page, cp, 9, 'dirección sin horarios seteada');
              await expect(new HomePage(page).header.storeLocator, 'aviso «Dirección sin horarios disponibles»').toContainText(/sin horarios disponibles/i, { timeout: 30000 });
            } else {
              await capturarEvidencia(page, cp, 7, 'retiro en tienda activo');
              await expect(activo, 'retiro en tienda activo').toBeVisible({ timeout: 30000 });
            }
            await page.waitForTimeout(2000);
            const v2 = await contenidosLanding(page, url);
            anotarLanding(v2, 'al recargar');
            await capturarLanding(page, cp, 10, 'landing al volver a cargar');
            if (destino === 'retiro') {
              expect(v2, 'muestra {CONTENIDO_SEGMENTO_RETIRO}').toContain(tk(testData, 'CONTENIDO_SEGMENTO_RETIRO'));
              expect(v2, 'no muestra {CONTENIDO_SEGMENTO_A}').not.toContain(A);
            } else if (destino === 'sin-cobertura') {
              expect(v2, 'sigue {CONTENIDO_SEGMENTO_A}').toContain(A);
            } else {
              expect(v2, 'muestra {CONTENIDO_SEGMENTO_SIN_SLA}').toContain(tk(testData, 'CONTENIDO_SEGMENTO_SIN_SLA'));
            }
          });
        });
      }
    });
  }
});

async function t(s: ShelfProducto): Promise<string> {
  return (await s.texto()).replace(/\s+/g, ' ');
}
