import * as fs from 'fs';
import * as path from 'path';
import { BrowserContext, Locator, Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { baseUrl, loadTestData } from './support/testData';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { PDPPage } from './pages/PDPPage';
import { CarroPage } from './pages/CarroPage';

/**
 * B2C-44 — Shelf del carro: elementos, promociones, PPUM y tarjeta de subtotales (invitado).
 *
 * Los casos de invitado no declaraban una dirección; ahora declaran {DIRECCION_DESPACHO_003}. El carro
 * se arma UNA vez por form-factor (dirección + los 9 SKU) y cada caso revisa su producto en él, en
 * vez de rehacerlo por caso. Los casos de la tarjeta de subtotales (013, 014, 015 y 017) arman su propio
 * carro, solo con {SKU_UNIPAY_001} y {SKU_VALID_001}, como piden sus precondiciones.
 *
 * El precio Unipay es el atributo c_unipayPrice del producto, que el ambiente vacía solo (un job de
 * membresía): se carga en BM justo antes de correr (ver .qa/knowledge/pdp-bloque-de-precios.json).
 *
 * Un caso que depende de una promoción Unipay se da por no ejecutable si la ficha del producto
 * tampoco muestra Unipay (la data no tiene la promoción vigente); si la ficha la muestra y el carro
 * no, es un defecto y falla.
 */

const SKUS: [string, number][] = [
  ['SKU_VALID_001', 2], ['SKU_NOMBRE_LARGO', 1], ['SKU_PROM_PCT_DESCUENTO', 1], ['SKU_PROM_PRECIO_FIJO', 1], ['SKU_PROM_NxM', 1],
  ['SKU_UNIPAY_001', 1], ['SKU_PCT_Y_UNIPAY', 1], ['SKU_PESABLE', 1], ['SKU_PESABLE_PCT_Y_UNIPAY', 1], ['SKU_NXM_Y_UNIPAY', 1],
];
const pesos = (t: string) => Number(t.replace(/[^\d]/g, ''));
/** «$4.750» → 4750. */
const monto = pesos;
const BD = (m: string) => new Error(`PRECONDICION_NO_DISPONIBLE: ${m}`);

test.describe('B2C-44 — Shelf del carro', () => {
  for (const [ff, vp, L, sufijo] of [
    ['Desktop 1440x900', DESKTOP, 'D', 'Desktop'],
    ['Mobile 390x844', MOBILE, 'M', 'Mobile'],
  ] as const) {
    test.describe(ff, () => {
      test.describe.configure({ timeout: 300000 });
      let ctx: BrowserContext;
      let page: Page;
      const nombres: Record<string, string> = {};

      // Playwright reinicia su proceso tras cada prueba que falla: el carro no puede armarse en un beforeAll
      // (se rehacería en cada fallo). Se arma una vez en el caso 000, se guarda la sesión del invitado y cada
      // caso abre su navegador con ella; el carro vive en el servidor.
      const sesion = path.resolve(`.qa/auth/b44-${L}.json`);
      const archivoNombres = path.resolve(`.qa/auth/b44-${L}-nombres.json`);

      test.beforeEach(async ({ browser }) => {
        const td = loadTestData();
        ctx = await browser.newContext({ ...vp, baseURL: baseUrl(td), ...(fs.existsSync(sesion) ? { storageState: sesion } : {}) });
        page = await ctx.newPage();
        page.setDefaultTimeout(20000);
        if (fs.existsSync(archivoNombres)) Object.assign(nombres, JSON.parse(fs.readFileSync(archivoNombres, 'utf-8')));
      });
      test.afterEach(async () => {
        await ctx?.close();
      });

      test(`TC-B2C44-${L}-000 · Precondición: invitado con {DIRECCION_DESPACHO_003} y el carro armado (${sufijo})`, async () => {
        test.setTimeout(1200000);
        fs.rmSync(sesion, { force: true });
        const td = loadTestData();
        await fijarDireccion();
        for (const [k, q] of SKUS) {
          const pdp = await new PDPPage(page).abrir(token(td, k)!);
          nombres[k] = (await pdp.nombreDelProducto.innerText()).trim();
          await pdp.fijarCantidad(q);
        }
        fs.mkdirSync(path.dirname(sesion), { recursive: true });
        await ctx.storageState({ path: sesion });
        fs.writeFileSync(archivoNombres, JSON.stringify(nombres));
      });

      async function fijarDireccion(): Promise<void> {
        const dir = token(loadTestData(), 'DIRECCION_DESPACHO_003')!;
        const n = dir.match(/\d{2,}/)![0];
        const home = await new PaginaHabilitada(page).goto();
        await home.cookies.aceptarSiAparece();
        await home.header.storeLocator.click();
        const modal = await new MetodoEntregaModal(page).esperarAbierto();
        await modal.fijarDireccionComoInvitado(dir, new RegExp(`(?<!\\d)${n}(?!\\d)`));
        page.setDefaultTimeout(30000);
      }

      const id = (n: string) => `TC-B2C44-${L}-${n}`;
      const carro = () => new CarroPage(page);
      const shelf = (k: string): Locator =>
        page.locator('main div')
          .filter({ has: page.getByRole('button', { name: `Eliminar ${nombres[k]}`, exact: true }) })
          .filter({ hasText: /\d+\s*(un|kg)/i })
          .filter({ hasText: /\$[\d.]+/ })
          .last();
      async function irAlCarro(): Promise<void> {
        await carro().goto();
        await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
        await shelf('SKU_VALID_001').waitFor({ state: 'visible', timeout: 30000 });
      }
      /**
       * ¿La ficha muestra una promoción Unipay vigente? Hace falta que mencione Unipay Y traiga un segundo precio:
       * {SKU_UNIPAY_001} solo trae la etiqueta «Promoción % Unipay» y un único precio, sin nada que verificar.
       */
      async function fichaTieneUnipay(k: string): Promise<boolean> {
        const pdp = await new PDPPage(page).abrir(token(loadTestData(), k)!);
        await page.waitForTimeout(2500);
        const t = await pdp.core.innerText();
        const precios = new Set((await pdp.datosDelProducto()).precios.map((x) => x.replace(/\s*c\/u/i, '').trim()));
        return /unipay/i.test(t) && precios.size >= 2;
      }
      const textoDe = async (k: string) => (await shelf(k).innerText()).replace(/\s+/g, ' ');

      test(`${id('001')} · El shelf de un ítem sin promoción muestra todos sus elementos [Guest] (${sufijo})`, async () => {
        const cp = id('001');
        await irAlCarro();
        const s = shelf('SKU_VALID_001');
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_VALID_001}', { elemento: s });
        const eliminar = s.getByRole('button', { name: /^eliminar /i }).first();
        const texto = await textoDe('SKU_VALID_001');
        expect.soft((await eliminar.innerText()).trim(), 'ícono X arriba a la derecha (sin texto «Eliminar»)').toBe('');
        const img = await s.locator('img').first().boundingBox();
        expect.soft(Math.round(img?.width ?? 0), 'imagen de 90 px de ancho').toBe(90);
        expect.soft(Math.round(img?.height ?? 0), 'imagen de 90 px de alto').toBe(90);
        expect.soft(texto, '«Marca | Nombre»').toMatch(/\S+ \| /);
        expect.soft(texto, 'precio unitario «$X.XXX c/u»').toMatch(/\$[\d.]+ c\/u/);
        expect.soft(texto, 'cantidad «N un.»').toMatch(/\b2 un\./);
        expect.soft(await s.getByRole('button', { name: /^(sumar|restar|aumentar|disminuir|quitar)/i }).count(), 'controles de cantidad').toBeGreaterThanOrEqual(2);
        expect.soft(texto, 'link «Agregar instrucciones»').toMatch(/agregar instrucciones/i);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('002')} · Un nombre de producto largo se trunca con puntos suspensivos [Guest] (${sufijo})`, async () => {
        const cp = id('002');
        await irAlCarro();
        const s = shelf('SKU_NOMBRE_LARGO');
        const nombre = s.getByText(nombres.SKU_NOMBRE_LARGO.slice(0, 25)).first();
        const m = await nombre.evaluate((e) => {
          const cands = [e as HTMLElement, (e as HTMLElement).parentElement as HTMLElement, (e as HTMLElement).parentElement?.parentElement as HTMLElement].filter(Boolean);
          const puntos = cands.some((c) => { const cs = getComputedStyle(c); return cs.textOverflow === 'ellipsis' || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none'); });
          const desborda = cands.some((c) => c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1);
          const caja = cands[cands.length - 1].getBoundingClientRect();
          return { puntos, desborda, ancho: (e as HTMLElement).getBoundingClientRect().right, contenedor: caja.right };
        });
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_NOMBRE_LARGO}', { elemento: s });
        test.info().annotations.push({ type: 'nombre', description: JSON.stringify(m) });
        if (!m.puntos && !m.desborda) throw BD('el nombre de {SKU_NOMBRE_LARGO} cabe completo en una línea: no hay forma de ver el truncado con este SKU');
        expect.soft(m.puntos, 'el nombre se trunca con «…»').toBe(true);
        expect.soft(m.ancho, 'el texto no desborda el shelf').toBeLessThanOrEqual(m.contenedor + 1);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('003')} · Un pesable muestra la cantidad en kg en el shelf [Guest] (${sufijo})`, async () => {
        const cp = id('003');
        await irAlCarro();
        const s = shelf('SKU_PESABLE');
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_PESABLE}', { elemento: s });
        const texto = await textoDe('SKU_PESABLE');
        test.info().annotations.push({ type: 'shelf pesable', description: texto });
        expect(texto, 'la cantidad se muestra en kg («N,N kg»)').toMatch(/\d+([.,]\d+)?\s*kg\b(?!\))/i);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('004')} · Un invitado ve «Agregar instrucciones» y al tocarlo se abre el modal [Guest] (${sufijo})`, async () => {
        const cp = id('004');
        await irAlCarro();
        const s = shelf('SKU_VALID_001');
        await carro().capturarEvidencia(cp, 3, 'shelf con «Agregar instrucciones»', { elemento: s });
        const link = s.getByText(/agregar instrucciones/i).first();
        await expect(link, 'link «Agregar instrucciones»').toBeVisible();
        await link.click();
        const modal = page.getByText(/te gustar[ií]a algo en especial/i).first();
        await expect(modal, 'se abre el modal «¿Te gustaría algo en especial?»').toBeVisible({ timeout: 15000 });
        await carro().capturarEvidencia(cp);
        await page.keyboard.press('Escape');
      });

      test(`${id('005')} · Un ítem con porcentaje de descuento muestra badge, precio final y precio anterior [Guest] (${sufijo})`, async () => {
        const cp = id('005');
        await irAlCarro();
        const s = shelf('SKU_PROM_PCT_DESCUENTO');
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_PROM_PCT_DESCUENTO}', { elemento: s });
        const texto = await textoDe('SKU_PROM_PCT_DESCUENTO');
        test.info().annotations.push({ type: 'shelf', description: texto });
        expect.soft(texto, 'badge amarillo «X%»').toMatch(/\d+\s*%/);
        expect.soft(texto, 'precio con descuento «$X c/u»').toMatch(/\$[\d.]+ c\/u/);
        expect.soft(texto, '«Antes:» con el precio original').toMatch(/antes:?\s*\$[\d.]+/i);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('006')} · Un ítem con promoción de precio fijo muestra precio final y precio anterior [Guest] (${sufijo})`, async () => {
        const cp = id('006');
        await irAlCarro();
        const s = shelf('SKU_PROM_PRECIO_FIJO');
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_PROM_PRECIO_FIJO}', { elemento: s });
        const texto = await textoDe('SKU_PROM_PRECIO_FIJO');
        test.info().annotations.push({ type: 'shelf', description: texto });
        expect.soft(texto, 'precio final «$X c/u»').toMatch(/\$[\d.]+ c\/u/);
        expect.soft(texto, '«Antes:» con el precio anterior tachado').toMatch(/antes:?\s*\$[\d.]+/i);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('007')} · Un ítem con NxM incompleto muestra precio sin badge y el mensaje rojo «Te faltan N» [Guest] (${sufijo})`, async () => {
        const cp = id('007');
        await irAlCarro();
        const s = shelf('SKU_PROM_NxM');
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_PROM_NxM}', { elemento: s });
        const texto = await textoDe('SKU_PROM_NxM');
        expect.soft(texto, 'precio unitario «$X c/u»').toMatch(/\$[\d.]+ c\/u/);
        expect.soft(texto, 'sin badge de porcentaje').not.toMatch(/\d+\s*%/);
        expect.soft(texto, 'sin precio tachado «Antes:»').not.toMatch(/antes:/i);
        const msg = s.getByText(/te faltan \d+ para la promo/i).first();
        await expect.soft(msg, 'mensaje «Te faltan N para la promo»').toBeVisible();
        const rojo = await msg.evaluate((e) => { const m = getComputedStyle(e as HTMLElement).color.match(/\d+/g)!.map(Number); return m[0] > 150 && m[1] < 90 && m[2] < 90; }, undefined, { timeout: 5000 }).catch(() => false);
        expect.soft(rojo, 'el mensaje es rojo').toBe(true);
        await carro().capturarEvidencia(cp);
      });

      // --- Precio Unipay en el shelf ------------------------------------------------------------
      /** Líneas de texto del shelf, sin vacías. */
      const lineasDe = async (k: string) => (await shelf(k).innerText()).split('\n').map((x) => x.trim()).filter(Boolean);
      /** Importes «$X» del shelf que no son el «Antes:» ni un PPUM, en orden de aparición. */
      const preciosDe = (lineas: string[]) => lineas
        .filter((l) => /\$[\d.]+/.test(l) && !/^antes/i.test(l) && !/^\(/.test(l))
        .map((l) => monto(l.match(/\$[\d.]+/)![0]));
      /** El shelf trae un precio Unipay si alguna línea lo nombra o si trae el ícono del medio de pago. */
      async function unipayEnShelf(k: string, lineas: string[]): Promise<boolean> {
        if (lineas.some((l) => /unipay/i.test(l))) return true;
        return (await shelf(k).locator('img[alt*="nipay" i], svg[aria-label*="nipay" i], [data-testid*="unipay" i]').count()) > 0;
      }
      /** Si el carro no muestra Unipay: con la ficha sin Unipay es falta de data; con la ficha con Unipay, sigue (defecto). */
      async function exigirUnipay(k: string, lineas: string[]): Promise<void> {
        if (await unipayEnShelf(k, lineas)) return;
        const enFicha = await fichaTieneUnipay(k);
        if (!enFicha) throw BD(`{${k}} no tiene precio Unipay vigente: ni su ficha ni el carro lo muestran (c_unipayPrice vacío; el ambiente lo borra solo, recargarlo en BM)`);
        await irAlCarro();
      }

      test(`${id('008')} · Un ítem con precio Unipay muestra el precio regular y el tag Unipay [Guest] (${sufijo})`, async () => {
        const cp = id('008');
        await irAlCarro();
        const s = shelf('SKU_UNIPAY_001');
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_UNIPAY_001}', { elemento: s });
        const lineas = await lineasDe('SKU_UNIPAY_001');
        test.info().annotations.push({ type: 'shelf', description: lineas.join(' | ') });
        await exigirUnipay('SKU_UNIPAY_001', lineas);
        expect.soft(await unipayEnShelf('SKU_UNIPAY_001', lineas), 'tag Unipay').toBe(true);
        const p = preciosDe(lineas);
        expect.soft(p.length, 'dos precios: el regular y el Unipay').toBeGreaterThanOrEqual(2);
        expect.soft(p[1] ?? Infinity, 'el precio Unipay (Y) es menor que el regular (X)').toBeLessThan(p[0] ?? 0);
        expect.soft(lineas.join(' '), 'precios «$X c/u»').toMatch(/\$[\d.]+ c\/u/);
        expect.soft(lineas.join(' '), 'sin badge de porcentaje').not.toMatch(/\d+\s*%/);
        expect.soft(lineas.join(' '), 'sin precio tachado «Antes:»').not.toMatch(/antes:/i);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('009')} · Un ítem con descuento y promoción de medio de pago ${L === 'D' ? 'muestra solo el descuento del ítem' : 'muestra ambas en orden'} [Guest] (${sufijo})`, async () => {
        const cp = id('009');
        await irAlCarro();
        const s = shelf('SKU_PCT_Y_UNIPAY');
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_PCT_Y_UNIPAY}', { elemento: s });
        const lineas = await lineasDe('SKU_PCT_Y_UNIPAY');
        test.info().annotations.push({ type: 'shelf', description: lineas.join(' | ') });
        await exigirUnipay('SKU_PCT_Y_UNIPAY', lineas);
        const t = lineas.join(' | ');
        const iPct = lineas.findIndex((l) => /\d+\s*%/.test(l));
        const iAntes = lineas.findIndex((l) => /^antes/i.test(l));
        expect.soft(iPct, 'badge «X%»').toBeGreaterThanOrEqual(0);
        expect.soft(t, 'precio con descuento con su PPUM').toMatch(/\$[\d.]+[^|]*\|?\s*\(\$[\d.]+ x /i);
        expect.soft(iAntes, '«Antes: $X» tachado').toBeGreaterThanOrEqual(0);
        if (L === 'D') {
          // D-009: «muestra solo el descuento del ítem»; el esperado no incluye el tag del medio de pago.
          test.info().annotations.push({ type: 'tag Unipay en el shelf', description: String(await unipayEnShelf('SKU_PCT_Y_UNIPAY', lineas)) });
        } else {
          const iUni = lineas.findIndex((l) => /unipay/i.test(l));
          expect.soft(await unipayEnShelf('SKU_PCT_Y_UNIPAY', lineas), 'tag del medio de pago (Unipay)').toBe(true);
          expect.soft((t.match(/\(\$[\d.]+ x /gi) ?? []).length, 'PPUM en el precio con descuento y en el de Unipay').toBeGreaterThanOrEqual(2);
          if (iUni >= 0 && iPct >= 0 && iAntes >= 0) {
            expect.soft(iPct < iUni, 'orden: el descuento va antes que el tag Unipay').toBe(true);
            expect.soft(iUni < iAntes, 'orden: el tag Unipay va antes que «Antes:»').toBe(true);
          }
        }
        await carro().capturarEvidencia(cp);
      });

      test(`${id('010')} · Un ítem con NxM incompleto y precio Unipay muestra ambas promociones en orden [Guest] (${sufijo})`, async () => {
        const cp = id('010');
        await irAlCarro();
        const s = shelf('SKU_NXM_Y_UNIPAY');
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_NXM_Y_UNIPAY}', { elemento: s });
        const lineas = await lineasDe('SKU_NXM_Y_UNIPAY');
        test.info().annotations.push({ type: 'shelf', description: lineas.join(' | ') });
        await exigirUnipay('SKU_NXM_Y_UNIPAY', lineas);
        const iPrecio = lineas.findIndex((l) => /\$[\d.]+ c\/u/.test(l));
        const iUni = lineas.findIndex((l) => /unipay/i.test(l));
        const iFalta = lineas.findIndex((l) => /te faltan \d+ para la promo/i.test(l));
        expect.soft(iPrecio, 'precio «$X c/u»').toBeGreaterThanOrEqual(0);
        expect.soft(await unipayEnShelf('SKU_NXM_Y_UNIPAY', lineas), 'tag del medio de pago con su precio').toBe(true);
        expect.soft(iFalta, 'mensaje «Te faltan N para la promo»').toBeGreaterThanOrEqual(0);
        if (iUni >= 0) expect.soft(iPrecio < iUni && iUni < iFalta, 'orden: precio, tag Unipay, «Te faltan N»').toBe(true);
        const msg = s.getByText(/te faltan \d+ para la promo/i).first();
        const rojo = await msg.evaluate((e) => { const m = getComputedStyle(e as HTMLElement).color.match(/\d+/g)!.map(Number); return m[0] > 150 && m[1] < 90 && m[2] < 90; }, undefined, { timeout: 5000 }).catch(() => false);
        expect.soft(rojo, 'el mensaje es rojo').toBe(true);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('012')} · Con descuento y medio de pago el PPUM se muestra en ambos precios [Guest] (${sufijo})`, async () => {
        const cp = id('012');
        await irAlCarro();
        const s = shelf('SKU_PESABLE_PCT_Y_UNIPAY');
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_PESABLE_PCT_Y_UNIPAY}', { elemento: s });
        const lineas = await lineasDe('SKU_PESABLE_PCT_Y_UNIPAY');
        test.info().annotations.push({ type: 'shelf', description: lineas.join(' | ') });
        await exigirUnipay('SKU_PESABLE_PCT_Y_UNIPAY', lineas);
        expect.soft(lineas.join(' '), 'precio con descuento (badge %)').toMatch(/\d+\s*%/);
        expect.soft(await unipayEnShelf('SKU_PESABLE_PCT_Y_UNIPAY', lineas), 'precio del medio de pago (Unipay)').toBe(true);
        expect.soft((lineas.join(' ').match(/\(\$[\d.]+ x /gi) ?? []).length, 'cada precio con su PPUM entre paréntesis').toBeGreaterThanOrEqual(2);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('011')} · Un producto por peso muestra el precio por unidad de medida entre paréntesis [Guest] (${sufijo})`, async () => {
        const cp = id('011');
        await irAlCarro();
        const s = shelf('SKU_PESABLE');
        await carro().capturarEvidencia(cp, 3, 'shelf de {SKU_PESABLE}', { elemento: s });
        const texto = await textoDe('SKU_PESABLE');
        test.info().annotations.push({ type: 'shelf pesable', description: texto });
        expect(texto, 'PPUM entre paréntesis, p. ej. «($2.990 x Kg)»').toMatch(/\(\$[\d.]+ x kg\)/i);
        await carro().capturarEvidencia(cp);
      });

      // --- Tarjeta de subtotales ---------------------------------------------------------------
      const tarjeta = () => page.locator('main').last();
      const lineaUnipay = () => tarjeta().getByText(/^subtotal con unipay$/i).first();
      /** Montos de la tarjeta: «Subtotal» y «Subtotal con Unipay» (null si la línea no está). */
      async function montos(): Promise<{ subtotal: number; unipay: number | null }> {
        const t = (await tarjeta().innerText()).replace(/\s+/g, ' ');
        const u = t.match(/subtotal con unipay\D*?\$([\d.]+)/i);
        const s = t.replace(/subtotal con unipay\D*?\$[\d.]+/i, '').match(/subtotal\D*?\$([\d.]+)/i);
        return { subtotal: s ? monto(s[1]) : NaN, unipay: u ? monto(u[1]) : null };
      }
      /** Precio regular (X) y Unipay (Y) del shelf de {SKU_UNIPAY_001}, y el de {SKU_VALID_001} (P). */
      async function preciosUnitarios(): Promise<{ X: number; Y: number; P: number }> {
        const u = preciosDe(await lineasDe('SKU_UNIPAY_001'));
        const v = preciosDe(await lineasDe('SKU_VALID_001'));
        return { X: u[0], Y: u[1], P: v[0] };
      }
      /** Carro propio del caso (precondición de la tarjeta): invitado con la dirección y solo estos ítems. */
      async function carroPropio(browser: import('@playwright/test').Browser, items: [string, number][]): Promise<void> {
        await ctx?.close();
        ctx = await browser.newContext({ ...vp, baseURL: baseUrl(loadTestData()) });
        page = await ctx.newPage();
        page.setDefaultTimeout(30000);
        await fijarDireccion();
        for (const [k, q] of items) {
          const pdp = await new PDPPage(page).abrir(token(loadTestData(), k)!);
          nombres[k] = (await pdp.nombreDelProducto.innerText()).trim();
          await pdp.fijarCantidad(q);
        }
        await irAlCarro();
      }
      async function exigirSubtotalUnipay(): Promise<void> {
        if (await lineaUnipay().isVisible().catch(() => false)) return;
        if (!(await fichaTieneUnipay('SKU_UNIPAY_001'))) throw BD('{SKU_UNIPAY_001} no tiene precio Unipay vigente: ni su ficha ni la tarjeta del carro lo muestran (c_unipayPrice vacío; recargarlo en BM)');
        await irAlCarro();
      }

      test(`${id('013')} · La tarjeta de subtotales muestra Subtotal y Subtotal con Unipay con su ícono [Guest] (${sufijo})`, async ({ browser }) => {
        const cp = id('013');
        await carroPropio(browser, [['SKU_UNIPAY_001', 1], ['SKU_VALID_001', 1]]);
        await carro().capturarEvidencia(cp, 2, 'carro con {SKU_UNIPAY_001} y {SKU_VALID_001}', { fullPage: true });
        await exigirSubtotalUnipay();
        await carro().capturarEvidencia(cp, 4, 'tarjeta de subtotales', { elemento: tarjeta() });
        const m = await montos();
        test.info().annotations.push({ type: 'tarjeta', description: JSON.stringify(m) });
        await expect.soft(tarjeta().getByText(/^subtotal$/i).first(), 'línea «Subtotal»').toBeVisible();
        expect.soft(m.subtotal, 'monto de «Subtotal»').toBeGreaterThan(0);
        await expect.soft(lineaUnipay(), 'línea «Subtotal con Unipay»').toBeVisible();
        expect.soft(m.unipay ?? 0, 'monto de «Subtotal con Unipay»').toBeGreaterThan(0);
        const icono = lineaUnipay().locator('xpath=ancestor::*[.//img or .//svg][1]').locator('img, svg');
        expect.soft(await icono.count(), 'ícono de tarjeta Unipay junto a la línea').toBeGreaterThan(0);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('014')} · El monto Subtotal con Unipay descuenta solo el ahorro de los ítems Unipay [Guest] (${sufijo})`, async ({ browser }) => {
        const cp = id('014');
        await carroPropio(browser, [['SKU_UNIPAY_001', 2], ['SKU_VALID_001', 1]]);
        await carro().capturarEvidencia(cp, 2, 'carro con {SKU_UNIPAY_001} x 2 y {SKU_VALID_001} x 1', { fullPage: true });
        await exigirSubtotalUnipay();
        const { X, Y, P } = await preciosUnitarios();
        const m = await montos();
        test.info().annotations.push({ type: 'montos', description: `X=${X} Y=${Y} P=${P} · tarjeta ${JSON.stringify(m)}` });
        await carro().capturarEvidencia(cp, 4, 'tarjeta de subtotales', { elemento: tarjeta() });
        expect.soft(m.subtotal, '«Subtotal» = 2·X + P').toBe(2 * X + P);
        expect.soft(m.unipay, '«Subtotal con Unipay» = 2·Y + P').toBe(2 * Y + P);
        expect.soft((m.unipay ?? Infinity) < m.subtotal, 'el Subtotal con Unipay es menor que el Subtotal').toBe(true);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('015')} · Los subtotales se recalculan al aumentar la cantidad de un ítem Unipay [Guest] (${sufijo})`, async ({ browser }) => {
        const cp = id('015');
        await carroPropio(browser, [['SKU_UNIPAY_001', 1], ['SKU_VALID_001', 1]]);
        await exigirSubtotalUnipay();
        const { X, Y } = await preciosUnitarios();
        const antes = await montos();
        await carro().capturarEvidencia(cp, 3, 'subtotales antes de sumar', { elemento: tarjeta() });
        const url = page.url();
        await page.getByRole('button', { name: `Sumar ${nombres.SKU_UNIPAY_001}`, exact: true }).locator('visible=true').first().click();
        await expect.poll(async () => (await montos()).subtotal, { timeout: 30000, message: '«Subtotal» se recalcula' }).not.toBe(antes.subtotal);
        await page.waitForTimeout(1500);
        const despues = await montos();
        test.info().annotations.push({ type: 'montos', description: `X=${X} Y=${Y} · antes ${JSON.stringify(antes)} · después ${JSON.stringify(despues)}` });
        await carro().capturarEvidencia(cp, 5, 'subtotales tras sumar una unidad', { elemento: tarjeta() });
        expect.soft(page.url(), 'sin recargar ni salir del carro').toBe(url);
        expect.soft(despues.subtotal - antes.subtotal, '«Subtotal» aumenta en X').toBe(X);
        expect.soft((despues.unipay ?? 0) - (antes.unipay ?? 0), '«Subtotal con Unipay» aumenta en Y').toBe(Y);
        await expect.soft(lineaUnipay(), 'la línea «Subtotal con Unipay» sigue visible').toBeVisible();
        await carro().capturarEvidencia(cp);
      });

      test(`${id('017')} · Al eliminar el único ítem Unipay desaparece Subtotal con Unipay [Guest] (${sufijo})`, async ({ browser }) => {
        const cp = id('017');
        await carroPropio(browser, [['SKU_UNIPAY_001', 1], ['SKU_VALID_001', 1]]);
        await exigirSubtotalUnipay();
        const { P } = await preciosUnitarios();
        await expect(lineaUnipay(), 'precondición del paso 3: se muestra «Subtotal con Unipay»').toBeVisible();
        await carro().capturarEvidencia(cp, 3, 'tarjeta con «Subtotal con Unipay»', { elemento: tarjeta() });
        const url = page.url();
        await page.getByRole('button', { name: `Eliminar ${nombres.SKU_UNIPAY_001}`, exact: true }).locator('visible=true').first().click();
        await expect(shelf('SKU_UNIPAY_001'), '{SKU_UNIPAY_001} sale del carro').toHaveCount(0, { timeout: 30000 });
        await page.waitForTimeout(1500);
        const m = await montos();
        test.info().annotations.push({ type: 'montos', description: `P=${P} · tarjeta ${JSON.stringify(m)}` });
        await carro().capturarEvidencia(cp, 5, 'tarjeta tras eliminar el ítem Unipay', { elemento: tarjeta() });
        expect.soft(page.url(), 'sin recargar ni salir del carro').toBe(url);
        await expect.soft(tarjeta().getByText(/subtotal con unipay/i), 'desaparece «Subtotal con Unipay»').toHaveCount(0);
        expect.soft(m.subtotal, '«Subtotal» = el monto de {SKU_VALID_001}').toBe(P);
        await carro().capturarEvidencia(cp);
      });

      test(`${id('016')} · Sin ítems con descuento Unipay no se muestra Subtotal con Unipay [Guest] (${sufijo})`, async ({ browser }) => {
        const cp = id('016');
        await carroPropio(browser, [['SKU_VALID_001', 2]]);
        const t = tarjeta();
        await carro().capturarEvidencia(cp, 3, 'tarjeta de subtotales', { elemento: t });
        await expect.soft(t.getByText(/^subtotal$/i).first(), 'línea «Subtotal»').toBeVisible();
        expect.soft(pesos(await carro().subtotal.innerText()), 'monto del Subtotal').toBeGreaterThan(0);
        await expect.soft(t.getByText(/subtotal con unipay/i), 'sin «Subtotal con Unipay»').toHaveCount(0);
        await carro().capturarEvidencia(cp);
      });
    });
  }
});
