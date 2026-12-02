import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { exigir } from './support/precondicion';
import type { LoadedTestData } from './support/testData';
import { HomePage } from './pages/HomePage';
import { CarruselBanners } from './pages/CarruselBanners';
import { PaginaPageDesigner, CarruselPD, sinUrl } from './pages/PaginaPageDesigner';

/**
 * B2C-79 — Carrusel de Banners del Home/Landing (variantes T1, T2 y T4).
 *
 * Están aquí los 10 TC web ejecutables de la planilla. De los 29 que trae:
 *
 * - **8 son `-BM-`** (configuración desde Page Designer): `Fuera de alcance`.
 * - **11 quedaron `Bloqueado`**, por dos motivos distintos que conviene no mezclar:
 *   - **La variante T2 no está configurada** en este ambiente: D-002 y M-002 no tienen dónde
 *     observarse. Los únicos dos carruseles de banners del Home son T1 y T4.
 *   - **El resto pide un estado que solo Page Designer produce** y que el ambiente no tiene:
 *     D-005 (indicadores habilitados — aquí ninguna variante los renderiza), D-008 (menos de 2
 *     banners), D-009 (variante inválida), D-011 (un banner sin URL — los 7 configurados tienen),
 *     D-012 (imagen Mobile sin configurar), D-013 y D-014 (autoplay y velocidad *sin configurar*,
 *     que desde el storefront no se distingue de configurados con ese mismo valor), D-015 y D-016
 *     (indicadores y controles desactivados).
 *
 * En este ambiente hay dos variantes instanciadas en el Home: **T1** es el hero de arriba, sin
 * título propio, con 3 banners de 1440x420 y autoplay cada 5 s; **T4** es el bloque "Cada día, una
 * ocasión", con 4 banners altos, enlace "Mostrar todo" y sin autoplay.
 *
 * Tres cosas que gobiernan las aserciones:
 *
 * - **Un carrusel de banners se reconoce por lo que no tiene**: ningún slide con botón "Agregar".
 *   El Home monta ocho Swipers y sus clases son hashes de Emotion, así que ese es el filtro.
 * - **Hay que parar el autoplay antes de medir**: con T1 en movimiento las medidas salen a mitad
 *   de transición y se cuentan cero banners enteros donde hay uno.
 * - **"Entero" y "asoma" son preguntas distintas**: T1 muestra un banner y nada más, mientras que
 *   T4 en Mobile muestra uno entero *y el siguiente asomando*, que es justo lo que su caso pide.
 */

/** Índice de cada variante entre los carruseles de banners del Home. */
const T1 = 0;
const T4 = 1;

async function abrirCarrusel(page: Page, indice: number) {
  const home = new HomePage(page);
  await home.goto();
  await home.recorrerCompleto();
  const carrusel = new CarruselBanners(page, indice);
  const cuantos = await carrusel.localizar();
  expect(cuantos, 'el Home trae los carruseles de banners esperados').toBeGreaterThan(indice);
  await carrusel.enfocar();
  return { home, carrusel };
}

test.describe('B2C-79 — Carrusel de Banners', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C79-D-001 · Presentacion T1 en Desktop: banner unico ancho completo con controles laterales (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C79-D-001';
      test.setTimeout(240000);

      // Paso 1 y 2 — la variante full-width, quieta para poder medirla.
      const { home, carrusel } = await abrirCarrusel(page, T1);
      await carrusel.detenerAutoplay();
      await home.capturarEvidencia(cp, 1, 'variante full-width en el Home', {
        elemento: carrusel.root,
      });

      // Paso 3 — un único banner por slide, a ancho completo del componente.
      const geo = await carrusel.geometria();
      const banners = await carrusel.banners();
      expect(banners.length, 'el carrusel trae banners').toBeGreaterThan(1);
      expect(
        banners.filter((b) => b.entero).length,
        `se muestra un único banner por slide (enteros: ${banners.filter((b) => b.entero).length})`,
      ).toBe(1);

      const visible = banners.find((b) => b.entero)!;
      expect(
        visible.ancho,
        `el banner ocupa el ancho completo del componente (${visible.ancho} de ${geo.ancho})`,
      ).toBe(geo.ancho);
      await home.capturarEvidencia(cp, 3, 'banner a ancho completo', { elemento: carrusel.root });

      // Controles laterales y slide-bar para rotar entre banners.
      await expect(carrusel.botonAnterior, 'el carrusel trae control lateral de retroceso').toBeVisible();
      await expect(carrusel.botonSiguiente, 'el carrusel trae control lateral de avance').toBeVisible();
      await expect(carrusel.slideBar, 'el carrusel trae su slide-bar').toBeAttached();
      await home.capturarEvidencia(cp, 3, 'controles y slide-bar', { elemento: carrusel.root });

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-003 · Presentacion T4 en Desktop: slider con varios banners, titulo y Mostrar todo (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C79-D-003';
      test.setTimeout(240000);

      // Paso 1 y 2 — la variante de banners altos.
      const { home, carrusel } = await abrirCarrusel(page, T4);
      await carrusel.detenerAutoplay();
      await home.capturarEvidencia(cp, 1, 'variante con titulo y texto', { elemento: carrusel.root });

      // Título y enlace "Mostrar todo", alineado a la derecha del encabezado.
      await expect(carrusel.titulo, 'el componente muestra su título').toBeVisible();
      await expect(carrusel.mostrarTodo, 'el componente muestra el enlace Mostrar todo').toBeVisible();
      const alineacion = await carrusel.contenedor.evaluate((cont) => {
        const h = cont.querySelector('h1, h2, h3')!;
        const a = [...cont.querySelectorAll('a')].find((x) =>
          /mostrar todo/i.test(x.textContent ?? ''),
        )!;
        return {
          tituloDerecha: Math.round(h.getBoundingClientRect().right),
          enlaceIzquierda: Math.round(a.getBoundingClientRect().left),
        };
      });
      expect(
        alineacion.enlaceIzquierda,
        'el enlace Mostrar todo va a la derecha del título',
      ).toBeGreaterThan(alineacion.tituloDerecha);
      await home.capturarEvidencia(cp, 2, 'encabezado con titulo y Mostrar todo', {
        elemento: carrusel.contenedor,
      });

      // Paso 3 — varios banners visibles simultáneamente.
      //
      // Se cuentan los que se ven de forma sustancial (al menos el 90 % de su ancho dentro del
      // carril) y no los que caben *exactos*: cuando la página tiene barra de scroll vertical el
      // carril pierde unos 15 px y el último banner queda recortado un 5 %, lo que haría contar
      // tres donde el usuario ve cuatro. El recorte es un detalle de renderizado, no lo que el
      // caso mide, así que el mensaje reporta las dos cifras para que quede a la vista.
      const banners = await carrusel.banners();
      const visibles = banners.filter((b) => b.visible >= 0.9).length;
      const enteros = banners.filter((b) => b.entero).length;
      const detalle = `visibles: ${visibles}, enteros sin recorte: ${enteros}, de ${banners.length} configurados`;
      expect(
        visibles,
        `el slider muestra 4-5 banners simultáneamente (${detalle})`,
      ).toBeGreaterThanOrEqual(4);
      expect(visibles, `el slider no muestra más de 5 banners (${detalle})`).toBeLessThanOrEqual(5);
      await home.capturarEvidencia(cp, 3, `slider con ${visibles} banners visibles`, {
        elemento: carrusel.root,
      });

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-004 · Autoplay del carrusel rota los banners cada N segundos configurados (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C79-D-004';
      test.setTimeout(240000);

      // Paso 1 — el carrusel con autoplay activo.
      const { home, carrusel } = await abrirCarrusel(page, T1);
      const cfg = await carrusel.configuracion();
      expect(cfg.autoplayActivo, 'el carrusel tiene el autoplay activo').toBe(true);
      expect(cfg.autoplayDelayMs, 'el autoplay declara su intervalo').not.toBeNull();
      const inicial = cfg.indiceActivo;
      await home.capturarEvidencia(cp, 1, 'banner inicial', { elemento: carrusel.root });

      // Paso 2 — esperar el intervalo configurado sin interactuar.
      await page.waitForTimeout(cfg.autoplayDelayMs! + 2500);
      const tras = await carrusel.configuracion();
      await home.capturarEvidencia(cp, 2, 'banner tras la rotacion automatica', {
        elemento: carrusel.root,
      });

      // Paso 3 — rotó solo, al ritmo que declara su configuración.
      expect(
        tras.indiceActivo,
        `el carrusel rota solo cada ${cfg.autoplayDelayMs} ms (índice ${inicial} → ${tras.indiceActivo})`,
      ).not.toBe(inicial);

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-006 · Clic en un banner redirige a la URL configurada (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C79-D-006';
      test.setTimeout(240000);

      // Paso 1 — el carrusel visible.
      const { home, carrusel } = await abrirCarrusel(page, T1);
      await carrusel.detenerAutoplay();
      await home.capturarEvidencia(cp, 1, 'carrusel de banners', { elemento: carrusel.root });

      // Paso 2 — clic en un banner. El destino se lee del propio banner: es lo que el
      // administrador configuró para él, y no tiene por qué deducirse de su nombre.
      const { alt, href } = await carrusel.abrirBanner();
      expect(href, 'el banner declara su URL configurada').toBeTruthy();
      await home.capturarEvidencia(cp, 2, `destino tras pulsar "${alt}"`);

      // Paso 3 — se redirigió a esa URL.
      expect(
        new URL(page.url()).pathname,
        `el clic en "${alt}" lleva a su URL configurada (${href})`,
      ).toBe(href);
      await expect(
        page.locator('main').getByRole('heading').first(),
        'el destino carga su contenido',
      ).toBeVisible({ timeout: 30000 });
      await home.capturarEvidencia(cp, 3, 'destino cargado');

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-007 · Clic en Mostrar todo redirige a la URL configurada (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C79-D-007';
      test.setTimeout(240000);

      // Paso 1 — el componente que trae el enlace.
      const { home, carrusel } = await abrirCarrusel(page, T4);
      await expect(carrusel.mostrarTodo, 'el componente trae el enlace Mostrar todo').toBeVisible();
      const destino = await carrusel.mostrarTodo.getAttribute('href');
      expect(destino, 'el enlace declara su URL configurada').toBeTruthy();
      await home.capturarEvidencia(cp, 1, 'encabezado con Mostrar todo', {
        elemento: carrusel.contenedor,
      });

      // Paso 2 — clic en el enlace.
      await carrusel.mostrarTodo.click();
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(2500);
      await home.capturarEvidencia(cp, 2, 'destino tras pulsar Mostrar todo');

      // Paso 3 — se redirigió a la URL configurada.
      const url = new URL(page.url());
      expect(
        url.pathname + url.search,
        `Mostrar todo lleva a su URL configurada (${destino})`,
      ).toBe(destino);
      await home.capturarEvidencia(cp, 3, 'destino cargado');

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-010 · Banner con imagen rota muestra imagen no disponible y el resto del carrusel sigue funcionando (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C79-D-010';
      test.setTimeout(240000);

      // Paso 1 — producir el error de carga en un solo banner. En este ambiente ninguna imagen
      // está rota, así que se corta su petición: por identificador de archivo y no por URL exacta,
      // porque el <img> lleva srcset con varios anchos y basta con que cargue una variante.
      const preludio = await abrirCarrusel(page, T1);
      await preludio.carrusel.detenerAutoplay();
      const iObjetivo = await preludio.carrusel.indiceDeBannerVisible();
      const urlImagen = await preludio.carrusel.urlDeImagen(iObjetivo);
      const bannerAfectado = (await preludio.carrusel.banners())[iObjetivo].alt;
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
      const carrusel = new CarruselBanners(page, T1);
      await carrusel.localizar();
      await carrusel.enfocar();
      await carrusel.detenerAutoplay();
      await home.capturarEvidencia(cp, 2, 'carrusel con la imagen caida', {
        elemento: carrusel.root,
      });

      // Paso 3 — el banner afectado y el resto del carrusel.
      expect(
        peticionesCortadas,
        `se cortó la petición de la imagen de "${bannerAfectado}"`,
      ).toBeGreaterThan(0);

      const banners = await carrusel.banners();
      const afectado = banners[iObjetivo];
      expect(
        afectado.imagenCargada,
        `la imagen de "${bannerAfectado}" no cargó, que es la condición del caso`,
      ).toBe(false);

      const hueco = await carrusel.estadoDeImagenDe(iObjetivo);
      await home.capturarEvidencia(cp, 3, 'banner sin imagen disponible', {
        elemento: carrusel.slides.nth(iObjetivo),
      });
      expect(
        hueco.alto,
        `el banner conserva su espacio (${hueco.alto}px) en vez de colapsar`,
      ).toBeGreaterThan(0);

      // El resto del carrusel sigue funcionando: sus imágenes cargan y los controles responden.
      const resto = banners.filter((_, i) => i !== iObjetivo);
      expect(
        resto.every((b) => b.imagenCargada),
        `el resto de los banners muestra su imagen; sin cargar: ${resto
          .filter((b) => !b.imagenCargada)
          .map((b) => b.alt)
          .join(', ')}`,
      ).toBe(true);

      const antes = await carrusel.configuracion();
      await carrusel.avanzarConControl();
      const tras = await carrusel.configuracion();
      expect(
        tras.indiceActivo,
        'el carrusel sigue navegando con sus controles pese a la imagen rota',
      ).not.toBe(antes.indiceActivo);
      await home.capturarEvidencia(cp, 3, 'carrusel navegando tras la imagen rota', {
        elemento: carrusel.root,
      });

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-017 · Clic en los controles de navegacion avanza el carrusel manualmente (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C79-D-017';
      test.setTimeout(240000);

      // Paso 1 — el carrusel quieto, para que el avance que se mida sea el del clic y no el del
      // autoplay.
      const { home, carrusel } = await abrirCarrusel(page, T1);
      await carrusel.detenerAutoplay();
      const antes = await carrusel.configuracion();
      const visiblesAntes = (await carrusel.banners()).filter((b) => b.entero).map((b) => b.alt);
      await home.capturarEvidencia(cp, 1, 'carrusel en su posicion inicial', {
        elemento: carrusel.root,
      });

      // Paso 2 — clic en el control de avance.
      await expect(carrusel.botonSiguiente, 'el carrusel ofrece control de avance').toBeVisible();
      await carrusel.avanzarConControl();
      await home.capturarEvidencia(cp, 2, 'carrusel tras pulsar la flecha', {
        elemento: carrusel.root,
      });

      // Paso 3 — avanzó de slide.
      const tras = await carrusel.configuracion();
      expect(
        tras.indiceActivo,
        `el carrusel avanza al pulsar el control (índice ${antes.indiceActivo} → ${tras.indiceActivo})`,
      ).not.toBe(antes.indiceActivo);
      const visiblesDespues = (await carrusel.banners()).filter((b) => b.entero).map((b) => b.alt);
      expect(
        visiblesDespues.join('|'),
        'el slide muestra un banner distinto del inicial',
      ).not.toBe(visiblesAntes.join('|'));
      await home.capturarEvidencia(cp, 3, 'siguiente banner a la vista', { elemento: carrusel.root });

      await home.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C79-M-001 · Presentacion T1 en Mobile: banner con padding lateral (Mobile)', async ({
      page,
    }) => {
      const cp = 'TC-B2C79-M-001';
      test.setTimeout(240000);

      // Paso 1 y 2 — la variante full-width en Mobile, quieta para medirla.
      const { home, carrusel } = await abrirCarrusel(page, T1);
      await carrusel.detenerAutoplay();
      await home.capturarEvidencia(cp, 1, 'variante full-width en Mobile', {
        elemento: carrusel.root,
      });

      // Paso 3 — un solo banner a la vez, y el componente con padding lateral.
      const geo = await carrusel.geometria();
      const banners = await carrusel.banners();
      expect(
        banners.filter((b) => b.entero).length,
        `se muestra un solo banner a la vez (enteros: ${banners.filter((b) => b.entero).length})`,
      ).toBe(1);
      expect(
        geo.x,
        `el componente deja padding lateral (arranca en x=${geo.x} de un viewport de ${geo.viewport})`,
      ).toBeGreaterThan(0);
      expect(
        geo.ancho,
        `el componente no ocupa el ancho completo (${geo.ancho} de ${geo.viewport})`,
      ).toBeLessThan(geo.viewport);
      await home.capturarEvidencia(cp, 3, 'banner con padding lateral', { elemento: carrusel.root });

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C79-M-003 · Presentacion T4 en Mobile: 1 banner mas parcial del siguiente (Mobile)', async ({
      page,
    }) => {
      const cp = 'TC-B2C79-M-003';
      test.setTimeout(240000);

      // Paso 1 y 2 — la variante de banners altos en Mobile.
      const { home, carrusel } = await abrirCarrusel(page, T4);
      await carrusel.detenerAutoplay();
      await home.capturarEvidencia(cp, 1, 'variante con titulo en Mobile', {
        elemento: carrusel.root,
      });

      // Paso 3 — un banner entero y el siguiente asomando. Son dos preguntas distintas: contar
      // solo los que caben enteros diría "uno" sin decir nada del efecto que el caso verifica.
      const banners = await carrusel.banners();
      const enteros = banners.filter((b) => b.entero).length;
      const asoman = banners.filter((b) => b.asoma).length;
      expect(enteros, `se muestra un banner entero (son ${enteros})`).toBe(1);
      expect(
        asoman,
        `además del banner entero asoma el siguiente (a la vista asoman ${asoman})`,
      ).toBeGreaterThan(1);
      await home.capturarEvidencia(cp, 3, 'un banner mas el parcial del siguiente', {
        elemento: carrusel.root,
      });

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C79-M-004 · Deslizamiento del carrusel de banners en Mobile (Mobile)', async ({
      page,
    }) => {
      const cp = 'TC-B2C79-M-004';
      test.setTimeout(240000);

      // Paso 1 — el carrusel quieto, para que el avance medido sea el del gesto.
      const { home, carrusel } = await abrirCarrusel(page, T1);
      await carrusel.detenerAutoplay();
      const antes = await carrusel.configuracion();
      const visiblesAntes = (await carrusel.banners()).filter((b) => b.asoma).map((b) => b.alt);
      await home.capturarEvidencia(cp, 1, 'carrusel en su posicion inicial', {
        elemento: carrusel.root,
      });

      // Paso 2 — deslizar horizontalmente. El Swiper trae `simulateTouch`, así que el arrastre de
      // puntero entra por la misma tubería de input que usaría el dedo. No es un dedo —eso solo se
      // certifica en un dispositivo real— pero es input del usuario y produce el desplazamiento
      // que el resultado esperado describe.
      await carrusel.arrastrar();
      await home.capturarEvidencia(cp, 2, 'carrusel tras el deslizamiento', {
        elemento: carrusel.root,
      });

      // Paso 3 — navegó a otro banner.
      const tras = await carrusel.configuracion();
      expect(
        tras.indiceActivo,
        `el carrusel avanza al deslizarlo (índice ${antes.indiceActivo} → ${tras.indiceActivo})`,
      ).not.toBe(antes.indiceActivo);
      const visiblesDespues = (await carrusel.banners()).filter((b) => b.asoma).map((b) => b.alt);
      expect(
        visiblesDespues.join('|'),
        'el deslizamiento deja a la vista banners que antes no se veían',
      ).not.toBe(visiblesAntes.join('|'));
      await home.capturarEvidencia(cp, 3, 'otro banner a la vista', { elemento: carrusel.root });

      await home.capturarEvidencia(cp);
    });
  });
});

/**
 * Los estados que el Home no tiene, armados en la página de prueba de Page Designer.
 *
 * La fila de cada TC declara la página (`{URL_CARRUSEL_QA}`, `{URL_CON_BANNER_T2}`,
 * `{URL_CON_BANNER_T4}`) y el caso elige **por su configuración publicada** el Carrusel Banner
 * que está en el estado que pide (variante, indicadores, controles, cantidad de banners…). Si la
 * página no tiene un carrusel en ese estado, el caso corta con `PRECONDICION_NO_DISPONIBLE` antes
 * de mirar nada: la configuración la arma QA en Business Manager (evidencia en el reporte BM).
 */
type CriterioPD = (c: CarruselPD) => boolean;

async function abrirEnPaginaPD(
  page: Page,
  testData: LoadedTestData,
  tok: string,
  criterio: CriterioPD,
  queFalta: string,
) {
  const url = token(testData, tok);
  exigir(url, `el token {${tok}} no tiene valor en el Excel de data`);
  const pag = new PaginaPageDesigner(page);
  await pag.gotoUrl(url);
  await pag.recorrerCompleto();
  const cfg = (await pag.carruseles()).find(criterio);
  exigir(cfg, queFalta);
  const carrusel = pag.carrusel(cfg.id);
  return { pag, cfg, carrusel };
}

const T2_CON_INDICADORES: CriterioPD = (c) =>
  c.variante === 't2_compact' && c.showDots && c.showArrows && c.banners.length >= 3;
const T2_CON_URL: CriterioPD = (c) =>
  c.variante === 't2_compact' && c.banners.some((b) => !sinUrl(b));
const T4_CON_URL: CriterioPD = (c) => c.variante === 't4' && c.banners.some((b) => !sinUrl(b));
const T4_SIN_INDICADORES_CON_AUTOPLAY: CriterioPD = (c) =>
  c.variante === 't4' && !c.showDots && c.autoplay;
const T1_SIN_CONTROLES: CriterioPD = (c) =>
  c.variante === 't1_full' && !c.showArrows && c.banners.length >= 2;

test.describe('B2C-79 — Carrusel de Banners en la página de prueba de Page Designer', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C79-D-002 · Presentacion T2 en Desktop: 3 banners simultaneos con controles (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-002';
      test.setTimeout(240000);

      // Paso 1 — la página con el componente en T2.
      const { pag, carrusel } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA', T2_CON_INDICADORES,
        'la página no tiene un Carrusel Banner en variante T2');
      await carrusel.enfocar();
      await pag.capturarEvidencia(cp, 1, 'componente T2 en la pagina', { elemento: carrusel.contenedor });

      // Paso 2 — título, texto, banners, controles y Mostrar todo.
      const cont = carrusel.contenedor;
      await expect.soft(cont.locator('h1, h2, h3').first(), 'se muestra el título configurado').toBeVisible();
      await expect.soft(cont.locator('p').first(), 'se muestra el texto configurado').toBeVisible();
      await expect.soft(carrusel.botonSiguiente, 'se muestran los controles de navegación').toBeVisible();
      const mostrarTodo = cont.getByRole('link', { name: /mostrar todo/i }).first();
      await expect.soft(mostrarTodo, 'se muestra el enlace Mostrar todo').toBeVisible();
      const alin = await cont.evaluate((c) => {
        const a = [...c.querySelectorAll('a')].find((x) => /mostrar todo/i.test(x.textContent ?? ''));
        const r = c.getBoundingClientRect();
        const ra = a?.getBoundingClientRect();
        return { margenDerecho: ra ? Math.round(r.right - ra.right) : -1, mitad: Math.round(r.width / 2), izquierda: ra ? Math.round(ra.left - r.left) : -1 };
      });
      expect.soft(alin.izquierda, 'Mostrar todo va alineado a la derecha').toBeGreaterThan(alin.mitad);

      const banners = await carrusel.banners();
      const visibles = banners.filter((b) => b.visible >= 0.9).length;
      const detalle = `visibles: ${visibles}; ancho de cada banner: ${banners[0]?.ancho}px; ${banners.length} configurados`;
      await pag.capturarEvidencia(cp, 2, `T2 con ${visibles} banner(s) visibles a la vez`, { elemento: cont });
      expect(visibles, `se muestran 3 banners visibles simultáneamente (${detalle})`).toBe(3);

      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-005 · Indicadores del carrusel muestran el slide activo (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-005';
      test.setTimeout(240000);

      // Paso 1 — el componente con indicadores habilitados.
      const { pag, carrusel } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA', T2_CON_INDICADORES,
        'la página no tiene un Carrusel Banner con indicadores habilitados');
      await carrusel.enfocar();
      await carrusel.detenerAutoplay();
      const n = await carrusel.bulletsIndicadores.count();
      expect(n, 'el carrusel muestra sus indicadores').toBeGreaterThan(1);
      const antes = { slide: (await carrusel.configuracion()).indiceActivo, bullet: await carrusel.bulletActivo() };
      await pag.capturarEvidencia(cp, 1, `indicador activo en el slide ${antes.bullet + 1}`, { elemento: carrusel.contenedor });

      // Paso 2 — avanzar a otro slide.
      await carrusel.avanzarConControl();
      await carrusel.avanzarConControl();
      const despues = { slide: (await carrusel.configuracion()).indiceActivo, bullet: await carrusel.bulletActivo() };
      await pag.capturarEvidencia(cp, 2, `tras avanzar: indicador en el slide ${despues.bullet + 1}`, { elemento: carrusel.contenedor });

      // Paso 3 — el indicador sigue al slide.
      expect(despues.slide, 'el carrusel avanzó de slide').not.toBe(antes.slide);
      expect(despues.bullet, `el indicador activo refleja el slide mostrado (slide ${despues.slide}, indicador ${despues.bullet})`).toBe(despues.slide);
      expect(despues.bullet, 'el indicador activo cambió').not.toBe(antes.bullet);

      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-008 · Componente no se renderiza si se configuran menos de 2 banners (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-008';
      test.setTimeout(240000);

      // Pasos 1 y 2 — la página con el componente configurado con 1 banner.
      const { pag, cfg } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA',
        (c) => c.banners.length < 2, 'la página no tiene un Carrusel Banner con menos de 2 banners');
      const comp = pag.componente(cfg.id);
      await comp.scrollIntoViewIfNeeded().catch(() => undefined);
      await pag.capturarEvidencia(cp, 2, `zona del componente con ${cfg.banners.length} banner configurado`);

      // Paso 3 — no se renderiza.
      const alto = await pag.alto(comp);
      const imgsVisibles = await comp.locator('img').evaluateAll((imgs) =>
        imgs.filter((i) => i.getBoundingClientRect().height > 0).length);
      expect(imgsVisibles, 'el componente no muestra ningún banner').toBe(0);
      expect(alto, `el componente no ocupa espacio en la página (alto ${alto}px)`).toBeLessThanOrEqual(1);

      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-009 · Variante de presentacion invalida aplica T1 (Full) como fallback (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-009';
      test.setTimeout(240000);
      const INVALIDA = 'tx_invalida_qa';

      // Paso 1 — simular la variante inválida. Page Designer solo deja elegir variantes válidas,
      // así que se reemplaza la variante de un carrusel T2 en la configuración que la página
      // entrega al navegador (#mobify-data); el componente se dibuja en el cliente con ese valor.
      await page.route((u) => /\/pages\//.test(u.pathname), async (route) => {
        if (route.request().resourceType() !== 'document') return route.continue();
        const r = await route.fetch();
        const body = (await r.text()).replace(/"variant":"t2_compact"/g, `"variant":"${INVALIDA}"`);
        const headers = { ...r.headers() };
        delete headers['content-length'];
        delete headers['content-encoding'];
        await route.fulfill({ status: r.status(), headers, body });
      });

      // Paso 2 — navegar a la página.
      const { pag, cfg, carrusel } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA',
        (c) => c.variante === INVALIDA, 'no se pudo simular un Carrusel Banner con variante inválida');
      await carrusel.enfocar();
      await carrusel.detenerAutoplay();
      await pag.capturarEvidencia(cp, 2, `componente con variante "${cfg.variante}"`, { elemento: carrusel.contenedor });

      // Paso 3 — se renderiza como T1: un único banner por slide, al ancho completo del componente.
      const geo = await carrusel.geometria();
      const banners = await carrusel.banners();
      const enteros = banners.filter((b) => b.entero);
      expect(enteros.length, `se muestra un único banner por slide, como T1 (enteros: ${enteros.length})`).toBe(1);
      expect(enteros[0].ancho, `el banner ocupa el ancho completo del componente (${enteros[0].ancho} de ${geo.ancho})`).toBe(geo.ancho);
      await pag.capturarEvidencia(cp, 3, 'renderizado como T1 (Full)', { elemento: carrusel.contenedor });

      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-011 · Banner sin URL configurada se muestra pero no es clickable (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-011';
      test.setTimeout(240000);

      // Paso 2 — la página con el banner sin URL.
      const { pag, cfg, carrusel } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA',
        (c) => c.variante === 't1_full' && c.banners.length >= 2 && c.banners.some(sinUrl) && c.banners.some((b) => b.altText.length > 0 && sinUrl(b)),
        'la página no tiene un Carrusel Banner con un banner sin URL');
      const i = cfg.banners.findIndex(sinUrl);
      await carrusel.enfocar();
      await carrusel.detenerAutoplay();
      await carrusel.irASlide(i);
      const slide = carrusel.slides.nth(i);
      await expect(slide.locator('img').first(), 'el banner sin URL se muestra').toBeVisible();
      await pag.capturarEvidencia(cp, 2, 'banner sin URL visible', { elemento: carrusel.contenedor });

      // Paso 3 — clic sobre el banner: no redirige.
      const antes = page.url();
      expect.soft(await slide.locator('a[href]').count(), 'el banner sin URL no es un enlace').toBe(0);
      await slide.locator('img').first().click();
      await page.waitForTimeout(3000);
      await pag.capturarEvidencia(cp, 3, 'tras el clic sigue en la misma pagina');
      expect(page.url(), 'el clic no produce ninguna redirección').toBe(antes);

      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-013 · Autoplay no configurado (valor por defecto false): el carrusel no rota automaticamente (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-013';
      test.setTimeout(240000);

      // Paso 2 — el carrusel cuyo Autoplay no se configuró (carrusel T1 de prueba, campo intacto).
      const { pag, carrusel } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA', T1_SIN_CONTROLES,
        'la página no tiene el Carrusel Banner de prueba con el Autoplay sin configurar');
      await carrusel.enfocar();
      const antes = (await carrusel.configuracion()).indiceActivo;
      await pag.capturarEvidencia(cp, 2, 'slide inicial', { elemento: carrusel.contenedor });

      // Paso 3 — esperar 10 s sin interactuar.
      const rota = await carrusel.msHastaRotar(10000);
      const despues = await carrusel.configuracion();
      await pag.capturarEvidencia(cp, 3, 'mismo slide tras 10 s', { elemento: carrusel.contenedor });
      expect(despues.autoplayActivo, 'el autoplay no está activo').toBe(false);
      expect(rota, 'el carrusel no rota solo en 10 s').toBeNull();
      expect(despues.indiceActivo, 'permanece en el mismo slide').toBe(antes);

      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-014 · Velocidad de autoplay no configurada: aplica el valor por defecto de 3 segundos (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-014';
      test.setTimeout(240000);

      // Paso 2 — el carrusel con Autoplay activo y la velocidad sin configurar.
      const { pag, carrusel } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA', T4_SIN_INDICADORES_CON_AUTOPLAY,
        'la página no tiene un Carrusel Banner con Autoplay activo y la velocidad sin configurar');
      await carrusel.enfocar();
      await pag.capturarEvidencia(cp, 2, 'carrusel con autoplay activo', { elemento: carrusel.contenedor });

      // Paso 3 — medir el intervalo entre dos rotaciones automáticas (la primera puede arrancar
      // a mitad de un ciclo, así que se cronometra la siguiente).
      const primera = await carrusel.msHastaRotar(15000);
      expect(primera, 'el carrusel rota automáticamente').not.toBeNull();
      const intervalo = await carrusel.msHastaRotar(15000);
      await pag.capturarEvidencia(cp, 3, `rotacion automatica cada ${intervalo} ms`, { elemento: carrusel.contenedor });
      expect(intervalo, 'el carrusel sigue rotando').not.toBeNull();
      expect(intervalo!, `rota cada ~3 s, el valor por defecto (medido: ${intervalo} ms)`).toBeGreaterThanOrEqual(2500);
      expect(intervalo!, `rota cada ~3 s, el valor por defecto (medido: ${intervalo} ms)`).toBeLessThanOrEqual(4000);

      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-015 · Mostrar indicadores = false: los indicadores no se muestran (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-015';
      test.setTimeout(240000);

      // Paso 2 — el carrusel con Mostrar indicadores = false.
      const { pag, carrusel } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA', T4_SIN_INDICADORES_CON_AUTOPLAY,
        'la página no tiene un Carrusel Banner con Mostrar indicadores = false');
      await carrusel.enfocar();
      await pag.capturarEvidencia(cp, 2, 'componente con indicadores desactivados', { elemento: carrusel.contenedor });

      // Paso 3 — sin indicadores.
      const visibles = await carrusel.bulletsIndicadores.evaluateAll((bs) =>
        bs.filter((b) => b.getBoundingClientRect().width > 0).length);
      expect(visibles, 'no se muestran indicadores del slide activo').toBe(0);

      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-016 · Mostrar controles de navegacion = false: los controles no se muestran en Desktop (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-016';
      test.setTimeout(240000);

      // Paso 2 — el carrusel con Mostrar controles de navegación = false.
      const { pag, carrusel } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA', T1_SIN_CONTROLES,
        'la página no tiene un Carrusel Banner con Mostrar controles de navegación = false');
      await carrusel.enfocar();
      await pag.capturarEvidencia(cp, 2, 'componente con controles desactivados', { elemento: carrusel.contenedor });

      // Paso 3 — ni flechas ni slide-bar.
      const flechas = carrusel.contenedor.getByRole('button', { name: /anterior|siguiente|prev|next/i });
      expect.soft(await flechas.count(), 'no se muestran flechas de navegación').toBe(0);
      expect(await carrusel.slideBarVisible(), 'no se muestra la slide-bar de navegación').toBe(false);

      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C79-D-018 · Hacer clic en un banner de T2 redirige a la URL configurada (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-018';
      test.setTimeout(240000);
      await clicEnBannerConUrl(page, testData, cp, 'URL_CON_BANNER_T2', T2_CON_URL, 'T2');
    });

    test('TC-B2C79-D-019 · Hacer clic en un banner de T4 redirige a la URL configurada (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-019';
      test.setTimeout(240000);
      await clicEnBannerConUrl(page, testData, cp, 'URL_CON_BANNER_T4', T4_CON_URL, 'T4');
    });
  });

  test.describe('Mobile 390x844 (TC de Desktop con viewport Mobile)', () => {
    test.use(MOBILE);

    test('TC-B2C79-D-012 · Imagen banner Mobile no configurada: fallback a la imagen Desktop en viewport Mobile (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-D-012';
      test.setTimeout(240000);

      // Paso 2 — la página en Mobile, con el banner que tiene imagen Desktop y no Mobile.
      const { pag, cfg, carrusel } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA',
        (c) => c.variante === 't1_full' && c.banners.length >= 2 && c.banners.some((b) => b.tieneImagen && !b.tieneImagenMobile && b.altText.length > 0),
        'la página no tiene un Carrusel Banner con un banner sin imagen Mobile');
      const i = cfg.banners.findIndex((b) => b.tieneImagen && !b.tieneImagenMobile && b.altText.length > 0);
      await carrusel.enfocar();
      await carrusel.detenerAutoplay();
      await carrusel.irASlide(i);
      await pag.capturarEvidencia(cp, 2, 'banner sin imagen Mobile en viewport Mobile', { elemento: carrusel.contenedor });

      // Paso 3 — muestra la imagen Desktop.
      const img = carrusel.slides.nth(i).locator('img').first();
      await expect(img, 'el banner muestra una imagen').toBeVisible();
      const cargada = await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);
      const archivo = (await carrusel.archivosDeImagen())[i];
      expect(cargada, 'la imagen del banner carga').toBe(true);
      expect(archivo, `el banner usa la imagen Desktop (${cfg.banners[i].archivoImagen}) como fallback`).toBe(cfg.banners[i].archivoImagen);

      await pag.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C79-M-002 · Presentacion T2 en Mobile: 1 banner + parcial (Mobile)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-M-002';
      test.setTimeout(240000);

      // Paso 1 — la página con el componente en T2.
      const { pag, carrusel } = await abrirEnPaginaPD(page, testData, 'URL_CARRUSEL_QA', T2_CON_INDICADORES,
        'la página no tiene un Carrusel Banner en variante T2');
      await carrusel.enfocar();
      await carrusel.detenerAutoplay();

      // Paso 2 — 1 banner completo y el siguiente asomando.
      const banners = await carrusel.banners();
      const enteros = banners.filter((b) => b.entero).length;
      const asoman = banners.filter((b) => b.asoma).length;
      await pag.capturarEvidencia(cp, 2, `T2 en Mobile: ${enteros} entero y ${asoman - enteros} asomando`, { elemento: carrusel.contenedor });
      expect(enteros, 'se muestra 1 banner completo').toBe(1);
      expect(asoman, 'se muestra una porción (peek) del siguiente banner').toBe(2);

      await pag.capturarEvidencia(cp);
    });

    test('TC-B2C79-M-005 · Tocar en un banner de T2 redirige a la URL configurada (Mobile)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-M-005';
      test.setTimeout(240000);
      await clicEnBannerConUrl(page, testData, cp, 'URL_CON_BANNER_T2', T2_CON_URL, 'T2');
    });

    test('TC-B2C79-M-006 · Tocar en un banner de T4 redirige a la URL configurada (Mobile)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C79-M-006';
      test.setTimeout(240000);
      await clicEnBannerConUrl(page, testData, cp, 'URL_CON_BANNER_T4', T4_CON_URL, 'T4');
    });
  });
});

/** Pasos comunes de D-018/D-019/M-005/M-006: clic (o toque) en un banner con URL y verificar el destino. */
async function clicEnBannerConUrl(
  page: Page,
  testData: LoadedTestData,
  cp: string,
  tok: string,
  criterio: CriterioPD,
  variante: string,
) {
  // Paso 1 — la página con el componente en la variante.
  const { pag, cfg, carrusel } = await abrirEnPaginaPD(page, testData, tok, criterio,
    `la página no tiene un Carrusel Banner ${variante} con un banner con URL configurada`);
  const i = cfg.banners.findIndex((b) => !sinUrl(b));
  const esperado = new URL(cfg.banners[i].ctaUrl);
  await carrusel.enfocar();
  await carrusel.detenerAutoplay();
  await carrusel.irASlide(i);
  await pag.capturarEvidencia(cp, 1, `componente ${variante}`, { elemento: carrusel.contenedor });

  // Paso 2 — clic sobre el banner.
  await carrusel.slides.nth(i).locator('a').first().click();
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(2500);
  await pag.capturarEvidencia(cp, 2, 'destino tras el clic');

  // Paso 3 — redirigió a la URL configurada del banner.
  expect(new URL(page.url()).pathname, `redirige a la URL configurada del banner (${esperado.pathname})`).toBe(esperado.pathname);
  await expect(page.locator('main').getByRole('heading').first(), 'el destino carga su contenido').toBeVisible({ timeout: 30000 });
  await pag.capturarEvidencia(cp, 3, 'destino cargado');
  await pag.capturarEvidencia(cp);
}
