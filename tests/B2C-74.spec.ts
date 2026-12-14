import * as fs from 'fs';
import { Locator } from '@playwright/test';
import { DESKTOP } from './support/viewports';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { CarroPage } from './pages/CarroPage';
import { LoginModal } from './pages/LoginModal';
import { loginConOtp } from './support/loginOtp';
import { capturarEvidencia } from './support/evidencia';
import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP_1280, MOBILE } from './support/viewports';
import { ListadoProductos } from './pages/ListadoProductos';
import { ShelfProducto } from './pages/ShelfProducto';
import { CombinaLaPromoModal } from './pages/CombinaLaPromoModal';
import { exigir } from './support/precondicion';

/**
 * B2C-74 — Modal "Combina la promo" (drawer en Desktop, bottom sheet en Mobile).
 *
 * Están aquí los 8 TC que el ambiente permite ejecutar. De los 47 de la planilla, 39 quedaron
 * `Bloqueado` antes de generar su `test()`, por dos motivos:
 *
 * - **19 se corren con sesión iniciada** y su columna `Test data` no declara ninguna cuenta.
 * - **20 necesitan operar sobre dos o más variantes combinables** —llenar la barra alternando
 *   SKU, ordenar las que no tienen stock al final, ver el modal vacío, hacer scroll interno—, y
 *   en este ambiente **el modal renderiza una sola variante por promoción** (ver abajo). Sin una
 *   segunda tarjeta no hay con qué ejecutar esos pasos.
 *
 * Lo que la exploración estableció (ver `.qa/knowledge/combina-la-promo.json`):
 *
 * - **El contexto declarado sí trae promociones combinables.** `{PLP_URL}` (carnes_vacuno) tiene
 *   tres productos con el botón: dos comparten la promo `nxp-2x12490` (M=2) y el tercero lleva
 *   `nxp-3x11001` (M=3).
 * - **El modal muestra una sola variante aunque la promoción tenga dos.** El endpoint que lo
 *   alimenta —`product-search?refine=pmid=<promo>`— responde `total: 2` con los dos SKU del
 *   grupo, y el modal pinta únicamente el producto desde el que se abrió. Eso es lo que rechaza
 *   TC-74-D-004 y su par Mobile, y no es una limitación de data: el dato llega y no se usa.
 * - **El skeleton dura ~160 ms** y no usa la clase de Chakra, así que se detecta con un
 *   muestreador instalado en la página antes de abrir el modal, no preguntando desde fuera.
 */

/** La PLP que los TC declaran en su columna `Test data`, exigida. */
function plp(testData: Parameters<typeof token>[0]): string {
  const valor = token(testData, 'PLP_URL');
  if (!valor) throw new Error('Falta {PLP_URL} en el Excel de data: los TC lo declaran');
  return new URL(valor).pathname.slice(1);
}

/**
 * Abre el listado y devuelve la primera shelf cuyo botón "Combina la promo" está visible.
 *
 * Es literalmente el paso 2 de los casos —"localizar un producto con el botón visible en su
 * shelf"—: el producto no se elige, se toma el primero del contexto declarado que cumple la
 * precondición.
 */
async function primeraShelfConPromo(
  page: Page,
  testData: Parameters<typeof token>[0],
): Promise<{ listado: ListadoProductos; shelf: ShelfProducto }> {
  const listado = new ListadoProductos(page, plp(testData));
  await listado.goto();

  const total = await listado.shelves.count();
  for (let i = 0; i < total; i++) {
    const shelf = ShelfProducto.enIndice(page, i);
    if ((await shelf.combinaLaPromo.count()) > 0) return { listado, shelf };
  }
  throw new Error(
    `Ninguna shelf de ${plp(testData)} muestra el botón "Combina la promo": la precondición del caso no se cumple en este contexto`,
  );
}

test.describe('B2C-74 — Modal "Combina la promo"', () => {
  test.describe('Desktop 1280x900', () => {
    test.use(DESKTOP_1280);

    test('TC-74-D-001 · Apertura del sidebar como drawer lateral derecho con overlay (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-74-D-001';
      test.setTimeout(180000);

      const { listado, shelf } = await primeraShelfConPromo(page, testData);
      await listado.capturarEvidencia(cp, 2, 'shelf con el boton "Combina la promo"', {
        elemento: shelf.root,
      });

      await shelf.combinaLaPromo.click();
      const modal = new CombinaLaPromoModal(page);
      await expect(modal.root, 'el modal se abre').toBeVisible({ timeout: 30000 });
      await listado.capturarEvidencia(cp, 4, 'drawer abierto sobre el listado');

      // Pasos 4 y 5 — el drawer entra por la derecha y mide 400 px.
      const caja = await modal.caja();
      expect(caja.ancho, 'el sidebar mide 400 px de ancho').toBe(400);
      expect(
        caja.x + caja.ancho,
        `el sidebar queda anclado al borde derecho del viewport (${caja.viewport.width} px)`,
      ).toBeGreaterThanOrEqual(caja.viewport.width - 24);
      expect(caja.x, 'el sidebar no ocupa la mitad izquierda de la pantalla').toBeGreaterThan(
        caja.viewport.width / 2,
      );

      // Paso 6 — el overlay semitransparente sobre el contenido de la página.
      const fondo = await modal.fondoDelOverlay();
      expect(fondo, 'hay overlay sobre la página').not.toBe('');
      const alfa = Number((fondo.match(/rgba?\([^)]*?,\s*([\d.]+)\)/) ?? [])[1] ?? '1');
      expect(alfa, `el overlay es semitransparente (${fondo})`).toBeLessThan(1);

      expect(await modal.fondoBloqueado(), 'el scroll del fondo queda bloqueado').toBe(true);
      await listado.capturarEvidencia(cp, 6, 'overlay semitransparente sobre el listado');
      await listado.capturarEvidencia(cp);
    });

    test('TC-74-D-004 · Contenido del modal: header, barra de progreso, contador y grid de variantes (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-74-D-004';
      test.setTimeout(180000);

      const { listado, shelf } = await primeraShelfConPromo(page, testData);
      const skuDeOrigen = await shelf.imagen.first().getAttribute('src');
      await shelf.combinaLaPromo.click();

      const modal = new CombinaLaPromoModal(page);
      await expect(modal.root, 'el modal se abre').toBeVisible({ timeout: 30000 });
      await expect(modal.variantes.first(), 'el modal termina de cargar').toBeVisible({
        timeout: 30000,
      });
      await listado.capturarEvidencia(cp, 3, 'modal "Combina la promo" abierto');

      // Pasos 3 y 4 — el header.
      await expect(modal.titulo, 'el header muestra el título "Combina la promo"').toBeVisible();
      await expect(modal.botonCerrar, 'el header muestra el botón X de cierre').toBeVisible();

      const caja = await modal.caja();
      const cajaX = await modal.botonCerrar.boundingBox();
      expect(
        cajaX!.x,
        'la X está en la esquina superior derecha del drawer',
      ).toBeGreaterThan(caja.x + caja.ancho / 2);

      // Paso 5 — la barra tiene un segmento por cada unidad que pide la promo, y el contador
      // arranca en 0. El número de unidades lo declara la propia promo del contexto, no el TC.
      const progreso = await modal.progreso();
      expect(progreso, 'el modal muestra el contador "N / M productos"').not.toBeNull();
      expect(progreso!.n, 'el contador arranca en 0').toBe(0);

      const segmentos = await modal.segmentosDeLaBarra();
      expect(
        segmentos.length,
        `la barra se divide en tantos segmentos como unidades pide la promo (${progreso!.m})`,
      ).toBe(progreso!.m);
      const vacio = segmentos[0];
      expect(
        segmentos.every((s) => s === vacio),
        'los segmentos arrancan todos vacíos',
      ).toBe(true);
      await listado.capturarEvidencia(cp, 5, `barra con ${segmentos.length} segmentos vacios y contador 0/${progreso!.m}`, {
        elemento: modal.root,
      });

      // Paso 6 — el grid con las shelves de TODAS las variantes combinables. El backend las
      // entrega: `product-search?refine=pmid=<promo>` responde con el grupo completo.
      const mostradas = await modal.skusDeLasVariantes();
      const delBackend = await page.evaluate(async (sku) => {
        const tok = localStorage.getItem('access_token_Unimarc');
        const base =
          '/mobify/proxy/api/search/shopper-search/v1/organizations/f_ecom_bmkg_dev/product-search';
        const uno = await fetch(
          `${base}?siteId=Unimarc&q=${sku}&currency=CLP&locale=es-CL&expand=promotions&limit=5`,
          { headers: tok ? { Authorization: `Bearer ${tok}` } : {} },
        ).then((r) => r.json());
        const hit = (uno.hits ?? []).find((h: { productId: string }) => h.productId === sku);
        const pmid = hit?.productPromotions?.[0]?.promotionId;
        if (!pmid) return { pmid: null, ids: [] as string[] };
        const grupo = await fetch(
          `${base}?siteId=Unimarc&refine=pmid%3D${encodeURIComponent(pmid)}&currency=CLP&locale=es-CL&limit=25`,
          { headers: tok ? { Authorization: `Bearer ${tok}` } : {} },
        ).then((r) => r.json());
        return { pmid, ids: (grupo.hits ?? []).map((h: { productId: string }) => h.productId) };
      }, (skuDeOrigen ?? '').match(/(\d{12,}-[A-Z]+)/)?.[1] ?? '');

      // eslint-disable-next-line no-console
      console.log(
        `[${cp}] promo ${delBackend.pmid}: el backend entrega ${delBackend.ids.length} variante(s) ` +
          `(${delBackend.ids.join(', ')}) y el modal muestra ${mostradas.length} (${mostradas.join(', ')})`,
      );

      expect(
        mostradas.length,
        `el grid muestra todas las variantes combinables de la promo ${delBackend.pmid}; el backend ` +
          `entrega ${delBackend.ids.length} (${delBackend.ids.join(', ')}) y el modal renderiza ` +
          `${mostradas.length} (${mostradas.join(', ')})`,
      ).toBe(delBackend.ids.length);
      await listado.capturarEvidencia(cp);
    });

    test('TC-74-D-017 · Skeleton de carga mientras el modal carga los productos (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-74-D-017';
      test.setTimeout(180000);

      const { listado, shelf } = await primeraShelfConPromo(page, testData);
      const modal = new CombinaLaPromoModal(page);
      await modal.iniciarMuestreo();

      await shelf.combinaLaPromo.click();
      await expect(modal.root, 'el modal se abre').toBeVisible({ timeout: 30000 });
      await expect(modal.variantes.first(), 'el modal termina de cargar').toBeVisible({
        timeout: 30000,
      });

      expect(
        await modal.huboSkeleton(),
        'el modal pasa por un estado de carga antes de mostrar los productos',
      ).toBe(true);
      await modal.detenerMuestreo();
      await listado.capturarEvidencia(cp, 3, 'modal ya cargado tras el skeleton', {
        elemento: modal.root,
      });
      await listado.capturarEvidencia(cp);
    });

    test('TC-74-D-018 · Error al cargar los productos del modal: pantalla de error con Reintentar (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-74-D-018';
      test.setTimeout(180000);

      const { listado, shelf } = await primeraShelfConPromo(page, testData);

      // El fallo se provoca sobre el endpoint que alimenta el modal, que es el único que se
      // consulta al abrirlo: así el resto de la página sigue sana y lo que se observa es la
      // reacción del modal, no la de la PLP.
      await page.route('**/product-search?*pmid*', (route) =>
        route.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"error"}' }),
      );

      await shelf.combinaLaPromo.click();
      await expect(modalDe(page).root, 'el modal se abre').toBeVisible({ timeout: 30000 });
      await page.waitForTimeout(8000);
      await listado.capturarEvidencia(cp, 3, 'modal tras fallar la carga de los productos', {
        elemento: modalDe(page).root,
      });

      const modal = modalDe(page);
      await expect(
        modal.pantallaDeError,
        'ante el fallo de carga el modal muestra una pantalla de error',
      ).toBeVisible({ timeout: 30000 });
      await expect(modal.botonReintentar, 'la pantalla de error ofrece "Reintentar"').toBeVisible();
      await listado.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-74-M-001 · Apertura del bottom sheet anclado abajo y a ancho completo (Mobile)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-74-M-001';
      test.setTimeout(180000);

      const { listado, shelf } = await primeraShelfConPromo(page, testData);
      await listado.capturarEvidencia(cp, 2, 'shelf con el boton "Combina la promo"', {
        elemento: shelf.root,
      });

      await shelf.combinaLaPromo.click();
      const modal = new CombinaLaPromoModal(page);
      await expect(modal.root, 'el modal se abre').toBeVisible({ timeout: 30000 });
      await listado.capturarEvidencia(cp, 3, 'bottom sheet abierto');

      const caja = await modal.caja();
      expect(caja.ancho, 'el bottom sheet ocupa el ancho del viewport').toBeGreaterThanOrEqual(
        caja.viewport.width - 2,
      );
      // "Anclado abajo" es que su borde inferior ALCANCE el del viewport, no que coincida al píxel:
      // en WebKit el sheet desborda unos píxeles —aquí llegó a 861 sobre 844— y una comprobación
      // por igualdad, aunque sea con tolerancia, convierte ese redondeo en un fallo del producto.
      // Es la misma trampa que ya anotaba [[plp-panel-filtros]] para el drawer de filtros.
      expect(
        caja.y + caja.alto,
        `el bottom sheet llega al borde inferior del viewport (${caja.y}+${caja.alto} sobre ${caja.viewport.height})`,
      ).toBeGreaterThanOrEqual(caja.viewport.height - 8);

      const fondo = await modal.fondoDelOverlay();
      expect(fondo, 'hay overlay sobre la página').not.toBe('');
      expect(await modal.fondoBloqueado(), 'el scroll del fondo queda bloqueado').toBe(true);
      await listado.capturarEvidencia(cp);
    });

    test('TC-74-M-004 · Contenido del bottom sheet: header, barra de progreso, contador y grid (Mobile)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-74-M-004';
      test.setTimeout(180000);

      const { listado, shelf } = await primeraShelfConPromo(page, testData);
      const skuDeOrigen = await shelf.imagen.first().getAttribute('src');
      await shelf.combinaLaPromo.click();

      const modal = new CombinaLaPromoModal(page);
      await expect(modal.root, 'el modal se abre').toBeVisible({ timeout: 30000 });
      await expect(modal.variantes.first(), 'el modal termina de cargar').toBeVisible({
        timeout: 30000,
      });
      await listado.capturarEvidencia(cp, 3, 'bottom sheet "Combina la promo" abierto');

      await expect(modal.titulo, 'el header muestra el título "Combina la promo"').toBeVisible();
      await expect(modal.botonCerrar, 'el header muestra el botón X de cierre').toBeVisible();

      const progreso = await modal.progreso();
      expect(progreso, 'el modal muestra el contador "N / M productos"').not.toBeNull();
      expect(progreso!.n, 'el contador arranca en 0').toBe(0);

      const segmentos = await modal.segmentosDeLaBarra();
      expect(
        segmentos.length,
        `la barra se divide en tantos segmentos como unidades pide la promo (${progreso!.m})`,
      ).toBe(progreso!.m);
      await listado.capturarEvidencia(cp, 5, `barra con ${segmentos.length} segmentos y contador 0/${progreso!.m}`, {
        elemento: modal.root,
      });

      const mostradas = await modal.skusDeLasVariantes();
      const delBackend = await page.evaluate(async (sku) => {
        const tok = localStorage.getItem('access_token_Unimarc');
        const base =
          '/mobify/proxy/api/search/shopper-search/v1/organizations/f_ecom_bmkg_dev/product-search';
        const uno = await fetch(
          `${base}?siteId=Unimarc&q=${sku}&currency=CLP&locale=es-CL&expand=promotions&limit=5`,
          { headers: tok ? { Authorization: `Bearer ${tok}` } : {} },
        ).then((r) => r.json());
        const hit = (uno.hits ?? []).find((h: { productId: string }) => h.productId === sku);
        const pmid = hit?.productPromotions?.[0]?.promotionId;
        if (!pmid) return { pmid: null, ids: [] as string[] };
        const grupo = await fetch(
          `${base}?siteId=Unimarc&refine=pmid%3D${encodeURIComponent(pmid)}&currency=CLP&locale=es-CL&limit=25`,
          { headers: tok ? { Authorization: `Bearer ${tok}` } : {} },
        ).then((r) => r.json());
        return { pmid, ids: (grupo.hits ?? []).map((h: { productId: string }) => h.productId) };
      }, (skuDeOrigen ?? '').match(/(\d{12,}-[A-Z]+)/)?.[1] ?? '');

      // eslint-disable-next-line no-console
      console.log(
        `[${cp}] promo ${delBackend.pmid}: el backend entrega ${delBackend.ids.length} variante(s) ` +
          `y el bottom sheet muestra ${mostradas.length} (${mostradas.join(', ')})`,
      );

      expect(
        mostradas.length,
        `el grid muestra todas las variantes combinables de la promo ${delBackend.pmid}; el backend ` +
          `entrega ${delBackend.ids.length} (${delBackend.ids.join(', ')}) y el modal renderiza ` +
          `${mostradas.length} (${mostradas.join(', ')})`,
      ).toBe(delBackend.ids.length);
      await listado.capturarEvidencia(cp);
    });

    test('TC-74-M-017 · Skeleton de carga mientras el bottom sheet carga los productos (Mobile)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-74-M-017';
      test.setTimeout(180000);

      const { listado, shelf } = await primeraShelfConPromo(page, testData);
      const modal = new CombinaLaPromoModal(page);
      await modal.iniciarMuestreo();

      await shelf.combinaLaPromo.click();
      await expect(modal.root, 'el modal se abre').toBeVisible({ timeout: 30000 });
      await expect(modal.variantes.first(), 'el modal termina de cargar').toBeVisible({
        timeout: 30000,
      });

      expect(
        await modal.huboSkeleton(),
        'el modal pasa por un estado de carga antes de mostrar los productos',
      ).toBe(true);
      await modal.detenerMuestreo();
      await listado.capturarEvidencia(cp, 3, 'bottom sheet ya cargado tras el skeleton', {
        elemento: modal.root,
      });
      await listado.capturarEvidencia(cp);
    });

    test('TC-74-M-018 · Error al cargar los productos del bottom sheet: pantalla de error con Reintentar (Mobile)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-74-M-018';
      test.setTimeout(180000);

      const { listado, shelf } = await primeraShelfConPromo(page, testData);

      await page.route('**/product-search?*pmid*', (route) =>
        route.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"error"}' }),
      );

      await shelf.combinaLaPromo.click();
      await expect(modalDe(page).root, 'el modal se abre').toBeVisible({ timeout: 30000 });
      await page.waitForTimeout(8000);
      await listado.capturarEvidencia(cp, 3, 'bottom sheet tras fallar la carga', {
        elemento: modalDe(page).root,
      });

      const modal = modalDe(page);
      await expect(
        modal.pantallaDeError,
        'ante el fallo de carga el modal muestra una pantalla de error',
      ).toBeVisible({ timeout: 30000 });
      await expect(modal.botonReintentar, 'la pantalla de error ofrece "Reintentar"').toBeVisible();
      await listado.capturarEvidencia(cp);
    });
  });
});

/** Atajo para los casos que construyen el modal después de provocar el fallo de red. */
function modalDe(page: Page): CombinaLaPromoModal {
  return new CombinaLaPromoModal(page);
}

// ====================================================================== SP1: promo 3x con varias variantes
type D = Parameters<typeof token>[0];
const dato = (t: D, n: string) => {
  const v = token(t, n);
  if (!v) throw new Error(`Falta {${n}} en el Excel de data`);
  return v;
};
const SESION = '.qa/auth/b40-comprador.json';
const gris = 'rgb(235, 235, 235)';

/** Pide al agente un cambio de inventario en Business Manager y espera a que lo aplique. */
async function pedirStock(cp: string, sku: string, lista: string, valor: number): Promise<void> {
  test.setTimeout(test.info().timeout + 300000);
  fs.mkdirSync('.qa/run/bm', { recursive: true });
  const base = `.qa/run/bm/${cp}-${Date.now()}`;
  fs.writeFileSync(`${base}.pedido`, `${lista} ${valor} ${sku}\n`);
  await expect.poll(() => fs.existsSync(`${base}.ok`), { timeout: 290000, intervals: [2000], message: 'cambio de stock aplicado' }).toBe(true);
}

async function invitado(page: Page, testData: D, conDireccion: boolean): Promise<void> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  if (!conDireccion) return;
  await home.header.storeLocator.click();
  const m = await new MetodoEntregaModal(page).esperarAbierto();
  await m.fijarDireccionComoInvitado(dato(testData, 'DIRECCION_DESPACHO_003'), /(?<!\d)14833(?!\d)/);
}

async function comprador(page: Page, testData: D): Promise<void> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  const registrado = () => page.evaluate(() => localStorage.getItem('customer_type_Unimarc') === 'registered');
  if (!(await registrado())) await loginConOtp(page, dato(testData, 'COMPRADOR_USER'));
  await expect.poll(registrado, { timeout: 30000, message: 'sesión de comprador' }).toBe(true);
  await expect(login.disparador).toBeHidden({ timeout: 30000 });
  await page.context().storageState({ path: SESION });
  await (await new CarroPage(page).goto()).vaciar();
}

async function buscarShelf(page: Page, sku: string): Promise<ShelfProducto> {
  await page.goto(`/search?q=${sku}&qa=${Date.now()}`);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  const shelf = ShelfProducto.enIndice(page, 0);
  await expect(shelf.root).toBeVisible({ timeout: 30000 });
  await shelf.root.scrollIntoViewIfNeeded();
  return shelf;
}

/** Abre el modal desde la shelf del producto 3x declarado. */
async function abrirTresPor(page: Page, testData: D, cp: string): Promise<CombinaLaPromoModal> {
  const shelf = await buscarShelf(page, dato(testData, 'SKU_RACE_CONDITION'));
  await expect(shelf.combinaLaPromo.first(), 'botón "Combina la promo"').toBeVisible({ timeout: 20000 });
  await shelf.combinaLaPromo.first().click();
  const m = new CombinaLaPromoModal(page);
  await m.root.waitFor({ timeout: 30000 });
  await expect(m.root.getByRole('button', { name: /guardar en favoritos/i }).nth(1), 'dos o más variantes').toBeVisible({ timeout: 30000 });
  await capturarEvidencia(page, cp, 1, 'modal Combina la promo abierto');
  return m;
}

const tarjetas = (m: CombinaLaPromoModal) => m.root.getByRole('button', { name: /guardar en favoritos/i });
/** La tarjeta de la variante `i`: el contenedor más cercano a su favorito que tiene sus controles. */
const tarjeta = (m: CombinaLaPromoModal, i: number): Locator =>
  tarjetas(m).nth(i).locator('xpath=ancestor::div[.//button[normalize-space()="Agregar" or @aria-label="Aumentar"] or contains(., "Pronto disponible")][1]');
const agregarDe = (m: CombinaLaPromoModal, i: number) => tarjeta(m, i).getByRole('button', { name: /^agregar$/i });
const masDe = (m: CombinaLaPromoModal, i: number) => tarjeta(m, i).getByRole('button', { name: /^aumentar$/i });
/** Sube o baja la cantidad dejando asentar la operación anterior, como haría una persona. */
async function pulsar(page: Page, boton: Locator): Promise<void> {
  await page.waitForTimeout(3000);
  await boton.click();
}
const menosDe = (m: CombinaLaPromoModal, i: number) => tarjeta(m, i).getByRole('button', { name: /^(quitar|disminuir|reducir|restar)$/i });
const cantidadDe = async (m: CombinaLaPromoModal, i: number) => Number((await tarjeta(m, i).innerText()).match(/(\d+)\s*un\./)?.[1] ?? 0);
const toast = (page: Page) => page.locator('[role="status"], [id^="toast"], .chakra-alert').locator('visible=true');
const llenos = async (m: CombinaLaPromoModal) => (await m.segmentosDeLaBarra()).filter((c) => c !== gris).length;

async function esperarProgreso(m: CombinaLaPromoModal, n: number, segmentos = Math.min(n, 3)): Promise<void> {
  await expect.poll(async () => (await m.progreso())?.n, { timeout: 20000, message: `contador en ${n} / 3` }).toBe(n);
  await expect.poll(() => llenos(m), { timeout: 10000, message: `${segmentos} segmentos llenos` }).toBe(segmentos);
}

/** Mide posición y duración de un toast desde que aparece. */
async function medirToast(page: Page, m: CombinaLaPromoModal, texto: RegExp) {
  const t = toast(page).filter({ hasText: texto }).first();
  await t.waitFor({ state: 'visible', timeout: 15000 });
  const inicio = Date.now();
  const caja = (await t.boundingBox())!;
  const panel = await m.caja();
  await t.waitFor({ state: 'hidden', timeout: 15000 });
  const segundos = (Date.now() - inicio) / 1000;
  test.info().annotations.push({ type: 'toast', description: `${texto.source}: ${segundos.toFixed(1)} s, y=${Math.round(caja.y)} (panel y=${panel.y})` });
  return { caja, panel, segundos };
}


/** Abre el modal de {SKU_PROMO_COMBINABLE}: en la PLP declarada y, si esa shelf no está, en su búsqueda. */
async function abrirCombinableDeclarado(page: Page, testData: D): Promise<{ m: CombinaLaPromoModal; origen: string }> {
  const sku = dato(testData, 'SKU_PROMO_COMBINABLE');
  const ref = sku.replace(/^0+/, '').split('-')[0].slice(0, 6);
  await page.goto(dato(testData, 'PLP_URL'));
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  let shelf = ShelfProducto.todos(page).filter({ has: page.locator(`a[href*="${ref}"]`) }).filter({ hasText: /combina la promo/i }).first();
  let origen = 'PLP';
  if (!(await shelf.isVisible().catch(() => false))) {
    await page.goto(`/search?q=${sku}`);
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    shelf = ShelfProducto.todos(page).first();
    origen = 'busqueda';
  }
  await shelf.scrollIntoViewIfNeeded();
  await shelf.getByRole('button', { name: /combina la promo/i }).first().click();
  const m = new CombinaLaPromoModal(page);
  await m.root.waitFor({ timeout: 30000 });
  await expect(m.root.getByRole('button', { name: /guardar en favoritos/i }).nth(1), 'dos o más variantes').toBeVisible({ timeout: 30000 });
  return { m, origen };
}

/** Cantidad de cada variante que ya está en el carro, ordenada para comparar entre aperturas. */
async function enElCarro(m: CombinaLaPromoModal): Promise<string[]> {
  const total = await tarjetas(m).count();
  const salida: string[] = [];
  for (let i = 0; i < total; i++) {
    const texto = await tarjeta(m, i).innerText();
    const n = texto.match(/(\d+)\s*un\./)?.[1];
    if (n && (await masDe(m, i).count())) salida.push(`${texto.split('\n').find((l) => l.includes('|')) ?? i} x${n}`);
  }
  return salida.sort();
}

async function casoPersistencia(page: Page, testData: D, cp: string, refrescar: boolean): Promise<void> {
  test.setTimeout(400000);
  await comprador(page, testData);
  const primera = await abrirCombinableDeclarado(page, testData);
  test.info().annotations.push({ type: 'origen', description: primera.origen });
  let m = primera.m;
  await capturarEvidencia(page, cp, 1, 'modal abierto');
  await agregarDe(m, 0).click();
  await esperarProgreso(m, 1);
  await pulsar(page, refrescar ? masDe(m, 0) : agregarDe(m, 1));
  await esperarProgreso(m, 2);
  await page.waitForTimeout(3000);
  const antes = await enElCarro(m);
  const total = (await m.progreso())!.m;
  test.info().annotations.push({ type: 'M', description: String(total) });
  expect(antes.length, 'variantes con cantidad antes de cerrar').toBe(refrescar ? 1 : 2);
  await capturarEvidencia(page, cp, 2, refrescar ? '2 unidades de la variante A' : '1 unidad de A y 1 de B');
  if (refrescar) {
    await page.reload();
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await capturarEvidencia(page, cp, 3, 'pagina refrescada');
  } else {
    await m.cerrarConX();
    await capturarEvidencia(page, cp, 3, 'modal cerrado con X');
  }
  m = (await abrirCombinableDeclarado(page, testData)).m;
  await page.waitForTimeout(4000);
  await capturarEvidencia(page, cp, 4, 'modal abierto de nuevo');
  await esperarProgreso(m, 2);
  // La precondición da "3x2, M=3" como ejemplo: M es el de la promo real de {SKU_PROMO_COMBINABLE}.
  expect((await m.progreso())?.m, 'el contador mantiene el M de la promo').toBe(total);
  expect(await enElCarro(m), 'las variantes conservan su cantidad').toEqual(antes);
  await capturarEvidencia(page, cp);
  await m.cerrarConX();
  await (await new CarroPage(page).goto()).vaciar();
}

test.describe('B2C-74 — Combina la promo (SP1, Desktop 1440x900)', () => {
  test.use(DESKTOP);
  test.beforeEach(() => test.setTimeout(240000));

  test("TC-74-D-002 · Sin botón 'Combina la Promo' con todas las variantes sin stock (Desktop)", async ({ page, testData }) => {
    const cp = 'TC-74-D-002';
    await invitado(page, testData, false);
    const skus = dato(testData, 'SKU_PROMO_COMBINABLE_TODAS_SIN_STOCK').split(',');
    for (const [i, sku] of skus.entries()) {
      const shelf = await buscarShelf(page, sku.trim());
      await expect(shelf.root, `${sku} está sin stock`).toContainText(/pronto disponible/i);
      await expect.soft(shelf.combinaLaPromo, `${sku} no muestra "Combina la promo"`).toHaveCount(0);
      await capturarEvidencia(page, cp, i + 1, `variante ${i + 1} sin stock`);
    }
    await capturarEvidencia(page, cp);
  });

  test("TC-74-D-005 · Variantes con stock primero y sin stock al final (Desktop)", async ({ page, testData }) => {
    const cp = 'TC-74-D-005';
    await casoSinStockEnGrid(page, testData, cp);
  });

  test("TC-74-D-009 · Variante sin stock opaca con 'Pronto disponible' al final (Desktop)", async ({ page, testData }) => {
    const cp = 'TC-74-D-009';
    await casoSinStockEnGrid(page, testData, cp);
  });

  test('TC-74-D-006 · Cada unidad llena un segmento y actualiza el contador (Desktop)', async ({ page, testData }) => {
    const cp = 'TC-74-D-006';
    await invitado(page, testData, true);
    const m = await abrirTresPor(page, testData, cp);
    await agregarDe(m, 1).click();
    await esperarProgreso(m, 1);
    await capturarEvidencia(page, cp, 2, 'una unidad 1 de 3');
    await pulsar(page, masDe(m, 1));
    await esperarProgreso(m, 2);
    await capturarEvidencia(page, cp, 3, 'dos unidades del mismo producto 2 de 3');
    await agregarDe(m, 0).click();
    await esperarProgreso(m, 3);
    await capturarEvidencia(page, cp);
  });

  test('TC-74-D-007 · Barra completa y toast al alcanzar las unidades (Desktop)', async ({ page, testData }) => {
    const cp = 'TC-74-D-007';
    await invitado(page, testData, true);
    const m = await abrirTresPor(page, testData, cp);
    await agregarDe(m, 0).click();
    await esperarProgreso(m, 1);
    await agregarDe(m, 1).click();
    await esperarProgreso(m, 2);
    await agregarDe(m, 2).click();
    const medida = medirToast(page, m, /completaste la promo/i);
    await esperarProgreso(m, 3);
    await capturarEvidencia(page, cp, 2, 'promo completada con toast');
    const t = await medida;
    expect(t.caja.y - t.panel.y, 'toast en la parte superior del modal').toBeLessThan(t.panel.alto * 0.35);
    expect(t.segundos, 'dura alrededor de 4 s').toBeGreaterThan(2.5);
    expect(t.segundos).toBeLessThan(6);
    await capturarEvidencia(page, cp);
  });

  test('TC-74-D-008 · La barra reinicia el tramo cuando N supera M (Desktop)', async ({ page, testData }) => {
    const cp = 'TC-74-D-008';
    await invitado(page, testData, true);
    const m = await abrirTresPor(page, testData, cp);
    await agregarDe(m, 1).click();
    await esperarProgreso(m, 1);
    await pulsar(page, masDe(m, 1));
    await esperarProgreso(m, 2);
    await pulsar(page, masDe(m, 1));
    await esperarProgreso(m, 3);
    await pulsar(page, masDe(m, 1));
    await page.waitForTimeout(5000);
    await capturarEvidencia(page, cp, 2, 'cuarta unidad');
    expect(await cantidadDe(m, 1), 'la cuarta unidad se agrega').toBe(4);
    expect((await m.progreso())?.n, 'contador del nuevo tramo (4 mod 3)').toBe(1);
    expect(await llenos(m), 'un segmento del nuevo tramo').toBe(1);
    await pulsar(page, masDe(m, 1));
    await esperarProgreso(m, 2);
    await capturarEvidencia(page, cp);
  });

  test('TC-74-D-010 · Producto que se agota con el modal abierto (Desktop)', async ({ page, testData }) => {
    const cp = 'TC-74-D-010';
    await invitado(page, testData, true);
    const m = await abrirTresPor(page, testData, cp);
    const skus = await m.root.locator('img').evaluateAll((is) => is.map((i) => (i.getAttribute('src') ?? '').match(/(\d{12,}-[A-Z]+)/)?.[1] ?? ''));
    const sku = skus.filter(Boolean)[1];
    test.info().annotations.push({ type: 'variante agotada', description: sku });
    await pedirStock(cp, sku, 'smu-inv-uni-917', 0);
    try {
      await agregarDe(m, 1).click();
      await expect.soft(toast(page).filter({ hasText: /producto sin stock disponible/i }).first(), 'toast "Producto sin stock disponible"').toBeVisible({ timeout: 10000 });
      await capturarEvidencia(page, cp, 2, 'despues de intentar agregar el agotado');
      await expect.soft(tarjeta(m, 1), 'la variante pasa a "Pronto disponible"').toContainText(/pronto disponible/i, { timeout: 10000 });
      await expect(m.root, 'el modal sigue abierto').toBeVisible();
      await agregarDe(m, 2).click();
      await expect.soft.poll(async () => cantidadDe(m, 2), { message: 'las demás variantes funcionan', timeout: 15000 }).toBe(1);
      await capturarEvidencia(page, cp);
    } finally {
      await pedirStock(cp, sku, 'smu-inv-uni-917', 999);
    }
  });

  test('TC-74-D-016 · Sin dirección: configuración de entrega con el modal detrás (Desktop)', async ({ page, testData }) => {
    const cp = 'TC-74-D-016';
    await invitado(page, testData, false);
    const m = await abrirTresPor(page, testData, cp);
    await agregarDe(m, 0).click();
    const entrega = await new MetodoEntregaModal(page).esperarAbierto();
    await capturarEvidencia(page, cp, 2, 'flujo de entrega abierto sobre el modal');
    await expect.soft(page.locator('[role="dialog"]').filter({ hasText: /combina la promo/i }).first(), 'el modal sigue montado detrás').toBeAttached();
    await entrega.fijarDireccionComoInvitado(dato(testData, 'DIRECCION_DESPACHO_003'), /(?<!\d)14833(?!\d)/);
    await expect(m.root, 'se puede continuar desde el modal').toBeVisible({ timeout: 15000 });
    if ((await cantidadDe(m, 0)) === 0) await agregarDe(m, 0).click();
    await esperarProgreso(m, 1);
    await capturarEvidencia(page, cp);
  });

  test('TC-74-D-019 · Sin productos combinables: pantalla informativa con Volver (Desktop)', async ({ page, testData }) => {
    const cp = 'TC-74-D-019';
    await invitado(page, testData, false);
    const sku = dato(testData, 'SKU_PROMO_COMBINABLE_VACIA');
    const shelf = await buscarShelf(page, sku);
    await expect(shelf.combinaLaPromo.first()).toBeVisible({ timeout: 20000 });
    await pedirStock(cp, sku, 'smu-inventory-cl', 0);
    try {
      await shelf.combinaLaPromo.first().click();
      const m = new CombinaLaPromoModal(page);
      await m.root.waitFor({ timeout: 30000 });
      await page.waitForTimeout(8000);
      await capturarEvidencia(page, cp, 2, 'modal sin productos disponibles');
      const volver = m.root.getByRole('button', { name: /^volver$/i });
      await expect(volver, 'pantalla informativa con botón "Volver"').toBeVisible({ timeout: 10000 });
      await expect.soft(m.root.locator('img, svg').first(), 'ilustración').toBeVisible();
      await volver.click();
      await expect(m.root).toBeHidden();
      await capturarEvidencia(page, cp);
    } finally {
      await pedirStock(cp, sku, 'smu-inventory-cl', 999);
    }
  });

  test.describe('Logueado', () => {
    test.use({ storageState: async ({}, use) => use(fs.existsSync(SESION) ? SESION : undefined) });

    test('TC-74-D-029 · Persistencia al reabrir el modal (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
      await casoPersistencia(page, testData, 'TC-74-D-029', false);
    });

    test('TC-74-D-030 · Persistencia tras refrescar la página (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
      await casoPersistencia(page, testData, 'TC-74-D-030', true);
    });

    test("TC-74-D-003 · 'Combina la Promo' para Guest y Logueado (Desktop)", { tag: '@otp' }, async ({ page, browser, baseURL, testData }) => {
      const cp = 'TC-74-D-003';
      const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, storageState: { cookies: [], origins: [] } });
      const anon = await ctx.newPage();
      await invitado(anon, testData, false);
      const mi = await abrirTresPor(anon, testData, cp + '-guest');
      await expect(mi.root).toBeVisible();
      await capturarEvidencia(anon, cp, 1, 'modal abierto como invitado');
      await ctx.close();
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp + '-log');
      await expect(m.root).toBeVisible();
      await capturarEvidencia(page, cp, 2, 'modal abierto con sesion');
      await capturarEvidencia(page, cp);
    });

    test('TC-74-D-011 · Agregar desde el modal sin confirmación (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-D-011';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      await agregarDe(m, 0).click();
      await expect.soft(toast(page).filter({ hasText: /agrega 2 y ahorra m[áa]s/i }).first(), 'toast "Agrega 2 y ahorra más"').toBeVisible({ timeout: 10000 });
      await esperarProgreso(m, 1);
      expect(await cantidadDe(m, 0)).toBe(1);
      await expect(masDe(m, 0)).toBeVisible();
      await capturarEvidencia(page, cp, 2, 'stepper en 1');
      await agregarDe(m, 1).click();
      await esperarProgreso(m, 2);
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });

    test('TC-74-D-012 · Disminuir cantidad mayor a 1 (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-D-012';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      await agregarDe(m, 1).click();
      await esperarProgreso(m, 1);
      await pulsar(page, masDe(m, 1));
      await esperarProgreso(m, 2);
      await capturarEvidencia(page, cp, 2, 'cantidad 2');
      await pulsar(page, menosDe(m, 1));
      await esperarProgreso(m, 1);
      expect(await cantidadDe(m, 1), 'queda en 1').toBe(1);
      await expect(m.root, 'el modal no se cierra').toBeVisible();
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });

    test("TC-74-D-013 · Eliminar con cantidad 1: vuelve 'Agregar' (Desktop)", { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-D-013';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      await agregarDe(m, 0).click();
      await esperarProgreso(m, 1);
      await agregarDe(m, 1).click();
      await esperarProgreso(m, 2);
      await capturarEvidencia(page, cp, 2, 'dos productos en carro');
      await pulsar(page, menosDe(m, 1));
      await expect.soft(toast(page).filter({ hasText: /agrega 2/i }).first(), 'toast con las unidades que faltan').toBeVisible({ timeout: 10000 });
      await expect(agregarDe(m, 1), 'vuelve el botón "Agregar"').toBeVisible({ timeout: 15000 });
      await esperarProgreso(m, 1);
      await expect(m.root).toBeVisible();
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });

    test('TC-74-D-014 · Cierre con X, overlay y Escape conservando productos (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-D-014';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      await agregarDe(m, 0).click();
      await esperarProgreso(m, 1);
      const shelf = ShelfProducto.enIndice(page, 0);
      for (const [i, como] of (['escape', 'overlay', 'x'] as const).entries()) {
        if (i > 0) {
          await shelf.combinaLaPromo.first().click();
          await m.root.waitFor({ timeout: 20000 });
          await esperarProgreso(m, 1);
        }
        if (como === 'escape') await page.keyboard.press('Escape');
        else if (como === 'overlay') await page.mouse.click(200, 450);
        else await m.cerrarConX();
        await expect(m.root, `se cierra con ${como}`).toBeHidden({ timeout: 10000 });
        await expect(shelf.root, 'la shelf refleja la cantidad').toContainText(/1 un\./);
        await capturarEvidencia(page, cp, i + 2, `cerrado con ${como}`);
      }
      const carro = await new CarroPage(page).goto();
      await expect(carro.botonesEliminar.first(), 'el producto sigue en el carro').toBeVisible({ timeout: 45000 });
      await capturarEvidencia(page, cp);
      await carro.vaciar();
    });

    test('TC-74-D-015 · Tiempo real y desincronización por sesión concurrente (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-D-015';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      let recargas = 0;
      page.on('framenavigated', (f) => { if (f === page.mainFrame()) recargas += 1; });
      await agregarDe(m, 1).click();
      await esperarProgreso(m, 1);
      await pulsar(page, masDe(m, 1));
      await esperarProgreso(m, 2);
      await pulsar(page, menosDe(m, 1));
      await esperarProgreso(m, 1);
      expect(recargas, 'sin recargar la página').toBe(0);
      await capturarEvidencia(page, cp, 2, 'actualizacion en tiempo real');
      // Segunda sesión de la misma cuenta que sube la cantidad a 2.
      await page.context().storageState({ path: SESION });
      const otra = await page.context().newPage();
      const m2 = await abrirTresPor(otra, testData, cp + '-b');
      await esperarProgreso(m2, 1);
      await pulsar(otra, masDe(m2, 1));
      await esperarProgreso(m2, 2);
      await otra.close();
      await page.bringToFront();
      await agregarDe(m, 0).click();
      await page.waitForTimeout(6000);
      await capturarEvidencia(page, cp, 3, 'primera sesion tras actuar');
      expect(await cantidadDe(m, 1), 'sincroniza la cantidad hecha en la otra sesión').toBe(2);
      expect((await m.progreso())?.n).toBe(3);
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });

    test('TC-74-D-020 · Toasts de progreso: posición, duración y no bloqueo (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-D-020';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      await agregarDe(m, 0).click();
      const primero = medirToast(page, m, /agrega 2 y ahorra m[áa]s/i);
      await toast(page).first().waitFor({ timeout: 10000 });
      await capturarEvidencia(page, cp, 2, 'toast de progreso');
      const a = await primero;
      await agregarDe(m, 1).click();
      await toast(page).first().waitFor({ timeout: 10000 });
      // Con el toast a la vista se agrega la tercera: no debe bloquear.
      await agregarDe(m, 2).click({ timeout: 5000 });
      const b = await medirToast(page, m, /completaste la promo/i);
      await esperarProgreso(m, 3);
      for (const [nombre, t] of [['progreso', a], ['completada', b]] as const) {
        expect.soft(t.segundos, `toast ${nombre} dura ~4 s`).toBeGreaterThan(2.5);
        expect.soft(t.segundos, `toast ${nombre} dura ~4 s`).toBeLessThan(6);
        expect.soft(t.caja.y - t.panel.y, `toast ${nombre} bajo el header`).toBeGreaterThan(40);
        expect.soft(t.caja.y - t.panel.y).toBeLessThan(t.panel.alto * 0.35);
      }
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });

    test('TC-74-D-022 · Producto ya en el carro al abrir el modal (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-D-022';
      await comprador(page, testData);
      // El producto de la shelf tiene una sola unidad: las dos previas se dejan en otra variante del grupo.
      const previo = await abrirTresPor(page, testData, cp + '-pre');
      await agregarDe(previo, 1).click();
      await esperarProgreso(previo, 1);
      await pulsar(page, masDe(previo, 1));
      await esperarProgreso(previo, 2);
      await previo.cerrarConX();
      await page.reload();
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      const shelf = ShelfProducto.enIndice(page, 0);
      await capturarEvidencia(page, cp, 1, 'dos unidades en carro antes de abrir');
      await shelf.combinaLaPromo.first().click();
      const m = new CombinaLaPromoModal(page);
      await m.root.waitFor({ timeout: 30000 });
      await esperarProgreso(m, 2);
      expect(await cantidadDe(m, 1), 'stepper con la cantidad actual').toBe(2);
      await capturarEvidencia(page, cp, 2, 'modal con avance acumulado');
      await agregarDe(m, 0).click();
      await expect.soft(toast(page).filter({ hasText: /completaste la promo/i }).first()).toBeVisible({ timeout: 10000 });
      await esperarProgreso(m, 3);
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });
  });
});

test.describe('B2C-74 — Combina la promo (SP1, Mobile 390x844)', () => {
  test.use({ ...MOBILE, hasTouch: true });
  test.beforeEach(() => test.setTimeout(240000));

  test("TC-74-M-002 · Sin botón 'Combina la Promo' con todas las variantes sin stock (Mobile)", async ({ page, testData }) => {
    const cp = 'TC-74-M-002';
    await invitado(page, testData, false);
    const skus = dato(testData, 'SKU_PROMO_COMBINABLE_TODAS_SIN_STOCK').split(',');
    for (const [i, sku] of skus.entries()) {
      const shelf = await buscarShelf(page, sku.trim());
      await expect(shelf.root, `${sku} está sin stock`).toContainText(/pronto disponible/i);
      await expect.soft(shelf.combinaLaPromo, `${sku} no muestra "Combina la promo"`).toHaveCount(0);
      await capturarEvidencia(page, cp, i + 1, `variante ${i + 1} sin stock`);
    }
    await capturarEvidencia(page, cp);
  });

  test("TC-74-M-005 · Variantes con stock primero y sin stock al final (Mobile)", async ({ page, testData }) => {
    const cp = 'TC-74-M-005';
    await casoSinStockEnGrid(page, testData, cp);
  });

  test("TC-74-M-009 · Variante sin stock opaca con 'Pronto disponible' al final (Mobile)", async ({ page, testData }) => {
    const cp = 'TC-74-M-009';
    await casoSinStockEnGrid(page, testData, cp);
  });

  test('TC-74-M-006 · Cada unidad llena un segmento y actualiza el contador (Mobile)', async ({ page, testData }) => {
    const cp = 'TC-74-M-006';
    await invitado(page, testData, true);
    const m = await abrirTresPor(page, testData, cp);
    await agregarDe(m, 1).click();
    await esperarProgreso(m, 1);
    await capturarEvidencia(page, cp, 2, 'primera variante 1 de 3');
    await agregarDe(m, 0).click();
    await esperarProgreso(m, 2);
    await capturarEvidencia(page, cp, 3, 'segunda variante 2 de 3');
    await pulsar(page, masDe(m, 1));
    await esperarProgreso(m, 3);
    await capturarEvidencia(page, cp);
  });

  test('TC-74-M-007 · Barra completa y toast al alcanzar las unidades (Mobile)', async ({ page, testData }) => {
    const cp = 'TC-74-M-007';
    await invitado(page, testData, true);
    const m = await abrirTresPor(page, testData, cp);
    await agregarDe(m, 0).click();
    await esperarProgreso(m, 1);
    await agregarDe(m, 1).click();
    await esperarProgreso(m, 2);
    await agregarDe(m, 2).click();
    const medida = medirToast(page, m, /completaste la promo/i);
    await esperarProgreso(m, 3);
    await capturarEvidencia(page, cp, 2, 'promo completada con toast');
    const t = await medida;
    expect(t.caja.y - t.panel.y, 'toast en la parte superior del modal').toBeLessThan(t.panel.alto * 0.35);
    expect(t.segundos, 'dura alrededor de 4 s').toBeGreaterThan(2.5);
    expect(t.segundos).toBeLessThan(6);
    await capturarEvidencia(page, cp);
  });

  test('TC-74-M-008 · La barra reinicia el tramo cuando N supera M (Mobile)', async ({ page, testData }) => {
    const cp = 'TC-74-M-008';
    await invitado(page, testData, true);
    const m = await abrirTresPor(page, testData, cp);
    await agregarDe(m, 1).click();
    await esperarProgreso(m, 1);
    await pulsar(page, masDe(m, 1));
    await esperarProgreso(m, 2);
    await pulsar(page, masDe(m, 1));
    await esperarProgreso(m, 3);
    await pulsar(page, masDe(m, 1));
    await page.waitForTimeout(5000);
    await capturarEvidencia(page, cp, 2, 'cuarta unidad');
    expect(await cantidadDe(m, 1), 'la cuarta unidad se agrega').toBe(4);
    expect((await m.progreso())?.n, 'contador del nuevo tramo (4 mod 3)').toBe(1);
    expect(await llenos(m), 'un segmento del nuevo tramo').toBe(1);
    await pulsar(page, masDe(m, 1));
    await esperarProgreso(m, 2);
    await pulsar(page, masDe(m, 1));
    await expect.poll(() => llenos(m), { timeout: 20000, message: 'barra completa con 6 unidades' }).toBe(3);
    expect(await cantidadDe(m, 1)).toBe(6);
    await capturarEvidencia(page, cp);
  });

  test('TC-74-M-010 · Producto que se agota con el modal abierto (Mobile)', async ({ page, testData }) => {
    const cp = 'TC-74-M-010';
    await invitado(page, testData, true);
    const m = await abrirTresPor(page, testData, cp);
    const skus = await m.root.locator('img').evaluateAll((is) => is.map((i) => (i.getAttribute('src') ?? '').match(/(\d{12,}-[A-Z]+)/)?.[1] ?? ''));
    const sku = skus.filter(Boolean)[1];
    test.info().annotations.push({ type: 'variante agotada', description: sku });
    await pedirStock(cp, sku, 'smu-inv-uni-917', 0);
    try {
      await agregarDe(m, 1).click();
      await expect.soft(toast(page).filter({ hasText: /producto sin stock disponible/i }).first(), 'toast "Producto sin stock disponible"').toBeVisible({ timeout: 10000 });
      await capturarEvidencia(page, cp, 2, 'despues de intentar agregar el agotado');
      await expect.soft(tarjeta(m, 1), 'la variante pasa a "Pronto disponible"').toContainText(/pronto disponible/i, { timeout: 10000 });
      await expect(m.root, 'el modal sigue abierto').toBeVisible();
      await agregarDe(m, 2).click();
      await expect.soft.poll(async () => cantidadDe(m, 2), { message: 'las demás variantes funcionan', timeout: 15000 }).toBe(1);
      await capturarEvidencia(page, cp);
    } finally {
      await pedirStock(cp, sku, 'smu-inv-uni-917', 999);
    }
  });

  test('TC-74-M-016 · Sin dirección: configuración de entrega con el modal detrás (Mobile)', async ({ page, testData }) => {
    const cp = 'TC-74-M-016';
    await invitado(page, testData, false);
    const m = await abrirTresPor(page, testData, cp);
    await agregarDe(m, 0).click();
    const entrega = await new MetodoEntregaModal(page).esperarAbierto();
    await capturarEvidencia(page, cp, 2, 'flujo de entrega abierto sobre el modal');
    await expect.soft(page.locator('[role="dialog"]').filter({ hasText: /combina la promo/i }).first(), 'el modal sigue montado detrás').toBeAttached();
    await entrega.fijarDireccionComoInvitado(dato(testData, 'DIRECCION_DESPACHO_003'), /(?<!\d)14833(?!\d)/);
    await expect(m.root, 'se puede continuar desde el modal').toBeVisible({ timeout: 15000 });
    if ((await cantidadDe(m, 0)) === 0) await agregarDe(m, 0).click();
    await esperarProgreso(m, 1);
    await capturarEvidencia(page, cp);
  });

  test('TC-74-M-019 · Sin productos combinables: pantalla informativa con Volver (Mobile)', async ({ page, testData }) => {
    const cp = 'TC-74-M-019';
    await invitado(page, testData, false);
    const sku = dato(testData, 'SKU_PROMO_COMBINABLE_VACIA');
    const shelf = await buscarShelf(page, sku);
    await expect(shelf.combinaLaPromo.first()).toBeVisible({ timeout: 20000 });
    await pedirStock(cp, sku, 'smu-inventory-cl', 0);
    try {
      await shelf.combinaLaPromo.first().click();
      const m = new CombinaLaPromoModal(page);
      await m.root.waitFor({ timeout: 30000 });
      await page.waitForTimeout(8000);
      await capturarEvidencia(page, cp, 2, 'modal sin productos disponibles');
      const volver = m.root.getByRole('button', { name: /^volver$/i });
      await expect(volver, 'pantalla informativa con botón "Volver"').toBeVisible({ timeout: 10000 });
      await expect.soft(m.root.locator('img, svg').first(), 'ilustración').toBeVisible();
      await volver.click();
      await expect(m.root).toBeHidden();
      await capturarEvidencia(page, cp);
    } finally {
      await pedirStock(cp, sku, 'smu-inventory-cl', 999);
    }
  });

  test.describe('Logueado', () => {
    test.use({ storageState: async ({}, use) => use(fs.existsSync(SESION) ? SESION : undefined) });

    test('TC-74-M-029 · Persistencia al reabrir el modal (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      await casoPersistencia(page, testData, 'TC-74-M-029', false);
    });

    test('TC-74-M-030 · Persistencia tras refrescar la página (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      await casoPersistencia(page, testData, 'TC-74-M-030', true);
    });

    test("TC-74-M-003 · 'Combina la Promo' para Guest y Logueado (Mobile)", { tag: '@otp' }, async ({ page, browser, baseURL, testData }) => {
      const cp = 'TC-74-M-003';
      const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, storageState: { cookies: [], origins: [] } });
      const anon = await ctx.newPage();
      await invitado(anon, testData, false);
      const mi = await abrirTresPor(anon, testData, cp + '-guest');
      await expect(mi.root).toBeVisible();
      await capturarEvidencia(anon, cp, 1, 'modal abierto como invitado');
      await ctx.close();
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp + '-log');
      await expect(m.root).toBeVisible();
      await capturarEvidencia(page, cp, 2, 'modal abierto con sesion');
      await capturarEvidencia(page, cp);
    });

    test('TC-74-M-011 · Agregar desde el modal sin confirmación (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-M-011';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      await agregarDe(m, 0).click();
      await expect.soft(toast(page).filter({ hasText: /agrega 2 y ahorra m[áa]s/i }).first(), 'toast "Agrega 2 y ahorra más"').toBeVisible({ timeout: 10000 });
      await esperarProgreso(m, 1);
      expect(await cantidadDe(m, 0)).toBe(1);
      await expect(masDe(m, 0)).toBeVisible();
      await capturarEvidencia(page, cp, 2, 'stepper en 1');
      await agregarDe(m, 1).click();
      await esperarProgreso(m, 2);
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });

    test('TC-74-M-012 · Disminuir cantidad mayor a 1 (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-M-012';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      await agregarDe(m, 1).click();
      await esperarProgreso(m, 1);
      await pulsar(page, masDe(m, 1));
      await esperarProgreso(m, 2);
      await capturarEvidencia(page, cp, 2, 'cantidad 2');
      await pulsar(page, menosDe(m, 1));
      await esperarProgreso(m, 1);
      expect(await cantidadDe(m, 1), 'queda en 1').toBe(1);
      await expect(m.root, 'el modal no se cierra').toBeVisible();
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });

    test("TC-74-M-013 · Eliminar con cantidad 1: vuelve 'Agregar' (Mobile)", { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-M-013';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      await agregarDe(m, 0).click();
      await esperarProgreso(m, 1);
      await agregarDe(m, 1).click();
      await esperarProgreso(m, 2);
      await capturarEvidencia(page, cp, 2, 'dos productos en carro');
      await pulsar(page, menosDe(m, 1));
      await expect.soft(toast(page).filter({ hasText: /agrega 2/i }).first(), 'toast con las unidades que faltan').toBeVisible({ timeout: 10000 });
      await expect(agregarDe(m, 1), 'vuelve el botón "Agregar"').toBeVisible({ timeout: 15000 });
      await esperarProgreso(m, 1);
      await expect(m.root).toBeVisible();
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });

    test('TC-74-M-014 · Cierre con X, overlay y Escape conservando productos (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-M-014';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      await agregarDe(m, 0).click();
      await esperarProgreso(m, 1);
      const shelf = ShelfProducto.enIndice(page, 0);
      for (const [i, como] of (['overlay', 'x'] as const).entries()) {
        if (i > 0) {
          await shelf.combinaLaPromo.first().click();
          await m.root.waitFor({ timeout: 20000 });
          await esperarProgreso(m, 1);
        }
        if (como === 'overlay') {
          const panel = await m.caja();
          expect(panel.y, 'queda overlay visible sobre el bottom sheet').toBeGreaterThan(10);
          await page.touchscreen.tap(195, Math.floor(panel.y / 2));
        }
        else await m.cerrarConX();
        await expect(m.root, `se cierra con ${como}`).toBeHidden({ timeout: 10000 });
        await expect(shelf.root, 'la shelf refleja la cantidad').toContainText(/1 un\./);
        await capturarEvidencia(page, cp, i + 2, `cerrado con ${como}`);
      }
      const carro = await new CarroPage(page).goto();
      await expect(carro.botonesEliminar.first(), 'el producto sigue en el carro').toBeVisible({ timeout: 45000 });
      await capturarEvidencia(page, cp);
      await carro.vaciar();
    });

    test('TC-74-M-015 · Actualización en tiempo real sin recarga (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-M-015';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      let recargas = 0;
      page.on('framenavigated', (f) => { if (f === page.mainFrame()) recargas += 1; });
      await agregarDe(m, 1).click();
      await expect.soft(toast(page).filter({ hasText: /agrega 2 y ahorra m[áa]s/i }).first(), 'toast de avance').toBeVisible({ timeout: 10000 });
      await esperarProgreso(m, 1);
      expect(await cantidadDe(m, 1)).toBe(1);
      await capturarEvidencia(page, cp, 2, 'una unidad agregada');
      await pulsar(page, menosDe(m, 1));
      await expect(agregarDe(m, 1), 'vuelve "Agregar"').toBeVisible({ timeout: 15000 });
      await esperarProgreso(m, 0, 0);
      expect(recargas, 'sin recargar la página').toBe(0);
      await capturarEvidencia(page, cp);
    });

    test('TC-74-M-021 · Atrás cierra el bottom sheet sin navegar (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-M-021';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      const plp = new URL(page.url()).pathname + (new URL(page.url()).searchParams.get('q') ?? '');
      await agregarDe(m, 1).click();
      await esperarProgreso(m, 1);
      const shelf = ShelfProducto.enIndice(page, 0);
      for (const [i, vez] of ['boton atras', 'gesto atras'].entries()) {
        if (i > 0) {
          await shelf.combinaLaPromo.first().click();
          await m.root.waitFor({ timeout: 20000 });
        }
        await page.goBack().catch(() => {});
        await page.waitForTimeout(3000);
        await capturarEvidencia(page, cp, i + 2, vez);
        await expect(m.root, `se cierra con ${vez}`).toBeHidden({ timeout: 10000 });
        expect(new URL(page.url()).pathname + (new URL(page.url()).searchParams.get('q') ?? ''), 'permanece en el listado').toBe(plp);
      }
      await capturarEvidencia(page, cp);
      await (await new CarroPage(page).goto()).vaciar();
    });
    test('TC-74-M-020 · Toasts de progreso: posición, duración y no bloqueo (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-M-020';
      await comprador(page, testData);
      const m = await abrirTresPor(page, testData, cp);
      await agregarDe(m, 0).click();
      const primero = medirToast(page, m, /agrega 2 y ahorra m[áa]s/i);
      await toast(page).first().waitFor({ timeout: 10000 });
      await capturarEvidencia(page, cp, 2, 'toast de progreso');
      const a = await primero;
      await agregarDe(m, 1).click();
      await toast(page).first().waitFor({ timeout: 10000 });
      // Con el toast a la vista se agrega la tercera: no debe bloquear.
      await agregarDe(m, 2).click({ timeout: 5000 });
      const b = await medirToast(page, m, /completaste la promo/i);
      await esperarProgreso(m, 3);
      for (const [nombre, t] of [['progreso', a], ['completada', b]] as const) {
        expect.soft(t.segundos, `toast ${nombre} dura ~4 s`).toBeGreaterThan(2.5);
        expect.soft(t.segundos, `toast ${nombre} dura ~4 s`).toBeLessThan(6);
        expect.soft(t.caja.y - t.panel.y, `toast ${nombre} bajo el header`).toBeGreaterThan(40);
        expect.soft(t.caja.y - t.panel.y).toBeLessThan(t.panel.alto * 0.35);
      }
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });

    test('TC-74-M-023 · Producto ya en el carro al abrir el modal (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-74-M-023';
      await comprador(page, testData);
      // El producto de la shelf tiene una sola unidad: las dos previas se dejan en otra variante del grupo.
      const previo = await abrirTresPor(page, testData, cp + '-pre');
      await agregarDe(previo, 1).click();
      await esperarProgreso(previo, 1);
      await pulsar(page, masDe(previo, 1));
      await esperarProgreso(previo, 2);
      await previo.cerrarConX();
      await page.reload();
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      const shelf = ShelfProducto.enIndice(page, 0);
      await capturarEvidencia(page, cp, 1, 'dos unidades en carro antes de abrir');
      await shelf.combinaLaPromo.first().click();
      const m = new CombinaLaPromoModal(page);
      await m.root.waitFor({ timeout: 30000 });
      await esperarProgreso(m, 2);
      expect(await cantidadDe(m, 1), 'stepper con la cantidad actual').toBe(2);
      await capturarEvidencia(page, cp, 2, 'modal con avance acumulado');
      await agregarDe(m, 0).click();
      await expect.soft(toast(page).filter({ hasText: /completaste la promo/i }).first()).toBeVisible({ timeout: 10000 });
      await esperarProgreso(m, 3);
      await capturarEvidencia(page, cp);
      await m.cerrarConX();
      await (await new CarroPage(page).goto()).vaciar();
    });
  });
});

/** D-005 / D-009: con una variante sin stock en el grupo (se deja en 0 durante el caso). */
async function casoSinStockEnGrid(page: Page, testData: D, cp: string): Promise<void> {
  // Como dice el caso: invitado sin dirección; el stock se cambia en el inventario por defecto.
  await invitado(page, testData, false);
  const previo = await abrirTresPor(page, testData, cp + '-pre');
  const skus = (await previo.root.locator('img').evaluateAll((is) => is.map((i) => (i.getAttribute('src') ?? '').match(/(\d{12,}-[A-Z]+)/)?.[1] ?? ''))).filter(Boolean);
  const sku = skus[1];
  test.info().annotations.push({ type: 'variante dejada sin stock', description: `${sku} (${skus.length} variantes)` });
  await previo.cerrarConX();
  await pedirStock(cp, sku, 'smu-inventory-cl', 0);
  try {
    const m = await abrirTresPor(page, testData, cp);
    await page.waitForTimeout(3000);
    const n = await tarjetas(m).count();
    const textos: string[] = [];
    for (let i = 0; i < n; i++) textos.push(await tarjeta(m, i).innerText());
    const agotadas = textos.map((t, i) => (/pronto disponible/i.test(t) ? i : -1)).filter((i) => i >= 0);
    await tarjetas(m).last().scrollIntoViewIfNeeded();
    await capturarEvidencia(page, cp, 2, 'grid con una variante sin stock');
    expect(n, 'la variante sin stock se sigue mostrando').toBe(skus.length);
    expect(agotadas, 'una variante "Pronto disponible", al final del grid').toEqual([n - 1]);
    const ultima = tarjeta(m, n - 1);
    await expect.soft(ultima.getByRole('button', { name: /^agregar$/i }), 'no se puede agregar').toHaveCount(0);
    const opacidad = await ultima.evaluate((el) => {
      let min = 1;
      for (const e of [el, ...Array.from(el.querySelectorAll('*'))]) min = Math.min(min, Number(getComputedStyle(e).opacity));
      return min;
    });
    test.info().annotations.push({ type: 'opacidad de la agotada', description: String(opacidad) });
    expect.soft(opacidad, 'apariencia deshabilitada (opacidad reducida)').toBeLessThan(1);
    await capturarEvidencia(page, cp);
  } finally {
    await pedirStock(cp, sku, 'smu-inventory-cl', 1);
  }
}

// ====================================================================== Corrida 2026-11-30
// D-023/M-024: {SKU_PROMO_MUCHAS_VARIANTES} = un Lay's de nxp-3x6000 (6 variantes), cuyo grid
// desborda el drawer/bottom sheet. D-021/M-022: {SKU_CAR_LIMIT_COMBINABLE} = el mismo SKU con
// c_cartLimit = 5 cargado en BM para la corrida (combinable y con límite), y {COMPRADOR_USER}.

/** El contenedor con scroll vertical del modal (null si su contenido no desborda). */
async function scrollDelModal(m: CombinaLaPromoModal): Promise<{ sh: number; ch: number; barra: number } | null> {
  return m.root.evaluate((root) => {
    const el = [...root.querySelectorAll('*')].find(
      (e) => e.scrollHeight > e.clientHeight + 5 && /(auto|scroll)/.test(getComputedStyle(e).overflowY),
    ) as HTMLElement | undefined;
    if (!el) return null;
    el.setAttribute('data-qa-scroll', '1');
    return { sh: el.scrollHeight, ch: el.clientHeight, barra: el.offsetWidth - el.clientWidth };
  });
}

async function casoScrollInterno(page: Page, testData: D, cp: string, desktop: boolean): Promise<void> {
  test.setTimeout(240000);
  await invitado(page, testData, false);
  const shelf = await buscarShelf(page, dato(testData, 'SKU_PROMO_MUCHAS_VARIANTES'));
  await shelf.combinaLaPromo.first().click();
  const m = new CombinaLaPromoModal(page);
  await m.root.waitFor({ timeout: 30000 });
  await expect(tarjetas(m).nth(1), 'dos o más variantes').toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(2000);
  const sc = await scrollDelModal(m);
  const variantes = await tarjetas(m).count();
  test.info().annotations.push({ type: 'scroll', description: `${variantes} variantes · ${JSON.stringify(sc)}` });
  await capturarEvidencia(page, cp, 1, `modal con ${variantes} variantes`);
  exigir(sc, `la promo de {SKU_PROMO_MUCHAS_VARIANTES} tiene ${variantes} variantes y no desborda el modal`);
  if (desktop) expect(sc!.barra, 'la scrollbar se ve en el lado derecho del drawer').toBeGreaterThan(0);

  const yTitulo = (await m.titulo.boundingBox())!.y;
  const yContador = (await m.contador.boundingBox())!.y;
  const yScrollFondo = await page.evaluate(() => window.scrollY);
  const cont = m.root.locator('[data-qa-scroll="1"]');
  await cont.evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await page.waitForTimeout(1200);
  const desplazado = await cont.evaluate((e) => e.scrollTop);
  await capturarEvidencia(page, cp, 3, 'contenido del modal desplazado hasta abajo');
  expect(desplazado, 'el contenido del modal se desplaza').toBeGreaterThan(0);
  await expect(m.titulo, 'el header sigue visible').toBeVisible();
  expect(Math.abs((await m.titulo.boundingBox())!.y - yTitulo), 'el header queda fijo (sticky)').toBeLessThan(3);
  await expect(m.contador, 'la barra de progreso y el contador siguen visibles').toBeVisible();
  expect(Math.abs((await m.contador.boundingBox())!.y - yContador), 'la barra de progreso queda fija (sticky)').toBeLessThan(3);

  // Fondo: la rueda fuera del modal no desplaza la página.
  const caja = await m.caja();
  const x = desktop ? Math.max(20, caja.x - 100) : 195;
  const y = desktop ? 450 : Math.max(20, caja.y - 60);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 800);
  await page.waitForTimeout(1000);
  const yDespues = await page.evaluate(() => window.scrollY);
  test.info().annotations.push({ type: 'fondo', description: `scrollY ${yScrollFondo} -> ${yDespues} · bloqueado: ${await m.fondoBloqueado()}` });
  expect(yDespues, 'el fondo de la página no se desplaza mientras el modal está abierto').toBe(yScrollFondo);
  await capturarEvidencia(page, cp);
}

async function casoCartLimit(page: Page, testData: D, cp: string): Promise<void> {
  test.setTimeout(420000);
  const sku = dato(testData, 'SKU_CAR_LIMIT_COMBINABLE');
  await comprador(page, testData);
  try {
    const shelf = await buscarShelf(page, sku);
    await shelf.combinaLaPromo.first().click();
    const m = new CombinaLaPromoModal(page);
    await m.root.waitFor({ timeout: 30000 });
    await expect(tarjetas(m).nth(1), 'dos o más variantes').toBeVisible({ timeout: 30000 });
    const skus = await m.skusDeLasVariantes();
    const i = skus.findIndex((s) => s.includes(sku) || sku.includes(s));
    exigir(i >= 0, `{SKU_CAR_LIMIT_COMBINABLE} ${sku} no aparece entre las variantes del modal (${skus.join(', ')})`);
    await capturarEvidencia(page, cp, 1, 'modal abierto con la variante con limite');

    // Pasos 1 y 2 — 1 unidad y luego hasta 5 con el stepper.
    await agregarDe(m, i).click();
    await expect.poll(() => cantidadDe(m, i), { timeout: 20000, message: '1 unidad' }).toBe(1);
    for (let n = 2; n <= 5; n++) {
      await pulsar(page, masDe(m, i));
      await expect.poll(() => cantidadDe(m, i), { timeout: 20000, message: `${n} unidades` }).toBe(n);
    }
    await capturarEvidencia(page, cp, 2, 'variante en 5 unidades (limite)');

    // Paso 3 — el "+" queda bloqueado.
    const mas = masDe(m, i);
    const bloqueado = (await mas.isDisabled()) || (await mas.getAttribute('aria-disabled')) === 'true';
    test.info().annotations.push({ type: 'stepper', description: `+ deshabilitado: ${bloqueado} · html: ${(await mas.evaluate((e) => e.outerHTML)).slice(0, 160)}` });

    // Paso 4 — tooltip al pasar sobre el "+".
    await mas.hover({ force: true });
    await page.waitForTimeout(1200);
    const tooltip = page.getByText(/m[aá]ximo\s*5\s*unidades\s*por\s*compra/i).locator('visible=true');
    const conTooltip = await tooltip.count();
    await capturarEvidencia(page, cp, 4, 'hover sobre el boton + bloqueado');

    // Paso 5 — intentar una unidad más.
    await mas.click({ force: true }).catch(() => {});
    await page.waitForTimeout(3000);
    const final = await cantidadDe(m, i);
    test.info().annotations.push({ type: 'limite', description: `tooltip: ${conTooltip} · cantidad tras intentar otra: ${final}` });
    expect(bloqueado, 'el botón "+" se bloquea al alcanzar el límite de 5').toBe(true);
    expect(conTooltip, 'el tooltip "Máximo 5 unidades por compra" se muestra').toBeGreaterThan(0);
    expect(final, 'no se puede superar el límite de 5 unidades').toBe(5);
    await capturarEvidencia(page, cp);
  } finally {
    await (await new CarroPage(page).goto()).vaciar().catch(() => {});
  }
}

test.describe('B2C-74 — Combina la promo (corrida 2026-11-30, Desktop 1440x900)', () => {
  test.use(DESKTOP);
  test('TC-74-D-021 · Cartlimit: stepper bloqueado al alcanzar el límite de compra con tooltip informativo (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
    await casoCartLimit(page, testData, 'TC-74-D-021');
  });
  test('TC-74-D-023 · Scroll interno del drawer con header+barra sticky, scrollbar visible y fondo bloqueado (Desktop)', async ({ page, testData }) => {
    await casoScrollInterno(page, testData, 'TC-74-D-023', true);
  });
});

test.describe('B2C-74 — Combina la promo (corrida 2026-11-30, Mobile 390x844)', () => {
  test.use(MOBILE);
  test('TC-74-M-022 · Cartlimit en bottom sheet: stepper bloqueado al límite con tooltip informativo (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
    await casoCartLimit(page, testData, 'TC-74-M-022');
  });
  test('TC-74-M-024 · Scroll interno del bottom sheet con header y barra sticky, fondo bloqueado (Mobile)', async ({ page, testData }) => {
    await casoScrollInterno(page, testData, 'TC-74-M-024', false);
  });
});

// --- Corrida 2026-12-14: apertura desde PDP y carrusel (D/M-031) y uso recurrente (D/M-032) ----

/** Los nombres ("Marca | Nombre") de las variantes del grid, ordenados para comparar aperturas. */
async function nombresDelGrid(m: CombinaLaPromoModal): Promise<string[]> {
  await expect(tarjetas(m).nth(1), 'dos o más variantes').toBeVisible({ timeout: 30000 });
  const total = await tarjetas(m).count();
  const nombres: string[] = [];
  for (let i = 0; i < total; i++) {
    const linea = (await tarjeta(m, i).innerText()).split('\n').map((l) => l.trim()).find((l) => l.includes('|'));
    if (linea) nombres.push(linea);
  }
  return nombres.sort();
}

async function casoAperturaPdpYCarrusel(page: Page, testData: D, cp: string): Promise<void> {
  test.setTimeout(400000);
  const sku = dato(testData, 'SKU_PROMO_COMBINABLE');
  const ref = sku.replace(/^0+/, '').split('-')[0];
  await invitado(page, testData, true);

  // Referencia: el modal abierto desde la shelf del listado (PLP declarada o su búsqueda).
  const desdeListado = await abrirCombinableDeclarado(page, testData);
  const enListado = await nombresDelGrid(desdeListado.m);
  await desdeListado.m.cerrarConX();

  // Pasos 1 a 4 — PDP.
  await page.goto(`/product/${sku}?qa=${Date.now()}`);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  expect(page.url(), 'se abre la PDP del producto').toContain(sku);
  const enPdp = page.getByRole('button', { name: /combina la promo/i }).locator('visible=true').first();
  await expect(enPdp, 'la PDP muestra "Combina la promo"').toBeVisible({ timeout: 30000 });
  await enPdp.click();
  const m1 = modalDe(page);
  await m1.root.waitFor({ timeout: 30000 });
  const gridPdp = await nombresDelGrid(m1);
  await capturarEvidencia(page, cp, 3, 'Combina la promo abierto desde la PDP');
  await m1.cerrarConX();
  await expect(m1.root, 'se cierra').toBeHidden({ timeout: 15000 });

  // Pasos 5 a 7 — carrusel.
  await page.goto(`${dato(testData, 'CARRUSEL_URL')}?qa=${Date.now()}`);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  const enCarrusel = ShelfProducto.todos(page).filter({ has: page.locator(`a[href*="${ref}"]`) }).first();
  for (let i = 0; i < 15 && !(await enCarrusel.isVisible().catch(() => false)); i++) {
    await page.mouse.wheel(0, 1500);
    await page.waitForTimeout(800);
  }
  exigir(await enCarrusel.isVisible().catch(() => false), `{CARRUSEL_URL} no muestra la shelf de ${sku} en un carrusel`);
  await enCarrusel.scrollIntoViewIfNeeded();
  await capturarEvidencia(page, cp, 5, 'shelf del producto en el carrusel');
  await enCarrusel.getByRole('button', { name: /combina la promo/i }).first().click();
  const m2 = modalDe(page);
  await m2.root.waitFor({ timeout: 30000 });
  const gridCarrusel = await nombresDelGrid(m2);
  await capturarEvidencia(page, cp, 7, 'Combina la promo abierto desde el carrusel');
  test.info().annotations.push({ type: 'grid', description: `listado (${desdeListado.origen}) ${enListado.length} · PDP ${gridPdp.length} · carrusel ${gridCarrusel.length}: ${gridPdp.join(' ; ')}` });

  expect(gridPdp, 'desde la PDP: el mismo grid que desde el listado').toEqual(enListado);
  expect(gridCarrusel, 'desde el carrusel: el mismo grid que desde el listado').toEqual(enListado);
  await capturarEvidencia(page, cp);
  await m2.cerrarConX();
}

async function casoDisminuirRecurrente(page: Page, testData: D, cp: string): Promise<void> {
  test.setTimeout(400000);
  await invitado(page, testData, true);
  const { m, origen } = await abrirCombinableDeclarado(page, testData);
  test.info().annotations.push({ type: 'origen', description: origen });
  try {
    // Paso 2 — N = M+1: M-1 unidades de A y 2 de B (la precondición da M=3 como ejemplo).
    await agregarDe(m, 0).click();
    await expect.poll(async () => (await m.progreso())?.n, { timeout: 20000, message: 'primera unidad' }).toBe(1);
    const M = (await m.progreso())!.m;
    test.info().annotations.push({ type: 'M', description: String(M) });
    for (let i = 1; i < M - 1; i++) await pulsar(page, masDe(m, 0));
    await pulsar(page, agregarDe(m, 1));
    await pulsar(page, masDe(m, 1));
    await expect.poll(async () => (await cantidadDe(m, 0)) + (await cantidadDe(m, 1)), { timeout: 20000, message: `N=${M + 1}` }).toBe(M + 1);

    // Paso 3 — nuevo tramo: 1 de M segmentos.
    await expect.poll(async () => (await m.progreso())?.n, { timeout: 20000, message: `contador 1 / ${M}` }).toBe(1);
    await expect.poll(() => llenos(m), { timeout: 10000, message: '1 segmento lleno' }).toBe(1);
    await capturarEvidencia(page, cp, 3, `N=${M + 1}: nuevo tramo con 1 de ${M}`);

    // Pasos 4 y 5 — "−" en B: N = M, promo completa.
    await pulsar(page, menosDe(m, 1));
    await expect.poll(() => llenos(m), { timeout: 20000, message: `barra completa (${M} segmentos)` }).toBe(M);
    await capturarEvidencia(page, cp, 5, `N=${M}: promo completada`);

    // Pasos 6 y 7 — "−" en A: N = M-1.
    await pulsar(page, menosDe(m, 0));
    const aviso = toast(page).filter({ hasText: /agrega 1 y ahorra m[áa]s/i }).first();
    await expect(aviso, 'toast "Agrega 1 y ahorra más"').toBeVisible({ timeout: 15000 });
    await expect.poll(async () => (await m.progreso())?.n, { timeout: 20000, message: `contador ${M - 1} / ${M}` }).toBe(M - 1);
    await expect.poll(() => llenos(m), { timeout: 10000, message: `${M - 1} segmentos llenos` }).toBe(M - 1);
    await expect(m.contador, `el contador dice "${M - 1} / ${M} productos"`).toContainText(new RegExp(`${M - 1}\\s*/\\s*${M}\\s*productos`, 'i'));
    await capturarEvidencia(page, cp, 7, `N=${M - 1}: ${M - 1} de ${M} y toast`);
    await capturarEvidencia(page, cp);
  } finally {
    await m.cerrarConX().catch(() => {});
    await (await new CarroPage(page).goto()).vaciar().catch(() => {});
  }
}

for (const [vp, sufijo, L] of [
  [DESKTOP, 'Desktop', 'D'],
  [{ ...MOBILE, hasTouch: true }, 'Mobile', 'M'],
] as const) {
  test.describe(`B2C-74 — Combina la promo (corrida 2026-12-14, ${sufijo})`, () => {
    test.use(vp);
    test(`TC-74-${L}-031 · Apertura de 'Combina la Promo' desde la PDP y desde un carrusel (${sufijo})`, async ({ page, testData }) => {
      await casoAperturaPdpYCarrusel(page, testData, `TC-74-${L}-031`);
    });
    test(`TC-74-${L}-032 · Disminuir unidades después de completar una promo recurrente (${sufijo})`, async ({ page, testData }) => {
      await casoDisminuirRecurrente(page, testData, `TC-74-${L}-032`);
    });
  });
}
