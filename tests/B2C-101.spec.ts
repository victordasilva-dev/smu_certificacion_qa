import { Page, Response } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { exigir } from './support/precondicion';
import { DESKTOP_1280, MOBILE } from './support/viewports';
import { BuscadorModal, FormFactor } from './pages/BuscadorModal';
import { SRPPage } from './pages/SRPPage';

/**
 * B2C-101 — Tolerancia del buscador (Einstein Search): typos, fragmentos y búsqueda semántica.
 *
 * **El término sale del paso a paso de cada TC, no del token de `Test data`.** Decisión del
 * usuario (2026-10-01): los `{SEARCH_*}` que declaran las filas valen otra cosa ("yogurth",
 * "desayuno"…) y no calzan con el resultado esperado, que habla de "leche", "tomate" o "asado".
 * El término de cada caso es el literal que su paso 3 manda escribir, y está en `TERMINOS`.
 *
 * Están aquí 10 de los 14 TC. D-002/M-002 y D-005/M-005 quedaron `Bloqueado Data` antes de
 * generar su `test()`: en DEV no hay ningún pan de molde (ni "pan de molde" bien escrito lo trae),
 * y ningún producto se llama exactamente "Leche Entera", así que no hay exactos y parciales que
 * ordenar.
 *
 * Re-corrida 2026-10-09 con los tokens ({SEARCH_TYPO_MULTI} = "arroz integrl", {SEARCH_EXACT_001} =
 * "papas fritas marco polo"): siguen sin `test()`. DEV no tiene ningún arroz integral ("arroz",
 * "arroz integral" y "arroz integrl" traen los mismos 2 productos) y "papas fritas marco polo"
 * trae un solo producto, sin exactos y parciales que ordenar.
 *
 * Lo que la exploración fijó:
 *
 * - "lechhe" y "tomatee" devuelven lo mismo que "leche" y "tomate": la corrección tipográfica actúa.
 * - "pastel de choclo" devuelve un único producto, "Galleta mini Dos en Uno chocolate", aunque el
 *   catálogo tiene carne molida (6) y choclo (1).
 * - "asado" devuelve 72 productos y abre con "Carbonada Plato Listo", cuatro carnes molidas, una
 *   papilla y cúrcuma; los cortes de parrilla empiezan en la posición 8.
 */

/**
 * El término que el paso 3 de cada TC manda escribir.
 *
 * Re-corrida 2026-11-03: DEV ya tiene panes de molde ("paan de molde" trae 103), así que
 * D-002/M-002 tienen `test()`. D-005/M-005 siguen sin él: "leche entera" trae 9 productos y
 * ninguno se llama exactamente así.
 */
const TERMINOS = {
  '001': 'lechhe',
  '002': 'paan de molde',
  '003': 'tomatee',
  '004': 'leche',
  '006': 'pastel de choclo',
  '007': 'asado',
} as const;

/**
 * Lo que cuenta como "relacionado" para los TC semánticos.
 *
 * Sale de los ejemplos del resultado esperado de cada TC ("carne molida, choclo, cebolla, leche,
 * mantequilla"; "carnes para asado, carbón, parrillas, condimentos para asado") ampliado con los
 * ingredientes y cortes de la misma familia. Queda escrito aquí para que el criterio se pueda
 * discutir, en vez de vivir en la cabeza de quien leyó la captura.
 */
const PASTEL_DE_CHOCLO =
  /choclo|carne molida|cebolla|leche|mantequilla|aceituna|huevo|pollo|pasas|comino|albahaca|az[uú]car|pino/i;
const ASADO =
  /asado|parriller|parrilla|carb[oó]n\b|le[ñn]a|chimichurri|aliño|lomo|entra[ñn]a|punta de|costill|abastero|tapapecho|malaya|chuleta|chorizo|longaniza|prieta|plateada|choclillo|posta|t-bone|trutro|alitas/i;

/**
 * Recorre los pasos del TC: Home → clic en el buscador → escribir el término → Enter → SRP.
 *
 * El texto entra con `fill` y no con pulsaciones: en Mobile el input se remonta dentro del
 * `.chakra-portal` al abrir el overlay y las teclas se pierden en el nodo viejo (flujo
 * buscador-modal).
 */
async function buscarDesdeElHome(
  page: Page,
  formFactor: FormFactor,
  cp: string,
  termino: string,
): Promise<SRPPage> {
  const srp = new SRPPage(page, termino);
  await page.goto('/');
  await srp.cookies.aceptarSiAparece();
  await srp.capturarEvidencia(cp, 1, 'Home cargado');

  const buscador = new BuscadorModal(page, formFactor);
  await buscador.abrir();
  await buscador.input.fill(termino);
  await expect(buscador.input).toHaveValue(termino);
  await srp.capturarEvidencia(cp, 3, `término "${termino}" escrito en el buscador`);

  await buscador.input.press('Enter');
  await page.waitForURL(/\/search\?q=/, { timeout: 30000 });
  // La SRP con resultados termina en la barra de filtros; la de "Sin resultados" no la tiene, así
  // que se espera a cualquiera de los dos desenlaces y el veredicto lo decide la aserción.
  await expect(srp.botonFiltros.or(srp.textoSinResultados).first()).toBeVisible({ timeout: 30000 });
  await srp.capturarEvidencia(cp, 5, 'SRP resultante');
  return srp;
}

/** Sin resultados: ni la pantalla SRP-014 ni su texto a la vista. */
async function esperarConResultados(srp: SRPPage): Promise<void> {
  await expect(srp.textoSinResultados, 'se mostró la pantalla "Sin resultados"').toHaveCount(0);
  await expect(srp.imagenSinResultados).toHaveCount(0);
  await expect(srp.shelves.first()).toBeVisible();
}

function listado(nombres: string[], relacionado: RegExp): string {
  return nombres.map((n, i) => `${i + 1}. ${n}${relacionado.test(n) ? '' : ' [ajeno]'}`).join(' · ');
}

/**
 * D/M-008 y D/M-009 (re-corrida 2026-12-01): el término sale del token que declara la fila, porque
 * su paso 3 escribe el token y no un literal. Se agregaron al Excel de data, con autorización del
 * usuario, {CATEGORIA_EXACTA}=Cervezas, {TERMINO_SINONIMO}=vaquita y {TERMINO_EQUIVALENTE}=leche.
 * El par vaquita/leche está en el Synonym Dictionary de BM (Merchant Tools › Search).
 */
function declarado(testData: Parameters<typeof token>[0], nombre: string): string {
  const v = token(testData, nombre);
  exigir(v, `{${nombre}} sin valor en el Excel de data`);
  return v;
}

/** Junta las respuestas de product-search de la SRP de `termino` sin filtro de categoría (la SRP siempre manda algún `refine`). */
function escucharBusqueda(page: Page, termino: string): Response[] {
  const vistas: Response[] = [];
  page.on('response', (r) => {
    if (!/shopper-search\/v1\/.*product-search/.test(r.url())) return;
    const u = new URL(r.url());
    if ((u.searchParams.get('q') ?? '').toLowerCase() === termino.toLowerCase() && !u.searchParams.getAll('refine').some((f) => f.startsWith('cgid='))) vistas.push(r);
  });
  return vistas;
}

/**
 * Los productId de la categoría cuyo nombre es exactamente `nombre`. La SRP no rotula la categoría
 * de cada shelf, así que se pregunta a la misma API que usa la SRP (mismas cabeceras) con
 * `refine=cgid=<id>`; el id sale del refinamiento cgid de la propia respuesta de la búsqueda.
 */
async function productosDeLaCategoria(page: Page, resp: Response, nombre: string): Promise<{ id: string; ids: Set<string> }> {
  const json = await resp.json();
  const plano: { value: string; label: string }[] = [];
  const recorrer = (vs: any[] | undefined) => (vs ?? []).forEach((v) => { plano.push(v); recorrer(v.values); });
  recorrer((json.refinements ?? []).find((r: any) => r.attributeId === 'cgid')?.values);
  const cat = plano.find((c) => c.label.trim().toLowerCase() === nombre.trim().toLowerCase());
  exigir(cat, `la SRP de "${nombre}" no ofrece una categoría llamada "${nombre}" (categorías: ${plano.map((c) => c.label).join(', ')})`);
  const u = new URL(resp.url());
  u.searchParams.set('limit', '200');
  u.searchParams.set('offset', '0');
  u.searchParams.append('refine', `cgid=${cat.value}`);
  const r = await page.request.get(u.toString(), { headers: Object.fromEntries(Object.entries(await resp.request().allHeaders()).filter(([k]) => !k.startsWith(':'))) });
  expect(r.ok(), `consulta de la categoría ${cat.value}`).toBe(true);
  const hits: any[] = (await r.json()).hits ?? [];
  return { id: cat.value, ids: new Set(hits.map((h) => h.productId)) };
}

test.describe('B2C-101 — Tolerancia del buscador', () => {
  for (const [formFactor, describe, viewport, letra] of [
    ['desktop', 'Desktop 1280x900', DESKTOP_1280, 'D'],
    ['mobile', 'Mobile 390x844', MOBILE, 'M'],
  ] as const) {
    const sufijo = formFactor === 'desktop' ? '(Desktop)' : '(Mobile)';

    test.describe(describe, () => {
      test.use(viewport);

      test(`TC-B2C-101-${letra}-001 · Error tipográfico simple muestra productos del término corregido ${sufijo}`, async ({
        page,
      }) => {
        const cp = `TC-B2C-101-${letra}-001`;
        const srp = await buscarDesdeElHome(page, formFactor, cp, TERMINOS['001']);

        await esperarConResultados(srp);
        const nombres = await srp.nombresDeProductos();
        const conLeche = nombres.filter((n) => /leche/i.test(n));
        expect(conLeche.length, `nombres: ${nombres.join(' · ')}`).toBeGreaterThan(nombres.length / 2);
        await srp.capturarEvidencia(cp);
      });

      test(`TC-B2C-101-${letra}-002 · Error tipográfico en término compuesto muestra productos del término corregido ${sufijo}`, async ({
        page,
      }) => {
        const cp = `TC-B2C-101-${letra}-002`;
        const srp = await buscarDesdeElHome(page, formFactor, cp, TERMINOS['002']);

        await esperarConResultados(srp);
        const nombres = await srp.nombresDeProductos();
        const panDeMolde = nombres.filter((n) => /pan (de )?molde/i.test(n));
        expect(panDeMolde.length, `nombres: ${nombres.join(' · ')}`).toBeGreaterThan(nombres.length / 2);
        await srp.capturarEvidencia(cp);
      });

      test(`TC-B2C-101-${letra}-003 · Error tipográfico leve renderiza al menos un resultado y no "Sin resultados" ${sufijo}`, async ({
        page,
      }) => {
        const cp = `TC-B2C-101-${letra}-003`;
        const srp = await buscarDesdeElHome(page, formFactor, cp, TERMINOS['003']);

        await esperarConResultados(srp);
        const nombres = await srp.nombresDeProductos();
        expect(nombres.filter((n) => /tomate/i.test(n)).length, `nombres: ${nombres.join(' · ')}`).toBeGreaterThanOrEqual(1);
        await srp.capturarEvidencia(cp);
      });

      test(`TC-B2C-101-${letra}-004 · Búsqueda por fragmento lista variantes que contienen el fragmento ${sufijo}`, async ({
        page,
      }) => {
        const cp = `TC-B2C-101-${letra}-004`;
        const termino = TERMINOS['004'];
        const srp = await buscarDesdeElHome(page, formFactor, cp, termino);

        await esperarConResultados(srp);
        const nombres = await srp.nombresDeProductos();
        const conFragmento = nombres.filter((n) => n.toLowerCase().includes(termino));
        // Múltiples variantes con el fragmento, y no solo productos de nombre idéntico al fragmento.
        expect(conFragmento.length, `nombres: ${nombres.join(' · ')}`).toBeGreaterThan(1);
        expect(conFragmento.some((n) => n.trim().toLowerCase() !== termino)).toBe(true);
        await srp.capturarEvidencia(cp);
      });

      test(`TC-B2C-101-${letra}-006 · Búsqueda semántica muestra productos relacionados al concepto ${sufijo}`, async ({
        page,
      }) => {
        const cp = `TC-B2C-101-${letra}-006`;
        const srp = await buscarDesdeElHome(page, formFactor, cp, TERMINOS['006']);

        await esperarConResultados(srp);
        const nombres = await srp.nombresDeProductos();
        const relacionados = nombres.filter((n) => PASTEL_DE_CHOCLO.test(n));
        // Contextualmente relevantes: la mayoría de la grilla pertenece al concepto buscado.
        expect(
          relacionados.length,
          `relacionados ${relacionados.length}/${nombres.length}: ${listado(nombres, PASTEL_DE_CHOCLO)}`,
        ).toBeGreaterThan(nombres.length / 2);
        await srp.capturarEvidencia(cp);
      });

      test(`TC-B2C-101-${letra}-007 · Búsqueda semántica ordena por relevancia al concepto ${sufijo}`, async ({
        page,
      }) => {
        const cp = `TC-B2C-101-${letra}-007`;
        const srp = await buscarDesdeElHome(page, formFactor, cp, TERMINOS['007']);

        await esperarConResultados(srp);
        const nombres = await srp.nombresDeProductos();
        // "Los artículos más directamente relacionados aparecen en las primeras posiciones": se
        // exige que las cinco primeras lo sean.
        const primeras = nombres.slice(0, 5);
        expect(primeras.every((n) => ASADO.test(n)), `primeras posiciones: ${listado(primeras, ASADO)}`).toBe(true);
        await srp.capturarEvidencia(cp);
      });
      test(`TC-B2C-101-${letra}-008 · Coincidencia exacta con categoría prioriza sus productos sobre coincidencias parciales ${sufijo}`, async ({
        page,
        testData,
      }) => {
        test.setTimeout(120000);
        const cp = `TC-B2C-101-${letra}-008`;
        const termino = declarado(testData, 'CATEGORIA_EXACTA');
        const respuestas = escucharBusqueda(page, termino);
        const srp = await buscarDesdeElHome(page, formFactor, cp, termino);
        await esperarConResultados(srp);
        await expect.poll(() => respuestas.length, { message: 'respuesta de product-search de la SRP' }).toBeGreaterThan(0);
        const resp = respuestas[respuestas.length - 1];
        const hits: any[] = (await resp.json()).hits ?? [];
        const { id, ids } = await productosDeLaCategoria(page, resp, termino);

        // La grilla es la de esa respuesta, en el mismo orden. El shelf antepone la marca
        // ("Cristal Cerveza | …") y corta los nombres largos con "…": se compara el comienzo.
        const nombres = await srp.nombresDeProductos();
        const enGrilla = nombres.slice(0, 10).map((n) => n.split(' | ').pop()!.replace(/…$/, '').trim().slice(0, 18));
        expect(enGrilla, 'la grilla sigue el orden de la respuesta').toEqual(hits.slice(0, enGrilla.length).map((h) => h.productName.trim().slice(0, 18)));

        const marcas = hits.map((h) => (ids.has(h.productId) ? 'C' : 'x')).join('');
        const detalle = hits.map((h, i) => `${i + 1}. ${h.productName}${ids.has(h.productId) ? '' : ' [otra categoría]'}`).join(' · ');
        test.info().annotations.push({ type: 'orden', description: `categoría ${id} (${ids.size}): ${marcas}` });
        exigir(marcas.includes('x'), `la SRP de "${termino}" no trae productos de otras categorías: la precondición pide coincidencias parciales`);
        const primeraAjena = marcas.indexOf('x');
        await srp.shelves.nth(primeraAjena).scrollIntoViewIfNeeded().catch(() => {});
        await srp.capturarEvidencia(cp, 6, `primer producto fuera de ${termino} (posición ${primeraAjena + 1})`);
        expect(marcas.startsWith('C'), `la primera posición es de ${termino}: ${detalle}`).toBe(true);
        expect(marcas.slice(primeraAjena).includes('C'), `ningún producto de ${termino} aparece después de uno de otra categoría: ${detalle}`).toBe(false);
        await srp.capturarEvidencia(cp);
      });

      test(`TC-B2C-101-${letra}-009 · Sinónimo configurado en el diccionario SFCC muestra productos del término equivalente ${sufijo}`, async ({
        page,
        testData,
      }) => {
        const cp = `TC-B2C-101-${letra}-009`;
        const sinonimo = declarado(testData, 'TERMINO_SINONIMO');
        const equivalente = declarado(testData, 'TERMINO_EQUIVALENTE');
        const srp = await buscarDesdeElHome(page, formFactor, cp, sinonimo);

        await esperarConResultados(srp);
        const nombres = await srp.nombresDeProductos();
        const delEquivalente = nombres.filter((n) => n.toLowerCase().includes(equivalente.toLowerCase()));
        const conSinonimo = nombres.filter((n) => n.toLowerCase().includes(sinonimo.toLowerCase()));
        exigir(conSinonimo.length === 0, `"${sinonimo}" aparece en el nombre de productos (${conSinonimo.join(' · ')}): la precondición pide que no`);
        expect(delEquivalente.length, `productos de "${equivalente}" en la SRP de "${sinonimo}": ${nombres.join(' · ')}`).toBeGreaterThan(nombres.length / 2);
        await srp.capturarEvidencia(cp);
      });
    });
  }
});

// ---------------------------------------------------------------------------------------------
// SP1 2026-12-14: D-010 y D-011 con data registrada con autorización: {SEARCH_FRAGMENTO}=yogh,
// {TERMINO_SOLO_DESCRIPCION}=catalogo y {SKU_TERMINO_DESCRIPCION}=QA-B2C62-OFERTA (único producto
// de DEV con una descripción cuya palabra no está en el nombre; los productos reales no traen
// descripción).
// ---------------------------------------------------------------------------------------------
test.describe('B2C-101 — Fragmento y descripción (corrida 2026-12-14)', () => {
  test.use(DESKTOP_1280);

  test('TC-B2C-101-D-010 · Búsqueda por fragmento de palabra muestra productos de la palabra completa (Desktop)', async ({ page, testData }) => {
    const cp = 'TC-B2C-101-D-010';
    const fragmento = declarado(testData, 'SEARCH_FRAGMENTO');
    const srp = await buscarDesdeElHome(page, 'desktop', cp, fragmento);
    await esperarConResultados(srp);
    const nombres = await srp.nombresDeProductos();
    const re = new RegExp(`\\b${fragmento}\\p{L}+`, 'iu');
    const completan = nombres.filter((n) => re.test(n));
    test.info().annotations.push({ type: 'resultados', description: `${completan.length}/${nombres.length}: ${nombres.slice(0, 12).join(' · ')}` });
    expect(nombres.some((n) => new RegExp(`\\b${fragmento}\\b`, 'iu').test(n)), `"${fragmento}" no es una palabra completa del catálogo`).toBe(false);
    expect(completan.length, `productos con una palabra que completa "${fragmento}": ${nombres.join(' · ')}`).toBeGreaterThan(1);
    expect(completan.length, 'la mayoría de los resultados son de la palabra completa').toBeGreaterThan(nombres.length / 2);
    await srp.capturarEvidencia(cp);
  });

  test('TC-B2C-101-D-011 · Término presente solo en la descripción muestra el producto (Desktop)', async ({ page, testData }) => {
    const cp = 'TC-B2C-101-D-011';
    const termino = declarado(testData, 'TERMINO_SOLO_DESCRIPCION');
    const sku = declarado(testData, 'SKU_TERMINO_DESCRIPCION');

    // Precondición: el término está en la descripción del SKU y no en su nombre.
    const srpSku = new SRPPage(page, sku);
    await page.goto(`/search?q=${encodeURIComponent(sku)}`);
    await expect(srpSku.shelves.first()).toBeVisible({ timeout: 30000 });
    await page.locator(`main a[href*="${sku}"]`).first().click();
    await page.waitForURL(new RegExp(sku), { timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => undefined);
    const cuerpo = await page.locator('body').innerText();
    const nombre = cuerpo.match(/PRUEBA QA[^\n]*/)?.[0] ?? '';
    const ini = cuerpo.search(/Descripci[oó]n/);
    const descripcion = ini >= 0 ? cuerpo.slice(ini, ini + 400) : '';
    test.info().annotations.push({ type: 'precondicion', description: `nombre: ${nombre} · descripción: ${descripcion.replace(/\n+/g, ' ').slice(0, 200)}` });
    exigir(new RegExp(termino, 'i').test(descripcion), `"${termino}" no está en la descripción de ${sku}`);
    exigir(nombre && !new RegExp(termino, 'i').test(nombre), `"${termino}" está en el nombre de ${sku} o no se leyó el nombre`);
    await srpSku.capturarEvidencia(cp, 0, `PDP de ${sku} con "${termino}" en la descripcion`);

    const srp = await buscarDesdeElHome(page, 'desktop', cp, termino);
    await esperarConResultados(srp);
    const hrefs = await page.locator('main a[href$=".html"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).pathname));
    expect(hrefs.some((h) => h.includes(sku)), `${sku} está en la SRP de "${termino}"`).toBe(true);
    await srp.capturarEvidencia(cp);
  });
});
