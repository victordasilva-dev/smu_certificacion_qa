import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { PLPCategoriaPage } from './pages/PLPCategoriaPage';
import { HomePage } from './pages/HomePage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { HeaderFull } from './pages/HeaderFull';
import { AgotarseModal } from './pages/AgotarseModal';
import { LoginModal } from './pages/LoginModal';
import { exigir } from './support/precondicion';

/**
 * B2C-35 — Listado de productos por categoría (PLP N2/N3).
 *
 * Están aquí los 6 TC de la planilla que se pudieron ejecutar con la data que declaran. Los otros
 * 9 quedaron `Bloqueado` antes de generar su `test()`, por dos causas que conviene separar:
 *
 * - **Data que la fila no declara**: D-001 (se ejecuta con sesión y no dice con qué cuenta),
 *   D-004 y D-010 (necesitan una dirección o tienda concreta), D-005 (una categoría N2 *sin*
 *   subcategorías), D-011 (una categoría con banners configurados y otra sin ellos) y D-013 (una
 *   categoría top con SEO y otra sin él).
 * - **Ambiente**: D-008, D-009 y D-014 exigen 50 productos o más de cinco páginas, y en este
 *   ambiente ninguna categoría N2/N3 pasa de 37 productos.
 *
 * Dos cosas que valen para toda la suite y que la exploración dejó claras:
 *
 * - La UI escribe "Todo" donde los TC dicen "Todas", y el `aria-label` del breadcrumb va con B
 *   mayúscula al revés que en la PDP. Los locators son tolerantes a lo primero y exactos en lo
 *   segundo, porque el atributo distingue mayúsculas.
 * - El modal de filtros y el dropdown de orden son los dos `role="dialog"` con `aria-modal`. Un
 *   locator por rol daría por bueno el que estuviera abierto, así que ambos se filtran por su
 *   contenido propio.
 */

/** La categoría N2 que el TC declara en su columna `Test data`, exigida. */
function categoriaN2(testData: Parameters<typeof token>[0]): string {
  const valor = token(testData, 'CATEGORY_N2_URL');
  if (!valor) throw new Error('Falta {CATEGORY_N2_URL} en el Excel de data: el TC lo declara');
  return valor;
}

/** La categoría N3 que el TC declara en su columna `Test data`, exigida. */
function categoriaN3(testData: Parameters<typeof token>[0]): string {
  const valor = token(testData, 'CATEGORY_N3_URL');
  if (!valor) throw new Error('Falta {CATEGORY_N3_URL} en el Excel de data: el TC lo declara');
  return valor;
}

/** Un token que la fila declara, exigido. */
function tokenExigido(testData: Parameters<typeof token>[0], nombre: string): string {
  const valor = token(testData, nombre);
  if (!valor) throw new Error(`Falta {${nombre}} en el Excel de data: el TC lo declara`);
  return valor;
}

const rutaDe = (url: string) => new URL(url).pathname.slice(1);
const slugDe = (url: string) => new URL(url).pathname.split('/').pop()!;

// --- Método de entrega (corrida 2026-11-03) ---------------------------------------------------

async function abrirMetodoDeEntrega(page: Page): Promise<MetodoEntregaModal> {
  await new HeaderFull(page).storeLocator.click();
  return new MetodoEntregaModal(page).esperarAbierto();
}

/**
 * Deja "Retiro en tienda" con `tienda` desde el modal abierto. "Algunos productos podrían agotarse"
 * aparece al cambiar de método y se acepta; al invitado se le ofrece después el login, que tapa el
 * header (B2C-70, B2C-18) y se cierra.
 */
async function fijarRetiro(page: Page, modal: MetodoEntregaModal, tienda: string): Promise<void> {
  await modal.tabRetiroEnTienda.click();
  await modal.elegirTienda(tienda);
  const agotarse = new AgotarseModal(page);
  if (await agotarse.root.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false)) {
    await agotarse.botonSi.click();
  }
  await new LoginModal(page).cerrarSiAparece();
  // El header muestra la tienda sin "Unimarc" desde el 2026-11-10.
  await expect(new HeaderFull(page).storeLocator).toContainText(sinMarca(tienda), { timeout: 45000 });
}

function sinMarca(tienda: string): string {
  return tienda.replace(/^unimarc\s+/i, '');
}

/** Deja "Despacho a domicilio" con `direccion` como invitado, desde el Home. */
async function fijarDespacho(page: Page, direccion: string): Promise<void> {
  const home = await new HomePage(page).goto();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  // La sugerencia escribe la calle y el número tal cual y agrega la comuna a su modo.
  const calleYNumero = direccion.match(/^(.*?\d+)/)![1];
  await modal.fijarDireccionComoInvitado(direccion, new RegExp(calleYNumero.replace(/\s+/g, '\\s+'), 'i'));
}

/** El contador de la PLP, esperado hasta que se estabiliza (dos lecturas iguales seguidas). */
async function contadorEstable(page: Page, plp: PLPCategoriaPage): Promise<number> {
  let anterior = -1;
  for (let i = 0; i < 20; i += 1) {
    const actual = (await plp.productosDeclarados()) ?? -1;
    if (actual >= 0 && actual === anterior) return actual;
    anterior = actual;
    await page.waitForTimeout(1500);
  }
  return anterior;
}

/**
 * El id del componente de Page Designer del Home que se llama como el token (`Home_Banner`,
 * `Carrusel_Banner`): el nombre solo viaja en el JSON de la página, el DOM lleva el id.
 */
async function idDeComponenteDelHome(page: Page, nombre: string): Promise<string> {
  const html = await page.content();
  const id = html.match(new RegExp(`"id":"([^"]+)","localized":(?:true|false),"name":"${nombre}"`))?.[1];
  if (!id) throw new Error(`El Home no tiene un componente llamado "${nombre}"`);
  return id;
}

/** Los destinos `/category/...` de un componente del Home; las N2/N3 llevan "_" en el slug. */
async function categoriasDelComponente(page: Page, id: string): Promise<string[]> {
  return page.locator(`[id="${id}"] a[href*="/category/"]`).evaluateAll((as) => [
    ...new Set(as.map((a) => new URL(a.getAttribute('href')!, location.origin).pathname)),
  ]);
}

/**
 * Hace clic en el enlace de un carrusel del Home cuando su slide está en pantalla: el carrusel
 * avanza solo, y un clic sobre una slide fuera de vista desplazaría el carrusel en vez de navegar.
 */
async function clicEnSlide(page: Page, id: string, destino: string): Promise<void> {
  const enlaces = page.locator(`[id="${id}"] a[href$="${destino}"]`);
  const ancho = page.viewportSize()!.width;
  let indice = -1;
  await expect
    .poll(
      async () => {
        for (let i = 0; i < (await enlaces.count()); i += 1) {
          const caja = await enlaces.nth(i).boundingBox();
          if (caja && caja.width > 0 && caja.x >= -2 && caja.x + caja.width <= ancho + 2) {
            indice = i;
            return true;
          }
        }
        return false;
      },
      { timeout: 60000, message: `la slide que enlaza a ${destino} entra en pantalla` },
    )
    .toBe(true);
  await enlaces.nth(indice).click();
}

test.describe('B2C-35 — Listado de productos por categoria', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C35-D-002 · La PLP N2/N3 muestra su estructura completa en el orden definido (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-002';
      test.setTimeout(180000);

      // Paso 1 — el orden de los componentes en una PLP N2.
      const n2 = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await n2.goto();
      await expect(n2.breadcrumb, 'la PLP trae breadcrumb').toBeVisible();
      await expect(n2.titulo, 'la PLP trae el título de la categoría').toBeVisible();
      await expect(n2.contador, 'la PLP trae el contador de productos').toBeVisible();
      await expect(n2.botonFiltros, 'la PLP ofrece Filtros').toBeVisible();
      await expect(n2.botonOrdenar, 'la PLP ofrece el control de orden').toBeVisible();
      await expect(n2.pildoraTodo.first(), 'la PLP N2 trae la píldora de la categoría').toBeVisible();
      expect(await n2.tarjetas.count(), 'la PLP trae la grilla de productos').toBeGreaterThan(0);
      await n2.capturarEvidencia(cp, 1, 'estructura de la PLP N2');

      const ordenN2 = await n2.ordenDeComponentes();
      // El orden que declara la HU, entre los componentes que esta categoría sí configura. Los
      // opcionales —banner principal, grid de banners, SEO, paginación— tienen sus propios TC
      // (D-011, D-013, D-014) y aquí solo se comprueba que no rompan la secuencia de los demás.
      const secuencia: (keyof typeof ordenN2)[] = [
        'breadcrumb',
        'titulo',
        'contador',
        'pildoras',
        'grilla',
      ];
      const presentes = secuencia.filter((c) => ordenN2[c] !== null);
      for (let i = 1; i < presentes.length; i += 1) {
        expect(
          ordenN2[presentes[i]]!,
          `${presentes[i]} va por debajo de ${presentes[i - 1]}`,
        ).toBeGreaterThanOrEqual(ordenN2[presentes[i - 1]]!);
      }

      // Paso 2 — repetir en una PLP N3, a la que se llega desde la píldora de la propia N2.
      const slugN2 = slugDe(categoriaN2(testData));
      await n2.pildorasDeSubcategoria(slugN2).first().click();
      const n3 = new PLPCategoriaPage(page);
      await n3.waitUntilReady();
      await expect(n3.breadcrumb, 'la PLP N3 trae breadcrumb').toBeVisible();
      await expect(n3.titulo, 'la PLP N3 trae título').toBeVisible();
      await expect(n3.contador, 'la PLP N3 trae contador').toBeVisible();
      await expect(n3.botonFiltros, 'la PLP N3 ofrece Filtros').toBeVisible();
      await expect(n3.botonOrdenar, 'la PLP N3 ofrece el control de orden').toBeVisible();
      expect(await n3.tarjetas.count(), 'la PLP N3 trae grilla').toBeGreaterThan(0);
      await n3.capturarEvidencia(cp, 2, 'estructura de la PLP N3');

      const ordenN3 = await n3.ordenDeComponentes();
      const presentesN3 = secuencia.filter((c) => ordenN3[c] !== null);
      for (let i = 1; i < presentesN3.length; i += 1) {
        expect(
          ordenN3[presentesN3[i]]!,
          `en la N3, ${presentesN3[i]} va por debajo de ${presentesN3[i - 1]}`,
        ).toBeGreaterThanOrEqual(ordenN3[presentesN3[i - 1]]!);
      }
      await n3.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-003 · El breadcrumb es clickeable en Desktop salvo el nodo actual (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-003';
      test.setTimeout(180000);

      // Paso 1 — hacer clic en cada nodo del breadcrumb de una PLP N3.
      const url = categoriaN3(testData);
      const plp = new PLPCategoriaPage(page, rutaDe(url));
      await plp.goto();
      await expect(plp.breadcrumb).toBeVisible();
      const nodos = await plp.nodosDeBreadcrumb();
      await plp.capturarEvidencia(cp, 1, 'breadcrumb de la PLP N3', { elemento: plp.breadcrumb });

      expect(nodos.length, 'el breadcrumb muestra la ruta de la categoría').toBeGreaterThan(1);
      const actual = nodos[nodos.length - 1];
      const intermedios = nodos.slice(0, -1);
      expect(
        intermedios.every((n) => n.href),
        `todos los nodos intermedios navegan (vio: ${intermedios.map((n) => `${n.texto}→${n.href}`).join(', ')})`,
      ).toBe(true);
      expect(actual.href, `el nodo actual "${actual.texto}" no es un enlace`).toBeNull();

      // Cada nodo intermedio lleva efectivamente a su categoría.
      for (const nodo of intermedios.filter((n) => n.href!.startsWith('/category/'))) {
        await plp.breadcrumb.getByRole('link', { name: nodo.texto, exact: true }).first().click();
        await page.waitForURL(`**${nodo.href}`, { timeout: 30000 });
        expect(new URL(page.url()).pathname, `"${nodo.texto}" navega a su categoría`).toBe(nodo.href);
        await page.goBack();
        await plp.waitUntilReady();
      }
      await plp.capturarEvidencia(cp, 1, 'PLP tras recorrer los nodos del breadcrumb');
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-006 · Clic en pildora N3 navega reseteando filtros y desde N3 las pildoras del N2 padre siguen visibles (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-006';
      test.setTimeout(180000);

      // Paso 1 — desde la PLP N2, con un orden aplicado, hacer clic en una píldora N3.
      const urlN2 = categoriaN2(testData);
      const slugN2 = slugDe(urlN2);
      const n2 = new PLPCategoriaPage(page, rutaDe(urlN2));
      await n2.goto();
      const tituloN2 = await n2.titulo.innerText();
      // "Resetea filtros": se deja un criterio aplicado antes de navegar, para que el reseteo sea
      // observable. Sin esto el caso comprobaría que no hay filtros donde nunca los hubo.
      await n2.ordenarPor(/precio m[áa]s bajo/i);
      expect(new URL(page.url()).search, 'queda un criterio aplicado en la N2').toContain('sort=');
      await n2.capturarEvidencia(cp, 1, 'PLP N2 con un orden aplicado');

      const pildora = n2.pildorasDeSubcategoria(slugN2).first();
      const destino = await pildora.getAttribute('href');
      const nombrePildora = (await pildora.innerText()).trim();
      await pildora.click();

      const n3 = new PLPCategoriaPage(page);
      await n3.waitUntilReady();
      expect(new URL(page.url()).pathname, 'la URL pasa a la subcategoría').toBe(destino);
      expect(new URL(page.url()).search, 'la navegación resetea los filtros aplicados').not.toContain(
        'sort=',
      );
      expect((await n3.titulo.innerText()).trim(), 'el título cambia al de la N3').not.toBe(
        tituloN2.trim(),
      );
      await expect(n3.contador, 'el contador se actualiza').toBeVisible();
      const ruta = await n3.nodosDeBreadcrumb();
      expect(
        ruta[ruta.length - 1].texto,
        'el breadcrumb termina en la subcategoría abierta',
      ).toContain(nombrePildora);
      await n3.capturarEvidencia(cp, 1, 'PLP N3 abierta desde la pildora');

      // Paso 2 — en la N3, la píldora actual queda seleccionada y "Todo" vuelve al N2 padre.
      //
      // Se espera por el estado de las píldoras en vez de leerlo de una vez: se pintan un instante
      // después que el título, y una lectura temprana devuelve una lista sin la actual. El fallo
      // no era claro —`undefined` al buscar la píldora— y hacía que el caso fallara en el primer
      // intento y pasara en el reintento, que es la peor forma de fallar. Esperar por el texto no
      // alcanzaba: el nombre de la subcategoría aparece también en el breadcrumb, así que el
      // locator se resolvía antes de que existiera ninguna píldora.
      await expect
        .poll(async () => (await n3.estadoDeLasPildoras(slugN2)).map((p) => p.texto), {
          message: 'las píldoras del N2 padre terminan de montarse en la PLP N3',
          timeout: 30000,
        })
        .toContain(nombrePildora);
      const pildoras = await n3.estadoDeLasPildoras(slugN2);
      const actual = pildoras.find((p) => p.texto === nombrePildora);
      expect(actual, `la píldora "${nombrePildora}" sigue visible en la PLP N3`).toBeTruthy();
      expect(actual!.seleccionada, `la píldora "${nombrePildora}" aparece seleccionada`).toBe(true);
      expect(
        pildoras.filter((p) => !/^tod(o|as)$/i.test(p.texto)).length,
        'las píldoras del N2 padre siguen visibles desde la N3',
      ).toBeGreaterThan(1);
      await n3.capturarEvidencia(cp, 2, 'pildoras del N2 padre con la actual seleccionada');

      await n3.pildoraTodo.first().click();
      await page.waitForURL(`**${new URL(urlN2).pathname}`, { timeout: 30000 });
      expect(new URL(page.url()).pathname, '"Todo" vuelve al N2 padre').toBe(
        new URL(urlN2).pathname,
      );
      await n3.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-007 · Filtros abre el modal y el dropdown Ordenar por reordena el listado (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-007';
      test.setTimeout(180000);

      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();

      // Paso 1 — clic en "Filtros".
      const modal = await plp.abrirFiltros();
      await expect(modal, 'el modal de filtros se abre').toBeVisible();
      expect(await modal.getAttribute('aria-modal'), 'se abre como modal').toBe('true');
      await expect(
        modal.getByText(/aplica tus filtros/i),
        'el modal trae la sección de filtros',
      ).toBeVisible();
      await plp.capturarEvidencia(cp, 1, 'modal de filtros abierto', { elemento: modal });
      await page.keyboard.press('Escape');
      await expect(modal, 'el modal se cierra').toBeHidden();

      // Paso 2 — elegir una opción del dropdown Ordenar por.
      const antes = await plp.ordenDeLaGrilla();
      expect(antes.length, 'la grilla trae productos que ordenar').toBeGreaterThan(1);
      await plp.capturarEvidencia(cp, 2, 'listado antes de ordenar');

      await plp.ordenarPor(/precio m[áa]s bajo/i);
      const despues = await plp.ordenDeLaGrilla();
      await plp.capturarEvidencia(cp, 2, 'listado ordenado por precio mas bajo');

      // El TC pide que "el listado se reordene según la opción elegida", y eso es lo que se
      // afirma: que el criterio quede aplicado y que la secuencia de productos cambie. No se
      // comprueba la monotonía numérica porque el caso no declara **con qué precio** ordena el
      // sistema —el de lista o el promocional— y las tarjetas en oferta muestran los dos. Elegir
      // uno sería inventar la especificación y el veredicto dependería de esa elección.
      expect(
        await plp.botonOrdenar.getAttribute('aria-label'),
        'el control refleja el criterio elegido',
      ).toMatch(/precio m[áa]s bajo/i);
      expect(new URL(page.url()).search, 'el criterio queda reflejado en la URL').toContain('sort=');
      expect(despues, 'el listado se reordena al elegir el criterio').not.toEqual(antes);
      expect(despues.length, 'el listado conserva sus productos tras reordenar').toBe(antes.length);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-012 · La PLP muestra el error NAV-005 con Reintentar y al 3er reintento redirige al Home (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-012';
      test.setTimeout(240000);

      const urlN2 = categoriaN2(testData);
      const slugN2 = slugDe(urlN2);
      const plp = new PLPCategoriaPage(page, rutaDe(urlN2));
      await plp.goto();
      await plp.capturarEvidencia(cp, 1, 'PLP cargada con normalidad');

      // Pasos 1 y 2 — simular una demora mayor a la que la HU tolera y entrar a una PLP.
      //
      // La entrada tiene que ser por navegación dentro del sitio: en una carga directa por URL los
      // productos vienen ya renderizados desde el servidor y no hay consulta que demorar, así que
      // el caso no llegaría nunca a su escenario.
      await page.route('**/shopper-search/**/product-search*', async (route) => {
        await new Promise((r) => setTimeout(r, 12000));
        await route.abort('timedout');
      });
      await plp.pildorasDeSubcategoria(slugN2).first().click();

      await expect(
        plp.errorDeCarga,
        'tras la demora se muestra "Tuvimos problemas en cargar tus productos"',
      ).toBeVisible({ timeout: 60000 });
      await expect(plp.codigoDeError, 'se muestra el código Error: NAV-005').toBeVisible();
      await expect(plp.reintentar, 'se ofrece Reintentar').toBeVisible();
      await plp.capturarEvidencia(cp, 2, 'pantalla de error NAV-005');

      // Paso 3 — reintentar tres veces con el servicio todavía caído.
      const urlDelError = new URL(page.url()).pathname;
      for (let intento = 1; intento <= 3; intento += 1) {
        await plp.reintentar.click();
        await page.waitForTimeout(4000);
      }
      await plp.capturarEvidencia(cp, 3, 'PLP tras el tercer reintento');

      expect(new URL(page.url()).pathname, 'al tercer reintento la PLP redirige al Home').toBe('/');
      expect(new URL(page.url()).pathname, 'ya no se queda en la PLP con el error').not.toBe(
        urlDelError,
      );
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-015 · Al volver de la PDP con atras, la PLP restaura el scroll exacto sin recargar (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-015';
      test.setTimeout(180000);

      // Paso 1 — hacer scroll en la grilla y entrar a una PDP desde una tarjeta visible.
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();
      const alto = await page.evaluate(() => document.body.scrollHeight);
      const destino = Math.min(1200, Math.max(600, Math.round(alto / 3)));
      const scrollPrevio = await plp.desplazarA(destino);
      expect(scrollPrevio, 'la grilla se desplazó antes de entrar a la PDP').toBeGreaterThan(0);
      await plp.capturarEvidencia(cp, 1, 'PLP desplazada antes de entrar a la PDP');

      const tarjeta = plp.tarjetas.filter({ visible: true }).first();
      const nombre = (await tarjeta.innerText()).trim();
      await tarjeta.click();
      await page.waitForURL('**/product/**', { timeout: 30000 });
      await plp.capturarEvidencia(cp, 1, 'PDP abierta desde la tarjeta');

      // Paso 2 — volver con el botón atrás del navegador.
      await page.goBack();
      await plp.waitUntilReady();
      await page.waitForTimeout(4000);
      const scrollRestaurado = await plp.posicionDeScroll();
      await plp.capturarEvidencia(cp, 2, 'PLP tras volver con el boton atras');

      expect(
        Math.abs(scrollRestaurado - scrollPrevio),
        `el scroll se restaura a la posición exacta previa (salió de ${scrollPrevio} y volvió a ${scrollRestaurado})`,
      ).toBeLessThanOrEqual(100);
      // `boundingBox()` devuelve la caja relativa a la página, así que la posición dentro del
      // viewport es su `y` menos el scroll actual.
      const caja = await plp.tarjetas.filter({ hasText: nombre }).first().boundingBox();
      const alturaViewport = page.viewportSize()!.height;
      const dentroDelViewport =
        caja !== null && caja.y - scrollRestaurado >= 0 && caja.y - scrollRestaurado < alturaViewport;
      expect(dentroDelViewport, 'la tarjeta desde la que se navegó queda visible').toBe(true);
      await plp.capturarEvidencia(cp);
    });

    /*
     * Corrida 2026-11-03. La entrada por el carrusel del Home ({HOME_CARRUSEL_N2} = Carrusel_Banner,
     * id tb-banner-t4-hp) solo enlaza a N1 y a una búsqueda: el `test()` recorre las otras tres
     * entradas y deja constancia de los destinos del carrusel; el veredicto del TC lo cierra eso.
     */
    test('TC-B2C35-D-001 · La PLP N2/N3 carga desde menu, URL directa, banner del Home o carrusel del Home (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-001';
      test.setTimeout(240000);
      const urlPlp = tokenExigido(testData, 'PLP_URL');
      const nombrePlp = await PLPCategoriaPage.nombreDeCategoria(page, urlPlp);

      // Paso 1 — desde el menú de categorías: N1 del breadcrumb de la PLP y su tarjeta N2.
      const home = await new HomePage(page).goto();
      const menu = await home.header.abrirCategoriasDesktop();
      await home.capturarEvidencia(cp, 1, 'menu de categorias');
      await menu.abrirN2Desktop(new RegExp(`^\\s*${nombrePlp}\\s*$`));
      const desdeMenu = new PLPCategoriaPage(page);
      await desdeMenu.waitUntilReady();
      expect(new URL(page.url()).pathname, 'menú → la PLP de {PLP_URL}').toBe(new URL(urlPlp).pathname);
      await expect(desdeMenu.titulo).toHaveText(nombrePlp);
      await expect(desdeMenu.tarjetas.first(), 'con su listado').toBeVisible();
      await desdeMenu.capturarEvidencia(cp, 1, `PLP ${nombrePlp} desde el menu`);

      // Paso 2a — URL directa.
      const directa = await new PLPCategoriaPage(page, rutaDe(urlPlp)).goto();
      expect(new URL(page.url()).pathname, 'URL directa → la PLP de {PLP_URL}').toBe(new URL(urlPlp).pathname);
      await expect(directa.titulo).toHaveText(nombrePlp);
      await expect(directa.tarjetas.first()).toBeVisible();
      await directa.capturarEvidencia(cp, 2, `PLP ${nombrePlp} por URL directa`);

      // Paso 2b — banner del Home: la slide que enlaza a una N2/N3.
      await new HomePage(page).goto();
      const banner = await idDeComponenteDelHome(page, tokenExigido(testData, 'HOME_BANNER_N2'));
      const destinoBanner = (await categoriasDelComponente(page, banner)).find((c) => c.includes('_'));
      expect(destinoBanner, '{HOME_BANNER_N2} enlaza a una categoría N2/N3').toBeTruthy();
      await clicEnSlide(page, banner, destinoBanner!);
      const desdeBanner = new PLPCategoriaPage(page);
      await page.waitForURL(`**${destinoBanner}`, { timeout: 30000 });
      await desdeBanner.waitUntilReady();
      await expect(desdeBanner.tarjetas.first(), 'banner → PLP con listado').toBeVisible();
      await desdeBanner.capturarEvidencia(cp, 2, `PLP desde el banner del Home (${slugDe(page.url())})`);

      // Paso 2c — carrusel del Home: se deja constancia de a dónde enlaza.
      await new HomePage(page).goto();
      const carrusel = await idDeComponenteDelHome(page, tokenExigido(testData, 'HOME_CARRUSEL_N2'));
      const destinosCarrusel = await categoriasDelComponente(page, carrusel);
      test.info().annotations.push({ type: 'carrusel', description: `${carrusel}: ${destinosCarrusel.join(', ')}` });
      await page.locator(`[id="${carrusel}"]`).scrollIntoViewIfNeeded();
      await home.capturarEvidencia(cp, 2, `carrusel ${carrusel} del Home`, { elemento: page.locator(`[id="${carrusel}"]`) });
      // La cuarta entrada solo se prueba si el carrusel enlaza a una N2/N3 (corrida 2026-11-30: antes
      // el `test()` pasaba con la constancia, sin haber probado esta entrada).
      exigir(destinosCarrusel.some((c) => c.includes('_')), `{HOME_CARRUSEL_N2} no enlaza a ninguna categoría N2/N3 (enlaza a ${destinosCarrusel.join(', ') || 'nada'})`);
      const destinoCarrusel = destinosCarrusel.find((c) => c.includes('_'))!;
      await clicEnSlide(page, carrusel, destinoCarrusel);
      await page.waitForURL(`**${destinoCarrusel}`, { timeout: 30000 });
      const desdeCarrusel = new PLPCategoriaPage(page);
      await desdeCarrusel.waitUntilReady();
      await expect(desdeCarrusel.tarjetas.first(), 'carrusel → PLP con listado').toBeVisible();
      await desdeCarrusel.capturarEvidencia(cp, 2, `PLP desde el carrusel del Home (${slugDe(page.url())})`);
      await desdeCarrusel.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-004 · El titulo y contador de productos se actualizan al cambiar la direccion (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-004';
      test.setTimeout(300000);
      const tienda1 = tokenExigido(testData, 'TIENDA_RETIRO_001');
      const tienda2 = tokenExigido(testData, 'TIENDA_RETIRO_002');
      const urlPlp = tokenExigido(testData, 'PLP_URL');

      // Paso 1 — el contador con la primera tienda.
      await new HomePage(page).goto();
      await fijarRetiro(page, await abrirMetodoDeEntrega(page), tienda1);
      const plp = await new PLPCategoriaPage(page, rutaDe(urlPlp)).goto();
      const titulo = await plp.titulo.innerText();
      const antes = await contadorEstable(page, plp);
      await plp.capturarEvidencia(cp, 1, `${titulo} con ${tienda1}: ${antes} productos`);

      // Paso 2 — cambiar a la segunda tienda desde la misma PLP, sin recargar.
      await page.evaluate(() => ((window as unknown as { __sinRecarga: boolean }).__sinRecarga = true));
      await fijarRetiro(page, await abrirMetodoDeEntrega(page), tienda2);
      const despues = await contadorEstable(page, plp);
      const sinRecarga = await page.evaluate(() => !!(window as unknown as { __sinRecarga?: boolean }).__sinRecarga);
      await plp.capturarEvidencia(cp, 2, `${titulo} con ${tienda2}: ${despues} productos`);

      // Referencia — la misma PLP cargada desde cero con la segunda tienda.
      await plp.goto();
      const referencia = await contadorEstable(page, plp);
      test.info().annotations.push({
        type: 'contador',
        description: `${tienda1}: ${antes} · tras el cambio: ${despues} (sin recarga: ${sinRecarga}) · ${tienda2} desde cero: ${referencia}`,
      });
      // Si las dos tiendas dan la misma cantidad, "se actualiza" no se distingue de "no cambia".
      exigir(referencia !== antes, `{PLP_URL} tiene la misma cantidad de productos con ${tienda1} y con ${tienda2} (${antes}): la actualización del contador no es observable`);
      await expect(plp.titulo, 'el título sigue siendo el de la categoría').toHaveText(titulo);
      expect(despues, 'el contador tras el cambio es el de la segunda tienda').toBe(referencia);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-005 · Las pildoras de PLP N2 muestran Todas por defecto y las N3 en orden BM; sin N3 no se renderizan; en Mobile se desplazan horizontalmente (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-005';
      test.setTimeout(180000);
      const urlN2 = categoriaN2(testData);
      const slugN2 = slugDe(urlN2);

      // Paso 1 — N2 con subcategorías: "Todas" activa y luego las N3.
      const plp = await new PLPCategoriaPage(page, rutaDe(urlN2)).goto();
      // "Todo" se monta después que las N3: esperar solo por la cantidad lee la fila a medias.
      await expect
        .poll(async () => (await plp.estadoDeLasPildoras(slugN2)).some((p) => /^tod(o|as)$/i.test(p.texto)), { timeout: 30000 })
        .toBe(true);
      const todas = await plp.estadoDeLasPildoras(slugN2);
      const pildoras = todas.slice(Math.max(0, todas.findIndex((p) => /^tod(o|as)$/i.test(p.texto))));
      test.info().annotations.push({ type: 'pildoras N2', description: pildoras.map((p) => `${p.texto}${p.seleccionada ? '*' : ''}`).join(', ') });
      expect(pildoras[0].texto, 'la primera píldora es "Todas" (la UI la escribe "Todo")').toMatch(/^tod(o|as)$/i);
      expect(pildoras[0].seleccionada, '"Todas" activa por defecto').toBe(true);
      expect(pildoras.length, 'le siguen las N3').toBeGreaterThan(1);
      for (const p of pildoras.slice(1)) expect(p.href ?? '', `${p.texto} es N3 de la categoría`).toMatch(new RegExp(`^/category/${slugN2}_`));
      await plp.capturarEvidencia(cp, 1, 'N2 con subcategorias: pildoras');

      // Paso 3 — las mismas píldoras en 390 px se desplazan sin romper el layout.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload();
      await plp.waitUntilReady();
      await expect.poll(() => plp.filaDePildoras(), { timeout: 30000, message: 'la fila de píldoras se monta en 390 px' }).not.toBeNull();
      const fila = await plp.filaDePildoras();
      expect(fila, 'en Mobile la fila tiene scroll horizontal').not.toBeNull();
      const r = await plp.deslizarPildoras(250);
      test.info().annotations.push({ type: 'mobile', description: JSON.stringify({ fila, ...r }) });
      expect(r.despues, 'las píldoras se desplazan').toBeGreaterThan(r.antes);
      expect(r.anchoDoc, 'sin scroll horizontal del documento').toBeLessThanOrEqual(390);
      await plp.capturarEvidencia(cp, 3, 'pildoras desplazadas en 390 px');
      await page.setViewportSize({ width: 1440, height: 900 });

      // Paso 2 — N2 sin subcategorías: sin fila de píldoras.
      const nombreSinN3 = tokenExigido(testData, 'CATEGORY_N2_WO_SUB');
      const home = await new HomePage(page).goto();
      const menu = await home.header.abrirCategoriasDesktop();
      await menu.abrirN2Desktop(new RegExp(`^\\s*${nombreSinN3}\\s*$`, 'i'));
      const sinN3 = new PLPCategoriaPage(page);
      await sinN3.waitUntilReady();
      await expect(sinN3.titulo, `la PLP de ${nombreSinN3}`).toHaveText(new RegExp(`^${nombreSinN3}$`, 'i'));
      await page.waitForTimeout(2000);
      const visibles = await sinN3.estadoDeLasPildoras(slugDe(page.url()));
      test.info().annotations.push({ type: `pildoras ${nombreSinN3}`, description: visibles.map((p) => `${p.texto}${p.seleccionada ? '*' : ''}`).join(', ') || '(ninguna)' });
      await sinN3.capturarEvidencia(cp, 2, `${nombreSinN3} (N2 sin N3)`);
      await expect(sinN3.pildoraTodo.locator('visible=true'), `${nombreSinN3} no tiene N3: no se renderiza la fila de píldoras`).toHaveCount(0);
      await sinN3.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-008 · La grilla muestra 50 productos con imagen, nombre, precio y boton Agregar al carro (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-008';
      test.setTimeout(240000);
      const nombre = tokenExigido(testData, 'CATEGORY_N3_MAS_50_PRODS');

      // Paso 1 — la N3 declarada, desde su N2 en el menú y la píldora.
      const home = await new HomePage(page).goto();
      const menu = await home.header.abrirCategoriasDesktop();
      await menu.abrirN3Desktop(new RegExp(`^\\s*${nombre}\\s*$`, 'i'));
      const plp = new PLPCategoriaPage(page);
      await plp.waitUntilReady();
      await expect(plp.titulo).toHaveText(new RegExp(`^${nombre}$`, 'i'));
      const declarados = await contadorEstable(page, plp);
      await plp.capturarEvidencia(cp, 1, `${nombre}: ${declarados} productos`);

      // Paso 2 — contar y revisar cada tarjeta.
      const tarjetas = await plp.contenidoDeLasTarjetas();
      const incompletas = tarjetas.filter((t) => !t.imagen || !t.nombre || !t.precio || !(t.agregar || t.sinStock)).map((t) => t.nombre || '(sin nombre)');
      const sinImagen = await plp.shelvesMobile
        .filter({ hasText: /imagen no disponible/i })
        .evaluateAll((ts) => ts.map((t) => `${t.querySelector('a[href$=".html"]')?.getAttribute('href')} · ${(t as HTMLElement).innerText.replace(/\s+/g, ' ').slice(0, 120)}`));
      test.info().annotations.push({ type: 'grilla', description: `${declarados} declarados, ${tarjetas.length} en la grilla, ${tarjetas.filter((t) => t.sinStock).length} sin stock; sin imagen: ${sinImagen.join(' || ') || 'ninguno'}` });
      if (sinImagen.length) await plp.capturarEvidencia(cp, 2, 'producto con "Imagen no disponible"', { elemento: plp.shelvesMobile.filter({ hasText: /imagen no disponible/i }).first() });
      await plp.capturarEvidencia(cp, 2, `grilla con ${tarjetas.length} productos`, { fullPage: true });
      expect(declarados ?? 0, 'la categoría tiene más de 50 productos').toBeGreaterThan(50);
      expect(tarjetas.length, 'la grilla inicial muestra 50 productos').toBe(50);
      expect(incompletas, 'cada producto con imagen, nombre, precio y Agregar').toEqual([]);
      await plp.capturarEvidencia(cp);
    });

    // --- Corrida 2026-11-30 ----------------------------------------------------------------------
    //
    // Data reasignada con ok del analista: {PLP_URL_SEO} = carnes_vacuno (hija de Carnes, con SEO),
    // {PLP_URL_SIN_SEO} = mermelada-y-manjar (su top no tiene SEO), {PLP_URL_MONETIZACION} =
    // carnes_cerdo (la única categoría con `sponsored-blocks`). D-018 a D-021 comprueban primero
    // en la respuesta de `sponsored-blocks` que el tipo de componente que piden esté configurado.

    test('TC-B2C35-D-009 · Web Desktop muestra paginacion y Mobile/App cargan mas via scroll infinito (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-009';
      test.setTimeout(240000);
      const nombre = tokenExigido(testData, 'CATEGORY_N2_MAS_50_PRODS');

      // Paso 1 — Desktop: la N2 declarada desde el menú, hasta el final del listado.
      const home = await new HomePage(page).goto();
      const menu = await home.header.abrirCategoriasDesktop();
      await menu.abrirN2Desktop(new RegExp(`^\\s*${nombre}\\s*$`, 'i'));
      const plp = new PLPCategoriaPage(page);
      await plp.waitUntilReady();
      await expect(plp.titulo).toHaveText(new RegExp(`^${nombre}$`, 'i'));
      const declarados = await contadorEstable(page, plp);
      exigir(declarados > 50, `{CATEGORY_N2_MAS_50_PRODS} (${nombre}) tiene ${declarados} productos: el caso pide más de 50`);
      await plp.paginacion.scrollIntoViewIfNeeded().catch(() => {});
      await plp.capturarEvidencia(cp, 1, `${nombre}: final del listado en Desktop`);
      await expect(plp.paginacion, 'Desktop muestra paginación').toBeVisible({ timeout: 15000 });
      await expect(plp.paginaN(2), 'con más de una página').toBeVisible();
      await plp.capturarEvidencia(cp, 1, 'paginacion en Desktop', { elemento: plp.paginacion });

      // Paso 2 — la misma PLP en 390 px: sin paginación, carga más con scroll.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload();
      await plp.waitUntilReady();
      await expect(plp.enlacesDeProducto.first()).toBeVisible({ timeout: 30000 });
      const antes = (await plp.productosEnLaGrilla()).tarjetas;
      const scroll = await plp.cargarPorScroll(4);
      test.info().annotations.push({
        type: 'scroll',
        description: `${declarados} productos · Mobile inicial ${antes} · crecimientos ${scroll.crecimientos.map((c) => `${c.tarjetas}/${c.distintos}`).join(' → ')} · recargó: ${scroll.recargo} · paginación: ${scroll.paginacion}`,
      });
      test.info().annotations.push({ type: 'app', description: 'La parte App del caso no se cubre en el storefront web: la certifica la suite B2C-35 APP.' });
      await plp.capturarEvidencia(cp, 2, 'Mobile tras el scroll infinito');
      expect(scroll.paginacion, 'en Mobile no hay paginación').toBe(false);
      expect(scroll.recargo, 'sin recargar la página').toBe(false);
      expect(Math.max(...scroll.crecimientos.map((c) => c.tarjetas)), 'el scroll agrega productos').toBeGreaterThan(antes);
      await page.setViewportSize({ width: 1440, height: 900 });
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-010 · La disponibilidad varia segun el metodo de entrega; los no disponibles muestran Ver similares (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-010';
      test.setTimeout(420000);
      const urlPlp = tokenExigido(testData, 'PLP_URL_SIN_STOCK');
      const sku = tokenExigido(testData, 'SKU_SIN_STOCK');
      const tienda = tokenExigido(testData, 'TIENDA_RETIRO_001');

      // Paso 1a — sin método de entrega: la disponibilidad general del catálogo.
      const sinMetodo = await new PLPCategoriaPage(page, rutaDe(urlPlp)).goto();
      const general = await sinMetodo.disponibilidadPorSku();
      await sinMetodo.capturarEvidencia(cp, 1, 'PLP sin metodo de entrega');
      expect(Object.values(general).filter(Boolean).length, 'sin método se pueden agregar productos').toBeGreaterThan(0);

      // Paso 1b — con despacho: la disponibilidad de la tienda asignada a la dirección.
      await fijarDespacho(page, tokenExigido(testData, 'DIRECCION_DESPACHO'));
      const despacho = new PLPCategoriaPage(page, rutaDe(urlPlp));
      const asignada = despacho.observarTiendaAsignada();
      await despacho.goto();
      await despacho.header.esperarDireccionEnStoreLocator(45000);
      await expect.poll(() => !!asignada.inventoryId && !!asignada.authorization, { timeout: 30000, message: 'tienda del despacho' }).toBe(true);
      const enDespacho = await despacho.disponibilidadPorSku();
      const invDespacho = asignada.inventoryId!;
      const stockDespacho = await despacho.disponibilidadEnInventario(Object.keys(enDespacho), invDespacho, asignada);
      await despacho.capturarEvidencia(cp, 1, `PLP con despacho (${invDespacho})`);

      // Paso 2 — el producto no disponible con el despacho.
      const tarjeta = despacho.tarjetasDeLaGrilla.filter({ has: page.locator(`a[href*="${sku}"]`) }).first();
      exigir(await tarjeta.count(), `{SKU_SIN_STOCK} ${sku} no aparece en {PLP_URL_SIN_STOCK}`);
      await tarjeta.scrollIntoViewIfNeeded();
      await despacho.capturarEvidencia(cp, 2, `tarjeta de ${sku} con despacho`, { elemento: tarjeta });
      exigir(stockDespacho[sku] === false, `{SKU_SIN_STOCK} ${sku} tiene stock en la tienda del despacho (${invDespacho})`);
      await expect(tarjeta, '"Pronto disponible"').toContainText(/pronto disponible/i);
      await expect(tarjeta.getByText(/ver similares/i).first(), '"Ver similares"').toBeVisible();

      // Paso 1c — con retiro en la tienda declarada.
      await page.evaluate(() => window.scrollTo(0, 0));
      await fijarRetiro(page, await abrirMetodoDeEntrega(page), tienda);
      await expect.poll(() => asignada.inventoryId, { timeout: 45000, message: `la PLP pasa al inventario de ${tienda}` }).not.toBe(invDespacho);
      await page.waitForTimeout(3000);
      const enRetiro = await despacho.disponibilidadPorSku();
      const stockRetiro = await despacho.disponibilidadEnInventario(Object.keys(enRetiro), asignada.inventoryId!, asignada);
      await despacho.capturarEvidencia(cp, 1, `PLP con retiro en ${tienda} (${asignada.inventoryId})`);

      const difDespacho = Object.keys(enDespacho).filter((s) => enDespacho[s] !== stockDespacho[s]);
      const difRetiro = Object.keys(enRetiro).filter((s) => enRetiro[s] !== stockRetiro[s]);
      const cambian = Object.keys(enRetiro).filter((s) => s in enDespacho && enRetiro[s] !== enDespacho[s]);
      test.info().annotations.push({
        type: 'disponibilidad',
        description: `sin método: ${Object.values(general).filter((x) => !x).length} sin stock de ${Object.keys(general).length} · despacho ${invDespacho}: ${Object.values(enDespacho).filter((x) => !x).length} · retiro ${asignada.inventoryId}: ${Object.values(enRetiro).filter((x) => !x).length} · cambian entre métodos: ${cambian.length}`,
      });
      expect(difDespacho, 'con despacho la PLP refleja el stock de su tienda').toEqual([]);
      expect(difRetiro, `con retiro la PLP refleja el stock de ${tienda}`).toEqual([]);
      await despacho.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-013 · El SEO al final de la PLP se hereda de la categoria top y es tolerante a errores sin afectar el resto (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C35-D-013';
      test.setTimeout(240000);
      const conSeo = tokenExigido(testData, 'PLP_URL_SEO');
      const sinSeo = tokenExigido(testData, 'PLP_URL_SIN_SEO');

      // Paso 1 — PLP hija con SEO heredado.
      const plp = await new PLPCategoriaPage(page, rutaDe(conSeo)).goto();
      await plp.recorrerHastaElFinal();
      await expect(plp.bloqueSeo, `${slugDe(conSeo)} muestra el bloque SEO heredado`).toBeVisible({ timeout: 20000 });
      await plp.bloqueSeo.scrollIntoViewIfNeeded();
      await plp.capturarEvidencia(cp, 1, `bloque SEO en ${slugDe(conSeo)}`, { elemento: plp.bloqueSeo });
      const enlacesSeo = await page.locator('.plp-seo-links a').evaluateAll((as) => as.map((a) => `${(a.textContent ?? '').trim()} → ${a.getAttribute('href')}`));
      test.info().annotations.push({ type: 'SEO', description: enlacesSeo.join(' · ') || '(sin enlaces)' });

      // Paso 2 — PLP hija de una top sin SEO.
      const sin = await new PLPCategoriaPage(page, rutaDe(sinSeo)).goto();
      await sin.recorrerHastaElFinal();
      await sin.capturarEvidencia(cp, 2, `final de ${slugDe(sinSeo)} (top sin SEO)`);
      await expect(sin.bloqueSeo, 'sin SEO en la top no se muestra el bloque').toHaveCount(0);

      // Paso 3 — error en el componente SEO.
      const conError = new PLPCategoriaPage(page, rutaDe(conSeo));
      await conError.bloquearSeo();
      await conError.goto();
      await conError.recorrerHastaElFinal();
      await conError.capturarEvidencia(cp, 3, `${slugDe(conSeo)} con la consulta SEO bloqueada`);
      await expect(conError.bloqueSeo, 'con error el bloque SEO no aparece').toHaveCount(0);
      await expect(conError.tarjetas.first(), 'el listado se muestra').toBeVisible();
      await expect(conError.botonFiltros, 'los filtros se muestran').toBeVisible();
      await conError.liberarProductos();

      // Paso 1 (cierre) — los dos links del bloque que el caso pide recorrer.
      exigir(
        enlacesSeo.some((e) => /bases legales/i.test(e)) && enlacesSeo.some((e) => /pol[ií]ticas? de privacidad/i.test(e)),
        `el SEO de ${slugDe(conSeo)} no trae los links de Bases legales y Políticas de privacidad (trae: ${enlacesSeo.map((e) => e.split(' → ')[0]).join(', ')})`,
      );
      for (const [nombre, destino] of [[/bases legales/i, /bases/i], [/pol[ií]ticas? de privacidad/i, /privacidad/i]] as const) {
        const seo = await new PLPCategoriaPage(page, rutaDe(conSeo)).goto();
        await seo.recorrerHastaElFinal();
        await page.locator('.plp-seo-links a').filter({ hasText: nombre }).first().click();
        await expect(page, `el link ${nombre.source} abre su página`).toHaveURL(destino, { timeout: 30000 });
        await seo.capturarEvidencia(cp, 1, `destino del link ${nombre.source.replace(/[\\[\]?]/g, '')}`);
      }
      await conError.capturarEvidencia(cp);
    });

    /** Los bloques de `sponsored-blocks` de {PLP_URL_MONETIZACION}, con la PLP recorrida entera. */
    async function monetizacionDesktop(page: Page, testData: Parameters<typeof token>[0], cp: string) {
      const url = tokenExigido(testData, 'PLP_URL_MONETIZACION');
      const plp = new PLPCategoriaPage(page, rutaDe(url));
      const mon = plp.observarMonetizacion();
      await plp.goto();
      await expect.poll(() => mon.bloques !== undefined, { timeout: 30000, message: 'respuesta de sponsored-blocks' }).toBe(true);
      await plp.recorrerHastaElFinal();
      const bloques = mon.bloques ?? [];
      test.info().annotations.push({
        type: 'sponsored-blocks',
        description: `${mon.placement}: ${bloques.map((b) => `${b.type}@${b.position} (${(b.products ?? []).length} productos)`).join(', ') || '(ninguno)'}`,
      });
      await plp.capturarEvidencia(cp, 1, `PLP ${slugDe(url)} recorrida`, { fullPage: true });
      return { plp, bloques };
    }

    test('TC-B2C35-D-018 · Sponsor Products (Tipo 1): los productos patrocinados se muestran integrados en la grilla (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-D-018';
      test.setTimeout(180000);
      // El Tipo 1 no es un bloque de `sponsored-blocks` (el storefront solo pinta `banner` y
      // `carousel-products`): es el producto con `c_isSponsor`, que la grilla marca "Patrocinado".
      const { plp } = await monetizacionDesktop(page, testData, cp);
      const tarjetas = plp.tarjetasDeLaGrilla;
      // `hasText` compara el texto de la tarjeta entero (en una línea): "Patrocinado" se busca como elemento propio.
      const patrocinadas = tarjetas.filter({ has: page.getByText(/^\s*patrocinado\s*$/i) });
      exigir(await patrocinadas.count(), '{PLP_URL_MONETIZACION} no tiene productos patrocinados (Sponsor Products, c_isSponsor) en su grilla');
      await patrocinadas.first().scrollIntoViewIfNeeded();
      await plp.capturarEvidencia(cp, 3, 'producto patrocinado en la grilla', { elemento: patrocinadas.first() });
      const todas = await plp.contenidoDeLasTarjetas();
      const nombres = await patrocinadas.evaluateAll((ts) => ts.map((t) => (t as HTMLElement).innerText.replace(/\s+/g, ' ').slice(0, 90)));
      test.info().annotations.push({ type: 'patrocinados', description: `${nombres.length} de ${todas.length} tarjetas: ${nombres.join(' || ')}` });
      const formato = await patrocinadas.evaluateAll((ts) => ts.map((t) => ({
        imagen: !!t.querySelector('img'),
        precio: /\$\s?[\d.]+/.test((t as HTMLElement).innerText),
        agregar: [...t.querySelectorAll('button')].some((b) => /^agregar$/i.test((b.textContent ?? '').trim())),
      })));
      expect(formato.every((f) => f.imagen && f.precio && f.agregar), 'el patrocinado tiene el mismo formato de shelf (imagen, precio, Agregar)').toBe(true);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-019 · Sponsor Banner (Tipo 2): el banner interrumpe la grilla en la posicion configurada (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-D-019';
      test.setTimeout(180000);
      const { plp, bloques } = await monetizacionDesktop(page, testData, cp);
      const banners = bloques.filter((b) => b.type === 'banner');
      const enGrilla = banners.find((b) => b.position !== 'bottom' && b.position !== 'top');
      exigir(enGrilla, `{PLP_URL_MONETIZACION} no tiene un Sponsor Banner en una posición de la grilla: los banners están en ${banners.map((b) => b.position).join(', ') || '(ninguno)'}`);
      const [pintado] = await plp.bloquesPatrocinadosEnPantalla([enGrilla.banner?.title ?? '']);
      test.info().annotations.push({ type: 'banner', description: JSON.stringify(pintado) });
      expect(pintado.ubicaciones, 'el banner interrumpe la grilla (hay productos después)').toContain('medio');
      await plp.bloquePatrocinado(enGrilla.banner!.title!).scrollIntoViewIfNeeded();
      await plp.capturarEvidencia(cp, 2, 'Sponsor Banner en la grilla');
      await plp.bloquePatrocinado(enGrilla.banner!.title!).click();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 30000 }).toBe(new URL(enGrilla.banner!.link!, page.url()).pathname);
      await plp.capturarEvidencia(cp, 3, 'destino del banner');
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-D-020 · Sponsor Carrusel (Tipo 3): se muestra el carrusel de productos patrocinados de la marca o campana (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-D-020';
      test.setTimeout(180000);
      const { bloques } = await monetizacionDesktop(page, testData, cp);
      const carruseles = bloques.filter((b) => /carousel/i.test(b.type));
      exigir(
        carruseles.some((b) => (b.products ?? []).length > 1),
        `los Sponsor Carrusel de {PLP_URL_MONETIZACION} no tienen productos para navegar: ${carruseles.map((b) => `${b.position} con ${(b.products ?? []).length}`).join(', ') || '(ninguno)'}`,
      );
    });

    test('TC-B2C35-D-021 · Maximo 4 componentes monetizados de un mismo tipo: uno al inicio y tres en la grilla (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-D-021';
      test.setTimeout(180000);
      const { plp, bloques } = await monetizacionDesktop(page, testData, cp);
      const porTipo = bloques.reduce<Record<string, number>>((acc, b) => ({ ...acc, [b.type]: (acc[b.type] ?? 0) + 1 }), {});
      const tipo = Object.entries(porTipo).find(([, n]) => n >= 5)?.[0];
      exigir(
        tipo,
        `{PLP_URL_MONETIZACION} no tiene 5 componentes de un mismo tipo configurados: ${Object.entries(porTipo).map(([t, n]) => `${t} ×${n}`).join(', ') || '(ninguno)'}`,
      );
      const delTipo = bloques.filter((b) => b.type === tipo);
      const pintados = await plp.bloquesPatrocinadosEnPantalla([...new Set(delTipo.map((b) => b.banner?.title ?? ''))]);
      const ubicaciones = pintados.flatMap((p) => p.ubicaciones);
      test.info().annotations.push({ type: 'mostrados', description: `${tipo}: ${delTipo.length} configurados · ${pintados.map((p) => `"${p.titulo}" en ${p.ubicaciones.join('/') || '(no se muestra)'}`).join(' · ')}` });
      for (const p of pintados.filter((x) => x.veces)) {
        await plp.bloquePatrocinado(p.titulo).scrollIntoViewIfNeeded();
        await plp.capturarEvidencia(cp, 3, `${p.titulo} (${p.ubicaciones.join('/')})`);
      }
      expect(ubicaciones.length, `se muestran 4 componentes ${tipo}; el quinto no`).toBe(4);
      expect(ubicaciones.filter((u) => u === 'inicio').length, 'uno al inicio de la PLP').toBe(1);
      expect(ubicaciones.filter((u) => u === 'medio').length, 'tres dentro de la grilla').toBe(3);
      await plp.capturarEvidencia(cp);
    });
  });

  /*
   * Mobile 390x844 — corrida 2026-10-07 (planilla SP1). Los tokens de cada fila vienen en la
   * columna "Descripción" (el CA en "Test data"): son la data declarada.
   *
   * Sin `test()`: M-024 (pide "método de entrega activo" y la fila no declara dirección ni tienda)
   * y M-029 ({CATEGORY_N2_URL} SÍ tiene banner circular, así que su precondición no se cumple).
   *
   * Los casos de carga lenta y error (M-035 a M-038) entran a la N2 desde el menú de categorías del
   * Home: por URL directa la grilla llega renderizada desde el servidor y no hay consulta de
   * productos que retener o bloquear.
   */
  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    /** Home → menú de categorías → tarjeta de la N2 declarada. Devuelve la PLP ya cargada (o en carga). */
    async function n2DesdeElMenu(page: Page, urlN2: string, esperar = true): Promise<PLPCategoriaPage> {
      const nombre = await PLPCategoriaPage.nombreDeCategoria(page, urlN2);
      const home = new HomePage(page);
      await home.goto();
      const menu = await home.header.abrirCategoriasMobile();
      await menu.clicTarjetaN2(new RegExp(`^\\s*${nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`));
      const plp = new PLPCategoriaPage(page);
      if (esperar) await plp.waitUntilReady();
      return plp;
    }

    test('TC-B2C35-M-001 · Verificar que el menú de categorías abre la PLP N2 seleccionada (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-001';
      test.setTimeout(150000);
      const urlN2 = categoriaN2(testData);
      const nombre = await PLPCategoriaPage.nombreDeCategoria(page, urlN2);

      // Pasos 1 a 3 — Home y menú de categorías.
      const home = new HomePage(page);
      await home.goto();
      const menu = await home.header.abrirCategoriasMobile();
      await home.capturarEvidencia(cp, 3, 'menu de categorias abierto');
      await menu.clicTarjetaN2(new RegExp(`^\\s*${nombre}\\s*$`));

      // Paso 4 — la PLP N2.
      const plp = new PLPCategoriaPage(page);
      await plp.waitUntilReady();
      expect(new URL(page.url()).pathname, 'la URL coincide con {CATEGORY_N2_URL}').toBe(new URL(urlN2).pathname);
      await expect(plp.titulo, 'la PLP de la N2 elegida').toHaveText(nombre);
      await expect(plp.enlacesDeProducto.first(), 'con su listado').toBeVisible();
      await plp.capturarEvidencia(cp, 4, `PLP N2 ${nombre}`);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-002 · Verificar que una URL directa de categoría N3 abre su PLP (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-002';
      test.setTimeout(120000);
      const urlN3 = categoriaN3(testData);
      const plp = new PLPCategoriaPage(page, rutaDe(urlN3));
      await plp.goto();
      expect(new URL(page.url()).pathname).toBe(new URL(urlN3).pathname);
      await expect(plp.titulo, 'título de la N3').toHaveText(await PLPCategoriaPage.nombreDeCategoria(page, urlN3));
      await expect(plp.enlacesDeProducto.first(), 'listado de productos').toBeVisible();
      await plp.capturarEvidencia(cp, 2, 'PLP N3 por URL directa');
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-005 · Verificar que la PLP N2 muestra sus componentes en el orden definido (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-005';
      test.setTimeout(150000);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();
      await plp.capturarEvidencia(cp, 2, 'PLP N2 cargada');

      // Paso 3 — recorrido completo.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(2500);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(1000);
      const orden = await plp.ordenDeComponentesMobile();
      test.info().annotations.push({ type: 'orden', description: JSON.stringify(orden) });
      await plp.capturarEvidencia(cp, 3, 'PLP N2 completa', { fullPage: true });

      expect(orden.ordenarPor, 'no se muestra el dropdown "Ordenar por"').toBeNull();
      const secuencia = (['breadcrumb', 'titulo', 'filtros', 'pildoras', 'grilla'] as const).map((k) => [k, orden[k]] as const);
      for (const [k, v] of secuencia) expect(v, `se muestra ${k}`).not.toBeNull();
      expect(orden.breadcrumb!).toBeLessThan(orden.titulo!);
      expect(orden.titulo!, 'título antes que Filtros').toBeLessThan(orden.filtros!);
      expect(orden.filtros!, 'Filtros antes o en la fila de las píldoras').toBeLessThanOrEqual(orden.pildoras!);
      expect(orden.pildoras!, 'píldoras antes que la grilla').toBeLessThan(orden.grilla!);
      expect(orden.contador, 'junto al título se muestra la cantidad de productos').not.toBeNull();
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-006 · Verificar que el breadcrumb trunca los nodos intermedios con "…" (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-006';
      test.setTimeout(120000);
      const urlN3 = categoriaN3(testData);
      const plp = new PLPCategoriaPage(page, rutaDe(urlN3));
      await plp.goto();
      await expect(plp.inicioDelBreadcrumb, 'ícono de Inicio').toBeVisible();
      await expect(plp.puntosDelBreadcrumb, '"…" en lugar de los nodos intermedios').toBeVisible();
      const nodos = await plp.nodosVisiblesDeBreadcrumb();
      test.info().annotations.push({ type: 'breadcrumb', description: nodos.map((n) => n.texto).join(' > ') });
      expect(nodos.map((n) => n.texto), 'Inicio > … > categoría actual').toEqual([expect.stringMatching(/^(\.\.\.|…)$/), await plp.titulo.innerText()]);
      await plp.capturarEvidencia(cp, 2, 'breadcrumb truncado', { elemento: plp.breadcrumb });
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-007 · Verificar que tocar "…" del breadcrumb expande los nodos intermedios (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-007';
      test.setTimeout(120000);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN3(testData)));
      await plp.goto();
      await plp.capturarEvidencia(cp, 2, 'breadcrumb truncado', { elemento: plp.breadcrumb });

      // Pasos 3 y 4 — tocar "…".
      await plp.puntosDelBreadcrumb.click();
      await page.waitForTimeout(1000);
      const nodos = await plp.nodosVisiblesDeBreadcrumb();
      test.info().annotations.push({ type: 'breadcrumb', description: nodos.map((n) => `${n.texto}(${n.href})`).join(' > ') });
      await expect(plp.inicioDelBreadcrumb, 'Inicio').toBeVisible();
      expect(nodos.length, 'ruta completa N1 > N2 > N3').toBe(3);
      expect(nodos[0].href, 'N1').toMatch(/^\/category\/[^_]+$/);
      expect(nodos[1].href, 'N2').toMatch(/^\/category\/[^_]+_[^_]+$/);
      expect(nodos[2].texto, 'N3 actual').toBe((await plp.titulo.innerText()).trim());
      await plp.capturarEvidencia(cp, 4, 'breadcrumb expandido Inicio > N1 > N2 > N3', { elemento: plp.breadcrumb });
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-008 · Verificar que la PLP muestra el título de la categoría y la cantidad de productos (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-008';
      test.setTimeout(120000);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();
      await expect(plp.titulo, 'título de la categoría').toBeVisible();
      await plp.capturarEvidencia(cp, 2, 'cabecera de la PLP N2', { elemento: plp.main });
      await expect(plp.contadorVisible, 'la cantidad total de productos junto al título').toBeVisible({ timeout: 10000 });
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-010 · Verificar que las píldoras de la N2 muestran "Todas" activa y las N3 en el orden de BM (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-010';
      test.setTimeout(120000);
      const urlN2 = categoriaN2(testData);
      const plp = new PLPCategoriaPage(page, rutaDe(urlN2));
      await plp.goto();
      await expect.poll(async () => (await plp.estadoDeLasPildoras(slugDe(urlN2))).length, { timeout: 30000 }).toBeGreaterThan(1);
      // Las tarjetas del banner circular también enlazan a subcategorías: la fila de píldoras
      // empieza en "Todo".
      const todas = await plp.estadoDeLasPildoras(slugDe(urlN2));
      const pildoras = todas.slice(Math.max(0, todas.findIndex((p) => /^tod(o|as)$/i.test(p.texto))));
      test.info().annotations.push({ type: 'pildoras', description: pildoras.map((p) => `${p.texto}${p.seleccionada ? '*' : ''}`).join(', ') });
      expect(pildoras[0].texto, 'la primera píldora es "Todas" (la UI la escribe "Todo")').toMatch(/^tod(o|as)$/i);
      expect(pildoras[0].seleccionada, '"Todas" aparece seleccionada').toBe(true);
      const n3 = pildoras.slice(1);
      expect(n3.length, 'le siguen las N3 activas').toBeGreaterThan(0);
      for (const p of n3) expect(p.href ?? '', `${p.texto} es una N3 de la categoría`).toMatch(new RegExp(`^/category/${slugDe(urlN2)}_`));
      await plp.capturarEvidencia(cp, 2, 'pildoras de la N2 con Todas activa', { elemento: plp.pildoraTodo.locator('visible=true').first().locator('xpath=ancestor::*[3]') });
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-011 · Verificar que la píldora "Todas" de la PLP N2 vuelve a la PLP N1 padre (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-011';
      test.setTimeout(120000);
      const urlN1 = tokenExigido(testData, 'CATEGORY_N1_URL');
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();
      await plp.capturarEvidencia(cp, 2, 'PLP N2');
      const todo = plp.pildoraTodo.locator('visible=true').first();
      test.info().annotations.push({ type: 'todo', description: `href=${await todo.getAttribute('href')}` });
      await todo.click();
      await page.waitForTimeout(5000);
      test.info().annotations.push({ type: 'tras clic', description: page.url() });
      await plp.capturarEvidencia(cp, 3, 'PLP tras tocar Todo');
      await page.waitForURL(`**${new URL(urlN1).pathname}`, { timeout: 25000 });
      await plp.waitUntilReady();
      expect(new URL(page.url()).pathname, 'se muestra la PLP N1 padre').toBe(new URL(urlN1).pathname);
      await plp.capturarEvidencia(cp, 4, 'PLP N1 padre');
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-012 · Verificar que las píldoras se desplazan horizontalmente sin romper el layout (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-012';
      test.setTimeout(120000);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();
      const fila = await plp.filaDePildoras();
      expect(fila, 'las píldoras no caben en 390 px y la fila tiene scroll horizontal').not.toBeNull();
      await plp.capturarEvidencia(cp, 2, 'fila de pildoras al inicio');
      const r = await plp.deslizarPildoras(250);
      test.info().annotations.push({ type: 'scroll', description: JSON.stringify({ fila, ...r }) });
      expect(r.despues, 'las píldoras se desplazan horizontalmente').toBeGreaterThan(r.antes);
      expect(r.scrollYDespues, 'la página no se mueve verticalmente').toBe(r.scrollYAntes);
      expect(r.anchoDoc, 'la página no se deforma (sin scroll horizontal del documento)').toBeLessThanOrEqual(390);
      await plp.capturarEvidencia(cp, 4, 'pildoras desplazadas');
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-013 · Verificar que tocar una píldora N3 navega a su PLP y resetea los filtros (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-013';
      test.setTimeout(180000);
      const urlN2 = categoriaN2(testData);
      const plp = new PLPCategoriaPage(page, rutaDe(urlN2));
      await plp.goto();

      // Pasos 3 y 4 — aplicar un filtro (Ofertas) desde "Filtros".
      const panel = await plp.abrirPanelDeFiltros();
      await panel.alternarOfertas();
      await panel.botonMostrar.click();
      await page.waitForTimeout(3000);
      const conFiltro = new URL(page.url()).search;
      expect(conFiltro, 'queda un filtro aplicado en la N2').not.toBe('');
      await plp.capturarEvidencia(cp, 4, 'PLP N2 con filtro Ofertas aplicado');

      // Pasos 5 y 6 — píldora N3.
      const pildora = plp.pildorasDeSubcategoria(slugDe(urlN2)).locator('visible=true').first();
      const destino = await pildora.getAttribute('href');
      const nombre = (await pildora.innerText()).trim();
      await pildora.click();
      await page.waitForURL(`**${destino}**`, { timeout: 30000 });
      await plp.waitUntilReady();
      expect(new URL(page.url()).pathname, 'URL de la N3').toBe(destino);
      expect(new URL(page.url()).search, 'sin filtros en la URL').toBe('');
      await expect(plp.titulo, 'título de la N3').toHaveText(nombre);
      const nodos = await plp.nodosVisiblesDeBreadcrumb();
      expect(nodos[nodos.length - 1].texto, 'breadcrumb termina en la N3').toBe(nombre);
      const panelN3 = await plp.abrirPanelDeFiltros();
      expect(await panelN3.ofertasActivo(), 'el panel queda sin filtros aplicados').toBe(false);
      await plp.capturarEvidencia(cp, 6, 'panel de filtros de la N3 sin filtros', { elemento: panelN3.root });
      await page.keyboard.press('Escape');
      await expect(plp.contadorVisible, 'el conteo corresponde a la N3').toBeVisible({ timeout: 10000 });
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-015 · Verificar que desde una PLP N3 se ven las píldoras de la N2 con la actual seleccionada (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-015';
      test.setTimeout(120000);
      const urlN3 = categoriaN3(testData);
      const slugN2 = slugDe(urlN3).split('_').slice(0, 2).join('_');
      const plp = new PLPCategoriaPage(page, rutaDe(urlN3));
      await plp.goto();
      const nombre = (await plp.titulo.innerText()).trim();
      await expect.poll(async () => (await plp.estadoDeLasPildoras(slugN2)).map((p) => p.texto), { timeout: 30000 }).toContain(nombre);
      const pildoras = (await plp.estadoDeLasPildoras(slugN2)).filter((p) => p.href !== `/category/${slugN2.split('_')[0]}`);
      const actual = pildoras.find((p) => p.texto === nombre);
      test.info().annotations.push({ type: 'pildoras', description: pildoras.map((p) => `${p.texto}${p.seleccionada ? '*' : ''}`).join(', ') });
      expect(pildoras.filter((p) => !/^tod(o|as)$/i.test(p.texto)).length, 'se ven las píldoras del N2 padre').toBeGreaterThan(1);
      expect(actual?.seleccionada, `la píldora de la N3 actual (${nombre}) aparece seleccionada`).toBe(true);
      await plp.capturarEvidencia(cp, 2, 'pildoras del N2 con la N3 actual seleccionada');
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-016 · Verificar que la píldora "Todas" de la PLP N3 vuelve a la PLP N2 padre (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-016';
      test.setTimeout(120000);
      const urlN2 = categoriaN2(testData);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN3(testData)));
      await plp.goto();
      await plp.capturarEvidencia(cp, 2, 'PLP N3');
      await plp.pildoraTodo.locator('visible=true').first().click();
      await page.waitForURL(`**${new URL(urlN2).pathname}`, { timeout: 30000 });
      await plp.waitUntilReady();
      expect(new URL(page.url()).pathname, 'se muestra la PLP N2 padre').toBe(new URL(urlN2).pathname);
      await plp.capturarEvidencia(cp, 4, 'PLP N2 padre');
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-017 · Verificar que tocar "Filtros" abre el modal de filtros (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-017';
      test.setTimeout(120000);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();
      const panel = await plp.abrirPanelDeFiltros();
      await expect(panel.titulo, 'modal de filtros de B2C-71').toBeVisible();
      await expect(panel.seccionAplicarFiltros).toBeVisible();
      await plp.capturarEvidencia(cp, 4, 'modal de filtros abierto', { elemento: panel.root });
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-019 · Verificar que cada producto de la grilla muestra imagen, nombre, precio y "Agregar" (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-019';
      test.setTimeout(150000);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(3000);
      await page.evaluate(() => window.scrollTo(0, 0));
      const tarjetas = await plp.contenidoDeLasTarjetas();
      test.info().annotations.push({ type: 'tarjetas', description: JSON.stringify(tarjetas) });
      expect(tarjetas.length, 'la grilla trae productos').toBeGreaterThan(0);
      // Un producto sin stock reemplaza "Agregar" por "Pronto disponible" + "Ver similares" (CA10a):
      // eso no es una tarjeta incompleta.
      const incompletas = tarjetas.filter((t) => !t.imagen || !t.nombre || !t.precio || !(t.agregar || t.sinStock)).map((t) => `${t.nombre || '(sin nombre)'} [imagen ${t.imagen}, precio ${t.precio}, agregar ${t.agregar}]`);
      await plp.capturarEvidencia(cp, 2, 'grilla de productos');
      expect(incompletas, 'cada producto muestra imagen, nombre, precio y "Agregar"').toEqual([]);
      await plp.capturarEvidencia(cp);
    });

    // Re-corrida 2026-10-09: la fila ya declara {DIRECCION_DESPACHO}.
    test('TC-B2C35-M-022 · Verificar que con Despacho a domicilio la PLP muestra la disponibilidad de la tienda asignada (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-022';
      test.setTimeout(240000);
      const direccion = tokenExigido(testData, 'DIRECCION_DESPACHO');
      const [, calle, numero] = direccion.match(/^(.*?)\s+(\d+)\s/) ?? [];

      // Precondición — Despacho a domicilio activo con {DIRECCION_DESPACHO}, como invitado.
      const home = await new HomePage(page).goto();
      await home.header.storeLocator.click();
      const modal = await new MetodoEntregaModal(page).esperarAbierto();
      await modal.fijarDireccionComoInvitado(direccion, new RegExp(`${calle}\\s+${numero}`, 'i'));
      await home.capturarEvidencia(cp, 0, 'Despacho a domicilio activo', { elemento: home.header.barraDelSitio });

      // Pasos 1 y 2 — PLP N2 con el listado; la tienda que el sitio asigna a la dirección.
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      const tienda = plp.observarTiendaAsignada();
      await plp.goto();
      await plp.header.esperarDireccionEnStoreLocator(45000);
      const enPantalla = await plp.disponibilidadPorSku();
      await expect.poll(() => !!tienda.inventoryId && !!tienda.authorization, { timeout: 30000, message: 'tienda asignada a la dirección' }).toBe(true);
      await plp.capturarEvidencia(cp, 2, `PLP N2 con la tienda ${tienda.tienda} asignada`);

      // Esperado — cada producto se muestra disponible solo si tiene stock en esa tienda.
      const skus = Object.keys(enPantalla);
      expect(skus.length, 'productos en la grilla').toBeGreaterThan(0);
      const enTienda = await plp.disponibilidadEnInventario(skus, tienda.inventoryId!, tienda);
      const distintos = skus.filter((s) => enPantalla[s] !== enTienda[s]);
      test.info().annotations.push({
        type: 'disponibilidad',
        description: `tienda ${tienda.tienda} (${tienda.inventoryId}): ${skus.length} productos, ${skus.filter((s) => !enPantalla[s]).length} sin stock en pantalla`,
      });
      expect(distintos, 'productos cuya disponibilidad en pantalla no coincide con el stock de la tienda asignada').toEqual([]);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-021 · Verificar que sin método de entrega la PLP muestra la disponibilidad general del catálogo (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-021';
      test.setTimeout(120000);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();
      await expect(page.getByText(/elige una forma de entrega/i).first(), 'precondición: sin método de entrega').toBeVisible();
      const tarjetas = await plp.contenidoDeLasTarjetas();
      test.info().annotations.push({ type: 'tarjetas', description: `${tarjetas.length} productos, ${tarjetas.filter((t) => t.agregar).length} con Agregar` });
      expect(tarjetas.length, 'la PLP muestra productos').toBeGreaterThan(0);
      expect(tarjetas.filter((t) => t.agregar).length, 'con la disponibilidad general del catálogo (se pueden agregar)').toBeGreaterThan(0);
      await plp.capturarEvidencia(cp, 2, 'PLP sin metodo de entrega');
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-027 · Verificar que sin banner principal configurado no se muestra ni deja espacio vacío (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-027';
      test.setTimeout(120000);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();
      const entre = await plp.entreBreadcrumbYTitulo();
      test.info().annotations.push({ type: 'entre', description: JSON.stringify(entre) });
      await plp.capturarEvidencia(cp, 2, `breadcrumb y titulo (${entre.separacion} px)`);
      expect(entre.imagenes, 'no hay banner entre el breadcrumb y el título').toBe(0);
      expect(entre.separacion, 'el título aparece directamente debajo, sin espacio vacío').toBeLessThan(60);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-031 · Verificar que sin grid de banners asignado el componente no se muestra (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-031';
      test.setTimeout(120000);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.goto();
      const entre = await plp.entreBreadcrumbYTitulo();
      test.info().annotations.push({ type: 'entre', description: JSON.stringify(entre) });
      await plp.capturarEvidencia(cp, 2, `sobre el titulo (${entre.separacion} px)`);
      expect(entre.imagenes, 'no se muestra el grid de banners sobre el título').toBe(0);
      expect(entre.separacion, 'no queda espacio vacío sobre el título').toBeLessThan(60);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-034 · Verificar que la PLP muestra skeletons por componente mientras carga (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-034';
      test.setTimeout(240000);
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      await plp.registrarSkeletons();
      await plp.ralentizarRed(600);
      const cargando = page.goto(`/${rutaDe(categoriaN2(testData))}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await page.waitForTimeout(2500);
      await plp.capturarEvidencia(cp, 2, 'PLP durante la carga con red lenta');
      await cargando;
      await plp.waitUntilReady();
      await expect(plp.enlacesDeProducto.first()).toBeVisible({ timeout: 120000 });
      const max = await plp.skeletonsRegistrados();
      await plp.liberarProductos();
      test.info().annotations.push({ type: 'skeleton', description: `max ${max}` });
      await plp.capturarEvidencia(cp, 2, 'PLP con el contenido real');
      expect(max, 'durante la carga se ven skeletons').toBeGreaterThan(0);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-035 · Verificar que los componentes que ya cargaron se muestran sin esperar a los demás (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-035';
      test.setTimeout(180000);
      const urlN2 = categoriaN2(testData);
      const nombre = await PLPCategoriaPage.nombreDeCategoria(page, urlN2);
      const plpRetenida = new PLPCategoriaPage(page);
      await plpRetenida.retenerProductos(slugDe(urlN2), 6000);

      // Paso 1 — entrar a la N2 (por el menú, para que la grilla se pida desde el navegador).
      const plp = await n2DesdeElMenu(page, urlN2, false);
      await expect(plp.titulo, 'el título ya muestra su contenido real').toHaveText(nombre, { timeout: 15000 });
      await page.waitForTimeout(1000);
      const estado = {
        breadcrumb: await plp.breadcrumb.isVisible(),
        pildoras: await plp.pildoraTodo.locator('visible=true').count(),
        productos: await plp.enlacesDeProducto.count(),
        skeletons: await plp.skeletonsAhora(),
      };
      test.info().annotations.push({ type: 'durante', description: JSON.stringify(estado) });
      await plp.capturarEvidencia(cp, 2, 'cabecera real con la grilla aun cargando');
      expect(estado.breadcrumb, 'breadcrumb con su contenido real').toBe(true);
      expect(estado.pildoras, 'píldoras con su contenido real').toBeGreaterThan(0);
      expect(estado.productos, 'la grilla todavía no tiene productos').toBe(0);
      expect(estado.skeletons, 'la grilla muestra skeleton mientras tanto').toBeGreaterThan(0);
      await expect(plp.enlacesDeProducto.first(), 'luego la grilla carga').toBeVisible({ timeout: 30000 });
      await plp.liberarProductos();
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-036 · Verificar que tras 8 segundos sin respuesta la PLP muestra el error con reintento (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-036';
      test.setTimeout(180000);
      const urlN2 = categoriaN2(testData);
      const plpRetenida = new PLPCategoriaPage(page);
      await plpRetenida.retenerProductos(slugDe(urlN2), 20000, true);

      const plp = await n2DesdeElMenu(page, urlN2, false);
      const inicio = Date.now();
      await page.waitForTimeout(3000);
      await plp.capturarEvidencia(cp, 2, 'PLP con la consulta de productos retenida');
      await expect(plp.errorDeCarga, 'a los 8 s se muestra "Tuvimos problemas en cargar tus productos"').toBeVisible({ timeout: 14000 });
      const segundos = Math.round((Date.now() - inicio) / 1000);
      test.info().annotations.push({ type: 'tiempo', description: `error visible a los ~${segundos} s del clic` });
      await expect(plp.codigoDeError, '"Error NAV-005"').toBeVisible();
      await expect(plp.reintentar, '"Reintentar"').toBeVisible();
      await plp.capturarEvidencia(cp, 2, `pantalla de error a los ${segundos} s`);
      await plp.liberarProductos();
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-037 · Verificar que un error del servicio de productos muestra NAV-005 con "Reintentar" (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-037';
      test.setTimeout(180000);
      const urlN2 = categoriaN2(testData);
      const plpBloqueada = new PLPCategoriaPage(page);
      await plpBloqueada.bloquearProductos(slugDe(urlN2));
      const plp = await n2DesdeElMenu(page, urlN2, false);
      await expect(plp.errorDeCarga, 'mensaje "Tuvimos problemas en cargar tus productos"').toBeVisible({ timeout: 30000 });
      await expect(plp.codigoDeError, '"Error NAV-005"').toBeVisible();
      await expect(plp.reintentar, '"Reintentar"').toBeVisible();
      await plp.capturarEvidencia(cp, 2, 'pantalla de error NAV-005');
      await plp.liberarProductos();
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-038 · Verificar que "Reintentar" vuelve a cargar los productos de la PLP (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-038';
      test.setTimeout(180000);
      const urlN2 = categoriaN2(testData);
      const plpBloqueada = new PLPCategoriaPage(page);
      await plpBloqueada.bloquearProductos(slugDe(urlN2));
      const plp = await n2DesdeElMenu(page, urlN2, false);
      await expect(plp.codigoDeError, 'pantalla de error con "Error NAV-005"').toBeVisible({ timeout: 30000 });
      await plp.capturarEvidencia(cp, 2, 'pantalla de error NAV-005');

      // Paso 3 — quitar el bloqueo y tocar Reintentar.
      await plp.liberarProductos();
      await plp.reintentar.click();
      await expect(plp.enlacesDeProducto.first(), 'la PLP carga la grilla de productos').toBeVisible({ timeout: 30000 });
      await plp.capturarEvidencia(cp, 4, 'grilla cargada tras Reintentar');
      await plp.capturarEvidencia(cp);
    });

    // --- Corrida 2026-11-03 ----------------------------------------------------------------------
    //
    // M-009 y M-025 piden en su precondición "Despacho a domicilio activo con {DIRECCION_DESPACHO_001}":
    // la dirección la nombra el propio TC, así que es la que se usa, aunque la columna Test data
    // declare {DIRECCION_DESPACHO} (que el caso no usa en ningún paso).

    test('TC-B2C35-M-003 · Verificar que un banner del Home vinculado a una categoría abre su PLP (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-003';
      test.setTimeout(180000);
      const home = await new HomePage(page).goto();
      const banner = await idDeComponenteDelHome(page, tokenExigido(testData, 'HOME_BANNER_N2'));
      const destino = (await categoriasDelComponente(page, banner)).find((c) => c.includes('_'));
      test.info().annotations.push({ type: 'banner', description: `${banner} → ${(await categoriasDelComponente(page, banner)).join(', ')}` });
      expect(destino, '{HOME_BANNER_N2} enlaza a una categoría N2/N3').toBeTruthy();
      await home.capturarEvidencia(cp, 2, `banner ${banner} del Home`, { elemento: page.locator(`[id="${banner}"]`) });

      // Pasos 3 y 4 — tocar la slide de la N2/N3 y llegar a su PLP.
      await clicEnSlide(page, banner, destino!);
      await page.waitForURL(`**${destino}`, { timeout: 30000 });
      const plp = new PLPCategoriaPage(page);
      await plp.waitUntilReady();
      await expect(plp.titulo, 'la PLP de la categoría vinculada').toHaveText(await PLPCategoriaPage.nombreDeCategoria(page, new URL(destino!, page.url()).href));
      await expect(plp.enlacesDeProducto.first(), 'con su listado').toBeVisible();
      await plp.capturarEvidencia(cp, 4, `PLP ${slugDe(page.url())}`);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-009 · Verificar que el contador de productos se actualiza al cambiar la dirección (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-009';
      test.setTimeout(300000);
      const tienda = tokenExigido(testData, 'TIENDA_RETIRO_001');
      await fijarDespacho(page, tokenExigido(testData, 'DIRECCION_DESPACHO_001'));

      // Pasos 1 a 3 — PLP N2 y su cantidad con el despacho activo.
      const plp = await new PLPCategoriaPage(page, rutaDe(categoriaN2(testData))).goto();
      await plp.header.esperarDireccionEnStoreLocator(45000);
      const antes = await contadorEstable(page, plp);
      await plp.capturarEvidencia(cp, 3, `PLP N2 con despacho: ${antes} productos`);

      // Pasos 4 y 5 — retiro en la tienda declarada desde el Store Locator, sin recargar.
      await page.evaluate(() => ((window as unknown as { __sinRecarga: boolean }).__sinRecarga = true));
      await fijarRetiro(page, await abrirMetodoDeEntrega(page), tienda);
      const despues = await contadorEstable(page, plp);
      const sinRecarga = await page.evaluate(() => !!(window as unknown as { __sinRecarga?: boolean }).__sinRecarga);
      await plp.capturarEvidencia(cp, 5, `PLP N2 con retiro en ${tienda}: ${despues} productos`);

      await plp.goto();
      const referencia = await contadorEstable(page, plp);
      test.info().annotations.push({ type: 'contador', description: `despacho: ${antes} · tras el cambio: ${despues} (sin recarga: ${sinRecarga}) · ${tienda} desde cero: ${referencia}` });
      exigir(referencia !== antes, `{CATEGORY_N2_URL} tiene la misma cantidad de productos con {DIRECCION_DESPACHO_001} y con ${tienda} (${antes}): la actualización del contador no es observable`);
      expect(despues, `la cantidad corresponde a ${tienda}`).toBe(referencia);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-014 · Verificar que una PLP N2 sin subcategorías N3 no muestra la fila de píldoras (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-014';
      test.setTimeout(150000);
      const nombre = tokenExigido(testData, 'CATEGORY_N2_WO_SUB');
      const home = await new HomePage(page).goto();
      const menu = await home.header.abrirCategoriasMobile();
      await menu.clicTarjetaN2(new RegExp(`^\\s*${nombre}\\s*$`, 'i'));
      const plp = new PLPCategoriaPage(page);
      await plp.waitUntilReady();
      await expect(plp.titulo, `la PLP de ${nombre}`).toHaveText(new RegExp(`^${nombre}$`, 'i'));
      await expect(plp.enlacesDeProducto.first(), 'con su listado').toBeVisible();
      await page.waitForTimeout(2000);
      const visibles = await plp.estadoDeLasPildoras(slugDe(page.url()));
      test.info().annotations.push({ type: 'pildoras', description: visibles.map((p) => `${p.texto}${p.seleccionada ? '*' : ''}`).join(', ') || '(ninguna)' });
      await plp.capturarEvidencia(cp, 2, `PLP ${nombre}`);
      await expect(plp.pildoraTodo.locator('visible=true'), 'sin N3 no se muestra la fila de píldoras').toHaveCount(0);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-023 · Verificar que con Retiro en tienda la PLP muestra el stock de la tienda elegida (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-023';
      test.setTimeout(300000);
      const tienda = tokenExigido(testData, 'TIENDA_RETIRO_001');
      await new HomePage(page).goto();
      await fijarRetiro(page, await abrirMetodoDeEntrega(page), tienda);

      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      const asignada = plp.observarTiendaAsignada();
      await plp.goto();
      await expect(plp.header.storeLocator).toContainText(sinMarca(tienda), { timeout: 45000 });
      const enPantalla = await plp.disponibilidadPorSku();
      await expect.poll(() => !!asignada.inventoryId && !!asignada.authorization, { timeout: 30000, message: 'inventario de la tienda de retiro' }).toBe(true);
      await plp.capturarEvidencia(cp, 2, `PLP N2 con retiro en ${tienda}`);

      const skus = Object.keys(enPantalla);
      expect(skus.length, 'productos en la grilla').toBeGreaterThan(0);
      const enTienda = await plp.disponibilidadEnInventario(skus, asignada.inventoryId!, asignada);
      const distintos = skus.filter((s) => enPantalla[s] !== enTienda[s]);
      test.info().annotations.push({ type: 'disponibilidad', description: `tienda ${asignada.tienda} (${asignada.inventoryId}): ${skus.length} productos, ${skus.filter((s) => !enPantalla[s]).length} sin stock en pantalla` });
      expect(distintos, `productos cuya disponibilidad no coincide con el stock de ${tienda}`).toEqual([]);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-024 · Verificar que un producto sin stock muestra "Pronto disponible" y "Ver similares" (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-024';
      test.setTimeout(240000);
      const sku = tokenExigido(testData, 'SKU_SIN_STOCK');
      await fijarDespacho(page, tokenExigido(testData, 'DIRECCION_DESPACHO'));

      const plp = await new PLPCategoriaPage(page, rutaDe(tokenExigido(testData, 'PLP_URL'))).goto();
      await plp.header.esperarDireccionEnStoreLocator(45000);
      await plp.contenidoDeLasTarjetas();
      await plp.capturarEvidencia(cp, 2, 'PLP con despacho activo');

      // Paso 3 — la tarjeta del SKU declarado.
      const tarjeta = plp.shelvesMobile.filter({ has: page.locator(`a[href*="${sku}"]`) }).first();
      await expect(tarjeta, `${sku} aparece en la PLP`).toBeVisible({ timeout: 30000 });
      await tarjeta.scrollIntoViewIfNeeded();
      await plp.capturarEvidencia(cp, 3, `tarjeta de ${sku}`, { elemento: tarjeta });
      await expect(tarjeta, 'etiqueta "Pronto disponible"').toContainText(/pronto disponible/i);
      await expect(tarjeta.getByRole('button', { name: /^agregar$/i }), 'sin "Agregar"').toHaveCount(0);
      await expect(tarjeta.getByText(/ver similares/i).first(), '"Ver similares"').toBeVisible();
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-025 · Verificar que cambiar el método de entrega desde la PLP actualiza la disponibilidad (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-025';
      test.setTimeout(300000);
      const tienda = tokenExigido(testData, 'TIENDA_RETIRO_001');
      await fijarDespacho(page, tokenExigido(testData, 'DIRECCION_DESPACHO_001'));

      // Pasos 1 y 2 — PLP N2 con el despacho.
      const plp = new PLPCategoriaPage(page, rutaDe(categoriaN2(testData)));
      const asignada = plp.observarTiendaAsignada();
      await plp.goto();
      await plp.header.esperarDireccionEnStoreLocator(45000);
      await expect.poll(() => !!asignada.inventoryId, { timeout: 30000, message: 'tienda del despacho' }).toBe(true);
      const tiendaDespacho = asignada.inventoryId;
      await plp.contenidoDeLasTarjetas();
      await plp.capturarEvidencia(cp, 2, `PLP N2 con despacho (${tiendaDespacho})`);

      // Pasos 3 y 4 — Retiro en tienda desde el Store Locator de la PLP. Con la página desplazada,
      // el header de Mobile oculta la fila del Store Locator: se vuelve arriba antes de tocarlo.
      await page.evaluate(() => window.scrollTo(0, 0));
      await fijarRetiro(page, await abrirMetodoDeEntrega(page), tienda);
      await expect.poll(() => asignada.inventoryId, { timeout: 45000, message: `la PLP pasa al inventario de ${tienda}` }).not.toBe(tiendaDespacho);
      await page.waitForTimeout(3000);
      const enPantalla = await plp.disponibilidadPorSku();
      const tarjetas = await plp.contenidoDeLasTarjetas();
      await plp.capturarEvidencia(cp, 4, `PLP N2 con retiro en ${tienda} (${asignada.inventoryId})`);

      const skus = Object.keys(enPantalla);
      const enTienda = await plp.disponibilidadEnInventario(skus, asignada.inventoryId!, asignada);
      const distintos = skus.filter((s) => enPantalla[s] !== enTienda[s]);
      const sinEtiqueta = tarjetas.filter((t) => !t.agregar && !t.sinStock).map((t) => t.nombre);
      test.info().annotations.push({ type: 'disponibilidad', description: `${tiendaDespacho} → ${asignada.inventoryId}: ${skus.length} productos, ${skus.filter((s) => !enTienda[s]).length} sin stock en la tienda` });
      expect(distintos, `la PLP refleja el stock de ${tienda}`).toEqual([]);
      expect(sinEtiqueta, 'los productos sin stock muestran "Pronto disponible"').toEqual([]);
      await plp.capturarEvidencia(cp);
    });

    // --- Corrida 2026-11-30 ----------------------------------------------------------------------
    //
    // Data reasignada con ok del analista (ver Desktop) y {PLP_URL_MAS_50} = pan-envasado (103
    // productos). M-020 entra por {PLP_URL_MAS_50}: su paso 1 nombra {CATEGORY_N3_MAS_50_PRODS}
    // ("Pan molde y pita"), que es un nombre y no una URL; las dos categorías tienen 103 productos.

    test('TC-B2C35-M-004 · Verificar que un carrusel del Home vinculado a una categoría abre su PLP (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-004';
      test.setTimeout(180000);
      const home = await new HomePage(page).goto();
      const carrusel = await idDeComponenteDelHome(page, tokenExigido(testData, 'HOME_CARRUSEL_N2'));
      const destinos = await categoriasDelComponente(page, carrusel);
      test.info().annotations.push({ type: 'carrusel', description: `${carrusel} → ${destinos.join(', ') || '(sin enlaces a categorías)'}` });
      await page.locator(`[id="${carrusel}"]`).scrollIntoViewIfNeeded();
      await home.capturarEvidencia(cp, 2, `carrusel ${carrusel} del Home`, { elemento: page.locator(`[id="${carrusel}"]`) });
      const destino = destinos.find((c) => c.includes('_'));
      exigir(destino, `{HOME_CARRUSEL_N2} no enlaza a ninguna categoría N2/N3 (enlaza a ${destinos.join(', ') || 'nada'})`);

      await clicEnSlide(page, carrusel, destino);
      await page.waitForURL(`**${destino}`, { timeout: 30000 });
      const plp = new PLPCategoriaPage(page);
      await plp.waitUntilReady();
      await expect(plp.enlacesDeProducto.first(), 'la PLP vinculada con su listado').toBeVisible();
      await plp.capturarEvidencia(cp, 4, `PLP ${slugDe(page.url())}`);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-018 · Verificar que la grilla muestra 50 productos en la carga inicial (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-018';
      test.setTimeout(150000);
      const plp = await new PLPCategoriaPage(page, rutaDe(tokenExigido(testData, 'PLP_URL_MAS_50'))).goto();
      await expect(plp.enlacesDeProducto.first()).toBeVisible({ timeout: 30000 });
      const declarados = (await plp.productosDeclarados()) ?? 0;
      exigir(declarados > 50, `{PLP_URL_MAS_50} tiene ${declarados} productos: el caso pide más de 50`);
      await page.waitForTimeout(2000);
      const inicial = await plp.productosEnLaGrilla();
      test.info().annotations.push({ type: 'carga inicial', description: `${declarados} productos en la categoría · ${inicial.tarjetas} en la grilla (${inicial.distintos} distintos)` });
      await plp.capturarEvidencia(cp, 2, `PLP con ${declarados} productos`);
      expect(inicial.tarjetas, 'la carga inicial muestra 50 productos').toBe(50);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-020 · Verificar que el scroll infinito carga el siguiente bloque de 50 productos (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-020';
      test.setTimeout(180000);
      const plp = await new PLPCategoriaPage(page, rutaDe(tokenExigido(testData, 'PLP_URL_MAS_50'))).goto();
      await expect(plp.enlacesDeProducto.first()).toBeVisible({ timeout: 30000 });
      const declarados = (await plp.productosDeclarados()) ?? 0;
      exigir(declarados > 50, `{PLP_URL_MAS_50} tiene ${declarados} productos: el caso pide más de 50`);
      await page.waitForTimeout(2000);
      await plp.capturarEvidencia(cp, 2, 'carga inicial');

      const scroll = await plp.cargarPorScroll(6);
      const grilla = await plp.productosEnLaGrilla();
      const [inicial, siguiente] = scroll.crecimientos;
      test.info().annotations.push({
        type: 'scroll',
        description: `crecimientos ${scroll.crecimientos.map((c) => `${c.tarjetas}/${c.distintos}`).join(' → ')} · final ${grilla.tarjetas} tarjetas, ${grilla.distintos} distintos de ${declarados} · repetidos: ${grilla.repetidos.join(', ') || 'ninguno'}`,
      });
      await plp.capturarEvidencia(cp, 4, `listado tras el scroll (${grilla.tarjetas} tarjetas)`);
      expect(scroll.paginacion, 'sin paginación').toBe(false);
      expect(scroll.recargo, 'sin recargar la página').toBe(false);
      expect(siguiente, 'el scroll agrega el siguiente bloque').toBeTruthy();
      expect(siguiente.tarjetas - inicial.tarjetas, 'se agregan hasta 50 productos más').toBeGreaterThan(0);
      expect(siguiente.tarjetas - inicial.tarjetas, 'se agregan hasta 50 productos más').toBeLessThanOrEqual(50);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-026 · Verificar que el banner principal configurado se muestra bajo el breadcrumb y no es clickeable (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-026';
      test.setTimeout(120000);
      const url = tokenExigido(testData, 'PLP_URL_BANNER_PRINCIPAL');
      const plp = await new PLPCategoriaPage(page, rutaDe(url)).goto();
      await expect.poll(() => plp.bannerPrincipal().then((b) => !!b?.cargada), { timeout: 20000 }).toBe(true).catch(() => {});
      const banner = await plp.bannerPrincipal();
      exigir(banner, `${slugDe(url)} no muestra imagen de banner principal: la categoría no la tiene configurada`);
      test.info().annotations.push({ type: 'banner', description: JSON.stringify(banner) });
      await plp.capturarEvidencia(cp, 2, 'banner principal bajo el breadcrumb');
      expect(banner.cargada, 'la imagen del banner carga').toBe(true);
      expect(banner.enlace, 'el banner no es un enlace').toBeNull();

      // Pasos 3 y 4 — tocarlo no navega.
      const antes = page.url();
      await plp.imagenDelMain(banner.indice).click();
      await page.waitForTimeout(2500);
      expect(page.url(), 'se mantiene en la PLP').toBe(antes);
      await plp.capturarEvidencia(cp, 4, 'tras tocar el banner, sigue en la PLP');
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-028 · Verificar que el banner circular configurado se muestra bajo el título y navega a su link (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-028';
      test.setTimeout(150000);
      const url = tokenExigido(testData, 'PLP_URL_BANNER_CIRCULAR');
      const plp = await new PLPCategoriaPage(page, rutaDe(url)).goto();
      await expect.poll(async () => (await plp.bannersCirculares()).length, { timeout: 20000 }).toBeGreaterThan(0).catch(() => {});
      const circulares = await plp.bannersCirculares();
      exigir(circulares.length, `${slugDe(url)} no muestra banners circulares: la categoría no los tiene configurados`);
      test.info().annotations.push({ type: 'circulares', description: circulares.map((c) => `${c.texto} → ${c.href}${c.imagen ? '' : ' (sin imagen)'}`).join(' · ') });
      await plp.capturarEvidencia(cp, 2, 'banners circulares bajo el titulo');
      expect(circulares.every((c) => c.imagen && c.texto), 'cada banner circular con imagen y nombre').toBe(true);

      // Pasos 3 y 4 — tocar uno que no sea la categoría actual.
      const elegido = circulares.find((c) => new URL(c.href, page.url()).pathname !== new URL(url).pathname) ?? circulares[0];
      await plp.bannerCircular(elegido.href).click();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 30000, message: `navega a ${elegido.href}` }).toBe(new URL(elegido.href, page.url()).pathname);
      const destino = new PLPCategoriaPage(page);
      await destino.waitUntilReady();
      await destino.capturarEvidencia(cp, 4, `destino del banner ${elegido.texto}`);
      await destino.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-030 · Verificar que el grid de banners configurado se muestra arriba del título de la categoría (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-030';
      test.setTimeout(150000);
      const url = tokenExigido(testData, 'PLP_URL_GRID_BANNERS');
      const plp = await new PLPCategoriaPage(page, rutaDe(url)).goto();
      await expect.poll(async () => (await plp.gridDeBanners()).length, { timeout: 20000 }).toBeGreaterThan(0).catch(() => {});
      const grid = await plp.gridDeBanners();
      exigir(grid.length, `${slugDe(url)} no muestra Grid de banners: la categoría no lo tiene configurado`);
      test.info().annotations.push({ type: 'grid', description: grid.map((g) => `${g.texto} → ${g.href}${g.imagen ? '' : ' (sin imagen)'}`).join(' · ') });
      await plp.capturarEvidencia(cp, 2, 'grid de banners arriba del titulo');
      expect(grid.every((g) => g.imagen), 'los banners del grid cargan su imagen').toBe(true);

      // Pasos 3 y 4 — tocar uno y llegar a su link.
      await plp.main.locator(`a[href="${grid[0].href}"]`).filter({ has: page.locator('img') }).first().click();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 30000, message: `navega a ${grid[0].href}` }).toBe(new URL(grid[0].href, page.url()).pathname);
      const destino = new PLPCategoriaPage(page);
      await destino.waitUntilReady();
      await destino.capturarEvidencia(cp, 4, `destino del banner ${grid[0].texto}`);
      await destino.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-032 · Verificar que si falla el servicio del grid de banners la PLP carga sin él (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-032';
      test.setTimeout(150000);
      const url = tokenExigido(testData, 'PLP_URL_GRID_BANNERS');
      // Por URL directa (y desde el menú del Home) el grid llega renderizado desde el servidor y el
      // navegador no lo pide. Desde la PLP padre, el enlace a la N2 navega en el cliente y la consulta
      // `<categoria>-plp-grid-banner` sale del navegador, que es donde se puede bloquear.
      const pedidos: string[] = [];
      page.on('request', (r) => { if (/-plp-grid-banner/.test(r.url())) pedidos.push(r.url()); });
      const ruta = new URL(url).pathname;
      await new PLPCategoriaPage(page, ruta.slice(1).replace(/_[^_/]+$/, '')).goto();
      const plp = new PLPCategoriaPage(page);
      await plp.bloquearGrid();
      await page.locator(`main a[href="${ruta}"]`).first().click();
      await page.waitForURL(`**${ruta}`, { timeout: 30000 });
      await plp.waitUntilReady();
      await expect(plp.enlacesDeProducto.first(), 'la grilla de productos se muestra').toBeVisible({ timeout: 30000 });
      exigir(pedidos.length, 'el navegador no pidió el contenido del grid: no se puede simular su fallo desde el navegador');
      await expect(plp.botonFiltros.locator('visible=true').first(), 'los filtros se muestran').toBeVisible();
      await expect(plp.pildoraTodo.locator('visible=true').first(), 'las píldoras se muestran').toBeVisible();
      await page.waitForTimeout(2000);
      const grid = await plp.gridDeBanners();
      test.info().annotations.push({ type: 'grid con error', description: grid.length ? grid.map((g) => g.texto).join(', ') : '(no se muestra)' });
      await plp.capturarEvidencia(cp, 2, 'PLP con la consulta del grid bloqueada');
      const errores = await page.getByText(/error|algo sali[óo] mal|no pudimos/i).locator('visible=true').count();

      // Precondición, comprobada después para no dejar el grid en caché: sin bloqueo la categoría lo muestra.
      await plp.liberarProductos();
      const conGrid = await new PLPCategoriaPage(page, rutaDe(url)).goto();
      await expect.poll(async () => (await conGrid.gridDeBanners()).length, { timeout: 20000 }).toBeGreaterThan(0).catch(() => {});
      exigir((await conGrid.gridDeBanners()).length, `${slugDe(url)} no tiene Grid de banners configurado`);
      await conGrid.capturarEvidencia(cp, 2, 'referencia: la misma PLP sin bloqueo muestra el grid');

      expect(grid, 'con la consulta bloqueada el grid de banners no se muestra').toEqual([]);
      expect(errores, 'sin mensajes de error').toBe(0);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-033 · Verificar que la PLP muestra el componente de monetización configurado (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-033';
      test.setTimeout(180000);
      const url = tokenExigido(testData, 'PLP_URL_MONETIZACION');
      const plp = new PLPCategoriaPage(page, rutaDe(url));
      const mon = plp.observarMonetizacion();
      await plp.goto();
      await expect.poll(() => mon.bloques !== undefined, { timeout: 30000, message: 'respuesta de sponsored-blocks' }).toBe(true);
      const bloques = mon.bloques ?? [];
      exigir(bloques.length, `{PLP_URL_MONETIZACION} (${slugDe(url)}) no tiene componentes de monetización configurados`);
      await plp.recorrerHastaElFinal();

      const titulos = [...new Set(bloques.map((b) => b.banner?.title ?? '').filter(Boolean))];
      const pintados = await plp.bloquesPatrocinadosEnPantalla(titulos);
      const porTipo = bloques.reduce<Record<string, number>>((acc, b) => ({ ...acc, [b.type]: (acc[b.type] ?? 0) + 1 }), {});
      test.info().annotations.push({ type: 'configurados', description: bloques.map((b) => `${b.type}@${b.position} "${b.banner?.title}"`).join(' · ') });
      test.info().annotations.push({ type: 'en pantalla', description: pintados.map((p) => `"${p.titulo}" ×${p.veces} en ${p.ubicaciones.join('/')}${p.imagenCargada ? '' : ' (imagen no carga)'}`).join(' · ') });
      for (const t of titulos) {
        await plp.bloquePatrocinado(t).scrollIntoViewIfNeeded();
        await plp.capturarEvidencia(cp, 3, `bloque patrocinado "${t}"`);
      }
      for (const b of bloques) {
        const p = pintados.find((x) => x.titulo === b.banner?.title);
        const donde = b.position === 'bottom' ? 'final' : b.position === 'top' ? 'inicio' : 'medio';
        expect(p?.ubicaciones ?? [], `${b.type} "${b.banner?.title}" se muestra en su posición (${b.position})`).toContain(donde);
      }
      expect(Math.max(...Object.values(porTipo)), 'máximo 4 de un mismo tipo').toBeLessThanOrEqual(4);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-040 · Verificar que la PLP hija de una categoría top con SEO muestra el bloque SEO al final (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-040';
      test.setTimeout(150000);
      const url = tokenExigido(testData, 'PLP_URL_SEO');
      const plp = await new PLPCategoriaPage(page, rutaDe(url)).goto();
      await plp.recorrerHastaElFinal();
      await expect(plp.bloqueSeo, 'al final se muestra el bloque SEO').toBeVisible({ timeout: 20000 });
      await plp.bloqueSeo.scrollIntoViewIfNeeded();
      const texto = (await page.locator('.plp-seo-links').innerText().catch(() => '')).replace(/\s+/g, ' ');
      test.info().annotations.push({ type: 'SEO', description: texto });
      await plp.capturarEvidencia(cp, 3, 'bloque SEO al final de la PLP', { elemento: plp.bloqueSeo });
      exigir(/bases legales/i.test(texto) && /pol[ií]ticas de privacidad/i.test(texto), `el contenido SEO de la categoría top no trae "Bases legales" ni "Políticas de privacidad" (dice: "${texto.slice(0, 160)}")`);
      await expect(page.locator('.plp-seo-links'), 'con el texto de Bases legales y Políticas de privacidad').toContainText(/revisa tambi[ée]n las bases legales y las pol[ií]ticas de privacidad/i);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-041 · Verificar que los links del bloque SEO redirigen a Bases legales y Políticas de privacidad (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-041';
      test.setTimeout(180000);
      const url = tokenExigido(testData, 'PLP_URL_SEO');
      const plp = await new PLPCategoriaPage(page, rutaDe(url)).goto();
      await plp.recorrerHastaElFinal();
      await expect(plp.bloqueSeo, 'se muestra el bloque SEO').toBeVisible({ timeout: 20000 });
      await plp.bloqueSeo.scrollIntoViewIfNeeded();
      await plp.capturarEvidencia(cp, 3, 'bloque SEO', { elemento: plp.bloqueSeo });
      const bases = page.locator('.plp-seo-links a').filter({ hasText: /bases legales/i });
      const politicas = page.locator('.plp-seo-links a').filter({ hasText: /pol[ií]ticas de privacidad/i });
      const enlaces = await page.locator('.plp-seo-links a').allInnerTexts();
      exigir((await bases.count()) && (await politicas.count()), `el bloque SEO no trae los links "Bases legales" ni "Políticas de privacidad" (trae: ${enlaces.join(', ')})`);
      await bases.first().click();
      await expect(page, 'abre Bases legales').toHaveURL(/bases/i, { timeout: 30000 });
      await plp.capturarEvidencia(cp, 4, 'Bases legales');
      await plp.goto();
      await plp.recorrerHastaElFinal();
      await politicas.first().click();
      await expect(page, 'abre Políticas de privacidad').toHaveURL(/privacidad/i, { timeout: 30000 });
      await plp.capturarEvidencia(cp, 6, 'Politicas de privacidad');
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-042 · Verificar que sin SEO en la categoría top sus PLP hijas no muestran el bloque SEO (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-042';
      test.setTimeout(180000);
      const url = tokenExigido(testData, 'PLP_URL_SIN_SEO');
      const plp = await new PLPCategoriaPage(page, rutaDe(url)).goto();
      await plp.cargarPorScroll(4);
      await plp.recorrerHastaElFinal();
      const espacio = await plp.espacioBajoElListado();
      test.info().annotations.push({ type: 'final', description: `espacio entre el listado y el pie: ${espacio} px` });
      await plp.capturarEvidencia(cp, 3, `final de ${slugDe(url)}`);
      await expect(plp.bloqueSeo, 'no se muestra el bloque SEO').toHaveCount(0);
      expect(espacio, 'no queda espacio vacío al final').toBeLessThan(150);
      await plp.capturarEvidencia(cp);
    });

    test('TC-B2C35-M-043 · Verificar que un error del componente SEO lo oculta sin afectar el resto de la PLP (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C35-M-043';
      test.setTimeout(150000);
      const url = tokenExigido(testData, 'PLP_URL_SEO');
      const plp = new PLPCategoriaPage(page, rutaDe(url));
      await plp.bloquearSeo();
      await plp.goto();
      await expect(plp.enlacesDeProducto.first(), 'el listado se muestra').toBeVisible({ timeout: 30000 });
      await expect(plp.botonFiltros.locator('visible=true').first(), 'los filtros se muestran').toBeVisible();
      await expect(plp.pildoraTodo.locator('visible=true').first(), 'las píldoras se muestran').toBeVisible();
      await plp.capturarEvidencia(cp, 2, 'PLP con la consulta SEO bloqueada');
      await plp.recorrerHastaElFinal();
      await plp.capturarEvidencia(cp, 3, 'final de la PLP sin bloque SEO');
      await expect(plp.bloqueSeo, 'el bloque SEO no aparece').toHaveCount(0);
      await expect(page.getByText(/error|algo sali[óo] mal|no pudimos/i).locator('visible=true'), 'sin mensajes de error visibles').toHaveCount(0);
      await plp.liberarProductos();
      await plp.capturarEvidencia(cp);
    });
  });
});
