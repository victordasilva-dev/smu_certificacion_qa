import * as fs from 'fs';
import * as path from 'path';
import { Locator, Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { LoadedTestData } from './support/testData';
import { DESKTOP, MOBILE } from './support/viewports';
import { CarroPage } from './pages/CarroPage';
import { CarroSecciones } from './pages/CarroSecciones';
import { EstanDeVueltaModal } from './pages/EstanDeVueltaModal';
import { pasoBM } from './support/pasoBM';
import { exigirVisible } from './support/precondicion';
import {
  declarado, sesionDe, fijarRetiro, abrirCarroCerrandoModal, armarCarro, esperarStockEnPDP,
  dejarNoDisponible, reponer, entrarAlCarro,
} from './support/restock';

/**
 * B2C-47 — Reincorporación al carro de los productos que volvieron a tener stock (modal «Están de vuelta»).
 *
 * 2026-12-14: primera automatización. Cada caso arma su precondición con restock en Business Manager
 * (`pasoBM`, atendido por el agente con Authenticator) en {INVENTORY_LIST_TIENDA_RESTOCK} con la cuenta
 * {USER_AUTH_001} en retiro {TIENDA_RESTOCK}: SKU a 50 → carro → 0 (no disponible) → reposición. Los helpers
 * son los de B2C-46 (support/restock.ts). D/M-008 (invitado) no tienen `test()`: el carro de invitado no marca
 * el no disponible (B2C-39/46). D/M-012…015 provocan el error bloqueando en el navegador las escrituras a
 * {CART_ITEM_API_ENDPOINT}. D/M-010/011: la talla del modal se mide y se compara (xs con 1 producto < md con 2).
 * Llevan `@bm` (en CI se saltan) y `@otp`.
 */

const AUTH = '.qa/auth/b46-user.json';
const TOAST_OK = /tu carro ha sido actualizado/i;
const TOAST_ERROR = /ha ocurrido un error al agregar los productos a tu carro/i;

const monto = (s: string) => Number(s.replace(/[^\d]/g, ''));
const unidades = (n: number) => new RegExp(`^\\s*${n}\\s*un\\.?\\s*$`, 'i');

function toast(page: Page, texto: RegExp): Locator {
  return page.getByText(texto).locator('visible=true').first();
}

/** La X del toast: el botón más cercano dentro del contenedor del texto. */
function cerrarToast(page: Page, texto: RegExp): Locator {
  return toast(page, texto).locator('xpath=ancestor::*[.//button][1]').getByRole('button').last();
}

/** Textos visibles con rol de aviso (alert/status) o de toast, para afirmar que no hay un aviso adicional. */
async function avisosVisibles(page: Page): Promise<string[]> {
  const out: string[] = [];
  for (const el of await page.locator('[role="alert"], [role="status"], [class*="toast" i], [id*="toast" i]').locator('visible=true').all()) {
    const t = ((await el.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    // El banner de monto mínimo («¡Solo te faltan $X para ir a pagar!») es fijo del carro, no un aviso de reposición.
    if (t && !/solo te faltan .* para ir a pagar/i.test(t)) out.push(t);
  }
  return [...new Set(out)];
}

/** Monto de «Subtotal» (y de «Total» si la tarjeta lo trae). */
async function totales(page: Page): Promise<{ subtotal: number; total: number | null }> {
  const sub = monto((await new CarroPage(page).subtotal.innerText().catch(() => '')) || '');
  const t = (await page.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ');
  const tot = t.match(/total a pagar\D*?\$([\d.]+)/i) ?? t.match(/(?<!sub)total\D{0,5}\$([\d.]+)/i);
  return { subtotal: sub, total: tot ? monto(tot[1]) : null };
}

/** «$X c/u» del ítem en «Mis productos». */
async function precioUnitario(page: Page, nombre: string): Promise<number> {
  const fila = page.locator('main div')
    .filter({ has: page.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }) })
    .filter({ hasText: /c\/u/ }).last();
  const m = ((await fila.innerText().catch(() => '')) || '').match(/\$([\d.]+)\s*c\/u/i);
  return m ? monto(m[1]) : NaN;
}

/**
 * Bloquea las escrituras (no-GET) a {CART_ITEM_API_ENDPOINT}: es la request con la que el carro reincorpora
 * los productos. Devuelve la lista de lo bloqueado y una función para quitar el bloqueo.
 */
async function bloquearReincorporacion(page: Page, testData: LoadedTestData): Promise<{ bloqueados: string[]; quitar: () => Promise<void> }> {
  const patron = declarado(testData, 'CART_ITEM_API_ENDPOINT');
  const esc = (s: string) => s.replace(/[.+?^${}()|[\]\\/]/g, '\\$&');
  const re = new RegExp('^' + patron.split('*').map(esc).join('[^?#]*') + '([?#].*)?$');
  const bloqueados: string[] = [];
  const handler = async (route: import('@playwright/test').Route) => {
    const r = route.request();
    if (r.method() !== 'GET') {
      bloqueados.push(`${r.method()} ${r.url().split('?')[0]}`);
      return route.abort('failed');
    }
    return route.continue();
  };
  await page.route(re, handler);
  // Diagnóstico: toda escritura al API de carros desde que se instala el bloqueo (calce o no con el patrón).
  const escrituras: string[] = [];
  const log = (r: import('@playwright/test').Request) => {
    if (!/shopper-baskets/.test(r.url()) || r.method() === 'GET') return;
    const e = `${r.method()} ${r.url().split('?')[0].replace(/^.*shopper-baskets\/v\d+\/organizations\/[^/]+/, '…')}`;
    escrituras.push(e);
    test.info().annotations.push({ type: 'escritura al API de carros', description: e });
  };
  page.on('request', log);
  return {
    bloqueados,
    quitar: async () => {
      page.off('request', log);
      await page.unroute(re, handler);
    },
  };
}

/** Registra método y URL de las requests al API de carros mientras corre `accion` (para la Observación). */
async function requestsDurante(page: Page, accion: () => Promise<void>): Promise<string[]> {
  const vistas: string[] = [];
  const f = (r: import('@playwright/test').Request) => {
    if (/shopper-baskets/.test(r.url()) && r.method() !== 'GET') vistas.push(`${r.method()} ${r.url().split('?')[0].replace(/^.*shopper-baskets\/v\d+\/organizations\/[^/]+/, '…')}`);
  };
  page.on('request', f);
  await accion();
  await page.waitForTimeout(4000);
  page.off('request', f);
  return vistas;
}

interface Prep { nombres: Record<string, string>; sku: string; previo: { subtotal: number; total: number | null } }

/** Sesión + retiro en {TIENDA_RESTOCK} + carro con {SKU_VALID_001} y {SKU_UNITARIO} x n, no disponible y repuesto a `repuesto`. */
async function prepararUnitario(page: Page, testData: LoadedTestData, cp: string, n: number, repuesto: number): Promise<Prep> {
  test.setTimeout(900000);
  const sku = declarado(testData, 'SKU_UNITARIO');
  await sesionDe(page, testData, 'USER_AUTH_001', AUTH);
  await fijarRetiro(page, testData, 'TIENDA_RESTOCK', 'USER_AUTH_001');
  await pasoBM({ lista: declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK'), sku, accion: '50' });
  await esperarStockEnPDP(page, sku, false);
  const nombres = await armarCarro(page, [{ sku: declarado(testData, 'SKU_VALID_001') }, { sku, unidades: n }]);
  await dejarNoDisponible(page, testData, cp, sku, nombres[sku], 1);
  // Totales con el ítem todavía no disponible: la reincorporación ocurre al cargar el carro (antes de «Entendido»).
  const previo = await totales(page);
  await reponer(page, testData, cp, sku, repuesto, 2);
  return { nombres, sku, previo };
}

/** Deja {SKU_PESABLE} en el carro con 1 kg (paquetes de 0,5 kg; se ajusta con Sumar/Restar). */
async function pesableEnUnKg(page: Page, nombre: string): Promise<void> {
  await new CarroPage(page).goto();
  const unKg = /^\s*1(,0)?\s*kg\.?\s*$/i;
  const fila = page.locator('main div').filter({ has: page.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }) }).filter({ hasText: /kg/i }).last();
  for (let i = 0; i < 10; i++) {
    const txt = ((await fila.getByText(/\d+([.,]\d+)?\s*kg/i).first().innerText().catch(() => '')) || '').trim();
    if (unKg.test(txt)) break;
    const kg = Number((txt.match(/[\d.,]+/)?.[0] ?? '0').replace(',', '.'));
    await fila.getByRole('button', { name: new RegExp(`^${kg > 1 ? 'restar' : 'sumar'} `, 'i') }).first().click();
    await page.waitForTimeout(2500);
  }
  await exigirVisible(page.locator('main').getByText(unKg).first(), `el carro no muestra «1 kg» de ${nombre}`, 20000);
}

async function abrirModal(page: Page, cp: string, paso: number): Promise<{ carro: CarroPage; modal: EstanDeVueltaModal }> {
  const { carro, modal, abierto } = await entrarAlCarro(page);
  await carro.capturarEvidencia(cp, paso, 'modal «Están de vuelta»');
  expect(abierto, 'se muestra el modal «Están de vuelta»').toBe(true);
  test.info().annotations.push({ type: 'modal', description: (await modal.root.innerText()).replace(/\s+/g, ' ').slice(0, 300) });
  return { carro, modal };
}

async function medirModal(modal: EstanDeVueltaModal): Promise<{ w: number; h: number }> {
  // El contenedor del diálogo: el ancestro con role=dialog si lo hay; si no, la raíz del modal.
  const dlg = modal.botonEntendido.locator('xpath=ancestor::*[@role="dialog"][1]');
  const box = (await dlg.count()) ? await dlg.boundingBox() : await modal.root.boundingBox();
  return { w: Math.round(box?.width ?? 0), h: Math.round(box?.height ?? 0) };
}

for (const [ff, vp, sufijo, L] of [
  ['Desktop 1440x900', DESKTOP, 'Desktop', 'D'],
  ['Mobile 390x844', MOBILE, 'Mobile', 'M'],
] as const) {
  test.describe(`B2C-47 — ${ff}`, { tag: ['@bm', '@otp'] }, () => {
    test.use(vp);
    const id = (n: string) => `TC-B2C47-${L}-${n}`;
    const tallaXs = path.resolve(`.qa/run/b47-talla-xs-${L}.json`);

    test(`TC-B2C47-${L}-001 · Entendido cierra el modal, muestra el toast y agrega los productos al carro (${sufijo})`, async ({ page, testData }) => {
      const cp = id('001');
      const { nombres, sku } = await prepararUnitario(page, testData, cp, 2, 2);
      const { carro, modal } = await abrirModal(page, cp, 3);
      const reqs = await requestsDurante(page, async () => {
        await modal.botonEntendido.click();
        await expect(modal.botonEntendido, 'el modal se cierra').toBeHidden({ timeout: 10000 });
        await expect(toast(page, TOAST_OK), 'toast «¡Tu carro ha sido actualizado!»').toBeVisible({ timeout: 10000 });
        await carro.capturarEvidencia(cp, 4, 'toast tras Entendido');
        await expect.soft(cerrarToast(page, TOAST_OK), 'botón X del toast').toBeVisible();
      });
      test.info().annotations.push({ type: 'requests al reincorporar', description: reqs.join(' · ') || '(ninguna escritura)' });
      await page.waitForTimeout(3000);
      await expect(carro.cantidadDe(nombres[sku]), `${nombres[sku]} x 2 en disponibles`).toHaveText(unidades(2), { timeout: 20000 });
      await expect(new CarroSecciones(page).itemNoDisponible(nombres[sku]), 'ya no está en no disponibles').toHaveCount(0);
      await carro.capturarEvidencia(cp);
    });

    test(`TC-B2C47-${L}-002 · El toast de carro actualizado desaparece solo a los 4 segundos (${sufijo})`, async ({ page, testData }) => {
      const cp = id('002');
      await prepararUnitario(page, testData, cp, 2, 2);
      const { carro, modal } = await abrirModal(page, cp, 3);
      await modal.botonEntendido.click();
      const t0 = Date.now();
      await expect(toast(page, TOAST_OK), 'toast visible').toBeVisible({ timeout: 10000 });
      const visto = Date.now();
      await carro.capturarEvidencia(cp, 4, 'toast visible');
      await page.waitForTimeout(2000);
      await expect(toast(page, TOAST_OK), 'sigue visible a los 2 s').toBeVisible();
      await toast(page, TOAST_OK).waitFor({ state: 'hidden', timeout: 15000 });
      const dur = Date.now() - visto;
      test.info().annotations.push({ type: 'duración del toast', description: `${(dur / 1000).toFixed(1)} s visible (apareció a ${((visto - t0) / 1000).toFixed(1)} s del clic)` });
      await carro.capturarEvidencia(cp, 5, 'toast desaparecido');
      expect(dur, 'desaparece solo a los ~4 s').toBeGreaterThanOrEqual(3000);
      expect(dur, 'desaparece solo a los ~4 s').toBeLessThanOrEqual(6000);
      await carro.capturarEvidencia(cp);
    });

    test(`TC-B2C47-${L}-003 · El toast de carro actualizado se cierra con la X (${sufijo})`, async ({ page, testData }) => {
      const cp = id('003');
      await prepararUnitario(page, testData, cp, 2, 2);
      const { carro, modal } = await abrirModal(page, cp, 3);
      await modal.botonEntendido.click();
      await expect(toast(page, TOAST_OK), 'toast visible').toBeVisible({ timeout: 10000 });
      await carro.capturarEvidencia(cp, 4, 'toast visible');
      const x = cerrarToast(page, TOAST_OK);
      await x.click({ timeout: 2000 });
      const t = Date.now();
      await toast(page, TOAST_OK).waitFor({ state: 'hidden', timeout: 3000 });
      test.info().annotations.push({ type: 'cierre', description: `se ocultó ${Date.now() - t} ms después del clic en la X` });
      expect(Date.now() - t, 'se cierra inmediatamente').toBeLessThan(1500);
      await carro.capturarEvidencia(cp);
    });

    test(`TC-B2C47-${L}-004 · Un unitario con stock suficiente pasa completo a disponibles sin aviso adicional (${sufijo})`, async ({ page, testData }) => {
      const cp = id('004');
      const { nombres, sku } = await prepararUnitario(page, testData, cp, 3, 5);
      const { carro, modal } = await abrirModal(page, cp, 3);
      await modal.entendido();
      await page.waitForTimeout(5000);
      await carro.capturarEvidencia(cp, 4, 'carro tras Entendido', { fullPage: true });
      const avisos = await avisosVisibles(page);
      test.info().annotations.push({ type: 'avisos visibles', description: avisos.join(' · ') || '(ninguno)' });
      await expect(carro.cantidadDe(nombres[sku]), `${nombres[sku]} x 3 en disponibles`).toHaveText(unidades(3), { timeout: 20000 });
      await expect(new CarroSecciones(page).itemNoDisponible(nombres[sku]), 'no queda en no disponibles').toHaveCount(0);
      expect(avisos.filter((a) => !TOAST_OK.test(a)), 'sin aviso adicional').toEqual([]);
      await carro.capturarEvidencia(cp);
    });

    test(`TC-B2C47-${L}-005 · Un unitario con stock parcial deja la cantidad restante en No disponibles (${sufijo})`, async ({ page, testData }) => {
      const cp = id('005');
      const { nombres, sku } = await prepararUnitario(page, testData, cp, 3, 2);
      const { carro, modal } = await abrirModal(page, cp, 3);
      await modal.entendido();
      await page.waitForTimeout(5000);
      await carro.capturarEvidencia(cp, 4, 'carro tras Entendido', { fullPage: true });
      const avisos = await avisosVisibles(page);
      test.info().annotations.push({ type: 'avisos visibles', description: avisos.join(' · ') || '(ninguno)' });
      const sec = new CarroSecciones(page);
      await expect(carro.cantidadDe(nombres[sku]), `${nombres[sku]} con 2 un. en disponibles`).toHaveText(unidades(2), { timeout: 20000 });
      const nd = sec.itemNoDisponible(nombres[sku]);
      await expect(nd, '1 unidad sigue en No disponibles').toBeVisible();
      await expect(sec.faltantes(nd), 'Faltantes: 1 un').toHaveText(/faltantes:\s*1\s*un/i);
      expect(avisos.filter((a) => !TOAST_OK.test(a)), 'sin mensaje adicional').toEqual([]);
      await carro.capturarEvidencia(cp);
    });

    test(`TC-B2C47-${L}-006 · Un pesable repuesto se reincorpora con el multiplicador de medida (${sufijo})`, async ({ page, testData }) => {
      const cp = id('006');
      test.setTimeout(900000);
      const sku = declarado(testData, 'SKU_PESABLE');
      await sesionDe(page, testData, 'USER_AUTH_001', AUTH);
      await fijarRetiro(page, testData, 'TIENDA_RESTOCK', 'USER_AUTH_001');
      const nombres = await armarCarro(page, [{ sku: declarado(testData, 'SKU_VALID_001') }, { sku, unidades: 1 }]);
      await pesableEnUnKg(page, nombres[sku]);
      await dejarNoDisponible(page, testData, cp, sku, nombres[sku], 1);
      await reponer(page, testData, cp, sku, 999, 2);
      const { carro, modal } = await abrirModal(page, cp, 3);
      await modal.root.screenshot({ path: `test-results/evidence/${cp}-p03-modal-detalle.png` }).catch(() => {});
      await expect(modal.item(nombres[sku]), 'unidad de medida en kg en el modal').toContainText(/\d+([.,]\d+)?\s*kg/i);
      await modal.entendido();
      await page.waitForTimeout(5000);
      await carro.capturarEvidencia(cp, 4, 'carro tras Entendido', { fullPage: true });
      const fila = page.locator('main div').filter({ has: page.getByRole('button', { name: `Eliminar ${nombres[sku]}`, exact: true }) }).filter({ hasText: /kg/i }).last();
      const txt = ((await fila.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
      test.info().annotations.push({ type: 'pesable en el carro', description: txt.slice(0, 200) });
      await expect(new CarroSecciones(page).itemNoDisponible(nombres[sku]), 'ya no está en no disponibles').toHaveCount(0);
      await expect(fila.getByText(/^\s*1(,0)?\s*kg\.?\s*$/i).first(), 'reincorporado con 1 kg (2 paquetes de 0,5 kg)').toBeVisible({ timeout: 20000 });
      await carro.capturarEvidencia(cp);
    });

    test(`TC-B2C47-${L}-007 · Cerrar el modal con la X también agrega los productos y muestra el toast (${sufijo})`, async ({ page, testData }) => {
      const cp = id('007');
      const { nombres, sku } = await prepararUnitario(page, testData, cp, 2, 2);
      const { carro, modal } = await abrirModal(page, cp, 3);
      await modal.botonCerrar.click();
      await expect(modal.botonEntendido, 'el modal se cierra').toBeHidden({ timeout: 10000 });
      await expect(toast(page, TOAST_OK), 'toast «¡Tu carro ha sido actualizado!»').toBeVisible({ timeout: 10000 });
      await carro.capturarEvidencia(cp, 4, 'toast tras cerrar con X');
      await expect.soft(cerrarToast(page, TOAST_OK), 'botón X del toast').toBeVisible();
      await expect(carro.cantidadDe(nombres[sku]), `${nombres[sku]} x 2 en disponibles`).toHaveText(unidades(2), { timeout: 20000 });
      await carro.capturarEvidencia(cp);
    });

    test(`TC-B2C47-${L}-009 · Un restock parcial deja 4 disponibles y 1 no disponible con totales recalculados (${sufijo})`, async ({ page, testData }) => {
      const cp = id('009');
      test.setTimeout(900000);
      const sku = declarado(testData, 'SKU_UNITARIO');
      const lista = declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK');
      await sesionDe(page, testData, 'USER_AUTH_001', AUTH);
      await fijarRetiro(page, testData, 'TIENDA_RESTOCK', 'USER_AUTH_001');
      await pasoBM({ lista, sku, accion: '50' });
      await esperarStockEnPDP(page, sku, false);
      const nombres = await armarCarro(page, [{ sku: declarado(testData, 'SKU_VALID_001') }, { sku, unidades: 5 }]);
      // Precondición: stock 2 → el carro muestra 2 disponibles y 3 no disponibles.
      await pasoBM({ lista, sku, accion: '2', captura: `test-results/evidence/${cp}-p01-bm-stock-2.png` });
      const sec = new CarroSecciones(page);
      let carro = await abrirCarroCerrandoModal(page, 'tras bajar el stock a 2');
      const inicio = Date.now();
      while (!(await sec.itemNoDisponible(nombres[sku]).isVisible().catch(() => false)) && Date.now() - inicio < 5 * 60_000) {
        await page.waitForTimeout(20000);
        carro = await abrirCarroCerrandoModal(page, 'esperando 3 no disponibles');
      }
      await carro.capturarEvidencia(cp, 1, 'precondición: stock 2', { fullPage: true });
      await exigirVisible(sec.itemNoDisponible(nombres[sku]), `«${nombres[sku]}» no quedó con unidades no disponibles tras bajar el stock a 2`, 30000);
      const antesND = ((await sec.faltantes(sec.itemNoDisponible(nombres[sku])).innerText().catch(() => '')) || '').trim();
      const antesDisp = ((await carro.cantidadDe(nombres[sku]).innerText().catch(() => '')) || '').trim();
      test.info().annotations.push({ type: 'precondición', description: `disponibles «${antesDisp}», no disponibles «${antesND}»` });
      await reponer(page, testData, cp, sku, 4, 2);
      const { modal } = await abrirModal(page, cp, 3);
      await modal.botonEntendido.click();
      await page.waitForTimeout(3000);
      const antes = await totales(page).catch(() => ({ subtotal: NaN, total: null }));
      await page.waitForTimeout(4000);
      await carro.capturarEvidencia(cp, 4, 'carro tras Entendido', { fullPage: true });
      const despues = await totales(page);
      test.info().annotations.push({ type: 'totales', description: `subtotal ${despues.subtotal}${despues.total != null ? `, total ${despues.total}` : ''}` });
      await expect(carro.cantidadDe(nombres[sku]), `${nombres[sku]} con 4 un. en disponibles`).toHaveText(unidades(4), { timeout: 20000 });
      const nd = sec.itemNoDisponible(nombres[sku]);
      await expect(nd, '1 unidad sigue en No disponibles').toBeVisible();
      await expect(sec.faltantes(nd), 'Faltantes: 1 un').toHaveText(/faltantes:\s*1\s*un/i);
      const P = await precioUnitario(page, nombres[sku]);
      const Pv = await precioUnitario(page, nombres[declarado(testData, 'SKU_VALID_001')]);
      test.info().annotations.push({ type: 'precios', description: `${nombres[sku]} $${P} c/u; otro ítem $${Pv} c/u; antes del refresco subtotal ${antes.subtotal}` });
      expect(despues.subtotal, 'subtotal recalculado = 4·P + el otro ítem').toBe(4 * P + Pv);
      await carro.capturarEvidencia(cp);
    });

    test(`TC-B2C47-${L}-010 · Con un solo producto repuesto el modal se muestra en talla xs (${sufijo})`, async ({ page, testData }) => {
      const cp = id('010');
      await prepararUnitario(page, testData, cp, 2, 2);
      const { carro, modal } = await abrirModal(page, cp, 3);
      await modal.root.screenshot({ path: `test-results/evidence/${cp}-p03-modal-detalle.png` }).catch(() => {});
      const m = await medirModal(modal);
      fs.mkdirSync(path.dirname(tallaXs), { recursive: true });
      fs.writeFileSync(tallaXs, JSON.stringify(m));
      test.info().annotations.push({ type: 'talla xs (1 producto)', description: `${m.w}x${m.h} px` });
      expect(m.w, 'modal medible').toBeGreaterThan(0);
      await carro.capturarEvidencia(cp);
    });

    test(`TC-B2C47-${L}-011 · Con dos o más productos repuestos el modal se muestra en talla md (${sufijo})`, async ({ page, testData }) => {
      const cp = id('011');
      test.setTimeout(1200000);
      const sku = declarado(testData, 'SKU_UNITARIO');
      const pes = declarado(testData, 'SKU_PESABLE');
      await sesionDe(page, testData, 'USER_AUTH_001', AUTH);
      await fijarRetiro(page, testData, 'TIENDA_RESTOCK', 'USER_AUTH_001');
      await pasoBM({ lista: declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK'), sku, accion: '50' });
      await esperarStockEnPDP(page, sku, false);
      const nombres = await armarCarro(page, [{ sku: declarado(testData, 'SKU_VALID_001') }, { sku, unidades: 2 }, { sku: pes, unidades: 1 }]);
      await pesableEnUnKg(page, nombres[pes]);
      await dejarNoDisponible(page, testData, cp, sku, nombres[sku], 1);
      await dejarNoDisponible(page, testData, cp, pes, nombres[pes], 1);
      await pasoBM({ lista: declarado(testData, 'INVENTORY_LIST_TIENDA_RESTOCK'), sku, accion: '2', captura: `test-results/evidence/${cp}-p02-bm-restock.png` });
      await reponer(page, testData, cp, pes, 999, 2);
      await esperarStockEnPDP(page, sku, false);
      const { carro, modal } = await abrirModal(page, cp, 3);
      await modal.root.screenshot({ path: `test-results/evidence/${cp}-p03-modal-detalle.png` }).catch(() => {});
      await expect(modal.item(nombres[sku]), `${nombres[sku]} en el modal`).toBeVisible();
      await expect(modal.item(nombres[pes]), `${nombres[pes]} en el modal`).toBeVisible();
      const m = await medirModal(modal);
      const xs = fs.existsSync(tallaXs) ? JSON.parse(fs.readFileSync(tallaXs, 'utf-8')) as { w: number; h: number } : null;
      test.info().annotations.push({ type: 'talla md (2 productos)', description: `${m.w}x${m.h} px; xs (${id('010')}) ${xs ? `${xs.w}x${xs.h} px` : 'sin medir'}` });
      expect(xs, `falta la medida de ${id('010')} (correrlo antes)`).not.toBeNull();
      expect(m.w * m.h, 'el modal con 2 productos (md) es más grande que con 1 (xs)').toBeGreaterThan(xs!.w * xs!.h);
      await carro.capturarEvidencia(cp);
    });

    // ------------------------------------------------ error de reincorporación (D/M-012…015) y totales (016)
    // 2026-12-14: D/M-012…015 en fixme. La reincorporación la hace el servidor al cargar el carro (el modal ya
    // muestra los productos agregados y no hay escrituras del navegador a shopper-baskets al pulsar «Entendido» o
    // la X), así que bloquear {CART_ITEM_API_ENDPOINT} no provoca el error de CA3 (Bloqueado Data).

    test.fixme(`TC-B2C47-${L}-012 · Si falla la reincorporación los productos no se agregan y se muestra el toast de error (${sufijo})`, async ({ page, testData }) => {
      const cp = id('012');
      const { nombres, sku } = await prepararUnitario(page, testData, cp, 2, 2);
      const bloqueo = await bloquearReincorporacion(page, testData);
      const { carro, modal } = await abrirModal(page, cp, 3);
      const antes = await totales(page);
      test.info().annotations.push({ type: 'antes', description: `subtotal ${antes.subtotal}${antes.total != null ? `, total ${antes.total}` : ''}` });
      await modal.botonEntendido.click();
      await expect(toast(page, TOAST_ERROR), 'toast de error').toBeVisible({ timeout: 15000 });
      await carro.capturarEvidencia(cp, 4, 'toast de error');
      test.info().annotations.push({ type: 'bloqueado', description: bloqueo.bloqueados.join(' · ') || '(nada)' });
      await expect.soft(cerrarToast(page, TOAST_ERROR), 'botón X del toast de error').toBeVisible();
      const sec = new CarroSecciones(page);
      await expect(sec.itemNoDisponible(nombres[sku]), `${nombres[sku]} sigue en No disponibles`).toBeVisible();
      await expect(sec.faltantes(sec.itemNoDisponible(nombres[sku])), 'con sus 2 un').toHaveText(/faltantes:\s*2\s*un/i);
      const despues = await totales(page);
      expect(despues, 'subtotal y total sin cambios').toEqual(antes);
      await carro.capturarEvidencia(cp);
      await bloqueo.quitar();
    });

    test.fixme(`TC-B2C47-${L}-013 · El toast de error de reincorporación persiste hasta cerrarlo con la X (${sufijo})`, async ({ page, testData }) => {
      const cp = id('013');
      const { nombres, sku } = await prepararUnitario(page, testData, cp, 2, 2);
      const bloqueo = await bloquearReincorporacion(page, testData);
      const { carro, modal } = await abrirModal(page, cp, 3);
      await modal.botonEntendido.click();
      await expect(toast(page, TOAST_ERROR), 'toast de error').toBeVisible({ timeout: 15000 });
      test.info().annotations.push({ type: 'bloqueado', description: bloqueo.bloqueados.join(' · ') || '(nada)' });
      await page.waitForTimeout(6000);
      await carro.capturarEvidencia(cp, 5, 'toast de error a los 6 s');
      await expect(toast(page, TOAST_ERROR), 'sigue visible después de 4 s').toBeVisible();
      await cerrarToast(page, TOAST_ERROR).click();
      await expect(toast(page, TOAST_ERROR), 'se cierra con la X').toBeHidden({ timeout: 3000 });
      await expect(new CarroSecciones(page).itemNoDisponible(nombres[sku]), 'el carrito no cambia').toBeVisible();
      await carro.capturarEvidencia(cp);
      await bloqueo.quitar();
    });

    test.fixme(`TC-B2C47-${L}-014 · Tras el error de reincorporación el usuario puede reintentar y los productos se agregan (${sufijo})`, async ({ page, testData }) => {
      const cp = id('014');
      const { nombres, sku } = await prepararUnitario(page, testData, cp, 2, 2);
      const bloqueo = await bloquearReincorporacion(page, testData);
      const { carro, modal } = await abrirModal(page, cp, 3);
      const antes = await totales(page);
      await modal.botonEntendido.click();
      await expect(toast(page, TOAST_ERROR), 'toast de error').toBeVisible({ timeout: 15000 });
      await carro.capturarEvidencia(cp, 4, 'toast de error');
      test.info().annotations.push({ type: 'bloqueado', description: bloqueo.bloqueados.join(' · ') || '(nada)' });
      await cerrarToast(page, TOAST_ERROR).click();
      await expect(toast(page, TOAST_ERROR), 'cerrado con la X').toBeHidden({ timeout: 3000 });
      await bloqueo.quitar();
      // Paso 7 — reintento: recarga el carro y el modal vuelve a mostrarse.
      const { modal: modal2 } = await abrirModal(page, cp, 7);
      await modal2.botonEntendido.click();
      await expect(toast(page, TOAST_OK), 'toast «¡Tu carro ha sido actualizado!»').toBeVisible({ timeout: 15000 });
      await carro.capturarEvidencia(cp, 8, 'toast tras reintentar');
      await expect(carro.cantidadDe(nombres[sku]), `${nombres[sku]} x 2 en disponibles`).toHaveText(unidades(2), { timeout: 20000 });
      await page.waitForTimeout(3000);
      const despues = await totales(page);
      const P = await precioUnitario(page, nombres[sku]);
      test.info().annotations.push({ type: 'totales', description: `antes ${antes.subtotal}, después ${despues.subtotal}, P ${P}` });
      expect(despues.subtotal, 'totales recalculados (subtotal + 2·P)').toBe(antes.subtotal + 2 * P);
      await carro.capturarEvidencia(cp);
    });

    test.fixme(`TC-B2C47-${L}-015 · Si falla la reincorporación al cerrar el modal con la X se muestra el toast de error (${sufijo})`, async ({ page, testData }) => {
      const cp = id('015');
      const { nombres, sku } = await prepararUnitario(page, testData, cp, 2, 2);
      const bloqueo = await bloquearReincorporacion(page, testData);
      const { carro, modal } = await abrirModal(page, cp, 3);
      const antes = await totales(page);
      await modal.botonCerrar.click();
      await expect(toast(page, TOAST_ERROR), 'toast de error').toBeVisible({ timeout: 15000 });
      await carro.capturarEvidencia(cp, 4, 'toast tras cerrar con X');
      test.info().annotations.push({ type: 'bloqueado', description: bloqueo.bloqueados.join(' · ') || '(nada)' });
      await expect(toast(page, TOAST_OK), 'no el toast de confirmación').toHaveCount(0);
      await expect(new CarroSecciones(page).itemNoDisponible(nombres[sku]), `${nombres[sku]} sigue en No disponibles`).toBeVisible();
      expect(await totales(page), 'subtotal y total sin cambios').toEqual(antes);
      await carro.capturarEvidencia(cp);
      await bloqueo.quitar();
    });

    test(`TC-B2C47-${L}-016 · Al reincorporar los productos el total a pagar aumenta en el valor de lo agregado (${sufijo})`, async ({ page, testData }) => {
      const cp = id('016');
      const { nombres, sku, previo: antes } = await prepararUnitario(page, testData, cp, 2, 2);
      const { carro, modal } = await abrirModal(page, cp, 3);
      const conModal = await totales(page);
      test.info().annotations.push({ type: 'con el modal abierto', description: `subtotal ${conModal.subtotal}` });
      await modal.botonEntendido.click();
      await expect(toast(page, TOAST_OK), 'toast «¡Tu carro ha sido actualizado!»').toBeVisible({ timeout: 15000 });
      await expect(carro.cantidadDe(nombres[sku]), `${nombres[sku]} x 2 en disponibles`).toHaveText(unidades(2), { timeout: 20000 });
      await page.waitForTimeout(3000);
      const despues = await totales(page);
      const P = await precioUnitario(page, nombres[sku]);
      test.info().annotations.push({ type: 'totales', description: `S ${antes.subtotal}${antes.total != null ? `, T ${antes.total}` : ''} → ${despues.subtotal}${despues.total != null ? ` / ${despues.total}` : ''}; P ${P}` });
      await carro.capturarEvidencia(cp, 6, 'tarjeta de totales sin recargar', { fullPage: true });
      expect(despues.subtotal, 'subtotal = S + 2·P').toBe(antes.subtotal + 2 * P);
      if (antes.total != null && despues.total != null) expect(despues.total, 'total a pagar = T + 2·P').toBe(antes.total + 2 * P);
      await carro.capturarEvidencia(cp);
    });
  });
}
