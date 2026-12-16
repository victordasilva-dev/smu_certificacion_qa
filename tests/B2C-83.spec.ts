import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { capturarEvidencia } from './support/evidencia';
import { DESKTOP, MOBILE } from './support/viewports';
import { HomePage } from './pages/HomePage';
import { CollageBanners } from './pages/CollageBanners';

/**
 * B2C-83 — Collage de Banners del Home/Landing (variantes T1, T2, T4 y T5).
 *
 * Están aquí los 4 TC web ejecutables de la planilla. De los 24 que trae:
 *
 * - **6 son `-BM-`** (configuración desde Page Designer): `Fuera de alcance`.
 * - **14 quedaron `Bloqueado`**, por tres motivos que conviene no mezclar:
 *   - **T2, T4 y T5 no están configuradas** en este ambiente: D-002/M-002, D-003/M-003 y
 *     D-004/M-004 no tienen dónde observarse.
 *   - **D-010 y D-011 nombran esas mismas variantes en su precondición.** Lo que verifican —el
 *     fondo a ancho completo y que el collage sea estático— sí se puede mirar sobre T1, pero
 *     hacerlo sería certificar algo distinto de lo que pide el caso. D-010 arrastra además un
 *     segundo impedimento: exige un color de fondo distinto de blanco, y las dos instancias lo
 *     tienen transparente.
 *   - **El resto pide un estado que solo Page Designer produce**: D-006 (banner requerido
 *     faltante), D-007 (T2 con un solo banner), D-008 (variante inválida), D-012 (T4 sin banner
 *     principal), D-013 (atributo opcional sin definir) y D-014 (un banner con `target=_blank`).
 *
 * **La trampa de esta suite, y cómo se resolvió.** El Home tiene un collage —"Prende la
 * parrilla"— que parece la variante T5: estático, cinco banners, título, texto y "Mostrar todo",
 * y la propia HU invita a creerlo porque su tabla resumen dice "cinco banners → T5". Pero el
 * componente **declara `data-variant="T6"`**, una variante que esta HU no cubre. Sin ese
 * atributo, D-004 habría salido `Rechazado` por una diferencia que es de configuración, es decir
 * un defecto inventado. De ahí que todo este spec localice los componentes por la variante que el
 * DOM publica y no por su apariencia.
 *
 * Dos cosas más que gobiernan las aserciones:
 *
 * - **Page Designer da anclas estables**: cada componente vive en un `div.component` con id
 *   propio y el collage expone su variante en un `data-variant` interior. Nada depende de los
 *   hashes de Emotion ni del texto del encabezado.
 * - **Las imágenes del collage son lazy**: hay que llevar el componente al viewport y esperar
 *   antes de leer si una imagen cargó, o banners sanos se leen como caídos.
 */

/** Las variantes tal como las nombra el atributo del DOM. */
const T1 = 'T1';

async function abrirCollage(page: Page, variante: string) {
  const home = new HomePage(page);
  await home.goto();
  await home.recorrerCompleto();
  const collage = new CollageBanners(page, variante);
  const instancias = await collage.instancias();
  expect(
    instancias.map((i) => i.variante),
    `el Home trae el collage en variante ${variante} (declaradas: ` +
      `${instancias.map((i) => `${i.componenteId}=${i.variante}`).join(', ')})`,
  ).toContain(variante);
  await collage.enfocar();
  return { home, collage };
}

test.describe('B2C-83 — Collage de Banners', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C83-D-001 · Presentacion T1 en Desktop: banner ancho completo sin padding lateral (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C83-D-001';
      test.setTimeout(240000);

      // Paso 1 y 2 — el componente en variante T1, en pantalla.
      const { home, collage } = await abrirCollage(page, T1);
      await home.capturarEvidencia(cp, 1, 'collage en variante T1 en el Home', {
        elemento: collage.root,
      });

      const geo = await collage.geometria();
      const banners = await collage.medirBanners();
      await home.capturarEvidencia(cp, 2, 'banner a ancho completo', { elemento: collage.root });

      // T1 es un banner único.
      expect(banners.length, 'la variante T1 muestra un único banner').toBe(1);

      // Ancho completo de la pantalla y sin padding lateral: las dos mitades del esperado.
      expect(
        geo.x,
        `el componente arranca en el borde izquierdo de la pantalla (x=${geo.x})`,
      ).toBe(0);
      expect(
        geo.ancho,
        `el componente ocupa el ancho completo (${geo.ancho}px de ${geo.viewport}px de viewport)`,
      ).toBe(geo.viewport);
      expect(geo.paddingIzquierdo, 'el componente no deja padding a la izquierda').toBe(0);
      expect(geo.paddingDerecho, 'el componente no deja padding a la derecha').toBe(0);

      // Y el banner en sí, no solo su contenedor, llega de borde a borde.
      const banner = banners[0];
      expect(banner.x, `el banner arranca en x=${banner.x}`).toBe(0);
      expect(
        banner.ancho,
        `el banner ocupa el ancho completo (${banner.ancho}px de ${geo.viewport}px)`,
      ).toBe(geo.viewport);
      expect(banner.imagenCargada, `la imagen de "${banner.alt}" carga`).toBe(true);

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C83-D-005 · Clic en un banner del collage redirige a la URL configurada (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C83-D-005';
      test.setTimeout(240000);

      // Paso 1 — el collage en pantalla. El caso admite cualquier variante; se usa la única
      // configurada que esta HU cubre.
      const { home, collage } = await abrirCollage(page, T1);
      await home.capturarEvidencia(cp, 1, 'collage con su banner', { elemento: collage.root });

      // Paso 2 — pulsar un banner.
      const banner = (await collage.medirBanners())[0];
      const destino = banner.href;
      expect(destino, `el banner "${banner.alt}" tiene URL configurada`).toBeTruthy();
      await home.capturarEvidencia(cp, 2, `banner a pulsar: ${banner.alt}`, {
        elemento: collage.banners.first(),
      });

      await collage.banners.first().locator('a').first().click();
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(2000);

      // Paso 3 — el destino es el que el banner declara, no el que sugiere su nombre.
      const url = new URL(page.url());
      expect(
        url.pathname + url.search,
        `el clic en "${banner.alt}" lleva a su URL configurada (${destino})`,
      ).toBe(destino);
      await home.capturarEvidencia(cp, 3, 'destino cargado');

      await home.capturarEvidencia(cp);
    });

    test('TC-B2C83-D-009 · Error en la carga de imagen de un banner muestra imagen no disponible (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C83-D-009';
      test.setTimeout(240000);

      // Paso 1 — producir el error de carga. En este ambiente ninguna imagen del collage está
      // rota, así que se corta su petición: por identificador de archivo y no por URL exacta,
      // porque el <img> lleva srcset con varios anchos y basta con que cargue una variante.
      const preludio = await abrirCollage(page, T1);
      const urlImagen = await preludio.collage.urlDeImagen(0);
      const afectado = (await preludio.collage.medirBanners())[0].alt;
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
      const collage = new CollageBanners(page, T1);
      await collage.enfocar();
      await home.capturarEvidencia(cp, 2, 'collage con la imagen caida', {
        elemento: collage.root,
      });

      expect(
        peticionesCortadas,
        `se cortó la petición de la imagen de "${afectado}"`,
      ).toBeGreaterThan(0);

      // Paso 3 — el banner afectado. Se le da tiempo al estado de error en vez de medirlo de una
      // sola pasada: el reemplazo lo haría el componente al recibir el error de la imagen, no el
      // navegador al pintar, y una medición inmediata daría un falso negativo intermitente.
      const hueco = await collage
        .banners.first()
        .evaluate(async (s) => {
          const lee = () => ({
            hayImg: Boolean(s.querySelector('img')),
            imagenCargada: (() => {
              const i = s.querySelector('img') as HTMLImageElement | null;
              return Boolean(i && i.complete && i.naturalWidth > 0);
            })(),
            alto: Math.round(s.getBoundingClientRect().height),
            texto: (s.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 160),
          });
          for (let i = 0; i < 20; i++) {
            if (/imagen no disponible/i.test(lee().texto)) break;
            await new Promise((r) => setTimeout(r, 1000));
          }
          return lee();
        });
      await home.capturarEvidencia(cp, 3, 'banner con la imagen caida', {
        elemento: collage.banners.first(),
      });

      expect(
        hueco.imagenCargada,
        `la imagen de "${afectado}" no cargó, que es la condición del caso`,
      ).toBe(false);
      expect(
        hueco.alto,
        `el banner conserva su espacio (${hueco.alto}px) en vez de colapsar`,
      ).toBeGreaterThan(0);
      expect(
        hueco.texto,
        `el banner afectado muestra el estado "imagen no disponible" (el banner deja ` +
          `${hueco.hayImg ? 'el <img> roto en su sitio' : 'el hueco sin <img>'} y se lee: ` +
          `"${hueco.texto}")`,
      ).toMatch(/imagen no disponible/i);

      // El resto del collage. En T1 no hay más banners, así que la comprobación es sobre el
      // conjunto realmente presente y el `test()` no puede afirmar más que eso.
      const resto = (await collage.medirBanners()).slice(1);
      expect(
        resto.every((b) => b.imagenCargada),
        `el resto de los banners del collage conserva su imagen (${resto.length} banners)`,
      ).toBe(true);

      await home.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C83-M-001 · Presentacion T1 en Mobile: banner con padding lateral (Mobile)', async ({
      page,
    }) => {
      const cp = 'TC-B2C83-M-001';
      test.setTimeout(240000);

      // Paso 1 y 2 — el componente en variante T1, en Mobile.
      const { home, collage } = await abrirCollage(page, T1);
      await home.capturarEvidencia(cp, 1, 'collage en variante T1 en Mobile', {
        elemento: collage.root,
      });

      const geo = await collage.geometria();
      const banners = await collage.medirBanners();
      await home.capturarEvidencia(cp, 2, 'banner con padding lateral', { elemento: collage.root });

      expect(banners.length, 'la variante T1 muestra un único banner').toBe(1);

      // Lo contrario que en Desktop: aquí el banner sí deja margen a los lados.
      const banner = banners[0];
      const margenDerecho = geo.viewport - (banner.x + banner.ancho);
      expect(
        banner.x,
        `el banner deja padding a la izquierda (arranca en x=${banner.x} de ${geo.viewport}px)`,
      ).toBeGreaterThan(0);
      expect(
        margenDerecho,
        `el banner deja padding a la derecha (${margenDerecho}px hasta el borde)`,
      ).toBeGreaterThan(0);
      expect(
        banner.ancho,
        `el banner (${banner.ancho}px) no ocupa el ancho completo (${geo.viewport}px)`,
      ).toBeLessThan(geo.viewport);
      expect(banner.imagenCargada, `la imagen de "${banner.alt}" carga`).toBe(true);

      await home.capturarEvidencia(cp);
    });
  });
});

/* ------------------------------------------------------------------------------------------------
 * Corrida 2026-12-14 — los 18 TC que necesitan T2, T4 o T5.
 *
 * DEV solo trae T1 y T6 en el Home, así que los estados se arman en la página de prueba de Page
 * Designer `{PAGINA_COLLAGE}` (qa-bomba-v3), con un collage por estado, y se retiran al terminar.
 * Cada collage se reconoce por un texto propio (título o texto), porque hay varias instancias de
 * la misma variante en la página:
 *
 * | Collage | Variante | Lo que tiene                                           | Casos                      |
 * |---------|----------|--------------------------------------------------------|----------------------------|
 * | C1      | T2       | título izq., texto, fondo, "Mostrar todo", sin altura | D/M-002, D-010, 011, 013, 019, 020, 021 |
 * | C2      | T4 left  | sin título, 3 banners                                  | D/M-003, D-015, D-017      |
 * | C3      | T4 right | título y texto, 3 banners                              | D-016                      |
 * | C4      | T4       | sin orientación                                        | D-013                      |
 * | C5      | T5       | sin texto, banner 2 sin imagen Mobile, "Mostrar todo" | D/M-004, M-005, D-018, D-019 |
 * | C6      | T2       | un solo banner                                         | D-007                      |
 * | C7      | T4       | solo 2 banners (sin principal)                         | D-012                      |
 * | C8      | T2       | 2.º banner sin imagen                                  | D-006                      |
 *
 * Los pasos de Page Designer (configurar, publicar, invalidar caché y CDN) se hacen a mano; por
 * eso los tests se saltan si no se indica la fase: `QA_B83_FASE=a` (configuración inicial) o `b`
 * (C1 con "Mostrar todo" externo, título centrado y fondo vacío: la segunda mitad de D-019/020/021).
 * ---------------------------------------------------------------------------------------------- */

const FASE = process.env.QA_B83_FASE;
const TXT = {
  c1: 'QA texto del collage T2',
  c2: 'QA texto T4 izquierda sin titulo',
  c3: 'QA T4 derecha',
  c4: 'QA T4 sin orientacion',
  c5: 'QA T5 sin texto',
  c6: 'QA T2 un banner',
  c7: 'QA T4 sin principal',
  c8: 'QA T2 banner sin imagen',
};
const TOL = 2;

async function abrirPaginaCollage(page: Page, testData: Parameters<typeof token>[0]) {
  const base = token(testData, 'BASE_URL');
  const pagina = token(testData, 'PAGINA_COLLAGE');
  expect(base, '{BASE_URL} resuelto').toBeTruthy();
  expect(pagina, '{PAGINA_COLLAGE} resuelto').toBeTruthy();
  const url = new URL(`${pagina!.replace(/^\//, '')}?qa=${Date.now()}`, base!).toString();
  const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
  expect(r?.status(), `${url} responde`).toBe(200);
  await page.waitForTimeout(5000);
  // Los componentes y sus imágenes son lazy: bajar por tramos, no de un salto.
  for (let i = 0; i < 30; i++) {
    await page.mouse.wheel(0, 1000);
    await page.waitForTimeout(300);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1000);
}

async function verCollage(page: Page, variante: string, texto: string): Promise<CollageBanners> {
  const c = new CollageBanners(page, variante, texto);
  await expect(c.root, `collage ${variante} "${texto}" en la página`).toHaveCount(1, { timeout: 30000 });
  await c.root.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  return c;
}

const aprox = (v: number, esperado: number) => Math.abs(v - esperado) <= TOL;
/** El ancho de los banners es fluido (sigue a la grilla de 1280 menos la barra de scroll): ±10 px. El alto es fijo. */
const anchoFluido = (v: number, esperado: number) => Math.abs(v - esperado) <= 10;

/** Dónde arranca el contenido del Header: su botón visible más a la izquierda (el logo). */
async function margenDelHeader(page: Page): Promise<number> {
  return page.evaluate(() => Math.min(...[...document.querySelectorAll('header button')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0 && r.left > 0).map((r) => Math.round(r.left))));
}

test.describe('B2C-83 — Collage en la página de prueba (corrida 2026-12-14)', () => {
  test.skip(!FASE, 'requiere los collages de prueba en {PAGINA_COLLAGE}: correr con QA_B83_FASE=a|b');

  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C83-D-002 · Presentacion T2 en Desktop: 2 banners lado a lado (Desktop)', async ({ page, testData }) => {
      test.skip(FASE !== 'a', 'fase a');
      const cp = 'TC-B2C83-D-002';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T2', TXT.c1);
      await capturarEvidencia(page, cp, 1, 'pagina con el collage T2');
      const b = await c.cajasDeBanners();
      await capturarEvidencia(c.root, cp, 2, `2 banners de ${b.map((x) => `${x.ancho}x${x.alto}`).join(' y ')}`);
      expect(b, 'T2 trae 2 banners').toHaveLength(2);
      expect(aprox(b[0].ancho, b[1].ancho) && aprox(b[0].alto, b[1].alto), `mismo tamaño: ${JSON.stringify(b)}`).toBe(true);
      expect(b[0].y, 'en la misma fila').toBe(b[1].y);
      expect(b[0].x + b[0].ancho, 'el 1.º a la izquierda del 2.º').toBeLessThanOrEqual(b[1].x);
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C83-D-003 · Presentacion T4 en Desktop: banner principal + 2 medianos (Desktop)', async ({ page, testData }) => {
      test.skip(FASE !== 'a', 'fase a');
      const cp = 'TC-B2C83-D-003';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T4', TXT.c2);
      await capturarEvidencia(page, cp, 1, 'pagina con el collage T4 (orientacion izquierda)');
      const b = await c.cajasDeBanners();
      await capturarEvidencia(c.root, cp, 2, `principal ${b[0]?.ancho}x${b[0]?.alto} y medianos ${b.slice(1).map((x) => `${x.ancho}x${x.alto}`).join(', ')}`);
      expect(b, 'T4 trae principal + 2 medianos').toHaveLength(3);
      const [principal, m1, m2] = b;
      expect(principal.ancho, 'el principal es mayor que los medianos').toBeGreaterThan(m1.ancho + 100);
      expect(aprox(m1.ancho, m2.ancho), 'medianos del mismo tamaño').toBe(true);
      expect(principal.x + principal.ancho, 'principal a la izquierda (orientación configurada)').toBeLessThanOrEqual(m1.x);
      expect([principal.y, m1.y, m2.y], 'principal junto a los medianos, en la misma fila').toEqual([principal.y, principal.y, principal.y]);
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C83-D-004 · Presentacion T5 en Desktop: 4 banners horizontales (Desktop)', async ({ page, testData }) => {
      test.skip(FASE !== 'a', 'fase a');
      const cp = 'TC-B2C83-D-004';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T5', TXT.c5);
      await capturarEvidencia(page, cp, 1, 'pagina con el collage T5');
      const b = await c.cajasDeBanners();
      const medidas = b.map((x) => `${x.ancho}x${x.alto}`).join(', ');
      test.info().annotations.push({ type: 'medidas', description: medidas });
      await capturarEvidencia(c.root, cp, 2, `4 banners: ${medidas}`);
      expect(b, 'T5 trae 4 banners').toHaveLength(4);
      for (const x of b) expect(anchoFluido(x.ancho, 300) && aprox(x.alto, 420), `banner "${x.alt}" de 300x420: mide ${x.ancho}x${x.alto}`).toBe(true);
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C83-D-006 · Componente no se renderiza completo si falta un banner requerido (Desktop)', async ({ page, testData }) => {
      test.skip(FASE !== 'a', 'fase a');
      const cp = 'TC-B2C83-D-006';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T2', TXT.c8);
      const b = await c.cajasDeBanners();
      test.info().annotations.push({ type: 'banners', description: b.map((x) => x.alt).join(', ') });
      await capturarEvidencia(c.root, cp, 3, `T2 con el 2.o banner sin imagen: se muestran ${b.length} de 2`);
      expect(b.length, 'el collage no se renderiza completo: falta el banner sin imagen').toBeLessThan(2);
      expect(b.map((x) => x.alt), 'el banner sin imagen no aparece').not.toContain('QA T2 sin imagen');
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C83-D-007 · Componente no se renderiza si hay menos banners de los esperados segun la variante (Desktop)', async ({ page, testData }) => {
      test.skip(FASE !== 'a', 'fase a');
      const cp = 'TC-B2C83-D-007';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      // Control: el resto de los collages sí está, así que la ausencia no es una página vacía.
      await verCollage(page, 'T2', TXT.c1);
      const c = new CollageBanners(page, 'T2', TXT.c6);
      await capturarEvidencia(page, cp, 2, 'pagina de prueba (el T2 de un solo banner no aparece)', { fullPage: true } as never);
      expect(await c.renderizado(), 'el T2 configurado con 1 banner no se renderiza').toBe(false);
      await expect(page.getByText(TXT.c6, { exact: true }), 'ni su título').toHaveCount(0);
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C83-D-010 · Estructura comun: fondo a todo el ancho de pantalla y padding alineado al Header (Desktop)', async ({ page, testData }) => {
      test.skip(FASE !== 'a', 'fase a');
      const cp = 'TC-B2C83-D-010';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      const header = await margenDelHeader(page);
      const c = await verCollage(page, 'T2', TXT.c1);
      const lienzo = await c.lienzo.evaluate((e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), ancho: Math.round(r.width), fondo: getComputedStyle(e).backgroundColor, vp: document.documentElement.clientWidth }; });
      const tit = await c.alineacionDelTitulo();
      const b = await c.cajasDeBanners();
      test.info().annotations.push({ type: 'geometria', description: `lienzo ${JSON.stringify(lienzo)}; header ${header}; titulo x=${tit?.x}; banners x=${b.map((x) => x.x)}` });
      await capturarEvidencia(page, cp, 3, `fondo ${lienzo.fondo} de x=${lienzo.x} a ${lienzo.x + lienzo.ancho}`);
      expect(lienzo.fondo, 'color de fondo distinto de blanco').not.toBe('rgb(255, 255, 255)');
      expect(lienzo.x, 'el fondo arranca en el borde').toBe(0);
      expect(lienzo.ancho, 'y ocupa todo el ancho').toBe(lienzo.vp);
      expect(tit?.x, 'título alineado al padding del Header').toBe(header);
      expect(b[0].x, 'banners alineados al padding del Header').toBe(header);
      await capturarEvidencia(c.root, cp, 4, `titulo y banners en x=${header}, igual que el Header`);
    });

    test('TC-B2C83-D-011 · El collage es estatico: no se desliza ni rota automaticamente (Desktop)', async ({ page, testData }) => {
      test.skip(FASE !== 'a', 'fase a');
      const cp = 'TC-B2C83-D-011';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T2', TXT.c1);
      const antes = await c.huella();
      await capturarEvidencia(c.root, cp, 1, 'collage T2 al cargar');
      await page.waitForTimeout(10000);
      expect(await c.huella(), 'sin interactuar no rota en 10 s').toBe(antes);
      await capturarEvidencia(c.root, cp, 2, 'mismo contenido 10 s despues');
      const box = await c.root.boundingBox();
      await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await page.mouse.wheel(600, 0);
      await page.mouse.down();
      await page.mouse.move(box!.x + 100, box!.y + box!.height / 2, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(1000);
      expect(await c.huella(), 'el gesto horizontal no desplaza los banners').toBe(antes);
      await capturarEvidencia(c.root, cp, 3, 'tras intentar deslizar: sin desplazamiento');
      expect(await c.mecanismosDeSlider(), 'sin controles, indicadores ni slide-bar').toEqual({ swipers: 0, botones: 0, paginacion: 0, slideBar: 0 });
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C83-D-012 · T4 sin banner principal configurado: se muestran solo los 2 banners medianos (Desktop)', async ({ page, testData }) => {
      test.skip(FASE !== 'a', 'fase a');
      const cp = 'TC-B2C83-D-012';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      await verCollage(page, 'T4', TXT.c3);
      const c = new CollageBanners(page, 'T4', TXT.c7);
      const visto = await c.renderizado();
      test.info().annotations.push({ type: 'renderizado', description: String(visto) });
      await capturarEvidencia(page, cp, 3, visto ? 'T4 con solo 2 banners' : 'el T4 con solo 2 banners no aparece en la pagina');
      expect(visto, 'el T4 configurado sin banner principal se muestra con sus 2 medianos').toBe(true);
      const b = await c.cajasDeBanners();
      expect(b, 'los 2 medianos').toHaveLength(2);
      await capturarEvidencia(c.root, cp);
    });

    test('TC-B2C83-D-013 · Atributo opcional faltante (Alt text, Altura, Orientacion) aplica el valor por defecto (Desktop)', async ({ page, testData }) => {
      test.skip(FASE !== 'a', 'fase a');
      const cp = 'TC-B2C83-D-013';
      test.setTimeout(300000);
      await abrirPaginaCollage(page, testData);
      const t2 = await verCollage(page, 'T2', TXT.c1);
      const b = await t2.cajasDeBanners();
      await capturarEvidencia(t2.root, cp, 2, `T2 sin altura definida: ${b.map((x) => `${x.ancho}x${x.alto}`).join(', ')}`);
      for (const x of b) expect(aprox(x.alto, 320) && anchoFluido(x.ancho, 630), `Desktop: altura max 320 y ancho 630 (mide ${x.ancho}x${x.alto})`).toBe(true);
      const t4 = await verCollage(page, 'T4', TXT.c4);
      const b4 = await t4.cajasDeBanners();
      await capturarEvidencia(t4.root, cp, 3, 'T4 sin orientacion: principal a la izquierda');
      expect(b4[0].x + b4[0].ancho, 'T4 sin orientación: principal a la izquierda (default)').toBeLessThanOrEqual(b4[1].x);
      // Mobile: el mismo collage a 390 de ancho.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(2500);
      await t2.root.scrollIntoViewIfNeeded();
      const bm = await t2.cajasDeBanners();
      await capturarEvidencia(t2.root, cp, '2m', `Mobile T2 sin altura: ${bm.map((x) => `${x.ancho}x${x.alto}`).join(', ')}`);
      for (const x of bm) expect(aprox(x.alto, 350), `Mobile: altura max 350 (mide ${x.alto})`).toBe(true);
      await t4.root.scrollIntoViewIfNeeded();
      const b4m = await t4.cajasDeBanners();
      await capturarEvidencia(t4.root, cp, '3m', 'Mobile T4 sin orientacion: principal arriba');
      expect(b4m[0].y, 'Mobile: principal arriba (default)').toBeLessThan(b4m[1].y);
      test.info().annotations.push({ type: 'medidas', description: `T2 desktop ${b.map((x) => `${x.ancho}x${x.alto}`)}; mobile ${bm.map((x) => `${x.ancho}x${x.alto}`)}` });
      await capturarEvidencia(page, cp);
    });

    for (const [cp, texto, lado] of [
      ['TC-B2C83-D-015', TXT.c2, 'izquierda'],
      ['TC-B2C83-D-016', TXT.c3, 'derecha'],
    ] as const) {
      const titulo = lado === 'izquierda'
        ? 'T4 con orientacion Izquierda (Desktop) / Superior (Mobile): ubicacion del banner principal'
        : 'T4 con orientacion Derecha (Desktop) / Inferior (Mobile): ubicacion del banner principal';
      test(`${cp} · ${titulo} (Desktop)`, async ({ page, testData }) => {
        test.skip(FASE !== 'a', 'fase a');
        test.setTimeout(300000);
        await abrirPaginaCollage(page, testData);
        const c = await verCollage(page, 'T4', texto);
        const b = await c.cajasDeBanners();
        const principal = b.find((x) => /principal/i.test(x.alt))!;
        const medianos = b.filter((x) => x !== principal);
        await capturarEvidencia(c.root, cp, 2, `Desktop: principal a la ${lado}`);
        if (lado === 'izquierda') expect(principal.x + principal.ancho, 'principal a la izquierda de los medianos').toBeLessThanOrEqual(Math.min(...medianos.map((m) => m.x)));
        else expect(principal.x, 'principal a la derecha de los medianos').toBeGreaterThanOrEqual(Math.max(...medianos.map((m) => m.x + m.ancho)));
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(2500);
        await c.root.scrollIntoViewIfNeeded();
        const bm = await c.cajasDeBanners();
        const pm = bm.find((x) => /principal/i.test(x.alt))!;
        const mm = bm.filter((x) => x !== pm);
        await capturarEvidencia(c.root, cp, 3, `Mobile: principal ${lado === 'izquierda' ? 'arriba' : 'abajo'}`);
        if (lado === 'izquierda') expect(pm.y + pm.alto, 'Mobile: principal arriba de los medianos').toBeLessThanOrEqual(Math.min(...mm.map((m) => m.y)));
        else expect(pm.y, 'Mobile: principal debajo de los medianos').toBeGreaterThanOrEqual(Math.max(...mm.map((m) => m.y + m.alto)));
        await capturarEvidencia(page, cp);
      });
    }

    for (const [cp, texto, falta] of [
      ['TC-B2C83-D-017', TXT.c2, 'Titulo'],
      ['TC-B2C83-D-018', TXT.c5, 'Texto'],
    ] as const) {
      const titulo = `${falta} no configurado no se muestra y el resto del componente se ve normal`;
      test(`${cp} · ${titulo} (Desktop)`, async ({ page, testData }) => {
        test.skip(FASE !== 'a', 'fase a');
        test.setTimeout(240000);
        await abrirPaginaCollage(page, testData);
        const ref = await verCollage(page, 'T4', TXT.c3); // con título y texto
        const conAmbos = await ref.alturaDelEncabezado();
        const c = await verCollage(page, falta === 'Titulo' ? 'T4' : 'T5', texto);
        const enc = await c.alturaDelEncabezado();
        const b = await c.cajasDeBanners();
        const tieneTitulo = (await c.root.locator('h1, h2, h3').count()) > 0;
        const tieneTexto = (await c.root.locator('p').filter({ hasText: /\S/ }).count()) > 0;
        test.info().annotations.push({ type: 'encabezado', description: `${enc}px vs ${conAmbos}px con titulo y texto` });
        await capturarEvidencia(c.root, cp, 2, `sin ${falta}: encabezado de ${enc}px (con titulo y texto: ${conAmbos}px)`);
        if (falta === 'Titulo') {
          expect(tieneTitulo, 'no se muestra título').toBe(false);
          expect(tieneTexto, 'el texto sí').toBe(true);
        } else {
          expect(tieneTexto, 'no se muestra texto').toBe(false);
          expect(tieneTitulo, 'el título sí').toBe(true);
        }
        expect(enc, 'sin espacio vacío en lugar del elemento faltante').toBeLessThan(conAmbos - 15);
        expect(b.length, 'los banners se muestran normalmente').toBe(falta === 'Titulo' ? 3 : 4);
        await capturarEvidencia(page, cp);
      });
    }

    test('TC-B2C83-D-019 · Clic en Mostrar todo redirige a la URL interna o externa configurada (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C83-D-019';
      test.setTimeout(240000);
      const destino = token(testData, FASE === 'a' ? 'URL_MOSTRAR_TODO_INTERNA' : 'URL_MOSTRAR_TODO_EXTERNA')!;
      await abrirPaginaCollage(page, testData);
      // La precondición pide la variante T5 (CA6: "URL interna o externa").
      const c = await verCollage(page, 'T5', TXT.c5);
      const paso = FASE === 'a' ? 4 : 7;
      await expect(c.mostrarTodo, `"Mostrar todo" visible con ${destino}`).toBeVisible({ timeout: 15000 }).catch(async (e) => { await capturarEvidencia(c.root, cp, paso - 1, `T5 sin "Mostrar todo" (configurado ${destino})`); throw e; });
      expect(await c.mostrarTodo.getAttribute('href'), `apunta a ${destino}`).toBe(destino);
      await capturarEvidencia(c.root, cp, paso - 1, `"Mostrar todo" configurado con ${destino}`);
      const popup = page.context().waitForEvent('page', { timeout: 5000 }).catch(() => null);
      await c.mostrarTodo.click();
      const nueva = await popup;
      const donde = nueva ?? page;
      await donde.waitForLoadState('domcontentloaded', { timeout: 60000 }).catch(() => {});
      await donde.waitForTimeout(3000);
      test.info().annotations.push({ type: `fase ${FASE}`, description: `abre ${donde.url()}${nueva ? ' (pestaña nueva)' : ''}` });
      await capturarEvidencia(donde, cp, paso, `tras el clic: ${donde.url()}`);
      if (FASE === 'a') expect(new URL(donde.url()).pathname, 'abre la URL interna dentro del sitio').toBe(new URL(destino).pathname);
      else expect(new URL(donde.url()).hostname, 'abre la URL externa').toMatch(/(^|\.)smu\.cl$/);
    });

    test('TC-B2C83-D-020 · Posicion del titulo Izquierda y Centrado se refleja en el componente (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C83-D-020';
      test.setTimeout(240000);
      const tituloEsperado = token(testData, 'TITULO_COLLAGE')!;
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T2', TXT.c1);
      const a = (await c.alineacionDelTitulo())!;
      test.info().annotations.push({ type: `fase ${FASE}`, description: JSON.stringify(a) });
      expect(a.titulo, 'título configurado').toBe(tituloEsperado);
      if (FASE === 'a') {
        await capturarEvidencia(c.root, cp, 4, `Izquierda: titulo en x=${a.x}, banners en x=${a.contenidoX}`);
        expect(a.x, 'alineado a la izquierda, al margen de los banners').toBe(a.contenidoX);
      } else {
        await capturarEvidencia(c.root, cp, 7, `Centrado: centro del titulo ${a.centro}, del componente ${a.centroComponente}`);
        expect(Math.abs(a.centro - a.centroComponente), 'centrado en el componente').toBeLessThanOrEqual(TOL);
      }
    });

    test('TC-B2C83-D-021 · Fondo del layout muestra el color hexadecimal configurado y, sin color, el fondo blanco (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C83-D-021';
      test.setTimeout(240000);
      const hex = FASE === 'a' ? token(testData, 'COLOR_FONDO_HEX')! : '#FFFFFF';
      const rgb = `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T2', TXT.c1);
      const fondo = () => c.lienzo.evaluate((e) => getComputedStyle(e).backgroundColor);
      await expect.poll(fondo, { timeout: 30000, message: `fondo ${hex}` }).toBe(rgb);
      test.info().annotations.push({ type: `fase ${FASE}`, description: await fondo() });
      await expect(c.titulo).toBeVisible();
      expect(await c.cajasDeBanners(), 'el resto del componente se muestra normalmente').toHaveLength(2);
      await capturarEvidencia(c.root, cp, FASE === 'a' ? 4 : 7, FASE === 'a' ? `fondo ${hex}` : 'sin color: fondo blanco');
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);
    test.skip(FASE !== 'a', 'fase a');

    test('TC-B2C83-M-002 · Presentacion T2 en Mobile: 2 banners apilados verticalmente (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C83-M-002';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T2', TXT.c1);
      const b = await c.cajasDeBanners();
      test.info().annotations.push({ type: 'banners', description: JSON.stringify(b.map(({ x, y, ancho, alto }) => ({ x, y, ancho, alto }))) });
      await capturarEvidencia(c.root, cp, 2, `banners en ${b.map((x) => `(${x.x},${x.y}) ${x.ancho}x${x.alto}`).join(' y ')}`);
      expect(b, 'T2 trae 2 banners').toHaveLength(2);
      expect(b[1].y, 'el 2.º banner va debajo del 1.º (apilados verticalmente)').toBeGreaterThanOrEqual(b[0].y + b[0].alto);
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C83-M-003 · Presentacion T4 en Mobile: banner principal + 2 medianos (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C83-M-003';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T4', TXT.c2);
      const b = await c.cajasDeBanners();
      await capturarEvidencia(c.root, cp, 2, `principal ${b[0].ancho}x${b[0].alto} arriba; medianos ${b.slice(1).map((x) => `${x.ancho}x${x.alto}`).join(', ')}`);
      expect(b).toHaveLength(3);
      const [p, m1, m2] = b;
      expect(p.y + p.alto, 'principal arriba (orientación configurada)').toBeLessThanOrEqual(Math.min(m1.y, m2.y));
      expect(m1.y, 'medianos juntos en una fila').toBe(m2.y);
      expect(p.ancho, 'principal más ancho que los medianos').toBeGreaterThan(m1.ancho + 100);
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C83-M-004 · Presentacion T5 en Mobile: 4 banners horizontales (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C83-M-004';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T5', TXT.c5);
      const b = await c.cajasDeBanners();
      const medidas = b.map((x) => `${x.ancho}x${x.alto}`).join(', ');
      await capturarEvidencia(c.root, cp, 2, `4 banners: ${medidas}`);
      expect(b).toHaveLength(4);
      for (const x of b) expect(aprox(x.ancho, 173) && aprox(x.alto, 250), `banner "${x.alt}" de 173x250: ${x.ancho}x${x.alto}`).toBe(true);
      // La fila es más ancha que la pantalla: los dos últimos se ven desplazándola.
      const fila = c.root.locator('a img').first().locator('xpath=ancestor::div[contains(@class,"css-")][1]/..');
      const ultimo = c.root.locator('a img').last();
      await ultimo.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1000);
      await expect(ultimo, 'el 4.º banner se alcanza desplazando la fila').toBeInViewport();
      await capturarEvidencia(c.root, cp, '2b', 'fila desplazada: 3.o y 4.o banner');
      void fila;
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C83-M-005 · Banner sin imagen Mobile usa la imagen Desktop en Mobile (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C83-M-005';
      test.setTimeout(240000);
      await abrirPaginaCollage(page, testData);
      const c = await verCollage(page, 'T5', TXT.c5);
      const b = await c.cajasDeBanners();
      test.info().annotations.push({ type: 'imagenes', description: b.map((x) => `${x.alt}: ${x.archivo}`).join('; ') });
      const sinMobile = b.find((x) => /solo desktop/i.test(x.alt))!;
      await capturarEvidencia(c.root, cp, 2, `"${sinMobile.alt}" muestra ${sinMobile.archivo}`);
      expect(sinMobile.archivo, 'usa la imagen Desktop configurada').toBe('cob-parrilla-2.png');
      expect(aprox(sinMobile.ancho, 173) && aprox(sinMobile.alto, 250), 'sin espacios vacíos: misma caja que el resto').toBe(true);
      const otros = b.filter((x) => x !== sinMobile);
      expect(otros.every((x) => x.archivo === 'cob-parrilla-5.png'), 'el resto usa su imagen Mobile').toBe(true);
      await capturarEvidencia(page, cp);
    });
  });
});
