import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { exigir } from './support/precondicion';
import type { LoadedTestData } from './support/testData';
import { HomePage } from './pages/HomePage';
import { SliderBannersTitulo } from './pages/SliderBannersTitulo';
import { CarruselBanners } from './pages/CarruselBanners';
import { PaginaPageDesigner, CarruselPD } from './pages/PaginaPageDesigner';

/**
 * B2C-82 — Slider de Banners con Título (variante **T7**).
 *
 * Están aquí los 5 TC web ejecutables de la planilla. De los 13 que trae:
 *
 * - **3 son `-BM-`** (configuración desde Page Designer): `Fuera de alcance`.
 * - **5 quedaron `Bloqueado`**, por dos motivos que conviene no mezclar:
 *   - **El slider no desborda en Desktop**: los 4 items configurados caben enteros en el carril de
 *     1280 px, los dos controles se renderizan *deshabilitados* y el Swiper reporta
 *     `isBeginning && isEnd`. D-002 y D-004 piden explícitamente "más items de los que caben en un
 *     slide", así que no tienen precondición que observar.
 *   - **El resto pide un estado que solo Page Designer produce**: D-005 (menos de 2 items),
 *     D-006 (un item sin imagen, título o enlace) y D-007 (componente *sin* pretítulo — aquí el
 *     pretítulo está configurado, y su ausencia no se puede provocar desde el storefront).
 *
 * En este ambiente la única instancia de T7 es el bloque **"Cada día, una ocasión"** del Home, con
 * 4 items (Asaíto, Picoteo, Orgánico, Colaciones), enlace "Mostrar todo" a `/search?q=ofertas` y
 * sin autoplay.
 *
 * Tres cosas que gobiernan las aserciones:
 *
 * - **T7 se reconoce por el título por item**: sus slides llevan imagen *y* un párrafo de texto
 *   propio dentro del mismo `<a>`. El Home monta ocho Swipers y sus clases son hashes de Emotion,
 *   así que ese rasgo es el único filtro estable; los carruseles de producto se descartan antes,
 *   por traer botón "Agregar".
 * - **"Entero" y "asoma" son preguntas distintas**: los casos de presentación piden "N items
 *   visibles **+ parcial**", que es exactamente la diferencia entre las dos.
 * - **Cuántos items caben es una propiedad del carril, no de cuántos haya configurados**: se mide
 *   el ancho del item contra el ancho del carril, así que la conclusión no depende de que el
 *   ambiente tenga 4 items o 10.
 */

/**
 * Por qué estos casos no se ejecutan.
 *
 * La suite se corrió el 2026-09-14 contra el bloque "Cada día, una ocasión" creyéndolo T7, y ese
 * bloque es la **variante T4 del Carrusel de Banners** (HU B2C-79): se identifica en Page Designer
 * como `tb-banner-t4-hp`, y los criterios medibles de T4 —4 a 5 banners en Desktop, 1 + parcial en
 * Mobile— son exactamente lo que muestra, mientras T7 pide 5-6 y 2 + parcial.
 *
 * La variante T7 no está configurada en este ambiente, así que los casos quedan `Bloqueado`. Se
 * dejan *skipped* y no borrados porque el día que T7 se publique el trabajo es revisar a qué
 * componente apunta `SliderBannersTitulo.localizar()` —su filtro actual encuentra justamente el
 * bloque T4— y no reescribir los casos. Mientras tanto no pueden correr: pasarían contra el
 * componente equivocado y volverían a producir el mismo falso veredicto, que ya costó dos bugs
 * descartados (B2C-781 y B2C-782).
 */
const T7_NO_CONFIGURADA =
  'La variante T7 no está configurada en este ambiente: el bloque contra el que corría este caso ' +
  'es la variante T4 del Carrusel de Banners (HU B2C-79). El caso queda Bloqueado hasta que T7 se ' +
  'publique en el Home.';

async function abrirSlider(page: Page) {
  const home = new HomePage(page);
  await home.goto();
  await home.recorrerCompleto();
  const slider = new SliderBannersTitulo(page);
  const cuantos = await slider.localizar();
  expect(cuantos, 'el Home trae el slider de banners con título (variante T7)').toBeGreaterThan(0);
  await slider.enfocar();
  return { home, slider };
}

test.describe('B2C-82 — Slider de Banners con Título (T7)', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C82-D-003 · Clic en la imagen o el titulo de un banner redirige a la URL configurada (Desktop)', async ({
      page,
    }) => {
      test.skip(true, T7_NO_CONFIGURADA);
      const cp = 'TC-B2C82-D-003';
      test.setTimeout(240000);

      // Paso 1 — el componente en pantalla.
      const { home, slider } = await abrirSlider(page);
      await home.capturarEvidencia(cp, 1, 'slider con sus banners', { elemento: slider.contenedor });

      // Paso 2 — pulsar el título de un item visible. Se elige el título y no la imagen porque el
      // caso admite los dos y el título es el elemento que solo T7 tiene: si el enlace estuviera
      // puesto únicamente sobre la imagen, esta comprobación lo detectaría.
      const i = await slider.indiceDeItemVisible();
      const item = (await slider.items())[i];
      const destino = item.href;
      expect(destino, `el banner "${item.titulo}" tiene URL configurada`).toBeTruthy();
      await home.capturarEvidencia(cp, 2, `banner a pulsar: ${item.titulo}`, {
        elemento: slider.slides.nth(i),
      });

      await slider.tituloDe(i).click();
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(2000);

      // Paso 3 — el destino es el que el banner declara, no el que sugiere su nombre.
      const url = new URL(page.url());
      expect(
        url.pathname + url.search,
        `el clic en "${item.titulo}" lleva a su URL configurada (${destino})`,
      ).toBe(destino);
      await home.capturarEvidencia(cp, 3, 'destino cargado');

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C82-D-008 · Error en la carga de imagen de un banner muestra imagen no disponible (Desktop)', async ({
      page,
    }) => {
      test.skip(true, T7_NO_CONFIGURADA);
      const cp = 'TC-B2C82-D-008';
      test.setTimeout(240000);

      // Paso 1 — producir el error de carga en un solo banner. En este ambiente ninguna imagen
      // está rota, así que se corta su petición: por identificador de archivo y no por URL exacta,
      // porque el <img> lleva srcset con varios anchos y basta con que cargue una variante.
      const preludio = await abrirSlider(page);
      const iObjetivo = await preludio.slider.indiceDeItemVisible();
      const urlImagen = await preludio.slider.urlDeImagen(iObjetivo);
      const afectadoNombre = (await preludio.slider.items())[iObjetivo].titulo;
      const archivo = (urlImagen.split('?')[0].split('/').pop() ?? '').replace(/\.[a-z]+$/i, '');
      expect(archivo, 'se pudo identificar el archivo de imagen a bloquear').not.toBe('');

      let peticionesCortadas = 0;
      await page.route(
        (url) => url.href.includes(archivo),
        (ruta) => {
          peticionesCortadas += 1;
          return ruta.abort();
        },
      );

      // Paso 2 — recargar con la imagen caída. Hay que pedir revalidación: tras la primera carga
      // la imagen queda en caché y una recarga normal la sirve de ahí sin emitir petición, con lo
      // que la ruta que la bloquea nunca se dispara.
      await page.setExtraHTTPHeaders({ 'Cache-Control': 'no-cache', Pragma: 'no-cache' });
      await page.reload({ waitUntil: 'domcontentloaded' });
      const home = new HomePage(page);
      await home.recorrerCompleto();
      const slider = new SliderBannersTitulo(page);
      await slider.localizar();
      await slider.enfocar();
      await home.capturarEvidencia(cp, 2, 'slider con la imagen caida', {
        elemento: slider.contenedor,
      });

      expect(
        peticionesCortadas,
        `se cortó la petición de la imagen de "${afectadoNombre}"`,
      ).toBeGreaterThan(0);

      // Paso 3 — el banner afectado. Se mira **por posición**: cuando la imagen falla el
      // componente puede reemplazar la tarjeta entera por su estado de error, y con ella
      // desaparecen el alt y el título por los que se la habría buscado.
      //
      // Y hay que **esperar** a ese estado en vez de medirlo de una sola pasada: el reemplazo lo
      // hace el componente al recibir el error de la imagen, no el navegador al pintar, así que
      // una medición inmediata tras la recarga alcanza a leer la tarjeta todavía con su título
      // original y da un falso negativo intermitente.
      await expect(
        slider.slides.nth(iObjetivo),
        'el banner afectado muestra el estado de imagen no disponible',
      ).toContainText(/imagen no disponible/i, { timeout: 20000 });

      const hueco = await slider.estadoDeImagenDe(iObjetivo);
      await home.capturarEvidencia(cp, 3, 'banner sin imagen disponible', {
        elemento: slider.slides.nth(iObjetivo),
      });
      expect(
        hueco.alto,
        `el banner conserva su espacio (${hueco.alto}px) en vez de colapsar`,
      ).toBeGreaterThan(0);

      // El resto del slider sigue mostrándose y funcionando con normalidad.
      const items = await slider.items();
      const resto = items.filter((_, i) => i !== iObjetivo);
      expect(
        resto.every((b) => b.imagenCargada),
        'el resto de los banners conserva su imagen',
      ).toBe(true);

      await home.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C82-M-002 · Deslizamiento tactil del slider en Mobile (Mobile)', async ({
      page,
    }) => {
      test.skip(true, T7_NO_CONFIGURADA);
      const cp = 'TC-B2C82-M-002';
      test.setTimeout(240000);

      // Paso 1 — el componente en pantalla, con más items de los que caben (precondición del caso).
      const { home, slider } = await abrirSlider(page);
      const antes = await slider.capacidad();
      expect(
        antes.desbordable,
        `el slider tiene más contenido (${antes.anchoContenido}px) del que cabe en el carril ` +
          `(${antes.anchoCarril}px), que es la precondición del caso`,
      ).toBe(true);
      const visiblesAntes = (await slider.items())
        .filter((i) => i.asoma)
        .map((i) => i.titulo)
        .join(' | ');
      await home.capturarEvidencia(cp, 1, 'slider antes de deslizar', {
        elemento: slider.contenedor,
      });

      // Paso 2 — deslizar horizontalmente sobre el slider. El gesto se ejecuta con input real de
      // puntero, que el navegador procesa por la misma vía que un arrastre táctil.
      await slider.arrastrar();
      await home.capturarEvidencia(cp, 2, 'slider despues de deslizar', {
        elemento: slider.contenedor,
      });

      const despues = await slider.capacidad();
      const visiblesDespues = (await slider.items())
        .filter((i) => i.asoma)
        .map((i) => i.titulo)
        .join(' | ');

      expect(
        despues.translate,
        `el slider se desplazó horizontalmente (de ${antes.translate} a ${despues.translate})`,
      ).not.toBe(antes.translate);
      expect(
        visiblesDespues,
        `tras deslizar se ven items distintos (antes: ${visiblesAntes}; después: ${visiblesDespues})`,
      ).not.toBe(visiblesAntes);

      await home.capturarEvidencia(cp);
    });
  });
});

/**
 * T7 en la página de prueba de Page Designer (`{URL_CARRUSEL_QA}`): el Home de DEV no tiene la
 * variante, así que QA la arma en `qa-bomba-v3` con el estado que pide cada caso. El caso elige el
 * Carrusel Banner por su configuración publicada (#mobify-data) y corta con
 * PRECONDICION_NO_DISPONIBLE si la página no lo tiene.
 */
async function abrirT7EnPaginaPD(
  page: Page,
  testData: LoadedTestData,
  criterio: (c: CarruselPD) => boolean,
  queFalta: string,
) {
  const url = token(testData, 'URL_CARRUSEL_QA');
  exigir(url, 'el token {URL_CARRUSEL_QA} no tiene valor en el Excel de data');
  const pag = new PaginaPageDesigner(page);
  await pag.gotoUrl(url);
  await pag.recorrerCompleto();
  const cfg = (await pag.carruseles()).find((c) => c.variante === 't7' && criterio(c));
  exigir(cfg, queFalta);
  const carrusel = pag.carrusel(cfg.id);
  await carrusel.enfocar();
  return { pag, cfg, carrusel };
}

/** Clic en el item `i`; devuelve el pathname al que llevó. */
async function clicEnItem(page: Page, carrusel: CarruselBanners, i: number): Promise<string> {
  await carrusel.slides.nth(i).locator('a').first().click();
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(2500);
  return new URL(page.url()).pathname;
}

test.describe('B2C-82 — T7 en la página de prueba de Page Designer', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C82-D-009 · Clic en Mostrar todo redirige a la URL configurada (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C82-D-009';
      test.setTimeout(240000);

      // Paso 1 — el componente T7 con "Mostrar todo" configurado.
      const { pag, cfg, carrusel } = await abrirT7EnPaginaPD(page, testData, (c) => Boolean(c.showAllUrl),
        'la página no tiene un slider T7 con el enlace Mostrar todo configurado');
      const esperado = new URL(cfg.showAllUrl, page.url()).pathname;
      const enlace = carrusel.contenedor.getByRole('link', { name: /mostrar todo/i }).first();
      await expect(enlace, 'el componente muestra el enlace Mostrar todo').toBeVisible();
      await pag.capturarEvidencia(cp, 1, 'slider T7 con Mostrar todo', { elemento: carrusel.contenedor });

      // Paso 2 — clic en Mostrar todo.
      await enlace.click();
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(2500);
      await pag.capturarEvidencia(cp, 2, 'destino tras pulsar Mostrar todo');

      // Paso 3 — redirige a la URL configurada.
      expect(new URL(page.url()).pathname, `Mostrar todo lleva a su URL configurada (${esperado})`).toBe(esperado);
      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C82-D-010 · Slider con exactamente 2 banners (minimo permitido) se renderiza con ambos (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C82-D-010';
      test.setTimeout(240000);

      // Paso 1 — el componente T7 con 2 items.
      const { pag, cfg, carrusel } = await abrirT7EnPaginaPD(page, testData, (c) => c.banners.length === 2,
        'la página no tiene un slider T7 con exactamente 2 items');
      await pag.capturarEvidencia(cp, 1, 'slider T7 con 2 items', { elemento: carrusel.contenedor });

      // Paso 2 — los 2 items, cada uno con su imagen y su título.
      await expect(carrusel.slides, 'el slider renderiza los 2 items').toHaveCount(2);
      for (let i = 0; i < 2; i++) {
        const slide = carrusel.slides.nth(i);
        const img = slide.locator('img').first();
        await expect(img, `el item ${i + 1} muestra su imagen`).toBeVisible();
        expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), `la imagen del item ${i + 1} carga`).toBe(true);
        await expect(slide.getByText(cfg.banners[i].titulo, { exact: true }), `el item ${i + 1} muestra su título "${cfg.banners[i].titulo}"`).toBeVisible();
      }
      await pag.capturarEvidencia(cp, 2, 'los 2 items con imagen y titulo', { elemento: carrusel.contenedor });

      // Paso 3 — cada item redirige a su URL.
      for (let i = 0; i < 2; i++) {
        const esperado = new URL(cfg.banners[i].ctaUrl).pathname;
        const destino = await clicEnItem(page, carrusel, i);
        await pag.capturarEvidencia(cp, 3, `destino del item ${i + 1}`);
        expect(destino, `el item ${i + 1} redirige a su URL configurada (${esperado})`).toBe(esperado);
        if (i === 0) {
          await page.goBack({ waitUntil: 'domcontentloaded' });
          await pag.recorrerCompleto();
          await carrusel.enfocar();
        }
      }
      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C82-D-011 · Slider con 10 banners (maximo permitido) los muestra todos y permite navegar hasta el ultimo (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C82-D-011';
      test.setTimeout(240000);

      // Paso 1 — el componente T7 con 10 items y controles.
      const { pag, cfg, carrusel } = await abrirT7EnPaginaPD(page, testData, (c) => c.banners.length === 10 && c.showArrows,
        'la página no tiene un slider T7 con exactamente 10 items y controles de navegación');
      await pag.capturarEvidencia(cp, 1, 'slider T7 con 10 items, inicio', { elemento: carrusel.contenedor });

      // Paso 2 — avanzar con los controles hasta el final.
      await expect(carrusel.botonSiguiente, 'el slider trae control de avance').toBeVisible();
      for (let k = 0; k < 15; k++) {
        const ultimo = (await carrusel.banners())[9];
        if (ultimo && ultimo.visible >= 0.9) break;
        if (!(await carrusel.botonSiguiente.isEnabled().catch(() => false))) break;
        await carrusel.avanzarConControl();
      }
      await pag.capturarEvidencia(cp, 2, 'slider al final de la navegacion', { elemento: carrusel.contenedor });

      // Paso 3 — se muestran los 10 items y la navegación llegó al décimo.
      const banners = await carrusel.banners();
      expect(banners.length, 'el slider muestra los 10 items configurados').toBe(10);
      expect(banners[9].visible, 'la navegación llega hasta el item 10').toBeGreaterThanOrEqual(0.9);
      await expect(carrusel.slides.nth(9).getByText(cfg.banners[9].titulo, { exact: true }), 'el item 10 se ve con su título').toBeVisible();

      // Paso 4 — clic en el item 10.
      const esperado = new URL(cfg.banners[9].ctaUrl).pathname;
      const destino = await clicEnItem(page, carrusel, 9);
      await pag.capturarEvidencia(cp, 4, 'destino del item 10');
      expect(destino, `el item 10 redirige a su URL configurada (${esperado})`).toBe(esperado);
      await pag.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C82-M-003 · Item sin imagen Mobile usa la imagen Desktop en Mobile (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C82-M-003';
      test.setTimeout(240000);

      // Paso 1 — el slider T7 en Mobile con un item sin imagen Mobile.
      const criterio = (b: { tieneImagen: boolean; tieneImagenMobile: boolean; titulo: string }) =>
        b.tieneImagen && !b.tieneImagenMobile && b.titulo.length > 0;
      const { pag, cfg, carrusel } = await abrirT7EnPaginaPD(page, testData, (c) => c.banners.some(criterio),
        'la página no tiene un slider T7 con un item sin imagen Mobile');
      const i = cfg.banners.findIndex(criterio);
      await pag.capturarEvidencia(cp, 1, 'slider T7 en Mobile', { elemento: carrusel.contenedor });

      // Paso 2 — el item muestra la imagen Desktop, con su título debajo y sin huecos.
      const slide = carrusel.slides.nth(i);
      await expect(slide.locator('img').first(), 'el item muestra una imagen').toBeVisible();
      await expect(slide.getByText(cfg.banners[i].titulo, { exact: true }), 'el item muestra su título').toBeVisible();
      const geo = await slide.evaluate((s, t) => {
        const im = s.querySelector('img') as HTMLImageElement;
        const p = [...s.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent?.trim() === t) as HTMLElement;
        const ri = im.getBoundingClientRect();
        const rp = p.getBoundingClientRect();
        return { cargada: im.complete && im.naturalWidth > 0, altoImg: Math.round(ri.height), imgAbajo: Math.round(ri.bottom), tituloArriba: Math.round(rp.top) };
      }, cfg.banners[i].titulo);
      const archivo = (await carrusel.archivosDeImagen())[i];
      await pag.capturarEvidencia(cp, 2, 'item sin imagen Mobile', { elemento: slide });
      expect(archivo, `el item usa la imagen Desktop (${cfg.banners[i].archivoImagen})`).toBe(cfg.banners[i].archivoImagen);
      expect(geo.cargada, 'la imagen carga, sin espacio vacío').toBe(true);
      expect(geo.altoImg, 'la imagen ocupa su espacio').toBeGreaterThan(50);
      expect(geo.tituloArriba, 'el título va debajo de la imagen').toBeGreaterThanOrEqual(geo.imgAbajo - 2);
      await pag.capturarEvidencia(cp);
    });
  });
});
