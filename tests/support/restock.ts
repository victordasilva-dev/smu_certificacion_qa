import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect, token } from './fixtures';
import { LoadedTestData } from './testData';
import { CarroPage } from '../pages/CarroPage';
import { PaginaHabilitada } from '../pages/PaginaHabilitada';
import { LoginModal } from '../pages/LoginModal';
import { esperarOtp, marcaOtp } from './otp';
import { loginConOtp } from './loginOtp';
import { pasoBM } from './pasoBM';
import { exigirVisible } from './precondicion';
import { CarroSecciones } from '../pages/CarroSecciones';
import { EstanDeVueltaModal } from '../pages/EstanDeVueltaModal';
import { PDPPage } from '../pages/PDPPage';
import { RetiroEnTienda } from '../pages/RetiroEnTienda';
import { AgotarseModal } from '../pages/AgotarseModal';
import { MetodoEntregaModal } from '../pages/MetodoEntregaModal';

/**
 * Restock con Business Manager para los specs del modal «Están de vuelta» (B2C-46, B2C-47).
 * Copia de los helpers de tests/B2C-46.spec.ts (2026-12-14): sesión con OTP, retiro en la tienda del token,
 * armar el carro, bajar el stock a 0 en BM hasta ver el no disponible y reponer (con `pasoBM`).
 */


export function declarado(testData: LoadedTestData, nombre: string): string {
  const v = token(testData, nombre);
  if (!v) throw new Error(`Falta {${nombre}} en el Excel de data: el TC lo declara en su Test data`);
  return v;
}

/** Sesión de la cuenta del token: storageState guardado si sigue vigente; si no, correo + OTP. */
export async function sesionDe(page: Page, testData: LoadedTestData, tokenCuenta: string, archivo: string): Promise<void> {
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
export async function fijarRetiro(page: Page, testData: LoadedTestData, tokenTienda: string, tokenCuenta?: string): Promise<void> {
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
export async function abrirCarroCerrandoModal(page: Page, motivo: string): Promise<CarroPage> {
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

export interface ItemCarro { sku: string; unidades?: number; peso?: RegExp }

/** Vacía el carro y agrega cada ítem (con stock); devuelve el nombre de cada SKU. */
export async function armarCarro(page: Page, items: ItemCarro[]): Promise<Record<string, string>> {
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
export async function esperarStockEnPDP(page: Page, sku: string, sinStock: boolean): Promise<void> {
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
export async function dejarNoDisponible(page: Page, testData: LoadedTestData, cp: string, sku: string, nombre: string, paso: number): Promise<CarroSecciones> {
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

export async function reponer(page: Page, testData: LoadedTestData, cp: string, sku: string, n: number | string, paso: number): Promise<void> {
  await pasoBM({ lista: declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK'), sku, accion: String(n), captura: `test-results/evidence/${cp}-p0${paso}-bm-restock.png` });
  await esperarStockEnPDP(page, sku, false);
  // 2026-12-14 (M-001/M-004): el carro va ~30 s atrás de la PDP (tardó 29 s en marcar el no disponible);
  // entrando apenas la PDP mostró stock, el carro seguía en «Pronto disponible» y no hubo modal. Se da ese margen.
  await page.waitForTimeout(Number(process.env.QA_CARRO_DESFASE_MS ?? 45_000));
}

/** Paso 1 del caso: entra al carro sin cerrar nada y espera el modal. */
export async function entrarAlCarro(page: Page): Promise<{ carro: CarroPage; modal: EstanDeVueltaModal; abierto: boolean }> {
  const modal = new EstanDeVueltaModal(page);
  const carro = new CarroPage(page);
  await page.goto('/cart', { waitUntil: 'domcontentloaded' });
  const abierto = await modal.esperarAbierto(20000);
  return { carro, modal, abierto };
}

