import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { PDPPage } from './pages/PDPPage';
import { DESKTOP_1280, MOBILE } from './support/viewports';
import { HomePage } from './pages/HomePage';
import { BuscadorModal, FormFactor } from './pages/BuscadorModal';
import { ShelfSimplificada, ShelfSimplificadaItem } from './pages/ShelfSimplificada';
import { ListadoProductos } from './pages/ListadoProductos';
import { ShelfProducto } from './pages/ShelfProducto';
import { CombinaLaPromoModal } from './pages/CombinaLaPromoModal';
import { conEstado } from './support/estadoCompartido';
import { loginConOtp } from './support/loginOtp';
import { exigir, exigirVisible } from './support/precondicion';
import { BloqueDePreciosShelf } from './pages/BloqueDePreciosShelf';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { HeaderFull } from './pages/HeaderFull';

/**
 * B2C-64 — Shelf simplificada (modal de buscador y modales de promoción).
 *
 * De los 34 TC de la planilla **solo dos llegaron a ejecutarse**: TC-64-D-001 y TC-64-M-001, los
 * que verifican la estructura de la shelf con un producto cualquiera de los resultados. Los otros
 * 32 quedaron `Bloqueado` antes de generar su `test()`, y por un motivo que se repite fila a fila:
 *
 * - **12 se corren con sesión iniciada** (D-012…D-017 y M-012…M-017) y su columna `Test data` no
 *   declara ninguna cuenta.
 * - **19 necesitan un producto con un atributo comercial concreto** —cucarda, varias imágenes,
 *   promo NxM, promo NxPrecio, sin stock, con PPUM, con "Combina la promo" o con "Completa la
 *   promo"— y su fila declara únicamente `{BASE_URL}`. El Excel de data tiene tokens que suenan
 *   al caso (`{SKU_PROM_NxM}`, `{SKU_SIN_STOCK}`, `{SKU_PESABLE}`…), pero elegirlos por parecido
 *   de nombre haría que el veredicto hablara del producto que yo elegí y no del componente.
 * - **D-004 sí declara `{SKU_PATROCINADO}`**, y aun así quedó bloqueado: ese SKU no muestra el tag
 *   "Patrocinado" en ninguna superficie del ambiente —ni en la shelf del SRP ni en su PDP—, de
 *   modo que la precondición "producto con tag Patrocinado activo" no se cumple. Ahí el problema
 *   es la data del ambiente, no el componente, y por eso no es un rechazo.
 *
 * Lo que la exploración fijó sobre la shelf simplificada (ver
 * `.qa/knowledge/shelf-simplificada.json`):
 *
 * - **Es la misma tarjeta de [[shelf-producto]] sin los dos accionables de la completa**: no trae
 *   "Combina la promo" ni "Ver similares". El ancla sigue siendo el botón de favoritos.
 * - **El orden vertical de sus slots** es imagen (con favoritos encima) → precios → marca+nombre →
 *   label de formato → "Agregar", y es el mismo en los dos form-factors.
 * - En **Mobile** la shelf vive dentro del overlay a pantalla completa del buscador, no dentro del
 *   `header`, así que el contenedor se resuelve por form-factor igual que en [[buscador-modal]].
 */

/**
 * El término con el que se abre el modal de resultados.
 *
 * **Ninguna fila de esta planilla declara un término de búsqueda.** Para los dos casos que sí
 * corren eso no cambia el veredicto: lo que verifican es la estructura de la shelf, que es la
 * misma para cualquier producto con resultados, y se asierta sobre el primero que devuelve la
 * búsqueda, sin elegirlo. Para los demás casos —los que piden un producto con cucarda, sin stock
 * o con una promo concreta— el término sí discriminaría, y por eso esos quedaron `Bloqueado` en
 * vez de resolverse aquí con una elección.
 */
const TERMINO = 'leche';

async function abrirResultados(page: Page, ff: FormFactor): Promise<{ home: HomePage; shelf: ShelfSimplificada }> {
  const home = new HomePage(page);
  await home.goto();

  const buscador = new BuscadorModal(page, ff);
  await buscador.abrir();
  await buscador.escribir(TERMINO);
  await expect(buscador.tituloResultados, 'el modal muestra los resultados').toHaveText(
    /resultados? para/i,
    { timeout: 30000 },
  );

  return { home, shelf: new ShelfSimplificada(page, buscador) };
}

/** Sesión de {COMPRADOR_USER} para los casos logueados: un OTP por corrida, compartido. */
const sesionComprador = conEstado('comprador', async (page, data) => {
  const correo = token(data, 'COMPRADOR_USER');
  if (!correo) throw new Error('Falta {COMPRADOR_USER} en el Excel de data: los TC lo declaran');
  await page.goto('/');
  await loginConOtp(page, correo);
});

/** Sesión de {COMPRADOR_MEMBRESIA_USER} (D/M-022 y 025): otra clave, otro OTP. */
const sesionMembresia = conEstado('membresia', async (page, data) => {
  const correo = token(data, 'COMPRADOR_MEMBRESIA_USER');
  if (!correo) throw new Error('Falta {COMPRADOR_MEMBRESIA_USER} en el Excel de data: los TC lo declaran');
  await page.goto('/');
  await loginConOtp(page, correo);
});

test.describe('B2C-64 — Shelf simplificada', () => {
  test.describe('Desktop 1280x900', () => {
    test.use(DESKTOP_1280);

    test('TC-64-D-001 · Estructura y orden de slots de la shelf simplificada en el modal de buscador (Desktop)', async ({
      page,
    }) => {
      const cp = 'TC-64-D-001';
      test.setTimeout(180000);

      const { home, shelf } = await abrirResultados(page, 'desktop');
      await home.capturarEvidencia(cp, 2, 'resultados del buscador con shelves simplificadas');

      const primera = shelf.enIndice(0);
      await expect(primera.root, 'hay al menos una shelf en los resultados').toBeVisible();
      await home.capturarEvidencia(cp, 3, 'shelf simplificada del primer resultado', {
        elemento: primera.root,
      });

      // Paso 4 — los slots, en el orden que define el caso.
      const slots = await primera.slots();
      expect(slots.imagen, 'la shelf muestra la imagen del producto').not.toBeNull();
      expect(slots.favoritos, 'la shelf muestra el botón de favoritos').not.toBeNull();
      expect(slots.precio, 'la shelf muestra el bloque de precios').not.toBeNull();
      expect(slots.nombre, 'la shelf muestra la marca y el nombre').not.toBeNull();
      expect(slots.agregar, 'la shelf muestra el botón Agregar').not.toBeNull();

      expect(slots.precio!, 'los precios van debajo de la imagen').toBeGreaterThan(slots.imagen!);
      expect(slots.nombre!, 'la marca y el nombre van debajo de los precios').toBeGreaterThan(
        slots.precio!,
      );
      expect(slots.agregar!, 'el botón Agregar cierra la shelf').toBeGreaterThan(slots.nombre!);
      expect(
        slots.favoritos!,
        'el botón de favoritos va sobre la imagen, no al pie de la shelf',
      ).toBeLessThan(slots.precio!);

      // Los dos accionables que la shelf simplificada no debe traer.
      expect(await primera.tieneCombinaLaPromo(), 'la shelf no muestra "Combina la promo"').toBe(
        false,
      );
      expect(await primera.tieneVerSimilares(), 'la shelf no muestra "Ver similares"').toBe(false);

      await expect(primera.agregar, 'el botón "Agregar" está visible').toBeVisible();
      await expect(primera.agregar, 'el botón "Agregar" está habilitado').toBeEnabled();

      // eslint-disable-next-line no-console
      console.log(`[${cp}] shelf verificada: ${await primera.texto()}`);
      await home.capturarEvidencia(cp);
    });

    test('TC-64-D-002 · Label/cucarda informativa en la esquina superior izquierda de la imagen (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-64-D-002';
      test.setTimeout(180000);
      const sku = token(testData, 'SKU_MULTI_IMAGEN');
      if (!sku) throw new Error('Falta {SKU_MULTI_IMAGEN} en el Excel de data: el TC lo declara');

      // La fila no declara término: se busca por el nombre del producto declarado (de su PDP).
      const pdp = await new PDPPage(page).abrir(sku);
      const nombre = (await pdp.nombreDelProducto.innerText()).trim();
      const termino = nombre.split(' ').slice(0, 3).join(' ');

      // Pasos 1 y 2 — modal de buscador con el término y la shelf del producto.
      const home = new HomePage(page);
      await home.goto();
      const buscador = new BuscadorModal(page, 'desktop');
      await buscador.abrir();
      await buscador.escribir(termino);
      const item = new ShelfSimplificada(page, buscador).porSku(sku);
      await expect(item.root, `la shelf de ${nombre} aparece en los resultados de "${termino}"`).toBeVisible({ timeout: 30000 });
      await page.waitForTimeout(1500);
      await home.capturarEvidencia(cp, 2, `shelf simplificada de ${termino}`, { elemento: item.root });

      // Pasos 3 y 4 — presencia, posición y estilo de la cucarda.
      const m = await item.cucarda('Cyber');
      test.info().annotations.push({ type: 'cucarda', description: JSON.stringify({ termino, ...m }) });
      expect(m.cucarda, 'la cucarda "Cyber" se muestra sobre la imagen').not.toBeNull();
      const c = m.cucarda!;
      expect(c.x - m.imagen.x, 'en el borde izquierdo de la imagen').toBeLessThan(m.imagen.w / 4);
      expect(c.y - m.imagen.y, 'en el borde superior de la imagen').toBeLessThan(m.imagen.h / 4);
      expect(c.x + c.w, 'no obstruye el botón Favoritos (esquina superior derecha)').toBeLessThanOrEqual(m.favoritos.x);
      expect(m.colorTexto, 'el texto lleva el color configurado para la cucarda (#000000)').toBe('rgb(0, 0, 0)');
      await home.capturarEvidencia(cp);
    });

    test('TC-64-D-003 · Galería de imágenes en la shelf simplificada: imagen principal y navegación hasta 5 imágenes (Desktop)', async ({
      page,
      testData,
    }) => {
      const cp = 'TC-64-D-003';
      test.setTimeout(180000);
      const termino = token(testData, 'SEARCH_MULTI_IMAGEN');
      if (!termino) throw new Error('Falta {SEARCH_MULTI_IMAGEN} en el Excel de data: el TC lo declara');

      // Paso 1 — modal de buscador con el término que devuelve el producto de varias imágenes.
      const home = new HomePage(page);
      await home.goto();
      const buscador = new BuscadorModal(page, 'desktop');
      await buscador.abrir();
      await buscador.escribir(termino);
      const shelves = new ShelfSimplificada(page, buscador);
      await expect(shelves.todas.first(), `el modal devuelve productos para "${termino}"`).toBeVisible({ timeout: 30000 });
      await page.waitForTimeout(2000);

      // Paso 2 — la shelf simplificada del primer resultado.
      const item = shelves.enIndice(0);
      await home.capturarEvidencia(cp, 2, `shelf simplificada de ${termino}`, { elemento: item.root });

      // Paso 3 — imagen principal visible.
      await expect(item.imagen.first(), 'la shelf muestra la imagen principal del producto').toBeVisible();
      const principal = (await item.imagen.first().getAttribute('src')) ?? '';

      // Paso 5 — como máximo 5 imágenes en la galería.
      const cantidad = await item.imagen.count();
      expect(cantidad, 'la shelf muestra como máximo 5 imágenes').toBeLessThanOrEqual(5);

      // Paso 4 — navegar entre imágenes: indicadores (dots/flechas) o rotación al pasar el mouse.
      const indicadores = await item.root
        .locator('[role="tab"], [class*="dot" i], [class*="indicator" i], button[aria-label*="siguiente" i], button[aria-label*="anterior" i]')
        .count();
      await item.imagen.first().hover();
      await page.waitForTimeout(3000);
      const tras = (await item.imagen.first().getAttribute('src')) ?? '';
      test.info().annotations.push({ type: 'galeria', description: JSON.stringify({ termino, cantidad, indicadores, rota: principal !== tras }) });
      await home.capturarEvidencia(cp, 4, 'shelf tras pasar el mouse sobre la imagen', { elemento: item.root });
      expect(
        indicadores > 0 || principal !== tras || cantidad > 1,
        `se pueden navegar las imágenes adicionales: el producto tiene 8 imágenes en su PDP y la shelf muestra ${cantidad} imagen(es), ${indicadores} indicador(es) y la imagen no cambia al pasar el mouse`,
      ).toBe(true);
      await home.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-64-M-001 · Estructura y orden de slots de la shelf simplificada en el modal de buscador (Mobile)', async ({
      page,
    }) => {
      const cp = 'TC-64-M-001';
      test.setTimeout(180000);

      const { home, shelf } = await abrirResultados(page, 'mobile');
      await home.capturarEvidencia(cp, 2, 'resultados del buscador con shelves simplificadas');

      const primera = shelf.enIndice(0);
      await expect(primera.root, 'hay al menos una shelf en los resultados').toBeVisible();
      await home.capturarEvidencia(cp, 3, 'shelf simplificada del primer resultado', {
        elemento: primera.root,
      });

      const slots = await primera.slots();
      expect(slots.imagen, 'la shelf muestra la imagen del producto').not.toBeNull();
      expect(slots.favoritos, 'la shelf muestra el botón de favoritos').not.toBeNull();
      expect(slots.precio, 'la shelf muestra el bloque de precios').not.toBeNull();
      expect(slots.nombre, 'la shelf muestra la marca y el nombre').not.toBeNull();
      expect(slots.agregar, 'la shelf muestra el botón Agregar').not.toBeNull();

      expect(slots.precio!, 'los precios van debajo de la imagen').toBeGreaterThan(slots.imagen!);
      expect(slots.nombre!, 'la marca y el nombre van debajo de los precios').toBeGreaterThan(
        slots.precio!,
      );
      expect(slots.agregar!, 'el botón Agregar cierra la shelf').toBeGreaterThan(slots.nombre!);
      expect(
        slots.favoritos!,
        'el botón de favoritos va sobre la imagen, no al pie de la shelf',
      ).toBeLessThan(slots.precio!);

      expect(await primera.tieneCombinaLaPromo(), 'la shelf no muestra "Combina la promo"').toBe(
        false,
      );
      expect(await primera.tieneVerSimilares(), 'la shelf no muestra "Ver similares"').toBe(false);

      await expect(primera.agregar, 'el botón "Agregar" está visible').toBeVisible();
      await expect(primera.agregar, 'el botón "Agregar" está habilitado').toBeEnabled();

      // eslint-disable-next-line no-console
      console.log(`[${cp}] shelf verificada: ${await primera.texto()}`);
      await home.capturarEvidencia(cp);
    });
  });

  // ============================================================ Re-ejecución 2026-11-18
  // Las filas que estaban Bloqueado por data no declarada ahora la declaran (plan de data
  // aprobado): cada caso usa SOLO el token de su fila. D/M-006 y D/M-014 ("Completa la promo")
  // siguen sin test(): el sitio no ofrece ese modal.
  for (const [vp, ff, sufijo] of [
    [DESKTOP_1280, 'desktop', 'Desktop'],
    [MOBILE, 'mobile', 'Mobile'],
  ] as const) {
    const L = ff === 'desktop' ? 'D' : 'M';
    test.describe(`${sufijo} — invitado (re-ejecución)`, () => {
      test.use(vp);

      test(`TC-64-${L}-004 · Tag Patrocinado solo en productos con la etiqueta activa (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-004`;
        test.setTimeout(180000);
        const termino = req(testData, 'SEARCH_PATROCINADO');
        const sku = req(testData, 'SKU_PATROCINADO');
        const { home, shelves } = await buscar(page, ff, termino);
        await expect(shelves.todas.first(), `el modal devuelve productos para "${termino}"`).toBeVisible({ timeout: 30000 });
        await home.capturarEvidencia(cp, 1, `resultados de "${termino}"`);

        // Pasos 2 y 3 — la shelf del producto patrocinado muestra el tag, bajo el nombre.
        const patro = completa(page, shelves.porSku(sku));
        await expect(patro.root, `la shelf de ${sku} aparece en los resultados`).toBeVisible({ timeout: 30000 });
        await expect(patro.root.getByText(/^patrocinado$/i), 'el tag "Patrocinado" se ve en la shelf del producto patrocinado').toBeVisible();
        const yTag = await y(patro.root.getByText(/^patrocinado$/i));
        const yNombre = await yNombreDe(patro.root);
        expect(yTag, 'el tag va bajo el nombre (zona del label de formato)').toBeGreaterThan(yNombre);
        await home.capturarEvidencia(cp, 3, 'shelf del producto patrocinado', { elemento: patro.root });

        // Pasos 4 y 5 — una shelf orgánica (otro producto de los mismos resultados) sin el tag.
        const total = await shelves.cantidad();
        let organica = null;
        for (let i = 0; i < total; i++) {
          const s = completa(page, shelves.enIndice(i));
          if (!(await s.root.locator(`a[href*="${sku}"], img[src*="${sku}"]`).count())) { organica = s; break; }
        }
        exigir(!!organica, `"${termino}" no devuelve ningún producto además de ${sku} para comparar`);
        await expect(organica!.root.getByText(/^patrocinado$/i), 'la shelf orgánica no muestra "Patrocinado"').toHaveCount(0);
        await home.capturarEvidencia(cp, 5, 'shelf de un producto organico sin el tag', { elemento: organica!.root });
        await home.capturarEvidencia(cp);
      });

      test(`TC-64-${L}-005 · Shelf simplificada dentro del modal "Combina la promo" (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-005`;
        test.setTimeout(180000);
        await casoCombinaLaPromo(page, testData, cp);
      });

      test(`TC-64-${L}-007 · Promo NxM visible y sin botón "Combina la promo" en la shelf simplificada (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-007`;
        test.setTimeout(180000);
        await casoMecanica(page, ff, cp, req(testData, 'SKU_PROM_NxM'), /\d+\s*por\s*\d+\s*a\s*\$/i, 'NxM');
      });

      test(`TC-64-${L}-008 · Promo NxPrecio visible y sin botón "Combina la promo" en la shelf simplificada (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-008`;
        test.setTimeout(180000);
        await casoMecanica(page, ff, cp, req(testData, 'SKU_PROM_NxPRECIO'), /lleva\s*\d+\s*por\s*\$/i, 'NxPrecio');
      });

      test(`TC-64-${L}-009 · Producto sin stock: "Pronto disponible" sin "Agregar" ni "Ver similares" (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-009`;
        test.setTimeout(180000);
        await casoSinStock(page, ff, cp, req(testData, 'SKU_SIN_STOCK'));
      });

      test(`TC-64-${L}-010 · Precio normal y PPUM en la shelf simplificada (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-010`;
        test.setTimeout(180000);
        const sku = req(testData, 'SKU_PESABLE');
        // Paso 5 — los valores del catálogo, leídos de la PDP del mismo SKU.
        const pdp = await new PDPPage(page).abrir(sku);
        const textoPdp = await page.locator('body').innerText();
        void pdp;
        const { home, item } = await shelfDe(page, ff, sku);
        await home.capturarEvidencia(cp, 2, 'shelf simplificada del producto', { elemento: item.root });
        const t = await item.root.innerText();
        const precio = (t.match(/\$[\d.]+/) ?? [])[0];
        const ppum = (t.match(/\(\$[\d.]+\s*x\s*(kg|l|un|mts|g|ml)\)/i) ?? [])[0];
        expect(precio, 'la shelf muestra el precio de lista').toBeTruthy();
        expect(ppum, 'la shelf muestra el PPUM ("($X x unidad)")').toBeTruthy();
        expect(textoPdp, `el precio ${precio} coincide con el de la PDP`).toContain(precio!);
        expect(textoPdp.replace(/\s+/g, ' '), `el PPUM ${ppum} coincide con el de la PDP`).toContain(ppum!.replace(/\s+/g, ' '));
        await home.capturarEvidencia(cp);
      });

      test(`TC-64-${L}-011 · Mecánica promocional (% de descuento) en la shelf simplificada (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-011`;
        test.setTimeout(180000);
        const { home, item } = await shelfDe(page, ff, req(testData, 'SKU_PROM_PCT_DESCUENTO'));
        await home.capturarEvidencia(cp, 2, 'shelf simplificada del producto con descuento', { elemento: item.root });
        const t = await item.root.innerText();
        expect(t, 'la shelf muestra el % de descuento').toMatch(/\d+\s*%/);
        expect(t, 'la shelf muestra el precio normal como "Antes:"').toMatch(/antes:\s*\$[\d.]+/i);
        const antes = Number((t.match(/antes:\s*\$([\d.]+)/i) ?? [])[1].replace(/\./g, ''));
        const ahora = Number((t.match(/\$([\d.]+)/) ?? [])[1].replace(/\./g, ''));
        expect(ahora, 'el precio con descuento es menor que el precio normal').toBeLessThan(antes);
        await home.capturarEvidencia(cp);
      });

      // --- Corrida 2026-11-30: mecánicas y precios especiales (D/M-018 a 024) ---------------------

      test(`TC-64-${L}-018 · Promo NxM en la sección de precios de la shelf simplificada (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-018`;
        test.setTimeout(180000);
        const { home, item } = await shelfDe(page, ff, req(testData, 'SKU_PROM_NxM'));
        await home.capturarEvidencia(cp, 3, 'seccion de precios con la mecanica NxM', { elemento: item.root });
        const t = (await item.root.innerText()).replace(/\s+/g, ' ');
        test.info().annotations.push({ type: 'shelf', description: t });
        expect(t, 'la etiqueta NxM ("N por M")').toMatch(/\b\d+\s*por\s*\d+\b/i);
        expect(t, 'el precio unitario regular ("$X c/u")').toMatch(/\$[\d.]+\s*c\/u/i);
        await home.capturarEvidencia(cp);
      });

      test(`TC-64-${L}-019 · Promo NxPrecio en la sección de precios de la shelf simplificada (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-019`;
        test.setTimeout(180000);
        const { home, item } = await shelfDe(page, ff, req(testData, 'SKU_PROM_NxPRECIO'));
        await home.capturarEvidencia(cp, 3, 'seccion de precios con la mecanica NxPrecio', { elemento: item.root });
        const t = (await item.root.innerText()).replace(/\s+/g, ' ');
        test.info().annotations.push({ type: 'shelf', description: t });
        expect(t, 'la etiqueta NxPrecio ("Lleva N por $X")').toMatch(/lleva\s*\d+\s*por\s*\$[\d.]+/i);
        expect(t, 'el precio unitario regular ("$X c/u")').toMatch(/\$[\d.]+\s*c\/u/i);
        await home.capturarEvidencia(cp);
      });

      test(`TC-64-${L}-020 · Promo de precio fijo como % off con "Antes" en la shelf simplificada (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-020`;
        test.setTimeout(180000);
        const { home, item } = await shelfDe(page, ff, req(testData, 'SKU_PROM_PRECIO_FIJO'));
        await home.capturarEvidencia(cp, 3, 'seccion de precios con la promo de precio fijo', { elemento: item.root });
        const t = (await item.root.innerText()).replace(/\s+/g, ' ');
        test.info().annotations.push({ type: 'shelf', description: t });
        const pct = Number((t.match(/(\d+)\s*%/) ?? [])[1]);
        // Los PPUM van entre paréntesis ("($6.000 x kg)"): no son precios del producto.
        const montos = [...t.replace(/\([^)]*\)/g, ' ').matchAll(/\$([\d.]+)/g)].map((m) => Number(m[1].replace(/\./g, '')));
        const ahora = Math.min(...montos);
        const antes = Math.max(...montos);
        expect(pct, 'el % de descuento').toBeGreaterThan(0);
        expect(pct, `el % se calcula desde el precio fijo: (${antes} - ${ahora}) / ${antes}`).toBe(Math.round(((antes - ahora) / antes) * 100));
        expect(t, `el precio regular se muestra como "Antes" (${clp(antes)}), igual que una promo % off`).toMatch(new RegExp(`antes:?\\s*\\${clp(antes).replace('.', '\\.')}`, 'i'));
        await home.capturarEvidencia(cp);
      });

      test(`TC-64-${L}-021 · Promo X% en X unidad en la sección de precios de la shelf simplificada (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-021`;
        test.setTimeout(180000);
        const { home, item } = await shelfDe(page, ff, req(testData, 'SKU_PROM_XPCT_XUNIDAD'));
        await home.capturarEvidencia(cp, 3, 'seccion de precios con la mecanica X% en X unidad', { elemento: item.root });
        const t = (await item.root.innerText()).replace(/\s+/g, ' ');
        test.info().annotations.push({ type: 'shelf', description: t });
        expect(t, 'la etiqueta con la mecánica y la condición ("N% ... en Nda unidad")').toMatch(/\d+\s*%\s*(dcto\.?\s*)?en\s*(la\s*)?\d+\s*(ra|da|ta|ma|va|na|a)?\s*unidad/i);
        expect(t, 'el precio unitario regular ("$X c/u")').toMatch(/\$[\d.]+\s*c\/u/i);
        expect(t, 'el PPUM ("($X x unidad)")').toMatch(/\(\$[\d.]+\s*x\s*(kg|l|un|mts|g|ml)\)/i);
        await home.capturarEvidencia(cp);
      });

      for (const [n, tokenSku, atributo, etiqueta] of [
        ['023', 'SKU_PRECIO_UNIPAY', 'c_unipayPrice', 'Unipay'],
        ['024', 'SKU_PRECIO_BE', 'c_bancoEstadoPrice', 'Banco Estado'],
      ] as const) {
        test(`TC-64-${L}-${n} · Precio ${etiqueta} como precio fijo en CLP con su label en la shelf simplificada (${sufijo})`, async ({ page, testData }) => {
          const cp = `TC-64-${L}-${n}`;
          test.setTimeout(180000);
          const sku = req(testData, tokenSku);
          const p = await atributosDelProducto(page, sku);
          const especial = Number(p[atributo] ?? 0);
          test.info().annotations.push({ type: 'producto', description: `${sku}: price ${p.price}, ${atributo} ${p[atributo] ?? '(sin valor)'}, promos ${JSON.stringify((p.productPromotions as { calloutMsg?: string }[] | undefined)?.map((x) => x.calloutMsg) ?? [])}` });
          const { home, item } = await shelfDe(page, ff, sku);
          await home.capturarEvidencia(cp, 3, `seccion de precios del producto ${etiqueta}`, { elemento: item.root });
          exigir(especial > 0, `{${tokenSku}} ${sku} no tiene precio ${etiqueta} vigente en el ambiente (${atributo} sin valor en la API de productos)`);
          const lineas = (await item.root.innerText()).split('\n').map((x) => x.trim()).filter(Boolean);
          test.info().annotations.push({ type: 'shelf', description: lineas.join(' | ') });
          const re = new RegExp(`^${etiqueta.replace(' ', '\\s*')}\\s*\\$[\\d.]+$`, 'i');
          const fila = lineas.find((l) => re.test(l));
          expect(fila, `el precio ${etiqueta} se muestra como "${etiqueta} $X" (label + importe en CLP)`).toBeTruthy();
          expect(fila, `con el importe ${clp(especial)}`).toContain(clp(especial));
          expect(fila!, 'como precio fijo, no como pill con %').not.toMatch(/%/);
          await home.capturarEvidencia(cp);
        });
      }
    });

    test.describe(`${sufijo} — logueado (re-ejecución)`, { tag: '@otp' }, () => {
      test.use({ ...vp, storageState: sesionComprador });

      test(`TC-64-${L}-012 · Slots en orden de la shelf simplificada para usuario logueado (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-012`;
        test.setTimeout(180000);
        await exigirSesion(page);
        const { home, item } = await shelfDe(page, ff, req(testData, 'SKU_VALID_001'));
        await home.capturarEvidencia(cp, 3, 'shelf simplificada de un producto con stock', { elemento: item.root });
        const s = await item.slots();
        expect(s.imagen, 'imagen').not.toBeNull();
        expect(s.favoritos, 'favoritos').not.toBeNull();
        expect(s.precio, 'precios').not.toBeNull();
        expect(s.nombre, 'marca y nombre').not.toBeNull();
        expect(s.agregar, 'Agregar').not.toBeNull();
        expect(s.favoritos!, 'favoritos sobre la imagen').toBeLessThan(s.precio!);
        expect(s.precio!, 'precios bajo la imagen').toBeGreaterThan(s.imagen!);
        expect(s.nombre!, 'marca y nombre bajo los precios').toBeGreaterThan(s.precio!);
        expect(s.agregar!, 'Agregar cierra la shelf').toBeGreaterThan(s.nombre!);
        expect(await item.tieneCombinaLaPromo(), 'sin "Combina la promo"').toBe(false);
        expect(await item.tieneVerSimilares(), 'sin "Ver similares"').toBe(false);
        await expect(item.agregar, '"Agregar" visible').toBeVisible();
        await expect(item.agregar, '"Agregar" habilitado').toBeEnabled();
        await home.capturarEvidencia(cp);
      });

      test(`TC-64-${L}-013 · Shelf simplificada dentro del modal "Combina la promo" para usuario logueado (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-013`;
        test.setTimeout(180000);
        await exigirSesion(page);
        await casoCombinaLaPromo(page, testData, cp);
      });

      test(`TC-64-${L}-015 · Sin botón "Combina la promo" con promo NxM para usuario logueado (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-015`;
        test.setTimeout(180000);
        await exigirSesion(page);
        await casoMecanica(page, ff, cp, req(testData, 'SKU_PROM_NxM'), /\d+\s*por\s*\d+\s*a\s*\$/i, 'NxM');
      });

      test(`TC-64-${L}-016 · Producto sin stock para usuario logueado (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-016`;
        test.setTimeout(180000);
        await exigirSesion(page);
        await casoSinStock(page, ff, cp, req(testData, 'SKU_SIN_STOCK'));
      });

      test(`TC-64-${L}-017 · Sección de precios completa para usuario logueado (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-017`;
        test.setTimeout(180000);
        await exigirSesion(page);
        const { home, item } = await shelfDe(page, ff, req(testData, 'SKU_PROM_NxPRECIO'));
        await home.capturarEvidencia(cp, 3, 'seccion de precios de la shelf', { elemento: item.root });
        const t = await item.root.innerText();
        expect(t, 'precio de lista ("$X c/u")').toMatch(/\$[\d.]+\s*c\/u/i);
        expect(t, 'mecánica promocional destacada ("Lleva N por $X")').toMatch(/lleva\s*\d+\s*por\s*\$[\d.]+/i);
        expect(t, 'PPUM ("($X x unidad)")').toMatch(/\(\$[\d.]+\s*x\s*(kg|l|un|mts|g|ml)\)/i);
        await home.capturarEvidencia(cp);
      });
    });

    // --- Corrida 2026-11-30: cliente con membresía (D/M-022 y 025) ------------------------------
    test.describe(`${sufijo} — cliente con membresía`, { tag: '@otp' }, () => {
      test.use({ ...vp, storageState: sesionMembresia });

      test(`TC-64-${L}-022 · Precio de membresía como precio fijo en CLP con su label en la shelf simplificada (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-022`;
        test.setTimeout(300000); // incluye el login con OTP de la cuenta con membresía
        const sku = req(testData, 'SKU_PRECIO_MIEMBRO');
        const p = await atributosDelProducto(page, sku);
        await exigirSesion(page);
        const { home, item } = await shelfDe(page, ff, sku);
        await home.capturarEvidencia(cp, 3, 'seccion de precios con el precio de membresia', { elemento: item.root });
        const lineas = (await item.root.innerText()).split('\n').map((x) => x.trim()).filter(Boolean);
        test.info().annotations.push({ type: 'shelf', description: `${lineas.join(' | ')} · c_diamantePrice ${p.c_diamantePrice ?? '(sin valor)'}` });
        const rombo = new BloqueDePreciosShelf(page, item.root).rombo;
        exigir(Number(p.c_diamantePrice ?? 0) > 0 || (await rombo.count()) > 0, `{SKU_PRECIO_MIEMBRO} ${sku} no tiene precio de membresía vigente`);
        await expect(rombo.first(), 'el label de membresía (rombo) acompaña al precio').toBeVisible();
        // El rombo y el importe son hojas separadas: el precio de membresía es la línea que sigue al rombo.
        const iRombo = lineas.findIndex((l) => /💎/.test(l));
        const filaMiembro = /\$[\d.]+/.test(lineas[iRombo] ?? '') ? lineas[iRombo] : lineas[iRombo + 1];
        expect(filaMiembro, 'el precio de membresía se muestra como importe en CLP junto al rombo').toMatch(/^(💎\s*)?\$[\d.]+$/);
        if (Number(p.c_diamantePrice ?? 0) > 0) expect(filaMiembro, `con el importe de membresía ${clp(Number(p.c_diamantePrice))}`).toContain(clp(Number(p.c_diamantePrice)));
        expect(lineas.join(' '), 'la promo de membresía no se muestra como pill con %').not.toMatch(/(^|\s)\d{1,2}\s*%(\s|$)/);
        await home.capturarEvidencia(cp);
      });

    });

    // --- Corrida 2026-12-14: favoritos, agregar y navegación a la PDP (D/M-026…029) -------------
    test.describe(`${sufijo} — accionables de la shelf (invitado)`, () => {
      test.use(vp);

      test(`TC-64-${L}-026 · Favoritos como invitado abre el modal de inicio de sesión (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-026`;
        test.setTimeout(180000);
        const sku = req(testData, 'SKU_VALID_001');
        let { home, item } = await shelfDe(page, ff, sku);
        await expect(item.favoritos.first(), 'el corazón empieza sin marcar').toHaveAttribute('aria-label', 'Guardar en favoritos');
        await home.capturarEvidencia(cp, 3, 'shelf simplificada antes de tocar Favoritos', { elemento: item.root });
        // Paso 4 — clic en el corazón.
        await item.favoritos.first().click();
        const modalLogin = page.getByRole('dialog').filter({ hasText: /iniciar sesi[óo]n o registrarse|ingresa aqu[íi]/i }).last();
        await expect(modalLogin, 'se abre el modal "Iniciar sesión o registrarse"').toBeVisible({ timeout: 20000 });
        await home.capturarEvidencia(cp, 4, 'modal de inicio de sesion tras tocar Favoritos');
        // En Mobile el login ocupa toda la pantalla y tapa el buscador: se cierra (X) para mirar el ícono.
        if (!(await item.favoritos.first().isVisible().catch(() => false))) {
          await modalLogin.getByRole('button', { name: /cerrar|close/i }).first().click().catch(() => page.keyboard.press('Escape'));
          await expect(modalLogin, 'el login se cierra').toBeHidden({ timeout: 15000 });
        }
        if (!(await item.favoritos.first().isVisible().catch(() => false))) ({ home, item } = await shelfDe(page, ff, sku));
        await home.capturarEvidencia(cp, 5, 'icono de Favoritos tras cerrar el login', { elemento: item.root });
        await expect(item.favoritos.first(), 'el ícono no cambia de estado').toHaveAttribute('aria-label', 'Guardar en favoritos');
        expect(await item.favoritos.first().getAttribute('aria-pressed'), 'el producto no queda marcado').not.toBe('true');
        await home.capturarEvidencia(cp);
      });

      test(`TC-64-${L}-028 · Agregar desde la shelf del modal y aumentar con el stepper (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-028`;
        test.setTimeout(300000);
        const sku = req(testData, 'SKU_VALID_001');
        // Paso 1 — método de entrega configurado (despacho a la dirección declarada).
        await fijarDespacho(page, req(testData, 'DIRECCION_DESPACHO_001'));
        const header = new HeaderFull(page);
        const { home, item } = await shelfDe(page, ff, sku);
        const tarjeta = new ShelfProducto(page, item.root);
        exigir((await tarjeta.cantidadEnCarro()) === null, `{SKU_VALID_001} ${sku} ya está en el carro`);
        const inicial = (await header.conteoAnunciadoCarrito()) ?? 0;
        const url = page.url();
        await home.capturarEvidencia(cp, 3, 'shelf simplificada con Agregar', { elemento: item.root });

        // Paso 4 — Agregar: 1 unidad, sin salir del modal ni ir a la PDP.
        await item.agregar.click();
        await tarjeta.esperarCantidad(1);
        await expect(tarjeta.quitarDelCarro, 'el stepper muestra el basurero').toBeVisible();
        await expect(tarjeta.aumentar, 'y el "+"').toBeVisible();
        await expect.poll(() => header.conteoAnunciadoCarrito(), { timeout: 15000, message: 'el minicarro suma 1' }).toBe(inicial + 1);
        expect(page.url(), 'no navega a la PDP').toBe(url);
        await expect(item.root, 'el modal sigue abierto con la shelf').toBeVisible();
        await home.capturarEvidencia(cp, 4, 'shelf en carro con cantidad 1', { elemento: item.root });

        // Paso 5 — "+": pasa a 2.
        await tarjeta.aumentar.click();
        await tarjeta.esperarCantidad(2);
        await expect.poll(() => header.conteoAnunciadoCarrito(), { timeout: 15000, message: 'el minicarro suma otra' }).toBe(inicial + 2);
        expect(page.url(), 'sigue sin navegar').toBe(url);
        await home.capturarEvidencia(cp, 6, 'cantidad 2 y minicarro actualizado');
        await home.capturarEvidencia(cp);
      });

      test(`TC-64-${L}-029 · Imagen y nombre llevan a la PDP; Favoritos y Agregar no (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-029`;
        test.setTimeout(300000);
        const sku = req(testData, 'SKU_VALID_001');
        const esPdp = (u: string) => u.includes(sku) && !/[?&]q=/.test(u);

        // Pasos 3 y 4 — imagen.
        let { home, item } = await shelfDe(page, ff, sku);
        await item.imagen.first().click();
        await expect.poll(() => page.url(), { timeout: 30000, message: 'la imagen carga la PDP' }).toContain(sku);
        await expect(new BuscadorModal(page, ff).contenedor.locator('visible=true'), 'el modal se cierra').toHaveCount(0, { timeout: 15000 });
        await home.capturarEvidencia(cp, 4, 'PDP abierta desde la imagen');

        // Pasos 5 y 6 — nombre.
        ({ home, item } = await shelfDe(page, ff, sku));
        await item.nombre.click();
        await expect.poll(() => page.url(), { timeout: 30000, message: 'el nombre carga la PDP' }).toContain(sku);
        await expect(new BuscadorModal(page, ff).contenedor.locator('visible=true'), 'el modal se cierra').toHaveCount(0, { timeout: 15000 });
        await home.capturarEvidencia(cp, 6, 'PDP abierta desde el nombre');

        // Favoritos y Agregar no redirigen a la PDP.
        ({ home, item } = await shelfDe(page, ff, sku));
        const antes = page.url();
        await item.favoritos.first().click();
        await page.waitForTimeout(3000);
        expect(esPdp(page.url()) && page.url() !== antes, 'Favoritos no lleva a la PDP').toBe(false);
        await page.keyboard.press('Escape');
        ({ home, item } = await shelfDe(page, ff, sku));
        await item.agregar.click();
        await page.waitForTimeout(3000);
        expect(page.url(), 'Agregar no lleva a la PDP').not.toMatch(new RegExp(`/(product|p)/[^?]*${sku}`));
        await home.capturarEvidencia(cp, 7, 'tras Favoritos y Agregar el sitio no navega a la PDP');
        await home.capturarEvidencia(cp);
      });
    });

    test.describe(`${sufijo} — favoritos logueado`, { tag: '@otp' }, () => {
      test.use({ ...vp, storageState: sesionComprador });

      test(`TC-64-${L}-027 · Marcar y desmarcar Favoritos desde la shelf del modal (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-64-${L}-027`;
        test.setTimeout(300000);
        const sku = req(testData, 'SKU_VALID_001');
        await exigirSesion(page);
        let { home, item } = await shelfDe(page, ff, sku);
        exigir((await item.favoritos.first().getAttribute('aria-label')) === 'Guardar en favoritos', `{SKU_VALID_001} ${sku} ya está en los favoritos de {COMPRADOR_USER}`);
        await home.capturarEvidencia(cp, 3, 'shelf sin marcar como favorito', { elemento: item.root });

        // Paso 4 — marcar.
        await item.favoritos.first().click();
        await expect(item.favoritos.first(), 'el ícono queda activo').toHaveAttribute('aria-label', 'Quitar de favoritos', { timeout: 15000 });
        await home.capturarEvidencia(cp, 4, 'favorito marcado', { elemento: item.root });

        // Paso 5 — aparece en Mis Favoritos.
        await page.goto('/account/mis-favoritos');
        const enLista = page.locator(`main a[href*="${sku}"], main img[src*="${sku}"]`).first();
        await expect(enLista, 'el producto aparece en Mis Favoritos').toBeVisible({ timeout: 30000 });
        await home.capturarEvidencia(cp, 5, 'Mis Favoritos con el producto');

        // Paso 6 — desmarcar desde el modal.
        ({ home, item } = await shelfDe(page, ff, sku));
        await expect(item.favoritos.first(), 'el modal lo muestra marcado').toHaveAttribute('aria-label', 'Quitar de favoritos', { timeout: 15000 });
        await item.favoritos.first().click();
        await expect(item.favoritos.first(), 'el ícono vuelve a inactivo').toHaveAttribute('aria-label', 'Guardar en favoritos', { timeout: 15000 });
        await home.capturarEvidencia(cp, 6, 'favorito desmarcado', { elemento: item.root });

        // Paso 7 — sale de Mis Favoritos.
        await page.goto('/account/mis-favoritos');
        await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(3000);
        await expect(page.locator(`main a[href*="${sku}"], main img[src*="${sku}"]`), 'el producto sale de Mis Favoritos').toHaveCount(0, { timeout: 20000 });
        await home.capturarEvidencia(cp, 7, 'Mis Favoritos sin el producto');
        await home.capturarEvidencia(cp);
      });
    });
  }

  test.describe('Mobile — invitado, cucarda y galería (re-ejecución)', () => {
    test.use(MOBILE);

    test('TC-64-M-002 · Label/cucarda informativa en la esquina superior izquierda de la imagen (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-64-M-002';
      test.setTimeout(180000);
      const { home, item } = await shelfDe(page, 'mobile', req(testData, 'SKU_CUCARDA'));
      await home.capturarEvidencia(cp, 2, 'shelf simplificada del producto con cucarda', { elemento: item.root });
      const m = await item.cucarda('Cyber');
      test.info().annotations.push({ type: 'cucarda', description: JSON.stringify(m) });
      expect(m.cucarda, 'la cucarda "Cyber" se muestra sobre la imagen').not.toBeNull();
      const c = m.cucarda!;
      expect(c.x - m.imagen.x, 'en el borde izquierdo de la imagen').toBeLessThan(m.imagen.w / 4);
      expect(c.y - m.imagen.y, 'en el borde superior de la imagen').toBeLessThan(m.imagen.h / 4);
      expect(c.x + c.w, 'no obstruye el botón Favoritos').toBeLessThanOrEqual(m.favoritos.x);
      expect(m.colorTexto, 'el texto lleva el color configurado para la cucarda (#000000)').toBe('rgb(0, 0, 0)');
      await home.capturarEvidencia(cp);
    });

    test('TC-64-M-003 · Galería de imágenes: imagen principal y navegación hasta 5 imágenes (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-64-M-003';
      test.setTimeout(180000);
      const { home, item } = await shelfDe(page, 'mobile', req(testData, 'SKU_MULTI_IMAGEN'));
      await home.capturarEvidencia(cp, 2, 'shelf simplificada del producto con varias imagenes', { elemento: item.root });
      await expect(item.imagen.first(), 'la shelf muestra la imagen principal').toBeVisible();
      const cantidad = await item.imagen.count();
      expect(cantidad, 'como máximo 5 imágenes').toBeLessThanOrEqual(5);
      const principal = (await item.imagen.first().getAttribute('src')) ?? '';
      const indicadores = await item.root
        .locator('[role="tab"], [class*="dot" i], [class*="indicator" i], button[aria-label*="siguiente" i], button[aria-label*="anterior" i]')
        .count();
      // Paso 4 — swipe horizontal sobre la imagen.
      const box = await item.imagen.first().boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 8 });
        await page.mouse.up();
      }
      await page.waitForTimeout(1500);
      const visibleTras = await item.imagen.evaluateAll((imgs) => {
        const r = imgs.map((i) => i.getBoundingClientRect());
        const p = imgs[0].closest('div')!.getBoundingClientRect();
        return imgs.map((i, k) => ({ src: i.getAttribute('src'), x: Math.round(r[k].left - p.left) }));
      });
      test.info().annotations.push({ type: 'galeria', description: JSON.stringify({ cantidad, indicadores, principal, visibleTras }) });
      await home.capturarEvidencia(cp, 4, 'galeria tras deslizar la imagen', { elemento: item.root });
      const tras = (await item.imagen.first().getAttribute('src')) ?? '';
      expect(
        indicadores > 0 || cantidad > 1 || principal !== tras,
        `se pueden navegar las imágenes adicionales: la shelf muestra ${cantidad} imagen(es) y ${indicadores} indicador(es)`,
      ).toBe(true);
      await home.capturarEvidencia(cp);
    });
  });
});

// ---------------------------------------------------------------- ayudas de la re-ejecución

/**
 * La tarjeta completa de una shelf simplificada. El locator del POM ancla en el div cuyo hijo trae
 * el botón de favoritos, que en el render actual es solo la zona de la imagen: para leer precios,
 * labels y botones hace falta el ancestro más cercano que también contiene el precio.
 */
function completa(page: Page, item: ShelfSimplificadaItem): ShelfSimplificadaItem {
  return new ShelfSimplificadaItem(
    page,
    item.root.locator('xpath=ancestor-or-self::div[.//button[@aria-label="Guardar en favoritos" or @aria-label="Quitar de favoritos"] and contains(., "$")][1]'),
  );
}

function req(testData: Parameters<typeof token>[0], nombre: string): string {
  const v = token(testData, nombre);
  if (!v) throw new Error(`Falta {${nombre}} en el Excel de data: la fila del TC lo declara`);
  return v;
}

async function y(l: import('@playwright/test').Locator): Promise<number> {
  const b = await l.first().boundingBox();
  if (!b) throw new Error('elemento sin caja visible');
  return b.y;
}

/** Posición vertical del texto "Marca | Nombre" de la tarjeta (el menor elemento que lo contiene). */
async function yNombreDe(root: import('@playwright/test').Locator): Promise<number> {
  return root.evaluate((el) => {
    const c = [...el.querySelectorAll('*')].filter((e) => / \| /.test(e.textContent ?? ''));
    const hoja = c.find((e) => ![...e.children].some((h) => / \| /.test(h.textContent ?? ''))) ?? el;
    return hoja.getBoundingClientRect().top;
  });
}

/**
 * Atributos de precio de un SKU, leídos de la misma API de productos que usa el sitio y con su
 * token (corrida 2026-11-30). Sirven de precondición: si el ambiente no tiene cargado el precio
 * especial que el caso pide, el caso es `Bloqueado Data`, no un rechazo de la shelf.
 */
async function atributosDelProducto(page: Page, sku: string): Promise<Record<string, unknown>> {
  let auth: string | undefined;
  const oir = (r: import('@playwright/test').Request) => {
    const a = r.headers()['authorization'];
    if (a && r.url().includes('/mobify/proxy/api/')) auth = a;
  };
  page.on('request', oir);
  await page.goto('/');
  await expect.poll(() => !!auth, { timeout: 30000, message: 'token de la API del sitio' }).toBe(true);
  page.off('request', oir);
  const url = `/mobify/proxy/api/product/shopper-products/v1/organizations/f_ecom_bmkg_dev/products/${encodeURIComponent(sku)}?siteId=Unimarc&locale=es-CL&currency=CLP`;
  const res = await page.request.get(url, { headers: { authorization: auth! } });
  return res.ok() ? ((await res.json()) as Record<string, unknown>) : {};
}

const clp = (n: number) => `$${n.toLocaleString('es-CL')}`;

/** Deja "Despacho a domicilio" con `direccion` como invitado, desde el Home (mismo flujo que B2C-36). */
async function fijarDespacho(page: Page, direccion: string): Promise<void> {
  const home = await new HomePage(page).goto();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  const calleYNumero = direccion.match(/^(.*?\d+)/)![1].replace(/^\S+\.\s+/, '');
  await modal.fijarDireccionComoInvitado(direccion, new RegExp(calleYNumero.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'i'));
}

async function exigirSesion(page: Page): Promise<void> {
  await page.goto('/');
  const ingresa = page.getByRole('button', { name: /ingresa aqu[ií]/i }).filter({ visible: true });
  await page.waitForTimeout(3000);
  exigir((await ingresa.count()) === 0, 'la sesión de {COMPRADOR_USER} no quedó iniciada (el header sigue mostrando «Ingresa aquí»)');
}

async function buscar(page: Page, ff: FormFactor, termino: string) {
  const home = new HomePage(page);
  await home.goto();
  const buscador = new BuscadorModal(page, ff);
  await buscador.abrir();
  await buscador.escribir(termino);
  await expect(buscador.tituloResultados, 'el modal muestra los resultados').toHaveText(/resultados? para/i, { timeout: 30000 });
  await page.waitForTimeout(1500);
  return { home, buscador, shelves: new ShelfSimplificada(page, buscador) };
}

/** Busca el SKU declarado (el término es el propio SKU, que el buscador encuentra) y devuelve su shelf. */
async function shelfDe(page: Page, ff: FormFactor, sku: string) {
  const { home, shelves } = await buscar(page, ff, sku);
  const item = completa(page, shelves.porSku(sku));
  await exigirVisible(item.root, `el buscador no devuelve ${sku}`);
  await home.capturarEvidencia(test.info().title.split(' ')[0], 1, `modal de buscador con ${sku}`);
  return { home, item };
}

async function casoMecanica(page: Page, ff: FormFactor, cp: string, sku: string, re: RegExp, nombre: string) {
  const { home, item } = await shelfDe(page, ff, sku);
  await home.capturarEvidencia(cp, 2, `shelf simplificada del producto ${nombre}`, { elemento: item.root });
  expect(await item.root.innerText(), `la mecánica ${nombre} se ve en la sección de precios`).toMatch(re);
  expect(await item.tieneCombinaLaPromo(), 'la shelf no muestra "Combina la promo >"').toBe(false);
  await home.capturarEvidencia(cp);
}

async function casoSinStock(page: Page, ff: FormFactor, cp: string, sku: string) {
  const { home, item } = await shelfDe(page, ff, sku);
  await home.capturarEvidencia(cp, 2, 'shelf simplificada del producto sin stock', { elemento: item.root });
  const pronto = item.root.getByText(/pronto disponible/i);
  await expect(pronto, 'la etiqueta "Pronto disponible" se muestra').toBeVisible();
  const precio = item.root.getByText(/\$[\d.]+/).first();
  expect(await y(pronto), '"Pronto disponible" va debajo del precio').toBeGreaterThan(await y(precio));
  await expect(item.agregar, 'sin botón "Agregar"').toHaveCount(0);
  expect(await item.tieneVerSimilares(), 'sin botón "Ver similares"').toBe(false);
  await expect(item.imagen.first(), 'la imagen se mantiene').toBeVisible();
  await expect(item.favoritos, 'favoritos se mantiene').toBeVisible();
  expect(await item.root.innerText(), 'marca y nombre se mantienen').toMatch(/\S\s*\|\s*\S/);
  await home.capturarEvidencia(cp);
}

async function casoCombinaLaPromo(page: Page, testData: Parameters<typeof token>[0], cp: string) {
  const listado = new ListadoProductos(page, new URL(req(testData, 'PLP_URL')).pathname.slice(1));
  await listado.goto();
  let shelf: ShelfProducto | null = null;
  const total = await listado.shelves.count();
  for (let i = 0; i < total && !shelf; i++) {
    const s = ShelfProducto.enIndice(page, i);
    if ((await s.combinaLaPromo.count()) > 0) shelf = s;
  }
  exigir(!!shelf, 'ninguna shelf de la PLP declarada muestra "Combina la promo"');
  await shelf!.combinaLaPromo.first().scrollIntoViewIfNeeded();
  await listado.capturarEvidencia(cp, 1, 'PLP con el boton "Combina la promo"', { elemento: shelf!.root });
  await shelf!.combinaLaPromo.first().click();
  const modal = new CombinaLaPromoModal(page);
  await expect(modal.root, 'se abre el modal "Combina la promo"').toBeVisible({ timeout: 20000 });
  await expect(modal.variantes.first(), 'el modal muestra shelves simplificadas').toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1500);
  await listado.capturarEvidencia(cp, 3, 'modal "Combina la promo" con sus shelves');
  const v = modal.variantes.first().locator('xpath=ancestor-or-self::div[.//button[@aria-label="Guardar en favoritos"] and contains(., "$")][1]');
  const t = await v.innerText();
  await expect(v.locator('img').first(), 'imagen').toBeVisible();
  await expect(v.locator('button[aria-label="Guardar en favoritos"]').first(), 'botón Favoritos').toBeVisible();
  expect(t, 'precios').toMatch(/\$[\d.]+/);
  expect(t, 'marca + nombre').toMatch(/\S\s*\|\s*\S/);
  const agregarOCantidad = v.getByRole('button', { name: /^agregar$|aumentar|sumar/i });
  expect(await agregarOCantidad.count(), 'botón "Agregar" (o el control de cantidad si ya está en el carro)').toBeGreaterThan(0);
  expect(t, 'sin "Combina la promo"').not.toMatch(/combina la promo/i);
  expect(t, 'sin "Ver similares"').not.toMatch(/ver similares/i);
  await listado.capturarEvidencia(cp, 4, 'shelf simplificada dentro del modal', { elemento: v });
  await listado.capturarEvidencia(cp);
}
