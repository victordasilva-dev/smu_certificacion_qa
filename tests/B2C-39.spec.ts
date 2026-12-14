import * as fs from 'fs';
import * as path from 'path';
import type { Page, Route } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import type { LoadedTestData } from './support/testData';
import { DESKTOP, MOBILE } from './support/viewports';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { LoginModal } from './pages/LoginModal';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { AgotarseModal } from './pages/AgotarseModal';
import { CarroPage } from './pages/CarroPage';
import { ModalSimilares } from './pages/ModalSimilares';
import { PDPPage } from './pages/PDPPage';
import { esperarOtp, marcaOtp } from './support/otp';
import { pasoBM } from './support/pasoBM';

/**
 * B2C-39 — Carro con ítems no disponibles: CTA «Reemplazar» (B2C-40) y link «Eliminar».
 *
 * Precondición «el carro contiene {SKU_NO_DISPONIBLE} y la tienda activa es {TIENDA_SIN_STOCK}, donde no tiene stock».
 * Cambiar de tienda con el ítem en el carro NO sirve: el sitio lo quita (2026-12-10). Lo que funciona es bajar el
 * stock con el ítem ya en el carro: con la cuenta en retiro en {TIENDA_SIN_STOCK}, el SKU sube a 50 en la lista de
 * inventario de esa tienda, se agrega al carro y se baja a 0 (pasoBM: el agente lo hace en Business Manager,
 * con Authenticator). Por eso los casos llevan `@bm` además de `@otp` y en CI se saltan.
 *
 * Los casos que consumen el ítem (reemplazar, eliminar) van al final de cada form-factor; el estado armado se
 * recuerda en `.qa/run/b39-estado.txt` para no rearmarlo entre casos que no lo tocan.
 *
 * Al terminar la corrida el agente borra los registros temporales de {SKU_NO_DISPONIBLE} y {SKU_NO_DISPONIBLE_2} en
 * la lista y devuelve la cuenta a su dirección de despacho.
 *
 * 2026-12-14: {SKU_NO_DISPONIBLE_2} pasó de 966668-KG (Pronto disponible en Los Leones y sin registro creable en BM)
 * a QA-B2C62-OFERTA. {ADD_TO_CART_API_ENDPOINT} pasó a patrón genérico (traía el ID de un carro que ya no existe).
 */

/** Lista de inventario de {TIENDA_SIN_STOCK} (Unimarc Los Leones). Es preparación de ambiente, no data del TC. */
const LISTA = process.env.QA_INV_TIENDA_SIN_STOCK ?? 'smu-inv-uni-333';
const SESION = path.resolve('.qa/auth/b39-user.json');
const ESTADO = path.resolve('.qa/run/b39-estado.txt');

function declarado(testData: LoadedTestData, nombre: string): string {
  const v = token(testData, nombre);
  if (!v) throw new Error(`TOKEN_NO_DECLARADO: {${nombre}}`);
  return v.trim();
}
function leerEstado(): string {
  try { return fs.readFileSync(ESTADO, 'utf-8').trim(); } catch { return ''; }
}
function escribirEstado(v: string): void {
  fs.mkdirSync(path.dirname(ESTADO), { recursive: true });
  fs.writeFileSync(ESTADO, v);
}

/** Sesión con {USER_AUTH_001}: cookies + localStorage guardados (la sesión SLAS vive en localStorage); si no sirve, correo + OTP. */
async function iniciarSesion(page: Page, testData: LoadedTestData): Promise<void> {
  const correo = declarado(testData, 'USER_AUTH_001').split('/')[0].trim();
  if (fs.existsSync(SESION)) {
    const g = JSON.parse(fs.readFileSync(SESION, 'utf-8'));
    await page.context().addCookies(g.cookies ?? []);
    const ls: Record<string, string> = {};
    for (const o of g.origins ?? []) for (const e of o.localStorage ?? []) ls[e.name] = e.value;
    await page.addInitScript((d) => {
      for (const [k, v] of Object.entries(d)) {
        try { if (localStorage.getItem(k) === null) localStorage.setItem(k, v as string); } catch { /* sin acceso */ }
      }
    }, ls);
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  // Se espera el saludo o el «Ingresa aquí» del header, no la red quieta: el sitio consulta en segundo plano y
  // 'networkidle' agotaba los 30 s en cada carga.
  await login.disparador.or(page.getByText(/^hola,/i).locator('visible=true')).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  if (await login.disparador.isVisible().catch(() => false)) {
    const desde = marcaOtp();
    await login.pedirCodigo(correo);
    await login.ingresarCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
  }
  await login.descartarPasskey();
  fs.mkdirSync(path.dirname(SESION), { recursive: true });
  await page.context().storageState({ path: SESION });
}

/** ¿El header muestra `tienda` como forma de entrega activa? (el buscador de tiendas la lista sin «Unimarc»). */
async function tiendaActiva(page: Page, tienda: string): Promise<boolean> {
  const corto = tienda.replace(/^unimarc\s+/i, '');
  const header = page.locator('header').first();
  await header.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(2000);
  return new RegExp(corto, 'i').test(await header.innerText().catch(() => ''));
}

/** Retiro en tienda en `tienda`; atiende «Algunos productos podrían agotarse», el OTP del logueado y el aviso del invitado. */
async function cambiarTienda(page: Page, testData: LoadedTestData, tienda: string, logueado: boolean): Promise<void> {
  const corto = tienda.replace(/^unimarc\s+/i, '');
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(2000);
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.tabRetiroEnTienda.click();
  await modal.campoBuscarTienda.fill(corto);
  await modal.root.getByText(new RegExp(`^(unimarc\\s+)?${corto}$`, 'i')).first().click();
  const desde = marcaOtp();
  await modal.root.getByRole('button', { name: /^confirmar tienda$/i }).click();
  const agotarse = new AgotarseModal(page);
  if (await agotarse.root.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)) await agotarse.botonSi.click();
  if (logueado) {
    if (await modal.modalOtp.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
      await new LoginModal(page).escribirCodigo(await esperarOtp(declarado(testData, 'USER_AUTH_001').split('/')[0].trim(), desde, { digitos: 6 }));
      const seguir = modal.modalOtp.getByRole('button', { name: /^(continuar|validar)$/i });
      if (await seguir.isEnabled().catch(() => false)) await seguir.click().catch(() => {});
      await modal.modalOtp.waitFor({ state: 'hidden', timeout: 30000 });
    }
  } else {
    const aviso = page.locator('[role="dialog"]').filter({ hasText: /hola, ingresa aqu/i }).locator('visible=true').first();
    if (await aviso.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) await aviso.getByRole('button', { name: /^cerrar$/i }).click();
  }
  await page.waitForTimeout(3000);
}

/** Espera a que la PDP refleje el cambio de stock de BM (~25-60 s). */
async function esperarStockEnPDP(page: Page, sku: string, sinStock: boolean): Promise<string> {
  const limite = Date.now() + 10 * 60_000;
  test.info().setTimeout(test.info().timeout + 10 * 60_000);
  for (;;) {
    const pdp = await new PDPPage(page).abrir(sku);
    const nombre = (await pdp.nombreDelProducto.innerText().catch(() => '')).trim();
    const pronto = await pdp.prontoDisponible.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false);
    if (pronto === sinStock) return nombre;
    if (Date.now() > limite) throw new Error(`PRECONDICION_NO_DISPONIBLE: la PDP de ${sku} no reflejó el stock de BM`);
    await page.waitForTimeout(10000);
  }
}

/** Cierra el drawer «Están de vuelta» si aparece (sale tras cualquier cambio del carro, aunque el ítem siga sin stock). */
async function cerrarEstanDeVuelta(page: Page): Promise<void> {
  const b = page.getByTestId('sf-restock-confirm');
  if (await b.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) {
    await page.waitForTimeout(800);
    await b.click({ force: true }).catch(() => {});
    await page.waitForTimeout(1500);
  }
}

/** Nombres de los ítems disponibles del carro (los que tienen «Sumar <nombre>»). */
async function disponiblesEnCarro(page: Page): Promise<string[]> {
  return page.locator('button[aria-label^="Sumar "]').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')!.slice(6)));
}

/** Abre el carro; si el drawer «Están de vuelta» lo tapa (deja el footer aria-hidden), lo cierra. */
async function abrirCarro(page: Page): Promise<CarroPage> {
  const carro = new CarroPage(page);
  await carro.goto().catch(async () => {
    await cerrarEstanDeVuelta(page);
    await carro.waitUntilReady();
  });
  return carro;
}

type Armado = { carro: CarroPage; nombres: Record<string, string> };

/**
 * Deja el carro con `disponibles` y `noDisponibles` (token → unidades), con {TIENDA_SIN_STOCK} activa y los no
 * disponibles con stock 0 en BM. `clave` identifica el armado para reutilizarlo entre casos que no lo cambian.
 */
async function armarCarro(page: Page, testData: LoadedTestData, cp: string, clave: string, logueado: boolean,
  disponibles: [string, number][], noDisponibles: [string, number][]): Promise<Armado> {
  const tienda = declarado(testData, 'TIENDA_SIN_STOCK');
  if (logueado) await iniciarSesion(page, testData);
  else await new PaginaHabilitada(page).goto();
  if (!(await tiendaActiva(page, tienda))) await cambiarTienda(page, testData, tienda, logueado);
  const nombres: Record<string, string> = {};
  const estadoGuardado = leerEstado().split('\n');
  if (logueado && estadoGuardado[0] === clave) {
    for (const l of estadoGuardado.slice(1)) { const [k, ...v] = l.split('='); nombres[k] = v.join('='); }
    const carro = await abrirCarro(page);
    await cerrarEstanDeVuelta(page);
    if (await reemplazar(page).waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false)) {
      test.info().annotations.push({ type: 'precondición', description: `carro «${clave}» ya armado por el caso anterior` });
      return { carro, nombres };
    }
  }
  escribirEstado('roto');
  // El carro NUNCA se vacía: vacío vuelve a la dirección de despacho por defecto (2026-12-14) y cambiar de nuevo a
  // {TIENDA_SIN_STOCK} pide OTP y quita del carro lo que no tiene stock. Primero se agrega lo pedido y después se
  // quita lo que sobra.
  // Los cambios de BM de todos los SKU se piden juntos (el agente los atiende en una pasada) y después se espera la PDP de cada uno.
  await Promise.all(noDisponibles.map(([tk]) => pasoBM({ lista: LISTA, sku: declarado(testData, tk), accion: 'crear:50' })));
  for (const [tk] of noDisponibles) await esperarStockEnPDP(page, declarado(testData, tk), false);
  for (const [tk, n] of [...disponibles, ...noDisponibles]) {
    const pdp = await new PDPPage(page).abrir(declarado(testData, tk));
    nombres[tk] = (await pdp.nombreDelProducto.innerText()).trim();
    await pdp.fijarCantidad(n);
  }
  await abrirCarro(page);
  await page.locator('button[aria-label^="Eliminar "]').first().waitFor({ state: 'visible', timeout: 30000 });
  await cerrarEstanDeVuelta(page);
  const quedan = Object.values(nombres);
  for (let i = 0; i < 15; i++) {
    const sobrantes = (await page.locator('button[aria-label^="Eliminar "]').evaluateAll((bs) =>
      bs.filter((b) => (b as HTMLElement).innerText.trim().toLowerCase() === 'eliminar').map((b) => b.getAttribute('aria-label')!.slice(9))))
      .filter((n) => !quedan.includes(n));
    if (!sobrantes.length) break;
    await eliminarDe(page, sobrantes[0]).click();
    await expect(eliminarDe(page, sobrantes[0]), `quitar del carro «${sobrantes[0]}» (no es parte de la precondición)`).toHaveCount(0, { timeout: 30000 });
  }
  if (!(await new PaginaHabilitada(page).goto().then(() => tiendaActiva(page, tienda)))) {
    throw new Error(`PRECONDICION_NO_DISPONIBLE: la forma de entrega dejó de ser retiro en ${tienda} al armar el carro`);
  }
  await Promise.all(noDisponibles.map(([tk], i) =>
    pasoBM({ lista: LISTA, sku: declarado(testData, tk), accion: '0', captura: `test-results/evidence/${cp}-p0${i}-bm-stock-0-${tk.toLowerCase()}.png` })));
  for (const [tk] of noDisponibles) await esperarStockEnPDP(page, declarado(testData, tk), true);
  // El carro marca el ítem como no disponible apenas la PDP lo hace (con sesión); al invitado se le da hasta 5 min.
  const carro = await abrirCarro(page);
  const inicio = Date.now();
  for (;;) {
    await cerrarEstanDeVuelta(page);
    if (await reemplazar(page).waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) break;
    if (Date.now() - inicio > 5 * 60_000) {
      throw new Error(`PRECONDICION_NO_DISPONIBLE: con stock 0 en ${LISTA} (PDP «Pronto disponible»), el carro ${logueado ? 'del logueado' : 'del invitado'} no muestra «Productos no disponibles» tras 5 min`);
    }
    await page.waitForTimeout(10000);
    await abrirCarro(page);
  }
  if (logueado) escribirEstado([clave, ...Object.entries(nombres).map(([k, v]) => `${k}=${v}`)].join('\n'));
  return { carro, nombres };
}

const reemplazar = (p: Page) => p.getByRole('button', { name: /^reemplazar$/i }).locator('visible=true').first();
/** El ítem no disponible (contenedor con su badge, nombre, «Faltantes», «Reemplazar» y «Eliminar»). */
const itemND = (p: Page, nombre: string) =>
  p.getByText(nombre, { exact: true }).locator('visible=true').first()
    .locator('xpath=ancestor::*[.//button[normalize-space()="Reemplazar"]][1]');
/** El link de texto «Eliminar» del ítem (su nombre accesible es «Eliminar <nombre>»). */
const eliminarDe = (p: Page, nombre: string) =>
  p.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }).filter({ hasText: /^\s*eliminar\s*$/i }).first();
const seccionND = (p: Page) => p.getByText(/^productos no disponibles$/i).locator('visible=true').first();
const toastDe = (p: Page, texto: RegExp) => p.getByText(texto).locator('visible=true').first();
/** La X del toast: el botón del ancestro más cercano al texto que tiene uno (el toast no expone role). */
const xDelToast = (p: Page, texto: RegExp) => toastDe(p, texto).locator('xpath=ancestor::*[.//button][1]').locator('button').first();

async function sinConfirmacion(page: Page): Promise<boolean> {
  return !(await page.getByRole('alertdialog').waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false));
}

/** Registra si aparece un loading (spinner, skeleton o aria-busy) en el carro a partir de ahora. */
async function observarLoading(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __loading?: boolean };
    w.__loading = false;
    const hay = () => !!document.querySelector('.chakra-spinner, [aria-busy="true"], [class*="spinner"], [class*="skeleton"], [data-loading]');
    const obs = new MutationObserver(() => { if (hay()) { w.__loading = true; obs.disconnect(); } });
    obs.observe(document.body, { subtree: true, childList: true, attributes: true });
  });
}
async function huboLoading(page: Page): Promise<boolean> {
  return page.evaluate(() => !!(window as unknown as { __loading?: boolean }).__loading);
}
function pesos(t: string): number {
  return Number((t.match(/\$\s*([\d.]+)/)?.[1] ?? '0').replace(/\./g, ''));
}
async function subtotal(carro: CarroPage): Promise<number> {
  return pesos(await carro.subtotal.innerText({ timeout: 15000 }));
}

/** Aborta las escrituras (método `metodo`) a los endpoints de ítems del carro que declara el TC. */
async function bloquear(page: Page, testData: LoadedTestData, tokenEndpoint: string, metodo: string): Promise<void> {
  const patron = declarado(testData, tokenEndpoint);
  const re = new RegExp('^' + patron.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
  await page.route(
    (u) => re.test(u.toString()),
    (r: Route) => (r.request().method() === metodo ? r.abort() : r.continue()),
  );
  test.info().annotations.push({ type: 'bloqueo', description: `${metodo} a {${tokenEndpoint}}` });
}

const V1: [string, number][] = [['SKU_VALID_001', 1]];
const ND1: [string, number][] = [['SKU_NO_DISPONIBLE', 1]];

test.describe('B2C-39 — Carro con ítems no disponibles', { tag: '@bm' }, () => {
  for (const [ff, vp, L, sufijo] of [
    ['Desktop 1440x900', DESKTOP, 'D', 'Desktop'],
    ['Mobile 390x844', MOBILE, 'M', 'Mobile'],
  ] as const) {
    test.describe(ff, () => {
      // serviceWorkers: 'block' para que page.route intercepte también en WebKit.
      test.use({ ...vp, serviceWorkers: 'block' });
      test.describe.configure({ timeout: 900000 });
      const id = (n: string) => `TC-B2C39-${L}-${n}`;

      // --- Casos que no cambian el carro «v1+nd1» ---
      test(`${id('002')} · El ítem no disponible muestra el CTA Reemplazar y el link de texto Eliminar [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('002');
        const { carro, nombres } = await armarCarro(page, testData, cp, 'v1+nd1', true, V1, ND1);
        const item = itemND(page, nombres.SKU_NO_DISPONIBLE);
        await item.scrollIntoViewIfNeeded();
        await carro.capturarEvidencia(cp, 2, 'ítem no disponible con Reemplazar y Eliminar', { fullPage: true });
        await expect(item.getByRole('button', { name: /^reemplazar$/i }), 'CTA «Reemplazar»').toBeVisible();
        await expect(eliminarDe(page, nombres.SKU_NO_DISPONIBLE), 'link de texto «Eliminar»').toBeVisible();
        const textoEliminar = (await eliminarDe(page, nombres.SKU_NO_DISPONIBLE).innerText()).trim();
        test.info().annotations.push({ type: 'Eliminar', description: `texto «${textoEliminar}»` });
        expect(textoEliminar, '«Eliminar» es un link de texto (no un ícono)').toMatch(/^eliminar$/i);
        await expect(item.getByText('✕'), 'sin ícono ✕').toHaveCount(0);
        await expect(item.getByRole('button', { name: /^(cerrar|close|quitar)$/i }), 'sin botón ✕').toHaveCount(0);
        await carro.capturarEvidencia(cp);
      });

      test(`${id('001')} · Reemplazar de un ítem no disponible abre el modal de productos similares [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('001');
        const { carro, nombres } = await armarCarro(page, testData, cp, 'v1+nd1', true, V1, ND1);
        await carro.capturarEvidencia(cp, 2, 'carro con el ítem no disponible', { fullPage: true });
        await itemND(page, nombres.SKU_NO_DISPONIBLE).getByRole('button', { name: /^reemplazar$/i }).click();
        const modal = await new ModalSimilares(page).esperarAbierto();
        await expect(modal.titulo, 'modal «Productos similares»').toBeVisible();
        await expect(modal.referenciaOriginal, '«Estás reemplazando:»').toBeVisible();
        await expect(modal.root.getByText(nombres.SKU_NO_DISPONIBLE).first(), 'el modal es del ítem no disponible').toBeVisible();
        await expect(modal.botonesAgregar.first(), 'lista de similares con «Agregar»').toBeVisible();
        await modal.capturar(cp, 3, 'modal de productos similares', page);
        await carro.capturarEvidencia(cp);
      });

      test(`${id('008')} · Un error al eliminar un no disponible muestra el toast CRT-021 [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('008');
        const { carro, nombres } = await armarCarro(page, testData, cp, 'v1+nd1', true, V1, ND1);
        await carro.capturarEvidencia(cp, 2, 'carro antes de eliminar', { fullPage: true });
        await bloquear(page, testData, 'CART_ITEM_API_ENDPOINT', 'DELETE');
        await eliminarDe(page, nombres.SKU_NO_DISPONIBLE).click();
        const msg = /no pudimos eliminar el producto del carro/i;
        await expect(toastDe(page, msg), 'toast CRT-021').toBeVisible({ timeout: 30000 });
        test.info().annotations.push({ type: 'toast', description: (await toastDe(page, msg).locator('xpath=ancestor::*[.//button][1]').innerText()).replace(/\s+/g, ' ') });
        await carro.capturarEvidencia(cp, 3, 'toast CRT-021');
        await page.waitForTimeout(8000);
        await expect(toastDe(page, msg), 'el toast persiste hasta cerrarlo').toBeVisible();
        await carro.capturarEvidencia(cp, 4, 'el toast sigue visible a los 8 s');
        await xDelToast(page, msg).click();
        await expect(toastDe(page, msg), 'el toast se cierra con la X').toBeHidden({ timeout: 10000 });
        await expect(itemND(page, nombres.SKU_NO_DISPONIBLE), 'el ítem permanece en no disponibles').toBeVisible();
        await carro.capturarEvidencia(cp, undefined, undefined, { fullPage: true });
      });

      test(`${id('009')} · Un error al agregar el sustituto muestra el toast CRT-025 [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('009');
        const { carro, nombres } = await armarCarro(page, testData, cp, 'v1+nd1', true, V1, ND1);
        await itemND(page, nombres.SKU_NO_DISPONIBLE).getByRole('button', { name: /^reemplazar$/i }).click();
        const modal = await new ModalSimilares(page).esperarAbierto();
        await modal.botonesAgregar.first().click();
        await page.waitForTimeout(1500);
        await modal.capturar(cp, 2, 'similar agregado en el modal', page);
        await bloquear(page, testData, 'ADD_TO_CART_API_ENDPOINT', 'POST');
        await modal.botonReemplazar.click();
        const msg = /no pudimos reemplazar tu producto/i;
        await expect(toastDe(page, msg), 'toast CRT-025').toBeVisible({ timeout: 30000 });
        test.info().annotations.push({ type: 'toast', description: (await toastDe(page, msg).locator('xpath=ancestor::*[.//button][1]').innerText()).replace(/\s+/g, ' ') });
        await carro.capturarEvidencia(cp, 3, 'toast CRT-025');
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        if (await modal.root.isVisible().catch(() => false)) await modal.botonCerrar.click().catch(() => {});
        await abrirCarro(page);
        await cerrarEstanDeVuelta(page);
        await expect(itemND(page, nombres.SKU_NO_DISPONIBLE), 'el ítem permanece en no disponibles').toBeVisible({ timeout: 20000 });
        await carro.capturarEvidencia(cp, undefined, undefined, { fullPage: true });
      });

      // --- Casos que cambian el carro (cada uno lo rearma) ---
      test(`${id('003')} · Reemplazar por un similar lo agrega a disponibles y quita el no disponible [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('003');
        const { carro, nombres } = await armarCarro(page, testData, cp, 'v1+nd1', true, V1, ND1);
        escribirEstado('roto');
        const antes = await subtotal(carro);
        await carro.capturarEvidencia(cp, 2, 'carro antes de reemplazar', { fullPage: true });
        await itemND(page, nombres.SKU_NO_DISPONIBLE).getByRole('button', { name: /^reemplazar$/i }).click();
        const modal = await new ModalSimilares(page).esperarAbierto();
        const dispAntes = await disponiblesEnCarro(page);
        await modal.botonesAgregar.first().click();
        await page.waitForTimeout(1500);
        await modal.capturar(cp, 3, 'similar agregado en el modal', page);
        await observarLoading(page);
        await modal.botonReemplazar.click();
        await expect(page.getByText(/tu carro ha sido actualizado/i).first(), 'toast «¡Tu carro ha sido actualizado!»').toBeVisible({ timeout: 30000 });
        await carro.capturarEvidencia(cp, 4, 'toast de carro actualizado');
        expect.soft(await huboLoading(page), 'estado de carga al reemplazar').toBe(true);
        await expect(itemND(page, nombres.SKU_NO_DISPONIBLE), 'el no disponible sale de la sección').toHaveCount(0, { timeout: 30000 });
        const nuevos = async () => (await disponiblesEnCarro(page)).filter((n) => !dispAntes.includes(n));
        await expect.poll(nuevos, { timeout: 20000, message: 'el similar entra a disponibles' }).toHaveLength(1);
        test.info().annotations.push({ type: 'similar agregado', description: (await nuevos())[0] });
        await expect.poll(() => subtotal(carro), { timeout: 30000, message: 'el resumen de precios se recalcula' }).not.toBe(antes);
        test.info().annotations.push({ type: 'subtotal', description: `${antes} → ${await subtotal(carro)} ` });
        await carro.capturarEvidencia(cp, undefined, undefined, { fullPage: true });
      });

      test(`${id('007')} · Eliminar el último no disponible hace desaparecer la sección [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('007');
        const { carro, nombres } = await armarCarro(page, testData, cp, 'v1+nd1', true, V1, ND1);
        escribirEstado('roto');
        await carro.capturarEvidencia(cp, 2, 'carro antes de eliminar', { fullPage: true });
        await observarLoading(page);
        await eliminarDe(page, nombres.SKU_NO_DISPONIBLE).click();
        expect(await sinConfirmacion(page), 'se elimina sin pedir confirmación').toBe(true);
        await expect(itemND(page, nombres.SKU_NO_DISPONIBLE), 'el ítem sale del carro').toHaveCount(0, { timeout: 30000 });
        expect.soft(await huboLoading(page), 'loading en el shelf').toBe(true);
        await expect(seccionND(page), 'la sección de no disponibles desaparece').toBeHidden({ timeout: 30000 });
        await expect(page.getByRole('button', { name: new RegExp(`^eliminar ${nombres.SKU_VALID_001.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i') }).first(),
          '{SKU_VALID_001} se mantiene').toBeVisible();
        await carro.capturarEvidencia(cp, undefined, undefined, { fullPage: true });
      });

      test(`${id('004')} · Un reemplazo parcial deja en no disponibles la cantidad restante [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('004');
        const { carro, nombres } = await armarCarro(page, testData, cp, 'v1+nd3', true, V1, [['SKU_NO_DISPONIBLE', 3]]);
        escribirEstado('roto');
        const item = itemND(page, nombres.SKU_NO_DISPONIBLE);
        await expect(item.getByText(/faltantes:\s*3\s*un/i), 'precondición: 3 unidades no disponibles').toBeVisible();
        await carro.capturarEvidencia(cp, 2, 'carro con el no disponible × 3', { fullPage: true });
        await item.getByRole('button', { name: /^reemplazar$/i }).click();
        const modal = await new ModalSimilares(page).esperarAbierto();
        const dispAntes = await disponiblesEnCarro(page);
        await modal.botonesAgregar.first().click();
        await page.waitForTimeout(1500);
        await modal.capturar(cp, 3, 'similar con cantidad 1 en el modal', page);
        await observarLoading(page);
        await modal.botonReemplazar.click();
        await expect(page.getByText(/tu carro ha sido actualizado/i).first(), 'toast de carro actualizado').toBeVisible({ timeout: 30000 });
        expect.soft(await huboLoading(page), 'estado de carga al reemplazar').toBe(true);
        await page.waitForTimeout(4000);
        await carro.capturarEvidencia(cp, 4, 'carro tras el reemplazo parcial', { fullPage: true });
        const textoItem = await item.innerText().catch(() => '(el ítem ya no está en no disponibles)');
        test.info().annotations.push({ type: 'no disponible tras reemplazar', description: textoItem.replace(/\s+/g, ' ') });
        await expect(item, `${nombres.SKU_NO_DISPONIBLE} permanece en no disponibles`).toBeVisible();
        await expect(item.getByText(/faltantes:\s*2\s*un/i), 'quedan 2 unidades (3 − 1)').toBeVisible();
        const nuevos = async () => (await disponiblesEnCarro(page)).filter((n) => !dispAntes.includes(n));
        await expect.poll(nuevos, { timeout: 20000, message: 'el similar entra a disponibles con cantidad 1' }).toHaveLength(1);
        const similar = (await nuevos())[0];
        test.info().annotations.push({ type: 'similar agregado', description: similar });
        await expect(page.getByRole('button', { name: `Sumar ${similar}`, exact: true }).locator('visible=true').first().locator('xpath=ancestor::*[contains(normalize-space(.),"c/u")][1]'),
          'el similar queda con cantidad 1').toContainText(/(^|\D)1\s*un\./);
        await carro.capturarEvidencia(cp);
      });

      test(`${id('005')} · Un carro solo con no disponibles muestra la sección expandida y el CTA deshabilitado [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('005');
        const { carro, nombres } = await armarCarro(page, testData, cp, 'nd1', true, [], ND1);
        await carro.capturarEvidencia(cp, 2, 'carro solo con no disponibles', { fullPage: true });
        const item = itemND(page, nombres.SKU_NO_DISPONIBLE);
        await expect(item, 'la sección se muestra expandida (el ítem está a la vista)').toBeVisible();
        await expect(item.getByText(/^pronto disponible$/i), 'badge «Pronto disponible»').toBeVisible();
        await expect(item.getByRole('button', { name: /^reemplazar$/i }), 'CTA «Reemplazar»').toBeVisible();
        await expect(eliminarDe(page, nombres.SKU_NO_DISPONIBLE), 'link «Eliminar»').toBeVisible();
        await expect(page.getByText(/^mis productos$/i).locator('visible=true'), 'sin sección de disponibles').toHaveCount(0);
        const cta = page.getByRole('button', { name: /continuar con la entrega|m[íi]nimo de compra/i }).locator('visible=true').first();
        test.info().annotations.push({ type: 'CTA', description: (await cta.innerText()).replace(/\s+/g, ' ') });
        await expect(cta, '«Continuar con la entrega» deshabilitado').toBeDisabled();
        await carro.capturarEvidencia(cp);
      });

      test(`${id('006')} · Eliminar un no disponible sin confirmar mantiene la sección si quedan otros [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('006');
        const { carro, nombres } = await armarCarro(page, testData, cp, 'v1+nd1+nd2', true, V1, [['SKU_NO_DISPONIBLE', 1], ['SKU_NO_DISPONIBLE_2', 1]]);
        escribirEstado('roto');
        await expect(itemND(page, nombres.SKU_NO_DISPONIBLE_2), 'precondición: {SKU_NO_DISPONIBLE_2} en no disponibles').toBeVisible();
        await carro.capturarEvidencia(cp, 2, 'carro con dos no disponibles', { fullPage: true });
        await observarLoading(page);
        await eliminarDe(page, nombres.SKU_NO_DISPONIBLE).click();
        expect(await sinConfirmacion(page), 'se elimina sin pedir confirmación').toBe(true);
        await expect(itemND(page, nombres.SKU_NO_DISPONIBLE), '{SKU_NO_DISPONIBLE} sale del carro').toHaveCount(0, { timeout: 30000 });
        expect.soft(await huboLoading(page), 'loading en el shelf').toBe(true);
        await expect(seccionND(page), 'la sección de no disponibles sigue visible').toBeVisible();
        await expect(itemND(page, nombres.SKU_NO_DISPONIBLE_2), 'con {SKU_NO_DISPONIBLE_2}').toBeVisible();
        await carro.capturarEvidencia(cp, undefined, undefined, { fullPage: true });
      });

      test(`${id('010')} · Un invitado ve la sección de no disponibles con Reemplazar y Eliminar [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('010');
        const { carro, nombres } = await armarCarro(page, testData, cp, 'g', false, V1, ND1);
        await carro.capturarEvidencia(cp, 2, 'carro del invitado con no disponibles', { fullPage: true });
        const item = itemND(page, nombres.SKU_NO_DISPONIBLE);
        await expect(seccionND(page), 'sección «Productos no disponibles»').toBeVisible();
        await expect(item.getByText(/^pronto disponible$/i), 'badge «Pronto disponible»').toBeVisible();
        await expect(item.getByRole('button', { name: /^reemplazar$/i }), 'CTA «Reemplazar»').toBeVisible();
        await expect(eliminarDe(page, nombres.SKU_NO_DISPONIBLE), 'link «Eliminar»').toBeVisible();
        await carro.capturarEvidencia(cp);
      });
    });
  }
});
