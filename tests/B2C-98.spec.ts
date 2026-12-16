import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { exigir } from './support/precondicion';
import { ListadoProductos } from './pages/ListadoProductos';
import { PanelFiltros } from './pages/PanelFiltros';

/**
 * B2C-98 — Filtros "Marca", "Tipo de envase" y "Formato" del panel de filtros.
 *
 * Están aquí los 10 TC de la planilla que se pudieron ejecutar con la data que declaran. Los
 * otros cuatro —D-001, D-007, D-008 y D-013— no tienen `test()`: el equipo los lleva a mano (la
 * planilla los da por Aprobado sin una corrida automatizada). No re-automatizarlos.
 *
 * Y eso **no es un defecto del front**, que es la conclusión fácil al ver el panel: la respuesta
 * de `product-search` para ese contexto sí trae los refinements `c_tipoEnvase` y `c_formato`,
 * pero con la lista de valores **vacía**, y CA2/CA4 piden justamente que solo se muestren los
 * atributos con al menos un producto disponible. No renderizarlos es el comportamiento correcto;
 * lo que falta es un contexto donde esos atributos existan.
 *
 * Lo que la exploración fijó y gobierna cómo se leen los resultados:
 *
 * - **El buscador interno y "Ver todas" solo existen con más de 5 valores en la sección.** En un
 *   contexto pobre desaparecen del DOM, así que buscarlos ahí concluye que la UI no los ofrece.
 * - **"Ver todas" comparte el `viewBox` del SVG con los chips**, de modo que el locator de chips
 *   tuvo que estrecharse (ver `PanelFiltros.chips`); sin eso, "Ver todas" cuenta como un chip.
 * - **La marca del producto va en la primera línea del botón del nombre**, no en un nodo propio.
 * - Ninguna cifra se escribe literal: los conteos se leen de la UI y se comparan entre sí. Un
 *   `toBe(9)` certificaría el inventario de hoy de DEV, no el comportamiento del filtro.
 */

const MARCA = /^marca/i;

/** La SRP que los TC declaran en su columna `Test data`, exigida. */
function srp(testData: Parameters<typeof token>[0]): string {
  const valor = token(testData, 'SRP_URL');
  if (!valor) throw new Error('Falta {SRP_URL} en el Excel de data: los TC lo declaran');
  const url = new URL(valor);
  return `${url.pathname.slice(1)}${url.search}`;
}

async function abrirListado(
  page: Page,
  testData: Parameters<typeof token>[0],
  extra = '',
): Promise<ListadoProductos> {
  const listado = new ListadoProductos(page, srp(testData) + extra);
  await listado.goto();
  return listado;
}

/** Deja el panel abierto con la sección de marcas expandida. */
async function abrirMarcas(listado: ListadoProductos): Promise<PanelFiltros> {
  const panel = await listado.abrirPanelDeFiltros();
  await panel.expandirSeccion(MARCA);
  return panel;
}

/** Despliega el listado completo de marcas si la sección ofrece "Ver todas". */
async function todasLasMarcas(panel: PanelFiltros): Promise<string[]> {
  if (await panel.hayVerTodas(MARCA)) await panel.clicVerTodas(MARCA);
  return panel.etiquetasDeCasillas(MARCA);
}

/** Sin tildes y en minúsculas: así se compara lo que el usuario escribe con lo que lee. */
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

function ordenAlfabetico(valores: string[]): string[] {
  return [...valores].sort((a, b) => a.localeCompare(b, 'es'));
}

test.describe('B2C-98 — Filtros Marca, Tipo de envase y Formato', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C98-D-002 · Estructura del filtro Marcas expandido (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C98-D-002';
      const listado = await abrirListado(page, testData);

      const panel = await listado.abrirPanelDeFiltros();
      await listado.capturarEvidencia(cp, 1, 'panel de filtros abierto en la SRP', {
        elemento: panel.root,
      });

      await panel.expandirSeccion(MARCA);
      await listado.capturarEvidencia(cp, 2, 'dropdown Marcas expandido', {
        elemento: panel.contenedorDe(MARCA),
      });

      // La precondición del caso es un contexto con más de 5 marcas, y el propio "Ver todas" es
      // la señal de que lo hay: la UI solo lo monta cuando quedan valores sin mostrar.
      expect(await panel.hayVerTodas(MARCA), 'el link "Ver todas" (contexto con más de 5 marcas)')
        .toBe(true);

      // El campo de búsqueda interno, con su placeholder. No tiene nombre accesible: el
      // placeholder es a la vez lo que el usuario lee y lo único por lo que se le puede anclar.
      expect(await panel.placeholderDelBuscador(MARCA), 'el placeholder del buscador interno')
        .toBe('Buscar marca...');

      const casillas = await panel.estadoDeCasillas(MARCA);
      expect(casillas.length, 'marcas mostradas antes de "Ver todas"').toBe(5);
      expect(
        casillas.map((c) => c.etiqueta),
        'las 5 marcas se muestran en orden alfabético',
      ).toEqual(ordenAlfabetico(casillas.map((c) => c.etiqueta)));

      // "Cada marca con su checkbox y su nombre": el rol lo da el propio locator, así que lo que
      // queda por comprobar es que ninguna venga sin nombre y que todas arranquen desmarcadas.
      for (const casilla of casillas) {
        expect(casilla.etiqueta, 'el nombre de la marca').not.toBe('');
        expect(casilla.marcada, `la marca ${casilla.etiqueta} arranca desmarcada`).toBe(false);
      }

      await listado.capturarEvidencia(cp, 3, 'buscador, 5 marcas y link Ver todas', {
        elemento: panel.contenedorDe(MARCA),
      });
      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C98-D-003 · Solo se listan marcas con al menos un producto disponible (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C98-D-003';
      const listado = await abrirListado(page, testData);

      const panel = await abrirMarcas(listado);
      const todas = await todasLasMarcas(panel);
      await listado.capturarEvidencia(cp, 1, 'listado completo de marcas del contexto', {
        elemento: panel.contenedorDe(MARCA),
      });

      // El caso pide un contexto donde alguna marca se quede sin productos. Se construye con el
      // propio contexto declarado: al activar Ofertas, el conjunto se reduce a los productos en
      // oferta y las marcas que no tienen ninguno dejan de estar disponibles.
      await panel.alternarOfertas();
      const disponibles = await panel.etiquetasDeCasillas(MARCA);
      await listado.capturarEvidencia(cp, 2, 'listado de marcas recalculado sobre el contexto', {
        elemento: panel.contenedorDe(MARCA),
      });

      const desaparecidas = todas.filter((m) => !disponibles.includes(m));
      expect(desaparecidas.length, 'marcas que dejaron de tener productos en el contexto')
        .toBeGreaterThan(0);
      expect(disponibles.length, 'el listado conserva las marcas con productos').toBeGreaterThan(0);

      // Y la comprobación de fondo: aplicado el filtro, el conjunto de marcas que ofrece el
      // dropdown tiene que ser exactamente el de las marcas presentes en la grilla. Comparar los
      // dos conjuntos cubre las dos direcciones a la vez —ninguna marca listada sin productos, y
      // ninguna marca con productos fuera del listado—, mientras que mirar solo la ausencia de
      // las desaparecidas dejaría pasar una marca listada que no tuviera nada.
      await panel.aplicar();
      await listado.waitUntilReady();
      await listado.capturarEvidencia(cp, 3, 'listado filtrado del contexto');

      const enLaGrilla = [...new Set((await listado.marcas()).filter(Boolean))];
      expect(ordenAlfabetico(enLaGrilla), 'las marcas del listado y las del dropdown coinciden')
        .toEqual(ordenAlfabetico(disponibles));
      for (const marca of desaparecidas) {
        expect(enLaGrilla, `${marca} no tiene productos en este contexto`).not.toContain(marca);
      }

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C98-D-004 · Busqueda interna filtra el listado de marcas dinamicamente (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C98-D-004';
      const listado = await abrirListado(page, testData);

      const panel = await abrirMarcas(listado);
      const todas = await todasLasMarcas(panel);
      expect(todas.length, 'marcas disponibles en el contexto').toBeGreaterThan(5);
      await listado.capturarEvidencia(cp, 1, 'listado completo de marcas antes de buscar', {
        elemento: panel.contenedorDe(MARCA),
      });

      // El texto de búsqueda sale del propio contexto —las dos primeras letras de una marca
      // real— y no de un literal: así el caso vale en cualquier catálogo.
      const termino = todas[0].slice(0, 2);
      const esperadas = todas.filter((m) => normalizar(m).includes(normalizar(termino)));

      await panel.buscarEn(MARCA, termino);
      await listado.capturarEvidencia(cp, 2, `listado filtrado por "${termino}"`, {
        elemento: panel.contenedorDe(MARCA),
      });

      const mostradas = await panel.etiquetasDeCasillas(MARCA);
      expect(ordenAlfabetico(mostradas), `el listado solo muestra las marcas que contienen "${termino}"`)
        .toEqual(ordenAlfabetico(esperadas));

      // El filtrado es de la lista, no del catálogo: no debe tocar los productos ni el conteo.
      expect(panel.refineEnLaUrl('brand'), 'buscar no aplica ningún filtro de marca').toEqual([]);

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C98-D-005 · Marcas previamente seleccionadas permanecen visibles durante la busqueda (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C98-D-005';
      const listado = await abrirListado(page, testData);

      const panel = await abrirMarcas(listado);
      const todas = await todasLasMarcas(panel);
      const seleccionada = todas[0];

      await panel.alternarCasilla(MARCA, seleccionada);
      await listado.capturarEvidencia(cp, 1, `marca ${seleccionada} seleccionada`, {
        elemento: panel.contenedorDe(MARCA),
      });

      // Hace falta un término que NO coincida con la marca ya seleccionada: es la única forma de
      // que el caso observe lo que existe para probar. Se busca entre las demás marcas del
      // contexto en vez de escribir un literal.
      const termino = todas
        .slice(1)
        .map((m) => m.slice(0, 2))
        .find((t) => !normalizar(seleccionada).includes(normalizar(t)));
      expect(termino, 'un término de búsqueda que no coincida con la marca seleccionada')
        .toBeTruthy();

      await panel.buscarEn(MARCA, termino as string);
      await listado.capturarEvidencia(cp, 2, `busqueda "${termino}" con la marca ya seleccionada`, {
        elemento: panel.contenedorDe(MARCA),
      });

      const estado = await panel.estadoDeCasillas(MARCA);
      const etiquetas = estado.map((c) => c.etiqueta);

      expect(etiquetas, 'la marca seleccionada sigue visible pese a no coincidir').toContain(
        seleccionada,
      );
      expect(
        estado.find((c) => c.etiqueta === seleccionada)?.marcada,
        'y sigue marcada',
      ).toBe(true);

      // El resto del listado sí responde a la búsqueda: sin esto, un listado que ignorara el
      // filtro pasaría el caso solo por contener la marca seleccionada.
      const resto = etiquetas.filter((m) => m !== seleccionada);
      expect(resto.length, 'la búsqueda devuelve alguna coincidencia').toBeGreaterThan(0);
      for (const marca of resto) {
        expect(normalizar(marca), `${marca} coincide con la búsqueda`).toContain(
          normalizar(termino as string),
        );
      }

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C98-D-006 · Campo de busqueda vacio restaura el listado completo de marcas (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C98-D-006';
      const listado = await abrirListado(page, testData);

      const panel = await abrirMarcas(listado);
      const todas = await todasLasMarcas(panel);

      const termino = todas[0].slice(0, 2);
      await panel.buscarEn(MARCA, termino);
      const filtradas = await panel.etiquetasDeCasillas(MARCA);
      await listado.capturarEvidencia(cp, 1, `listado con la busqueda "${termino}" activa`, {
        elemento: panel.contenedorDe(MARCA),
      });
      expect(filtradas.length, 'la búsqueda dejó el listado acotado').toBeLessThan(todas.length);

      await panel.buscarEn(MARCA, '');
      await listado.capturarEvidencia(cp, 2, 'listado restaurado con el campo vacio', {
        elemento: panel.contenedorDe(MARCA),
      });

      const restauradas = await panel.etiquetasDeCasillas(MARCA);
      expect(ordenAlfabetico(restauradas), 'con el campo vacío vuelven todas las marcas del contexto')
        .toEqual(ordenAlfabetico(todas));

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C98-D-009 · Ver todas las opciones del filtro (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C98-D-009';
      const listado = await abrirListado(page, testData);

      const panel = await abrirMarcas(listado);
      const iniciales = await panel.etiquetasDeCasillas(MARCA);
      await listado.capturarEvidencia(cp, 1, 'dropdown Marcas con el listado inicial', {
        elemento: panel.contenedorDe(MARCA),
      });
      expect(await panel.hayVerTodas(MARCA), 'el link "Ver todas" está disponible').toBe(true);

      await panel.clicVerTodas(MARCA);
      await listado.capturarEvidencia(cp, 2, 'listado completo de marcas tras Ver todas', {
        elemento: panel.contenedorDe(MARCA),
      });

      const completas = await panel.etiquetasDeCasillas(MARCA);
      expect(completas.length, 'el listado completo trae más marcas que el inicial').toBeGreaterThan(
        iniciales.length,
      );
      expect(completas, 'el listado completo conserva las marcas que ya se mostraban').toEqual(
        expect.arrayContaining(iniciales),
      );
      expect(completas, 'el listado completo va en orden alfabético').toEqual(
        ordenAlfabetico(completas),
      );

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C98-D-010 · Seleccion de un checkbox de filtro (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C98-D-010';
      const listado = await abrirListado(page, testData);
      const totalDelContexto = await listado.conteoDeclarado();

      const panel = await abrirMarcas(listado);
      const todas = await todasLasMarcas(panel);
      const elegida = todas[0];
      await listado.capturarEvidencia(cp, 1, 'dropdown de filtro expandido', {
        elemento: panel.contenedorDe(MARCA),
      });

      await panel.alternarCasilla(MARCA, elegida);
      await listado.capturarEvidencia(cp, 2, `checkbox de ${elegida} marcado`, {
        elemento: panel.contenedorDe(MARCA),
      });

      const estado = await panel.estadoDeCasillas(MARCA);
      expect(estado.find((c) => c.etiqueta === elegida)?.marcada, 'el checkbox queda marcado')
        .toBe(true);

      // El chip, el badge y el conteo son las tres señales que CA6 pide, y se leen por separado
      // porque cada una puede fallar sin las otras.
      await expect(panel.zonaFiltrosAplicados, 'la zona de filtros aplicados').toBeVisible();
      expect(await panel.textosDeChips(), 'el chip de la opción seleccionada').toEqual([elegida]);
      expect(await panel.badgeDe(MARCA), 'el badge numérico del dropdown').toBe(1);

      const conteo = await panel.conteoDelBoton();
      expect(conteo, 'el conteo del botón Mostrar productos').not.toBeNull();
      if (totalDelContexto !== null) {
        expect(conteo as number, 'el conteo recalculó sobre la marca elegida').toBeLessThan(
          totalDelContexto,
        );
      }
      await listado.capturarEvidencia(cp, 3, 'chip, badge y conteo del boton actualizados', {
        elemento: panel.root,
      });

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C98-D-011 · Logica OR entre marcas seleccionadas (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C98-D-011';
      const listado = await abrirListado(page, testData);

      const panel = await abrirMarcas(listado);
      const todas = await todasLasMarcas(panel);
      expect(todas.length, 'marcas disponibles para combinar').toBeGreaterThan(1);
      const [primera, segunda] = todas;

      // Se mide cada marca por separado antes de combinarlas: sin esos dos números, "el listado
      // muestra productos de cualquiera de las dos" no se distingue de un filtro que devuelve
      // los de una sola. La unión tiene que ser la suma, y un AND daría cero —un producto tiene
      // una marca—, así que la comprobación sí separa las dos implementaciones.
      await panel.alternarCasilla(MARCA, primera);
      const soloPrimera = await panel.conteoDelBoton();
      await panel.alternarCasilla(MARCA, primera);

      await panel.alternarCasilla(MARCA, segunda);
      const soloSegunda = await panel.conteoDelBoton();
      await panel.alternarCasilla(MARCA, primera);
      await listado.capturarEvidencia(cp, 1, `marcas ${primera} y ${segunda} seleccionadas`, {
        elemento: panel.root,
      });

      const combinado = await panel.conteoDelBoton();
      expect(soloPrimera, `conteo de ${primera}`).not.toBeNull();
      expect(soloSegunda, `conteo de ${segunda}`).not.toBeNull();
      expect(combinado, 'el conteo de las dos marcas juntas es la unión').toBe(
        (soloPrimera as number) + (soloSegunda as number),
      );
      expect(panel.refineEnLaUrl('brand').sort(), 'las dos marcas viajan en el mismo refine')
        .toEqual([primera, segunda].sort());

      await panel.aplicar();
      await listado.waitUntilReady();
      await listado.capturarEvidencia(cp, 2, 'listado filtrado por las dos marcas');

      expect(await panel.estaAbierto(), 'el panel de filtros quedó cerrado').toBe(false);

      // Producto a producto: cada uno pertenece a una de las dos marcas, y las dos están
      // representadas. Con solo lo primero, un filtro que devolviera únicamente la primera marca
      // pasaría el caso.
      const marcas = await listado.marcas();
      expect(marcas.length, 'el listado filtrado trae productos').toBeGreaterThan(0);
      for (const marca of marcas) {
        expect([primera, segunda], `el producto de ${marca} es de una de las marcas elegidas`)
          .toContain(marca);
      }
      expect(new Set(marcas).size, 'el listado incluye productos de las dos marcas').toBe(2);

      expect(await listado.conteoDeclarado(), 'el conteo del encabezado coincide con el del botón')
        .toBe(combinado);

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C98-D-012 · Deseleccion de un checkbox de filtro (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C98-D-012';
      const listado = await abrirListado(page, testData);

      const panel = await abrirMarcas(listado);
      const todas = await todasLasMarcas(panel);
      const [primera, segunda] = todas;

      // Se parte de dos opciones seleccionadas y se quita una. La precondición del caso —"al
      // menos una opción seleccionada"— se cumple igual, y así el conteo del botón puede
      // observarse actualizándose: quitando la última, el botón se queda sin número por un
      // defecto ya reportado que no es lo que este caso mide.
      await panel.alternarCasilla(MARCA, primera);
      await panel.alternarCasilla(MARCA, segunda);
      const conteoPrevio = await panel.conteoDelBoton();
      await listado.capturarEvidencia(cp, 1, `${primera} y ${segunda} seleccionadas`, {
        elemento: panel.root,
      });

      await panel.alternarCasilla(MARCA, segunda);
      await listado.capturarEvidencia(cp, 2, `checkbox de ${segunda} desmarcado`, {
        elemento: panel.root,
      });

      const estado = await panel.estadoDeCasillas(MARCA);
      expect(estado.find((c) => c.etiqueta === segunda)?.marcada, 'el checkbox vuelve a desmarcado')
        .toBe(false);

      const chips = await panel.textosDeChips();
      expect(chips, `el chip de ${segunda} desaparece`).not.toContain(segunda);
      expect(chips, `el chip de ${primera} se mantiene`).toContain(primera);

      const conteo = await panel.conteoDelBoton();
      expect(conteo, 'el conteo del botón sigue presente').not.toBeNull();
      expect(conteo, 'el conteo del botón se actualizó al quitar la opción').not.toBe(conteoPrevio);

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C98-D-014 · El chip de Precio no se muestra en Filtros aplicados aunque el refinement este activo en la URL (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C98-D-014';

      // El rango sale del propio contexto: se lee del componente de precio y se usa un tramo
      // interior, para no depender de cifras escritas a mano.
      const previo = await abrirListado(page, testData);
      const panelPrevio = await previo.abrirPanelDeFiltros();
      await panelPrevio.expandirSeccion(/^precio/i);
      const rango = await panelPrevio.rangoDePrecio();
      const desde = Math.round(rango.min + (rango.max - rango.min) * 0.1);
      const hasta = Math.round(rango.max - (rango.max - rango.min) * 0.1);

      // Paso 1: se navega con el refinement de precio ya en la URL, sin pasar por el panel.
      const listado = await abrirListado(
        page,
        testData,
        `&refine=${encodeURIComponent(`price=(${desde}..${hasta})`)}`,
      );
      await listado.capturarEvidencia(cp, 1, 'listado servido con el refinement de precio en la URL');

      const panel = await listado.abrirPanelDeFiltros();
      await listado.capturarEvidencia(cp, 2, 'panel de filtros con el refinement activo', {
        elemento: panel.root,
      });

      // El refinement tiene que estar realmente activo: si no, el caso pasaría por no haber
      // filtro en absoluto y no por la omisión que se quiere comprobar.
      expect(panel.rangoEnLaUrl(), 'el refinement de precio viaja en la URL').toEqual({
        min: desde,
        max: hasta,
      });

      const chips = await panel.textosDeChips();
      expect(chips.join(' | '), 'ningún chip cita un rango de precio').not.toMatch(
        /\$\s?[\d.]+\s*-\s*\$\s?[\d.]+/,
      );

      await listado.capturarEvidencia(cp);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// SP1 (2026-11-22): los pares Mobile M-001..M-016 y los Desktop agregados por revisión
// (D-015..D-019, D-024, D-027, D-028). A diferencia del bloque anterior, estos TC declaran su
// contexto ({PLP_FILTROS_URL}, Leches blancas) y los valores a usar ({MARCA_A}, {ENVASE_A}…):
// cada caso usa SOLO los tokens de su fila. Una función por tipo de caso, compartida por Desktop
// y Mobile.
// ---------------------------------------------------------------------------------------------

type Datos = Parameters<typeof token>[0];
const ENVASE = /^tipo de envase/i;
const FORMATO = /^formato/i;
const SECCION = { marca: MARCA, envase: ENVASE, formato: FORMATO } as const;
type Seccion = keyof typeof SECCION;

function tok(testData: Datos, nombre: string): string {
  const v = token(testData, nombre);
  exigir(v, `el token {${nombre}} no tiene valor en el Excel de data`);
  return v;
}

function ruta(url: string): string {
  const u = new URL(url);
  return `${u.pathname.slice(1)}${u.search}`;
}

async function abrirContexto(page: Page, testData: Datos, tokenUrl = 'PLP_FILTROS_URL'): Promise<ListadoProductos> {
  const listado = new ListadoProductos(page, ruta(tok(testData, tokenUrl)));
  await listado.goto();
  return listado;
}

/** Precondición común: la sección tiene más de 5 opciones (el propio "Ver todas" lo indica). */
async function exigirMasDeCinco(panel: PanelFiltros, s: Seccion): Promise<void> {
  await panel.expandirSeccion(SECCION[s]);
  exigir(await panel.hayVerTodas(SECCION[s]), `la sección "${s}" del contexto no tiene más de 5 opciones (sin "Ver todas")`);
}

async function casoColapsados(page: Page, testData: Datos, cp: string): Promise<void> {
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await listado.capturarEvidencia(cp, 2, 'panel de filtros abierto', { elemento: panel.root });
  const secciones = await panel.estadoDeLasSecciones();
  for (const [nombre, re] of [['Marca', MARCA], ['Tipo de envase', ENVASE], ['Formato', FORMATO]] as const) {
    const s = secciones.find((x) => re.test(x.nombre));
    expect(s, `el dropdown "${nombre}" está en "Aplica tus filtros"`).toBeTruthy();
    expect(s!.expandida, `"${nombre}" arranca colapsado`).toBe(false);
    expect(s!.flecha, `"${nombre}" muestra la flecha hacia abajo`).toBe('abajo');
  }
  await listado.capturarEvidencia(cp, 3, 'Marca, Tipo de envase y Formato colapsados', { elemento: panel.root });
  await listado.capturarEvidencia(cp);
}

async function casoEstructuraConVerTodas(page: Page, testData: Datos, cp: string, secciones: Seccion[]): Promise<void> {
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  let paso = 3;
  for (const s of secciones) {
    await exigirMasDeCinco(panel, s);
    await listado.capturarEvidencia(cp, paso++, `dropdown ${s} expandido`, { elemento: panel.contenedorDe(SECCION[s]) });
    if (s === 'marca') {
      expect(await panel.placeholderDelBuscador(MARCA), 'el placeholder del buscador interno').toBe('Buscar marca...');
    }
    const casillas = await panel.estadoDeCasillas(SECCION[s]);
    expect(casillas.length, `${s}: opciones mostradas antes de "Ver todas"`).toBe(5);
    expect(casillas.map((c) => c.etiqueta), `${s}: las 5 opciones en orden alfabético`).toEqual(ordenAlfabetico(casillas.map((c) => c.etiqueta)));
    for (const c of casillas) expect(c.etiqueta, `${s}: cada opción con su nombre`).not.toBe('');
    expect(await panel.hayVerTodas(SECCION[s]), `${s}: el link "Ver todas"`).toBe(true);
  }
  await listado.capturarEvidencia(cp);
}

async function casoSeleccionadaVisibleEnBusqueda(page: Page, testData: Datos, cp: string): Promise<void> {
  const marca = tok(testData, 'MARCA_A');
  const texto = tok(testData, 'TEXTO_BUSQUEDA_MARCA');
  exigir(!normalizar(marca).includes(normalizar(texto)), `{TEXTO_BUSQUEDA_MARCA}="${texto}" coincide con {MARCA_A}="${marca}" y el caso pide que no coincida`);
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await exigirMasDeCinco(panel, 'marca');
  if (await panel.hayVerTodas(MARCA)) await panel.clicVerTodas(MARCA);
  await alternarExacta(panel, 'marca', marca);
  await listado.capturarEvidencia(cp, 3, `${marca} marcada`, { elemento: panel.contenedorDe(MARCA) });
  await panel.buscarEn(MARCA, texto);
  await listado.capturarEvidencia(cp, 4, `busqueda "${texto}"`, { elemento: panel.contenedorDe(MARCA) });
  const estado = await panel.estadoDeCasillas(MARCA);
  expect(estado.find((c) => c.etiqueta === marca)?.marcada, `${marca} sigue visible y marcada`).toBe(true);
  const resto = estado.filter((c) => c.etiqueta !== marca);
  expect(resto.length, 'la búsqueda devuelve coincidencias').toBeGreaterThan(0);
  for (const c of resto) expect(normalizar(c.etiqueta), `${c.etiqueta} coincide con "${texto}"`).toContain(normalizar(texto));
  await listado.capturarEvidencia(cp);
}

async function casoVacioRestaura(page: Page, testData: Datos, cp: string): Promise<void> {
  const texto = tok(testData, 'TEXTO_BUSQUEDA_MARCA');
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await exigirMasDeCinco(panel, 'marca');
  const todas = await todasLasMarcas(panel);
  await panel.buscarEn(MARCA, texto);
  const filtradas = await panel.etiquetasDeCasillas(MARCA);
  await listado.capturarEvidencia(cp, 4, `listado con la busqueda "${texto}"`, { elemento: panel.contenedorDe(MARCA) });
  expect(filtradas.length, 'la búsqueda acotó el listado').toBeLessThan(todas.length);
  await panel.buscarEn(MARCA, '');
  await listado.capturarEvidencia(cp, 5, 'campo vacio', { elemento: panel.contenedorDe(MARCA) });
  if (await panel.hayVerTodas(MARCA)) await panel.clicVerTodas(MARCA);
  expect(ordenAlfabetico(await panel.etiquetasDeCasillas(MARCA)), 'vuelven todas las marcas del contexto').toEqual(ordenAlfabetico(todas));
  await listado.capturarEvidencia(cp);
}

async function casoSinCoincidencias(page: Page, testData: Datos, cp: string): Promise<void> {
  const texto = tok(testData, 'TEXTO_SIN_COINCIDENCIA');
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await exigirMasDeCinco(panel, 'marca');
  const todas = await todasLasMarcas(panel);
  exigir(!todas.some((m) => normalizar(m).includes(normalizar(texto))), `{TEXTO_SIN_COINCIDENCIA}="${texto}" sí coincide con una marca del contexto`);
  await panel.buscarEn(MARCA, texto);
  await listado.capturarEvidencia(cp, 4, `busqueda "${texto}" sin coincidencias`, { elemento: panel.contenedorDe(MARCA) });
  expect(await panel.etiquetasDeCasillas(MARCA), 'el listado no muestra marcas').toEqual([]);
  await expect(panel.contenedorDe(MARCA).getByText(/no se encontraron resultados/i), 'el mensaje "No se encontraron resultados"').toBeVisible();
  await listado.capturarEvidencia(cp);
}

async function casoCincoSinVerTodas(page: Page, testData: Datos, cp: string): Promise<void> {
  const nombre = tok(testData, 'FILTRO_CINCO_OPCIONES');
  const listado = await abrirContexto(page, testData, 'PLP_CINCO_OPCIONES');
  const panel = await listado.abrirPanelDeFiltros();
  const secciones = await panel.estadoDeLasSecciones();
  const s = secciones.find((x) => normalizar(x.nombre) === normalizar(nombre));
  exigir(s, `{FILTRO_CINCO_OPCIONES}="${nombre}" no es el nombre de un dropdown del panel`);
  await panel.expandirSeccion(s.nombre);
  const opciones = await panel.etiquetasDeCasillas(s.nombre);
  exigir(opciones.length === 5, `el dropdown "${s.nombre}" de {PLP_CINCO_OPCIONES} tiene ${opciones.length} opciones, no 5`);
  await listado.capturarEvidencia(cp, 3, `dropdown ${s.nombre} con 5 opciones`, { elemento: panel.contenedorDe(s.nombre) });
  expect(opciones, 'las 5 opciones en orden alfabético').toEqual(ordenAlfabetico(opciones));
  expect(await panel.hayVerTodas(s.nombre), 'no se muestra "Ver todas"').toBe(false);
  await listado.capturarEvidencia(cp);
}

async function casoVerTodas(page: Page, testData: Datos, cp: string, s: Seccion): Promise<void> {
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await exigirMasDeCinco(panel, s);
  const iniciales = await panel.etiquetasDeCasillas(SECCION[s]);
  await listado.capturarEvidencia(cp, 3, `${s} con el listado inicial`, { elemento: panel.contenedorDe(SECCION[s]) });
  await panel.clicVerTodas(SECCION[s]);
  const completas = await panel.etiquetasDeCasillas(SECCION[s]);
  await listado.capturarEvidencia(cp, 4, `${s}: todas las opciones`, { elemento: panel.contenedorDe(SECCION[s]) });
  expect(completas.length, 'se muestran más opciones que al inicio').toBeGreaterThan(iniciales.length);
  expect(completas, 'conserva las opciones iniciales').toEqual(expect.arrayContaining(iniciales));
  expect(completas, 'todas en orden alfabético').toEqual(ordenAlfabetico(completas));
  await listado.capturarEvidencia(cp);
}

async function casoSeleccionUno(page: Page, testData: Datos, cp: string): Promise<void> {
  const marca = tok(testData, 'MARCA_A');
  const listado = await abrirContexto(page, testData);
  const total = await listado.conteoDeclarado();
  const panel = await listado.abrirPanelDeFiltros();
  await exigirMasDeCinco(panel, 'marca');
  if (await panel.hayVerTodas(MARCA)) await panel.clicVerTodas(MARCA);
  await alternarExacta(panel, 'marca', marca);
  const conteo = await panel.conteoDelBoton();
  await listado.capturarEvidencia(cp, 4, `${marca} marcada`, { elemento: panel.root });
  expect((await panel.estadoDeCasillas(MARCA)).find((c) => c.etiqueta === marca)?.marcada, 'el checkbox queda marcado').toBe(true);
  expect(await panel.textosDeChips(), `el chip de ${marca}`).toEqual([marca]);
  expect(await panel.badgeDe(MARCA), 'el badge de Marca muestra 1').toBe(1);
  expect(conteo, 'el conteo del botón').not.toBeNull();
  if (total !== null) expect(conteo as number, 'el conteo responde a la marca').toBeLessThan(total);
  // "La cantidad de productos de {MARCA_A}": se aplica y se cuenta lo que queda.
  await panel.aplicar();
  await listado.waitUntilReady();
  const marcas = await listado.marcas();
  await listado.capturarEvidencia(cp, 5, `productos de ${marca}`);
  expect(marcas.filter((m) => m !== marca), `productos que no son de ${marca}`).toEqual([]);
  expect(await listado.conteoDeclarado(), `el conteo era la cantidad de productos de ${marca}`).toBe(conteo);
  await listado.capturarEvidencia(cp);
}

/**
 * Marca o desmarca una opción por su nombre EXACTO, con el listado completo a la vista. El
 * `hasText` de un locator es por subcadena ("Pack" encuentra "Multipack"), y cada recálculo vuelve
 * a mostrar solo 5 opciones: sin las dos cosas, el clic cae en otra opción.
 */
async function alternarExacta(panel: PanelFiltros, s: Seccion, etiqueta: string): Promise<void> {
  await panel.expandirSeccion(SECCION[s]);
  if (await panel.hayVerTodas(SECCION[s])) await panel.clicVerTodas(SECCION[s]);
  await panel.alternarCasilla(SECCION[s], new RegExp('^\\s*' + etiqueta.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$'));
}

async function casoSeleccionDos(page: Page, testData: Datos, cp: string, s: Seccion, tA: string, tB: string): Promise<void> {
  const a = tok(testData, tA);
  const b = tok(testData, tB);
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await panel.expandirSeccion(SECCION[s]);
  if (await panel.hayVerTodas(SECCION[s])) await panel.clicVerTodas(SECCION[s]);
  const opciones = await panel.etiquetasDeCasillas(SECCION[s]);
  exigir(opciones.includes(a) && opciones.includes(b), `{${tA}}="${a}" o {${tB}}="${b}" no están entre las opciones de ${s} (${opciones.join(', ')})`);
  await alternarExacta(panel, s, a);
  const soloA = await panel.conteoDelBoton();
  await alternarExacta(panel, s, a);
  await alternarExacta(panel, s, b);
  const soloB = await panel.conteoDelBoton();
  await alternarExacta(panel, s, a);
  const ambos = await panel.conteoDelBoton();
  // Cada recálculo vuelve a mostrar solo 5 opciones: se despliegan todas para leer el estado de
  // las dos elegidas aunque alguna quede después de la quinta en orden alfabético.
  if (await panel.hayVerTodas(SECCION[s])) await panel.clicVerTodas(SECCION[s]);
  await listado.capturarEvidencia(cp, 4, `${a} y ${b} marcadas`, { elemento: panel.root });
  const estado = await panel.estadoDeCasillas(SECCION[s]);
  expect(estado.find((c) => c.etiqueta === a)?.marcada, `${a} marcada`).toBe(true);
  expect(estado.find((c) => c.etiqueta === b)?.marcada, `${b} marcada`).toBe(true);
  expect((await panel.textosDeChips()).sort(), 'un chip por cada opción').toEqual([a, b].sort());
  expect(await panel.badgeDe(SECCION[s]), `el badge de ${s} muestra 2`).toBe(2);
  expect(ambos, `el conteo es la cantidad de productos con ${a} o ${b}`).toBe((soloA as number) + (soloB as number));
  await listado.capturarEvidencia(cp);
}

async function casoDeseleccion(page: Page, testData: Datos, cp: string): Promise<void> {
  const a = tok(testData, 'MARCA_A');
  const b = tok(testData, 'MARCA_B');
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await exigirMasDeCinco(panel, 'marca');
  await panel.clicVerTodas(MARCA);
  await alternarExacta(panel, 'marca', a);
  const soloA = await panel.conteoDelBoton();
  await alternarExacta(panel, 'marca', b);
  await listado.capturarEvidencia(cp, 3, `${a} y ${b} marcadas`, { elemento: panel.root });
  await alternarExacta(panel, 'marca', b);
  await listado.capturarEvidencia(cp, 4, `${b} desmarcada`, { elemento: panel.root });
  expect((await panel.estadoDeCasillas(MARCA)).find((c) => c.etiqueta === b)?.marcada, `${b} queda desmarcada`).toBe(false);
  const chips = await panel.textosDeChips();
  expect(chips, `el chip de ${b} desaparece`).not.toContain(b);
  expect(chips, `el chip de ${a} se mantiene`).toContain(a);
  expect(await panel.conteoDelBoton(), `el conteo baja a la cantidad de productos de ${a}`).toBe(soloA);
  await listado.capturarEvidencia(cp);
}

async function casoDeseleccionUltimo(page: Page, testData: Datos, cp: string): Promise<void> {
  const a = tok(testData, 'MARCA_A');
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  const inicial = await panel.conteoDelBoton();
  await listado.capturarEvidencia(cp, 3, 'conteo inicial sin filtros', { elemento: panel.root });
  await exigirMasDeCinco(panel, 'marca');
  await panel.clicVerTodas(MARCA);
  await alternarExacta(panel, 'marca', a);
  await listado.capturarEvidencia(cp, 4, `${a} marcada`, { elemento: panel.root });
  await alternarExacta(panel, 'marca', a);
  await listado.capturarEvidencia(cp, 5, `${a} desmarcada`, { elemento: panel.root });
  expect((await panel.estadoDeCasillas(MARCA)).find((c) => c.etiqueta === a)?.marcada, `${a} queda desmarcada`).toBe(false);
  expect(await panel.textosDeChips(), '"Filtros aplicados" sin chips').toEqual([]);
  expect(await panel.conteoDelBoton(), 'el conteo vuelve al inicial').toBe(inicial);
  await listado.capturarEvidencia(cp);
}

async function casoCombinados(page: Page, testData: Datos, cp: string): Promise<void> {
  const m = tok(testData, 'MARCA_A');
  const e = tok(testData, 'ENVASE_A');
  const f = tok(testData, 'FORMATO_A');
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await exigirMasDeCinco(panel, 'marca');
  await panel.clicVerTodas(MARCA);
  await alternarExacta(panel, 'marca', m);
  const soloMarca = await panel.conteoDelBoton();
  await panel.expandirSeccion(ENVASE);
  const envases = await panel.etiquetasDeCasillas(ENVASE);
  exigir(envases.includes(e), `con ${m} marcada, {ENVASE_A}="${e}" no está disponible en Tipo de envase (hay: ${envases.join(', ') || 'ninguno'})`);
  await alternarExacta(panel, 'envase', e);
  await panel.expandirSeccion(FORMATO);
  const formatos = await panel.etiquetasDeCasillas(FORMATO);
  exigir(formatos.includes(f), `con ${m} + ${e} marcados, {FORMATO_A}="${f}" no está disponible en Formato (hay: ${formatos.join(', ') || 'ninguno'})`);
  await alternarExacta(panel, 'formato', f);
  const conteo = await panel.conteoDelBoton();
  await listado.capturarEvidencia(cp, 4, `${m} + ${e} + ${f}`, { elemento: panel.root });
  exigir(conteo !== null && conteo > 0, `no hay productos de ${m} con envase ${e} y formato ${f} en el contexto`);
  await panel.aplicar();
  await listado.waitUntilReady();
  await listado.capturarEvidencia(cp, 5, 'listado con los tres filtros');
  expect(await panel.estaAbierto(), 'el panel se cierra').toBe(false);
  const marcas = await listado.marcas();
  expect(marcas.length, 'el listado trae productos').toBeGreaterThan(0);
  expect(marcas.filter((x) => x !== m), `productos que no son de ${m}`).toEqual([]);
  // Envase y formato no se ven en la tarjeta: se comprueba que los tres refine viajan juntos y
  // que el resultado no excede al de la marca sola (AND).
  const refine = new URL(page.url()).searchParams.getAll('refine').join('&');
  expect(refine, 'el filtro de marca aplicado').toMatch(/brand/);
  expect(refine, 'el filtro de envase aplicado').toMatch(/envase/i);
  expect(refine, 'el filtro de formato aplicado').toMatch(/formato/i);
  expect(conteo as number, 'el resultado no excede al de la marca sola').toBeLessThanOrEqual(soloMarca as number);
  expect(await listado.conteoDeclarado(), 'el encabezado coincide con el botón').toBe(conteo);
  await listado.capturarEvidencia(cp);
}

test.describe('B2C-98 — SP1 en {PLP_FILTROS_URL}', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);
    test('TC-B2C98-D-015 · Ver todas las opciones de Tipo de envase (Desktop)', async ({ page, testData }) => { await casoVerTodas(page, testData, 'TC-B2C98-D-015', 'envase'); });
    test('TC-B2C98-D-016 · Ver todas las opciones de Formato (Desktop)', async ({ page, testData }) => { await casoVerTodas(page, testData, 'TC-B2C98-D-016', 'formato'); });
    test('TC-B2C98-D-017 · Seleccion multiple de marcas (Desktop)', async ({ page, testData }) => { await casoSeleccionDos(page, testData, 'TC-B2C98-D-017', 'marca', 'MARCA_A', 'MARCA_B'); });
    test('TC-B2C98-D-018 · Seleccion multiple de Tipo de envase (Desktop)', async ({ page, testData }) => { await casoSeleccionDos(page, testData, 'TC-B2C98-D-018', 'envase', 'ENVASE_A', 'ENVASE_B'); });
    test('TC-B2C98-D-019 · Seleccion multiple de Formato (Desktop)', async ({ page, testData }) => { await casoSeleccionDos(page, testData, 'TC-B2C98-D-019', 'formato', 'FORMATO_A', 'FORMATO_B'); });
    test('TC-B2C98-D-024 · Deseleccion del ultimo filtro seleccionado (Desktop)', async ({ page, testData }) => { await casoDeseleccionUltimo(page, testData, 'TC-B2C98-D-024'); });
    test('TC-B2C98-D-027 · Dropdown con 5 opciones o menos no muestra Ver todas (Desktop)', async ({ page, testData }) => { await casoCincoSinVerTodas(page, testData, 'TC-B2C98-D-027'); });
    test('TC-B2C98-D-028 · Busqueda de marca sin coincidencias muestra No se encontraron resultados (Desktop)', async ({ page, testData }) => { await casoSinCoincidencias(page, testData, 'TC-B2C98-D-028'); });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);
    test('TC-B2C98-M-001 · Visualizacion de los dropdowns Marca, Tipo de envase y Formato colapsados (Mobile)', async ({ page, testData }) => { await casoColapsados(page, testData, 'TC-B2C98-M-001'); });
    test('TC-B2C98-M-002 · Estructura del filtro Marcas expandido (Mobile)', async ({ page, testData }) => { await casoEstructuraConVerTodas(page, testData, 'TC-B2C98-M-002', ['marca']); });
    test('TC-B2C98-M-003 · Marcas previamente seleccionadas permanecen visibles durante la busqueda (Mobile)', async ({ page, testData }) => { await casoSeleccionadaVisibleEnBusqueda(page, testData, 'TC-B2C98-M-003'); });
    test('TC-B2C98-M-004 · Campo de busqueda vacio restaura el listado completo de marcas (Mobile)', async ({ page, testData }) => { await casoVacioRestaura(page, testData, 'TC-B2C98-M-004'); });
    test('TC-B2C98-M-005 · Busqueda de marca sin coincidencias muestra No se encontraron resultados (Mobile)', async ({ page, testData }) => { await casoSinCoincidencias(page, testData, 'TC-B2C98-M-005'); });
    test('TC-B2C98-M-006 · Estructura de los filtros Tipo de envase y Formato expandidos (Mobile)', async ({ page, testData }) => { await casoEstructuraConVerTodas(page, testData, 'TC-B2C98-M-006', ['envase', 'formato']); });
    test('TC-B2C98-M-007 · Dropdown con 5 opciones o menos no muestra Ver todas (Mobile)', async ({ page, testData }) => { await casoCincoSinVerTodas(page, testData, 'TC-B2C98-M-007'); });
    test('TC-B2C98-M-008 · Ver todas las opciones del filtro Marca (Mobile)', async ({ page, testData }) => { await casoVerTodas(page, testData, 'TC-B2C98-M-008', 'marca'); });
    test('TC-B2C98-M-009 · Ver todas las opciones de Tipo de envase (Mobile)', async ({ page, testData }) => { await casoVerTodas(page, testData, 'TC-B2C98-M-009', 'envase'); });
    test('TC-B2C98-M-010 · Ver todas las opciones de Formato (Mobile)', async ({ page, testData }) => { await casoVerTodas(page, testData, 'TC-B2C98-M-010', 'formato'); });
    test('TC-B2C98-M-011 · Seleccion de un checkbox de filtro (Mobile)', async ({ page, testData }) => { await casoSeleccionUno(page, testData, 'TC-B2C98-M-011'); });
    test('TC-B2C98-M-012 · Seleccion multiple de marcas (Mobile)', async ({ page, testData }) => { await casoSeleccionDos(page, testData, 'TC-B2C98-M-012', 'marca', 'MARCA_A', 'MARCA_B'); });
    test('TC-B2C98-M-013 · Seleccion multiple de Tipo de envase (Mobile)', async ({ page, testData }) => { await casoSeleccionDos(page, testData, 'TC-B2C98-M-013', 'envase', 'ENVASE_A', 'ENVASE_B'); });
    test('TC-B2C98-M-014 · Seleccion multiple de Formato (Mobile)', async ({ page, testData }) => { await casoSeleccionDos(page, testData, 'TC-B2C98-M-014', 'formato', 'FORMATO_A', 'FORMATO_B'); });
    test('TC-B2C98-M-015 · Deseleccion de un checkbox de filtro (Mobile)', async ({ page, testData }) => { await casoDeseleccion(page, testData, 'TC-B2C98-M-015'); });
    test('TC-B2C98-M-016 · Aplicar filtros combinados de Marca, Tipo de envase y Formato (Mobile)', async ({ page, testData }) => { await casoCombinados(page, testData, 'TC-B2C98-M-016'); });
  });
});

// ---------------------------------------------------------------------------------------------
// SP1 2026-12-14: filas agregadas por la observación del 30-11.
// ---------------------------------------------------------------------------------------------

/** "Formato=Nada" → sección y opción. Sin prefijo, se busca en Tipo de envase y Formato. */
function seccionYOpcion(valor: string): { s: Seccion[]; opcion: string } {
  const m = valor.match(/^\s*(tipo de envase|envase|formato)\s*=\s*(.+)$/i);
  if (!m) return { s: ['envase', 'formato'], opcion: valor.trim() };
  return { s: [/formato/i.test(m[1]) ? 'formato' : 'envase'], opcion: m[2].trim() };
}

async function casoSinProductosNoSeLista(page: Page, testData: Datos, cp: string, s: Seccion, opcion: string): Promise<void> {
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await exigirMasDeCinco(panel, s);
  await panel.clicVerTodas(SECCION[s]);
  const opciones = await panel.etiquetasDeCasillas(SECCION[s]);
  await listado.capturarEvidencia(cp, 3, `${s}: todas las opciones`, { elemento: panel.contenedorDe(SECCION[s]) });
  test.info().annotations.push({ type: 'opciones', description: opciones.join(', ') });
  expect(opciones.length, 'el listado trae opciones').toBeGreaterThan(5);
  expect(opciones.map(normalizar), `"${opcion}" no aparece en el listado de ${s}`).not.toContain(normalizar(opcion));
  await listado.capturarEvidencia(cp);
}

async function casoBusquedaFiltra(page: Page, testData: Datos, cp: string): Promise<void> {
  const texto = tok(testData, 'TEXTO_BUSQUEDA_MARCA');
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await exigirMasDeCinco(panel, 'marca');
  await panel.clicVerTodas(MARCA);
  const todas = await panel.etiquetasDeCasillas(MARCA);
  const esperadas = todas.filter((m) => normalizar(m).includes(normalizar(texto)));
  exigir(esperadas.length > 0, `{TEXTO_BUSQUEDA_MARCA}="${texto}" no coincide con ninguna marca del contexto (${todas.join(', ')})`);
  await listado.capturarEvidencia(cp, 3, 'marcas antes de buscar', { elemento: panel.contenedorDe(MARCA) });
  const url = page.url();
  let navegaciones = 0;
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) navegaciones += 1; });
  await panel.buscarEn(MARCA, texto);
  await listado.capturarEvidencia(cp, 4, `busqueda "${texto}"`, { elemento: panel.contenedorDe(MARCA) });
  const mostradas = await panel.etiquetasDeCasillas(MARCA);
  expect(ordenAlfabetico(mostradas), `solo las marcas que contienen "${texto}"`).toEqual(ordenAlfabetico(esperadas));
  expect(navegaciones, 'la página no se recarga').toBe(0);
  expect(page.url(), 'la URL no cambia').toBe(url);
  expect(panel.refineEnLaUrl('brand'), 'buscar no aplica ningún filtro de marca').toEqual([]);
  await listado.capturarEvidencia(cp);
}

async function casoOrAplicado(page: Page, testData: Datos, cp: string, s: Seccion, tA: string, tB: string): Promise<void> {
  const a = tok(testData, tA);
  const b = tok(testData, tB);
  const listado = await abrirContexto(page, testData);
  const panel = await listado.abrirPanelDeFiltros();
  await exigirMasDeCinco(panel, s);
  await panel.clicVerTodas(SECCION[s]);
  const opciones = await panel.etiquetasDeCasillas(SECCION[s]);
  exigir(opciones.includes(a) && opciones.includes(b), `{${tA}}="${a}" o {${tB}}="${b}" no están entre las opciones de ${s} (${opciones.join(', ')})`);
  await alternarExacta(panel, s, a);
  const soloA = (await panel.conteoDelBoton()) as number;
  await alternarExacta(panel, s, a);
  await alternarExacta(panel, s, b);
  const soloB = (await panel.conteoDelBoton()) as number;
  await alternarExacta(panel, s, a);
  const ambos = await panel.conteoDelBoton();
  if (await panel.hayVerTodas(SECCION[s])) await panel.clicVerTodas(SECCION[s]);
  await listado.capturarEvidencia(cp, 4, `${a} y ${b} marcadas (boton: ${ambos})`, { elemento: panel.root });
  test.info().annotations.push({ type: 'conteos', description: `${a}: ${soloA} · ${b}: ${soloB} · ambos: ${ambos}` });
  expect(soloA, `hay productos con ${a}`).toBeGreaterThan(0);
  expect(soloB, `hay productos con ${b}`).toBeGreaterThan(0);
  expect(ambos, `el conteo con las dos es la suma (OR): ${soloA} + ${soloB}`).toBe(soloA + soloB);

  await panel.aplicar();
  await listado.waitUntilReady();
  await listado.capturarEvidencia(cp, 5, `listado con ${a} o ${b}`);
  expect(await panel.estaAbierto(), 'el panel se cierra').toBe(false);
  const refine = new URL(page.url()).searchParams.getAll('refine').join('&');
  test.info().annotations.push({ type: 'refine', description: refine });
  expect(refine, `el filtro lleva ${a}`).toContain(a);
  expect(refine, `el filtro lleva ${b}`).toContain(b);
  expect(await listado.conteoDeclarado(), 'el encabezado coincide con el botón').toBe(ambos);
  await listado.capturarEvidencia(cp);
}

test.describe('B2C-98 — Observación 30-11 (corrida 2026-12-14)', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);
    test('TC-B2C98-D-029 · Logica OR entre opciones de Tipo de envase seleccionadas (Desktop)', async ({ page, testData }) => { await casoOrAplicado(page, testData, 'TC-B2C98-D-029', 'envase', 'ENVASE_A', 'ENVASE_B'); });
    test('TC-B2C98-D-030 · Logica OR entre opciones de Formato seleccionadas (Desktop)', async ({ page, testData }) => { await casoOrAplicado(page, testData, 'TC-B2C98-D-030', 'formato', 'FORMATO_A', 'FORMATO_B'); });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);
    test('TC-B2C98-M-017 · Solo se listan marcas con al menos un producto disponible (Mobile)', async ({ page, testData }) => {
      await casoSinProductosNoSeLista(page, testData, 'TC-B2C98-M-017', 'marca', tok(testData, 'MARCA_SIN_PRODUCTOS'));
    });
    test('TC-B2C98-M-018 · Busqueda interna filtra el listado de marcas dinamicamente (Mobile)', async ({ page, testData }) => { await casoBusquedaFiltra(page, testData, 'TC-B2C98-M-018'); });
    test('TC-B2C98-M-019 · Solo se listan opciones de Tipo de envase o Formato con al menos un producto disponible (Mobile)', async ({ page, testData }) => {
      const { s, opcion } = seccionYOpcion(tok(testData, 'OPCION_SIN_PRODUCTOS'));
      for (const x of s) await casoSinProductosNoSeLista(page, testData, 'TC-B2C98-M-019', x, opcion);
    });
    test('TC-B2C98-M-020 · Deseleccion del ultimo filtro seleccionado (Mobile)', async ({ page, testData }) => { await casoDeseleccionUltimo(page, testData, 'TC-B2C98-M-020'); });
  });
});
