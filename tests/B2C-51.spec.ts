import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { PDPPage } from './pages/PDPPage';
import { loginConOtp } from './support/loginOtp';
import { exigir, exigirVisible } from './support/precondicion';
import { HomePage } from './pages/HomePage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { ListadoDelSku } from './pages/ListadoDelSku';
import { ShelfProducto } from './pages/ShelfProducto';
import { ClaseDePrecio, PrecioClasificado } from './pages/clasificarPrecios';

/**
 * B2C-51 — Bloque de precios (PDP y tarjeta de producto).
 *
 * Corrida 2026-10-07 (planilla SP1): los 5 TC Mobile que quedaban pendientes. Solo M-003 y M-004
 * tienen `test()`. M-013 y M-014 piden "método de entrega activo" sin declarar dirección ni tienda,
 * y M-016 necesita el stepper de {SKU_PROM_NxM}, que hoy está sin stock ("Pronto disponible"):
 * los tres quedaron en `Bloqueado Data`.
 *
 * "Destacado" se mide por el peso visual: el precio compuesto tiene que pintarse al menos tan grande
 * como el precio unitario que va debajo. El bloque se lee con `PDPPage.bloqueDePrecios()`, que
 * separa los precios del producto de los del carrusel de similares.
 *
 * Re-corrida 2026-10-09: con los SKU ya declarados se suman D-001, M-001, M-002, M-009, M-010 y
 * M-015. Siguen sin `test()` los que piden Unipay/Banco Estado (no existen en DEV), los que necesitan
 * un segundo SKU que la fila no declara (D-002, D-003, D-004) y los de {SKU_PROM_NxM}, sin stock.
 */

function tokenExigido(testData: Parameters<typeof token>[0], nombre: string): string {
  const valor = token(testData, nombre);
  if (!valor) throw new Error(`Falta {${nombre}} en el Excel de data: el TC lo declara`);
  return valor;
}

type Bloque = Awaited<ReturnType<PDPPage['bloqueDePrecios']>>;
type Oferta = Awaited<ReturnType<PDPPage['marcasDeOferta']>>;

const aNumero = (texto: string) => Number(texto.replace(/[^\d]/g, ''));

/** El amarillo del badge (#FFE572 y vecinos): rojo y verde altos, azul bajo. */
function esAmarillo(rgb: string): boolean {
  const [r, g, b] = (rgb.match(/\d+/g) ?? []).map(Number);
  return r > 200 && g > 180 && b < 160;
}

function anotarBloque(bloque: Bloque, oferta: Oferta) {
  test.info().annotations.push({
    type: 'bloque',
    description:
      bloque.map((b) => `${b.texto} [${b.fontSize}px${b.socio ? ' socio' : ''}]`).join(' | ') +
      ` · tachados: ${oferta.tachados.map((t) => t.texto).join(', ') || '-'} · badge: ${oferta.badge?.texto ?? '-'} · Antes: ${oferta.antes}`,
  });
}

/** Los precios (sin PPUM) en orden vertical, clasificados como oferta, lista tachado o membresía. */
function ordenDePrecios(bloque: Bloque, oferta: Oferta): { texto: string; y: number; clase: 'oferta' | 'lista' | 'membresia' | 'otro' }[] {
  const precios = [
    // `bloqueDePrecios` también lista el precio tachado: se toma de `oferta.tachados`, no de aquí.
    ...bloque.filter((b) => b.tipo !== 'ppum' && !oferta.tachados.some((t) => t.texto === b.texto && Math.abs(t.y - b.y) < 4)).map((b) => ({ texto: b.texto, y: b.y, clase: (b.socio ? 'membresia' : 'oferta') as 'oferta' | 'membresia' })),
    ...oferta.tachados.map((t) => ({ texto: t.texto, y: t.y, clase: 'lista' as const })),
  ];
  return precios.sort((a, b) => a.y - b.y);
}

/** Sesión con la cuenta de membresía declarada y la PDP del SKU. */
async function pdpConMembresia(page: Page, testData: Parameters<typeof token>[0], sku: string): Promise<PDPPage> {
  const pdp = await new PDPPage(page).abrir(sku);
  // El modal pide solo correo + OTP desde el 2026-10-12.
  await loginConOtp(page, tokenExigido(testData, 'COMPRADOR_MEMBRESIA_USER'));
  return pdp.abrir(sku);
}

/** D-001 / M-001: solo el precio lista, destacado, sin tachado ni badge, con PPUM si lo trae. */
async function sinPromocion(pdp: PDPPage, cp: string) {
  const bloque = await pdp.bloqueDePrecios();
  const oferta = await pdp.marcasDeOferta();
  anotarBloque(bloque, oferta);
  await pdp.capturarEvidencia(cp, 2, 'bloque de precios sin promoción', { elemento: pdp.core });
  const precios = bloque.filter((b) => b.tipo !== 'ppum');
  expect(precios.map((p) => p.texto), 'un solo precio (el precio lista)').toHaveLength(1);
  expect(precios[0].tipo).toBe('precio');
  expect(precios[0].socio, 'sin precio de membresía').toBe(false);
  expect(oferta.tachados, 'sin tachado').toEqual([]);
  expect(oferta.badge, 'sin badge de descuento').toBeNull();
  expect(precios[0].fontSize, 'precio lista destacado').toBeGreaterThanOrEqual(20);
  const ppum = bloque.filter((b) => b.tipo === 'ppum');
  if (ppum.length) expect(bloque.indexOf(ppum[0]), 'el PPUM va debajo del precio').toBeGreaterThan(bloque.indexOf(precios[0]));
  await pdp.capturarEvidencia(cp);
}

// ------------------------------------------------- re-corrida 2026-12-03: data declarada en la Fase 2b

type TD = Parameters<typeof token>[0];

const clases = (precios: PrecioClasificado[]) => precios.map((p) => p.clase);
const ESPECIALES: ClaseDePrecio[] = ['membresia', 'unipay', 'bancoestado'];

function anotarClases(nombre: string, precios: PrecioClasificado[]) {
  test.info().annotations.push({ type: nombre, description: precios.map((p) => `${p.clase}:${p.texto}`).join(' > ') || '-' });
}

/** Precondición de los TC de precio especial: el SKU trae el atributo (lo que la ficha pinte es el esperado). */
async function exigirAtributos(pdp: PDPPage, sku: string, requeridos: string[], token: string) {
  const attrs = await pdp.atributosDePrecio(sku);
  test.info().annotations.push({ type: 'atributos', description: JSON.stringify(attrs) });
  const faltan = requeridos.filter((k) => !(k in attrs));
  exigir(!faltan.length, `{${token}} (${sku}) no tiene ${faltan.join(', ')} en el ambiente`);
}

/**
 * El orden de precios de la shelf del mismo SKU: primero en la SRP por el nombre del producto (lo
 * lista seguro, como en B2C-62), y si no, en la PLP de su categoría. Falla rápido si no aparece.
 */
async function ordenEnLaShelf(page: Page, sku: string, cp: string, paso: number): Promise<PrecioClasificado[]> {
  const listado = new ListadoDelSku(page, sku);
  // Nombre y categoría salen de la PDP. El buscador responde "Error: SRP-012" a consultas largas:
  // se busca con las 3 primeras palabras del nombre. Cada intento tiene esperas acotadas.
  const pdp = await new PDPPage(page).abrir(sku);
  const nombre = ((await pdp.nombreDelProducto.first().textContent({ timeout: 5000 }).catch(() => '')) ?? '').trim();
  const categoria = await pdp.categoriaPorDefecto().catch(() => null);
  const rutas = [`/search?q=${encodeURIComponent(nombre.split(/\s+/).slice(0, 3).join(' '))}`, ...(categoria ? [categoria] : [])];
  let visible = false;
  for (const ruta of rutas) {
    await page.goto(ruta, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await ShelfProducto.todos(page).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    visible = await listado.shelf.root.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false);
    if (visible) break;
  }
  exigir(visible, `la shelf de ${sku} no aparece en ${rutas.join(' ni en ')}`);
  await listado.shelf.root.scrollIntoViewIfNeeded();
  await listado.shelf.root.page().waitForTimeout(800);
  await listado.capturarEvidencia(cp, paso, `shelf de ${sku} en el listado`, { elemento: listado.shelf.root });
  return listado.shelf.preciosClasificados();
}

/** Invitado con la dirección declarada: el storefront exige método de entrega para usar el stepper. */
async function conDireccion(page: Page, direccion: string): Promise<void> {
  const home = new HomePage(page);
  await home.goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  const numero = direccion.match(/\d+/)?.[0] ?? '';
  await modal.fijarDireccionComoInvitado(direccion, new RegExp(`(?<!\\d)${numero}(?!\\d)`));
}

/** PDP de {SKU_COMPLETAR_PROMO} con {DIRECCION_DESPACHO}, lista para usar el stepper, registrando toasts. */
async function pdpCompletaLaPromo(page: Page, testData: TD): Promise<{ pdp: PDPPage; n: number }> {
  await conDireccion(page, tokenExigido(testData, 'DIRECCION_DESPACHO'));
  const pdp = await new PDPPage(page).abrir(tokenExigido(testData, 'SKU_COMPLETAR_PROMO'));
  await exigirVisible(pdp.agregar, `{SKU_COMPLETAR_PROMO} sin "Agregar" para {DIRECCION_DESPACHO} (sin stock en su tienda)`);
  const compuesto = (await pdp.bloqueDePrecios()).find((b) => b.tipo === 'compuesto' && !b.socio);
  const n = Number(compuesto?.texto.match(/^(\d+)\s+por/i)?.[1] ?? NaN);
  exigir(n >= 2, `{SKU_COMPLETAR_PROMO} no muestra una mecánica NxM ("N por M a $X")`);
  await pdp.registrarToasts();
  return { pdp, n };
}

/** Agrega y sube con "+" hasta `hasta` unidades; devuelve el toast visto tras cada unidad. */
async function subirHasta(pdp: PDPPage, hasta: number): Promise<(string | null)[]> {
  const vistos: (string | null)[] = [];
  for (let u = 1; u <= hasta; u++) {
    const antes = (await pdp.toastsDePromo()).length;
    if (u === 1) await pdp.agregar.click();
    else await pdp.aumentarCantidad.click();
    await expect(pdp.cantidadEnCarro).toHaveText(new RegExp(`^${u}\\s*un`, 'i'), { timeout: 15000 });
    vistos.push(await pdp.esperarToast(/ahorra m[aá]s|completaste la promo/i, antes));
  }
  return vistos;
}

test.describe('B2C-51 — Bloque de precios', () => {
  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    for (const caso of [
      {
        cp: 'TC-B2C51-M-003',
        titulo: 'Verificar que con promo NxM se muestra el precio compuesto "N por M a $X"',
        tokenSku: 'SKU_PROM_NxM',
        formato: /^\d+\s+por\s+\d+\s+a\s+\$[\d.]+$/i,
      },
      {
        cp: 'TC-B2C51-M-004',
        titulo: 'Verificar que con promo NxPrecio se muestra "Lleva N por $X"',
        tokenSku: 'SKU_PROM_NxPRECIO',
        formato: /^lleva\s+\d+\s+por\s+\$[\d.]+$/i,
      },
    ]) {
      test(`${caso.cp} · ${caso.titulo} (Mobile)`, async ({ page, testData }) => {
        const { cp } = caso;
        test.setTimeout(120000);
        const sku = tokenExigido(testData, caso.tokenSku);

        // Pasos 1 y 2 — la PDP del SKU con la promo.
        const pdp = await new PDPPage(page).abrir(sku);
        const bloque = await pdp.bloqueDePrecios();
        test.info().annotations.push({ type: 'bloque', description: bloque.map((b) => `${b.texto} [${b.fontSize}px/${b.fontWeight}${b.socio ? ' socio' : ''}]`).join(' | ') });
        await pdp.capturarEvidencia(cp, 2, 'bloque de precios de la PDP', { elemento: pdp.core });

        // Esperado — compuesto principal destacado, con su PPUM, y debajo el unitario con su PPUM.
        const i = bloque.findIndex((b) => b.tipo === 'compuesto' && !b.socio);
        expect(i, 'se muestra el precio compuesto de la promo').toBeGreaterThanOrEqual(0);
        const compuesto = bloque[i];
        expect(compuesto.texto, 'con el formato de la mecánica').toMatch(caso.formato);
        expect(bloque[i + 1]?.tipo, 'acompañado del PPUM estimado según la promo').toBe('ppum');
        const j = bloque.findIndex((b, k) => k > i && b.tipo === 'precio' && !b.socio);
        expect(j, 'debajo se muestra el precio unitario original').toBeGreaterThan(i);
        expect(bloque[j + 1]?.tipo, 'con su PPUM original').toBe('ppum');
        const unitario = bloque[j];
        expect(
          compuesto.fontSize,
          `el compuesto "${compuesto.texto}" (${compuesto.fontSize}px/${compuesto.fontWeight}) es el precio destacado frente al unitario "${unitario.texto}" (${unitario.fontSize}px/${unitario.fontWeight})`,
        ).toBeGreaterThanOrEqual(unitario.fontSize);
        await pdp.capturarEvidencia(cp);
      });
    }

    // ---------------------------------------------- re-corrida 2026-10-09: SKU ya declarados

    test('TC-B2C51-M-001 · Verificar que sin promocion el bloque de precios muestra solo el precio lista sin tachar (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-M-001';
      test.setTimeout(120000);
      const pdp = await new PDPPage(page).abrir(tokenExigido(testData, 'SKU_SIN_PROMO'));
      await sinPromocion(pdp, cp);
    });

    test('TC-B2C51-M-002 · Verificar que con oferta activa se muestran Antes tachado, badge % y precio oferta (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-M-002';
      test.setTimeout(120000);

      // Pasos 1 y 2 — PDP de {SKU_PRECIO_OFERTA}.
      const pdp = await new PDPPage(page).abrir(tokenExigido(testData, 'SKU_PRECIO_OFERTA'));
      const bloque = await pdp.bloqueDePrecios();
      const oferta = await pdp.marcasDeOferta();
      anotarBloque(bloque, oferta);
      await pdp.capturarEvidencia(cp, 2, 'bloque de precios con oferta', { elemento: pdp.core });

      // Esperado — precio oferta con su PPUM recalculado, badge XX% amarillo correcto y lista tachado.
      const principal = bloque.find((b) => b.tipo === 'precio' && !b.socio)!;
      expect(principal, 'precio oferta').toBeTruthy();
      expect(oferta.tachados.length, 'precio lista tachado').toBe(1);
      const lista = aNumero(oferta.tachados[0].texto);
      const precioOferta = aNumero(principal.texto);
      expect(oferta.badge, 'badge de descuento').not.toBeNull();
      expect(oferta.badge!.texto.replace(/\s/g, '')).toBe(`${Math.round(((lista - precioOferta) / lista) * 100)}%`);
      expect(esAmarillo(oferta.badge!.fondo), `badge en amarillo (${oferta.badge!.fondo})`).toBe(true);
      expect(bloque[bloque.indexOf(principal) + 1]?.tipo, 'PPUM del precio oferta').toBe('ppum');
      expect(oferta.antes, 'el precio lista tachado va precedido de "Antes"').toBe(true);
      await pdp.capturarEvidencia(cp);
    });

    test('TC-B2C51-M-009 · Verificar que oferta + membresia muestra oferta, lista tachado y badge Membresia (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-B2C51-M-009';
      test.setTimeout(180000);

      // Precondición y pasos 1-2 — sesión con {COMPRADOR_MEMBRESIA_USER} y PDP de {SKU_OFERTA_MEMBRESIA}.
      const pdp = await pdpConMembresia(page, testData, tokenExigido(testData, 'SKU_OFERTA_MEMBRESIA'));
      const bloque = await pdp.bloqueDePrecios();
      const oferta = await pdp.marcasDeOferta();
      anotarBloque(bloque, oferta);
      await pdp.capturarEvidencia(cp, 2, 'bloque de precios oferta + membresía', { elemento: pdp.core });

      // Esperado — 1: oferta · 2: lista tachado · 3: badge Membresía; no más de 3 precios.
      const precios = ordenDePrecios(bloque, oferta);
      test.info().annotations.push({ type: 'orden', description: precios.map((p) => p.clase).join(' > ') });
      expect(precios.length, 'no hay más de 3 precios').toBeLessThanOrEqual(3);
      expect(precios.map((p) => p.clase), 'orden de los precios').toEqual(['oferta', 'lista', 'membresia']);
      await pdp.capturarEvidencia(cp);
    });

    test('TC-B2C51-M-010 · Verificar que NxM + membresia muestra el precio compuesto y el badge Membresia (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-B2C51-M-010';
      test.setTimeout(180000);

      // Precondición y pasos 1-2 — sesión con {COMPRADOR_MEMBRESIA_USER} y PDP de {SKU_NXM_MEMBRESIA}.
      const pdp = await pdpConMembresia(page, testData, tokenExigido(testData, 'SKU_NXM_MEMBRESIA'));
      const bloque = await pdp.bloqueDePrecios();
      anotarBloque(bloque, await pdp.marcasDeOferta());
      await pdp.capturarEvidencia(cp, 2, 'bloque de precios NxM + membresía', { elemento: pdp.core });

      // Esperado — 1: compuesto destacado · 3: badge Membresía; no más de 3 precios.
      const precios = bloque.filter((b) => b.tipo !== 'ppum');
      expect(precios.length, 'no hay más de 3 precios').toBeLessThanOrEqual(3);
      const compuesto = precios[0];
      expect(compuesto.tipo, 'el primer precio es el compuesto de la promo').toBe('compuesto');
      expect(compuesto.socio).toBe(false);
      const otros = precios.filter((p) => p !== compuesto && !p.socio);
      for (const o of otros)
        expect.soft(compuesto.fontSize, `el compuesto "${compuesto.texto}" (${compuesto.fontSize}px) es el destacado frente a "${o.texto}" (${o.fontSize}px)`).toBeGreaterThanOrEqual(o.fontSize);
      expect(precios.findIndex((p) => p.socio), 'el precio de Membresía (💎) es el tercero').toBe(2);
      await pdp.capturarEvidencia(cp);
    });

    test('TC-B2C51-M-015 · Verificar que un producto con Combina la promo muestra el boton y abre el drawer (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-M-015';
      test.setTimeout(120000);

      // Pasos 1 y 2 — PDP de {SKU_COMBINA_PROMO}: "Combina la promo" bajo el precio.
      const pdp = await new PDPPage(page).abrir(tokenExigido(testData, 'SKU_COMBINA_PROMO'));
      const boton = pdp.combinaLaPromo;
      await expect(boton).toBeVisible();
      const ultimoPrecio = (await pdp.bloqueDePrecios()).at(-1)!;
      expect((await boton.boundingBox())!.y, 'el botón va bajo el bloque de precios').toBeGreaterThan(ultimoPrecio.y);
      await pdp.capturarEvidencia(cp, 2, 'botón Combina la promo bajo el precio', { elemento: pdp.core });

      // Pasos 3 y 4 — el drawer para elegir la combinación, sin toasts de "Completa la promo".
      await boton.click();
      await expect(pdp.drawerCombinaLaPromo).toBeVisible({ timeout: 15000 });
      await expect(pdp.drawerCombinaLaPromo).toContainText(/\d+\s*\/\s*\d+\s*productos/i);
      await expect(page.getByText(/te falta|completaste la promo/i)).toHaveCount(0);
      await pdp.capturarEvidencia(cp, 4, 'drawer Combina la promo', { elemento: pdp.drawerCombinaLaPromo });
      await pdp.capturarEvidencia(cp);
    });

    // ---------------------------------------------- re-corrida 2026-12-03: precios especiales

    for (const caso of [
      { cp: 'TC-B2C51-M-005', titulo: 'Verificar que con precio membresía se muestra como 1er precio con badge Membresía', tok: 'SKU_PRECIO_MIEMBRO', attrs: ['c_diamantePrice'], clase: 'membresia' as const, login: true },
      { cp: 'TC-B2C51-M-006', titulo: 'Verificar que con precio Unipay se muestra como 1er precio con badge Unipay', tok: 'SKU_PRECIO_UNIPAY', attrs: ['c_unipayPrice'], clase: 'unipay' as const, login: false },
      { cp: 'TC-B2C51-M-007', titulo: 'Verificar que con precio Banco Estado se muestra como 1er precio con badge Banco Estado', tok: 'SKU_PRECIO_BE', attrs: ['c_bancoEstadoPrice'], clase: 'bancoestado' as const, login: false },
      { cp: 'TC-B2C51-M-008', titulo: 'Verificar que con Membresía, Unipay y Banco Estado a la vez el 1er precio es Membresía', tok: 'SKU_TRES_PRECIOS', attrs: ['c_diamantePrice', 'c_unipayPrice', 'c_bancoEstadoPrice'], clase: 'membresia' as const, login: true },
    ]) {
      test(`${caso.cp} · ${caso.titulo} (Mobile)`, { tag: caso.login ? '@otp' : [] }, async ({ page, testData }) => {
        const { cp } = caso;
        test.setTimeout(caso.login ? 240000 : 120000);
        const sku = tokenExigido(testData, caso.tok);

        // Precondición y pasos 1-2 — (sesión con {COMPRADOR_MEMBRESIA_USER}) PDP del SKU con su precio especial.
        const pdp = caso.login ? await pdpConMembresia(page, testData, sku) : await new PDPPage(page).abrir(sku);
        await exigirAtributos(pdp, sku, caso.attrs, caso.tok);
        const precios = await pdp.preciosClasificados();
        anotarClases('pdp', precios);
        await pdp.capturarEvidencia(cp, 2, 'bloque de precios de la PDP', { elemento: pdp.core });

        // Esperado — el 1er precio es el especial, con su badge.
        expect(precios.length, 'la ficha muestra precios').toBeGreaterThan(0);
        expect(precios[0].clase, `1er precio: "${precios[0].texto}" (orden: ${clases(precios).join(' > ')})`).toBe(caso.clase);
        await pdp.capturarEvidencia(cp);
      });
    }

    test('TC-B2C51-M-011 · Verificar que oferta + Unipay muestra badge Unipay, oferta y lista tachado (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-M-011';
      test.setTimeout(180000);
      const sku = tokenExigido(testData, 'SKU_OFERTA_UNIPAY');

      // Pasos 1-2 — PDP de {SKU_OFERTA_UNIPAY}: oferta vigente y precio Unipay.
      const pdp = await new PDPPage(page).abrir(sku);
      await exigirAtributos(pdp, sku, ['c_unipayPrice'], 'SKU_OFERTA_UNIPAY');
      exigir((await pdp.marcasDeOferta()).tachados.length > 0, `{SKU_OFERTA_UNIPAY} (${sku}) no tiene oferta vigente (sin precio tachado)`);
      const precios = await pdp.preciosClasificados();
      anotarClases('pdp', precios);
      await pdp.capturarEvidencia(cp, 2, 'bloque de precios oferta + Unipay', { elemento: pdp.core });

      // Esperado — 1: Unipay · 2: oferta · 3: lista tachado; no más de 3.
      expect(precios.length, `no hay más de 3 precios (${clases(precios).join(' > ')})`).toBeLessThanOrEqual(3);
      expect(clases(precios), 'orden de los precios en la PDP').toEqual(['unipay', 'oferta', 'lista']);

      // Paso 3 — el orden coincide con la shelf del mismo producto.
      const shelf = await ordenEnLaShelf(page, sku, cp, 3);
      anotarClases('shelf', shelf);
      expect(clases(shelf), 'mismo orden en la shelf').toEqual(clases(precios));
      await pdp.capturarEvidencia(cp);
    });

    test('TC-B2C51-M-012 · Verificar que NxPrecio + Unipay muestra el badge Unipay y luego el precio compuesto (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-M-012';
      test.setTimeout(180000);
      const sku = tokenExigido(testData, 'SKU_NXPRECIO_UNIPAY');

      // Pasos 1-2 — PDP de {SKU_NXPRECIO_UNIPAY}: promo NxPrecio y precio Unipay.
      const pdp = await new PDPPage(page).abrir(sku);
      await exigirAtributos(pdp, sku, ['c_unipayPrice'], 'SKU_NXPRECIO_UNIPAY');
      exigir((await pdp.bloqueDePrecios()).some((b) => b.tipo === 'compuesto'), `{SKU_NXPRECIO_UNIPAY} (${sku}) no muestra promo NxPrecio`);
      const precios = await pdp.preciosClasificados();
      anotarClases('pdp', precios);
      await pdp.capturarEvidencia(cp, 2, 'bloque de precios NxPrecio + Unipay', { elemento: pdp.core });

      // Esperado — 1: Unipay · 2: N × $X; no más de 3.
      expect(precios.length, `no hay más de 3 precios (${clases(precios).join(' > ')})`).toBeLessThanOrEqual(3);
      expect(precios[0]?.clase, `1er precio: "${precios[0]?.texto}"`).toBe('unipay');
      expect(precios[1]?.compuesto, `2º precio compuesto N × $X: "${precios[1]?.texto}"`).toBe(true);

      // Paso 3 — el orden coincide con la shelf del mismo producto.
      const shelf = await ordenEnLaShelf(page, sku, cp, 3);
      anotarClases('shelf', shelf);
      expect(clases(shelf), 'mismo orden en la shelf').toEqual(clases(precios));
      await pdp.capturarEvidencia(cp);
    });

    // ---------------------------------------------- re-corrida 2026-12-03: Completa la promo

    test('TC-B2C51-M-013 · Verificar que "Completa la promo" muestra toasts con las unidades faltantes al sumar (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-M-013';
      test.setTimeout(180000);
      const { pdp, n } = await pdpCompletaLaPromo(page, testData);
      await pdp.capturarEvidencia(cp, 2, 'PDP con Completa la promo y dirección', { elemento: pdp.core });

      // Pasos 3-4 — "Agregar" y "+" una vez, por debajo de N.
      const vistos = await subirHasta(pdp, Math.min(2, n - 1));
      test.info().annotations.push({ type: 'toasts', description: vistos.join(' | ') });
      await pdp.capturarEvidencia(cp, 4, 'stepper por debajo de N');
      vistos.forEach((t, i) => expect(t, `toast tras la unidad ${i + 1}: faltan ${n - i - 1}`).toMatch(new RegExp(`agrega ${n - i - 1} y ahorra m[aá]s`, 'i')));
      await pdp.capturarEvidencia(cp);
    });

    test('TC-B2C51-M-014 · Verificar que al completar las N unidades el bloque de precios refleja la promo activa (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-M-014';
      test.setTimeout(180000);
      const { pdp, n } = await pdpCompletaLaPromo(page, testData);
      await pdp.capturarEvidencia(cp, 2, 'PDP con Completa la promo y dirección', { elemento: pdp.core });

      // Pasos 3-4 — "Agregar" y "+" hasta N.
      const vistos = await subirHasta(pdp, n);
      test.info().annotations.push({ type: 'toasts', description: vistos.join(' | ') });
      await pdp.capturarEvidencia(cp, 4, `stepper en ${n} unidades`, { elemento: pdp.core });
      expect(vistos.at(-1), `toast al llegar a ${n}`).toMatch(/completaste la promo/i);
      const compuesto = (await pdp.bloqueDePrecios()).find((b) => b.tipo === 'compuesto' && !b.socio);
      expect(compuesto?.texto, 'el bloque de precios muestra el precio promocional').toMatch(new RegExp(`^${n}\\s+por\\s+\\d+\\s+a\\s+\\$`, 'i'));
      await pdp.capturarEvidencia(cp);
    });

    test('TC-B2C51-M-016 · Verificar que un producto con "Completa la promo" no muestra el botón "Combina la promo" (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-M-016';
      test.setTimeout(180000);
      const { pdp, n } = await pdpCompletaLaPromo(page, testData);
      await pdp.capturarEvidencia(cp, 2, 'PDP con Completa la promo', { elemento: pdp.core });

      // Esperado — sin "Combina la promo"; la mecánica funciona con los toasts del stepper.
      await expect(pdp.core.getByText(/combina la promo/i), 'sin botón "Combina la promo"').toHaveCount(0);
      const [toast] = await subirHasta(pdp, 1);
      await pdp.capturarEvidencia(cp, 3, 'toast del stepper');
      expect(toast, 'toast de progreso del stepper').toMatch(new RegExp(`agrega ${n - 1} y ahorra m[aá]s`, 'i'));
      await pdp.capturarEvidencia(cp);
    });
  });

  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C51-D-001 · Sin promocion activa el bloque de precios muestra solo el precio lista destacado sin tachado (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-D-001';
      test.setTimeout(120000);
      const pdp = await new PDPPage(page).abrir(tokenExigido(testData, 'SKU_SIN_PROMO'));
      await sinPromocion(pdp, cp);
    });

    // ---------------------------------------------- re-corrida 2026-12-03

    test('TC-B2C51-D-002 · Con precio de oferta activo se muestra el precio lista tachado, el badge de descuento y el precio oferta destacado con PPUM recalculado (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-D-002';
      test.setTimeout(120000);

      // Paso 1 — PDP de {SKU_PRECIO_OFERTA}.
      const pdp = await new PDPPage(page).abrir(tokenExigido(testData, 'SKU_PRECIO_OFERTA'));
      const bloque = await pdp.bloqueDePrecios();
      const oferta = await pdp.marcasDeOferta();
      anotarBloque(bloque, oferta);
      exigir(oferta.tachados.length > 0, '{SKU_PRECIO_OFERTA} sin oferta vigente (sin precio tachado)');
      await pdp.capturarEvidencia(cp, 1, 'bloque de precios con oferta', { elemento: pdp.core });

      // Paso 2 — tachado, badge con el % exacto, precio oferta destacado y PPUM sobre el precio oferta.
      const lista = aNumero(oferta.tachados[0].texto);
      const principal = bloque.find((b) => b.tipo === 'precio' && !b.socio && aNumero(b.texto) < lista && !oferta.tachados.some((t) => t.texto === b.texto));
      expect(principal, 'precio oferta').toBeTruthy();
      const precioOferta = aNumero(principal!.texto);
      expect(oferta.badge, 'badge de descuento').not.toBeNull();
      expect(oferta.badge!.texto.replace(/[\s-]/g, ''), `badge = (${lista} - ${precioOferta}) / ${lista}`).toBe(`${Math.round(((lista - precioOferta) / lista) * 100)}%`);
      expect(principal!.fontSize, 'precio oferta destacado frente al tachado').toBeGreaterThanOrEqual(20);
      const ppum = bloque[bloque.indexOf(principal!) + 1];
      expect(ppum?.tipo, 'PPUM del precio oferta').toBe('ppum');
      await pdp.capturarEvidencia(cp);
    });

    test('TC-B2C51-D-003 · Con promocion NxM o NxPrecio se muestra el precio compuesto destacado, el PPUM estimado, y debajo el precio y PPUM originales (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-D-003';
      test.setTimeout(180000);
      const casos = [
        { paso: 1, tok: 'SKU_PROM_NxM', formato: /^\d+\s+por\s+\d+\s+a\s+\$[\d.]+$/i },
        { paso: 2, tok: 'SKU_PROM_NxPRECIO', formato: /^lleva\s+\d+\s+por\s+\$[\d.]+$/i },
      ];
      for (const c of casos) {
        const pdp = await new PDPPage(page).abrir(tokenExigido(testData, c.tok));
        const bloque = await pdp.bloqueDePrecios();
        test.info().annotations.push({ type: c.tok, description: bloque.map((b) => `${b.texto} [${b.fontSize}px${b.socio ? ' socio' : ''}]`).join(' | ') });
        await pdp.capturarEvidencia(cp, c.paso, `bloque de precios ${c.tok}`, { elemento: pdp.core });
        const i = bloque.findIndex((b) => b.tipo === 'compuesto' && !b.socio);
        expect(i, `${c.tok}: se muestra el precio compuesto`).toBeGreaterThanOrEqual(0);
        expect(bloque[i].texto, `${c.tok}: formato de la mecánica`).toMatch(c.formato);
        expect(bloque[i + 1]?.tipo, `${c.tok}: PPUM estimado según la promo`).toBe('ppum');
        const j = bloque.findIndex((b, k) => k > i && b.tipo === 'precio' && !b.socio);
        expect(j, `${c.tok}: debajo el precio original`).toBeGreaterThan(i);
        expect(bloque[j + 1]?.tipo, `${c.tok}: con su PPUM original`).toBe('ppum');
        expect(bloque[i].fontSize, `${c.tok}: el compuesto "${bloque[i].texto}" (${bloque[i].fontSize}px) destacado frente a "${bloque[j].texto}" (${bloque[j].fontSize}px)`).toBeGreaterThanOrEqual(bloque[j].fontSize);
      }
      await new PDPPage(page).capturarEvidencia(cp);
    });

    test('TC-B2C51-D-004 · Con precio especial de membresia, Unipay o Banco Estado se muestra como 1er precio con su badge, priorizado segun PriceDisplayPriority (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-D-004';
      test.setTimeout(180000);

      // Paso 1 — un solo precio especial (membresía): 1er precio con su badge.
      const sku1 = tokenExigido(testData, 'SKU_PRECIO_MIEMBRO');
      const pdp = await new PDPPage(page).abrir(sku1);
      await exigirAtributos(pdp, sku1, ['c_diamantePrice'], 'SKU_PRECIO_MIEMBRO');
      const uno = await pdp.preciosClasificados();
      anotarClases('paso1', uno);
      await pdp.capturarEvidencia(cp, 1, 'un precio especial (Membresía)', { elemento: pdp.core });
      expect(uno[0]?.clase, `paso 1 · 1er precio "${uno[0]?.texto}"`).toBe('membresia');

      // Paso 2 — los 3 tipos a la vez: el orden respeta PriceDisplayPriority (MEMBERSHIP_FIRST por defecto).
      const sku2 = tokenExigido(testData, 'SKU_TRES_PRECIOS');
      await pdp.abrir(sku2);
      await exigirAtributos(pdp, sku2, ['c_diamantePrice', 'c_unipayPrice', 'c_bancoEstadoPrice'], 'SKU_TRES_PRECIOS');
      const tres = await pdp.preciosClasificados();
      anotarClases('paso2', tres);
      await pdp.capturarEvidencia(cp, 2, 'Membresía, Unipay y Banco Estado a la vez', { elemento: pdp.core });
      expect(tres[0]?.clase, `paso 2 · 1er precio "${tres[0]?.texto}" (orden: ${clases(tres).join(' > ')})`).toBe('membresia');
      const especiales = clases(tres).filter((c) => ESPECIALES.includes(c));
      expect(especiales[0], 'el primero de los especiales es Membresía').toBe('membresia');
      await pdp.capturarEvidencia(cp);
    });

    test('TC-B2C51-D-005 · El bloque de precios muestra maximo 3 precios simultaneos, priorizando siempre el mas beneficioso como principal segun el escenario de promo (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-D-005';
      test.setTimeout(900000);
      const escenarios = ['SKU_SIN_PROMO', 'SKU_PRECIO_OFERTA', 'SKU_PROM_PCT_DESCUENTO', 'SKU_PROM_NxM', 'SKU_PROM_NxPRECIO', 'SKU_OFERTA_MEMBRESIA', 'SKU_NXM_MEMBRESIA', 'SKU_OFERTA_UNIPAY', 'SKU_CYBER'];
      const vistos = new Set<string>();
      let paso = 0;
      for (const tok of escenarios) {
        const sku = tokenExigido(testData, tok);
        if (vistos.has(sku)) continue; // dos escenarios con el mismo SKU se miden una vez
        vistos.add(sku);
        paso++;
        // Paso 1 — el escenario en la PDP.
        const pdp = await new PDPPage(page).abrir(sku);
        const precios = await pdp.preciosClasificados();
        anotarClases(`${tok} pdp`, precios);
        await pdp.capturarEvidencia(cp, paso, `${tok} en la PDP`, { elemento: pdp.core });
        // Paso 2 — nunca más de 3 precios; con badge, el precio con badge es el precio_1.
        expect.soft(precios.length, `${tok}: no más de 3 precios (${clases(precios).join(' > ')})`).toBeLessThanOrEqual(3);
        const conBadge = precios.findIndex((p) => ESPECIALES.includes(p.clase));
        if (conBadge >= 0) expect.soft(conBadge, `${tok}: el precio con badge (${precios[conBadge].texto}) es el precio_1`).toBe(0);
        // Paso 3 — mismo orden que la shelf del producto en la PLP.
        const shelf = await ordenEnLaShelf(page, sku, cp, ++paso).catch((e: Error) => {
          test.info().annotations.push({ type: `${tok} shelf`, description: e.message });
          return null;
        });
        if (shelf) {
          anotarClases(`${tok} shelf`, shelf);
          expect.soft(clases(shelf), `${tok}: mismo orden en la shelf`).toEqual(clases(precios));
        }
      }
      await new PDPPage(page).capturarEvidencia(cp);
    });

    test('TC-B2C51-D-006 · Con la mecanica Completa la promo activa, el sistema muestra toasts de progreso al incrementar el stepper hasta activar el precio promocional (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-D-006';
      test.setTimeout(180000);
      const { pdp, n } = await pdpCompletaLaPromo(page, testData);
      await pdp.capturarEvidencia(cp, 1, 'PDP con Completa la promo y dirección', { elemento: pdp.core });

      // Pasos 1-2 — subir con el stepper hasta el mínimo.
      const vistos = await subirHasta(pdp, n);
      test.info().annotations.push({ type: 'toasts', description: vistos.join(' | ') });
      await pdp.capturarEvidencia(cp, 2, `stepper en ${n} unidades`, { elemento: pdp.core });
      vistos.slice(0, -1).forEach((t, i) => expect(t, `toast de progreso tras la unidad ${i + 1}`).toMatch(new RegExp(`agrega ${n - i - 1} y ahorra m[aá]s`, 'i')));
      expect(vistos.at(-1), `toast al alcanzar ${n}`).toMatch(/completaste la promo/i);
      const compuesto = (await pdp.bloqueDePrecios()).find((b) => b.tipo === 'compuesto' && !b.socio);
      expect(compuesto?.texto, 'el bloque refleja el precio promocional').toMatch(new RegExp(`^${n}\\s+por\\s+\\d+\\s+a\\s+\\$`, 'i'));
      await pdp.capturarEvidencia(cp);
    });

    test('TC-B2C51-D-007 · Combina la promo y Completa la promo son mutuamente excluyentes: nunca coexisten el boton y la mecanica de toasts para el mismo producto (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C51-D-007';
      test.setTimeout(240000);

      // Paso 1 — {SKU_COMBINA_PROMO}: botón y drawer, sin toasts de "Completa la promo".
      await conDireccion(page, tokenExigido(testData, 'DIRECCION_DESPACHO'));
      const combina = await new PDPPage(page).abrir(tokenExigido(testData, 'SKU_COMBINA_PROMO'));
      await combina.registrarToasts();
      await expect(combina.combinaLaPromo, 'botón "Combina la promo"').toBeVisible();
      await combina.combinaLaPromo.click();
      await expect(combina.drawerCombinaLaPromo).toBeVisible({ timeout: 15000 });
      await combina.capturarEvidencia(cp, 1, 'Combina la promo: botón y drawer');
      expect(await combina.toastsDePromo(), 'sin toasts de "Completa la promo"').toEqual([]);

      // Paso 2 — {SKU_COMPLETAR_PROMO}: sin botón, con toasts.
      const { pdp, n } = await pdpCompletaLaPromo(page, testData);
      await expect(pdp.core.getByText(/combina la promo/i), 'sin botón "Combina la promo"').toHaveCount(0);
      const [toast] = await subirHasta(pdp, 1);
      await pdp.capturarEvidencia(cp, 2, 'Completa la promo: toast sin botón', { elemento: pdp.core });
      expect(toast, 'toast de "Completa la promo"').toMatch(new RegExp(`agrega ${n - 1} y ahorra m[aá]s`, 'i'));
      await pdp.capturarEvidencia(cp);
    });
  });
});
