import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token, LoadedTestData } from '../tests/support/testData';
import type { Plataforma } from '../tests/support/rutasEvidencia';
import { TabBar } from './pages/TabBar';
import { ListadoScreen } from './pages/ListadoScreen';
import { CategoriasModal } from './pages/CategoriasModal';
import { OrdenFiltrosModal } from './pages/OrdenFiltrosModal';
import { FiltroOfertasPanel } from './pages/FiltroOfertasPanel';
import { HomeBannerScreen } from './pages/HomeBannerScreen';
import { HomeScreen } from './pages/HomeScreen';
import { tolerante } from './support/tolerante';
import { arrancarInvitado, invitadoConDireccion, visibleEn } from './support/entregaApp';
import { abrirUrl, nodosPlp, pildoras, pildoraSeleccionada, recorrerGrilla, alInicio, fijarRetiro, tarjetas, bannerSobreTitulo, urlDeCategoria } from './support/plpApp';
import * as disp from './support/dispositivo';
import sharp from 'sharp';

/**
 * B2C-35 — PLP N2/N3 en la app nativa (Android, build v1.0.1, invitado). SP2 Unimarc, 2026-12-02.
 *
 * Las filas dicen "Viewport: App iOS/Android" sin "Plataforma:": se certifica Android e iOS queda
 * Pendiente. "Abrir la PLP de {URL}" se hace con el App Link de la app (support/plpApp.abrirUrl).
 *
 * Sin `test()`: 003 ({HOME_CARRUSEL_N2} = Carrusel_Banner enlaza solo a categorías N1) → Bloqueado
 * Data. 013, 014, 023 (más de 50 productos) y 019, 024–027 (grid y monetización) dependen de data y
 * configuración de BM que se preparan aparte.
 */
const PLATAFORMA = 'Android' as const;
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));

function dato(td: LoadedTestData, nombre: string): string {
  const v = token(td, nombre);
  if (!v) throw new Error(`PRECONDICION_NO_DISPONIBLE: falta {${nombre}} en el Excel de data`);
  return v;
}
const idDe = (url: string) => decodeURIComponent(url.split('/category/')[1]?.split(/[?#]/)[0] ?? '');

/** Abre la PLP de la URL desde una app limpia (invitado) y espera su título. */
async function plpPorUrl(screen: Screen, device: any, bundleId: string, p: Plataforma, url: string, conDatos = true): Promise<ListadoScreen> {
  if (conDatos) await arrancarInvitado(screen, device, bundleId, p);
  await abrirUrl(url);
  const plp = new ListadoScreen(screen, p);
  await tol(() => plp.filtros.waitFor({ state: 'visible', timeout: 45000 }));
  await tol(() => plp.cantidad.waitFor({ state: 'visible', timeout: 45000 }));
  await pausa(2500);
  return plp;
}

/**
 * Espera a que la cabecera de la PLP se asiente: el banner principal se pinta tarde (de 2 a más de
 * 10 s) y empuja el título de y≈264 a y≈631. Devuelve cuando aparece el banner o tras `maxMs`.
 */
async function cabeceraEstable(screen: Screen, plp: ListadoScreen, maxMs = 20000): Promise<void> {
  const fin = Date.now() + maxMs;
  while (Date.now() < fin) {
    const titulo = await plp.titulo();
    const y = (await nodosPlp(screen)).find((x) => x.label === titulo)?.y ?? 0;
    if (y > 500 || (await bannerSobreTitulo(y)).hay) return;
    await pausa(2000);
  }
}

/** Orden de las subcategorías según la API de categorías del storefront (la URL declarada). */
async function hijasSegunElCatalogo(url: string): Promise<string[]> {
  const id = idDe(url);
  const html = await (await fetch(`${url}${url.includes('?') ? '&' : '?'}qa=${Date.now()}`)).text();
  const out: string[] = [];
  for (const m of html.matchAll(/"id":"([a-z0-9_-]+)","name":"([^"]+)"/g)) {
    if (m[1].startsWith(`${id}_`) && m[1].split('_').length === id.split('_').length + 1 && !out.includes(m[2])) out.push(m[2]);
  }
  return out;
}

test.describe(`B2C-35 — PLP N2/N3 en la app (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 900000 });

  test(`TC-B2C35-APP-001 · El menú de categorías abre la PLP N2 [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-001';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const nombre = idDe(url).split('_').pop()!.replace(/-/g, ' ');
    const tabs = await arrancarInvitado(screen, device, bundleId!, p);
    await tol(() => tabs.tapCategorias());
    const modal = await tol(() => new CategoriasModal(screen, p).waitUntilReady());
    await modal.capturarEvidencia(cp, 2, 'menú de categorías');
    await tol(() => screen.getByText(new RegExp(`^${nombre}$`, 'i')).first().tap());
    const plp = new ListadoScreen(screen, p);
    await tol(() => plp.cantidad.waitFor({ state: 'visible', timeout: 45000 }));
    await pausa(2000);
    const titulo = await plp.titulo();
    const productos = (await tarjetas(screen)).length;
    test.info().annotations.push({ type: 'plp', description: `título "${titulo}", ${await plp.cantidad.getText()}, ${productos} tarjetas a la vista` });
    await plp.capturarEvidencia(cp, 3, `PLP ${titulo}`);
    expect(titulo, 'título de la categoría elegida').toMatch(new RegExp(`^${nombre}$`, 'i'));
    expect(productos, 'listado de productos').toBeGreaterThan(0);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-002 · Un banner del Home vinculado a una categoría abre su PLP [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p }) => {
    const cp = 'TC-B2C35-APP-002';
    // Home_Banner: el slide 4 («Leches blancas») enlaza a la N3 lacteos…_leches-y-cremas_leches-blancas;
    // los otros tres enlazan a categorías N1.
    await arrancarInvitado(screen, device, bundleId!, p);
    const home = await tol(() => new HomeScreen(screen, p).waitUntilReady());
    await pausa(5000);
    const banner = new HomeBannerScreen(screen, p);
    await banner.alSlide(4);
    await home.capturarEvidencia(cp, 2, 'Home_Banner, slide «Leches blancas» (enlaza a la N3 Leches blancas)');
    await banner.tocarSlide(4);
    const plp = new ListadoScreen(screen, p);
    await tol(() => plp.cantidad.waitFor({ state: 'visible', timeout: 45000 }));
    await pausa(2000);
    const titulo = await plp.titulo();
    test.info().annotations.push({ type: 'plp', description: `título "${titulo}"` });
    await plp.capturarEvidencia(cp, 3, `PLP ${titulo}`);
    expect(titulo, 'PLP N3 vinculada al banner').toMatch(/^Leches blancas$/i);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-004 · La PLP N2 muestra sus componentes en el orden definido [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-004';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    await cabeceraEstable(screen, plp); // el banner principal carga diferido y empuja el título
    await plp.capturarEvidencia(cp, 3, 'PLP N2');
    const n = await nodosPlp(screen);
    const y = (re: RegExp) => n.filter((x) => re.test(x.label)).sort((a, b) => a.y - b.y)[0]?.y ?? null;
    const titulo = await plp.titulo();
    const yTitulo = y(new RegExp(`^${titulo}$`));
    const yFiltros = y(/^Abrir filtros y ordenamiento$/);
    const ps = await pildoras(screen);
    const yPrimerProducto = (await tarjetas(screen))[0]?.y ?? null;
    const medida = await bannerSobreTitulo(yTitulo ?? 0);
    const banner = medida.caja;
    const ordenar = n.some((x) => /ordenar por/i.test(x.label));
    test.info().annotations.push({ type: 'orden', description: `banner=${banner ? banner.y : 'no'} (${(medida.proporcion * 100).toFixed(0)}% con imagen) título=${yTitulo} filtros=${yFiltros} píldoras=${ps.map((x) => x.label).join(' / ')} (y=${ps[0]?.y}) grilla=${yPrimerProducto} ordenarPor=${ordenar}` });
    if (!banner) throw new Error(`PRECONDICION_NO_DISPONIBLE: la PLP de ${url} no muestra banner principal (la precondición dice que lo tiene)`);
    expect(banner.y, 'banner principal arriba del título').toBeLessThan(yTitulo!);
    expect(yTitulo!, 'título + cantidad antes de Filtros').toBeLessThan(yFiltros!);
    expect(ps[0]?.label, 'píldora "Todo" primero').toMatch(/^tod(o|as)$/i);
    expect(yFiltros! <= ps[0].y + 5, 'píldoras en la fila de Filtros o debajo').toBe(true);
    expect(yPrimerProducto, 'grilla de productos debajo de las píldoras').toBeGreaterThan(ps[0].y);
    expect(ordenar, 'no se muestra el dropdown "Ordenar por"').toBe(false);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-005 · La PLP muestra el título de la categoría y la cantidad de productos [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-005';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const titulo = await plp.titulo();
    const cantidad = await plp.cantidad.getText();
    await plp.capturarEvidencia(cp, 3, `${titulo} · ${cantidad}`);
    const total = (await recorrerGrilla(screen)).size;
    test.info().annotations.push({ type: 'plp', description: `"${titulo}" ${cantidad}; ${total} productos en la grilla` });
    expect(titulo, 'título de la categoría').toMatch(new RegExp(`^${idDe(url).split('_').pop()!.replace(/-/g, ' ')}$`, 'i'));
    expect(Number(cantidad.replace(/\D/g, '')), 'la cantidad corresponde a los productos disponibles').toBe(total);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-006 · El contador se actualiza al cambiar a retiro en tienda [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-006';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const direccion = dato(testData, 'DIRECCION_DESPACHO_001');
    const tienda = dato(testData, 'TIENDA_RETIRO_001');
    const sku = dato(testData, 'SKU_SIN_STOCK_TIENDA');
    await invitadoConDireccion(screen, device, bundleId!, p, direccion);
    let plp = await plpPorUrl(screen, device, bundleId!, p, url, false);
    const antes = await plp.cantidad.getText();
    await plp.capturarEvidencia(cp, 3, `PLP con despacho a ${direccion}: ${antes}`);
    // La PLP no tiene selector de entrega: se cambia desde el Home y se vuelve a la PLP.
    await disp.volver();
    await tol(() => new HomeScreen(screen, p).waitUntilReady());
    await fijarRetiro(screen, p, tienda);
    plp = await plpPorUrl(screen, device, bundleId!, p, url, false);
    const despues = await plp.cantidad.getText();
    const total = (await recorrerGrilla(screen)).size;
    await alInicio(screen);
    await plp.capturarEvidencia(cp, 5, `PLP con retiro en ${tienda}: ${despues}`);
    test.info().annotations.push({ type: 'contador', description: `despacho: ${antes}; retiro ${tienda}: ${despues}; grilla con retiro: ${total}` });
    expect(Number(despues.replace(/\D/g, '')), `la cantidad corresponde a ${tienda}`).toBe(total);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-007 · Las píldoras muestran "Todo" activa y las N3 en el orden de BM [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-007';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const esperado = await hijasSegunElCatalogo(url);
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const sel = await pildoraSeleccionada(screen);
    const vistas: string[] = [];
    for (let i = 0; i < 6; i++) {
      for (const x of await pildoras(screen)) if (!vistas.includes(x.label)) vistas.push(x.label);
      await disp.deslizarFijo(900, 445, 300, 445, 500, { base: [1080, 2280] });
      await pausa(800);
    }
    await disp.deslizarFijo(200, 445, 1000, 445, 300, { base: [1080, 2280] });
    test.info().annotations.push({ type: 'pildoras', description: `app: ${vistas.join(' / ')} | catálogo: ${esperado.join(' / ')} | seleccionada: ${sel.nombre} (${sel.detalle})` });
    await plp.capturarEvidencia(cp, 3, 'píldoras de la PLP N2');
    expect(vistas[0], 'la primera píldora es "Todo"').toMatch(/^tod(o|as)$/i);
    expect(sel.nombre, '"Todo" aparece seleccionada').toMatch(/^tod(o|as)$/i);
    expect(vistas.slice(1), 'las N3 activas en el orden configurado').toEqual(esperado);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-008 · Las píldoras se desplazan horizontalmente sin romper el layout [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-008';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const antes = await nodosPlp(screen);
    const ps0 = await pildoras(screen);
    if (!ps0.some((x) => x.x + x.w > 1040)) throw new Error('PRECONDICION_NO_DISPONIBLE: las píldoras caben en pantalla, no hay desplazamiento que probar');
    await plp.capturarEvidencia(cp, 3, 'píldoras al cargar');
    await disp.deslizarFijo(900, 445, 250, 445, 500, { base: [1080, 2280] });
    await pausa(1200);
    const despues = await nodosPlp(screen);
    const ps1 = await pildoras(screen);
    await plp.capturarEvidencia(cp, 4, 'píldoras desplazadas a la izquierda');
    const pos = (n: typeof antes, re: RegExp) => n.find((x) => re.test(x.label));
    const t0 = pos(antes, new RegExp(`^${await plp.titulo()}$`)); const t1 = pos(despues, new RegExp(`^${t0?.label}$`));
    const f0 = pos(antes, /^Abrir filtros y ordenamiento$/); const f1 = pos(despues, /^Abrir filtros y ordenamiento$/);
    const g0 = (await tarjetas(screen))[0];
    test.info().annotations.push({ type: 'desplazamiento', description: `primera píldora x ${ps0[0]?.x}→${ps1[0]?.x} (${ps0[0]?.label}→${ps1[0]?.label}); título y ${t0?.y}→${t1?.y}; filtros x ${f0?.x}→${f1?.x}; grilla y=${g0?.y}` });
    expect(ps1.map((x) => x.label).join() !== ps0.map((x) => x.label).join() || ps1[0].x < ps0[0].x, 'las píldoras se desplazan').toBe(true);
    expect(t1?.y, 'el título no se mueve').toBe(t0?.y);
    expect(f1?.x, 'el botón de filtros no se mueve').toBe(f0?.x);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-009 · Tocar una píldora N3 navega a su PLP y resetea los filtros [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-009';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const total = await plp.cantidad.getText();
    await tol(() => plp.iconoFiltros.tap());
    const panel = await tol(() => new FiltroOfertasPanel(screen, p).waitUntilReady());
    await panel.abrirMarcas();
    const marca = (await panel.marcas())[0];
    if (!marca) throw new Error('PRECONDICION_NO_DISPONIBLE: el panel de filtros no ofrece marcas');
    await panel.elegirMarca(marca.label);
    await pausa(2500);
    await tol(() => panel.mostrar.tap());
    await pausa(4000);
    const filtrada = await plp.cantidad.getText();
    await plp.capturarEvidencia(cp, 4, `filtro de marca «${marca.label}» aplicado: ${filtrada}`);
    const n3 = (await pildoras(screen)).find((x) => !/^tod(o|as)$/i.test(x.label))!;
    await tol(() => screen.getByLabel(n3.label, { exact: true }).first().tap());
    await pausa(5000);
    const titulo = await plp.titulo();
    const cantidadN3 = await plp.cantidad.getText();
    await plp.capturarEvidencia(cp, 6, `PLP N3 ${titulo}: ${cantidadN3}`);
    await tol(() => plp.iconoFiltros.tap());
    const panel2 = await tol(() => new FiltroOfertasPanel(screen, p).waitUntilReady());
    await pausa(2500);
    const aplicados = (await panel2.nodos()).filter((x) => /filtros aplicados/i.test(x.label) || (x.type === 'CheckBox' && /checked|true/.test(String((x as any).checked))));
    const boton = await panel2.conteoBoton();
    await panel2.capturarEvidencia(cp, 7, 'panel de filtros en la PLP N3');
    test.info().annotations.push({ type: 'filtros', description: `N2 ${total} → filtrada ${filtrada} → N3 «${titulo}» ${cantidadN3}; botón del panel: ${boton}; aplicados: ${aplicados.map((x) => x.label).join(', ') || 'ninguno'}` });
    expect(titulo, 'se muestra la PLP N3').toBe(n3.label);
    expect(Number(cantidadN3.replace(/\D/g, '')), 'el panel no conserva el filtro: el botón muestra todos los productos de la N3').toBe(boton ?? -1);
    expect(aplicados.map((x) => x.label), 'sin filtros aplicados').toEqual([]);
    await panel2.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-010 · Una PLP N2 sin N3 muestra las categorías hermanas [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-010';
    const nombre = dato(testData, 'CATEGORY_N2_WO_SUB');
    // El token trae el nombre; la URL es la del id de esa N2 en el catálogo (detergente, hija de Limpieza).
    const base = dato(testData, 'BASE_URL').replace(/\/$/, '');
    const url = `${base}/category/${nombre.toLowerCase()}`;
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const titulo = await plp.titulo();
    const sel = await pildoraSeleccionada(screen);
    await plp.capturarEvidencia(cp, 3, `PLP ${titulo}: píldoras al cargar`);
    const vistas: string[] = [];
    for (let i = 0; i < 5; i++) {
      for (const x of await pildoras(screen)) if (!vistas.includes(x.label)) vistas.push(x.label);
      await disp.deslizarFijo(900, 445, 300, 445, 500, { base: [1080, 2280] });
      await pausa(800);
    }
    test.info().annotations.push({ type: 'pildoras', description: `«${titulo}»: ${vistas.join(' / ')} | seleccionada: ${sel.nombre} (${sel.detalle})` });
    await plp.capturarEvidencia(cp, 4, `PLP ${titulo}: resto de las N2 hermanas`);
    expect(titulo, 'PLP de la N2 sin subcategorías').toMatch(new RegExp(`^${nombre}$`, 'i'));
    expect(vistas.filter((x) => !/^tod(o|as)$/i.test(x)).length, 'las píldoras muestran las N2 hermanas').toBeGreaterThan(1);
    expect(vistas, 'la N2 actual está entre las píldoras').toContain(nombre);
    expect(sel.nombre, 'la píldora de la N2 actual aparece seleccionada').toBe(nombre);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-011 · Desde una PLP N3 se ven las píldoras del N2 y "Todo" vuelve al N2 padre [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-011';
    const n3 = dato(testData, 'CATEGORY_N3_URL');
    const n2 = dato(testData, 'CATEGORY_N2_URL');
    const plp = await plpPorUrl(screen, device, bundleId!, p, n3);
    const tituloN3 = await plp.titulo();
    const sel = await pildoraSeleccionada(screen);
    const ps = (await pildoras(screen)).map((x) => x.label);
    await plp.capturarEvidencia(cp, 3, `PLP N3 ${tituloN3}`);
    await tol(() => screen.getByText(/^Tod(o|as)$/).first().tap());
    await pausa(5000);
    const tituloN2 = await plp.titulo();
    await plp.capturarEvidencia(cp, 5, `tras tocar «Todo»: ${tituloN2}`);
    test.info().annotations.push({ type: 'n3', description: `N3 «${tituloN3}» píldoras ${ps.join(' / ')}, seleccionada ${sel.nombre} (${sel.detalle}); tras «Todo»: «${tituloN2}»` });
    expect(ps[0], 'píldoras del N2 padre, con "Todo" primero').toMatch(/^tod(o|as)$/i);
    expect(sel.nombre, 'la N3 actual aparece seleccionada').toBe(tituloN3);
    expect(tituloN2, '"Todo" lleva a la PLP N2 padre').toMatch(new RegExp(`^${idDe(n2).split('_').pop()!.replace(/-/g, ' ')}$`, 'i'));
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-012 · Tocar "Filtros" abre el modal de filtros [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-012';
    const plp = await plpPorUrl(screen, device, bundleId!, p, dato(testData, 'CATEGORY_N2_URL'));
    await plp.capturarEvidencia(cp, 3, 'PLP N2');
    await tol(() => plp.iconoFiltros.tap());
    const modal = new OrdenFiltrosModal(screen, p);
    await expect(modal.titulo, 'modal de filtros').toBeVisible({ timeout: 20000 });
    await modal.capturarEvidencia(cp, 4, 'modal de filtros');
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-015 · Con retiro en tienda un producto sin stock muestra "Pronto disponible" y "Ver similares" [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-015';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const tienda = dato(testData, 'TIENDA_RETIRO_001');
    const sku = dato(testData, 'SKU_SIN_STOCK_TIENDA');
    await arrancarInvitado(screen, device, bundleId!, p);
    await tol(() => new HomeScreen(screen, p).waitUntilReady());
    await fijarRetiro(screen, p, tienda);
    const plp = await plpPorUrl(screen, device, bundleId!, p, url, false);
    const grilla = await recorrerGrilla(screen);
    const t = grilla.get(sku);
    test.info().annotations.push({ type: 'sku', description: `${sku} en la PLP con retiro en ${tienda}: ${t ? t.textos.join(' | ') : 'no está'}` });
    if (!t) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${sku} no está en la PLP de ${url}`);
    await alInicio(screen);
    await plp.tarjeta(sku).scrollIntoViewIfNeeded().catch(() => undefined);
    await plp.capturarEvidencia(cp, 4, `tarjeta de ${sku} con retiro en ${tienda}`);
    expect(t.textos.some((x) => /pronto disponible/i.test(x)), 'muestra "Pronto disponible"').toBe(true);
    expect(t.agregar, 'no muestra "Agregar"').toBe(false);
    expect(t.textos.some((x) => /ver similares/i.test(x)), 'muestra "Ver similares"').toBe(true);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-016 · Cambiar el método de entrega actualiza la disponibilidad de la PLP [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-016';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const direccion = dato(testData, 'DIRECCION_DESPACHO_001');
    const tienda = dato(testData, 'TIENDA_RETIRO_001');
    const sku = dato(testData, 'SKU_SIN_STOCK_TIENDA');
    await invitadoConDireccion(screen, device, bundleId!, p, direccion);
    let plp = await plpPorUrl(screen, device, bundleId!, p, url, false);
    const antes = await recorrerGrilla(screen);
    await alInicio(screen);
    await plp.capturarEvidencia(cp, 3, `PLP con despacho a ${direccion}`);
    await disp.volver();
    await tol(() => new HomeScreen(screen, p).waitUntilReady());
    await fijarRetiro(screen, p, tienda);
    plp = await plpPorUrl(screen, device, bundleId!, p, url, false);
    const despues = await recorrerGrilla(screen);
    await alInicio(screen);
    await plp.capturarEvidencia(cp, 5, `PLP con retiro en ${tienda}`);
    const sinStock = [...despues.values()].filter((t) => !t.agregar);
    const sinTexto = sinStock.filter((t) => !t.textos.some((x) => /pronto disponible/i.test(x)));
    const cambios = [...despues.values()].filter((t) => antes.has(t.sku) && antes.get(t.sku)!.agregar !== t.agregar).map((t) => t.sku);
    test.info().annotations.push({ type: 'disponibilidad', description: `despacho: ${antes.size} productos, ${[...antes.values()].filter((t) => !t.agregar).length} sin Agregar; retiro: ${despues.size} productos, ${sinStock.length} sin Agregar (${sinStock.map((t) => t.sku).join(', ')}); cambian: ${cambios.join(', ') || 'ninguno'}` });
    if (!sinStock.length) throw new Error(`PRECONDICION_NO_DISPONIBLE: con retiro en ${tienda} todos los productos de la PLP tienen stock; no hay uno sin stock que mostrar`);
    expect(antes.get(sku)?.agregar, `${sku} con despacho muestra "Agregar"`).toBe(true);
    expect(despues.get(sku)?.agregar, `${sku} con retiro en ${tienda} ya no muestra "Agregar"`).toBe(false);
    expect(sinTexto.map((t) => t.sku), 'los productos sin stock en la tienda muestran "Pronto disponible"').toEqual([]);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-017 · El banner principal se muestra y no es tocable [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-017';
    const url = dato(testData, 'PLP_URL_BANNER_PRINCIPAL');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const titulo = await plp.titulo();
    const n = await nodosPlp(screen);
    const yTitulo = n.find((x) => x.label === titulo)?.y ?? 9999;
    const medida = await bannerSobreTitulo(yTitulo);
    const banner = medida.caja;
    await plp.capturarEvidencia(cp, 3, `PLP ${titulo} con su banner principal`);
    if (!banner) throw new Error(`PRECONDICION_NO_DISPONIBLE: la PLP de ${url} no muestra banner principal`);
    await disp.tocarNodo(banner);
    await pausa(4000);
    const tituloTras = await plp.titulo();
    await plp.capturarEvidencia(cp, 4, `tras tocar el banner: ${tituloTras}`);
    test.info().annotations.push({ type: 'banner', description: `banner en y=${banner.y} (${banner.w}x${banner.h}) sobre el título (y=${yTitulo}); tras tocarlo: «${tituloTras}»` });
    expect(tituloTras, 'al tocar el banner no se navega').toBe(titulo);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-018 · El banner circular se muestra bajo el título y navega a su link [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-018';
    const url = dato(testData, 'PLP_URL_BANNER_CIRCULAR');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const titulo = await plp.titulo();
    const n = await nodosPlp(screen);
    const yTitulo = n.find((x) => x.label === titulo)?.y ?? 0;
    const yFiltros = n.find((x) => x.label === 'Abrir filtros y ordenamiento')?.y ?? 0;
    const yGrilla = (await tarjetas(screen))[0]?.y ?? 9999;
    // Un banner circular es una imagen casi cuadrada (no una tarjeta de producto) entre el título y la grilla.
    const circulares = n.filter((x) => x.type === 'ImageView' && x.y > yTitulo && x.y < yGrilla && Math.abs(x.w - x.h) < 20 && x.w > 100 && x.w < 400);
    await plp.capturarEvidencia(cp, 3, `PLP ${titulo}`);
    test.info().annotations.push({ type: 'circular', description: `título y=${yTitulo}, filtros y=${yFiltros}, grilla y=${yGrilla}; banners circulares: ${circulares.length}` });
    expect(circulares.length, 'se muestran banners circulares debajo del título').toBeGreaterThan(0);
    await disp.tocarNodo(circulares[0]);
    await pausa(5000);
    const destino = await plp.titulo();
    await plp.capturarEvidencia(cp, 4, `tras tocar el banner circular: ${destino}`);
    expect(destino, 'el banner abre su link').not.toBe(titulo);
    await plp.capturarEvidencia(cp);
  });

  // ── Carga y error, con la red del emulador ─────────────────────────────────────────────────
  test(`TC-B2C35-APP-020 · La PLP muestra skeletons por componente mientras carga [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-020';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const nombre = idDe(url).split('_').pop()!.replace(/-/g, ' ');
    const tabs = await arrancarInvitado(screen, device, bundleId!, p);
    await tol(() => tabs.tapCategorias());
    await tol(() => new CategoriasModal(screen, p).waitUntilReady());
    const destino = screen.getByText(new RegExp(`^${nombre}$`, 'i')).first();
    await tol(() => destino.waitFor({ state: 'visible', timeout: 30000 }));
    const caja = await destino.boundingBox();
    // Con la red normal y capturas seguidas: con cualquier red lenta la consulta de productos supera
    // el timeout de ~8 s y la PLP termina en su pantalla de error (medido 2026-12-02).
    const cuadros: { png: Buffer; t: number }[] = [];
    try {
      await disp.tocar(caja.x + caja.width / 2, caja.y + caja.height / 2);
      const t0 = Date.now();
      while (Date.now() - t0 < 12000) cuadros.push({ png: await disp.captura(), t: Date.now() - t0 });
    } finally {
      disp.adbEmu('network delay none');
      disp.adbEmu('network speed full');
    }
    // Skeleton: bloques gris claro uniformes en la zona de la grilla (y 550..2000) sin el color de las fotos.
    const medir = async (png: Buffer) => {
      const { data, info } = await sharp(png).extract({ left: 0, top: 550, width: 1080, height: 1450 }).raw().toBuffer({ resolveWithObject: true });
      let gris = 0; let color = 0;
      for (let i = 0; i < data.length; i += info.channels) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        if (r > 245 && g > 245 && b > 245) continue;
        if (Math.abs(r - g) < 8 && Math.abs(g - b) < 8 && r > 200) gris++; else color++;
      }
      const tot = info.width * info.height;
      // ¿Ya está la PLP? El botón de filtros (icono oscuro en x 60..140, y 420..470) no existe en el menú.
      const f = await sharp(png).extract({ left: 60, top: 420, width: 80, height: 50 }).raw().toBuffer({ resolveWithObject: true });
      let osc = 0;
      for (let i = 0; i < f.data.length; i += f.info.channels) if (f.data[i] < 80 && f.data[i + 1] < 80 && f.data[i + 2] < 80) osc++;
      return { gris: gris / tot, color: color / tot, plp: osc > 60 };
    };
    const m: { t: number; gris: number; color: number; plp: boolean }[] = [];
    for (const c of cuadros) m.push({ t: c.t, ...(await medir(c.png)) });
    const iSk = m.findIndex((x) => x.plp && x.gris >= 0.08 && x.color < 0.1);
    const iFin = m.findIndex((x, i) => x.plp && i > Math.max(iSk, 0) && x.color >= 0.15);
    const enBlanco = m.filter((x, i) => x.plp && (iFin < 0 || i < iFin) && x.gris < 0.01 && x.color < 0.02);
    test.info().annotations.push({ type: 'cuadros', description: m.filter((_, i) => i % 2 === 0).map((x) => `${(x.t / 1000).toFixed(1)}s plp=${x.plp ? 1 : 0} gris=${(x.gris * 100).toFixed(1)}% color=${(x.color * 100).toFixed(1)}%`).join(' | ') });
    const { capturarEvidenciaApp } = await import('./support/evidencia');
    if (iSk >= 0) await capturarEvidenciaApp({ screenshot: async () => cuadros[iSk].png } as any, cp, p, 3, `PLP cargando (${(m[iSk].t / 1000).toFixed(1)} s): skeletons`);
    else if (enBlanco.length) await capturarEvidenciaApp({ screenshot: async () => cuadros[m.indexOf(enBlanco[0])].png } as any, cp, p, 3, `PLP cargando (${(enBlanco[0].t / 1000).toFixed(1)} s)`);
    if (iFin >= 0) await capturarEvidenciaApp({ screenshot: async () => cuadros[iFin].png } as any, cp, p, 4, `PLP cargada (${(m[iFin].t / 1000).toFixed(1)} s)`);
    expect(iSk, 'durante la carga se ven skeletons').toBeGreaterThanOrEqual(0);
    expect(iFin, 'los skeletons se reemplazan por el contenido real').toBeGreaterThanOrEqual(0);
    await new ListadoScreen(screen, p).capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-021 · Un error del servicio de productos muestra NAV-005 con "Reintentar" [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-021';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const nombre = idDe(url).split('_').pop()!.replace(/-/g, ' ');
    const tabs = await arrancarInvitado(screen, device, bundleId!, p);
    await tol(() => tabs.tapCategorias());
    await tol(() => new CategoriasModal(screen, p).waitUntilReady());
    const destino = screen.getByText(new RegExp(`^${nombre}$`, 'i')).first();
    await tol(() => destino.waitFor({ state: 'visible', timeout: 30000 }));
    const caja = await destino.boundingBox();
    // El servicio no responde a tiempo: red del emulador con 1,5 s de latencia y velocidad EDGE
    // (con eso la PLP muestra su pantalla de error; medido 2026-12-02).
    disp.adbEmu('network delay 1500:1500');
    disp.adbEmu('network speed edge');
    let textos: string[] = [];
    const intentos: string[] = [];
    try {
      for (let intento = 1; intento <= 3; intento++) {
        await disp.tocar(caja.x + caja.width / 2, caja.y + caja.height / 2);
        const t0 = Date.now();
        let cargo = false;
        while (Date.now() - t0 < 60000) {
          await pausa(3000);
          textos = (await nodosPlp(screen)).map((x) => x.label);
          if (textos.some((t) => /NAV-005|problema(s)? (en|al) cargar|Reintentar/i.test(t))) break;
          if ((await tarjetas(screen)).length) { cargo = true; break; }
        }
        intentos.push(cargo ? 'la PLP cargó' : 'error');
        if (!cargo) break;
        // Con la red lenta la consulta a veces alcanza a responder: se vuelve al menú y se entra otra vez.
        await disp.volver();
        await pausa(3000);
      }
      await new ListadoScreen(screen, p).capturarEvidencia(cp, 3, 'PLP sin respuesta del servicio de productos');
    } finally {
      disp.adbEmu('network delay none');
      disp.adbEmu('network speed full');
    }
    test.info().annotations.push({ type: 'intentos', description: intentos.join(' · ') });
    test.info().annotations.push({ type: 'error', description: textos.filter((t) => !/^tab-|Home|Categorías|Buscar|Mis productos|Mi cuenta/.test(t)).slice(0, 15).join(' | ') });
    expect(textos.some((t) => /Tuvimos problemas en cargar tus productos/i.test(t)), '"Tuvimos problemas en cargar tus productos"').toBe(true);
    expect(textos.some((t) => /Error NAV-005/i.test(t)), '"Error NAV-005"').toBe(true);
    expect(textos.some((t) => /^Reintentar$/i.test(t)), 'opción "Reintentar"').toBe(true);
    await new ListadoScreen(screen, p).capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-022 · Después de 3 reintentos fallidos la app vuelve al Home [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-022';
    const url = dato(testData, 'CATEGORY_N2_URL');
    const nombre = idDe(url).split('_').pop()!.replace(/-/g, ' ');
    const tabs = await arrancarInvitado(screen, device, bundleId!, p);
    await tol(() => tabs.tapCategorias());
    await tol(() => new CategoriasModal(screen, p).waitUntilReady());
    const destino = screen.getByText(new RegExp(`^${nombre}$`, 'i')).first();
    await tol(() => destino.waitFor({ state: 'visible', timeout: 30000 }));
    const caja = await destino.boundingBox();
    disp.adbEmu('network delay 1500:1500');
    disp.adbEmu('network speed edge');
    const log: string[] = [];
    let enHome = false;
    try {
      await disp.tocar(caja.x + caja.width / 2, caja.y + caja.height / 2);
      for (let intento = 0; intento <= 3; intento++) {
        let reintentar = null as null | { x: number; y: number; w: number; h: number };
        const t0 = Date.now();
        while (Date.now() - t0 < 60000 && !reintentar) {
          await pausa(3000);
          const n = await nodosPlp(screen);
          enHome = n.some((x) => x.id === 'delivery-open');
          if (enHome) break;
          reintentar = n.find((x) => /^Reintentar$/i.test(x.label)) ?? null;
        }
        log.push(`intento ${intento}: ${enHome ? 'Home' : reintentar ? 'error con Reintentar' : 'sin error ni Home'}`);
        if (enHome || !reintentar || intento === 3) break;
        await new ListadoScreen(screen, p).capturarEvidencia(cp, 3 + intento, `error NAV-005, reintento ${intento + 1}`);
        await disp.tocarNodo(reintentar);
      }
      await pausa(4000);
      enHome = (await nodosPlp(screen)).some((x) => x.id === 'delivery-open');
      await new ListadoScreen(screen, p).capturarEvidencia(cp, 7, enHome ? 'de vuelta en el Home' : 'pantalla tras el tercer reintento');
    } finally {
      disp.adbEmu('network delay none');
      disp.adbEmu('network speed full');
    }
    test.info().annotations.push({ type: 'reintentos', description: log.join(' · ') });
    expect(enHome, 'después del tercer reintento fallido el usuario queda en el Home').toBe(true);
    await new ListadoScreen(screen, p).capturarEvidencia(cp);
  });
});

/* ── Más de 50 productos ({CATEGORY_N3_MAS_50_PRODS} = nombre de la N3; la URL se resuelve en el catálogo) ── */
test.describe(`B2C-35 — PLP con más de 50 productos (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 900000 });

  async function plpMas50(screen: Screen, device: any, bundleId: string, p: Plataforma, td: LoadedTestData) {
    const nombre = dato(td, 'CATEGORY_N3_MAS_50_PRODS');
    const url = await urlDeCategoria(dato(td, 'BASE_URL'), nombre);
    if (!url) throw new Error(`PRECONDICION_NO_DISPONIBLE: no existe la categoría «${nombre}» en el catálogo`);
    const plp = await plpPorUrl(screen, device, bundleId, p, url);
    const declarados = Number((await plp.cantidad.getText()).replace(/\D/g, ''));
    if (declarados <= 50) throw new Error(`PRECONDICION_NO_DISPONIBLE: «${nombre}» declara ${declarados} productos (se necesitan más de 50)`);
    return { plp, nombre, url, declarados };
  }

  /** ¿La tarjeta muestra imagen? La mitad superior de una tarjeta sin imagen es casi todo blanco. */
  async function conImagen(png: Buffer, t: { x: number; y: number; w: number; h: number }): Promise<boolean> {
    if (t.y < 300 || t.y + t.h * 0.4 > 2000) return true; // fuera de la zona medible: no se juzga
    const { data, info } = await sharp(png).extract({ left: Math.round(t.x + 30), top: Math.round(t.y + 30), width: Math.round(t.w - 120), height: Math.round(t.h * 0.3) }).raw().toBuffer({ resolveWithObject: true });
    let claros = 0;
    for (let i = 0; i < data.length; i += info.channels) if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) claros++;
    return claros / (info.width * info.height) < 0.9;
  }

  test(`TC-B2C35-APP-013 · La grilla muestra 50 productos con imagen, nombre, precio y Agregar [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-013';
    const { plp, nombre, declarados } = await plpMas50(screen, device, bundleId!, p, testData);
    await plp.capturarEvidencia(cp, 3, `PLP ${nombre}: ${declarados} productos`);
    // Carga inicial: con la red lenta el bloque siguiente tarda; se cuentan las tarjetas hasta que dejan de aparecer.
    disp.adbEmu('network delay 3000:3000');
    disp.adbEmu('network speed gsm');
    const vistas = new Map<string, any>();
    const sinImagen: string[] = [];
    try {
      let quietas = 0;
      for (let i = 0; i < 60 && quietas < 4; i++) {
        const antes = vistas.size;
        for (const t of await tarjetas(screen)) {
          if (!vistas.has(t.sku) || (!vistas.get(t.sku).label && t.label)) vistas.set(t.sku, t);
        }
        quietas = vistas.size === antes ? quietas + 1 : 0;
        await disp.deslizarFijo(540, 1800, 540, 700, 350, { base: [1080, 2280] });
        await pausa(900);
      }
      await plp.capturarEvidencia(cp, 4, `fin de la carga inicial: ${vistas.size} productos`);
    } finally {
      disp.adbEmu('network delay none');
      disp.adbEmu('network speed full');
    }
    // Con la red normal: imagen, nombre, precio y botón de cada tarjeta, recorriendo los 50 primeros.
    // Solo se juzgan tarjetas enteras y la imagen se mira en dos capturas (las fotos cargan diferido).
    await alInicio(screen);
    await pausa(4000);
    const normales = new Map<string, any>();
    const conFoto = new Set<string>();
    const medidas = new Set<string>();
    for (let i = 0; i < 40 && normales.size < 50; i++) {
      for (let k = 0; k < 3; k++) {
        if (k) await pausa(2500);
        const png = await disp.captura();
        for (const t of await tarjetas(screen)) {
          if (!normales.has(t.sku) || (!(normales.get(t.sku).agregar || normales.get(t.sku).sinStock) && (t.agregar || t.sinStock))) normales.set(t.sku, t);
          if (t.label && t.y > 530 && t.y + t.h * 0.4 < 2000) { medidas.add(t.sku); if (await conImagen(png, t)) conFoto.add(t.sku); }
        }
      }
      await disp.deslizarFijo(540, 1800, 540, 700, 350, { base: [1080, 2280] });
      await pausa(800);
    }
    for (const sku of medidas) if (!conFoto.has(sku)) sinImagen.push(sku);
    await alInicio(screen);
    await plp.capturarEvidencia(cp, 5, 'tarjetas con imagen, nombre, precio y Agregar');
    const incompletas = [...normales.values()].slice(0, 50).filter((t: any) => !t.label || !t.textos.some((x: string) => x.includes('|')) || !(t.agregar || t.sinStock)).map((t: any) => t.sku);
    test.info().annotations.push({ type: 'grilla', description: `declarados ${declarados}; carga inicial ${vistas.size}; revisadas con red normal ${normales.size} (imagen medida en ${medidas.size}); sin imagen: ${sinImagen.join(', ') || 'ninguno'}; sin nombre/precio/botón: ${incompletas.join(', ') || 'ninguno'}` });
    expect(vistas.size, 'la carga inicial muestra 50 productos').toBe(50);
    expect(sinImagen, 'cada producto muestra imagen').toEqual([]);
    expect(incompletas, 'cada producto muestra nombre, precio y "Agregar"').toEqual([]);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-014 · El scroll infinito carga el siguiente bloque de 50 productos [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-014';
    const { plp, nombre, declarados } = await plpMas50(screen, device, bundleId!, p, testData);
    await plp.capturarEvidencia(cp, 3, `PLP ${nombre}: ${declarados} productos`);
    const todas = await recorrerGrilla(screen, 120);
    await plp.capturarEvidencia(cp, 5, `final del listado: ${todas.size} productos cargados`);
    const paginacion = (await nodosPlp(screen)).some((x) => /^(p[aá]gina|siguiente|anterior)\b/i.test(x.label));
    test.info().annotations.push({ type: 'scroll', description: `declarados ${declarados}; cargados al llegar al final ${todas.size}; paginación visible: ${paginacion}` });
    expect(todas.size, 'se agregan productos más allá de los primeros 50').toBeGreaterThan(50);
    expect(todas.size, 'el scroll infinito termina cargando todos los productos de la categoría').toBe(declarados);
    expect(paginacion, 'sin paginación').toBe(false);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-023 · Al volver desde la PDP se restaura el scroll de la PLP [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-023';
    const { plp, nombre } = await plpMas50(screen, device, bundleId!, p, testData);
    // Hasta la mitad del listado (unas 25 tarjetas).
    const vistas: string[] = [];
    for (let i = 0; i < 40 && vistas.length < 25; i++) {
      for (const t of await tarjetas(screen)) if (!vistas.includes(t.sku)) vistas.push(t.sku);
      await disp.deslizarFijo(540, 1800, 540, 700, 350, { base: [1080, 2280] });
      await pausa(900);
    }
    const enPantalla = (await tarjetas(screen)).filter((t) => t.label && t.y > 500 && t.y < 1500);
    const elegida = enPantalla[0];
    if (!elegida) throw new Error('PRECONDICION_NO_DISPONIBLE: no hay una tarjeta entera a la vista a mitad del listado');
    await plp.capturarEvidencia(cp, 4, `mitad del listado de ${nombre}; se toca ${elegida.sku}`);
    await disp.tocar(elegida.x + elegida.w / 2, elegida.y + 200);
    await pausa(6000);
    await plp.capturarEvidencia(cp, 5, 'PDP del producto tocado');
    await disp.volver();
    await pausa(5000);
    const tras = await tarjetas(screen);
    const misma = tras.find((t) => t.sku === elegida.sku);
    const primera = tras[0];
    await plp.capturarEvidencia(cp, 6, 'de vuelta en la PLP');
    test.info().annotations.push({ type: 'scroll', description: `tocado ${elegida.sku} en y=${elegida.y}; al volver: ${misma ? `visible en y=${misma.y}` : 'no visible'}; primera tarjeta a la vista ${primera?.sku} (índice ${vistas.indexOf(primera?.sku ?? '')})` });
    expect(misma, 'el producto tocado sigue visible').toBeTruthy();
    expect(vistas.indexOf(primera?.sku ?? '') , 'la PLP no se recargó desde el inicio').toBeGreaterThan(3);
    await plp.capturarEvidencia(cp);
  });
});


/* ── Grid de banners y monetización (configuración de BM: grid-banner, c_isSponsor, c_plpCarnesCerdo) ── */
test.describe(`B2C-35 — Grid de banners y monetización (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 900000 });

  interface Bloque { tras: string; alto: number; y: number; textos: string[] }

  /**
   * Recorre la PLP y devuelve lo que no es la grilla de 2 columnas: los bloques insertados entre filas
   * de tarjetas (banner o carrusel), las tarjetas fuera de las dos columnas (carrusel horizontal) y los
   * textos «Patrocinado». En el web cada componente monetizado es un bloque a todo el ancho entre filas.
   */
  async function recorrerMonetizacion(screen: Screen) {
    const bloques: Bloque[] = [];
    const fueraDeColumna = new Set<string>();
    const patrocinadas = new Set<string>();
    const textosPatrocinio = new Set<string>();
    const vistas = new Set<string>();
    let quietas = 0;
    for (let i = 0; i < 40 && quietas < 3; i++) {
      const antes = vistas.size;
      const ts = await tarjetas(screen);
      for (const t of ts) {
        vistas.add(t.sku);
        if (t.x < 20 || t.x > 600 || t.x + t.w > 1075) fueraDeColumna.add(t.sku);
        if (t.textos.some((x) => /patrocinad|sponsor/i.test(x))) patrocinadas.add(t.sku);
      }
      for (const n of await nodosPlp(screen)) if (/patrocinad|sponsor/i.test(n.label)) textosPatrocinio.add(n.label);
      // Huecos entre filas: de la base de una fila al techo de la siguiente.
      const filas = [...new Map(ts.filter((t) => t.y > 250 && t.y + t.h < 2050).map((t) => [Math.round(t.y / 20), t])).values()].sort((a, b) => a.y - b.y);
      for (let k = 1; k < filas.length; k++) {
        const hueco = filas[k].y - (filas[k - 1].y + filas[k - 1].h);
        if (hueco > 150 && !bloques.some((b) => b.tras === filas[k - 1].sku)) {
          const textos = (await nodosPlp(screen)).filter((n) => n.y > filas[k - 1].y + filas[k - 1].h && n.y < filas[k].y).map((n) => n.label).filter(Boolean);
          bloques.push({ tras: filas[k - 1].sku, alto: hueco, y: filas[k - 1].y + filas[k - 1].h, textos });
        }
      }
      quietas = vistas.size === antes ? quietas + 1 : 0;
      await disp.deslizarFijo(540, 1800, 540, 900, 350, { base: [1080, 2280] });
      await pausa(1200);
    }
    return { bloques, fueraDeColumna: [...fueraDeColumna], patrocinadas: [...patrocinadas], textosPatrocinio: [...textosPatrocinio], vistas: vistas.size };
  }

  /** Banner a todo el ancho arriba del título (el de sponsor «top» se pinta antes del título). */
  async function bannerArriba(screen: Screen, plp: ListadoScreen) {
    const titulo = await plp.titulo();
    const yTitulo = (await nodosPlp(screen)).find((x) => x.label === titulo)?.y ?? 0;
    return { titulo, yTitulo, ...(await bannerSobreTitulo(yTitulo)) };
  }

  test(`TC-B2C35-APP-019 · El grid de banners se muestra arriba del título y navega a su link [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-019';
    const url = dato(testData, 'PLP_URL_GRID_BANNERS');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const titulo = await plp.titulo();
    const n = await nodosPlp(screen);
    const yTitulo = n.find((x) => x.label === titulo)?.y ?? 0;
    // Cada banner del grid es una imagen con link, más chica que el banner principal (que ocupa todo el ancho).
    const grid = n.filter((x) => x.y > 230 && x.y + x.h <= yTitulo && x.w > 150 && x.w < 700 && x.h > 150);
    await plp.capturarEvidencia(cp, 3, `PLP ${titulo}: arriba del título`);
    test.info().annotations.push({ type: 'grid', description: `URL ${url}; título y=${yTitulo}; elementos del grid arriba del título: ${grid.length} (${grid.map((g) => `${g.type} ${g.label || g.id} ${g.w}x${g.h}`).join('; ') || 'ninguno'}). En el web la misma URL muestra 2 banners del grid («QA Grid Parrilleros», «QA Grid Otros cortes»).` });
    expect(grid.length, 'el grid de banners se muestra arriba del título').toBeGreaterThan(0);
    await disp.tocarNodo(grid[0]);
    await pausa(5000);
    const destino = await plp.titulo();
    await plp.capturarEvidencia(cp, 4, `tras tocar el banner del grid: ${destino}`);
    expect(destino, 'el banner abre su link').not.toBe(titulo);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-024 · Sponsor Products muestra los productos patrocinados dentro de la grilla [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-024';
    const url = dato(testData, 'PLP_URL_MONETIZACION');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    await plp.capturarEvidencia(cp, 3, `PLP ${await plp.titulo()}`);
    const r = await recorrerMonetizacion(screen);
    await plp.capturarEvidencia(cp, 4, 'final de la grilla');
    test.info().annotations.push({ type: 'sponsor', description: `tarjetas vistas ${r.vistas}; marcadas como patrocinadas: ${r.patrocinadas.join(', ') || 'ninguna'}; textos de patrocinio: ${r.textosPatrocinio.join(' | ') || 'ninguno'}. En BM 000000000000626717-UN tiene «Patrocinado (sponsor)» = Yes y en el web su tarjeta muestra «Patrocinado».` });
    expect(r.patrocinadas.length + r.textosPatrocinio.length, 'los productos patrocinados se muestran dentro de la grilla').toBeGreaterThan(0);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-025 · Sponsor Banner interrumpe la grilla en la posición configurada [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-025';
    const url = dato(testData, 'PLP_URL_MONETIZACION');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const arriba = await bannerArriba(screen, plp);
    await plp.capturarEvidencia(cp, 3, `PLP ${arriba.titulo}: inicio`);
    const r = await recorrerMonetizacion(screen);
    await plp.capturarEvidencia(cp, 4, 'final de la grilla');
    test.info().annotations.push({ type: 'banners', description: `banner arriba del título: ${arriba.hay} (${(arriba.proporcion * 100).toFixed(0)}%); bloques entre filas: ${r.bloques.map((b) => `tras ${b.tras} alto ${b.alto}`).join('; ') || 'ninguno'}. Configurado en c_plpCarnesCerdo: 1 banner top + 4 banners middle + 1 carrusel middle.` });
    expect(r.bloques.length, 'un banner interrumpe la grilla').toBeGreaterThan(0);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-026 · Sponsor Carrusel muestra el carrusel de productos patrocinados [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-026';
    const url = dato(testData, 'PLP_URL_MONETIZACION');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    await plp.capturarEvidencia(cp, 3, `PLP ${await plp.titulo()}`);
    const r = await recorrerMonetizacion(screen);
    await plp.capturarEvidencia(cp, 4, 'final de la grilla');
    test.info().annotations.push({ type: 'carrusel', description: `tarjetas fuera de las 2 columnas (carrusel): ${r.fueraDeColumna.join(', ') || 'ninguna'}; bloques entre filas: ${r.bloques.length}.` });
    expect(r.fueraDeColumna.length, 'se muestra el carrusel de productos patrocinados').toBeGreaterThan(0);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-027 · Se muestran como máximo 4 componentes monetizados de un mismo tipo [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-027';
    const url = dato(testData, 'PLP_URL_MONETIZACION');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const arriba = await bannerArriba(screen, plp);
    await plp.capturarEvidencia(cp, 3, `PLP ${arriba.titulo}: inicio`);
    const r = await recorrerMonetizacion(screen);
    await plp.capturarEvidencia(cp, 4, 'final de la PLP');
    const total = (arriba.hay ? 1 : 0) + r.bloques.length;
    test.info().annotations.push({ type: 'monetizados', description: `configurados 5 banners (1 top + 4 middle); mostrados: ${total} (arriba del título ${arriba.hay ? 1 : 0}, dentro de la grilla ${r.bloques.length}).` });
    expect(arriba.hay, 'uno al inicio').toBe(true);
    expect(r.bloques.length, 'tres dentro de la grilla').toBe(3);
    await plp.capturarEvidencia(cp);
  });

  // ─── SP2 2026-12-28: filas nuevas 028–034 ───────────────────────────────────────────────────

  /** Título, y del título y de «Filtros» de la PLP abierta (layout del Pixel 4: buscador hasta y≈242). */
  async function cabecera(screen: Screen, plp: ListadoScreen) {
    await cabeceraEstable(screen, plp);
    const titulo = await plp.titulo();
    const n = await nodosPlp(screen);
    const y = (re: RegExp) => n.filter((x) => re.test(x.label)).sort((a, b) => a.y - b.y)[0]?.y ?? null;
    return { titulo, n, yTitulo: y(new RegExp(`^${titulo}$`)), yFiltros: y(/^Abrir filtros y ordenamiento$/) };
  }

  test(`TC-B2C35-APP-028 · La píldora "Todo" de la PLP N2 vuelve a la PLP N1 padre [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-028';
    const n1 = dato(testData, 'CATEGORY_N1_URL');
    const plp = await plpPorUrl(screen, device, bundleId!, p, dato(testData, 'CATEGORY_N2_URL'));
    const tituloN2 = await plp.titulo();
    const ps = (await pildoras(screen)).map((x) => x.label);
    await plp.capturarEvidencia(cp, 3, `PLP N2 ${tituloN2}`);
    expect(ps[0], 'la primera píldora es "Todo"').toMatch(/^tod(o|as)$/i);
    await tol(() => screen.getByText(/^Tod(o|as)$/).first().tap());
    await pausa(5000);
    const tituloTras = await plp.titulo();
    await plp.capturarEvidencia(cp, 4, `tras tocar «${ps[0]}»: ${tituloTras}`);
    const nombreN1 = idDe(n1).split('_').pop()!.replace(/-/g, ' ');
    test.info().annotations.push({ type: 'todo', description: `N2 «${tituloN2}» píldoras ${ps.join(' / ')}; tras «${ps[0]}»: «${tituloTras}» (N1 esperada: ${nombreN1})` });
    expect(tituloTras, `"Todo" lleva a la PLP N1 padre (${nombreN1})`).toMatch(new RegExp(`^${nombreN1}$`, 'i'));
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-029 · Una PLP con 50 productos o menos no activa el scroll infinito [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-029';
    const url = dato(testData, 'PLP_URL_HASTA_50');
    const plp = await plpPorUrl(screen, device, bundleId!, p, url);
    const total = Number(/(\d+)/.exec(await tol(() => plp.cantidad.getText()))?.[1] ?? NaN);
    await plp.capturarEvidencia(cp, 3, `PLP con ${total} productos`);
    if (!(total >= 1 && total <= 50)) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${url} tiene ${total} productos (la fila pide entre 1 y 50)`);
    const vistas = await recorrerGrilla(screen);
    await plp.capturarEvidencia(cp, 4, 'final del listado');
    // Sigue haciendo scroll al final: no deben aparecer productos nuevos ni quedar un «Cargando».
    for (let i = 0; i < 3; i++) { await disp.deslizarFijo(540, 1800, 540, 700, 350, { base: [1080, 2280] }); await pausa(1500); }
    const despues = new Set([...vistas.keys(), ...(await tarjetas(screen)).map((t) => t.sku)]);
    const cargando = (await nodosPlp(screen)).filter((x) => /cargando|loading/i.test(x.label)).map((x) => x.label);
    await plp.capturarEvidencia(cp, 5, 'tras seguir haciendo scroll');
    test.info().annotations.push({ type: 'grilla', description: `título: ${total}; tarjetas vistas: ${vistas.size}; tras seguir: ${despues.size}; indicador: ${cargando.join(', ') || 'ninguno'}` });
    expect(vistas.size, 'la PLP lista todos los productos del título').toBe(total);
    expect(despues.size, 'no se agregan productos al seguir haciendo scroll').toBe(total);
    expect(cargando, 'no queda un indicador de carga').toEqual([]);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-030 · Sin método de entrega la PLP muestra la disponibilidad general del catálogo [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-030';
    const tabs = await arrancarInvitado(screen, device, bundleId!, p);
    await tol(() => expect(screen.getByText(/elige una forma de entrega/i).first(), 'precondición: sin método de entrega').toBeVisible({ timeout: 30000 }));
    await tabs.capturarEvidencia(cp, 0, 'app sin método de entrega');
    const plp = await plpPorUrl(screen, device, bundleId!, p, dato(testData, 'CATEGORY_N2_URL'), false);
    const total = Number(/(\d+)/.exec(await tol(() => plp.cantidad.getText()))?.[1] ?? NaN);
    const vistas = [...(await recorrerGrilla(screen)).values()];
    await plp.capturarEvidencia(cp, 3, 'PLP sin método de entrega');
    const sinAgregar = vistas.filter((t) => !t.agregar).map((t) => `${t.sku} [${t.textos.filter((x) => /pronto|similares/i.test(x)).join(', ')}]`);
    test.info().annotations.push({ type: 'disponibilidad', description: `título: ${total}; tarjetas: ${vistas.length}; sin «Agregar»: ${sinAgregar.join(' | ') || 'ninguna'}` });
    expect(vistas.length, 'se listan los productos de la categoría').toBe(total);
    // Disponibilidad general: el catálogo tiene stock de todos (lista smu-inventory-cl); ninguno se marca sin stock por tienda.
    expect(sinAgregar, 'ningún producto se muestra sin stock por tienda').toEqual([]);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-031 · Con Despacho a domicilio la PLP muestra la disponibilidad de la tienda asignada [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-031';
    test.setTimeout(900000);
    const sku = dato(testData, 'SKU_SIN_STOCK_DESPACHO');
    await invitadoConDireccion(screen, device, bundleId!, p, dato(testData, 'DIRECCION_DESPACHO_001'));
    const plp = await plpPorUrl(screen, device, bundleId!, p, dato(testData, 'CATEGORY_N2_URL'), false);
    await plp.capturarEvidencia(cp, 3, 'PLP con despacho a Calle Uno 23');
    const vistas = await recorrerGrilla(screen);
    const t = vistas.get(sku);
    if (!t) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${sku} no aparece en la PLP (${vistas.size} tarjetas)`);
    // Volver a la tarjeta para la captura.
    await alInicio(screen);
    for (let i = 0; i < 20 && !(await screen.getByTestId(`product-${sku}`).isVisible().catch(() => false)); i++) { await disp.deslizarFijo(540, 1800, 540, 1100, 350, { base: [1080, 2280] }); await pausa(900); }
    await plp.capturarEvidencia(cp, 4, `tarjeta de ${sku}`);
    test.info().annotations.push({ type: 'tarjeta', description: `${sku}: ${t.textos.join(' | ')}; Agregar=${t.agregar}` });
    expect(t.textos.some((x) => /pronto disponible/i.test(x)), `${sku} muestra "Pronto disponible"`).toBe(true);
    expect(t.agregar, `${sku} no muestra "Agregar"`).toBe(false);
    expect(t.textos.some((x) => /ver similares/i.test(x)), `${sku} muestra "Ver similares"`).toBe(true);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-032 · Sin banner principal configurado no se muestra ni deja espacio vacío [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-032';
    const plp = await plpPorUrl(screen, device, bundleId!, p, dato(testData, 'CATEGORY_N2_URL'));
    const { titulo, yTitulo } = await cabecera(screen, plp);
    const medida = await bannerSobreTitulo(yTitulo ?? 0);
    await plp.capturarEvidencia(cp, 3, `PLP ${titulo}`);
    test.info().annotations.push({ type: 'cabecera', description: `título «${titulo}» en y=${yTitulo}; franja sobre el título con imagen: ${(medida.proporcion * 100).toFixed(0)}%` });
    expect(medida.hay, 'no se muestra banner principal').toBe(false);
    // Sin banner el título queda pegado a la cabecera (buscador hasta y≈242; con banner baja a y>600).
    expect(yTitulo!, 'el título aparece directamente, sin espacio vacío').toBeLessThan(340);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-033 · Sin banner circular asignado el componente no se muestra [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-033';
    const plp = await plpPorUrl(screen, device, bundleId!, p, dato(testData, 'CATEGORY_N2_URL'));
    const { titulo, n, yTitulo, yFiltros } = await cabecera(screen, plp);
    await plp.capturarEvidencia(cp, 3, `PLP ${titulo}`);
    const enPildoras = new Set((await pildoras(screen)).map((x) => x.label));
    const circular = n.filter((x) => /banner-circular/i.test(x.id) || (x.y > (yTitulo ?? 0) + 20 && x.y < (yFiltros ?? 0) - 20 && x.label && x.label !== titulo && !/productos$/.test(x.label) && !enPildoras.has(x.label)));
    test.info().annotations.push({ type: 'bajo el título', description: `título y=${yTitulo}, Filtros y=${yFiltros}; nodos entre ambos: ${circular.map((x) => x.label || x.id).join(', ') || 'ninguno'}` });
    expect(circular.map((x) => x.label || x.id), 'no hay banner circular bajo el título').toEqual([]);
    expect(yFiltros! - yTitulo!, 'Filtros sigue al título sin espacio vacío').toBeLessThan(200);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C35-APP-034 · Sin grid de banners asignado el componente no se muestra [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C35-APP-034';
    const plp = await plpPorUrl(screen, device, bundleId!, p, dato(testData, 'CATEGORY_N2_URL'));
    const { titulo, n, yTitulo } = await cabecera(screen, plp);
    const medida = await bannerSobreTitulo(yTitulo ?? 0);
    await plp.capturarEvidencia(cp, 3, `PLP ${titulo}`);
    const grid = n.filter((x) => /grid-banner/i.test(x.id) || (x.y > 242 && x.y < (yTitulo ?? 0) && x.label));
    // Lo que hay sobre el título: el banner principal (si la categoría lo tiene) ocupa hasta ~380 px; un grid 4x1 sería otra fila de imágenes encima.
    const alturaSobreTitulo = (yTitulo ?? 0) - 242;
    test.info().annotations.push({ type: 'sobre el título', description: `título y=${yTitulo}; franja con imagen ${(medida.proporcion * 100).toFixed(0)}% (banner principal=${medida.hay}); nodos sobre el título: ${grid.map((x) => x.label || x.id).join(', ') || 'ninguno'}; alto sobre el título ${alturaSobreTitulo}px` });
    expect(grid.map((x) => x.label || x.id), 'no hay grid de banners sobre el título').toEqual([]);
    expect(alturaSobreTitulo, 'sin otro bloque ni espacio vacío sobre el título (solo el banner principal, si lo hay)').toBeLessThan(medida.hay ? 420 : 100);
    await plp.capturarEvidencia(cp);
  });
});
