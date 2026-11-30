import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { ListadoProductos } from './pages/ListadoProductos';
import { PanelFiltros } from './pages/PanelFiltros';

/**
 * B2C-96 — Filtro "Estilos de alimentación" del panel de filtros (PLP/SRP/Colección).
 *
 * Están aquí los 4 TC de la planilla que se pudieron ejecutar con la data que declaran. Los otros
 * dos quedaron `Bloqueado` antes de generar su `test()`, los dos por el mismo motivo —la columna
 * `Test data` solo declara `{PLP_URL}` (carnes_vacuno) y esa categoría no permite observar lo que
 * el caso existe para probar—:
 *
 * - **D-005 (CA4, lógica OR)**: los 7 estilos de la categoría devuelven **2 productos cada uno**, y
 *   seleccionando los 7 a la vez el botón sigue diciendo "Mostrar productos (2)". Los mismos dos
 *   productos llevan los siete atributos, así que cualquier subconjunto da el mismo resultado y
 *   **OR y AND son indistinguibles**: una aserción de unión pasaría igual contra una
 *   implementación AND. Verde sin haber probado nada es peor que un bloqueo honesto.
 * - **D-006 (CA5, filtro ausente sin atributos)**: pide un contexto donde ningún producto tenga
 *   atributos de Ok to Shop, y el único declarado sí los tiene.
 *
 * Lo que la exploración fijó y gobierna cómo se leen los resultados:
 *
 * - **Las píldoras no son checkboxes**: son `<button aria-pressed>` dentro de una `<ul>`, con un
 *   `<img>` de Ok to Shop y la etiqueta como texto. El estado se lee de `aria-pressed`.
 * - **El icono no cambia de archivo al seleccionarse**: conserva su `src` y se recolorea con un
 *   `filter` CSS, así que "el icono se pone rojo" se comprueba sobre el `filter`, no sobre el `src`.
 * - **El orden alfabético se compara con `localeCompare('es')`**: "Libre de maní" lleva tilde y un
 *   orden binario la mandaría detrás de "Libre de mariscos", convirtiendo un orden correcto en un
 *   falso `Rechazado`.
 *
 * Los conteos no se escriben como números literales: se leen de la UI y se comparan entre sí (el
 * total de la categoría, el del botón y el del encabezado). Un `toBe(2)` certificaría el
 * inventario de hoy de DEV, no el comportamiento del filtro.
 */

const ESTILOS = /^estilos de alimentaci[óo]n/i;

/** La PLP que los TC declaran en su columna `Test data`, exigida. */
function plp(testData: Parameters<typeof token>[0]): string {
  const valor = token(testData, 'PLP_URL');
  if (!valor) throw new Error('Falta {PLP_URL} en el Excel de data: los TC lo declaran');
  const url = new URL(valor);
  return `${url.pathname.slice(1)}${url.search}`;
}

async function abrirListado(
  page: Page,
  testData: Parameters<typeof token>[0],
): Promise<ListadoProductos> {
  const listado = new ListadoProductos(page, plp(testData));
  await listado.goto();
  return listado;
}

/** El estado de la sección de estilos, tal como lo expone el panel. */
async function seccionDeEstilos(
  panel: PanelFiltros,
): Promise<{ nombre: string; expandida: boolean; flecha: 'arriba' | 'abajo'; badge: number | null }> {
  const secciones = await panel.estadoDeLasSecciones();
  const estilos = secciones.find((s) => ESTILOS.test(s.nombre));
  if (!estilos) throw new Error('El panel no ofrece la sección "Estilos de alimentación"');
  return estilos;
}

type Datos = Parameters<typeof token>[0];

/** La píldora que nombra el token: el Excel puede traer la etiqueta ("Libre de maní") o el código ("libreMariscos"). */
function etiquetaDe(testData: Datos, nombre: 'ESTILO_ALIMENTACION_A' | 'ESTILO_ALIMENTACION_B'): RegExp {
  const v = token(testData, nombre);
  if (!v) throw new Error(`Falta {${nombre}} en el Excel de data: el TC lo declara`);
  const texto = v.replace(/^libre(?=[A-Z])/, 'Libre de ').trim();
  return new RegExp(`^${texto}$`, 'i');
}

/** PLP de {PLP_URL_ESTILOS_ALIMENTACION} con el panel abierto y la sección de estilos desplegada. */
async function listadoConEstilos(page: Page, testData: Datos, expandir = true) {
  const valor = token(testData, 'PLP_URL_ESTILOS_ALIMENTACION');
  if (!valor) throw new Error('Falta {PLP_URL_ESTILOS_ALIMENTACION} en el Excel de data: el TC lo declara');
  const url = new URL(valor);
  const listado = new ListadoProductos(page, `${url.pathname.slice(1)}${url.search}`);
  await listado.goto();
  const total = await listado.conteoDeclarado();
  const panel = await listado.abrirPanelDeFiltros();
  if (expandir) await panel.expandirSeccion(ESTILOS);
  return { listado, panel, total };
}

type Panel = Awaited<ReturnType<typeof listadoConEstilos>>['panel'];

async function foto(panel: Panel) {
  const pildoras = await panel.estadoDePildoras(ESTILOS);
  return {
    pildoras,
    seleccionadas: pildoras.filter((p) => p.seleccionada).map((p) => p.etiqueta),
    badge: (await seccionDeEstilos(panel)).badge,
    chips: (await panel.chips.allInnerTexts()).map((c) => c.trim()),
    conteo: await panel.conteoDelBoton(),
  };
}

/** Las píldoras A, B y una tercera distinta, por su etiqueta en pantalla. */
async function tresPildoras(panel: Panel, testData: Datos): Promise<[string, string, string]> {
  const todas = await panel.etiquetasDePildoras(ESTILOS);
  const a = todas.find((t) => etiquetaDe(testData, 'ESTILO_ALIMENTACION_A').test(t));
  const b = todas.find((t) => etiquetaDe(testData, 'ESTILO_ALIMENTACION_B').test(t));
  if (!a || !b || todas.length < 3) throw new Error(`PRECONDICION_NO_DISPONIBLE: la PLP no ofrece los estilos declarados (ofrece: ${todas.join(', ')})`);
  // Como tercera se toma una con icono: que alguna píldora no lo tenga lo certifica M-002.
  const conIcono = (await panel.estadoDePildoras(ESTILOS)).filter((p) => p.tieneIcono).map((p) => p.etiqueta);
  return [a, b, conIcono.find((t) => t !== a && t !== b)!];
}

const exacta = (t: string) => new RegExp(`^${t}$`, 'i');

/** Color dominante del icono de una píldora, medido sobre sus píxeles pintados. */
async function colorDelIcono(page: Page, panel: Panel, etiqueta: string): Promise<'rojo' | 'azul' | 'otro'> {
  const png = await panel.pildorasDe(ESTILOS).filter({ hasText: exacta(etiqueta) }).locator('img').screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let rojo = 0;
    let azul = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] - d[i + 2] > 60 && d[i] - d[i + 1] > 60) rojo++;
      if (d[i + 2] - d[i] > 60) azul++;
    }
    return rojo > azul && rojo > 5 ? 'rojo' : azul > rojo && azul > 5 ? 'azul' : 'otro';
  }, png.toString('base64'));
}

/** Marca píldoras una a una comprobando resaltado, badge, chips y conteo después de cada una. */
async function seleccionarUnaAUna(panel: Panel, listado: ListadoProductos, etiquetas: string[], cp: string) {
  const conteos: (number | null)[] = [];
  const inicial = await panel.estadoDePildoras(ESTILOS);
  for (let i = 0; i < etiquetas.length; i++) {
    await panel.alternarPildora(ESTILOS, exacta(etiquetas[i]));
    const f = await foto(panel);
    const elegidas = etiquetas.slice(0, i + 1);
    expect([...f.seleccionadas].sort(), 'quedan resaltadas las elegidas').toEqual([...elegidas].sort());
    for (const e of elegidas) {
      const p = f.pildoras.find((x) => x.etiqueta === e)!;
      expect(p.borde, `borde de "${e}" resaltado`).not.toBe(inicial.find((x) => x.etiqueta === e)!.borde);
      expect(p.iconoRecoloreado, `icono de "${e}" recoloreado`).toBe(true);
      expect(f.chips, `chip de "${e}"`).toContain(e);
    }
    expect(f.badge, 'badge del dropdown').toBe(i + 1);
    expect(f.conteo, 'conteo del botón').not.toBeNull();
    if (conteos.length) expect(f.conteo!, 'con lógica OR el conteo no baja').toBeGreaterThanOrEqual(conteos[conteos.length - 1]!);
    conteos.push(f.conteo);
    await listado.capturarEvidencia(cp, i + 1, `${i + 1} estilos seleccionados`, { elemento: panel.root });
  }
  test.info().annotations.push({ type: 'conteos', description: conteos.join(' -> ') });
  return conteos;
}

async function casoVarias(page: Page, testData: Datos, cp: string, cuantas: 2 | 3) {
  const { listado, panel } = await listadoConEstilos(page, testData);
  const tres = await tresPildoras(panel, testData);
  await seleccionarUnaAUna(panel, listado, tres.slice(0, cuantas), cp);
  await listado.capturarEvidencia(cp);
  const colores: Record<string, string> = {};
  for (const e of tres.slice(0, cuantas)) colores[e] = await colorDelIcono(page, panel, e);
  test.info().annotations.push({ type: 'color de los iconos seleccionados', description: JSON.stringify(colores) });
  expect(Object.values(colores), `icono en rojo en las píldoras seleccionadas (${JSON.stringify(colores)})`).toEqual(tres.slice(0, cuantas).map(() => 'rojo'));
}

async function casoQuitarUna(page: Page, testData: Datos, cp: string) {
  const { listado, panel } = await listadoConEstilos(page, testData);
  const [a, b, c] = await tresPildoras(panel, testData);
  await seleccionarUnaAUna(panel, listado, [a, b, c], cp);
  const antes = await foto(panel);
  await panel.alternarPildora(ESTILOS, exacta(b));
  const f = await foto(panel);
  await listado.capturarEvidencia(cp, 4, 'segundo estilo deseleccionado', { elemento: panel.root });
  expect([...f.seleccionadas].sort(), 'solo B vuelve a su estado normal').toEqual([a, c].sort());
  expect(f.chips, 'desaparece el chip de B').not.toContain(b);
  expect(f.chips).toEqual(expect.arrayContaining([a, c]));
  expect(f.badge).toBe(2);
  expect(f.conteo, 'conteo del botón').not.toBeNull();
  test.info().annotations.push({ type: 'conteo al quitar', description: `${antes.conteo} -> ${f.conteo}` });
  await listado.capturarEvidencia(cp);
}

test.describe('B2C-96 — Filtro Estilos de alimentacion en el panel de filtros', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C96-D-001 · Visualizacion del dropdown Estilos de alimentacion colapsado (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C96-D-001';
      const listado = await abrirListado(page, testData);

      const panel = await listado.abrirPanelDeFiltros();
      await listado.capturarEvidencia(cp, 1, 'panel de filtros abierto en la PLP', {
        elemento: panel.root,
      });

      const estilos = await seccionDeEstilos(panel);
      await listado.capturarEvidencia(cp, 2, 'dropdown Estilos de alimentacion colapsado', {
        elemento: panel.seccion(ESTILOS),
      });

      // CA1 pide tres cosas del estado inicial: que esté, que esté colapsado y que la flecha
      // apunte hacia abajo. El nombre se comprueba aparte porque es lo que el usuario lee.
      expect(estilos.nombre, 'el nombre del dropdown').toMatch(ESTILOS);
      expect(estilos.expandida, 'el dropdown viene colapsado').toBe(false);
      expect(estilos.flecha, 'la flecha apunta hacia abajo').toBe('abajo');
      await expect(panel.seccion(ESTILOS), 'el dropdown está a la vista').toBeVisible();

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C96-D-002 · Estructura del filtro expandido: pildoras en orden alfabetico (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C96-D-002';
      const listado = await abrirListado(page, testData);

      const panel = await listado.abrirPanelDeFiltros();
      await listado.capturarEvidencia(cp, 1, 'dropdown colapsado antes de expandir', {
        elemento: panel.seccion(ESTILOS),
      });

      await panel.expandirSeccion(ESTILOS);
      const estilos = await seccionDeEstilos(panel);
      const pildoras = await panel.estadoDePildoras(ESTILOS);
      await listado.capturarEvidencia(cp, 2, 'pildoras de estilos de alimentacion desplegadas', {
        elemento: panel.root,
      });

      expect(pildoras.length, 'el dropdown despliega píldoras').toBeGreaterThan(0);

      // Icono y etiqueta, píldora por píldora: una sola que llegue sin icono es una desviación
      // del caso, y un `some()` la dejaría pasar.
      expect(
        pildoras.filter((p) => !p.tieneIcono).map((p) => p.etiqueta),
        'píldoras sin icono representativo',
      ).toEqual([]);
      expect(
        pildoras.filter((p) => !p.etiqueta).length,
        'píldoras sin etiqueta',
      ).toBe(0);

      // Orden alfabético con criterio español: "Libre de maní" lleva tilde y una comparación
      // binaria la ordenaría detrás de "Libre de mariscos".
      const etiquetas = pildoras.map((p) => p.etiqueta);
      const alfabetico = [...etiquetas].sort((a, b) => a.localeCompare(b, 'es'));
      expect(etiquetas, 'las píldoras salen en orden alfabético').toEqual(alfabetico);

      expect(estilos.expandida, 'el dropdown queda expandido').toBe(true);
      expect(estilos.flecha, 'la flecha cambia hacia arriba').toBe('arriba');
      await listado.capturarEvidencia(cp, 3, 'flecha del dropdown apuntando hacia arriba', {
        elemento: panel.seccion(ESTILOS),
      });

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C96-D-003 · Seleccion de una pildora de estilo de alimentacion (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C96-D-003';
      const listado = await abrirListado(page, testData);
      const totalDeLaCategoria = await listado.conteoDeclarado();

      const panel = await listado.abrirPanelDeFiltros();
      await panel.expandirSeccion(ESTILOS);
      const antes = await panel.estadoDePildoras(ESTILOS);
      await listado.capturarEvidencia(cp, 1, 'pildoras sin seleccionar', { elemento: panel.root });

      const elegida = antes[0].etiqueta;
      await panel.alternarPildora(ESTILOS, elegida);

      const despues = await panel.estadoDePildoras(ESTILOS);
      const pildora = despues.find((p) => p.etiqueta === elegida);
      const otra = despues.find((p) => p.etiqueta !== elegida);
      await listado.capturarEvidencia(cp, 2, `pildora ${elegida} resaltada`, {
        elemento: panel.root,
      });

      const seccion = await seccionDeEstilos(panel);
      const chips = (await panel.chips.allInnerTexts()).map((c) => c.trim());
      const conteo = await panel.conteoDelBoton();
      await listado.capturarEvidencia(cp, 3, 'badge, chip aplicado y conteo del boton', {
        elemento: panel.root,
      });

      // El resaltado se comprueba por las tres señales que describe el caso —estado, borde e
      // icono—, y el borde se contrasta contra el de una píldora sin seleccionar en la misma
      // corrida: así el caso sigue valiendo si mañana cambia el rojo de la paleta.
      expect(pildora?.seleccionada, 'la píldora queda seleccionada').toBe(true);
      expect(pildora?.borde, 'el borde de la píldora cambia').not.toBe(otra?.borde);
      expect(pildora?.iconoRecoloreado, 'el icono de la píldora se recolorea').toBe(true);
      expect(otra?.iconoRecoloreado, 'el icono de una píldora sin seleccionar no se recolorea').toBe(
        false,
      );

      expect(seccion.badge, 'el badge del dropdown muestra la cantidad seleccionada').toBe(1);
      expect(chips, `el chip "${elegida}" se agrega a Filtros aplicados`).toContain(elegida);

      expect(conteo, 'el botón muestra el conteo tras seleccionar').not.toBeNull();
      expect(conteo as number, 'el conteo del botón filtra sobre el total').toBeLessThan(
        totalDeLaCategoria ?? 99,
      );

      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C96-D-004 · Deseleccion de una pildora de estilo de alimentacion (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-B2C96-D-004';
      const listado = await abrirListado(page, testData);
      const totalDeLaCategoria = await listado.conteoDeclarado();

      const panel = await listado.abrirPanelDeFiltros();
      await panel.expandirSeccion(ESTILOS);
      const inicial = await panel.estadoDePildoras(ESTILOS);
      const elegida = inicial[0].etiqueta;

      // La precondición del caso es tener una píldora ya seleccionada: se deja así y desde ahí se
      // observa la desselección, que es lo que el TC certifica.
      await panel.alternarPildora(ESTILOS, elegida);
      const conteoConFiltro = await panel.conteoDelBoton();
      await listado.capturarEvidencia(cp, 1, `pildora ${elegida} seleccionada`, {
        elemento: panel.root,
      });

      await panel.alternarPildora(ESTILOS, elegida);
      const despues = await panel.estadoDePildoras(ESTILOS);
      const pildora = despues.find((p) => p.etiqueta === elegida);
      const sinSeleccionar = inicial.find((p) => p.etiqueta === elegida);
      const seccion = await seccionDeEstilos(panel);
      const chips = (await panel.chips.allInnerTexts()).map((c) => c.trim());
      const conteo = await panel.conteoDelBoton();
      await listado.capturarEvidencia(cp, 2, 'pildora de vuelta en su estado normal', {
        elemento: panel.root,
      });

      // "Vuelve a su estado normal" se compara contra la firma que tenía esa misma píldora antes
      // de tocarla, no contra un color escrito a mano en el spec.
      expect(pildora?.seleccionada, 'la píldora queda sin seleccionar').toBe(false);
      expect(pildora?.borde, 'el borde vuelve al de una píldora normal').toBe(sinSeleccionar?.borde);
      expect(pildora?.texto, 'el texto vuelve a su color normal').toBe(sinSeleccionar?.texto);
      expect(pildora?.iconoRecoloreado, 'el icono deja de estar recoloreado').toBe(false);

      expect(chips, `el chip "${elegida}" desaparece de Filtros aplicados`).not.toContain(elegida);
      expect(seccion.badge, 'el badge del dropdown desaparece').toBeNull();

      // El conteo se recalcula: vuelve al total de la categoría, distinto del que mostraba con el
      // filtro puesto. Comprobar solo que "hay un número" daría por bueno un botón congelado.
      expect(conteo, 'el botón mantiene un conteo tras deseleccionar').not.toBeNull();
      expect(conteo, 'el conteo vuelve al total de la categoría').toBe(totalDeLaCategoria);
      expect(conteo, 'el conteo cambió respecto del que mostraba con el filtro').not.toBe(
        conteoConFiltro,
      );

      await listado.capturarEvidencia(cp);
    });
  });

  test.describe('Desktop 1440x900 (SP1)', () => {
    test.use(DESKTOP);

    test('TC-B2C96-D-007 · Seleccion de varias pildoras: badge y un chip por opcion (Desktop)', async ({ page, testData }) => {
      await casoVarias(page, testData, 'TC-B2C96-D-007', 3);
    });

    test('TC-B2C96-D-008 · Deseleccion de una pildora con varias seleccionadas (Desktop)', async ({ page, testData }) => {
      await casoQuitarUna(page, testData, 'TC-B2C96-D-008');
    });

    test('TC-B2C96-D-009 · Logica OR entre dos estilos (Desktop)', async ({ page, testData }) => {
      test.setTimeout(240000);
      const cp = 'TC-B2C96-D-009';
      // Listado resultante de cada estilo por separado, para saber qué productos tiene cada uno.
      const listar = async (cual: 0 | 1) => {
        const { listado, panel } = await listadoConEstilos(page, testData);
        const tres = await tresPildoras(panel, testData);
        await panel.alternarPildora(ESTILOS, exacta(tres[cual]));
        await panel.botonMostrar.click();
        await expect(panel.root).toBeHidden({ timeout: 20000 });
        await page.waitForTimeout(3000);
        return new Set(await listado.secuencia());
      };
      const deA = await listar(0);
      const deB = await listar(1);
      const soloA = [...deA].filter((p) => !deB.has(p));
      const soloB = [...deB].filter((p) => !deA.has(p));
      const ambos = [...deA].filter((p) => deB.has(p));
      test.info().annotations.push({ type: 'productos', description: JSON.stringify({ soloA: soloA.length, soloB: soloB.length, ambos: ambos.length }) });
      if (!soloA.length || !soloB.length || !ambos.length) {
        throw new Error('PRECONDICION_NO_DISPONIBLE: la PLP declarada no tiene productos solo con A, solo con B y con ambos');
      }
      const { listado, panel } = await listadoConEstilos(page, testData);
      const [a, b] = await tresPildoras(panel, testData);
      const [n1, n2] = (await seleccionarUnaAUna(panel, listado, [a, b], cp)) as number[];
      expect(n2, 'N2 es mayor que N1').toBeGreaterThan(n1);
      await panel.botonMostrar.click();
      await expect(panel.root, 'el panel se cierra').toBeHidden({ timeout: 20000 });
      await page.waitForTimeout(3000);
      const union = await listado.secuencia();
      await listado.capturarEvidencia(cp, 3, 'listado con los dos estilos');
      expect(union, 'incluye los que solo tienen A').toEqual(expect.arrayContaining(soloA));
      expect(union, 'incluye los que solo tienen B').toEqual(expect.arrayContaining(soloB));
      expect(union, 'incluye los que tienen ambos').toEqual(expect.arrayContaining(ambos));
      expect(await listado.conteoDeclarado(), 'el encabezado coincide con el botón').toBe(n2);
      await listado.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844 (SP1)', () => {
    test.use(MOBILE);

    test('TC-B2C96-M-001 · Dropdown Estilos de alimentacion colapsado (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C96-M-001';
      const { listado, panel } = await listadoConEstilos(page, testData, false);
      await expect(panel.overlay.first(), 'overlay oscuro').toBeVisible();
      const caja = (await panel.root.first().boundingBox())!;
      expect(caja.y + caja.height, 'el panel se ancla abajo').toBeGreaterThanOrEqual(844 - 24);
      const estilos = await seccionDeEstilos(panel);
      await listado.capturarEvidencia(cp, 1, 'panel de filtros con el dropdown colapsado');
      expect(estilos.nombre).toMatch(ESTILOS);
      expect(estilos.expandida, 'viene colapsado').toBe(false);
      expect(estilos.flecha, 'flecha hacia abajo').toBe('abajo');
      await expect(panel.seccion(ESTILOS)).toBeVisible();
      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C96-M-002 · Pildoras en orden alfabetico con icono y etiqueta (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C96-M-002';
      const { listado, panel } = await listadoConEstilos(page, testData);
      const pildoras = await panel.estadoDePildoras(ESTILOS);
      await listado.capturarEvidencia(cp, 1, 'pildoras desplegadas');
      expect(pildoras.length).toBeGreaterThanOrEqual(3);
      expect(pildoras.filter((p) => !p.tieneIcono).map((p) => p.etiqueta), 'píldoras sin icono').toEqual([]);
      const etiquetas = pildoras.map((p) => p.etiqueta);
      expect(etiquetas, 'orden alfabético').toEqual([...etiquetas].sort((x, y) => x.localeCompare(y, 'es')));
      const estilos = await seccionDeEstilos(panel);
      expect(estilos.expandida).toBe(true);
      expect(estilos.flecha, 'flecha hacia arriba').toBe('arriba');
      await listado.capturarEvidencia(cp);
    });

    test('TC-B2C96-M-003 · Seleccionar varias pildoras: badge y chips (Mobile)', async ({ page, testData }) => {
      await casoVarias(page, testData, 'TC-B2C96-M-003', 2);
    });

    test('TC-B2C96-M-004 · Deseleccionar una pildora mantiene las demas (Mobile)', async ({ page, testData }) => {
      await casoQuitarUna(page, testData, 'TC-B2C96-M-004');
    });

    test('TC-B2C96-M-005 · Quitar el chip deselecciona su pildora (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C96-M-005';
      const { listado, panel } = await listadoConEstilos(page, testData);
      const [a, b] = await tresPildoras(panel, testData);
      await seleccionarUnaAUna(panel, listado, [a, b], cp);
      const antes = await foto(panel);
      await panel.chip(exacta(a)).click();
      await panel.esperarRecalculo();
      const f = await foto(panel);
      await listado.capturarEvidencia(cp, 3, 'chip del primer estilo quitado', { elemento: panel.root });
      expect(f.chips, 'desaparece el chip de A').not.toContain(a);
      expect(f.seleccionadas, 'A vuelve a normal y B sigue').toEqual([b]);
      expect(f.badge).toBe(1);
      expect(f.conteo).not.toBeNull();
      test.info().annotations.push({ type: 'conteo al quitar', description: `${antes.conteo} -> ${f.conteo}` });
      await listado.capturarEvidencia(cp);
    });
  });
});
