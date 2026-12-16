import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { HomePage } from './pages/HomePage';
import { CarruselCircular } from './pages/CarruselCircular';

/**
 * B2C-191 — Popular Categories Layout + imagen circular con título slider (Nativo).
 *
 * Están aquí los 3 TC web que se pudieron ejecutar. De los 11 de la planilla, 4 son `-BM-` y
 * quedan `Fuera de alcance` —se configuran desde Page Designer, que no se conduce con
 * Playwright—, y otros 4 quedaron `Bloqueado` antes de generar su `test()`:
 *
 * - **D-003** necesita el componente restringido a una región/comuna y usuarios dentro y fuera de
 *   esa segmentación. La restricción se define en Page Designer y su fila declara solo
 *   `{BASE_URL}`; además, en este ambiente el Home es idéntico para invitado y para usuario
 *   logueado, sin ningún componente segmentado sobre el que verificarlo.
 * - **D-004, D-005 y D-006** traen el resultado esperado como "Pendiente de definir": la propia
 *   planilla anota que la HU no tiene un CA que cubra el desborde de tiles, la publicación sin
 *   ningún tile ni el error de carga de imagen. Sin esperado no hay con qué comparar.
 *
 * **El componente que certifica esta HU es el mismo que certifica la B2C-72**: la instancia
 * `tb-categorias-hp` del Home, titulada "Categorías destacadas", con 7 tiles. Por eso se reutiliza
 * el Page Object `CarruselCircular` en vez de escribir otro. Lo que cambia entre las dos historias
 * es cómo describen su presentación —B2C-72 habla de un slider con N imágenes por slide; B2C-191,
 * de una disposición horizontal en Desktop y una grilla 3x2 en Mobile—, así que cada `test()`
 * compara contra lo que pide su propia fila.
 */

/** El título con el que este ambiente tiene instanciado el componente en el Home. */
const TITULO_DEL_COMPONENTE = /categor[ií]as destacadas/i;

test.describe('B2C-191 — Popular Categories Layout + imagen circular', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C191-D-001 · Presentacion en Desktop: banners en fila horizontal (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C191-D-001';
      test.setTimeout(180000);

      const home = new HomePage(page);
      await home.goto();
      await home.recorrerCompleto();
      await home.capturarEvidencia(cp, 1, 'Home cargado en Desktop');

      const componente = new CarruselCircular(page, TITULO_DEL_COMPONENTE);
      await componente.enfocar();
      await expect(componente.encabezado, 'el componente está presente').toBeVisible();

      // Paso 2 — título centrado y banners circulares dispuestos horizontalmente.
      expect(await componente.tituloCentrado(), 'el título va centrado').toBe(true);

      const tiles = await componente.medirTiles();
      expect(tiles.length, 'el componente trae banners').toBeGreaterThan(0);
      for (const t of tiles) {
        expect(t.nombre, 'cada banner muestra su nombre debajo de la imagen').not.toBe('');
        expect(t.radio, `el banner "${t.nombre}" es circular (radio ${t.radio})`).not.toBe('0px');
      }
      await home.capturarEvidencia(cp, 2, 'titulo y banners circulares en Desktop', {
        elemento: componente.root,
      });

      // "De forma horizontal": todos los banners comparten una única fila.
      const disposicion = await componente.disposicion();
      expect(
        disposicion.filas,
        `los banners se disponen en una sola fila horizontal (quedaron en ${disposicion.filas}: ${disposicion.porFila.join(' + ')})`,
      ).toBe(1);

      // eslint-disable-next-line no-console
      console.log(
        `[${cp}] ${tiles.length} banners en ${disposicion.filas} fila(s); tamaño: ${tiles[0].ancho}x${tiles[0].alto} px`,
      );
      await home.capturarEvidencia(cp);
    });

    test('TC-B2C191-D-002 · Clic en un banner circular redirige a la categoria configurada (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-B2C191-D-002';
      test.setTimeout(180000);

      const home = new HomePage(page);
      await home.goto();
      await home.recorrerCompleto();

      const componente = new CarruselCircular(page, TITULO_DEL_COMPONENTE);
      await componente.enfocar();
      await home.capturarEvidencia(cp, 1, 'componente visible en el Home', {
        elemento: componente.root,
      });

      // El destino se lee del propio banner: su nombre visible es el "Custom display name" del
      // CA4 y no tiene por qué coincidir con el de la categoría ("Orgánico" lleva a
      // frutas-y-verduras), así que comparar el texto contra la URL daría un falso negativo.
      const destino = await componente.destinoDelTile(0);
      const nombre = (await componente.medirTiles())[0].nombre;
      await componente.abrirTile(0);

      expect(
        new URL(page.url()).pathname,
        `el clic en el banner "${nombre}" lleva a la categoría que tiene configurada`,
      ).toBe(destino);
      await home.capturarEvidencia(cp, 3, 'categoria destino cargada');
      await home.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C191-M-001 · Presentacion en Mobile: banners en grilla 3x2 (Mobile)', async ({
      page,
    }) => {
      const cp = 'TC-B2C191-M-001';
      test.setTimeout(180000);

      const home = new HomePage(page);
      await home.goto();
      await home.recorrerCompleto();
      await home.capturarEvidencia(cp, 1, 'Home cargado en Mobile');

      const componente = new CarruselCircular(page, TITULO_DEL_COMPONENTE);
      await componente.enfocar();
      await expect(componente.encabezado, 'el componente está presente en Mobile').toBeVisible();

      // Paso 2 — título centrado y banners circulares.
      expect(await componente.tituloCentrado(), 'el título va centrado').toBe(true);

      const tiles = await componente.medirTiles();
      expect(tiles.length, 'el componente trae banners').toBeGreaterThan(0);
      for (const t of tiles) {
        expect(t.nombre, 'cada banner muestra su nombre debajo de la imagen').not.toBe('');
        expect(t.radio, `el banner "${t.nombre}" es circular (radio ${t.radio})`).not.toBe('0px');
      }
      await home.capturarEvidencia(cp, 2, 'titulo y banners circulares en Mobile', {
        elemento: componente.root,
      });

      // El resultado esperado de esta fila: una grilla de 3 columnas por 2 filas. La medición va
      // al final y con su detalle en el mensaje, para que la evidencia muestre lo que sí se
      // cumplió antes de que el caso pueda romperse, y para que el fallo diga qué se renderizó.
      const disposicion = await componente.disposicion();
      const carril = await componente.carril();
      // eslint-disable-next-line no-console
      console.log(
        `[${cp}] ${tiles.length} banners en ${disposicion.filas} fila(s) de ${disposicion.porFila.join(' + ')}; ` +
          `tamaño ${tiles[0].ancho}x${tiles[0].alto} px; carril deslizable: ${carril.desplazable} ` +
          `(${carril.ancho} px de contenido sobre ${carril.visible} visibles)`,
      );

      expect(
        disposicion.filas,
        `los banners se disponen en una grilla de 2 filas; se renderizaron ${disposicion.filas} fila(s) de ${disposicion.porFila.join(' + ')} banners` +
          (carril.desplazable
            ? `, en un carril deslizable horizontalmente (${carril.ancho} px de contenido sobre ${carril.visible} visibles)`
            : ''),
      ).toBe(2);
      expect(
        disposicion.porFila[0],
        'la primera fila de la grilla muestra 3 banners',
      ).toBe(3);
      await home.capturarEvidencia(cp);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// Corrida 2026-12-14 — D-007, D-008, D-009, M-002 y M-003.
//
// Los cinco piden el componente configurado de una forma que el Home de DEV no tiene, así que se
// armaron en la página de prueba `{PAGINA_POPULAR_CATEGORIES}` (qa-bomba-v3) desde Page Designer,
// con autorización de la usuaria, y se retiraron al terminar:
//   - "QA Popular un tile": un solo Round Category Tile → panaderia-y-pasteleria, Custom display
//     name "Panadería y Ñoquis", image size 120 (D-007, D-008, D-009).
//   - "QA Popular grilla nueve": 9 tiles, Modo mobile = grid (M-002).
//   - "QA Popular carrusel nueve": 9 tiles, Modo mobile = carousel (M-003).
// Cada layout se ubica por su título, que es el ancla estable del POM `CarruselCircular`.
// ---------------------------------------------------------------------------------------------

const LAYOUT_UN_TILE = 'QA Popular un tile';
const LAYOUT_GRILLA = 'QA Popular grilla nueve';
const LAYOUT_CARRUSEL = 'QA Popular carrusel nueve';
/** El Custom display name configurado en el tile, y su categoría enlazada (que se llama distinto). */
const NOMBRE_CONFIGURADO = 'Panadería y Ñoquis';
const CATEGORIA_DEL_TILE = '/category/panaderia-y-pasteleria';
/** El "image size" configurado en el Round Category Tile, en px. */
const IMAGE_SIZE = 120;

async function abrirPaginaDePrueba(
  page: import('@playwright/test').Page,
  testData: Parameters<typeof token>[0],
): Promise<HomePage> {
  const url = token(testData, 'PAGINA_POPULAR_CATEGORIES');
  expect(url, '{PAGINA_POPULAR_CATEGORIES} declarado y con valor').toBeTruthy();
  await page.goto(url as string, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const pagina = new HomePage(page);
  await pagina.recorrerCompleto();
  return pagina;
}

test.describe('B2C-191 — Popular Categories Layout configurado (corrida 2026-12-14)', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C191-D-007 · El tile muestra el Custom Display Name configurado (con tildes y ñ) debajo de la imagen (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C191-D-007';
      test.setTimeout(180000);
      const pagina = await abrirPaginaDePrueba(page, testData);
      await pagina.capturarEvidencia(cp, 1, 'pagina con el componente en Desktop');

      const componente = new CarruselCircular(page, LAYOUT_UN_TILE);
      await componente.enfocar();
      const [tile] = await componente.medirTiles();
      await pagina.capturarEvidencia(cp, 2, 'tile configurado', { elemento: componente.root });

      // Paso 3 — el nombre debajo de la imagen es el configurado, carácter a carácter.
      const debajo = await componente.tiles.first().evaluate((a) => {
        const img = a.querySelector('img')!;
        const yImg = img.getBoundingClientRect().bottom;
        const textos = [...a.querySelectorAll('*')].filter(
          (e) => e.children.length === 0 && (e.textContent ?? '').trim() !== '',
        );
        return textos.map((e) => ({ t: (e.textContent ?? '').trim(), debajo: e.getBoundingClientRect().top >= yImg - 1 }));
      });
      test.info().annotations.push({ type: 'observado', description: `Texto del tile: ${JSON.stringify(debajo)}; href ${tile.href}` });
      expect(debajo.map((d) => d.t), 'el tile muestra exactamente el Custom display name').toEqual([NOMBRE_CONFIGURADO]);
      expect(debajo[0].debajo, 'el nombre va debajo de la imagen circular').toBe(true);
      expect(tile.href, 'el tile enlaza a una categoría con otro nombre (panaderia-y-pasteleria)').toBe(CATEGORIA_DEL_TILE);
      await expect(componente.root, 'no se muestra el nombre de la categoría enlazada').not.toContainText('Panadería y Pastelería');
      await pagina.capturarEvidencia(cp, 3, 'nombre Panaderia y Noquis debajo de la imagen', { elemento: componente.root });
    });

    test('TC-B2C191-D-008 · El tile muestra la imagen circular configurada con el Image size definido (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C191-D-008';
      test.setTimeout(180000);
      const pagina = await abrirPaginaDePrueba(page, testData);
      await pagina.capturarEvidencia(cp, 1, 'pagina con el componente en Desktop');

      const componente = new CarruselCircular(page, LAYOUT_UN_TILE);
      await componente.enfocar();
      await pagina.capturarEvidencia(cp, 2, 'tile configurado', { elemento: componente.root });

      // Paso 3 — la imagen es la configurada, circular y del tamaño definido.
      const img = await componente.tiles.first().locator('img').evaluate((i: HTMLImageElement) => ({
        src: i.currentSrc || i.src,
        cargada: i.complete && i.naturalWidth > 0,
      }));
      const [tile] = await componente.medirTiles();
      test.info().annotations.push({
        type: 'observado',
        description: `Imagen ${img.src.replace(/\?.*$/, '')} · renderizada ${tile.ancho}x${tile.alto} px · radio del envoltorio ${tile.radio}`,
      });
      expect(img.cargada, 'la imagen carga').toBe(true);
      expect(img.src, 'es la imagen configurada en el tile').toContain('/images/categories/panaderia-y-pasteleria.png');
      expect(tile.radio, 'la imagen se recorta en círculo').not.toBe('0px');
      expect(tile.ancho, `ancho = Image size (${IMAGE_SIZE} px)`).toBe(IMAGE_SIZE);
      expect(tile.alto, `alto = Image size (${IMAGE_SIZE} px)`).toBe(IMAGE_SIZE);
      await pagina.capturarEvidencia(cp, 3, `imagen circular de ${IMAGE_SIZE} px`, { elemento: componente.tiles.first() });
    });

    test('TC-B2C191-D-009 · Layout con un solo Round Category Tile se muestra correctamente (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C191-D-009';
      test.setTimeout(180000);
      const pagina = await abrirPaginaDePrueba(page, testData);
      await pagina.capturarEvidencia(cp, 1, 'pagina con el componente en Desktop');

      const componente = new CarruselCircular(page, LAYOUT_UN_TILE);
      await componente.enfocar();

      // Paso 2 — título centrado y un único tile, con imagen circular y nombre, sin huecos.
      expect(await componente.tituloCentrado(), 'el título va centrado').toBe(true);
      const tiles = await componente.medirTiles();
      expect(tiles.length, 'el layout tiene un único tile').toBe(1);
      expect(tiles[0].nombre, 'el tile muestra su nombre').toBe(NOMBRE_CONFIGURADO);
      expect(tiles[0].radio, 'la imagen es circular').not.toBe('0px');
      const centrado = await componente.root.evaluate((s) => {
        const a = s.querySelector('a[href^="/category/"]')!.getBoundingClientRect();
        const caja = s.getBoundingClientRect();
        return { desvio: Math.round(a.left + a.width / 2 - (caja.left + caja.width / 2)) };
      });
      test.info().annotations.push({ type: 'observado', description: `Tile único de ${tiles[0].ancho}x${tiles[0].alto} px, desvío respecto del centro: ${centrado.desvio} px` });
      expect(Math.abs(centrado.desvio), 'el único tile queda centrado, sin espacios vacíos a un lado').toBeLessThanOrEqual(4);
      await pagina.capturarEvidencia(cp, 2, 'titulo centrado y tile unico', { elemento: componente.root });

      // Paso 3 — el clic lleva a su categoría configurada.
      const destino = await componente.destinoDelTile(0);
      await componente.abrirTile(0);
      expect(new URL(page.url()).pathname, 'el clic redirige a la categoría configurada').toBe(destino);
      await pagina.capturarEvidencia(cp, 3, 'categoria destino cargada');
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C191-M-002 · Mobile: componente configurado como grilla con mas de 6 tiles agrega filas de 2 columnas (Mobile)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C191-M-002';
      test.setTimeout(180000);
      const pagina = await abrirPaginaDePrueba(page, testData);
      await pagina.capturarEvidencia(cp, 1, 'pagina con el componente en Mobile');

      const componente = new CarruselCircular(page, LAYOUT_GRILLA);
      await componente.enfocar();
      // Paso 2 — scroll vertical por el componente.
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(800);
      await componente.encabezado.scrollIntoViewIfNeeded();

      // Paso 3 — cuántos tiles hay y cómo se reparten.
      const tiles = await componente.medirTiles();
      const disp = await componente.disposicion();
      const carril = await componente.carril();
      const flechas = await componente.root.getByRole('button', { name: /siguiente|anterior|next|prev/i }).filter({ visible: true }).count();
      test.info().annotations.push({
        type: 'observado',
        description: `${disp.tiles} tiles en ${disp.filas} filas (${disp.porFila.join(' + ')}); scroll horizontal: ${carril.desplazable ? 'sí' : 'no'}; flechas visibles: ${flechas}`,
      });
      await pagina.capturarEvidencia(cp, 3, 'disposicion de los 9 tiles', { elemento: componente.root });
      expect(tiles.length, 'están los 9 tiles').toBe(9);
      expect(carril.desplazable, 'sin scroll horizontal').toBe(false);
      expect(flechas, 'sin flechas').toBe(0);
      expect.soft(disp.porFila, 'grilla de 2 columnas en 5 filas (2+2+2+2+1)').toEqual([2, 2, 2, 2, 1]);

      // Paso 4 — el último tile redirige a su categoría.
      const ultimo = tiles.length - 1;
      const destino = await componente.destinoDelTile(ultimo);
      await componente.abrirTile(ultimo);
      expect(new URL(page.url()).pathname, 'el último tile redirige a su categoría').toBe(destino);
      await pagina.capturarEvidencia(cp, 4, 'categoria del ultimo tile');
    });

    test('TC-B2C191-M-003 · Mobile: componente no configurado como grilla se muestra como carrusel deslizable (Mobile)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C191-M-003';
      test.setTimeout(180000);
      const pagina = await abrirPaginaDePrueba(page, testData);
      await pagina.capturarEvidencia(cp, 1, 'pagina con el componente en Mobile');

      const componente = new CarruselCircular(page, LAYOUT_CARRUSEL);
      await componente.enfocar();

      // Paso 2 — una sola fila horizontal que desborda: carrusel.
      const disp = await componente.disposicion();
      const carril = await componente.carril();
      const visiblesAntes = await componente.tilesVisibles();
      const flechas = await componente.root.getByRole('button', { name: /siguiente|anterior|next|prev/i }).filter({ visible: true }).count();
      await pagina.capturarEvidencia(cp, 2, 'tiles en una fila horizontal', { elemento: componente.root });
      expect(disp.tiles, 'están los 9 tiles').toBe(9);
      expect(disp.filas, 'una sola fila horizontal').toBe(1);
      expect(carril.desplazable, 'la fila es deslizable').toBe(true);

      // Paso 3 — deslizar hasta el final destapa todos los tiles.
      expect(await componente.marcarCarril(), 'el carril se puede ubicar').toBe(true);
      const vistos = new Set(visiblesAntes);
      for (let i = 0; i < 12; i++) {
        await componente.deslizarConRueda(300);
        (await componente.tilesVisibles()).forEach((n) => vistos.add(n));
        const c = await componente.carril();
        if (c.scrollLeft >= c.maximo - 2) break;
      }
      const final = await componente.carril();
      const todos = (await componente.medirTiles()).map((t) => t.nombre);
      test.info().annotations.push({
        type: 'observado',
        description: `Al inicio se ven ${visiblesAntes.length} tiles (${visiblesAntes.join(', ')}); el carril llegó a ${final.scrollLeft}/${final.maximo} px; flechas visibles: ${flechas}. Desplazado con la rueda horizontal (input de puntero), porque los eventos táctiles sintéticos no mueven un scroller nativo.`,
      });
      await pagina.capturarEvidencia(cp, 3, 'carrusel deslizado hasta el ultimo tile', { elemento: componente.root });
      expect(final.scrollLeft, 'el carril llega al final').toBeGreaterThanOrEqual(final.maximo - 2);
      expect([...vistos].sort(), 'al deslizar se llega a todos los tiles').toEqual([...todos].sort());

      // Paso 4 — el último tile redirige a su categoría.
      const ultimo = todos.length - 1;
      const destino = await componente.destinoDelTile(ultimo);
      await componente.tiles.nth(ultimo).click();
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(1500);
      expect(new URL(page.url()).pathname, 'el último tile redirige a su categoría').toBe(destino);
      await pagina.capturarEvidencia(cp, 4, 'categoria del ultimo tile');
    });
  });
});
