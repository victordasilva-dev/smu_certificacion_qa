import { Locator, Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import type { LoadedTestData } from './support/testData';
import { DESKTOP, DESKTOP_1280, MOBILE } from './support/viewports';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { PDPPage } from './pages/PDPPage';
import { CarroPage } from './pages/CarroPage';
import { MiniCarro } from './pages/MiniCarro';
import { LoginModal } from './pages/LoginModal';
import { loginConOtp } from './support/loginOtp';
import * as fs from 'fs';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { PLPCategoriaPage } from './pages/PLPCategoriaPage';
import { ShelfProducto } from './pages/ShelfProducto';
import { ModalSimilares } from './pages/ModalSimilares';
import { capturarEvidencia } from './support/evidencia';

/**
 * B2C-40 — Modal "Ver similares" de un producto sin stock.
 *
 * De los 34 TC de la planilla están aquí los 2 que se pueden correr con la data que declaran:
 * D-001 y M-001, que abren el modal desde el shelf de la PLP declarada en `{PLP_URL}`, donde hoy hay
 * un producto "Pronto disponible" con "Ver similares".
 *
 * El resto quedó en Bloqueado Data antes de tener `test()`: todos necesitan un producto sin stock y
 * declaran como tal `{SKU_PRODS_SIMILARES}` (000000000000628239-UN) —D-009/M-009, `{SKU_SIN_SIMILARES}`
 * (000000000000675191-UN)—, y los dos tienen stock en el ambiente: su PDP muestra "Agregar", no
 * "Ver similares" (verificado el 2026-09-28). Los de carro y minicarro piden además un carro con un
 * producto no disponible, y el de `{COMPRADOR_USER}` está vacío. Usar el producto de la PLP en esos
 * casos sería tomar la data de otra fila; se decidió con QA dejarlos bloqueados.
 */

/** La URL de la PLP que el TC declara, como ruta relativa. */
function rutaPLP(testData: LoadedTestData): string {
  const url = token(testData, 'PLP_URL');
  if (!url) throw new Error('Falta {PLP_URL} en el Excel de data: el TC lo declara como su contexto');
  return new URL(url).pathname.slice(1);
}

/**
 * Pasos 1-3: Home, la PLP declarada y el shelf sin stock con "Ver similares". Devuelve ese shelf.
 */
async function hastaElShelfSinStock(page: Page, testData: LoadedTestData, cp: string): Promise<ShelfProducto> {
  const home = new PaginaHabilitada(page);
  await home.goto();
  await home.capturarEvidencia(cp, 1, 'Home');

  const plp = new PLPCategoriaPage(page, rutaPLP(testData));
  await plp.goto();
  await expect(ShelfProducto.todos(page).first()).toBeVisible({ timeout: 60000 });
  // El listado llega por SSR: los botones existen antes de que React los hidrate, y un clic en ese
  // hueco no hace nada. Se espera a que la red se calme (ver B2C-59).
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await plp.capturarEvidencia(cp, 2, 'PLP declarada');

  const total = await ShelfProducto.todos(page).count();
  for (let i = 0; i < total; i++) {
    const shelf = ShelfProducto.enIndice(page, i);
    if (await shelf.verSimilares.count()) {
      await shelf.root.scrollIntoViewIfNeeded();
      await capturarEvidencia(shelf.root, cp, 3, 'producto sin stock con Ver similares');
      return shelf;
    }
  }
  throw new Error('La PLP declarada no tiene ningún producto con "Ver similares"');
}

const EINSTEIN = '**/product-to-product-einstein**';

function dato(testData: LoadedTestData, nombre: string): string {
  const v = token(testData, nombre);
  if (!v) throw new Error(`Falta {${nombre}} en el Excel de data: el TC lo declara`);
  return v;
}

/** Fija como invitado la dirección que la fila declara. */
async function fijarDireccion(page: Page, direccion: string): Promise<void> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  const numero = direccion.match(/\d+/)![0];
  await modal.fijarDireccionComoInvitado(direccion, new RegExp(`(?<!\\d)${numero}(?!\\d)`));
}

const botonVerSimilaresDeLaFicha = (page: Page) =>
  // En Mobile el botón puede ir en la barra fija, fuera del bloque principal de la ficha.
  page.getByRole('button', { name: /ver similares/i }).locator('visible=true').first();

/**
 * Ficha del SKU evitando la caché de página: tras cambiar el inventario, la URL limpia puede seguir
 * sirviendo la versión anterior durante un rato.
 */
async function irAFicha(page: Page, sku: string): Promise<void> {
  await page.goto(`/product/${sku}?qa=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
}

/**
 * Home → PDP del SKU declarado. Si el producto no está sin stock es la data la que no sirve, no el
 * producto bajo prueba.
 */
async function pdpSinStock(page: Page, testData: LoadedTestData, cp: string, skuToken = 'SKU_PRODS_SIMILARES', conDireccion = false): Promise<void> {
  if (conDireccion) await fijarDireccion(page, dato(testData, 'DIRECCION_DESPACHO_003'));
  else {
    const home = await new PaginaHabilitada(page).goto();
    await home.cookies.aceptarSiAparece();
  }
  const sku = dato(testData, skuToken);
  await irAFicha(page, sku);
  await new PDPPage(page).cookies.aceptarSiAparece();
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  const boton = botonVerSimilaresDeLaFicha(page);
  if (!(await boton.waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false))) {
    throw new Error(`PRECONDICION_NO_DISPONIBLE: la PDP de {${skuToken}} (${sku}) no muestra "Ver similares": el producto tiene stock`);
  }
  await capturarEvidencia(page, cp, 1, 'PDP del producto sin stock con Ver similares');
}

async function abrirModal(page: Page): Promise<ModalSimilares> {
  await botonVerSimilaresDeLaFicha(page).click();
  return new ModalSimilares(page).esperarAbierto();
}

/** PDP sin stock → modal abierto con su lista de similares cargada. */
async function modalConSimilares(page: Page, testData: LoadedTestData, cp: string, conDireccion = false): Promise<ModalSimilares> {
  await pdpSinStock(page, testData, cp, 'SKU_PRODS_SIMILARES', conDireccion);
  const modal = await abrirModal(page);
  await expect(modal.botonesAgregar.first(), 'el modal lista similares').toBeVisible({ timeout: 30000 });
  await capturarEvidencia(page, cp, 2, 'modal Ver similares con la lista cargada');
  return modal;
}

/** Sidebar derecho tipo overlay: pegado a la derecha, casi todo el alto, sin tapar la página. */
async function afirmarSidebarDerecho(modal: ModalSimilares): Promise<void> {
  const g = await modal.geometria();
  test.info().annotations.push({ type: 'geometria del modal', description: JSON.stringify(g) });
  if (g.anchoViewport < 600) {
    // Mobile: panel inferior (bottom sheet) anclado abajo, a todo el ancho y con la página visible arriba.
    expect(g.x, 'pegado al borde izquierdo').toBeLessThanOrEqual(24);
    expect(g.ancho, 'ancho completo').toBeGreaterThanOrEqual(g.anchoViewport - 48);
    expect(g.y + g.alto, 'anclado al borde inferior').toBeGreaterThanOrEqual(g.altoViewport - 24);
    expect(g.y, 'la página queda visible por encima').toBeGreaterThan(0);
    expect(g.conOverlay, 'overlay detrás del panel').toBe(true);
    return;
  }
  // El panel flota con un margen de 16 px respecto de los bordes.
  expect(g.anchoViewport - (g.x + g.ancho), 'pegado al borde derecho').toBeLessThanOrEqual(24);
  expect(g.x, 'queda en la mitad derecha').toBeGreaterThan(g.anchoViewport / 2);
  expect(g.alto, 'casi todo el alto').toBeGreaterThanOrEqual(g.altoViewport - 48);
  expect(g.ancho, 'no ocupa todo el ancho').toBeLessThan(g.anchoViewport * 0.6);
  expect(g.conOverlay, 'overlay detrás del panel').toBe(true);
}

/** Selecciona el primer similar y devuelve su nombre. */
async function agregarPrimerSimilar(modal: ModalSimilares): Promise<string> {
  await expect(modal.botonesAgregar.first(), 'la lista de similares cargó').toBeVisible({ timeout: 30000 });
  const [nombre] = await modal.nombresDeSimilares();
  await modal.botonesAgregar.first().click();
  await expect(modal.bloquesEnCarro.first(), 'aparece el bloque "En carro"').toBeVisible({ timeout: 15000 });
  return nombre;
}

const fragmento = (nombre: string) => nombre.split('|')[1].replace(/[…\.]+$/, '').trim().slice(0, 30);

/** El carro real no contiene el similar. */
async function afirmarCarroSin(page: Page, nombre: string, cp: string, paso: number): Promise<void> {
  const carro = await new CarroPage(page).goto();
  await expect(carro.carroVacio.or(carro.botonesEliminar.first()).first()).toBeVisible({ timeout: 30000 });
  await capturarEvidencia(page, cp, paso, 'carro despues de descartar la seleccion');
  const productos = await carro.productos();
  expect(productos.filter((p) => p.includes(fragmento(nombre))), 'el similar no está en el carro').toEqual([]);
}

const SESION = '.qa/auth/b40-comprador.json';

/** Reutiliza la sesión guardada (cookies y localStorage); si venció, entra con correo + OTP. */
async function iniciarSesionComprador(page: Page, testData: LoadedTestData): Promise<PaginaHabilitada> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  if (await login.disparador.isVisible().catch(() => false)) await loginConOtp(page, dato(testData, 'COMPRADOR_USER'));
  await expect(login.disparador, 'sesión iniciada').toBeHidden({ timeout: 30000 });
  await page.context().storageState({ path: SESION });
  return home;
}

/** Botón de la sección de no disponibles: la tienda lo rotula "Reemplazar" (el TC dice "Ver similares"). */
const REEMPLAZAR_NO_DISPONIBLE = /^(reemplazar|ver similares)$/i;

const textoPlano = async (l: Locator) => (await l.innerText()).replace(/\n+/g, ' | ');
const subtotalDe = (texto: string) => Number(texto.match(/Subtotal \| \$([\d.]+)/)?.[1]?.replace(/\./g, '') ?? NaN);

/** Carro del comprador con el producto declarado en "Productos no disponibles". Devuelve su nombre. */
async function carroConNoDisponible(page: Page, testData: LoadedTestData, cp: string): Promise<string> {
  await iniciarSesionComprador(page, testData);
  await page.goto(dato(testData, 'CART_URL'));
  const main = page.locator('main');
  const faltantes = main.getByText(/faltantes: \d+ un/i).first();
  let listo = await faltantes.waitFor({ state: 'visible', timeout: 60000 }).then(() => true, () => false);
  if (!listo) {
    // El carro a veces se queda en el esqueleto de carga: se recarga una vez.
    await page.reload();
    listo = await faltantes.waitFor({ state: 'visible', timeout: 60000 }).then(() => true, () => false);
  }
  if (!listo) throw new Error('PRECONDICION_NO_DISPONIBLE: el carro de {COMPRADOR_USER} no tiene un producto en "Productos no disponibles"');
  await capturarEvidencia(page, cp, 2, 'carro con producto no disponible');
  const texto = await textoPlano(main);
  return texto.match(/Pronto disponible \| ([^|]+?) \| Faltantes/)![1].trim();
}

/** Abre el modal desde la sección de no disponibles y exige que sea el de ese producto. */
async function abrirDesdeNoDisponibles(page: Page, contenedor: Locator, original: string, cp: string): Promise<ModalSimilares> {
  const boton = contenedor.getByRole('button', { name: REEMPLAZAR_NO_DISPONIBLE }).first();
  test.info().annotations.push({ type: 'rotulo del boton', description: (await boton.innerText()).trim() });
  await boton.click();
  const modal = new ModalSimilares(page);
  const abrio = await modal.titulo.waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false);
  if (!abrio) await capturarEvidencia(page, cp, 4, 'despues del clic no se abre el modal');
  expect(abrio, `el modal "Productos similares" se abre (quedó en ${new URL(page.url()).pathname})`).toBe(true);
  await expect(modal.botonesAgregar.first()).toBeVisible({ timeout: 30000 });
  expect(await modal.nombreDelOriginal(), 'el modal corresponde al producto no disponible').toContain(original);
  await afirmarSidebarDerecho(modal);
  const similares = await modal.nombresDeSimilares();
  test.info().annotations.push({
    type: 'el producto sin stock aparece como similar',
    description: String(similares.some((n) => n.endsWith(original))),
  });
  await capturarEvidencia(page, cp, 4, 'modal abierto sobre el no disponible');
  return modal;
}

/** "Mis productos" llega plegada cuando hay no disponibles o tras reemplazar: se despliega. */
async function desplegarMisProductos(page: Page, producto: string): Promise<Locator> {
  // En Mobile el modal trunca el nombre ("…La Crian…"): se compara por su comienzo.
  const comienzo = producto.split('|')[1].replace(/[…\.]+$/, '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // En Mobile el botón es solo "Eliminar", sin nombre: el producto se reconoce por su texto.
  const item = page.locator('main').getByText(new RegExp(comienzo)).locator('visible=true').first();
  if (!(await item.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false))) {
    // Desktop despliega con el título; en Mobile hay un botón "Mostrar más".
    const mas = page.locator('main').getByText(/^mostrar m[áa]s$/i).first();
    if (await mas.isVisible().catch(() => false)) await mas.click();
    else await page.locator('main').getByText(/^mis productos$/i).first().click({ timeout: 10000 });
  }
  return item;
}

/** Selecciona el similar número `orden` distinto del producto que se reemplaza. */
async function seleccionarOtro(modal: ModalSimilares, original: string, orden: number): Promise<string> {
  const similares = await modal.nombresDeSimilares();
  const indices = similares.map((n, i) => (n.endsWith(original) ? -1 : i)).filter((i) => i >= 0);
  expect(await modal.botonesAgregar.count(), 'cada similar tiene "Agregar"').toBe(similares.length);
  await modal.botonesAgregar.nth(indices[orden]).click();
  await expect(modal.bloquesEnCarro.first()).toBeVisible({ timeout: 15000 });
  return similares[indices[orden]];
}

test.describe('B2C-40 — Modal Ver similares', () => {
  test.describe('Desktop 1280x900', () => {
    test.use(DESKTOP_1280);

    test("TC-40-D-001 · Clic en 'Ver similares' desde shelf en contexto de navegacion abre el modal (Desktop)", async ({ page, testData }) => {
      const cp = 'TC-40-D-001';
      const shelf = await hastaElShelfSinStock(page, testData, cp);

      // Pasos 4-5 — clic en "Ver similares": se abre el modal.
      await shelf.verSimilares.click();
      const modal = await new ModalSimilares(page).esperarAbierto();
      await expect(modal.referenciaOriginal).toBeVisible();

      // Paso 6 — sidebar lateral derecho tipo overlay: pegado al borde derecho, alto completo, más
      // angosto que la pantalla (la página queda a la vista) y con overlay detrás.
      await expect(modal.botonesAgregar.first()).toBeVisible({ timeout: 30000 });
      const g = await modal.geometria();
      expect(g.x + g.ancho, 'borde derecho del panel = borde derecho del viewport').toBeGreaterThanOrEqual(g.anchoViewport - 1);
      expect(g.alto, 'alto completo').toBeGreaterThanOrEqual(g.altoViewport - 1);
      expect(g.ancho, 'no ocupa todo el ancho').toBeLessThan(g.anchoViewport * 0.6);
      expect(g.conOverlay, 'overlay detrás del panel').toBe(true);
      await modal.capturar(cp, 5, 'modal abierto', page);
      await modal.capturar(cp);
    });
  });

  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);
    test.beforeEach(() => test.setTimeout(240000));

    test("TC-40-D-002 · Clic en 'Ver similares' desde la PDP abre el modal (Desktop)", async ({ page, testData }) => {
      const cp = 'TC-40-D-002';
      await pdpSinStock(page, testData, cp);
      const url = page.url();
      const modal = await abrirModal(page);
      await expect(modal.botonesAgregar.first()).toBeVisible({ timeout: 30000 });
      await afirmarSidebarDerecho(modal);
      expect(page.url(), 'la PDP sigue en el fondo').toBe(url);
      await expect(new PDPPage(page).core).toBeVisible();
      await capturarEvidencia(page, cp);
    });

    test("TC-40-D-005 · Modal 'Ver similares' como sidebar lateral derecho (Desktop)", async ({ page, testData }) => {
      const cp = 'TC-40-D-005';
      const modal = await modalConSimilares(page, testData, cp);
      await afirmarSidebarDerecho(modal);
      await expect(new PDPPage(page).core, 'la página de fondo sigue visible').toBeVisible();
      // Scroll interno: el panel tiene un contenedor que desborda y se puede desplazar.
      const scroll = await modal.root.evaluate((raiz) => {
        const el = [raiz, ...Array.from(raiz.querySelectorAll('*'))].find(
          (e) => e.scrollHeight > e.clientHeight + 5 && /(auto|scroll)/.test(getComputedStyle(e).overflowY),
        );
        if (!el) return null;
        el.scrollTop = el.scrollHeight;
        return { alto: el.clientHeight, contenido: el.scrollHeight, desplazado: el.scrollTop };
      });
      expect(scroll, 'el contenido supera el alto y tiene scroll interno').not.toBeNull();
      expect(scroll!.desplazado).toBeGreaterThan(0);
      await capturarEvidencia(page, cp);
    });

    test('TC-40-D-006 · Elementos estructurales del modal (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-40-D-006';
      const modal = await modalConSimilares(page, testData, cp);
      await expect.soft(modal.titulo, 'título "Productos similares"').toBeVisible();
      await expect.soft(modal.botonCerrar, 'botón cerrar (X)').toBeVisible();
      await expect.soft(modal.referenciaOriginal, 'referencia al producto original').toBeVisible();
      expect.soft(await modal.nombreDelOriginal(), 'nombre "Marca | Nombre" del original').toContain('|');
      expect.soft(await modal.root.locator('img').count(), 'miniatura del original e imágenes de similares').toBeGreaterThan(1);
      const similares = await modal.nombresDeSimilares();
      expect.soft(similares.length, 'lista de similares con marca | nombre').toBeGreaterThan(0);
      expect.soft(await modal.botonesAgregar.count(), 'un "Agregar" por similar').toBe(similares.length);
      expect.soft((await modal.root.innerText()).match(/\$\s?[\d.]+/g)?.length ?? 0, 'precios').toBeGreaterThanOrEqual(similares.length);
      await expect.soft(modal.botonReemplazar, 'botón "Reemplazar productos"').toBeInViewport();
      const antes = (await modal.botonReemplazar.boundingBox())!;
      await modal.botonesAgregar.last().scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
      const despues = (await modal.botonReemplazar.boundingBox())!;
      expect.soft(Math.round(despues.y), 'el botón queda fijo al desplazar').toBe(Math.round(antes.y));
      await expect.soft(modal.botonReemplazar).toBeInViewport();
      await capturarEvidencia(page, cp);
    });

    test('TC-40-D-007 · Skeleton mientras cargan los similares (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-40-D-007';
      const home = await new PaginaHabilitada(page).goto();
      await home.cookies.aceptarSiAparece();
      // Se demora la respuesta de Einstein desde antes de abrir la ficha: si no, los similares ya
      // llegaron (los pide el carrusel de la PDP) y el modal abre con el contenido listo.
      await page.route(EINSTEIN, async (ruta) => {
        await new Promise((r) => setTimeout(r, 25000));
        await ruta.continue().catch(() => {});
      });
      await irAFicha(page, dato(testData, 'SKU_PRODS_SIMILARES'));
      await expect(botonVerSimilaresDeLaFicha(page)).toBeVisible({ timeout: 30000 });
      const modal = await abrirModal(page);
      const cargando = modal.root.locator('.chakra-skeleton, .chakra-spinner, [class*="skeleton" i]').locator('visible=true');
      await expect.soft(cargando.first(), 'skeleton/loader mientras carga').toBeVisible({ timeout: 5000 });
      await capturarEvidencia(page, cp, 2, 'modal recien abierto mientras carga');
      await expect(modal.botonesAgregar.first(), 'llega el contenido real').toBeVisible({ timeout: 40000 });
      await expect.soft(cargando, 'no queda skeleton junto al contenido').toHaveCount(0, { timeout: 15000 });
      await capturarEvidencia(page, cp);
    });

    test('TC-40-D-008 · Similares disponibles y con precio vigente (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-40-D-008';
      const modal = await modalConSimilares(page, testData, cp);
      await expect.soft(modal.root.getByText(/pronto disponible/i), 'ningún similar sin stock').toHaveCount(0);
      await expect.soft(modal.root.getByRole('button', { name: /ver similares/i })).toHaveCount(0);
      const similares = await modal.nombresDeSimilares();
      expect(similares.length).toBeGreaterThan(0);
      expect.soft(await modal.botonesAgregar.count(), 'todos se pueden agregar').toBe(similares.length);
      const original = await modal.nombreDelOriginal();
      expect.soft(similares, 'el producto sin stock no se lista como similar').not.toContain(original);
      // Precio vigente: el del primer similar se contrasta con el de su ficha.
      const texto = await modal.root.innerText();
      // En la tarjeta el precio va encima del nombre: es el último monto (sin el "x kg") antes de él.
      const antesDelNombre = texto.slice(0, texto.indexOf(similares[0]));
      const precio = antesDelNombre.match(/\$\s?\d[\d.]*(?![\d.]*\s*x)/g)!.pop()!;
      test.info().annotations.push({ type: 'similares', description: JSON.stringify({ similares, primerPrecio: precio }) });
      await capturarEvidencia(page, cp);
      await page.goto(`/search?q=${encodeURIComponent(fragmento(similares[0]))}`);
      const tarjeta = ShelfProducto.todos(page).filter({ hasText: fragmento(similares[0]) }).first();
      await expect(page.locator('main').getByText(fragmento(similares[0])).first()).toBeVisible({ timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await capturarEvidencia(page, cp, 3, 'precio del primer similar en el buscador');
      await expect.soft(tarjeta.count().then((n) => (n ? tarjeta.innerText() : page.locator('main').innerText())), 'mismo precio fuera del modal').resolves.toContain(precio);
    });

    test('TC-40-D-009 · Sin similares: estado vacío NAV015 (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-40-D-009';
      await pdpSinStock(page, testData, cp, 'SKU_SIN_SIMILARES', true);
      const modal = new ModalSimilares(page);
      await botonVerSimilaresDeLaFicha(page).click();
      const dialogo = page.locator('[role="dialog"]').filter({ hasText: /productos similares/i }).locator('visible=true').first();
      await dialogo.waitFor({ state: 'visible', timeout: 30000 });
      await expect(dialogo.getByText(/NAV015/).or(modal.botonesAgregar.first()).first()).toBeVisible({ timeout: 30000 });
      await capturarEvidencia(page, cp, 3, 'modal despues de cargar');
      if (await modal.botonesAgregar.count()) {
        const n = (await modal.nombresDeSimilares()).length;
        throw new Error(`PRECONDICION_NO_DISPONIBLE: {SKU_SIN_SIMILARES} sí tiene similares en Einstein (el modal lista ${n}); hace falta un producto sin stock sin similares`);
      }
      await expect.soft(dialogo.locator('img').first(), 'imagen del estado vacío').toBeVisible();
      await expect.soft(dialogo).toContainText(/lo sentimos.*no tiene otros similares/i);
      await expect.soft(dialogo).toContainText('NAV015');
      await dialogo.getByRole('button', { name: /^entendido$/i }).click();
      await expect(dialogo).toBeHidden();
    });

    test('TC-40-D-010 · Error de Einstein: estado de error NAV016 (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-40-D-010';
      await fijarDireccion(page, dato(testData, 'DIRECCION_DESPACHO_003'));
      // Error de servidor simulado en el recomendador, desde antes de abrir la ficha para que no
      // haya una respuesta buena en caché.
      let simuladas = 0;
      await page.route(EINSTEIN, (ruta) => {
        simuladas += 1;
        return ruta.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"simulado por QA"}' });
      });
      await irAFicha(page, dato(testData, 'SKU_PRODS_SIMILARES'));
      await expect(botonVerSimilaresDeLaFicha(page)).toBeVisible({ timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await capturarEvidencia(page, cp, 1, 'PDP del producto sin stock con Ver similares');
      await botonVerSimilaresDeLaFicha(page).click();
      const dialogo = page.locator('[role="dialog"]').filter({ hasText: /productos similares|lo sentimos/i }).locator('visible=true').first();
      await dialogo.waitFor({ state: 'visible', timeout: 30000 });
      await dialogo.getByText(/NAV01\d/).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
      await capturarEvidencia(page, cp, 4, 'modal con el recomendador en error');
      expect(simuladas, 'el recomendador respondió el error simulado').toBeGreaterThan(0);
      await expect.soft(dialogo.locator('img').first(), 'imagen del estado de error').toBeVisible();
      await expect.soft(dialogo, 'mensaje de error').toContainText(/lo sentimos.*no tiene otros similares/i);
      await expect.soft(dialogo, 'código NAV016').toContainText('NAV016', { timeout: 5000 });
      const entendido = dialogo.getByRole('button', { name: /^entendido$/i });
      await expect(entendido, 'botón "Entendido"').toBeVisible({ timeout: 5000 });
      await entendido.click();
      await expect(dialogo, 'el modal se cierra').toBeHidden();
    });

    test("TC-40-D-011 · Agregar un similar muestra 'En carro' dentro del modal (Desktop)", async ({ page, testData }) => {
      const cp = 'TC-40-D-011';
      const modal = await modalConSimilares(page, testData, cp, true);
      const antes = await modal.botonesAgregar.count();
      await agregarPrimerSimilar(modal);
      await expect(modal.root).toContainText(/1 un\./);
      await expect(modal.botonesQuitar.first(), 'control para quitar (−)').toBeVisible();
      await expect(modal.botonesAumentar.first(), 'control para aumentar (+)').toBeVisible();
      await expect(modal.botonesAgregar, 'los demás siguen disponibles').toHaveCount(antes - 1);
      await capturarEvidencia(page, cp, 3, 'primer similar en carro');
      await modal.botonesAgregar.first().click();
      await expect(modal.bloquesEnCarro).toHaveCount(2, { timeout: 15000 });
      await capturarEvidencia(page, cp);
    });

    test("TC-40-D-012 · Lo seleccionado no entra al carro sin 'Reemplazar productos' (Desktop)", async ({ page, testData }) => {
      const cp = 'TC-40-D-012';
      const modal = await modalConSimilares(page, testData, cp, true);
      const header = new PaginaHabilitada(page).header;
      const antes = await header.conteoAnunciadoCarrito();
      const nombre = await agregarPrimerSimilar(modal);
      await page.waitForTimeout(4000);
      expect(await header.conteoAnunciadoCarrito(), 'el contador del header no cambia').toBe(antes);
      await capturarEvidencia(page, cp, 3, 'seleccionado sin confirmar');
      await afirmarCarroSin(page, nombre, cp, 5);
    });

    test.describe(() => {
    test.use({ storageState: async ({}, use) => use(fs.existsSync(SESION) ? SESION : undefined) });
    test("TC-40-D-013 · 'Reemplazar productos' desde navegación agrega el similar (Desktop)", { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-40-D-013';
      // La fila dice "Guest" pero declara {COMPRADOR_USER}: sin método de entrega el sitio no deja
      // agregar al carro, así que se ejecuta con la cuenta que la fila declara.
      const home = await iniciarSesionComprador(page, testData);
      const sku = dato(testData, 'SKU_PRODS_SIMILARES');
      await page.goto(`/search?q=${sku}&qa=${Date.now()}`);
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      const boton = page.locator('main').getByRole('button', { name: /ver similares/i }).locator('visible=true').first();
      if (!(await boton.waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false))) {
        throw new Error(`PRECONDICION_NO_DISPONIBLE: el shelf de {SKU_PRODS_SIMILARES} (${sku}) no muestra "Ver similares"`);
      }
      await capturarEvidencia(page, cp, 1, 'shelf sin stock');
      await boton.click();
      const modal = await new ModalSimilares(page).esperarAbierto();
      const antes = (await home.header.conteoAnunciadoCarrito()) ?? 0;
      const nombre = await agregarPrimerSimilar(modal);
      await capturarEvidencia(page, cp, 2, 'similar seleccionado');
      await modal.botonReemplazar.click();
      await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 30000 });
      await expect.poll(() => home.header.conteoAnunciadoCarrito(), { message: 'el contador suma el producto', timeout: 30000 }).toBe(antes + 1);
      await capturarEvidencia(page, cp, 4, 'contador del carro actualizado');
      const carro = await new CarroPage(page).goto();
      await expect.poll(async () => (await carro.productos()).join(' | '), { timeout: 30000 }).toContain(fragmento(nombre));
      await capturarEvidencia(page, cp);
    });

    });

    test.describe('Carro con producto no disponible', () => {
      test.use({ storageState: async ({}, use) => use(fs.existsSync(SESION) ? SESION : undefined) });

      test("TC-40-D-003 · 'Ver similares' desde el Carro abre el modal (Desktop)", { tag: '@otp' }, async ({ page, testData }) => {
        const cp = 'TC-40-D-003';
        const original = await carroConNoDisponible(page, testData, cp);
        await abrirDesdeNoDisponibles(page, page.locator('main'), original, cp);
        await capturarEvidencia(page, cp);
      });

      test("TC-40-D-004 · 'Ver similares' desde el Minicarro abre el modal (Desktop)", { tag: '@otp' }, async ({ page, testData }) => {
        const cp = 'TC-40-D-004';
        const home = await iniciarSesionComprador(page, testData);
        await home.header.miniCarrito.first().click();
        const mini = new MiniCarro(page);
        await mini.esperarAbierto();
        const listo = await mini.root.getByText(/faltantes: \d+ un/i).first().waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false);
        if (!listo) throw new Error('PRECONDICION_NO_DISPONIBLE: el minicarro no tiene un producto no disponible');
        await capturarEvidencia(page, cp, 2, 'minicarro con producto no disponible');
        const original = (await textoPlano(mini.root)).match(/Pronto disponible \| ([^|]+?) \| Faltantes/)![1].trim();
        await abrirDesdeNoDisponibles(page, mini.root, original, cp);
        await capturarEvidencia(page, cp);
      });

      test('TC-40-D-015 · Reemplazo parcial desde el carro (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
        const cp = 'TC-40-D-015';
        const iniciales = Number(dato(testData, 'UNIDADES_CARRITO_INICIAL_2'));
        const original = await carroConNoDisponible(page, testData, cp);
        const main = page.locator('main');
        await expect(main, 'cantidad faltante inicial declarada').toContainText(new RegExp(`faltantes: ${iniciales} un`, 'i'));
        const antes = subtotalDe(await textoPlano(main));
        const modal = await abrirDesdeNoDisponibles(page, main, original, cp);
        const similar = await seleccionarOtro(modal, original, 0);
        await capturarEvidencia(page, cp, 5, 'similar con 1 unidad seleccionada');
        await modal.botonReemplazar.click();
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 30000 });
        await expect(main, 'el original queda con lo no cubierto').toContainText(new RegExp(`faltantes: ${iniciales - 1} un`, 'i'), { timeout: 45000 });
        await expect(await desplegarMisProductos(page, similar), 'el similar está en el carro').toBeVisible();
        const texto = await textoPlano(main);
        expect(texto).toContain('1 un.');
        expect(subtotalDe(texto), 'el subtotal se recalcula').toBeGreaterThan(antes);
        test.info().annotations.push({ type: 'carro despues', description: texto.slice(0, 500) });
        await capturarEvidencia(page, cp);
      });

      test('TC-40-D-014 · Reemplazar desde el carro elimina el original y recalcula (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
        const cp = 'TC-40-D-014';
        const original = await carroConNoDisponible(page, testData, cp);
        const main = page.locator('main');
        const previo = await textoPlano(main);
        const antes = subtotalDe(previo);
        const faltan = Number(previo.match(/Faltantes: (\d+) un/)![1]);
        const modal = await abrirDesdeNoDisponibles(page, main, original, cp);
        const similar = await seleccionarOtro(modal, original, 1);
        // Se cubre toda la cantidad faltante.
        for (let n = 1; n < faltan; n += 1) await modal.botonesAumentar.first().click();
        await capturarEvidencia(page, cp, 5, 'similar seleccionado');
        await modal.botonReemplazar.click();
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 30000 });
        await expect(main.getByText(/faltantes: \d+ un/i), 'el original sale de no disponibles').toHaveCount(0, { timeout: 45000 });
        await expect(await desplegarMisProductos(page, similar), 'el similar está en disponibles').toBeVisible();
        await expect(main.getByRole('button', { name: `Eliminar ${original}`, exact: true })).toHaveCount(0);
        const texto = await textoPlano(main);
        expect(subtotalDe(texto), 'el subtotal se recalcula').toBeGreaterThan(antes);
        test.info().annotations.push({ type: 'carro despues', description: texto.slice(0, 500) });
        await capturarEvidencia(page, cp);
      });
    });

    for (const [cp, como] of [['TC-40-D-016', 'x'], ['TC-40-D-017', 'overlay']] as const) {
      const titulo = como === 'x' ? 'Cerrar con la X descarta la selección' : 'Clic en el overlay cierra sin guardar';
      test(`${cp} · ${titulo} (Desktop)`, async ({ page, testData }) => {
        const modal = await modalConSimilares(page, testData, cp);
        const header = new PaginaHabilitada(page).header;
        const url = page.url();
        const antes = await header.conteoAnunciadoCarrito();
        const nombre = await agregarPrimerSimilar(modal);
        await capturarEvidencia(page, cp, 3, 'similar seleccionado');
        if (como === 'x') await modal.botonCerrar.click();
        else await page.mouse.click(200, 450);
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 15000 });
        await page.waitForTimeout(3000);
        expect(page.url(), 'sigue en el mismo contexto').toBe(url);
        expect(await header.conteoAnunciadoCarrito(), 'el contador no cambia').toBe(antes);
        await capturarEvidencia(page, cp, 4, 'modal cerrado');
        await afirmarCarroSin(page, nombre, cp, 7);
      });
    }
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test("TC-40-M-001 · Tap en 'Ver similares' desde shelf en contexto de navegacion abre el modal (Mobile)", async ({ page, testData }) => {
      const cp = 'TC-40-M-001';
      const shelf = await hastaElShelfSinStock(page, testData, cp);

      // Paso 4 — tap en "Ver similares".
      await shelf.verSimilares.click();
      const modal = await new ModalSimilares(page).esperarAbierto();

      // Pasos 5-6 — bottom sheet: ancho completo, anclado al borde inferior y con la página visible
      // por encima; visible y funcional (lista de similares con "Agregar").
      await expect(modal.botonesAgregar.first()).toBeVisible({ timeout: 30000 });
      const g = await modal.geometria();
      expect(g.x, 'empieza en el borde izquierdo').toBeLessThanOrEqual(1);
      expect(g.ancho, 'ancho completo').toBeGreaterThanOrEqual(g.anchoViewport - 1);
      expect(g.y + g.alto, 'anclado al borde inferior').toBeGreaterThanOrEqual(g.altoViewport - 1);
      expect(g.y, 'la página queda visible por encima').toBeGreaterThan(0);
      await expect(modal.referenciaOriginal).toBeVisible();
      await modal.capturar(cp, 5, 'bottom sheet abierto', page);
      await modal.capturar(cp);
    });
  });

  test.describe('Mobile 390x844 (SP1)', () => {
    test.use({ ...MOBILE, hasTouch: true });
    test.beforeEach(() => test.setTimeout(240000));

    test("TC-40-M-002 · Clic en 'Ver similares' desde la PDP abre el modal (Mobile)", async ({ page, testData }) => {
      const cp = 'TC-40-M-002';
      await pdpSinStock(page, testData, cp);
      const url = page.url();
      const modal = await abrirModal(page);
      await expect(modal.botonesAgregar.first()).toBeVisible({ timeout: 30000 });
      await afirmarSidebarDerecho(modal);
      expect(page.url(), 'la PDP sigue en el fondo').toBe(url);
      await expect(new PDPPage(page).core).toBeVisible();
      await capturarEvidencia(page, cp);
    });

    test("TC-40-M-005 · Modal 'Ver similares' como sidebar lateral derecho (Mobile)", async ({ page, testData }) => {
      const cp = 'TC-40-M-005';
      const modal = await modalConSimilares(page, testData, cp);
      await afirmarSidebarDerecho(modal);
      await expect(new PDPPage(page).core, 'la página de fondo sigue visible').toBeVisible();
      // Scroll interno: el panel tiene un contenedor que desborda y se puede desplazar.
      const scroll = await modal.root.evaluate((raiz) => {
        const el = [raiz, ...Array.from(raiz.querySelectorAll('*'))].find(
          (e) => e.scrollHeight > e.clientHeight + 5 && /(auto|scroll)/.test(getComputedStyle(e).overflowY),
        );
        if (!el) return null;
        el.scrollTop = el.scrollHeight;
        return { alto: el.clientHeight, contenido: el.scrollHeight, desplazado: el.scrollTop };
      });
      expect(scroll, 'el contenido supera el alto y tiene scroll interno').not.toBeNull();
      expect(scroll!.desplazado).toBeGreaterThan(0);
      await capturarEvidencia(page, cp, 4, 'bottom sheet abierto');
      await modal.root.evaluate((raiz) => [raiz, ...Array.from(raiz.querySelectorAll('*'))].forEach((e) => (e.scrollTop = 0)));
      await modal.deslizarAbajo();
      await expect(modal.root, 'el bottom sheet se desliza hacia abajo').toBeHidden({ timeout: 10000 });
      await capturarEvidencia(page, cp);
    });

    test('TC-40-M-006 · Elementos estructurales del modal (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-40-M-006';
      const modal = await modalConSimilares(page, testData, cp);
      await expect.soft(modal.titulo, 'título "Productos similares"').toBeVisible();
      await expect.soft(modal.botonCerrar, 'botón cerrar (X)').toBeVisible();
      await expect.soft(modal.referenciaOriginal, 'referencia al producto original').toBeVisible();
      expect.soft(await modal.nombreDelOriginal(), 'nombre "Marca | Nombre" del original').toContain('|');
      expect.soft(await modal.root.locator('img').count(), 'miniatura del original e imágenes de similares').toBeGreaterThan(1);
      const similares = await modal.nombresDeSimilares();
      expect.soft(similares.length, 'lista de similares con marca | nombre').toBeGreaterThan(0);
      expect.soft(await modal.botonesAgregar.count(), 'un "Agregar" por similar').toBe(similares.length);
      expect.soft((await modal.root.innerText()).match(/\$\s?[\d.]+/g)?.length ?? 0, 'precios').toBeGreaterThanOrEqual(similares.length);
      await expect.soft(modal.botonReemplazar, 'botón "Reemplazar productos"').toBeInViewport();
      const antes = (await modal.botonReemplazar.boundingBox())!;
      await modal.botonesAgregar.last().scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
      const despues = (await modal.botonReemplazar.boundingBox())!;
      expect.soft(Math.round(despues.y), 'el botón queda fijo al desplazar').toBe(Math.round(antes.y));
      await expect.soft(modal.botonReemplazar).toBeInViewport();
      await capturarEvidencia(page, cp);
    });

    test('TC-40-M-007 · Skeleton mientras cargan los similares (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-40-M-007';
      const home = await new PaginaHabilitada(page).goto();
      await home.cookies.aceptarSiAparece();
      // Se demora la respuesta de Einstein desde antes de abrir la ficha: si no, los similares ya
      // llegaron (los pide el carrusel de la PDP) y el modal abre con el contenido listo.
      await page.route(EINSTEIN, async (ruta) => {
        await new Promise((r) => setTimeout(r, 25000));
        await ruta.continue().catch(() => {});
      });
      // En Mobile la ficha llega con los similares ya resueltos desde el servidor: la carga se
      // observa abriendo el modal desde el shelf del buscador, que los pide en el navegador.
      await page.goto(`/search?q=${dato(testData, 'SKU_PRODS_SIMILARES')}&qa=${Date.now()}`);
      const boton = page.locator('main').getByRole('button', { name: /ver similares/i }).locator('visible=true').first();
      await expect(boton).toBeVisible({ timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      // También se demora la carga de las fichas de los similares: sin eso el panel puede resolverse
      // desde las recomendaciones del catálogo antes de que se vea la carga.
      await page.route(/shopper-products\/.*\/products\?/, async (ruta) => {
        await new Promise((r) => setTimeout(r, 12000));
        await ruta.continue().catch(() => {});
      });
      await boton.click();
      const modal = new ModalSimilares(page);
      await page.locator('[role="dialog"]').filter({ hasText: /productos similares/i }).first().waitFor({ state: 'visible', timeout: 30000 });
      const cargando = modal.root.locator('.chakra-skeleton, .chakra-spinner, [class*="skeleton" i]').locator('visible=true');
      await expect.soft(cargando.first(), 'skeleton/loader mientras carga').toBeVisible({ timeout: 5000 });
      await capturarEvidencia(page, cp, 2, 'modal recien abierto mientras carga');
      await expect(modal.botonesAgregar.first(), 'llega el contenido real').toBeVisible({ timeout: 40000 });
      await expect.soft(cargando, 'no queda skeleton junto al contenido').toHaveCount(0, { timeout: 15000 });
      await capturarEvidencia(page, cp);
    });

    test('TC-40-M-008 · Similares disponibles y con precio vigente (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-40-M-008';
      const modal = await modalConSimilares(page, testData, cp);
      await expect.soft(modal.root.getByText(/pronto disponible/i), 'ningún similar sin stock').toHaveCount(0);
      await expect.soft(modal.root.getByRole('button', { name: /ver similares/i })).toHaveCount(0);
      const similares = await modal.nombresDeSimilares();
      expect(similares.length).toBeGreaterThan(0);
      expect.soft(await modal.botonesAgregar.count(), 'todos se pueden agregar').toBe(similares.length);
      const original = await modal.nombreDelOriginal();
      expect.soft(similares, 'el producto sin stock no se lista como similar').not.toContain(original);
      // Precio vigente: el del primer similar se contrasta con el de su ficha.
      const texto = await modal.root.innerText();
      // En la tarjeta el precio va encima del nombre: es el último monto (sin el "x kg") antes de él.
      const antesDelNombre = texto.slice(0, texto.indexOf(similares[0]));
      const precio = antesDelNombre.match(/\$\s?\d[\d.]*(?![\d.]*\s*x)/g)!.pop()!;
      test.info().annotations.push({ type: 'similares', description: JSON.stringify({ similares, primerPrecio: precio }) });
      await capturarEvidencia(page, cp);
      await page.goto(`/search?q=${encodeURIComponent(fragmento(similares[0]))}`);
      const tarjeta = ShelfProducto.todos(page).filter({ hasText: fragmento(similares[0]) }).first();
      await expect(page.locator('main').getByText(fragmento(similares[0])).first()).toBeVisible({ timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await capturarEvidencia(page, cp, 3, 'precio del primer similar en el buscador');
      await expect.soft(tarjeta.count().then((n) => (n ? tarjeta.innerText() : page.locator('main').innerText())), 'mismo precio fuera del modal').resolves.toContain(precio);
    });

    test('TC-40-M-009 · Sin similares: estado vacío NAV015 (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-40-M-009';
      await pdpSinStock(page, testData, cp, 'SKU_SIN_SIMILARES', true);
      const modal = new ModalSimilares(page);
      await botonVerSimilaresDeLaFicha(page).click();
      const dialogo = page.locator('[role="dialog"]').filter({ hasText: /productos similares/i }).locator('visible=true').first();
      await dialogo.waitFor({ state: 'visible', timeout: 30000 });
      await expect(dialogo.getByText(/NAV015/).or(modal.botonesAgregar.first()).first()).toBeVisible({ timeout: 30000 });
      await capturarEvidencia(page, cp, 3, 'modal despues de cargar');
      if (await modal.botonesAgregar.count()) {
        const n = (await modal.nombresDeSimilares()).length;
        throw new Error(`PRECONDICION_NO_DISPONIBLE: {SKU_SIN_SIMILARES} sí tiene similares en Einstein (el modal lista ${n}); hace falta un producto sin stock sin similares`);
      }
      await expect.soft(dialogo.locator('img').first(), 'imagen del estado vacío').toBeVisible();
      await expect.soft(dialogo).toContainText(/lo sentimos.*no tiene otros similares/i);
      await expect.soft(dialogo).toContainText('NAV015');
      await dialogo.getByRole('button', { name: /^entendido$/i }).click();
      await expect(dialogo).toBeHidden();
    });

    test('TC-40-M-010 · Error de Einstein: estado de error NAV016 (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-40-M-010';
      await fijarDireccion(page, dato(testData, 'DIRECCION_DESPACHO_003'));
      // Error de servidor simulado en el recomendador, desde antes de abrir la ficha para que no
      // haya una respuesta buena en caché.
      let simuladas = 0;
      await page.route(EINSTEIN, (ruta) => {
        simuladas += 1;
        return ruta.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"simulado por QA"}' });
      });
      await irAFicha(page, dato(testData, 'SKU_PRODS_SIMILARES'));
      await expect(botonVerSimilaresDeLaFicha(page)).toBeVisible({ timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await capturarEvidencia(page, cp, 1, 'PDP del producto sin stock con Ver similares');
      await botonVerSimilaresDeLaFicha(page).click();
      const dialogo = page.locator('[role="dialog"]').filter({ hasText: /productos similares|lo sentimos/i }).locator('visible=true').first();
      await dialogo.waitFor({ state: 'visible', timeout: 30000 });
      await dialogo.getByText(/NAV01\d/).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
      await capturarEvidencia(page, cp, 4, 'modal con el recomendador en error');
      expect(simuladas, 'el recomendador respondió el error simulado').toBeGreaterThan(0);
      await expect.soft(dialogo.locator('img').first(), 'imagen del estado de error').toBeVisible();
      await expect.soft(dialogo, 'mensaje de error').toContainText(/lo sentimos.*no tiene otros similares/i);
      await expect.soft(dialogo, 'código NAV016').toContainText('NAV016', { timeout: 5000 });
      const entendido = dialogo.getByRole('button', { name: /^entendido$/i });
      await expect(entendido, 'botón "Entendido"').toBeVisible({ timeout: 5000 });
      await entendido.click();
      await expect(dialogo, 'el modal se cierra').toBeHidden();
    });

    test("TC-40-M-011 · Agregar un similar muestra 'En carro' dentro del modal (Mobile)", async ({ page, testData }) => {
      const cp = 'TC-40-M-011';
      const modal = await modalConSimilares(page, testData, cp, true);
      const antes = await modal.botonesAgregar.count();
      await agregarPrimerSimilar(modal);
      await expect(modal.root).toContainText(/1 un\./);
      await expect(modal.botonesQuitar.first(), 'control para quitar (−)').toBeVisible();
      await expect(modal.botonesAumentar.first(), 'control para aumentar (+)').toBeVisible();
      await expect(modal.botonesAgregar, 'los demás siguen disponibles').toHaveCount(antes - 1);
      await capturarEvidencia(page, cp, 3, 'primer similar en carro');
      await modal.botonesAgregar.first().click();
      await expect(modal.bloquesEnCarro).toHaveCount(2, { timeout: 15000 });
      await capturarEvidencia(page, cp);
    });

    test("TC-40-M-012 · Lo seleccionado no entra al carro sin 'Reemplazar productos' (Mobile)", async ({ page, testData }) => {
      const cp = 'TC-40-M-012';
      const modal = await modalConSimilares(page, testData, cp, true);
      const header = new PaginaHabilitada(page).header;
      const antes = await header.conteoAnunciadoCarrito();
      const nombre = await agregarPrimerSimilar(modal);
      await page.waitForTimeout(4000);
      expect(await header.conteoAnunciadoCarrito(), 'el contador del header no cambia').toBe(antes);
      await capturarEvidencia(page, cp, 3, 'seleccionado sin confirmar');
      await afirmarCarroSin(page, nombre, cp, 5);
    });

    test.describe(() => {
    test.use({ storageState: async ({}, use) => use(fs.existsSync(SESION) ? SESION : undefined) });
    test("TC-40-M-013 · 'Reemplazar productos' desde navegación agrega el similar (Mobile)", { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-40-M-013';
      // La fila dice "Guest" pero declara {COMPRADOR_USER}: sin método de entrega el sitio no deja
      // agregar al carro, así que se ejecuta con la cuenta que la fila declara.
      const home = await iniciarSesionComprador(page, testData);
      const sku = dato(testData, 'SKU_PRODS_SIMILARES');
      await page.goto(`/search?q=${sku}&qa=${Date.now()}`);
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      const boton = page.locator('main').getByRole('button', { name: /ver similares/i }).locator('visible=true').first();
      if (!(await boton.waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false))) {
        throw new Error(`PRECONDICION_NO_DISPONIBLE: el shelf de {SKU_PRODS_SIMILARES} (${sku}) no muestra "Ver similares"`);
      }
      await capturarEvidencia(page, cp, 1, 'shelf sin stock');
      await boton.click();
      const modal = await new ModalSimilares(page).esperarAbierto();
      const antes = (await home.header.conteoAnunciadoCarrito()) ?? 0;
      const nombre = await agregarPrimerSimilar(modal);
      await capturarEvidencia(page, cp, 2, 'similar seleccionado');
      await modal.botonReemplazar.click();
      await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 30000 });
      await expect.poll(() => home.header.conteoAnunciadoCarrito(), { message: 'el contador suma el producto', timeout: 30000 }).toBe(antes + 1);
      await capturarEvidencia(page, cp, 4, 'contador del carro actualizado');
      const carro = await new CarroPage(page).goto();
      await expect.poll(async () => (await carro.productos()).join(' | '), { timeout: 30000 }).toContain(fragmento(nombre));
      await capturarEvidencia(page, cp);
    });

    });

    test.describe('Carro con producto no disponible', () => {
      test.use({ storageState: async ({}, use) => use(fs.existsSync(SESION) ? SESION : undefined) });

      test("TC-40-M-003 · 'Ver similares' desde el Carro abre el modal (Mobile)", { tag: '@otp' }, async ({ page, testData }) => {
        const cp = 'TC-40-M-003';
        const original = await carroConNoDisponible(page, testData, cp);
        await abrirDesdeNoDisponibles(page, page.locator('main'), original, cp);
        await capturarEvidencia(page, cp);
      });

      test("TC-40-M-004 · 'Ver similares' desde el Minicarro abre el modal (Mobile)", { tag: '@otp' }, async ({ page, testData }) => {
        const cp = 'TC-40-M-004';
        const home = await iniciarSesionComprador(page, testData);
        await home.header.miniCarrito.first().click();
        const mini = new MiniCarro(page);
        await mini.esperarAbierto();
        const listo = await mini.root.getByText(/faltantes: \d+ un/i).first().waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false);
        if (!listo) throw new Error('PRECONDICION_NO_DISPONIBLE: el minicarro no tiene un producto no disponible');
        await capturarEvidencia(page, cp, 2, 'minicarro con producto no disponible');
        const original = (await textoPlano(mini.root)).match(/Pronto disponible \| ([^|]+?) \| Faltantes/)![1].trim();
        await abrirDesdeNoDisponibles(page, mini.root, original, cp);
        await capturarEvidencia(page, cp);
      });

      test('TC-40-M-015 · Reemplazo parcial desde el carro (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
        const cp = 'TC-40-M-015';
        const iniciales = Number(dato(testData, 'UNIDADES_CARRITO_INICIAL_2'));
        const original = await carroConNoDisponible(page, testData, cp);
        const main = page.locator('main');
        await expect(main, 'cantidad faltante inicial declarada').toContainText(new RegExp(`faltantes: ${iniciales} un`, 'i'));
        const antes = subtotalDe(await textoPlano(main));
        const modal = await abrirDesdeNoDisponibles(page, main, original, cp);
        const similar = await seleccionarOtro(modal, original, 0);
        await capturarEvidencia(page, cp, 5, 'similar con 1 unidad seleccionada');
        await modal.botonReemplazar.click();
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 30000 });
        await expect(main, 'el original queda con lo no cubierto').toContainText(new RegExp(`faltantes: ${iniciales - 1} un`, 'i'), { timeout: 45000 });
        await expect(await desplegarMisProductos(page, similar), 'el similar está en el carro').toBeVisible();
        const texto = await textoPlano(main);
        expect(texto).toContain('1 un.');
        expect(subtotalDe(texto), 'el subtotal se recalcula').toBeGreaterThan(antes);
        test.info().annotations.push({ type: 'carro despues', description: texto.slice(0, 500) });
        await capturarEvidencia(page, cp);
      });

      test('TC-40-M-014 · Reemplazar desde el carro elimina el original y recalcula (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
        const cp = 'TC-40-M-014';
        const original = await carroConNoDisponible(page, testData, cp);
        const main = page.locator('main');
        const previo = await textoPlano(main);
        const antes = subtotalDe(previo);
        const faltan = Number(previo.match(/Faltantes: (\d+) un/)![1]);
        const modal = await abrirDesdeNoDisponibles(page, main, original, cp);
        const similar = await seleccionarOtro(modal, original, 1);
        // Se cubre toda la cantidad faltante.
        for (let n = 1; n < faltan; n += 1) await modal.botonesAumentar.first().click();
        await capturarEvidencia(page, cp, 5, 'similar seleccionado');
        await modal.botonReemplazar.click();
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 30000 });
        await expect(main.getByText(/faltantes: \d+ un/i), 'el original sale de no disponibles').toHaveCount(0, { timeout: 45000 });
        await expect(await desplegarMisProductos(page, similar), 'el similar está en disponibles').toBeVisible();
        await expect(main.getByRole('button', { name: `Eliminar ${original}`, exact: true })).toHaveCount(0);
        const texto = await textoPlano(main);
        expect(subtotalDe(texto), 'el subtotal se recalcula').toBeGreaterThan(antes);
        test.info().annotations.push({ type: 'carro despues', description: texto.slice(0, 500) });
        await capturarEvidencia(page, cp);
      });
    });

    for (const [cp, como] of [['TC-40-M-016', 'x'], ['TC-40-M-017', 'overlay']] as const) {
      const titulo = como === 'x' ? 'Cerrar con la X descarta la selección' : 'Deslizar hacia abajo cierra sin guardar';
      test(`${cp} · ${titulo} (Mobile)`, async ({ page, testData }) => {
        const modal = await modalConSimilares(page, testData, cp);
        const header = new PaginaHabilitada(page).header;
        const url = page.url();
        const antes = await header.conteoAnunciadoCarrito();
        const nombre = await agregarPrimerSimilar(modal);
        await capturarEvidencia(page, cp, 3, 'similar seleccionado');
        if (como === 'x') await modal.botonCerrar.click();
        else await new ModalSimilares(page).deslizarAbajo();
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 15000 });
        await page.waitForTimeout(3000);
        expect(page.url(), 'sigue en el mismo contexto').toBe(url);
        expect(await header.conteoAnunciadoCarrito(), 'el contador no cambia').toBe(antes);
        await capturarEvidencia(page, cp, 4, 'modal cerrado');
        await afirmarCarroSin(page, nombre, cp, 7);
      });
    }
  });
});
