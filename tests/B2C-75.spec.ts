import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { HomePage } from './pages/HomePage';
import { CarruselProductos } from './pages/CarruselProductos';
import { exigir } from './support/precondicion';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';

/**
 * B2C-75 — Carrusel de productos del Home/Landing (variantes T1, T2 y T3).
 *
 * De los 27 TC de la planilla, aquí están los 13 web ejecutables:
 *
 * - **9 son `-BM-`** (configuración en Page Designer): `Fuera de alcance`.
 * - **5 quedaron bloqueados en la exploración** y no tienen `test()`: T2 no está configurada en
 *   DEV (D-003, M-002), ninguna T1 tiene el título centrado (D-013), y D-010 / D-011 / D-014
 *   piden un estado que solo Page Designer produce (categoría sin productos, imagen rota, máximo
 *   configurado conocido). D-009 declara un SKU sin stock que no está en ningún carrusel.
 *
 * **Cómo se atribuye la variante.** Este componente NO publica `data-variant` (a diferencia del
 * collage de B2C-83), así que se identifica por el id de Page Designer y su disposición:
 *
 * - `hp-pc-frescura` ("Frescura y calidad") — **T1**: banner lateral izquierdo de 480 px y el
 *   carrusel a su derecha con 2 items + parcial; título a la izquierda con "Mostrar todo" en su
 *   misma fila. "Chocolates Milka" y "Especial Bebidas" son otras dos instancias T1.
 * - `hp-pc-masvendidos` ("Los más vendidos") — **T3**: título centrado sobre un carrusel de
 *   5 items, "Mostrar todo" alineado a la derecha.
 *
 * El carrusel es un Swiper con autoplay de 3 s: el POM mide con el carril quieto y detiene el
 * autoplay antes de hacer clic en una shelf.
 */

// Los ids de Page Designer cambiaron (eran hp-pc-frescura / hp-pc-masvendidos y hoy son hashes que
// empiezan con número): los componentes se buscan por su título, que es lo que ve el usuario.
const T1 = 'Frescura y calidad';
const T3 = 'Los más vendidos';
const T1_BANNER = 'Especial Bebidas';
/** Instancia que se configura temporalmente en Page Designer con una categoría sin productos (M-011). */
const COLECCION_VACIA = { titulo: 'Especial Bebidas' };

/** Tolerancia en px para alineaciones (bordes redondeados, sub-píxeles). */
const TOL = 6;

/** Id del componente de carrusel cuyo título es `titulo` (el `indice`-ésimo si hay varios con ese título). */
async function idPorTitulo(page: Page, titulo: string, indice = 0): Promise<string | undefined> {
  return page.evaluate(
    ([t, i]) =>
      [...new Set([...document.querySelectorAll('.swiper')].map((w) => w.closest('div.component[id]')))]
        .concat([...document.querySelectorAll('div.component[id]')].filter((c) => !c.querySelector('div.component[id]')))
        .filter((c, k, a): c is Element => !!c && a.indexOf(c) === k)
        .filter((c) => (c.querySelector('h1, h2, h3, h4') as HTMLElement | null)?.innerText.trim() === t)
        .map((c) => c.id)[i as number],
    [titulo, indice] as const,
  );
}

async function abrirCarrusel(page: Page, titulo: string, indice = 0) {
  const home = new HomePage(page);
  await home.goto();
  await home.cookies.aceptarSiAparece();
  await home.recorrerCompleto();
  const componenteId = await idPorTitulo(page, titulo, indice);
  expect(componenteId, `el Home trae el carrusel "${titulo}"`).toBeTruthy();
  const carrusel = new CarruselProductos(page, componenteId!);
  await expect(carrusel.root, `el Home trae el carrusel "${titulo}"`).toBeVisible();
  await carrusel.enfocar();
  return { home, carrusel };
}

test.describe('B2C-75 — Carrusel de productos', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C75-D-001 · Presentacion T1 en Desktop con titulo a la izquierda: banner lateral + carrusel + enlace Mostrar todo junto al titulo (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C75-D-001';
      test.setTimeout(180000);

      // Pasos 1-2 — el componente T1 (título a la izquierda) en Desktop.
      const { home, carrusel } = await abrirCarrusel(page, T1);
      await home.capturarEvidencia(cp, 2, 'componente T1 en el Home', { elemento: carrusel.root });

      // Paso 3 — disposición del banner y el carrusel.
      const g = await carrusel.geometria();
      expect(g.banner, 'el componente T1 muestra un banner').not.toBeNull();
      expect(g.banner!.derecha, 'el banner queda a la izquierda del carrusel').toBeLessThanOrEqual(g.carrusel.x);
      expect(g.banner!.x, 'el banner arranca en la zona lateral izquierda').toBeLessThan(g.viewport / 4);
      expect(g.itemsCompletos, 'el carrusel muestra 2 items completos').toBe(2);
      expect(g.itemsVisibles - g.itemsCompletos, '... más uno parcial').toBeGreaterThanOrEqual(1);
      await home.capturarEvidencia(cp, 3, 'banner a la izquierda y carrusel con 2 items + parcial', {
        elemento: carrusel.root,
      });

      // Paso 4 — "Mostrar todo" a la derecha del título, en su misma fila; etiqueta sobre el banner.
      expect(g.titulo, 'el componente tiene título').not.toBeNull();
      expect(g.mostrarTodo, 'el componente muestra el enlace Mostrar todo').not.toBeNull();
      expect(g.titulo!.x, 'el título está a la izquierda (alineado con el carrusel)').toBeLessThanOrEqual(
        g.carrusel.x + TOL,
      );
      expect(g.mostrarTodo!.x, 'Mostrar todo está a la derecha del título').toBeGreaterThan(g.titulo!.derecha);
      expect(
        g.mostrarTodo!.y < g.titulo!.abajo && g.mostrarTodo!.abajo > g.titulo!.y,
        `Mostrar todo comparte fila con el título (título y=${g.titulo!.y}-${g.titulo!.abajo}, enlace y=${g.mostrarTodo!.y}-${g.mostrarTodo!.abajo})`,
      ).toBe(true);
      const etiquetas = await carrusel.etiquetasDelBanner();
      for (const e of etiquetas) {
        expect(e.dentroDelBanner, `la etiqueta "${e.texto}" se pinta sobre el banner`).toBe(true);
      }
      await home.capturarEvidencia(cp, 4, `Mostrar todo junto al título; etiqueta ${etiquetas.map((e) => e.texto).join(', ') || '(no configurada)'}`, {
        elemento: carrusel.root,
      });
    });

    test('TC-B2C75-D-002 · Clic en el banner de la variante T1 navega al enlace configurado (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C75-D-002';
      test.setTimeout(180000);

      const { home, carrusel } = await abrirCarrusel(page, T1);
      const href = await carrusel.banner.getAttribute('href');
      expect(href, 'el banner declara un enlace').toBeTruthy();
      await home.capturarEvidencia(cp, 1, 'banner de la variante T1', { elemento: carrusel.root });

      // Paso 2 — clic en el banner.
      await carrusel.clicBanner();

      // Paso 3 — la navegación llega al enlace configurado.
      const destino = new URL(href!, page.url()).pathname;
      await expect(page, `el clic lleva a ${destino}`).toHaveURL((u) => u.pathname === destino, { timeout: 30000 });
      await page.waitForTimeout(1500);
      await home.capturarEvidencia(cp, 3, `página de destino del banner (${destino})`);
    });

    test('TC-B2C75-D-004 · Presentacion T3 en Desktop: titulo centrado y carrusel con 5 items (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C75-D-004';
      test.setTimeout(180000);

      const { home, carrusel } = await abrirCarrusel(page, T3);
      await home.capturarEvidencia(cp, 1, 'componente T3 en el Home', { elemento: carrusel.root });

      // Paso 2 — título, fondo y carrusel.
      const g = await carrusel.geometria();
      const centroTitulo = g.titulo!.x + g.titulo!.ancho / 2;
      const centroCarrusel = g.carrusel.x + g.carrusel.ancho / 2;
      expect(
        Math.abs(centroTitulo - centroCarrusel),
        `el título está centrado (centro ${centroTitulo} vs ${centroCarrusel})`,
      ).toBeLessThanOrEqual(TOL * 2);
      expect(g.fondo, 'el bloque pinta un color de fondo').not.toBeNull();
      expect(g.carrusel.y, 'el carrusel está debajo del título').toBeGreaterThanOrEqual(g.titulo!.abajo);
      expect(g.itemsVisibles, 'el carrusel muestra 5 items').toBe(5);
      await home.capturarEvidencia(cp, 2, `título centrado, fondo ${g.fondo?.color}, 5 items`, {
        elemento: carrusel.root,
      });

      // Paso 3 — "Mostrar todo" alineado a la derecha.
      expect(g.mostrarTodo, 'el componente muestra Mostrar todo').not.toBeNull();
      expect(
        Math.abs(g.mostrarTodo!.derecha - g.carrusel.derecha),
        `Mostrar todo está alineado al borde derecho (${g.mostrarTodo!.derecha} vs ${g.carrusel.derecha})`,
      ).toBeLessThanOrEqual(TOL);
      await home.capturarEvidencia(cp, 3, 'Mostrar todo alineado a la derecha', { elemento: carrusel.root });
    });

    test('TC-B2C75-D-005 · Navegacion por el carrusel con controles y autoplay en Desktop (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C75-D-005';
      test.setTimeout(180000);

      const { home, carrusel } = await abrirCarrusel(page, T1);
      await carrusel.esperarQuieto();
      await home.capturarEvidencia(cp, 1, 'carrusel antes de navegar', { elemento: carrusel.root });

      // Paso 2 — clic en el control Siguiente.
      const antes = await carrusel.desplazamiento();
      await carrusel.clicSiguiente();
      await carrusel.esperarQuieto();
      const trasClic = await carrusel.desplazamiento();
      expect(trasClic, `el carrusel avanza con el control (${antes} → ${trasClic})`).not.toBe(antes);
      await home.capturarEvidencia(cp, 2, 'carrusel tras clic en Siguiente', { elemento: carrusel.root });

      // Paso 3 — sin interactuar, el carrusel se desplaza solo cada 3 s.
      await page.mouse.move(5, 5);
      const quieto = await carrusel.desplazamiento();
      const t0 = Date.now();
      await expect
        .poll(() => carrusel.desplazamiento(), { timeout: 5000, intervals: [200] })
        .not.toBe(quieto);
      const segundos = (Date.now() - t0) / 1000;
      expect(segundos, `el autoplay avanza en ~3 s (${segundos.toFixed(1)} s)`).toBeLessThanOrEqual(4);
      await carrusel.esperarQuieto();
      await home.capturarEvidencia(cp, 3, `avance automático sin interacción (${segundos.toFixed(1)} s)`, {
        elemento: carrusel.root,
      });
    });

    test('TC-B2C75-D-006 · Clic en Mostrar todo redirige al destino configurado (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C75-D-006';
      test.setTimeout(180000);
      const categoria = new URL(token(testData, 'CATEGORY_N1_URL')!).pathname;

      const { home, carrusel } = await abrirCarrusel(page, T3);
      const href = await carrusel.mostrarTodo.getAttribute('href');
      await home.capturarEvidencia(cp, 1, `carrusel con Mostrar todo (${href})`, { elemento: carrusel.root });

      // Paso 2 — clic en Mostrar todo.
      await carrusel.clicMostrarTodo();

      // Paso 3 — redirige al destino configurado.
      const destino = new URL(href!, page.url()).pathname;
      expect(destino, 'el enlace apunta a la categoría declarada en el TC').toBe(categoria);
      await expect(page, `redirige a ${destino}`).toHaveURL((u) => u.pathname === destino, { timeout: 30000 });
      await page.waitForTimeout(1500);
      await home.capturarEvidencia(cp, 3, `PLP de destino (${destino})`);
    });

    test('TC-B2C75-D-007 · Clic en la shelf de un producto redirige a su PDP (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C75-D-007';
      test.setTimeout(180000);
      const sku = token(testData, 'SKU_VALID_001')!;

      const { home, carrusel } = await abrirCarrusel(page, T3);
      const shelf = await carrusel.traerShelf(sku);
      await home.capturarEvidencia(cp, 1, `shelf del producto ${sku} en el carrusel`, { elemento: carrusel.root });
      await expect(shelf).toBeVisible();

      // Paso 2 — clic en el nombre del producto.
      await carrusel.clicProducto(sku);

      // Paso 3 — la PDP del producto seleccionado.
      await expect(page, `redirige a la PDP del SKU ${sku}`).toHaveURL(new RegExp(`${sku}\\.html`), {
        timeout: 30000,
      });
      await page.waitForTimeout(1500);
      await home.capturarEvidencia(cp, 3, 'PDP del producto seleccionado');
    });

    test('TC-B2C75-D-008 · Agregar producto con stock al carro desde el carrusel actualiza el indicador (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C75-D-008';
      test.setTimeout(180000);
      const sku = token(testData, 'SKU_VALID_001')!;

      const { home, carrusel } = await abrirCarrusel(page, T3);
      const antes = (await home.header.conteoAnunciadoCarrito()) ?? 0;
      await carrusel.traerShelf(sku);
      await home.capturarEvidencia(cp, 1, `carrusel con el producto ${sku}; carro en ${antes}`, {
        elemento: carrusel.root,
      });

      // Paso 2 — Agregar desde la shelf.
      await carrusel.clicAgregar(sku);

      // Paso 3 — el indicador del carro se actualiza.
      await expect
        .poll(async () => (await home.header.conteoAnunciadoCarrito()) ?? 0, { timeout: 20000 })
        .toBeGreaterThan(antes);
      const despues = await home.header.conteoAnunciadoCarrito();
      await home.capturarEvidencia(cp, 2, 'shelf tras Agregar', { elemento: carrusel.shelfDe(sku) });
      await home.capturarEvidencia(cp, 3, `indicador del carro en ${despues}`, { elemento: home.header.root });
    });

    test('TC-B2C75-D-012 · Estructura comun del componente: fondo a todo el ancho de pantalla y padding alineado al Header (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C75-D-012';
      test.setTimeout(180000);

      const { home, carrusel } = await abrirCarrusel(page, T1);
      await home.capturarEvidencia(cp, 1, 'componente en el Home', { elemento: carrusel.root });

      // Paso 2 — el bloque va de borde a borde.
      const g = await carrusel.geometria();
      expect(g.componente.x, 'el componente arranca en el borde izquierdo').toBe(0);
      expect(g.componente.ancho, `el componente ocupa todo el ancho (${g.componente.ancho}/${g.viewport})`).toBe(
        g.viewport,
      );

      // Paso 3 — el contenido se alinea con el padding lateral del Header.
      const logo = await home.header.logo.first().boundingBox();
      const carro = await home.header.miniCarrito.first().boundingBox();
      const izq = Math.round(logo!.x);
      const der = Math.round(carro!.x + carro!.width);
      const contenidoIzq = g.banner?.x ?? g.carrusel.x;
      const contenidoDer = Math.max(g.carrusel.derecha, g.mostrarTodo?.derecha ?? 0);
      expect(Math.abs(contenidoIzq - izq), `borde izquierdo: contenido ${contenidoIzq} vs Header ${izq}`).toBeLessThanOrEqual(TOL);
      expect(Math.abs(contenidoDer - der), `borde derecho: contenido ${contenidoDer} vs Header ${der}`).toBeLessThanOrEqual(TOL);
      await page.evaluate(() => window.scrollTo(0, 0));
      await home.capturarEvidencia(cp, 3, `Header con padding ${izq}px / ${g.viewport - der}px`, {
        elemento: home.header.root,
      });
      await carrusel.enfocar();
      await home.capturarEvidencia(cp, 3, `contenido del componente de x=${contenidoIzq} a x=${contenidoDer}`);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C75-M-001 · Presentacion T1 en Mobile: banner arriba + carrusel debajo (Mobile)', async ({ page }) => {
      const cp = 'TC-B2C75-M-001';
      test.setTimeout(180000);

      const { home, carrusel } = await abrirCarrusel(page, T1);
      await home.capturarEvidencia(cp, 1, 'componente T1 en Mobile', { elemento: carrusel.root });

      // Paso 2 — banner arriba, carrusel debajo con 2 items.
      const g = await carrusel.geometria();
      expect(g.banner, 'el componente T1 muestra un banner').not.toBeNull();
      expect(g.banner!.abajo, 'el banner queda arriba del carrusel').toBeLessThanOrEqual(g.carrusel.y);
      expect(g.itemsVisibles, 'el carrusel muestra 2 items por slide').toBe(2);
      await home.capturarEvidencia(cp, 2, 'banner arriba y carrusel con 2 items debajo', { elemento: carrusel.root });
    });

    test('TC-B2C75-M-003 · Presentacion T3 en Mobile: carrusel con 2 items (Mobile)', async ({ page }) => {
      const cp = 'TC-B2C75-M-003';
      test.setTimeout(180000);

      const { home, carrusel } = await abrirCarrusel(page, T3);
      await home.capturarEvidencia(cp, 1, 'componente T3 en Mobile', { elemento: carrusel.root });

      // Paso 2 — título centrado y carrusel debajo con 2 items.
      const g = await carrusel.geometria();
      const centroTitulo = g.titulo!.x + g.titulo!.ancho / 2;
      const centroCarrusel = g.carrusel.x + g.carrusel.ancho / 2;
      expect(
        Math.abs(centroTitulo - centroCarrusel),
        `el título está centrado (centro ${centroTitulo} vs ${centroCarrusel})`,
      ).toBeLessThanOrEqual(TOL * 2);
      expect(g.carrusel.y, 'el carrusel está debajo del título').toBeGreaterThanOrEqual(g.titulo!.abajo);
      expect(g.itemsVisibles, 'el carrusel muestra 2 items por slide').toBe(2);
      await home.capturarEvidencia(cp, 2, 'título centrado y 2 items', { elemento: carrusel.root });

      // Paso 3 — "Mostrar todo" presente y alineado a la derecha.
      expect(g.mostrarTodo, 'el componente muestra Mostrar todo').not.toBeNull();
      expect(
        Math.abs(g.mostrarTodo!.derecha - g.carrusel.derecha),
        `Mostrar todo está alineado a la derecha (${g.mostrarTodo!.derecha} vs ${g.carrusel.derecha})`,
      ).toBeLessThanOrEqual(TOL);
      await home.capturarEvidencia(cp, 3, 'Mostrar todo alineado a la derecha', { elemento: carrusel.root });
    });

    test('TC-B2C75-M-004 · Deslizamiento tactil del carrusel en Mobile (Mobile)', async ({ page }) => {
      const cp = 'TC-B2C75-M-004';
      test.setTimeout(180000);

      const { home, carrusel } = await abrirCarrusel(page, T3);
      await carrusel.detenerAutoplay();
      const antes = await carrusel.desplazamiento();
      await home.capturarEvidencia(cp, 1, 'carrusel antes de deslizar', { elemento: carrusel.root });

      // Paso 2 — deslizar horizontalmente sobre el carrusel.
      await carrusel.deslizar();
      await carrusel.esperarQuieto();
      const despues = await carrusel.desplazamiento();
      expect(despues, `el carrusel se desplaza al deslizar (${antes} → ${despues})`).toBeLessThan(antes);
      await home.capturarEvidencia(cp, 2, 'carrusel tras deslizar: muestra otros productos', {
        elemento: carrusel.root,
      });
    });
  });
});

// ====================================================================== Corrida 2026-11-30
// Casos agregados el 25-11 por la revisión: D-015 y las equivalencias Mobile M-005..M-012.

/** Mide la primera shelf del carrusel y verifica los elementos de la shelf. */
async function casoShelfDesignSystem(page: Page, cp: string, ancho: number, alto: number): Promise<void> {
  test.setTimeout(180000);
  // "Especial Bebidas" no tiene ninguna shelf con promo: el carrusel iguala la altura de todas sus
  // shelves a la más alta, así que es el único que mide la shelf base sin espacio de etiquetas.
  const { home, carrusel } = await abrirCarrusel(page, T1_BANNER);
  await carrusel.detenerAutoplay();
  const shelf = carrusel.shelves.first();
  await home.capturarEvidencia(cp, 1, `carrusel "${T1_BANNER}"`, { elemento: carrusel.root });

  // Paso 2 — elementos de la shelf.
  const img = shelf.locator('img').locator('visible=true').first();
  await expect(img, 'imagen del producto').toBeVisible();
  expect(await img.evaluate((i: HTMLImageElement) => i.naturalWidth), 'la imagen carga').toBeGreaterThan(0);
  await expect(shelf.getByText(/\$\s?\d/).first(), 'precio').toBeVisible();
  await expect(shelf.locator('a[href$=".html"]').last(), 'nombre del producto con enlace a su PDP').toBeVisible();
  await expect(shelf.getByRole('button', { name: /^agregar$/i }), 'botón Agregar').toBeVisible();

  // Paso 3 — dimensiones de la shelf y del resto de los carruseles del Home (constancia).
  const caja = (await shelf.boundingBox())!;
  const todas = await page.evaluate(() =>
    [...new Set([...document.querySelectorAll('.swiper')].filter((w) => w.querySelector('a[href$=".html"]')).map((w) => w.closest('div.component[id]')))]
      .map((c) => {
        const s = c!.querySelector('.swiper-slide')!.getBoundingClientRect();
        return `${(c!.querySelector('h1,h2,h3,h4') as HTMLElement | null)?.innerText.trim().slice(0, 24)}: ${Math.round(s.width)}x${Math.round(s.height)}`;
      })
      .join(' · '),
  );
  test.info().annotations.push({ type: 'shelf', description: `${T1_BANNER}: ${Math.round(caja.width)}x${Math.round(caja.height)} (esperado ${ancho}x${alto}) · ${todas}` });
  await home.capturarEvidencia(cp, 3, `shelf de ${Math.round(caja.width)}x${Math.round(caja.height)} px (esperado ${ancho}x${alto})`, { elemento: shelf });
  expect(Math.abs(caja.width - ancho), `ancho de la shelf ${Math.round(caja.width)} vs ${ancho}`).toBeLessThanOrEqual(TOL);
  expect(Math.abs(caja.height - alto), `alto de la shelf ${Math.round(caja.height)} vs ${alto}`).toBeLessThanOrEqual(TOL);
}

test.describe('B2C-75 — Carrusel de productos (corrida 2026-11-30)', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C75-D-015 · Validacion visual de la shelf de productos del carrusel segun el Design System (Desktop)', async ({ page }) => {
      await casoShelfDesignSystem(page, 'TC-B2C75-D-015', 240, 420);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C75-M-005 · Validacion visual de la shelf de productos del carrusel segun el Design System (Mobile)', async ({ page }) => {
      await casoShelfDesignSystem(page, 'TC-B2C75-M-005', 175, 357);
    });

    test('TC-B2C75-M-006 · Tocar el banner de la variante T1 navega al enlace configurado (Mobile)', async ({ page }) => {
      const cp = 'TC-B2C75-M-006';
      test.setTimeout(180000);
      const { home, carrusel } = await abrirCarrusel(page, T1_BANNER);
      const href = await carrusel.banner.getAttribute('href');
      expect(href, 'el banner declara un enlace').toBeTruthy();
      await carrusel.banner.scrollIntoViewIfNeeded();
      await home.capturarEvidencia(cp, 1, `banner de la variante T1 (${href})`, { elemento: carrusel.root });

      // Paso 2 — tocar el banner.
      await carrusel.banner.click();
      await page.waitForLoadState('domcontentloaded');

      // Paso 3 — la navegación llega al enlace configurado.
      const destino = new URL(href!, page.url()).pathname;
      await expect(page, `el toque lleva a ${destino}`).toHaveURL((u) => u.pathname === destino, { timeout: 30000 });
      await page.waitForTimeout(1500);
      await home.capturarEvidencia(cp, 3, `página de destino del banner (${destino})`);
    });

    test('TC-B2C75-M-007 · Tocar Mostrar todo redirige al destino configurado (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C75-M-007';
      test.setTimeout(180000);
      const categoria = new URL(token(testData, 'CATEGORY_N1_URL')!).pathname;
      const { home, carrusel } = await abrirCarrusel(page, T3);
      const href = await carrusel.mostrarTodo.getAttribute('href');
      await home.capturarEvidencia(cp, 1, `carrusel con Mostrar todo (${href})`, { elemento: carrusel.root });

      // Paso 2 — tocar Mostrar todo.
      await carrusel.mostrarTodo.click();
      await page.waitForLoadState('domcontentloaded');

      // Paso 3 — redirige al destino configurado.
      const destino = new URL(href!, page.url()).pathname;
      expect(destino, 'el enlace apunta a la categoría declarada en el TC').toBe(categoria);
      await expect(page, `redirige a ${destino}`).toHaveURL((u) => u.pathname === destino, { timeout: 30000 });
      await page.waitForTimeout(1500);
      await home.capturarEvidencia(cp, 3, `PLP de destino (${destino})`);
    });

    test('TC-B2C75-M-008 · Tocar la shelf de un producto redirige a su PDP (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C75-M-008';
      test.setTimeout(180000);
      const sku = token(testData, 'SKU_CARRUSEL_HOME')!;
      const { home, carrusel } = await abrirCarrusel(page, T3);
      const shelf = await carrusel.traerShelf(sku);
      await expect(shelf).toBeVisible();
      await home.capturarEvidencia(cp, 1, `shelf del producto ${sku} en el carrusel`, { elemento: carrusel.root });

      // Paso 2 — tocar el nombre del producto.
      await shelf.locator(`a[href*="${sku}"]`).last().click();
      await page.waitForLoadState('domcontentloaded');

      // Paso 3 — la PDP del producto seleccionado.
      await expect(page, `redirige a la PDP del SKU ${sku}`).toHaveURL(new RegExp(`${sku}\\.html`), { timeout: 30000 });
      await page.waitForTimeout(1500);
      await home.capturarEvidencia(cp, 3, 'PDP del producto seleccionado');
    });

    test('TC-B2C75-M-009 · Agregar producto con stock al carro desde el carrusel actualiza el indicador (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C75-M-009';
      test.setTimeout(180000);
      const sku = token(testData, 'SKU_CARRUSEL_HOME')!;
      const { home, carrusel } = await abrirCarrusel(page, T3);
      const antes = (await home.header.conteoAnunciadoCarrito()) ?? 0;
      const shelf = await carrusel.traerShelf(sku);
      await home.capturarEvidencia(cp, 1, `carrusel con el producto ${sku}; carro en ${antes}`, { elemento: carrusel.root });

      // Paso 2 — tocar Agregar en la shelf. Sin dirección, el sitio pide el método de entrega antes de
      // armar el carro: se ingresa la dirección declarada y, si hace falta, se vuelve a tocar Agregar.
      const agregar = shelf.getByRole('button', { name: /^agregar$/i });
      await agregar.click();
      const modal = new MetodoEntregaModal(page);
      if (await page.getByText(/elige tu m[ée]todo de entrega/i).first().isVisible({ timeout: 8000 }).catch(() => false)) {
        await home.capturarEvidencia(cp, 2, 'el sitio pide el método de entrega para armar el carro');
        const direccion = token(testData, 'DIRECCION_DESPACHO_001');
        exigir(direccion, 'la fila no declara {DIRECCION_DESPACHO_001}');
        await modal.fijarDireccionComoInvitado(direccion!, /calle uno 23/i);
        test.info().annotations.push({ type: 'direccion', description: 'se ingresó la dirección al pedirla el sitio' });
        await carrusel.enfocar();
        const deNuevo = await carrusel.traerShelf(sku);
        const btn = deNuevo.getByRole('button', { name: /^agregar$/i });
        await page.waitForTimeout(2000);
        if ((await home.header.conteoAnunciadoCarrito()) === antes && (await btn.isVisible().catch(() => false))) await btn.click();
      }

      // Paso 3 — el indicador del carro se actualiza.
      await expect.poll(async () => (await home.header.conteoAnunciadoCarrito()) ?? 0, { timeout: 20000 }).toBeGreaterThan(antes);
      const despues = await home.header.conteoAnunciadoCarrito();
      await home.capturarEvidencia(cp, 2, 'shelf tras Agregar', { elemento: carrusel.shelfDe(sku) });
      await page.evaluate(() => window.scrollTo(0, 0));
      await home.capturarEvidencia(cp, 3, `indicador del carro en ${despues}`, { elemento: home.header.root });
    });

    test('TC-B2C75-M-010 · Producto sin stock en el carrusel muestra Pronto disponible y boton Ver similares (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C75-M-010';
      test.setTimeout(180000);
      const sku = token(testData, 'SKU_SIN_STOCK_CARRUSEL');
      exigir(sku, 'la fila no declara {SKU_SIN_STOCK_CARRUSEL}');
      // Precondición: la dirección declarada despacha desde una tienda sin stock del SKU declarado.
      const direccion = token(testData, 'DIRECCION_DESPACHO_003');
      exigir(direccion, 'la fila no declara {DIRECCION_DESPACHO_003}');
      const inicio = await new HomePage(page).goto();
      await inicio.cookies.aceptarSiAparece();
      await inicio.header.storeLocator.click();
      await (await new MetodoEntregaModal(page).esperarAbierto()).fijarDireccionComoInvitado(direccion!, /(?<!\d)14833(?!\d)/);
      const { home, carrusel } = await abrirCarrusel(page, T3);
      const indice = await carrusel.shelves.evaluateAll((s, k) => s.findIndex((x) => !!x.querySelector(`a[href*="${k}"]`)), sku!);
      exigir(indice >= 0, `{SKU_SIN_STOCK_CARRUSEL} ${sku} no está en el carrusel "${T3}"`);
      const shelf = await carrusel.traerShelf(sku!);
      await home.capturarEvidencia(cp, 2, `shelf del producto sin stock ${sku}`, { elemento: carrusel.root });

      // Paso 3 — etiqueta y botones.
      await expect(shelf.getByText(/pronto disponible/i), 'etiqueta "Pronto disponible"').toBeVisible({ timeout: 15000 });
      await expect(shelf.getByRole('button', { name: /^agregar$/i }), 'sin botón Agregar').toHaveCount(0);
      await expect(shelf.getByRole('button', { name: /ver similares/i }).or(shelf.getByRole('link', { name: /ver similares/i })), 'botón Ver similares').toBeVisible();
      await home.capturarEvidencia(cp, 3, 'Pronto disponible y Ver similares', { elemento: shelf });
    });

    test('TC-B2C75-M-011 · Categoria en modo Coleccion sin productos disponibles: shelves en blanco, resto del layout normal (Mobile)', async ({ page }) => {
      const cp = 'TC-B2C75-M-011';
      test.setTimeout(180000);
      const errores: string[] = [];
      page.on('pageerror', (e) => errores.push(e.message));
      const home = new HomePage(page);
      await home.goto();
      await home.cookies.aceptarSiAparece();
      await home.recorrerCompleto();
      // El storefront pinta "Especial Bebidas" más de una vez: se toma la instancia sin productos.
      let id: string | undefined;
      for (let i = 0; i < 4 && !id; i++) {
        const candidato = await idPorTitulo(page, COLECCION_VACIA.titulo, i);
        if (!candidato) break;
        if ((await page.locator(`div.component[id="${candidato}"] a[href$=".html"]`).count()) === 0) id = candidato;
      }
      exigir(id, `no se encuentra el carrusel "${COLECCION_VACIA.titulo}" configurado con la categoría sin productos`);
      const carrusel = new CarruselProductos(page, id!);
      await carrusel.enfocar();
      await home.capturarEvidencia(cp, 2, 'componente con la colección sin productos', { elemento: carrusel.root });

      // Paso 3 — sin productos; título, texto y banner normales; la página no se rompe.
      await expect(carrusel.root.locator('a[href$=".html"]'), 'el carrusel no muestra productos').toHaveCount(0);
      await expect(carrusel.titulo, 'el título se muestra').toBeVisible();
      const banner = carrusel.root.locator('img:not(.swiper *)').first();
      if (await banner.count()) {
        await expect(banner, 'el banner se muestra').toBeVisible();
        expect(await banner.evaluate((i: HTMLImageElement) => i.naturalWidth), 'la imagen del banner carga').toBeGreaterThan(0);
      }
      await expect(page.getByText(/algo sali[oó] mal|error inesperado/i), 'sin pantalla de error').toHaveCount(0);
      expect(errores, 'sin errores de JavaScript en la página').toEqual([]);
      const otros = await page.locator('.swiper a[href$=".html"]').count();
      expect(otros, 'el resto de los carruseles del Home siguen mostrando productos').toBeGreaterThan(0);
      await home.capturarEvidencia(cp, 3, 'resto del Home con normalidad');
    });

    test('TC-B2C75-M-012 · Error en la carga de una imagen (banner o producto): estado imagen no disponible (Mobile)', async ({ page }) => {
      const cp = 'TC-B2C75-M-012';
      test.setTimeout(180000);
      // Estado del ambiente: el banner de "Frescura y calidad" tiene la imagen rota.
      const { home, carrusel } = await abrirCarrusel(page, T1);
      const aviso = carrusel.root.getByText(/imagen no disponible/i).first();
      exigir(await aviso.count(), `ningún elemento de "${T1}" tiene la imagen rota`);
      await aviso.scrollIntoViewIfNeeded();
      await home.capturarEvidencia(cp, 2, 'componente con el banner sin imagen', { elemento: carrusel.root });

      // Paso 3 — estado "imagen no disponible" y el resto normal.
      await expect(aviso, 'el elemento con imagen rota muestra "Imagen no disponible"').toBeVisible();
      await expect(carrusel.titulo, 'el título se muestra').toBeVisible();
      const imgs = carrusel.shelves.locator('img').locator('visible=true');
      expect(await imgs.count(), 'las shelves muestran sus imágenes').toBeGreaterThan(0);
      const rotas = await imgs.evaluateAll((l) => l.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth === 0).length);
      expect(rotas, 'las imágenes de los productos cargan').toBe(0);
      await expect(carrusel.shelves.first().getByRole('button', { name: /^agregar$/i }), 'las shelves conservan Agregar').toBeVisible();
      await home.capturarEvidencia(cp, 3, 'resto del componente con normalidad', { elemento: carrusel.root });
    });
  });
});
