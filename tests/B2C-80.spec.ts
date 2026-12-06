import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { exigir } from './support/precondicion';
import type { LoadedTestData } from './support/testData';
import { BannerPromoLateral, ConfigBPL, rutaDestino } from './pages/BannerPromoLateral';

/**
 * B2C-80 — Banner Promo lateral + Slider de banners (BPL), en la landing de prueba
 * `{PAGINA_BANNER_PROMO_LATERAL}` (`/pages/lptestbanner`).
 *
 * El componente no está en el Home de DEV; QA arma en esa landing, con Page Designer, cada estado
 * que piden los casos (slider válido, imagen rota, sin "Mostrar todo"…). Por eso **cada caso
 * empieza comprobando en `#mobify-data` que la landing está en el estado que necesita**: si no,
 * termina con `PRECONDICION_NO_DISPONIBLE` en vez de dar un veredicto sobre otra configuración.
 *
 * Convención de la corrida: una imagen "rota" es una URL externa válida en forma que apunta a un
 * archivo que no existe y cuyo nombre contiene `qa-imagen-rota`; así el caso la reconoce en la
 * config publicada sin depender del orden en que se armó.
 */

const ROTA = /qa-imagen-rota/i;

/** El valor de un token que la fila declara; sin valor, el caso no tiene data. */
function tk(testData: LoadedTestData, clave: string): string {
  const v = token(testData, clave);
  exigir(v, `{${clave}} no tiene valor en el Excel de data`);
  return v;
}

async function abrirBPL(page: Page, testData: LoadedTestData) {
  const bpl = new BannerPromoLateral(page);
  const config = await bpl.abrir(tk(testData, 'PAGINA_BANNER_PROMO_LATERAL'));
  test.info().annotations.push({
    type: 'config',
    description: `BPL ${config.id} · ${config.banners.length} Banner Item(s) · región: ${config.componentesRegion.map((c) => c.typeId).join(', ') || 'vacía'} · showAll=${config.showAllUrl ? 'sí' : 'no'} · main=${config.mainImagen.split('/').pop()}`,
  });
  return { bpl, config };
}

/** El slider válido que usan los casos de presentación, navegación y redirección. */
function exigirSliderValido(c: ConfigBPL) {
  exigir(c.banners.length >= 3, `la landing no tiene al menos 3 Banner Item en el slider (tiene ${c.banners.length})`);
  exigir(c.mainImagen && !ROTA.test(c.mainImagen) && c.mainLink, 'el banner principal no tiene imagen válida y enlace');
  exigir(c.banners.every((b) => b.imagen && !ROTA.test(b.imagen) && b.link), 'algún banner del slider no tiene imagen válida o enlace');
}

/**
 * Un Banner Item sin Alt text configurado. Con el campo vacío en Page Designer, el backend publica
 * `altText: "Banner"` por defecto (comprobado 2026-12-04), así que ese literal también cuenta como vacío.
 */
const sinAlt = (b: { alt: string }) => !b.alt || /^banner$/i.test(b.alt.trim());

/** Espera la navegación a la ruta del token y la devuelve para la evidencia. */
async function esperarDestino(page: Page, esperado: string) {
  const ruta = rutaDestino(esperado);
  await page.waitForURL((u) => u.pathname.replace(/\/$/, '') === ruta, { timeout: 30000 });
  return ruta;
}

test.describe('B2C-80 — Banner Promo lateral + Slider de banners', () => {
  test.describe('Desktop 1440x900', () => {
    test.use(DESKTOP);

    test('TC-B2C80-D-001 · Presentacion en Desktop: banner principal lateral izquierdo + slider a la derecha, medidas y enlace Mostrar todo (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-001';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      exigirSliderValido(config);
      exigir(config.showAllUrl, 'la landing no tiene "Mostrar todo" configurado');
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 1, 'componente en la landing', { elemento: bpl.root });
      // Paso 2 — título, texto, banner principal, slider y "Mostrar todo".
      await expect(bpl.titulo, 'título').toHaveText(config.titulo);
      await expect(bpl.root.getByText(config.texto), 'texto').toBeVisible();
      await expect(bpl.bannerPrincipal, 'banner principal').toBeVisible();
      await expect(bpl.slider, 'slider de banners').toBeVisible();
      await expect(bpl.mostrarTodo, 'enlace Mostrar todo').toBeVisible();
      // Paso 3 — banner principal a la izquierda (~480x508) y slider a la derecha con 2 + parcial de 240x240.
      const main = (await bpl.bannerPrincipal.boundingBox())!;
      const slider = (await bpl.slider.boundingBox())!;
      const slides = await bpl.medirSlides();
      test.info().annotations.push({ type: 'medidas', description: `principal ${Math.round(main.width)}x${Math.round(main.height)} en x=${Math.round(main.x)} · slider x=${Math.round(slider.x)} · slides ${slides.map((s) => `${s.ancho}x${s.alto}${s.entero ? '' : s.asoma ? '(parcial)' : '(oculto)'}`).join(' ')}` });
      await bpl.pagina.capturarEvidencia(cp, 3, 'medidas del banner principal y del slider', { elemento: bpl.root });
      expect(main.x + main.width, 'el banner principal queda a la izquierda del slider').toBeLessThanOrEqual(slider.x + 2);
      expect(Math.abs(main.width - 480), `ancho del banner principal ${Math.round(main.width)} ≈ 480`).toBeLessThanOrEqual(24);
      expect(Math.abs(main.height - 508), `alto del banner principal ${Math.round(main.height)} ≈ 508`).toBeLessThanOrEqual(25);
      expect(slides.filter((s) => s.entero).length, '2 banners enteros visibles').toBeGreaterThanOrEqual(2);
      expect(slides.some((s) => !s.entero && s.asoma), 'y uno parcial').toBe(true);
      const uno = slides.find((s) => s.entero)!;
      expect(Math.abs(uno.ancho - 240), `ancho de un banner del slider ${uno.ancho} ≈ 240`).toBeLessThanOrEqual(12);
      expect(Math.abs(uno.alto - 240), `alto de un banner del slider ${uno.alto} ≈ 240`).toBeLessThanOrEqual(12);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-D-002 · Deslizamiento del slider con controles de navegacion en Desktop (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-002';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      exigirSliderValido(config);
      await bpl.enfocar();
      const antes = await bpl.desplazamiento();
      const visiblesAntes = (await bpl.medirSlides()).map((s) => s.entero);
      await bpl.pagina.capturarEvidencia(cp, 1, 'slider antes de navegar', { elemento: bpl.root });
      // Paso 2 — clic en el control de navegación.
      await expect(bpl.siguiente, 'control de navegación del slider').toBeVisible();
      await bpl.siguiente.click();
      await page.waitForTimeout(800); // transición del Swiper
      const despues = await bpl.desplazamiento();
      const visiblesDespues = (await bpl.medirSlides()).map((s) => s.entero);
      test.info().annotations.push({ type: 'desplazamiento', description: `${antes}px → ${despues}px` });
      await bpl.pagina.capturarEvidencia(cp, 3, 'slider tras clic en Siguiente', { elemento: bpl.root });
      // Paso 3 — se desplazó y muestra otro set.
      expect(despues, 'el slider se desplazó horizontalmente').not.toBe(antes);
      expect(visiblesDespues, 'muestra otro set de banners').not.toEqual(visiblesAntes);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-D-003 · Clic en el banner principal redirige al enlace configurado (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-003';
      test.setTimeout(180000);
      const destino = tk(testData, 'URL_BANNER_PRINCIPAL');
      const { bpl, config } = await abrirBPL(page, testData);
      exigirSliderValido(config);
      exigir(rutaDestino(config.mainLink) === rutaDestino(destino), `el enlace del banner principal publicado (${rutaDestino(config.mainLink)}) no es {URL_BANNER_PRINCIPAL}`);
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 1, 'banner principal', { elemento: bpl.root });
      await bpl.bannerPrincipal.click();
      const ruta = await esperarDestino(page, destino);
      expect(new URL(page.url()).pathname.replace(/\/$/, ''), 'redirige al enlace del banner principal').toBe(ruta);
      await page.waitForLoadState('domcontentloaded');
      await bpl.pagina.capturarEvidencia(cp, 3, `destino ${ruta}`);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-D-004 · Clic en un banner del slider redirige a la URL configurada (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-004';
      test.setTimeout(180000);
      const destino = tk(testData, 'URL_BANNER_SLIDER');
      const { bpl, config } = await abrirBPL(page, testData);
      exigirSliderValido(config);
      exigir(rutaDestino(config.banners[1].link) === rutaDestino(destino), `el 2.º banner del slider no enlaza a {URL_BANNER_SLIDER} (${rutaDestino(config.banners[1].link)})`);
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 1, 'slider de banners', { elemento: bpl.root });
      // Paso 2 — clic en un banner del slider (el 2.º, el que declara la fila).
      await bpl.enlaceDelBanner(2).click();
      const ruta = await esperarDestino(page, destino);
      expect(new URL(page.url()).pathname.replace(/\/$/, ''), 'redirige a la URL de ese banner').toBe(ruta);
      await page.waitForLoadState('domcontentloaded');
      await bpl.pagina.capturarEvidencia(cp, 3, `destino ${ruta}`);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-D-005 · Clic en Mostrar todo redirige al destino configurado (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-005';
      test.setTimeout(180000);
      const destino = tk(testData, 'URL_MOSTRAR_TODO');
      const { bpl, config } = await abrirBPL(page, testData);
      exigirSliderValido(config);
      exigir(config.showAllUrl && rutaDestino(config.showAllUrl) === rutaDestino(destino), 'el "Mostrar todo" publicado no es {URL_MOSTRAR_TODO}');
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 1, 'enlace Mostrar todo', { elemento: bpl.root });
      await bpl.mostrarTodo.click();
      const ruta = await esperarDestino(page, destino);
      expect(new URL(page.url()).pathname.replace(/\/$/, ''), 'redirige al listado de Mostrar todo').toBe(ruta);
      await page.waitForLoadState('domcontentloaded');
      await bpl.pagina.capturarEvidencia(cp, 3, `destino ${ruta}`);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-D-006 · Componente no se renderiza si falta la imagen o el enlace del banner principal (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-006';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      // Paso 1 — el componente sin imagen (o sin enlace) del banner principal.
      exigir(!config.mainImagen || !config.mainLink, 'el banner principal publicado tiene imagen y enlace');
      exigir(config.banners.length >= 2, 'el slider no tiene 2 banners (el caso aísla la falta del banner principal)');
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await bpl.pagina.capturarEvidencia(cp, 2, 'landing con el banner principal sin imagen');
      // Paso 3 — el componente no se renderiza.
      await expect(bpl.root.locator('img, a, h1, h2, h3, p, .swiper'), 'el componente no se renderiza').toHaveCount(0);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-D-007 · Componente no se renderiza si el slider tiene menos de 2 banners configurados (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-007';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      // Paso 1 — el componente con menos de 2 banners en el slider.
      exigir(config.banners.length < 2, `el slider publicado tiene ${config.banners.length} Banner Item`);
      exigir(config.mainImagen && config.mainLink, 'el banner principal no está completo (el caso aísla el mínimo de banners)');
      await bpl.root.scrollIntoViewIfNeeded().catch(() => {});
      await bpl.pagina.capturarEvidencia(cp, 2, `landing con ${config.banners.length} banners en el slider`);
      // Paso 3 — el componente no se renderiza.
      await expect(bpl.root.locator('img, a, h1, h2, h3, p, .swiper'), 'el componente no se renderiza').toHaveCount(0);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-D-008 · Banner del slider con imagen rota muestra \'imagen no disponible\', el resto sigue funcionando (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-008';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      exigir(config.banners.length >= 3 && ROTA.test(config.banners[1].imagen), 'el 2.º banner del slider no tiene la imagen rota de QA');
      exigir(config.banners.filter((b, i) => i !== 1).every((b) => b.imagen && !ROTA.test(b.imagen)), 'otro banner del slider también tiene la imagen rota');
      await bpl.enfocar();
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      const slides = await bpl.medirSlides();
      test.info().annotations.push({ type: 'slides', description: slides.map((s, i) => `${i + 1}:${s.noDisponible ? 'no disponible' : s.imagenCargada ? 'ok' : 'sin imagen'}`).join(' ') });
      await bpl.pagina.capturarEvidencia(cp, 3, '2.º banner con imagen rota', { elemento: bpl.root });
      expect(slides[1].noDisponible, 'el banner con imagen rota muestra "imagen no disponible"').toBe(true);
      expect(slides.filter((s, i) => i !== 1).every((s) => s.imagenCargada), 'el resto de los banners se muestra').toBe(true);
      const antes = await bpl.desplazamiento();
      await bpl.siguiente.click();
      await page.waitForTimeout(800);
      expect(await bpl.desplazamiento(), 'el slider sigue funcionando (se desplaza)').not.toBe(antes);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-D-009 · Error en la carga de la imagen del banner principal muestra \'imagen no disponible\', el resto sigue funcionando (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-009';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      exigir(ROTA.test(config.mainImagen) && config.mainLink, 'el banner principal no tiene la imagen rota de QA con su enlace');
      exigir(config.banners.length >= 2 && config.banners.every((b) => !ROTA.test(b.imagen)), 'el slider no está completo con imágenes válidas');
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 3, 'banner principal con imagen rota', { elemento: bpl.root });
      // Paso 3 — "imagen no disponible" en el principal; título, texto y slider siguen.
      await expect(bpl.root.getByText(/imagen no disponible/i).first(), 'el banner principal muestra "imagen no disponible"').toBeVisible();
      await expect(bpl.titulo, 'título').toBeVisible();
      await expect(bpl.root.getByText(config.texto), 'texto').toBeVisible();
      await expect(bpl.slider, 'slider').toBeVisible();
      const antes = await bpl.desplazamiento();
      await bpl.siguiente.click();
      await page.waitForTimeout(800);
      expect(await bpl.desplazamiento(), 'el slider funciona (se desplaza)').not.toBe(antes);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-D-010 · Atributo opcional faltante (Alt text o Mostrar todo) se omite sin afectar el resto del componente (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-010';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      exigir(!config.showAllUrl, 'la landing tiene "Mostrar todo" configurado');
      exigir(config.banners.length >= 2 && config.banners.some(sinAlt), 'ningún banner del slider está sin Alt text');
      exigir(config.mainImagen && !ROTA.test(config.mainImagen), 'el banner principal no está completo');
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 2, 'componente sin Mostrar todo ni Alt', { elemento: bpl.root });
      // Paso 3 — no hay "Mostrar todo" ni espacio/placeholder; el banner sin Alt no muestra texto alternativo.
      await expect(bpl.mostrarTodo, 'no se muestra "Mostrar todo"').toHaveCount(0);
      await expect(bpl.root.getByText(/mostrar todo|undefined|null/i), 'ni placeholder').toHaveCount(0);
      const slides = await bpl.medirSlides();
      const iSinAlt = config.banners.findIndex(sinAlt);
      test.info().annotations.push({ type: 'alt', description: slides.map((s, i) => `${i + 1}:${JSON.stringify(s.alt)}`).join(' ') });
      expect(slides[iSinAlt].alt ?? '', 'el banner sin Alt text no muestra un texto alternativo inventado').toMatch(/^$|^banner/i);
      // Paso 4 — el resto se muestra.
      await expect(bpl.titulo, 'título').toBeVisible();
      await expect(bpl.root.getByText(config.texto), 'texto').toBeVisible();
      await expect(bpl.bannerPrincipal, 'banner principal').toBeVisible();
      expect(slides.every((s) => s.imagenCargada), 'el slider muestra sus banners').toBe(true);
      await bpl.pagina.capturarEvidencia(cp);
    });
  });

  // D-011 es un TC de Desktop (motor DESKTOP_BROWSER) que declara viewport Mobile 390x844.
  test.describe('Desktop (viewport Mobile 390x844)', () => {
    test.use(MOBILE);

    test('TC-B2C80-D-011 · Imagen Mobile de un banner del slider no configurada: fallback a la imagen Desktop en viewport Mobile (Desktop)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-D-011';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      const i = config.banners.findIndex((b) => b.imagen && !ROTA.test(b.imagen) && !b.imagenMobile);
      exigir(i >= 0, 'ningún banner del slider tiene imagen Desktop sin imagen Mobile');
      const archivo = config.banners[i].imagen.split('/').pop()!.split('?')[0];
      await bpl.enfocar();
      await bpl.llevarAlBanner(i + 1);
      await page.waitForTimeout(500);
      const slides = await bpl.medirSlides();
      test.info().annotations.push({ type: 'fallback', description: `banner ${i + 1}: esperado ${archivo}, pintado ${slides[i].src.split('/').pop()}` });
      await bpl.pagina.capturarEvidencia(cp, 3, `banner ${i + 1} sin imagen Mobile`, { elemento: bpl.root });
      expect(slides[i].imagenCargada, 'el banner muestra una imagen').toBe(true);
      expect(slides[i].src, 'la imagen es la Desktop (fallback)').toContain(archivo);
      await bpl.pagina.capturarEvidencia(cp);
    });
  });

  test.describe('Mobile 390x844', () => {
    test.use(MOBILE);

    test('TC-B2C80-M-001 · Presentacion en Mobile: banner principal arriba + slider debajo, medidas y enlace Mostrar todo (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-M-001';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      exigirSliderValido(config);
      exigir(config.showAllUrl, 'la landing no tiene "Mostrar todo" configurado');
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 1, 'componente en la landing', { elemento: bpl.root });
      await expect(bpl.titulo, 'título').toHaveText(config.titulo);
      await expect(bpl.root.getByText(config.texto), 'texto').toBeVisible();
      await expect(bpl.bannerPrincipal, 'banner principal').toBeVisible();
      await expect(bpl.slider, 'slider de banners').toBeVisible();
      await expect(bpl.mostrarTodo, 'enlace Mostrar todo').toBeVisible();
      const main = (await bpl.bannerPrincipal.boundingBox())!;
      const slider = (await bpl.slider.boundingBox())!;
      const slides = await bpl.medirSlides();
      test.info().annotations.push({ type: 'medidas', description: `principal ${Math.round(main.width)}x${Math.round(main.height)} en y=${Math.round(main.y)} · slider y=${Math.round(slider.y)} · slides ${slides.map((s) => `${s.ancho}x${s.alto}${s.entero ? '' : s.asoma ? '(parcial)' : '(oculto)'}`).join(' ')}` });
      await bpl.pagina.capturarEvidencia(cp, 3, 'medidas del banner principal y del slider', { elemento: bpl.root });
      expect(main.y + main.height, 'el banner principal queda arriba del slider').toBeLessThanOrEqual(slider.y + 2);
      expect(Math.abs(main.width - 358), `ancho del banner principal ${Math.round(main.width)} ≈ 358`).toBeLessThanOrEqual(18);
      expect(Math.abs(main.height - 150), `alto del banner principal ${Math.round(main.height)} ≈ 150`).toBeLessThanOrEqual(10);
      expect(slides.filter((s) => s.entero).length, '2 banners enteros visibles').toBeGreaterThanOrEqual(2);
      expect(slides.some((s) => !s.entero && s.asoma), 'y uno parcial').toBe(true);
      const uno = slides.find((s) => s.entero)!;
      expect(Math.abs(uno.ancho - 165), `ancho de un banner del slider ${uno.ancho} ≈ 165`).toBeLessThanOrEqual(10);
      expect(Math.abs(uno.alto - 280), `alto de un banner del slider ${uno.alto} ≈ 280`).toBeLessThanOrEqual(14);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-M-002 · Deslizamiento tactil del slider en Mobile (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-M-002';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      exigirSliderValido(config);
      await bpl.enfocar();
      const antes = await bpl.desplazamiento();
      await bpl.pagina.capturarEvidencia(cp, 1, 'slider antes de deslizar', { elemento: bpl.root });
      // Paso 2 — deslizar con el dedo.
      await bpl.deslizar();
      await page.waitForTimeout(800);
      const despues = await bpl.desplazamiento();
      test.info().annotations.push({ type: 'desplazamiento', description: `${antes}px → ${despues}px` });
      await bpl.pagina.capturarEvidencia(cp, 2, 'slider tras deslizar', { elemento: bpl.root });
      expect(despues, 'el slider se desplaza mostrando más banners').toBeLessThan(antes);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-M-003 · Verificar que tocar el banner principal abre su enlace configurado [Mobile] [Guest] (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-M-003';
      test.setTimeout(180000);
      const destino = tk(testData, 'URL_BANNER_PRINCIPAL');
      const { bpl, config } = await abrirBPL(page, testData);
      exigirSliderValido(config);
      exigir(rutaDestino(config.mainLink) === rutaDestino(destino), 'el enlace del banner principal publicado no es {URL_BANNER_PRINCIPAL}');
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 1, 'banner principal', { elemento: bpl.root });
      await bpl.bannerPrincipal.click();
      const ruta = await esperarDestino(page, destino);
      expect(new URL(page.url()).pathname.replace(/\/$/, ''), 'abre {URL_BANNER_PRINCIPAL}').toBe(ruta);
      await page.waitForLoadState('domcontentloaded');
      await bpl.pagina.capturarEvidencia(cp, 2, `destino ${ruta}`);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-M-004 · Verificar que tocar un banner del slider abre la URL configurada para ese banner [Mobile] [Guest] (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-M-004';
      test.setTimeout(180000);
      const destino = tk(testData, 'URL_BANNER_SLIDER');
      const { bpl, config } = await abrirBPL(page, testData);
      exigirSliderValido(config);
      exigir(rutaDestino(config.banners[1].link) === rutaDestino(destino), 'el 2.º banner del slider no enlaza a {URL_BANNER_SLIDER}');
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 1, 'slider de banners', { elemento: bpl.root });
      await bpl.enlaceDelBanner(2).click();
      const ruta = await esperarDestino(page, destino);
      expect(new URL(page.url()).pathname.replace(/\/$/, ''), 'abre {URL_BANNER_SLIDER}').toBe(ruta);
      await page.waitForLoadState('domcontentloaded');
      await bpl.pagina.capturarEvidencia(cp, 2, `destino ${ruta}`);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-M-005 · Verificar que tocar "Mostrar todo" abre el destino configurado [Mobile] [Guest] (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-M-005';
      test.setTimeout(180000);
      const destino = tk(testData, 'URL_MOSTRAR_TODO');
      const { bpl, config } = await abrirBPL(page, testData);
      exigirSliderValido(config);
      exigir(config.showAllUrl && rutaDestino(config.showAllUrl) === rutaDestino(destino), 'el "Mostrar todo" publicado no es {URL_MOSTRAR_TODO}');
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 1, 'enlace Mostrar todo', { elemento: bpl.root });
      await bpl.mostrarTodo.click();
      const ruta = await esperarDestino(page, destino);
      expect(new URL(page.url()).pathname.replace(/\/$/, ''), 'abre {URL_MOSTRAR_TODO}').toBe(ruta);
      await page.waitForLoadState('domcontentloaded');
      await bpl.pagina.capturarEvidencia(cp, 2, `destino ${ruta}`);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-M-006 · Verificar que un banner del slider con imagen Mobile rota muestra "imagen no disponible" y el resto del slider funciona [Mobile] [Guest] (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-M-006';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      exigir(config.banners.length >= 3 && ROTA.test(config.banners[1].imagenMobile || config.banners[1].imagen), 'el 2.º banner del slider no tiene la imagen Mobile rota de QA');
      exigir(config.banners[2].link, 'el 3.er banner no tiene enlace');
      await bpl.enfocar();
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      const slides = await bpl.medirSlides();
      test.info().annotations.push({ type: 'slides', description: slides.map((s, i) => `${i + 1}:${s.noDisponible ? 'no disponible' : s.imagenCargada ? 'ok' : 'sin imagen'}`).join(' ') });
      await bpl.pagina.capturarEvidencia(cp, 2, '2.º banner con imagen Mobile rota', { elemento: bpl.root });
      // Paso 2 — el 2.º banner muestra "imagen no disponible"; los demás se ven.
      expect(slides[1].noDisponible, 'el 2.º banner muestra "imagen no disponible"').toBe(true);
      expect(slides.filter((s, i) => i !== 1).every((s) => s.imagenCargada), 'los demás banners se muestran').toBe(true);
      // Paso 3 — desliza y toca el 3.er banner: abre su URL configurada.
      const antes = await bpl.desplazamiento();
      await bpl.deslizar();
      await page.waitForTimeout(800);
      expect(await bpl.desplazamiento(), 'el slider se desliza').toBeLessThan(antes);
      await bpl.pagina.capturarEvidencia(cp, 3, 'slider deslizado', { elemento: bpl.root });
      const destino = config.banners[2].link;
      await bpl.enlaceDelBanner(3).click();
      const ruta = await esperarDestino(page, destino);
      expect(new URL(page.url()).pathname.replace(/\/$/, ''), 'el 3.er banner abre su URL configurada').toBe(ruta);
      await bpl.pagina.capturarEvidencia(cp);
    });

    test('TC-B2C80-M-007 · Verificar que si la imagen Mobile del banner principal no carga se muestra "imagen no disponible" y el resto del componente funciona [Mobile] [Guest] (Mobile)', async ({ page, testData }) => {
      const cp = 'TC-B2C80-M-007';
      test.setTimeout(180000);
      const { bpl, config } = await abrirBPL(page, testData);
      exigir(ROTA.test(config.mainImagenMobile || config.mainImagen) && config.mainLink, 'el banner principal no tiene la imagen Mobile rota de QA con su enlace');
      exigir(config.banners.length >= 2 && config.banners.every((b) => !ROTA.test(b.imagenMobile || b.imagen)), 'el slider no está completo con imágenes válidas');
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await bpl.enfocar();
      await bpl.pagina.capturarEvidencia(cp, 2, 'banner principal con imagen Mobile rota', { elemento: bpl.root });
      await expect(bpl.root.getByText(/imagen no disponible/i).first(), 'el banner principal muestra "imagen no disponible"').toBeVisible();
      // Paso 3 — título, texto y slider aparecen y el slider se desliza.
      await expect(bpl.titulo, 'título').toBeVisible();
      await expect(bpl.root.getByText(config.texto), 'texto').toBeVisible();
      await expect(bpl.slider, 'slider').toBeVisible();
      const antes = await bpl.desplazamiento();
      await bpl.deslizar();
      await page.waitForTimeout(800);
      expect(await bpl.desplazamiento(), 'el slider se desliza').toBeLessThan(antes);
      await bpl.pagina.capturarEvidencia(cp, 3, 'slider deslizado', { elemento: bpl.root });
      await bpl.pagina.capturarEvidencia(cp);
    });
  });
});
