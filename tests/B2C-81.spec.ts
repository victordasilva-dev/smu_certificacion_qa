import { Locator, Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { capturarEvidencia } from './support/evidencia';

/**
 * B2C-81 — Módulo Bomba con Banners. Cada variante es un componente de la página de prueba
 * `qa-bomba-banners` (Page Designer), con id `qa-bomba-<letra>`:
 * a logo+slider (6) · b fondo+slider · c logo+único · d fondo+único · e sin logo · f slider con 1 ·
 * g único sin enlace · h tipos inválidos · i sin opcionales · j imagen rota · k único sin imagen Mobile.
 */
async function abrir(page: Page, v: string, cp: string): Promise<Locator> {
  await page.goto(`/pages/qa-bomba-v3?qa=${Date.now()}`);
    const a = page.locator('[id="qa-bomba3-a"]');
  await expect(a, 'la página de prueba carga').toContainText(/segundos/i, { timeout: 60000 });
  const cookies = page.getByRole('button', { name: /^rechazar todas$/i });
  await cookies.waitFor({ timeout: 12000 }).then(() => cookies.click()).catch(() => undefined);
  const comp = page.locator(`[id="qa-bomba3-${v}"]`);
  await comp.scrollIntoViewIfNeeded().catch(() => undefined);
  await page.waitForTimeout(3000);
  await capturarEvidencia(page, cp, 1, `variante ${v}`);
  return comp;
}
const caja = async (l: Locator) => (await l.boundingBox())!;
const logo = (c: Locator) => c.locator('img[src*="bomba_vivo"]').first();
const reloj = (c: Locator) => c.getByText(/^segundos$/i).first();
const banners = (c: Locator) => c.locator('img[src*="banner-"], img[src*="cob-"], img[src*="cb-hero-filete"]');
const fondo = (c: Locator) => c.locator('img[src*="cb-hero-figma"], img[src*="cob-parrilla"]').first();
const destino = async (page: Page, ruta: RegExp) =>
  expect.poll(() => new URL(page.url()).pathname, { timeout: 30000, message: 'redirige a la URL configurada' }).toMatch(ruta);

async function badgeArribaDerecha(c: Locator) {
  await expect(reloj(c), 'bomba badge con contador').toBeVisible();
  const [k, t] = [await caja(c), await caja(reloj(c))];
  expect(t.x, 'badge a la derecha').toBeGreaterThan(k.x + k.width / 2);
  expect(t.y - k.y, 'badge arriba').toBeLessThan(k.height / 2);
}
async function logoIzquierda(c: Locator) {
  await expect(logo(c), 'logo visible').toBeVisible();
  const [k, l] = [await caja(c), await caja(logo(c))];
  expect(l.x + l.width / 2, 'logo en la zona izquierda').toBeLessThan(k.x + k.width * 0.6);
}
async function fondoCompleto(c: Locator) {
  await expect(fondo(c)).toBeVisible();
  const [k, f] = [await caja(c), await caja(fondo(c))];
  expect(f.width, 'la imagen de fondo cubre el ancho').toBeGreaterThan(k.width - 4);
  expect(f.height, 'la imagen de fondo cubre el alto').toBeGreaterThan(k.height - 4);
}
async function unicoBajoBadge(c: Locator) {
  const img = c.locator('a img[src*="cob-ocasion"], a img[src*="banner-milka"]').first();
  await expect(img, 'imagen del banner único').toBeVisible();
  expect((await caja(img)).y, 'debajo del bomba badge').toBeGreaterThanOrEqual((await caja(reloj(c))).y);
}
async function deslizable(c: Locator) {
  await expect(banners(c).first()).toBeVisible();
  return async () => Math.round((await caja(banners(c).first())).x);
}

test.describe('B2C-81 — Módulo Bomba con Banners', () => {
  test.beforeEach(() => test.setTimeout(150000));
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C81-D-001 · Estructura común del componente (Desktop)', async ({ page }) => {
      const c = await abrir(page, 'a', 'TC-B2C81-D-001');
      const ancho = await page.evaluate(() => document.documentElement.clientWidth);
      expect((await caja(c)).width, 'el fondo ocupa el ancho total').toBeGreaterThanOrEqual(ancho - 2);
      await badgeArribaDerecha(c);
      await logoIzquierda(c);
      await expect(banners(c).first(), 'sección de contenido').toBeVisible();
      const marca = await caja(page.locator('header [aria-label="Unimarc"], header img[alt="Unimarc"]').locator('visible=true').first());
      const primero = await caja(banners(c).first());
      console.log(`[TC-B2C81-D-001] header x=${marca.x} contenido x=${primero.x}`);
      await capturarEvidencia(page, 'TC-B2C81-D-001');
      expect(Math.abs(primero.x - marca.x), 'contenido alineado con el padding del Header').toBeLessThanOrEqual(4);
    });
    for (const [n, v, t] of [['002', 'a', 'T5 Logo + slider'], ['003', 'b', 'T5 Imagen de fondo + slider'], ['004', 'c', 'T6 Logo + banner único'], ['005', 'd', 'T6 Imagen de fondo + banner único']] as const) {
      test(`TC-B2C81-D-${n} · Presentación ${t} (Desktop)`, async ({ page }) => {
        const cp = `TC-B2C81-D-${n}`;
        const c = await abrir(page, v, cp);
        if (v === 'a' || v === 'c') await logoIzquierda(c);
        else await fondoCompleto(c);
        await badgeArribaDerecha(c);
        if (v === 'a' || v === 'b') expect(await banners(c).count(), 'slider de banners').toBeGreaterThanOrEqual(2);
        else await unicoBajoBadge(c);
        await capturarEvidencia(page, cp);
      });
    }
    test('TC-B2C81-D-006 · Slider con controles de navegación (Desktop)', async ({ page }) => {
      const c = await abrir(page, 'a', 'TC-B2C81-D-006');
      const x = await deslizable(c);
      const antes = await x();
      await c.locator('.swiper-button-next').first().click();
      await page.waitForTimeout(2000);
      await capturarEvidencia(page, 'TC-B2C81-D-006', 2, 'despues de avanzar');
      expect(await x(), 'el slider se desplaza').toBeLessThan(antes - 50);
      await capturarEvidencia(page, 'TC-B2C81-D-006');
    });
    test('TC-B2C81-D-021 · El contador disminuye en tiempo real (Desktop)', async ({ page }) => {
      const c = await abrir(page, 'a', 'TC-B2C81-D-021');
      await expect(reloj(c)).toBeVisible();
      const segundos = async () => {
        const n = (await c.innerText()).match(/(\d+)[\s:]*d[ií]as[\s:]*(\d+)[\s:]*horas[\s:]*(\d+)[\s:]*minutos[\s:]*(\d+)[\s:]*segundos/i);
        expect(n, 'el contador muestra días, horas, minutos y segundos').not.toBeNull();
        const [d, h, m, seg] = n!.slice(1).map(Number);
        return d * 86400 + h * 3600 + m * 60 + seg;
      };
      const antes = await segundos();
      await capturarEvidencia(page, 'TC-B2C81-D-021', 2, 'contador al inicio');
      await page.waitForTimeout(10000);
      const despues = await segundos();
      await capturarEvidencia(page, 'TC-B2C81-D-021', 3, 'contador 10 segundos despues');
      test.info().annotations.push({ type: 'contador', description: `bajo ${antes - despues} s` });
      expect(antes - despues, 'baja unos 10 segundos sin recargar').toBeGreaterThanOrEqual(9);
      expect(antes - despues).toBeLessThanOrEqual(13);
      await capturarEvidencia(page, 'TC-B2C81-D-021');
    });

    test('TC-B2C81-D-022 · Slider con 10 banners navega hasta el último (Desktop)', async ({ page }) => {
      const cp = 'TC-B2C81-D-022';
      await abrir(page, 'a', cp);
      const slider = page.locator('main .swiper').filter({ has: page.locator('img[alt="QA12 banner 10"]') });
      await slider.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2000);
      await expect(slider.locator('.swiper-slide'), '10 banners').toHaveCount(10);
      await capturarEvidencia(page, cp, 2, 'slider con 10 banners, inicio');
      // El botón de avance está junto al swiper (no dentro): se toma el del primer ancestro que lo tiene.
      const siguiente = slider
        .locator('xpath=ancestor::*[.//*[contains(@class,"swiper-button-next") or @aria-label="Siguiente" or contains(@aria-label,"ext")]][1]')
        .locator('.swiper-button-next, [aria-label="Siguiente"], [aria-label*="ext"]')
        .first();
      await expect(siguiente, 'control de avance').toBeAttached();
      await siguiente.scrollIntoViewIfNeeded();
      for (let i = 0; i < 12 && (await siguiente.isVisible().catch(() => false)) && (await siguiente.isEnabled()); i++) {
        await siguiente.click({ timeout: 5000 }).catch(() => undefined);
        await page.waitForTimeout(900);
      }
      const ultimo = slider.locator('img[alt="QA12 banner 10"]');
      await ultimo.scrollIntoViewIfNeeded();
      await expect(ultimo, 'se llega al banner 10').toBeInViewport({ ratio: 0.9 });
      await capturarEvidencia(page, cp, 3, 'final del slider con el banner 10');
      await ultimo.click();
      await destino(page, /\/category\/despensa$/);
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C81-D-023 · El Alt text del banner único llega a la imagen (Desktop)', async ({ page }) => {
      const cp = 'TC-B2C81-D-023';
      await abrir(page, 'a', cp);
      const img = page.locator('main img[alt="Ofertas bomba de la semana"]').first();
      await expect(img, 'la imagen del banner único lleva el alt configurado').toBeAttached({ timeout: 30000 });
      await img.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2500);
      await expect(img).toBeVisible();
      const alt = await img.getAttribute('alt');
      test.info().annotations.push({ type: 'alt', description: String(alt) });
      expect(alt).toBe('Ofertas bomba de la semana');
      await capturarEvidencia(page, cp, 2, 'banner unico con el alt configurado');
      await capturarEvidencia(page, cp);
    });

    test('TC-B2C81-D-007 · El banner único es estático (Desktop)', async ({ page }) => {
      const c = await abrir(page, 'c', 'TC-B2C81-D-007');
      const img = c.locator('a picture img').first();
      await expect(img, 'banner único visible').toBeVisible({ timeout: 20000 });
      const b = await caja(img);
      await expect(c.locator('.swiper, .swiper-button-next'), 'sin controles de slider').toHaveCount(0);
      await page.mouse.move(b.x + b.width * 0.8, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.2, b.y + b.height / 2, { steps: 12 });
      expect(Math.round((await caja(img)).x), 'no se desliza').toBe(Math.round(b.x));
      await page.mouse.move(2, 2);
      await page.mouse.up();
      await badgeArribaDerecha(c);
      await capturarEvidencia(page, 'TC-B2C81-D-007');
    });
    for (const [n, titulo, v, sel, ruta] of [
      ['008', 'Clic en el logo', 'a', 'a:has(img[src*="bomba_vivo"])', /\/category\/carnes$/],
      ['009', 'Clic en un banner del slider', 'a', 'a:has(img[src*="banner-not"])', /\/category\/bebidas-y-licores$/],
      ['010', 'Clic en el banner único', 'c', 'a:has(picture)', /\/category\/quesos-y-fiambres$/],
      ['011', 'Clic en el bomba badge', 'a', 'a:has-text("segundos")', /\/category\/imperdibles$/],
      ['012', 'Clic en Ver todos', 'a', 'a:has-text("Ver todos")', /\/category\/limpieza$/],
    ] as const) {
      test(`TC-B2C81-D-${n} · ${titulo} redirige a su destino (Desktop)`, async ({ page }) => {
        const cp = `TC-B2C81-D-${n}`;
        const c = await abrir(page, v, cp);
        const enlace = c.locator(sel).first();
        await expect(enlace, `${titulo}: el elemento es un enlace`).toBeVisible({ timeout: 10000 });
        await enlace.click();
        await destino(page, ruta);
        await page.waitForTimeout(3000);
        await capturarEvidencia(page, cp);
      });
    }
    test('TC-B2C81-D-013 · La imagen de fondo no es clickable (Desktop)', async ({ page }) => {
      const c = await abrir(page, 'b', 'TC-B2C81-D-013');
      const url = page.url();
      const k = await caja(c);
      await page.mouse.click(k.x + 30, k.y + 30);
      await page.waitForTimeout(3000);
      expect(page.url(), 'sin redirección').toBe(url);
      await capturarEvidencia(page, 'TC-B2C81-D-013');
    });
    for (const [n, v, t] of [['014', 'e', 'falta un atributo requerido'], ['015', 'f', 'slider con menos de 2 banners'], ['016', 'g', 'banner único sin enlace']] as const) {
      test(`TC-B2C81-D-${n} · No se renderiza: ${t} (Desktop)`, async ({ page }) => {
        const cp = `TC-B2C81-D-${n}`;
        const c = await abrir(page, v, cp);
        expect((await c.innerText().catch(() => '')).trim(), 'sin contenido').toBe('');
        await expect(c.locator('img, a'), 'sin imágenes ni enlaces').toHaveCount(0);
        await capturarEvidencia(page, cp);
      });
    }
    test('TC-B2C81-D-017 · Tipos inválidos usan Logo + Slider (Desktop)', async ({ page }) => {
      const c = await abrir(page, 'h', 'TC-B2C81-D-017');
      await logoIzquierda(c);
      await badgeArribaDerecha(c);
      await expect(c.locator('.swiper').first(), 'presentación slider').toBeVisible();
      expect(await banners(c).count()).toBeGreaterThanOrEqual(2);
      await capturarEvidencia(page, 'TC-B2C81-D-017');
    });
    test('TC-B2C81-D-018 · Atributo opcional faltante se omite (Desktop)', async ({ page }) => {
      const c = await abrir(page, 'i', 'TC-B2C81-D-018');
      await expect(c.getByText(/ver todos/i), 'sin "Ver todos"').toHaveCount(0);
      await expect(logo(c)).toBeVisible();
      await expect(c.locator('a:has(img[src*="bomba_vivo"])'), 'logo sin enlace').toHaveCount(0);
      await badgeArribaDerecha(c);
      await capturarEvidencia(page, 'TC-B2C81-D-018', 2, 'sin opcionales');
      await c.locator('a:has(img[src*="banner-milka"])').first().click();
      await destino(page, /\/category\/despensa$/);
      await capturarEvidencia(page, 'TC-B2C81-D-018');
    });
    test('TC-B2C81-D-019 · Imagen rota muestra imagen no disponible (Desktop)', async ({ page }) => {
      const c = await abrir(page, 'j', 'TC-B2C81-D-019');
      await expect(c.getByText(/imagen no disponible/i), 'estado "imagen no disponible"').toBeVisible({ timeout: 20000 });
      await logoIzquierda(c);
      await badgeArribaDerecha(c);
      await capturarEvidencia(page, 'TC-B2C81-D-019', 2, 'imagen no disponible');
      await c.locator('a:has(img[src*="bomba_vivo"])').click();
      await destino(page, /\/category\/carnes$/);
      await capturarEvidencia(page, 'TC-B2C81-D-019');
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use({ ...MOBILE, hasTouch: true });

    test('TC-B2C81-M-001 · Swipe del slider (Mobile)', async ({ page }) => {
      const c = await abrir(page, 'a', 'TC-B2C81-M-001');
      const x = await deslizable(c);
      await banners(c).first().scrollIntoViewIfNeeded();
      const antes = await x();
      const b = await caja(banners(c).first());
      const cdp = await page.context().newCDPSession(page);
      const y = b.y + b.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 320, y }] });
      for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 320 - i * 26, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(2000);
      await capturarEvidencia(page, 'TC-B2C81-M-001', 2, 'despues del swipe');
      expect(await x(), 'el slider se desplaza al deslizar').toBeLessThan(antes - 50);
      await capturarEvidencia(page, 'TC-B2C81-M-001');
    });
    test('TC-B2C81-D-020 · Sin imagen Mobile usa la de Desktop (Mobile)', async ({ page }) => {
      const c = await abrir(page, 'k', 'TC-B2C81-D-020');
      const img = c.locator('a img[src*="cob-ocasion"]').first();
      await expect(img, 'muestra la imagen Desktop').toBeVisible({ timeout: 20000 });
      await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth), { message: 'la imagen carga' }).toBeGreaterThan(0);
      await expect(c.getByText(/imagen no disponible/i)).toHaveCount(0);
      await capturarEvidencia(page, 'TC-B2C81-D-020');
    });
  });
});

/**
 * TC-B2C81-D-024 — el fondo del layout. Los pasos 1 y 3 se hacen en Page Designer (Business Manager,
 * con aprobación del Authenticator): este test cubre los pasos de storefront y se corre una vez por
 * estado, con QA_D024_FASE=color (paso 2, fondo = {COLOR_FONDO_HEX}) o QA_D024_FASE=vacio (paso 4).
 */
test.describe('B2C-81 — Fondo del layout (corrida 2026-12-14)', () => {
  test.use(DESKTOP);
  const fase = process.env.QA_D024_FASE;
  test('TC-B2C81-D-024 · Fondo del layout con color configurado y blanco por defecto (Desktop)', async ({ page, testData }) => {
    test.skip(!fase, 'los pasos de BM se hacen a mano; correr con QA_D024_FASE=color|vacio');
    test.setTimeout(240000);
    const cp = 'TC-B2C81-D-024';
    const hex = fase === 'color' ? (token(testData, 'COLOR_FONDO_HEX') ?? '') : '#FFFFFF';
    expect(hex, '{COLOR_FONDO_HEX} resuelto').toMatch(/^#[0-9a-f]{6}$/i);
    const rgb = (h: string) => `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;
    const c = await abrir(page, 'a', cp);
    // El color se aplica al contenedor del layout: el primer fondo no transparente desde el componente hacia adentro.
    const fondoDelLayout = () => c.evaluate((raiz) => {
      for (const e of [raiz, ...Array.from(raiz.querySelectorAll('*'))]) {
        const b = getComputedStyle(e).backgroundColor;
        if (b && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') return b;
      }
      return 'rgba(0, 0, 0, 0)';
    });
    await expect.poll(fondoDelLayout, { timeout: 30000, message: `fondo del layout ${hex}` }).toBe(rgb(hex));
    test.info().annotations.push({ type: 'fondo', description: `${fase}: ${await fondoDelLayout()}` });
    await expect(logo(c), 'el logo se sigue mostrando').toBeVisible();
    await expect(reloj(c), 'el contador se sigue mostrando').toBeVisible();
    await expect(banners(c).first(), 'el slider se sigue mostrando').toBeVisible();
    await capturarEvidencia(page, cp, fase === 'color' ? 2 : 4, fase === 'color' ? `fondo ${hex} en el storefront` : 'sin color: fondo blanco');
    if (fase === 'vacio') await capturarEvidencia(page, cp);
  });
});
