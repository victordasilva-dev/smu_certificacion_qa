import { Locator, Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { exigir } from './support/precondicion';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { DESKTOP, MOBILE } from './support/viewports';
import { HomePage } from './pages/HomePage';
import { ModuloBomba } from './pages/ModuloBomba';
import { PDPPage } from './pages/PDPPage';
import { PLPCategoriaPage } from './pages/PLPCategoriaPage';

/**
 * B2C-78 — Módulo Bomba (variantes T5 logo lateral y T6 imagen inmersiva) del Home/Landing.
 *
 * En DEV el componente está publicado en el Home (`hp-bomba-hw`, typeId `ux_assets.bombaModule`)
 * **solo en la variante T5**, con esta configuración, que gobierna qué casos son observables:
 *
 * - `carouselControls: false`: el carrusel no trae flechas, solo barra de desplazamiento. Por eso
 *   D-003 (cuyo paso 2 es clicar los controles) queda `Bloqueado` y D-001 se aprueba con nota.
 * - `seeAllLabel` vacío: no hay enlace "Ver todos" (D-004 `Bloqueado`).
 * - Modo Colección con `frutas-y-verduras`, que en DEV tiene 6 productos: no hay una categoría
 *   con más productos que el máximo (12), así que D-017 no es observable.
 * - Los casos cuyo paso 1 es configurar Page Designer (T6, sin logo, sin fondo, sin fecha fin,
 *   variante inválida, categoría vacía o sin definir, modo OOB) quedan `Bloqueado`: el ambiente
 *   no ofrece esos estados.
 *
 * Aquí están los 8 TC observables.
 */

async function abrirModulo(page: Page) {
  const home = new HomePage(page);
  await home.goto();
  await home.recorrerCompleto();
  const modulo = new ModuloBomba(page);
  const root = await modulo.enfocar();
  return { home, modulo, root };
}

test.describe('B2C-78 — Módulo Bomba', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C78-D-001 · Presentacion T5 en Desktop: logo, bomba badge y carrusel (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C78-D-001';
      test.setTimeout(240000);

      // Paso 1 — la página con el componente en su variante T5.
      const { home, modulo, root } = await abrirModulo(page);
      const cfg = await modulo.config();
      expect(cfg?.presentation, 'la instancia publicada es la variante T5 (logo)').toMatch(/t5/i);
      await home.capturarEvidencia(cp, 1, 'modulo bomba T5 en el Home', { elemento: root });

      // Paso 2 — fondo, logo arriba a la izquierda, badge arriba a la derecha, carrusel de 4-5.
      const geo = await modulo.geometria();
      expect(geo.fondo, 'el bloque tiene color de fondo').not.toBe('rgba(0, 0, 0, 0)');
      expect(geo.logo, 'el componente muestra el logo').not.toBeNull();
      expect(geo.cuenta, 'el componente muestra el bomba badge (cuenta regresiva)').not.toBeNull();
      expect(
        geo.logo!.x,
        `el logo está a la izquierda (x=${geo.logo!.x}) y el badge a la derecha (x=${geo.cuenta!.x})`,
      ).toBeLessThan(geo.cuenta!.x);
      expect(geo.logo!.y, 'el logo está en la parte superior del componente').toBeLessThan(80);
      expect(geo.cuenta!.y, 'el badge está en la parte superior del componente').toBeLessThan(80);
      await expect(await modulo.cuentaRegresiva(), 'el badge muestra la cuenta regresiva').toHaveText(
        /\d+\s*d[ií]as?\s*:\s*\d+\s*horas?\s*:\s*\d+\s*minutos?\s*:\s*\d+\s*segundos?/i,
      );
      const visibles = await modulo.slidesVisibles();
      expect(visibles, `el carrusel muestra 4-5 ítems (son ${visibles})`).toBeGreaterThanOrEqual(4);
      expect(visibles, `el carrusel muestra 4-5 ítems (son ${visibles})`).toBeLessThanOrEqual(5);
      // Los controles los decide la configuración: en DEV vienen desactivados.
      const controles = await (await modulo.controles()).count();
      expect(
        controles > 0,
        `los controles se muestran según la configuración (carouselControls=${cfg?.carouselControls})`,
      ).toBe(Boolean(cfg?.carouselControls));
      await home.capturarEvidencia(cp, 2, 'logo, badge y carrusel', { elemento: root });

      // Paso 3 — el logo redirige a su enlace.
      const enlace = await modulo.enlaceDelLogo();
      const destino = await enlace.getAttribute('href');
      expect(destino, 'el logo tiene enlace configurado').toBeTruthy();
      await enlace.click();
      await page.waitForURL((u) => u.pathname !== '/', { timeout: 30000 });
      await page.waitForTimeout(2500);
      expect(new URL(page.url()).pathname, `el logo lleva a ${destino}`).toBe(destino);
      await home.capturarEvidencia(cp, 3, 'destino del logo');

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C78-D-005 · Clic en la shelf de un producto redirige a su PDP (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C78-D-005';
      test.setTimeout(240000);

      const { home, modulo, root } = await abrirModulo(page);
      await home.capturarEvidencia(cp, 1, 'carrusel del modulo bomba', { elemento: root });

      // Paso 2 — clic en la imagen de una tarjeta (el autoplay se detiene para poder clicar).
      await modulo.detenerAutoplay();
      const i = await modulo.indiceDeTarjetaVisible();
      const tarjeta = await modulo.tarjeta(i);
      await (await modulo.slide(i)).locator('a:has(img)').first().click();
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(3000);
      await home.capturarEvidencia(cp, 2, `PDP tras pulsar "${tarjeta.nombre}"`);

      // Paso 3 — la PDP del producto elegido, con su contenido.
      expect(new URL(page.url()).pathname, 'el clic lleva a la PDP del producto').toBe(tarjeta.href);
      const pdp = new PDPPage(page);
      await expect(pdp.core, 'la PDP carga la ficha del producto').toBeVisible({ timeout: 30000 });
      await home.capturarEvidencia(cp, 3, 'PDP del producto cargada');

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C78-D-006 · Agregar producto con stock al carro desde el Modulo Bomba actualiza el indicador (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C78-D-006';
      test.setTimeout(240000);

      const { home, modulo, root } = await abrirModulo(page);
      await modulo.detenerAutoplay();
      const antes = (await home.header.conteoAnunciadoCarrito()) ?? 0;
      await home.capturarEvidencia(cp, 1, `carro con ${antes} productos`);

      // Paso 2 — "Agregar" en una tarjeta con stock (las que tienen el botón lo tienen).
      const i = await modulo.indiceDeTarjetaVisible();
      const slide = await modulo.slide(i);
      const tarjeta = await modulo.tarjeta(i);
      const agregar = slide.getByRole('button', { name: /^agregar$/i });
      await expect(agregar, `"${tarjeta.nombre}" tiene stock (botón Agregar)`).toBeVisible();
      await agregar.click();

      // Paso 3 — el indicador del carro sube.
      await expect
        .poll(async () => (await home.header.conteoAnunciadoCarrito()) ?? 0, {
          message: 'el indicador del carro se actualiza con la nueva cantidad',
          timeout: 20000,
        })
        .toBe(antes + 1);
      await expect(slide, 'la tarjeta pasa al stepper de cantidad').toContainText(/1/);
      await home.capturarEvidencia(cp, 3, `"${tarjeta.nombre}" agregado`, { elemento: root });
      await home.capturarEvidencia(cp, 3, 'indicador del carro actualizado', {
        elemento: home.header.miniCarrito.first(),
      });

      await home.capturarEvidencia(cp);
    });

    test("TC-B2C78-D-012 · Error en la carga de una imagen (logo, fondo o badge) muestra estado 'imagen no disponible' (Desktop)", async ({
      page,
      browser,
    }) => {
      const cp = 'TC-B2C78-D-012';
      test.setTimeout(240000);

      // Paso 1 — identificar la imagen del logo. Se lee la configuración en un contexto aparte:
      // si la imagen entra en la caché de la página del caso, la recarga la sirve de ahí y la
      // petición bloqueada nunca sale (mismo efecto que en B2C-77).
      const ctxPrevio = await browser.newContext(DESKTOP);
      const previa = await ctxPrevio.newPage();
      await new HomePage(previa).goto();
      const cfg = await new ModuloBomba(previa).config();
      await ctxPrevio.close();
      const archivo = (cfg?.logoImage?.url ?? '').split('?')[0].split('/').pop() ?? '';
      expect(archivo, 'se identificó el archivo del logo').not.toBe('');
      let cortadas = 0;
      await page.route(
        (u) => u.href.includes(archivo),
        (r) => {
          cortadas += 1;
          return r.abort();
        },
      );

      // Paso 2 — el Home con el logo caído.
      const { home, modulo, root } = await abrirModulo(page);
      await home.capturarEvidencia(cp, 2, 'modulo bomba con el logo caido', { elemento: root });
      expect(cortadas, `se cortó la petición de ${archivo}`).toBeGreaterThan(0);

      // Paso 3 — el logo muestra "imagen no disponible" y el resto sigue normal.
      const logo = await modulo.estadoDelLogo();
      expect(logo.cargada, 'el logo no cargó, que es la condición del caso').toBe(false);
      expect(
        logo.texto,
        `el lugar del logo muestra un estado de imagen no disponible; se observó: "${logo.texto}" (alto ${logo.alto}px, img=${logo.hayImg})`,
      ).toMatch(/imagen no disponible/i);
      await expect(await modulo.cuentaRegresiva(), 'el badge sigue visible').toBeVisible();
      expect(await modulo.slidesVisibles(), 'el carrusel sigue mostrando productos').toBeGreaterThan(0);
      await home.capturarEvidencia(cp, 3, 'estado del componente con el logo caido', { elemento: root });

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C78-D-013 · Estructura comun: fondo a todo el ancho de pantalla y padding alineado al Header (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C78-D-013';
      test.setTimeout(240000);

      const { home, modulo } = await abrirModulo(page);
      await home.capturarEvidencia(cp, 1, 'modulo bomba en el Home');

      // Paso 2 — el fondo de borde a borde.
      const geo = await modulo.geometria();
      expect(geo.fondo, 'el bloque tiene color de fondo').not.toBe('rgba(0, 0, 0, 0)');
      expect(geo.componente.x, 'el fondo arranca en el borde izquierdo').toBe(0);
      expect(
        geo.componente.ancho,
        `el fondo abarca el ancho de la pantalla (${geo.componente.ancho} de ${geo.viewport})`,
      ).toBe(geo.viewport);
      await home.capturarEvidencia(cp, 2, 'fondo de borde a borde');

      // Paso 3 — logo, badge y carrusel con el padding lateral del Header.
      expect(geo.headerX, 'se midió dónde arranca el contenido del Header').toBeGreaterThan(0);
      expect(geo.logo!.x, `el logo arranca donde el Header (${geo.headerX}px)`).toBe(geo.headerX);
      expect(geo.carruselX, `el carrusel arranca donde el Header (${geo.headerX}px)`).toBe(geo.headerX);
      expect(
        geo.cuenta!.derecha,
        `el badge termina con el mismo margen derecho (${geo.viewport - geo.headerX}px)`,
      ).toBe(geo.viewport - geo.headerX);
      await home.capturarEvidencia(cp, 3, 'contenido alineado con el Header', {
        elemento: await modulo.root(),
      });

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C78-D-015 · Atributo opcional faltante se omite sin afectar el resto del componente (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C78-D-015';
      test.setTimeout(240000);

      // Paso 1 — la instancia de DEV ya trae atributos opcionales sin definir: el alt del logo
      // (no hay campo de alt configurado) y la etiqueta "Ver todos" (`seeAllLabel` vacío).
      const { home, modulo, root } = await abrirModulo(page);
      const cfg = await modulo.config();
      const altConfigurado = Object.keys(cfg ?? {}).filter((k) => /alt/i.test(k) && cfg![k]);
      expect(altConfigurado, 'la instancia no tiene alt de logo configurado').toEqual([]);
      expect(cfg?.seeAllLabel ?? '', 'la instancia no tiene etiqueta "Ver todos"').toBe('');
      await home.capturarEvidencia(cp, 2, 'modulo bomba con opcionales sin definir', { elemento: root });

      // Paso 3 — el componente se renderiza completo.
      const logo = await modulo.estadoDelLogo();
      expect(logo.cargada, 'el logo se muestra').toBe(true);
      await expect(await modulo.cuentaRegresiva(), 'el badge se muestra').toBeVisible();
      expect(await modulo.slidesVisibles(), 'el carrusel muestra productos').toBeGreaterThan(0);

      // Paso 4 — solo se omite lo asociado al opcional: no hay enlace "Ver todos" y el logo cae
      // a un alt genérico, sin afectar al resto.
      await expect(
        root.locator('a, button').filter({ hasText: /ver todos?|mostrar todo/i }),
        'sin etiqueta configurada no se muestra el enlace "Ver todos"',
      ).toHaveCount(0);
      const alt = await (await modulo.logo()).getAttribute('alt');
      await home.capturarEvidencia(cp, 4, `logo con alt "${alt}" y sin enlace Ver todos`, { elemento: root });

      await home.capturarEvidencia(cp);
    });
  });

  test.describe('Desktop 1440x900 — re-corrida 2026-10-09', () => {
    test.use(DESKTOP);

    test('TC-B2C78-D-017 · El carrusel en modo Coleccion no muestra mas productos que el maximo configurado (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C78-D-017';
      test.setTimeout(240000);

      // Paso 1 — la instancia publicada: modo Colección, su categoría y su máximo. La fila no la
      // configura: se certifica sobre la que ya está publicada en el Home de DEV.
      const { home, modulo, root } = await abrirModulo(page);
      const cfg = await modulo.config();
      expect(cfg?.populationMode, 'el componente está en modo Colección').toBe('collection');
      const maximo = Number(cfg?.maxProducts);
      const categoria = String(cfg?.category ?? '');
      expect(maximo, 'máximo configurado').toBeGreaterThan(0);

      // Precondición — la categoría tiene más productos que el máximo.
      const plp = new PLPCategoriaPage(page, `category/${categoria}`);
      await plp.goto();
      const enCategoria = await plp.productosDeclarados();
      await plp.capturarEvidencia(cp, 1, `categoría ${categoria} con ${enCategoria} productos`);
      expect(enCategoria ?? 0, `la categoría ${categoria} tiene más productos que el máximo (${maximo})`).toBeGreaterThan(maximo);

      // Pasos 2 y 3 — el Home en Desktop y los productos del carrusel, recorrido entero.
      await home.goto();
      await home.recorrerCompleto();
      await modulo.enfocar();
      await modulo.detenerAutoplay();
      const total = await (await modulo.slides()).count();
      const skus = new Set<string>();
      for (let i = 0; i < total; i++) skus.add((await modulo.tarjeta(i)).sku);
      test.info().annotations.push({ type: 'conteo', description: `máximo ${maximo} · categoría ${categoria}: ${enCategoria} · carrusel: ${skus.size} productos (${total} slides)` });
      await home.capturarEvidencia(cp, 3, `carrusel con ${skus.size} productos (máximo ${maximo})`, { elemento: root });

      // Esperado — como máximo la cantidad configurada.
      expect(skus.size, `productos distintos en el carrusel (máximo ${maximo})`).toBeLessThanOrEqual(maximo);
      expect(skus.size, 'con una categoría más grande, el carrusel llega al máximo').toBe(maximo);
      await home.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C78-M-001 · Presentacion T5 en Mobile: carrusel con 2 items (Mobile)', async ({ page }) => {
      const cp = 'TC-B2C78-M-001';
      test.setTimeout(240000);

      const { home, modulo, root } = await abrirModulo(page);
      await home.capturarEvidencia(cp, 1, 'modulo bomba en el Home Mobile');

      const geo = await modulo.geometria();
      expect(geo.logo, 'el componente muestra el logo').not.toBeNull();
      expect(geo.cuenta, 'el componente muestra el bomba badge').not.toBeNull();
      await expect(await modulo.cuentaRegresiva(), 'el badge muestra la cuenta regresiva').toHaveText(
        /\d+\s*d[ií]as?\s*:.*segundos?/i,
      );
      const visibles = await modulo.slidesVisibles();
      expect(visibles, `el carrusel muestra 2 ítems por slide (son ${visibles})`).toBe(2);
      await home.capturarEvidencia(cp, 2, 'logo, badge y carrusel de 2 items', { elemento: root });

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C78-M-003 · Deslizamiento tactil del carrusel en Mobile (Mobile)', async ({ page }) => {
      const cp = 'TC-B2C78-M-003';
      test.setTimeout(240000);

      const { home, modulo, root } = await abrirModulo(page);
      // El autoplay se detiene para que el avance medido sea el del gesto y no el automático.
      await modulo.detenerAutoplay();
      const antes = await modulo.estadoDelCarrusel();
      const primera = await modulo.tarjeta(await modulo.indiceDeTarjetaVisible());
      await home.capturarEvidencia(cp, 1, 'carrusel antes de deslizar', { elemento: root });

      // Con 6 tarjetas y 2 visibles, el autoplay puede haber dejado el carrusel al final: en ese
      // caso el gesto va hacia atrás, que es el único sentido con recorrido.
      const alFinal = await modulo.estaAlFinal();
      await modulo.arrastrar(alFinal);
      const despues = await modulo.estadoDelCarrusel();
      const ahora = await modulo.tarjeta(await modulo.indiceDeTarjetaVisible());
      await home.capturarEvidencia(cp, 2, 'carrusel tras deslizar', { elemento: root });

      expect(
        despues.indiceActivo,
        `el carrusel se desplaza al deslizar ${alFinal ? 'hacia atrás' : 'hacia adelante'} (índice ${antes.indiceActivo} → ${despues.indiceActivo})`,
      ).not.toBe(antes.indiceActivo);
      expect(ahora.nombre, 'el deslizamiento muestra otros productos').not.toBe(primera.nombre);

      await home.capturarEvidencia(cp);
    });
  });
});

// ====================================================================== Corrida 2026-11-30
// Los estados de Page Designer que DEV no ofrece (T6, controles, "Ver todos", sin logo, sin fondo,
// sin fecha fin, variante inválida, colección vacía o sin categoría, modo OOB sin tiles) se
// SIMULAN, con ok del analista: al entrar al Home navegando dentro del sitio, el storefront pide
// la configuración de la página (`shopper-experience .../pages/home-page`) y la respuesta se
// modifica en el navegador antes de pintarse, como la dejaría Page Designer. El componente lee
// exactamente esos campos (bgImageDesktop/Mobile, seeAllLabel/Url, carouselControls, populationMode,
// category, logoImage, endDate, presentation).

type Componente = { id: string; typeId: string; data: Record<string, unknown>; regions?: { id: string; components: unknown[] }[] };

/** Abre el Home con la configuración del Módulo Bomba modificada por `ajustar`. */
async function abrirConConfig(page: Page, ajustar: (c: Componente, imagenGrande: string | undefined) => void) {
  let id: string | undefined;
  await page.route(/shopper-experience\/v1\/organizations\/[^/]+\/pages\/home-page/, async (route) => {
    const r = await route.fetch();
    const j = await r.json();
    let imagenGrande: string | undefined;
    const imagenes = (n: unknown): void => {
      if (!n || typeof n !== 'object') return;
      const o = n as Record<string, any>;
      if (o._type === 'Image' && o.url && (o.metaData?.width ?? 0) >= 1200 && !imagenGrande) imagenGrande = o.url;
      Object.values(o).forEach(imagenes);
    };
    imagenes(j);
    const buscar = (n: unknown): void => {
      if (!n || typeof n !== 'object') return;
      const o = n as Record<string, any>;
      if (o.typeId === 'ux_assets.bombaModule' && !id) {
        id = o.id;
        ajustar(o as Componente, imagenGrande);
      }
      Object.values(o).forEach(buscar);
    };
    buscar(j);
    await route.fulfill({ response: r, json: j });
  });
  const home = new HomePage(page);
  await page.goto('/category/carnes');
  await home.cookies.aceptarSiAparece();
  await home.header.logo.first().click();
  await expect(page, 'navegación al Home dentro del sitio').toHaveURL((u) => u.pathname === '/', { timeout: 30000 });
  await page.waitForTimeout(4000);
  await home.recorrerCompleto();
  expect(id, 'la configuración del Módulo Bomba se interceptó y modificó').toBeTruthy();
  const root = page.locator(`div.component[id="${id}"]`);
  return { home, root, id: id! };
}

/** El componente no se pinta: sin contenido visible, y el resto del Home sí. */
async function esperarNoRenderizado(page: Page, home: HomePage, root: Locator, cp: string) {
  await page.waitForTimeout(3000);
  const contenido = await root.evaluateAll((l) =>
    l.map((e) => ({ texto: (e as HTMLElement).innerText.trim().length, alto: Math.round(e.getBoundingClientRect().height), swiper: !!e.querySelector('.swiper') })),
  );
  test.info().annotations.push({ type: 'componente', description: JSON.stringify(contenido) });
  const pintado = contenido.some((c) => c.texto > 0 || c.swiper || c.alto > 10);
  await home.capturarEvidencia(cp, 3, pintado ? 'el componente se pinta' : 'el Home sin el Modulo Bomba');
  expect(pintado, 'el componente no se renderiza en la página').toBe(false);
  expect(await page.locator('.swiper a[href$=".html"]').count(), 'el resto del Home se muestra').toBeGreaterThan(0);
}

/** Abre el Home con la configuración modificada y comprueba que el Módulo Bomba no se pinta. */
async function casoNoSeRenderiza(page: Page, cp: string, etiqueta: string, ajustar: (c: Componente) => void) {
  test.setTimeout(240000);
  const { home, root } = await abrirConConfig(page, ajustar);
  test.info().annotations.push({ type: 'simulado', description: etiqueta });
  await home.capturarEvidencia(cp, 2, `Home con el Modulo Bomba ${etiqueta}`);
  await esperarNoRenderizado(page, home, root, cp);
}

/** Configuración T6: imagen de fondo inmersiva (la misma para desktop y mobile), con controles. */
const comoT6 = (c: Componente, img: string | undefined) => {
  c.data.presentation = 't6_bg_image';
  c.data.bgImageDesktop = { _type: 'Image', url: img };
  c.data.bgImageMobile = { _type: 'Image', url: img };
  c.data.carouselControls = true;
};

test.describe('B2C-78 — Módulo Bomba (corrida 2026-11-30)', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C78-D-002 · Presentacion T6 en Desktop: imagen de fondo inmersiva con badge y carrusel superpuestos (Desktop)', async ({ page }) => {
      const cp = 'TC-B2C78-D-002';
      test.setTimeout(240000);
      const { home, root } = await abrirConConfig(page, (c, img) => comoT6(c, img));
      await root.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2500);
      await home.capturarEvidencia(cp, 2, 'Modulo Bomba en T6', { elemento: root });
      const g = await root.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const fondo = el.querySelector('picture img') as HTMLImageElement | null;
        const f = fondo?.getBoundingClientRect();
        const badge = [...el.querySelectorAll('div')].filter((d) => /d[ií]as?[\s\S]*segundos?/i.test((d as HTMLElement).innerText)).pop()?.getBoundingClientRect();
        const sw = el.querySelector('.swiper')!.getBoundingClientRect();
        const visibles = [...el.querySelectorAll('.swiper-slide')].filter((s) => { const b = s.getBoundingClientRect(); return b.width > 0 && b.left >= -2 && b.right <= window.innerWidth + 2; }).length;
        return { comp: [r.x, r.y, r.width, r.height].map(Math.round), fondo: f ? [f.x, f.y, f.width, f.height].map(Math.round) : null, cargada: !!fondo && fondo.naturalWidth > 0, badge: badge ? [badge.x, badge.y, badge.right, badge.bottom].map(Math.round) : null, swiper: [sw.x, sw.y, sw.right, sw.bottom].map(Math.round), visibles, logo: !!el.querySelector('img[alt="Logo"]') };
      });
      test.info().annotations.push({ type: 't6', description: JSON.stringify(g) });
      expect(g.fondo, 'hay imagen de fondo').not.toBeNull();
      expect(g.cargada, 'la imagen de fondo carga').toBe(true);
      expect(Math.abs(g.fondo![2] - g.comp[2]) <= 2 && Math.abs(g.fondo![3] - g.comp[3]) <= 2, `la imagen de fondo ocupa todo el componente (${g.fondo} vs ${g.comp})`).toBe(true);
      expect(g.badge, 'el bomba badge se muestra').not.toBeNull();
      expect(g.badge![2], 'el badge queda a la derecha').toBeGreaterThan(g.comp[0] + g.comp[2] * 0.6);
      expect(g.badge![1], 'el badge queda arriba, sobre el carrusel').toBeLessThan(g.swiper[1]);
      expect(g.swiper[1] >= g.comp[1] && g.swiper[3] <= g.comp[1] + g.comp[3], 'el carrusel va sobre la imagen').toBe(true);
      expect(g.visibles, 'el carrusel muestra 4-5 items').toBeGreaterThanOrEqual(4);
      expect(g.visibles).toBeLessThanOrEqual(5);
      await expect(root.locator('.swiper-button-prev, .swiper-button-next, button[aria-label*="prev" i], button[aria-label*="next" i], button[aria-label*="anterior" i], button[aria-label*="siguiente" i]').first(), 'controles de navegación').toBeVisible();
      await home.capturarEvidencia(cp);
    });

    test('TC-B2C78-D-003 · Navegacion por el carrusel con controles y autoplay en Desktop (Desktop)', async ({ page }) => {
      const cp = 'TC-B2C78-D-003';
      test.setTimeout(240000);
      const { home, root } = await abrirConConfig(page, (c) => { c.data.carouselControls = true; });
      await root.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2000);
      const sw = root.locator('.swiper').first();
      const indice = () => sw.evaluate((e: any) => e.swiper?.realIndex ?? e.swiper?.activeIndex ?? -1);
      await home.capturarEvidencia(cp, 1, 'carrusel con controles', { elemento: root });
      // Paso 2 — controles: se detiene el autoplay para aislar el efecto del clic.
      await sw.evaluate((e: any) => e.swiper?.autoplay?.stop());
      const siguiente = root.locator('.swiper-button-next, button[aria-label*="next" i], button[aria-label*="siguiente" i]').first();
      await expect(siguiente, 'el carrusel muestra controles').toBeVisible();
      const antes = await indice();
      await siguiente.click();
      await page.waitForTimeout(1200);
      const tras = await indice();
      await home.capturarEvidencia(cp, 2, `tras clic en siguiente (${antes} -> ${tras})`, { elemento: root });
      expect(tras, 'el carrusel avanza con el control').not.toBe(antes);
      // Paso 3 — autoplay cada 3 s sin interacción.
      await sw.evaluate((e: any) => e.swiper?.autoplay?.start());
      await page.mouse.move(5, 5);
      const a = await indice();
      await page.waitForTimeout(3800);
      const b = await indice();
      await home.capturarEvidencia(cp, 3, `autoplay (${a} -> ${b})`, { elemento: root });
      test.info().annotations.push({ type: 'carrusel', description: `clic ${antes}->${tras}; autoplay ${a}->${b}` });
      expect(b, 'el carrusel avanza solo en ~3 s').not.toBe(a);
    });

    test('TC-B2C78-D-004 · Clic en Ver todos redirige al destino configurado (Desktop)', async ({ page }) => {
      await casoVerTodos(page, 'TC-B2C78-D-004');
    });

    test('TC-B2C78-D-007 · Componente no se renderiza si falta el logo en la variante T5 (Desktop)', async ({ page }) => {
      await casoNoSeRenderiza(page, 'TC-B2C78-D-007', 'en T5 sin logo', (c) => { c.data.presentation = 't5_logo'; delete c.data.logoImage; });
    });

    test('TC-B2C78-D-008 · Componente no se renderiza si falta la imagen de fondo en la variante T6 (Desktop)', async ({ page }) => {
      await casoNoSeRenderiza(page, 'TC-B2C78-D-008', 'en T6 sin imagen de fondo', (c) => { c.data.presentation = 't6_bg_image'; delete c.data.bgImageDesktop; delete c.data.bgImageMobile; });
    });

    test('TC-B2C78-D-009 · Componente no se renderiza si falta el bomba badge (fecha fin) (Desktop)', async ({ page }) => {
      await casoNoSeRenderiza(page, 'TC-B2C78-D-009', 'sin fecha fin del badge', (c) => { delete c.data.endDate; });
    });

    test('TC-B2C78-D-010 · Variante de presentacion invalida aplica T5 (Logo Lateral) como fallback (Desktop)', async ({ page }) => {
      const cp = 'TC-B2C78-D-010';
      test.setTimeout(240000);
      const { home, root } = await abrirConConfig(page, (c) => { c.data.presentation = 't9_invalida'; });
      await root.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2500);
      await home.capturarEvidencia(cp, 2, 'Modulo Bomba con variante invalida', { elemento: root });
      const r = await root.evaluate((el) => ({ logo: !!el.querySelector('img[alt="Logo"], img[alt]:not([alt=""])'), fondo: !!el.querySelector('picture'), swiper: !!el.querySelector('.swiper'), badge: /segundos?/i.test((el as HTMLElement).innerText) }));
      test.info().annotations.push({ type: 'fallback', description: JSON.stringify(r) });
      expect(r.swiper, 'el componente se renderiza').toBe(true);
      expect(r.logo, 'se pinta como T5: con logo lateral').toBe(true);
      expect(r.fondo, 'sin imagen de fondo de T6').toBe(false);
      expect(r.badge, 'con el bomba badge').toBe(true);
      await home.capturarEvidencia(cp, 3, 'se renderiza como T5 (logo lateral)', { elemento: root });
    });

    test('TC-B2C78-D-011 · Componente no se renderiza si la categoria en modo Coleccion no tiene productos disponibles (Desktop)', async ({ page, testData }) => {
      const categoria = token(testData, 'CATEGORY_SIN_PRODUCTOS');
      exigir(categoria, 'la fila no declara {CATEGORY_SIN_PRODUCTOS}');
      await casoNoSeRenderiza(page, 'TC-B2C78-D-011', `en modo Coleccion con ${categoria} (sin productos)`, (c) => { c.data.populationMode = 'collection'; c.data.category = categoria; });
    });

    test('TC-B2C78-D-014 · Componente no se renderiza si el campo Categoria (Modo Coleccion) no esta configurado (Desktop)', async ({ page }) => {
      await casoNoSeRenderiza(page, 'TC-B2C78-D-014', 'en modo Coleccion sin categoria', (c) => { c.data.populationMode = 'collection'; delete c.data.category; });
    });

    test('TC-B2C78-D-016 · Componente no se renderiza en Modo OOB sin Product Tiles colocados (Desktop)', async ({ page }) => {
      await casoNoSeRenderiza(page, 'TC-B2C78-D-016', 'en modo OOB (manual) sin Product Tiles', (c) => {
        c.data.populationMode = 'manual';
        (c.regions ?? []).forEach((r) => (r.components = []));
      });
    });

    test('TC-B2C78-D-018 · Estructura y dimensiones de la shelf de producto del Modulo Bomba en Desktop (Desktop)', async ({ page }) => {
      await casoShelfBomba(page, 'TC-B2C78-D-018', 240, 420);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C78-M-002 · Presentacion T6 en Mobile: carrusel con 2 items sobre imagen de fondo (Mobile)', async ({ page }) => {
      const cp = 'TC-B2C78-M-002';
      test.setTimeout(240000);
      const { home, root } = await abrirConConfig(page, (c, img) => comoT6(c, img));
      await root.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2500);
      await home.capturarEvidencia(cp, 2, 'Modulo Bomba en T6 (Mobile)', { elemento: root });
      const g = await root.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const fondo = el.querySelector('picture img') as HTMLImageElement | null;
        const f = fondo?.getBoundingClientRect();
        const sw = el.querySelector('.swiper')!.getBoundingClientRect();
        const visibles = [...el.querySelectorAll('.swiper-slide')].filter((s) => { const b = s.getBoundingClientRect(); return b.width > 0 && b.left >= -2 && b.right <= window.innerWidth + 2; }).length;
        return { comp: [r.width, r.height].map(Math.round), fondo: f ? [f.width, f.height].map(Math.round) : null, cargada: !!fondo && fondo.naturalWidth > 0, badge: /segundos?/i.test((el as HTMLElement).innerText), dentro: sw.top >= r.top && sw.bottom <= r.bottom, visibles };
      });
      test.info().annotations.push({ type: 't6', description: JSON.stringify(g) });
      expect(g.fondo, 'hay imagen de fondo').not.toBeNull();
      expect(g.cargada, 'la imagen de fondo carga').toBe(true);
      expect(Math.abs(g.fondo![0] - g.comp[0]) <= 2 && Math.abs(g.fondo![1] - g.comp[1]) <= 2, 'la imagen de fondo ocupa todo el componente').toBe(true);
      expect(g.badge, 'el bomba badge se muestra').toBe(true);
      expect(g.dentro, 'el carrusel va sobre la imagen').toBe(true);
      expect(g.visibles, 'el carrusel muestra 2 items por slide').toBe(2);
      await home.capturarEvidencia(cp);
    });

    test('TC-B2C78-M-004 · Estructura y dimensiones de la shelf de producto del Modulo Bomba en Mobile (Mobile)', async ({ page }) => {
      await casoShelfBomba(page, 'TC-B2C78-M-004', 175, 357);
    });

    test('TC-B2C78-M-005 · Tocar Ver todos redirige al destino configurado (Mobile)', async ({ page }) => {
      await casoVerTodos(page, 'TC-B2C78-M-005');
    });

    test('TC-B2C78-M-006 · Tocar la shelf de un producto redirige a su PDP (Mobile)', async ({ page }) => {
      const cp = 'TC-B2C78-M-006';
      test.setTimeout(240000);
      const { home, modulo, root } = await abrirModulo(page);
      await home.capturarEvidencia(cp, 1, 'carrusel del modulo bomba', { elemento: root });
      await modulo.detenerAutoplay();
      const i = await modulo.indiceDeTarjetaVisible();
      const tarjeta = await modulo.tarjeta(i);
      await (await modulo.slide(i)).locator('a:has(img)').first().click();
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(3000);
      expect(new URL(page.url()).pathname, 'el toque lleva a la PDP del producto').toBe(tarjeta.href);
      await expect(new PDPPage(page).core, 'la PDP carga la ficha del producto').toBeVisible({ timeout: 30000 });
      await home.capturarEvidencia(cp, 3, `PDP de "${tarjeta.nombre}"`);
    });

    test('TC-B2C78-M-007 · Agregar producto con stock al carro desde el Modulo Bomba actualiza el indicador (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C78-M-007';
      test.setTimeout(300000);
      const { home, modulo, root } = await abrirModulo(page);
      await home.cookies.aceptarSiAparece();
      await modulo.detenerAutoplay();
      const antes = (await home.header.conteoAnunciadoCarrito()) ?? 0;
      const i = await modulo.indiceDeTarjetaVisible();
      const tarjeta = await modulo.tarjeta(i);
      const agregar = (await modulo.slide(i)).getByRole('button', { name: /^agregar$/i });
      await expect(agregar, `"${tarjeta.nombre}" tiene stock (botón Agregar)`).toBeVisible();
      await home.capturarEvidencia(cp, 1, `carro con ${antes} productos`, { elemento: root });
      // Paso 2 — Agregar. Sin dirección el sitio pide el método de entrega antes de armar el carro.
      await agregar.click();
      if (await page.getByText(/elige tu m[ée]todo de entrega/i).first().isVisible({ timeout: 8000 }).catch(() => false)) {
        await home.capturarEvidencia(cp, 2, 'el sitio pide el metodo de entrega para armar el carro');
        const direccion = token(testData, 'DIRECCION_DESPACHO_001');
        exigir(direccion, 'la fila no declara {DIRECCION_DESPACHO_001}');
        await new MetodoEntregaModal(page).fijarDireccionComoInvitado(direccion!, /calle uno 23/i);
        test.info().annotations.push({ type: 'direccion', description: 'se ingresó la dirección al pedirla el sitio' });
        await modulo.enfocar();
        await modulo.detenerAutoplay();
        await page.waitForTimeout(2000);
        const slide = root.locator('.swiper-slide').filter({ has: page.locator(`a[href="${tarjeta.href}"]`) }).first();
        await slide.scrollIntoViewIfNeeded().catch(() => {});
        const btn = slide.getByRole('button', { name: /^agregar$/i });
        if ((await home.header.conteoAnunciadoCarrito()) === antes && (await btn.isVisible().catch(() => false))) await btn.click();
      }
      // Paso 3 — el indicador del carro sube.
      await expect.poll(async () => (await home.header.conteoAnunciadoCarrito()) ?? 0, { message: 'el indicador del carro se actualiza', timeout: 20000 }).toBeGreaterThan(antes);
      await home.capturarEvidencia(cp, 3, `"${tarjeta.nombre}" agregado`, { elemento: root });
      await page.evaluate(() => window.scrollTo(0, 0));
      await home.capturarEvidencia(cp, 3, 'indicador del carro actualizado', { elemento: home.header.miniCarrito.first() });
    });
  });
});

async function casoVerTodos(page: Page, cp: string): Promise<void> {
  test.setTimeout(240000);
  const destino = '/category/frutas-y-verduras_frutas';
  const { home, root } = await abrirConConfig(page, (c) => { c.data.seeAllLabel = 'Ver todos'; c.data.seeAllUrl = destino; });
  test.info().annotations.push({ type: 'simulado', description: `seeAllLabel 'Ver todos', seeAllUrl ${destino}` });
  await root.scrollIntoViewIfNeeded();
  const enlace = root.getByRole('link', { name: /^ver todos$/i });
  await expect(enlace, 'el enlace "Ver todos" se muestra').toBeVisible({ timeout: 15000 });
  await enlace.scrollIntoViewIfNeeded();
  await home.capturarEvidencia(cp, 1, 'Modulo Bomba con Ver todos', { elemento: root });
  await enlace.click();
  await expect(page, `redirige a ${destino}`).toHaveURL((u) => u.pathname === destino, { timeout: 30000 });
  await page.waitForTimeout(2000);
  await home.capturarEvidencia(cp, 3, `destino de Ver todos (${destino})`);
}

async function casoShelfBomba(page: Page, cp: string, ancho: number, alto: number): Promise<void> {
  test.setTimeout(240000);
  const { home, modulo, root } = await abrirModulo(page);
  await modulo.detenerAutoplay();
  await home.capturarEvidencia(cp, 1, 'carrusel del modulo bomba', { elemento: root });
  const shelves = await root.locator('.swiper-slide').evaluateAll((l) =>
    l.map((s, i) => {
      const b = s.getBoundingClientRect();
      const t = (s as HTMLElement).innerText;
      const img = s.querySelector('img') as HTMLImageElement | null;
      return { i, w: Math.round(b.width), h: Math.round(b.height), oferta: /(\d+\s*%|antes|lleva|\d+\s*por)/i.test(t) || !!s.querySelector('s, del, [style*="line-through"]'), img: !!img && img.naturalWidth > 0, precio: /\$\s?\d/.test(t), nombre: !!s.querySelector('a[href$=".html"]'), agregar: [...s.querySelectorAll('button')].some((x) => /^\s*agregar\s*$/i.test(x.textContent ?? '')) };
    }),
  );
  test.info().annotations.push({ type: 'shelves', description: JSON.stringify(shelves) });
  const conOferta = shelves.find((s) => s.oferta);
  const sinOferta = shelves.find((s) => !s.oferta);
  exigir(conOferta, 'el carrusel no tiene ningún producto con precio oferta');
  for (const s of [conOferta!, sinOferta].filter(Boolean) as typeof shelves) {
    const slide = root.locator('.swiper-slide').nth(s.i);
    await root.locator('.swiper').first().evaluate((e: any, i) => e.swiper?.slideTo(i, 0), s.i);
    await page.waitForTimeout(600);
    await home.capturarEvidencia(cp, 2, `shelf ${s.oferta ? 'con' : 'sin'} oferta (${s.w}x${s.h})`, { elemento: slide });
    expect(s.img, 'imagen').toBe(true);
    expect(s.nombre, 'nombre con enlace a la PDP').toBe(true);
    expect(s.precio, 'precio').toBe(true);
    expect(s.agregar, 'CTA Agregar al carro').toBe(true);
  }
  const s = shelves[0];
  expect(Math.abs(s.w - ancho), `ancho de la shelf ${s.w} vs ${ancho}`).toBeLessThanOrEqual(6);
  expect(Math.abs(s.h - alto), `alto de la shelf ${s.h} vs ${alto}`).toBeLessThanOrEqual(6);
}
