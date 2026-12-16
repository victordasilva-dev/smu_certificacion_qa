import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { LoadedTestData } from './support/testData';
import { DESKTOP, MOBILE } from './support/viewports';
import { CarroPage } from './pages/CarroPage';
import { ShelfCarro } from './pages/ShelfCarro';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { LoginModal } from './pages/LoginModal';
import { esperarOtp, marcaOtp } from './support/otp';
import { loginConOtp } from './support/loginOtp';
import { pasoBM } from './support/pasoBM';
import { exigirVisible } from './support/precondicion';
import { CarroSecciones } from './pages/CarroSecciones';
import { EstanDeVueltaModal } from './pages/EstanDeVueltaModal';
import { PDPPage } from './pages/PDPPage';
import { RetiroEnTienda } from './pages/RetiroEnTienda';
import { AgotarseModal } from './pages/AgotarseModal';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';

/**
 * B2C-46 — Modal "Están de vuelta" (productos no disponibles que recuperan stock).
 *
 * D/M-007: invitado con un carro sin no disponibles. D/M-006 (2026-10-14): lo mismo con sesión
 * iniciada con {USER_AUTH_001} (correo + OTP); la sesión se reutiliza de `.qa/auth/b148-user.json`
 * y solo se pide un OTP si venció. D/M-005 sigue sin `test()`: {SKU_NO_DISPONIBLE} tiene stock en
 * {TIENDA_SIN_STOCK} (Bloqueado Data, como en B2C-39). D/M-001…004 necesitan BM: Fuera de alcance.
 *
 * 2026-12-11: D-001…005, M-005, D/M-008 cambian el stock en BM con `pasoBM` (support/pasoBM.ts): el spec
 * pide la acción y el agente la hace en {INVENTORY_LIST_TIENDA_RESTOCK} con playwright-cli (Authenticator).
 * Un ítem solo queda «no disponible» si se baja su stock con el ítem ya en el carro: cambiar de tienda lo
 * quita del carro (2026-12-10). Por eso cada caso fija primero la tienda, arma el carro con stock, baja a
 * 0, comprueba la sección de no disponibles y recién ahí repone. Llevan `@bm` (en CI se saltan).
 *
 * 2026-12-14: D-001/003/004 corren también en Mobile (M-001/003/004). reponer() espera 45 s extra tras ver
 * stock en la PDP: el carro va atrás de la PDP y entrando enseguida no detecta el restock.
 */

const SESION = path.resolve('.qa/auth/b148-user.json');

function correo(testData: LoadedTestData): string {
  return token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
}

/** Deja la `page` con sesión de {USER_AUTH_001}: la guardada si sigue vigente, si no correo + OTP. */
async function asegurarSesion(page: Page, testData: LoadedTestData): Promise<void> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  if (await home.header.saludo.waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false)) return;
  const login = new LoginModal(page);
  const desde = marcaOtp();
  await login.pedirCodigo(correo(testData));
  await login.ingresarCodigo(await esperarOtp(correo(testData), desde, { digitos: 6 }));
  await expect(home.header.saludo).toBeVisible({ timeout: 30000 });
  await page.context().storageState({ path: SESION });
}

// ---------------------------------------------------------------- restock (D-001…005, M-005, D/M-008)

function declarado(testData: LoadedTestData, nombre: string): string {
  const v = token(testData, nombre);
  if (!v) throw new Error(`Falta {${nombre}} en el Excel de data: el TC lo declara en su Test data`);
  return v;
}

/** Sesión de la cuenta del token: storageState guardado si sigue vigente; si no, correo + OTP. */
async function sesionDe(page: Page, testData: LoadedTestData, tokenCuenta: string, archivo: string): Promise<void> {
  const correo = declarado(testData, tokenCuenta).split('/')[0].trim();
  const ruta = path.resolve(archivo);
  if (fs.existsSync(ruta)) {
    const estado = JSON.parse(fs.readFileSync(ruta, 'utf-8'));
    await page.context().addCookies(estado.cookies ?? []);
    const ls = (estado.origins ?? [])[0]?.localStorage ?? [];
    if (ls.length) {
      await page.addInitScript((items: { name: string; value: string }[]) => {
        if (sessionStorage.getItem('__b46_ls')) return;
        for (const { name, value } of items) localStorage.setItem(name, value);
        sessionStorage.setItem('__b46_ls', '1');
      }, ls);
    }
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  const login = new LoginModal(page);
  if (!(await home.header.saludo.isVisible().catch(() => false)) && (await login.disparador.first().isVisible().catch(() => false))) {
    await loginConOtp(page, correo);
  }
  await login.descartarPasskey();
  await expect(home.header.saludo, `sesión iniciada con ${tokenCuenta}`).toBeVisible({ timeout: 30000 });
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  await page.context().storageState({ path: ruta });
}

/** Retiro en la tienda del token (si el header ya la muestra, no hace nada). Con sesión pide OTP. */
async function fijarRetiro(page: Page, testData: LoadedTestData, tokenTienda: string, tokenCuenta?: string): Promise<void> {
  const tienda = declarado(testData, tokenTienda);
  const corto = tienda.replace(/^unimarc\s+/i, '');
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(2500);
  if (new RegExp(corto, 'i').test((await home.header.storeLocator.innerText().catch(() => '')) ?? '')) return;
  const retiro = new RetiroEnTienda(page);
  await home.header.storeLocator.click();
  await retiro.modal.esperarAbierto();
  await retiro.tab.click();
  await retiro.esperarListado();
  await retiro.elegirTienda(tienda);
  const desde = marcaOtp();
  await retiro.confirmarTienda();
  const agotarse = new AgotarseModal(page);
  if (await agotarse.root.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false)) await agotarse.botonSi.click();
  if (tokenCuenta) {
    const otp = new MetodoEntregaModal(page).modalOtp;
    if (await otp.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
      const correo = declarado(testData, tokenCuenta).split('/')[0].trim();
      await new LoginModal(page).escribirCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
      await otp.waitFor({ state: 'hidden', timeout: 30000 });
    }
  }
  await retiro.root.waitFor({ state: 'hidden', timeout: 60000 }).catch(() => {});
  await retiro.cerrarLoginSiAparece();
  await expect(home.header.storeLocator, `el header muestra ${tienda}`).toContainText(new RegExp(corto, 'i'), { timeout: 30000 });
}

/** Abre /cart; si el drawer «Están de vuelta» aparece, lo cierra y lo anota (solo para preparar). */
async function abrirCarroCerrandoModal(page: Page, motivo: string): Promise<CarroPage> {
  const modal = new EstanDeVueltaModal(page);
  const c = new CarroPage(page);
  await c.goto().catch(async () => { await modal.entendido(); await c.waitUntilReady(); });
  if (await modal.esperarAbierto(5000)) {
    test.info().annotations.push({ type: 'drawer «Están de vuelta»', description: `apareció ${motivo} y se cerró` });
    await modal.entendido();
  }
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  return c;
}

interface ItemCarro { sku: string; unidades?: number; peso?: RegExp }

/** Vacía el carro y agrega cada ítem (con stock); devuelve el nombre de cada SKU. */
async function armarCarro(page: Page, items: ItemCarro[]): Promise<Record<string, string>> {
  const carro = await abrirCarroCerrandoModal(page, 'al abrir el carro para armarlo');
  if (!(await carro.carroVacio.isVisible().catch(() => false))) await carro.vaciar();
  const nombres: Record<string, string> = {};
  for (const it of items) {
    const pdp = await new PDPPage(page).abrir(it.sku);
    nombres[it.sku] = (await pdp.nombreDelProducto.innerText()).trim();
    if (it.peso) await pdp.fijarPeso(it.peso);
    else await pdp.fijarCantidad(it.unidades ?? 1);
  }
  return nombres;
}

/**
 * El storefront tarda en reflejar un cambio de allocation de BM (2026-12-11: el carro siguió mostrando el
 * ítem como disponible justo después de bajar a 0). Se consulta la PDP —no el carro, que es lo que el caso
 * mide— hasta que muestre «Pronto disponible» (o deje de mostrarlo tras reponer).
 */
async function esperarStockEnPDP(page: Page, sku: string, sinStock: boolean): Promise<void> {
  const limite = Date.now() + Number(process.env.QA_STOCK_ESPERA_MS ?? 10 * 60_000);
  test.info().setTimeout(test.info().timeout + 10 * 60_000);
  const inicio = Date.now();
  for (;;) {
    const pdp = await new PDPPage(page).abrir(sku);
    const pronto = await pdp.prontoDisponible.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false);
    if (pronto === sinStock) {
      test.info().annotations.push({ type: 'stock en storefront', description: `${sku} ${sinStock ? 'sin stock' : 'con stock'} en la PDP a los ${Math.round((Date.now() - inicio) / 1000)} s` });
      return;
    }
    if (Date.now() > limite) throw new Error(`PRECONDICION_NO_DISPONIBLE: la PDP de ${sku} no reflejó el cambio de stock de BM (${sinStock ? 'sigue con stock' : 'sigue «Pronto disponible»'})`);
    await page.waitForTimeout(20000);
  }
}

/** Baja a 0 el stock del SKU en BM y comprueba que el carro lo muestre en «Productos no disponibles». */
async function dejarNoDisponible(page: Page, testData: LoadedTestData, cp: string, sku: string, nombre: string, paso: number): Promise<CarroSecciones> {
  await pasoBM({ lista: declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK'), sku, accion: '0', captura: `test-results/evidence/${cp}-p0${paso}-bm-stock-0.png` });
  await esperarStockEnPDP(page, sku, true);
  const sec = new CarroSecciones(page);
  let carro = await abrirCarroCerrandoModal(page, 'tras bajar el stock a 0 (antes de reponer)');
  // Invitado (2026-12-11): la PDP ya decía «Pronto disponible» y el carro seguía mostrándolo disponible a
  // los 30 s. Se recarga el carro hasta 5 min antes de dar la precondición por no cumplida.
  const inicio = Date.now();
  while (!(await sec.itemNoDisponible(nombre).isVisible().catch(() => false)) && Date.now() - inicio < 5 * 60_000) {
    await page.waitForTimeout(20000);
    carro = await abrirCarroCerrandoModal(page, 'al recargar el carro esperando el no disponible');
  }
  test.info().annotations.push({ type: 'carro', description: `no disponible visible tras ${Math.round((Date.now() - inicio) / 1000)} s de recargas` });
  await exigirVisible(sec.itemNoDisponible(nombre), `«${nombre}» (${sku}) no quedó en «Productos no disponibles» tras bajar su stock a 0`, 30000);
  await carro.capturarEvidencia(cp, paso, `precondición: ${nombre} no disponible`, { fullPage: true });
  return sec;
}

async function reponer(page: Page, testData: LoadedTestData, cp: string, sku: string, n: number | string, paso: number): Promise<void> {
  await pasoBM({ lista: declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK'), sku, accion: String(n), captura: `test-results/evidence/${cp}-p0${paso}-bm-restock.png` });
  await esperarStockEnPDP(page, sku, false);
  // 2026-12-14 (M-001/M-004): el carro va ~30 s atrás de la PDP (tardó 29 s en marcar el no disponible);
  // entrando apenas la PDP mostró stock, el carro seguía en «Pronto disponible» y no hubo modal. Se da ese margen.
  await page.waitForTimeout(Number(process.env.QA_CARRO_DESFASE_MS ?? 45_000));
}

/** Paso 1 del caso: entra al carro sin cerrar nada y espera el modal. */
async function entrarAlCarro(page: Page): Promise<{ carro: CarroPage; modal: EstanDeVueltaModal; abierto: boolean }> {
  const modal = new EstanDeVueltaModal(page);
  const carro = new CarroPage(page);
  await page.goto('/cart', { waitUntil: 'domcontentloaded' });
  const abierto = await modal.esperarAbierto(20000);
  return { carro, modal, abierto };
}

test.describe('B2C-46 — Están de vuelta con restock en BM', { tag: '@bm' }, () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test.describe('Sesión {USER_AUTH_001}', { tag: '@otp' }, () => {

      test('TC-B2C46-D-005 · Si ningún no disponible recuperó stock no se muestra el modal (Desktop)', async ({ page, testData }) => {
        const cp = 'TC-B2C46-D-005';
        await casoSinRestock(page, testData, cp);
      });

    });

    test('TC-B2C46-D-002 · Un invitado con productos repuestos también ve el modal Están de vuelta (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C46-D-002';
      test.setTimeout(600000);
      const sku = declarado(testData, 'SKU_UNITARIO');
      await fijarRetiro(page, testData, 'TIENDA_RESTOCK');
      await pasoBM({ lista: declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK'), sku, accion: '50' });
        await esperarStockEnPDP(page, sku, false);
      const nombres = await armarCarro(page, [{ sku: declarado(testData, 'SKU_VALID_001') }, { sku, unidades: 2 }]);
      await dejarNoDisponible(page, testData, cp, sku, nombres[sku], 1);
      await reponer(page, testData, cp, sku, 2, 2);

      const { carro, modal, abierto } = await entrarAlCarro(page);
      await carro.capturarEvidencia(cp, 3, 'modal al entrar al carro');
      expect(abierto, 'se muestra el modal «Están de vuelta»').toBe(true);
      await expect.soft(modal.subtitulo, 'subtítulo').toHaveText(/estos productos volvieron a estar disponibles,?\s*los agregamos a tu carro/i);
      await expect(modal.item(nombres[sku]), `${nombres[sku]} en la lista de recuperados`).toBeVisible();
      await carro.capturarEvidencia(cp);
    });
  });

  for (const [ff, vp, sufijo, L] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'D'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'M'],
  ] as const) {
    test.describe(`${ff} — sesión`, { tag: '@otp' }, () => {
      test.use(vp);

      if (L === 'M') {
        test(`TC-B2C46-M-005 · Si ningún no disponible recuperó stock no se muestra el modal (${sufijo})`, async ({ page, testData }) => {
          await casoSinRestock(page, testData, 'TC-B2C46-M-005');
        });
      }

      const cantidad = (n: number) => new RegExp(`(?<![\\d,.])${n}\\s*(un|unid)`, 'i'); // «…500 ml2 un.»: sin \b entre «l» y «2»

      test(`TC-B2C46-${L}-001 · Al ingresar al carro con productos repuestos se muestra el modal Están de vuelta (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C46-${L}-001`;
        test.setTimeout(600000);
        const sku = declarado(testData, 'SKU_UNITARIO');
        await sesionDe(page, testData, 'USER_AUTH_001', '.qa/auth/b46-user.json');
        await fijarRetiro(page, testData, 'TIENDA_RESTOCK', 'USER_AUTH_001');
        await pasoBM({ lista: declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK'), sku, accion: '50' });
        await esperarStockEnPDP(page, sku, false);
        const nombres = await armarCarro(page, [{ sku: declarado(testData, 'SKU_VALID_001') }, { sku, unidades: 2 }]);
        await dejarNoDisponible(page, testData, cp, sku, nombres[sku], 1);
        await reponer(page, testData, cp, sku, 2, 2);

        // Pasos 1-3 — entra al carro y revisa el modal.
        const { carro, modal, abierto } = await entrarAlCarro(page);
        await carro.capturarEvidencia(cp, 3, 'modal al entrar al carro');
        expect(abierto, 'se muestra el modal «Están de vuelta»').toBe(true);
        await modal.root.screenshot({ path: `test-results/evidence/${cp}-p03-modal-detalle.png` }).catch(() => {});
        await expect.soft(modal.titulo, 'título «Están de vuelta»').toBeVisible();
        await expect.soft(modal.subtitulo, 'subtítulo').toHaveText(/estos productos volvieron a estar disponibles,?\s*los agregamos a tu carro/i);
        await expect.soft(modal.botonCerrar, 'ícono X').toBeVisible();
        await expect.soft(modal.botonEntendido, 'botón «Entendido»').toHaveText(/entendido/i);
        const item = modal.item(nombres[sku]);
        await expect(item, `${nombres[sku]} en la lista de recuperados`).toBeVisible();
        await expect(item, 'cantidad disponible actual y unidad de medida').toContainText(cantidad(2));
        test.info().annotations.push({ type: 'modal', description: (await modal.root.innerText()).replace(/\s+/g, ' ').slice(0, 400) });
        await carro.capturarEvidencia(cp);
      });

      test(`TC-B2C46-${L}-004 · El modal Están de vuelta se muestra una sola vez en la sesión (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C46-${L}-004`;
        test.setTimeout(600000);
        const sku = declarado(testData, 'SKU_UNITARIO');
        await sesionDe(page, testData, 'USER_AUTH_001', '.qa/auth/b46-user.json');
        await fijarRetiro(page, testData, 'TIENDA_RESTOCK', 'USER_AUTH_001');
        await pasoBM({ lista: declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK'), sku, accion: '50' });
        await esperarStockEnPDP(page, sku, false);
        const nombres = await armarCarro(page, [{ sku: declarado(testData, 'SKU_VALID_001') }, { sku, unidades: 2 }]);
        await dejarNoDisponible(page, testData, cp, sku, nombres[sku], 1);
        await reponer(page, testData, cp, sku, 2, 2);

        // Pasos 1-3 — el modal aparece al entrar.
        const { carro, modal, abierto } = await entrarAlCarro(page);
        await carro.capturarEvidencia(cp, 3, 'modal «Están de vuelta»');
        expect(abierto, 'precondición del paso 4: el modal se muestra').toBe(true);
        // Paso 4 — Entendido.
        await modal.entendido();
        await expect(modal.botonEntendido, 'el modal se cierra').toBeHidden({ timeout: 10000 });
        await carro.capturarEvidencia(cp, 4, 'tras «Entendido»');
        // Paso 5 — Home y de vuelta al carro, en la misma sesión.
        const home = await new PaginaHabilitada(page).goto();
        await home.capturarEvidencia(cp, 5, 'Home');
        await new CarroPage(page).goto();
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(5000);
        await carro.capturarEvidencia(cp, 6, 'carro al volver');
        await expect(modal.rastro, 'el modal no se vuelve a mostrar').toHaveCount(0);
        await carro.capturarEvidencia(cp);
      });

      test(`TC-B2C46-${L}-003 · Un pesable repuesto se lista en el modal con su unidad de medida (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C46-${L}-003`;
        test.setTimeout(600000);
        const sku = declarado(testData, 'SKU_PESABLE');
        await sesionDe(page, testData, 'USER_AUTH_001', '.qa/auth/b46-user.json');
        await fijarRetiro(page, testData, 'TIENDA_RESTOCK', 'USER_AUTH_001');
        // El pesable se agrega por paquetes de 0,5 kg (la PDP cuenta «un.») y el carro lo muestra en kg
        // (2026-12-11: 11 paquetes = «5,5 kg.»): «1 kg» son 2 paquetes, y se comprueba en el carro.
        const nombres = await armarCarro(page, [{ sku: declarado(testData, 'SKU_VALID_001') }, { sku, unidades: 1 }]);
        // En el carro el pesable se ve en kg («2,0 kg.»); se ajusta con Sumar/Restar hasta 1 kg.
        await new CarroPage(page).goto();
        const unKg = /^\s*1(,0)?\s*kg\.?\s*$/i;
        const fila = page.locator('main div').filter({ has: page.getByRole('button', { name: `Eliminar ${nombres[sku]}`, exact: true }) }).filter({ hasText: /kg/i }).last();
        for (let i = 0; i < 10; i++) {
          const txt = ((await fila.getByText(/\d+([.,]\d+)?\s*kg/i).first().innerText().catch(() => '')) || '').trim();
          if (unKg.test(txt)) break;
          const kg = Number((txt.match(/[\d.,]+/)?.[0] ?? '0').replace(',', '.'));
          await fila.getByRole('button', { name: new RegExp(`^${kg > 1 ? 'restar' : 'sumar'} `, 'i') }).first().click();
          await page.waitForTimeout(2500);
        }
        await exigirVisible(page.locator('main').getByText(unKg).first(), `el carro no muestra «1 kg» de ${sku}`, 20000);
        await dejarNoDisponible(page, testData, cp, sku, nombres[sku], 1);
        await reponer(page, testData, cp, sku, 999, 2);

        const { carro, modal, abierto } = await entrarAlCarro(page);
        await carro.capturarEvidencia(cp, 3, 'modal al entrar al carro');
        expect(abierto, 'se muestra el modal «Están de vuelta»').toBe(true);
        await modal.root.screenshot({ path: `test-results/evidence/${cp}-p03-modal-detalle.png` }).catch(() => {});
        const item = modal.item(nombres[sku]);
        await expect(item, `${nombres[sku]} en la lista`).toBeVisible();
        await expect(item, 'cantidad y unidad de medida en kg').toContainText(/\d+([.,]\d+)?\s*kg/i);
        test.info().annotations.push({ type: 'modal', description: (await modal.root.innerText()).replace(/\s+/g, ' ').slice(0, 400) });
        await carro.capturarEvidencia(cp);
      });
      test(`TC-B2C46-${L}-008 · Con un restock parcial el modal Están de vuelta lista solo la cantidad repuesta (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C46-${L}-008`;
        test.setTimeout(600000);
        const sku = declarado(testData, 'SKU_RESTOCK_PARCIAL');
        const enCarro = Number(declarado(testData, 'CANTIDAD_CARRO_RESTOCK_PARCIAL'));
        const repuesto = Number(declarado(testData, 'STOCK_REPUESTO_RESTOCK_PARCIAL'));
        await sesionDe(page, testData, 'COMPRADOR_RESTOCK_PARCIAL_USER', '.qa/auth/b46-restock.json');
        await fijarRetiro(page, testData, 'TIENDA_RESTOCK', 'COMPRADOR_RESTOCK_PARCIAL_USER');
        await pasoBM({ lista: declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK'), sku, accion: '50' });
        await esperarStockEnPDP(page, sku, false);
        const nombres = await armarCarro(page, [{ sku, unidades: enCarro }]);
        await dejarNoDisponible(page, testData, cp, sku, nombres[sku], 1);
        await reponer(page, testData, cp, sku, repuesto, 2);

        // Pasos 1-3 — entra al carro y revisa la cantidad informada.
        const { carro, modal, abierto } = await entrarAlCarro(page);
        await carro.capturarEvidencia(cp, 3, 'modal al entrar al carro');
        expect(abierto, 'se muestra el modal «Están de vuelta»').toBe(true);
        await modal.root.screenshot({ path: `test-results/evidence/${cp}-p03-modal-detalle.png` }).catch(() => {});
        const item = modal.item(nombres[sku]);
        await expect(item, `${nombres[sku]} en la lista`).toBeVisible();
        const texto = (await item.innerText()).replace(/\s+/g, ' ');
        test.info().annotations.push({ type: 'ítem del modal', description: texto });
        expect(texto, `cantidad disponible actual (${repuesto}) con su unidad`).toMatch(new RegExp(`(?<![\\d,.])${repuesto}\\s*(un|unid)`, 'i'));
        expect(texto, `no muestra las ${enCarro} unidades del carro`).not.toMatch(new RegExp(`(?<![\\d,.])${enCarro}\\s*(un|unid)`, 'i'));
        await carro.capturarEvidencia(cp);
      });
    });
  }
});

/** D/M-005: {SKU_NO_DISPONIBLE} sin stock en {TIENDA_SIN_STOCK}; al entrar al carro no hay modal. */
async function casoSinRestock(page: Page, testData: LoadedTestData, cp: string): Promise<void> {
  test.setTimeout(600000);
  const sku = declarado(testData, 'SKU_NO_DISPONIBLE');
  const lista = declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK');
  await sesionDe(page, testData, 'USER_AUTH_001', '.qa/auth/b46-user.json');
  await fijarRetiro(page, testData, 'TIENDA_SIN_STOCK', 'USER_AUTH_001');
  // Precondición: el ítem entra al carro con stock (registro con allocation 50) y después se baja a 0.
  await pasoBM({ lista, sku, accion: 'crear:50' });
  await esperarStockEnPDP(page, sku, false);
  const nombres = await armarCarro(page, [{ sku: declarado(testData, 'SKU_VALID_001') }, { sku }]);
  await pasoBM({ lista, sku, accion: '0', captura: `test-results/evidence/${cp}-p00-bm-stock-0.png` });
  await esperarStockEnPDP(page, sku, true);

  // Pasos 1-2 — entra al carro (primera carga desde que el ítem quedó sin stock).
  const { carro, modal, abierto } = await entrarAlCarro(page);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await carro.capturarEvidencia(cp, 2, 'carro cargado', { fullPage: true });
  if (abierto) test.info().annotations.push({ type: 'modal', description: (await modal.root.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400) });
  const sec = new CarroSecciones(page);
  expect.soft(abierto, 'no se muestra el modal «Están de vuelta»').toBe(false);
  await expect.soft(modal.rastro, 'sin modal «Están de vuelta»').toHaveCount(0);
  if (abierto) await modal.entendido();
  await expect(sec.itemNoDisponible(nombres[sku]), `${nombres[sku]} en «Productos no disponibles»`).toBeVisible({ timeout: 30000 });
  await carro.capturarEvidencia(cp);
}

test.describe('B2C-46 — Modal Están de vuelta', () => {
  for (const [ff, vp, sufijo, L] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'D'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'M'],
  ] as const) {
    test.describe(ff, () => {
      test.use(vp);

      test(`TC-B2C46-${L}-007 · Un invitado sin productos no disponibles no ve el modal (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C46-${L}-007`;
        const nombre = await ShelfCarro.agregarDesdeBusqueda(page, token(testData, 'SKU_VALID_001')!);

        // Pasos 1-2 — entra al carro, que solo tiene {SKU_VALID_001} disponible.
        const carro = await new CarroPage(page).goto();
        const shelf = new ShelfCarro(page, nombre);
        await shelf.root.waitFor({ state: 'visible', timeout: 30000 });
        // El modal, si existiera, se abre al cargar el carro: se le da tiempo de aparecer antes
        // de afirmar que no está.
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(3000);
        await carro.capturarEvidencia(cp, 2, 'carro cargado');

        await expect(page.getByText(/est[áa]n de vuelta/i), 'sin modal "Están de vuelta"').toHaveCount(0);
        await expect(page.getByText(/volvieron a estar disponibles/i)).toHaveCount(0);
        await expect(shelf.precioUnitario, 'carrito en su estado habitual').toBeVisible();
        await carro.capturarEvidencia(cp);
      });

      test.describe('Sesión iniciada', () => {
        test.use({ storageState: fs.existsSync(SESION) ? SESION : { cookies: [], origins: [] } });

        test(`TC-B2C46-${L}-006 · Un logueado sin productos no disponibles no ve el modal (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C46-${L}-006`;
          test.setTimeout(240000);
          await asegurarSesion(page, testData);
          const home = new PaginaHabilitada(page);
          await home.capturarEvidencia(cp, 0, 'sesión iniciada');

          // Precondición: el carro de la cuenta contiene solo {SKU_VALID_001}.
          await (await new CarroPage(page).goto()).vaciar();
          const nombre = await ShelfCarro.agregarDesdeBusqueda(page, token(testData, 'SKU_VALID_001')!);

          // Pasos 1-2 — entra al carro.
          const carro = await new CarroPage(page).goto();
          const shelf = new ShelfCarro(page, nombre);
          await shelf.root.waitFor({ state: 'visible', timeout: 30000 });
          await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(3000);
          await carro.capturarEvidencia(cp, 2, 'carro cargado');

          await expect(page.getByText(/est[áa]n de vuelta/i), 'sin modal "Están de vuelta"').toHaveCount(0);
          await expect(page.getByText(/volvieron a estar disponibles/i)).toHaveCount(0);
          expect(await carro.productos(), 'solo {SKU_VALID_001} en el carro').toEqual([nombre]);
          await expect(shelf.precioUnitario, 'carrito en su estado habitual').toBeVisible();
          await carro.capturarEvidencia(cp);
        });
      });
    });
  }
});
