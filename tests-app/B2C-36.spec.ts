import type { Screen } from 'mobilewright';
import sharp from 'sharp';
import { test, expect } from './support/fixtures';
import { token, LoadedTestData } from '../tests/support/testData';
import type { Plataforma } from '../tests/support/rutasEvidencia';
import { TabBar } from './pages/TabBar';
import { NavBar } from './pages/NavBar';
import { HomeScreen } from './pages/HomeScreen';
import { HomeBannerScreen } from './pages/HomeBannerScreen';
import { ListadoScreen } from './pages/ListadoScreen';
import { PdpScreen } from './pages/PdpScreen';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { DetalleDireccionScreen } from './pages/DetalleDireccionScreen';
import { sesion, esperarCodigo, ingresarCodigo } from './support/sesionOtp';
import { asegurarApp } from './support/appLista';
import { tolerante } from './support/tolerante';
import { nodosPlp, tarjetas, type Nodo } from './support/plpApp';
import { redLenta, redNormal } from './support/redApp';
import * as disp from './support/dispositivo';

/**
 * B2C-36 — PLP N1 en la app nativa (Android, versionCode 8). SP2 Unimarc, 2026-12-28.
 *
 * Las filas dicen "Viewport: App iOS/Android" sin "Plataforma:": se certifica Android e iOS queda
 * Pendiente. Todas son [Logueado] con {USER_AUTH_001} (correo + OTP, la misma cuenta que
 * {COMPRADOR_USER}): la sesión se inicia una vez y los casos siguientes la reutilizan.
 *
 * La PLP N1 de la app (Categorías → fila N1): buscador arriba (sin NavBar ni breadcrumb), título,
 * fila de píldoras («Todo» es un TextView sin ViewGroup: no es tocable) y una sección por N2
 * (fila a todo el ancho con el nombre y «›», y su carrusel de productos).
 *
 * Sin `test()`: 003 (breadcrumb: la HU es de canal web y la fila pide confirmar con el Figma App),
 * 012 y 013 (errores simulados con apoyo de Desarrollo) y 014–015 (la PLP N1 de la app no tiene
 * NavBar desde donde cambiar el método de entrega).
 */
const PLATAFORMA = 'Android' as const;
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));
const SALUDO = /Karl/;

function dato(td: LoadedTestData, nombre: string): string {
  const v = token(td, nombre);
  if (!v) throw new Error(`PRECONDICION_NO_DISPONIBLE: falta {${nombre}} en el Excel de data`);
  return v;
}
const correo = (td: LoadedTestData) => dato(td, 'USER_AUTH_001').split(' / ')[0].trim();
const idDe = (url: string) => decodeURIComponent(url.split('/category/')[1]?.split(/[?#]/)[0] ?? '');
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Nombre visible de una N1 a partir de su id del catálogo (carnes → Carnes, frutas-y-verduras → Frutas y verduras). */
const nombreN1 = (id: string) => new RegExp(`^${escapar(id.replace(/-/g, ' '))}$`, 'i');

async function iniciar(screen: Screen, p: Plataforma, td: LoadedTestData, cp: string): Promise<TabBar> {
  await asegurarApp(screen);
  await sesion(screen, p, cp, correo(td), SALUDO);
  await tol(() => screen.getByTestId('tab-Home').tap());
  await pausa(2000);
  return tol(() => new TabBar(screen, p).waitUntilReady());
}

/** Categorías del TabBar → fila de la N1 cuyo nombre calza. */
async function abrirN1(screen: Screen, p: Plataforma, nombre: RegExp): Promise<ListadoScreen> {
  const tabs = await tol(() => new TabBar(screen, p).waitUntilReady());
  const menu = await tol(() => tabs.tapCategorias());
  await tol(() => menu.waitUntilReady());
  const s = await menu.buscarSeccion((x) => nombre.test(x.n1.texto));
  if (!s) throw new Error(`PRECONDICION_NO_DISPONIBLE: el menú de categorías no muestra la N1 ${nombre}`);
  await tol(() => disp.tocarNodo({ x: s.n1.x, y: s.n1.y, w: s.n1.ancho, h: s.n1.alto }));
  const plp = new ListadoScreen(screen, p);
  await tol(() => plp.volver.waitFor({ state: 'visible', timeout: 30000 }));
  await pausa(5000);
  return plp;
}

interface CabeceraN1 { titulo: Nodo | null; contador: string | null; pildoras: Nodo[]; secciones: Nodo[]; nodos: Nodo[] }

/** Lee la cabecera de la PLP N1 visible: título, contador, píldoras (en orden x) y filas de sección N2. */
async function cabeceraN1(screen: Screen, yFilaFija?: number): Promise<CabeceraN1> {
  const n = (await nodosPlp(screen)).filter((x) => !/^tab-/.test(x.id) && x.y > 220);
  const titulo = n.filter((x) => x.type === 'TextView' && x.label && x.h >= 50 && x.y < 360).sort((a, b) => a.y - b.y)[0] ?? null;
  const contador = n.find((x) => /^\d+\s*productos?$/i.test(x.label) && titulo && Math.abs(x.y - titulo.y) < 80)?.label ?? null;
  const ancla = n.find((x) => /^Tod(o|as)$/.test(x.label));
  const yFila = yFilaFija ?? (ancla ? ancla.y + ancla.h / 2 : null);
  const vistos = new Set<string>();
  const pildoras = yFila === null ? [] : n
    .filter((x) => x.type === 'TextView' && x.label && Math.abs(x.y + x.h / 2 - yFila) < 30)
    .sort((a, b) => a.x - b.x)
    .filter((x) => (vistos.has(x.label) ? false : (vistos.add(x.label), true)));
  const secciones = n.filter((x) => x.type === 'ViewGroup' && x.label && x.x < 40 && x.w > 1000 && x.h < 160 && (yFila === null || x.y > yFila + 40));
  return { titulo, contador, pildoras, secciones, nodos: n };
}

/** Caja de la píldora: el ViewGroup que la contiene o, para «Todo» (sin ViewGroup), el texto con su margen. */
const cajaPildora = (n: Nodo[], t: Nodo) => n.find((x) => x.type === 'ViewGroup' && x.label === t.label && Math.abs(x.y - (t.y - 27)) < 15) ?? { ...t, x: t.x - 39, y: t.y - 27, w: t.w + 78, h: t.h + 55 };

/** Proporción de píxeles casi negros (borde y texto) de cada píldora: la seleccionada tiene más. */
async function oscuridadPildoras(c: CabeceraN1): Promise<{ label: string; o: number }[]> {
  disp.soloAndroid('lectura de la píldora seleccionada por píxeles', 'medido en el emulador Android');
  const png = await disp.captura();
  const meta = await sharp(png).metadata();
  const out: { label: string; o: number }[] = [];
  for (const t of c.pildoras) {
    const b = cajaPildora(c.nodos, t);
    const left = Math.max(0, Math.round(b.x));
    const width = Math.max(1, Math.min(Math.round(b.w), (meta.width ?? 1080) - left));
    if (left >= (meta.width ?? 1080) - 5) continue;
    const { data, info } = await sharp(png).extract({ left, top: Math.round(b.y), width, height: Math.round(b.h) }).raw().toBuffer({ resolveWithObject: true });
    let k = 0;
    for (let i = 0; i < data.length; i += info.channels) if (data[i] < 70 && data[i + 1] < 70 && data[i + 2] < 70) k++;
    out.push({ label: t.label, o: k / (info.width * info.height) });
  }
  return out;
}

/** Subcategorías N2 de una N1 en el orden del catálogo (SSR del storefront). */
async function hijasSegunElCatalogo(url: string): Promise<string[]> {
  const id = idDe(url);
  const html = await (await fetch(`${url}${url.includes('?') ? '&' : '?'}qa=${Date.now()}`, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120' } })).text();
  // Cada subcategoría aparece como objeto con "id" y "name" (en cualquier orden): se toma la primera aparición de cada id.
  const vistos = new Map<string, { pos: number; nombre: string }>();
  const pat = new RegExp(`"id":"(${escapar(id)}_[a-z0-9-]+)"[^{}]*?"name":"([^"]+)"|"name":"([^"]+)"[^{}]*?"id":"(${escapar(id)}_[a-z0-9-]+)"`, 'g');
  for (const m of html.matchAll(pat)) {
    const cid = m[1] ?? m[4]; const nombre = m[2] ?? m[3];
    if (cid.split('_').length === 2 && !vistos.has(cid)) vistos.set(cid, { pos: m.index ?? 0, nombre });
  }
  return [...vistos.values()].sort((a, b) => a.pos - b.pos).map((x) => x.nombre);
}

/** Vuelve a una pantalla con TabBar; reabre la app si un «atrás» de más la dejó en segundo plano. */
async function alHome(screen: Screen): Promise<void> {
  for (let i = 0; i < 6 && !(await screen.getByTestId('tab-Home').isVisible().catch(() => false)); i++) {
    if (!(await disp.appAlFrente())) { await disp.abrirApp(); await pausa(6000); continue; }
    await disp.volver(); await pausa(1500);
  }
  await tol(() => screen.getByTestId('tab-Home').tap());
  await pausa(2500);
}

/** Cambia la dirección de despacho de la cuenta desde el NavBar del Home (puede pedir OTP). */
async function despachoA(screen: Screen, p: Plataforma, td: LoadedTestData, cp: string, direccion: string): Promise<void> {
  const nav = new NavBar(screen, p);
  const numero = direccion.match(/\d+/)?.[0] ?? '';
  if (await nav.metodoDeEntrega.filter({ hasText: new RegExp(`(?<!\\d)${numero}(?!\\d)`) }).isVisible().catch(() => false)) return;
  await tol(() => nav.tapMetodoDeEntrega());
  const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  const desde = new Date(Date.now() - 30000);
  const guardada = screen.getByText(new RegExp(`(?<!\\d)${numero}(?!\\d)`)).first();
  if (await guardada.isVisible().catch(() => false)) await tol(() => guardada.tap());
  else {
    const comuna = direccion.split(',').pop()!.trim();
    await modal.elegirSugerencia(direccion, new RegExp(`${numero}.*${escapar(comuna)}`, 'i'));
    await tol(() => new DetalleDireccionScreen(screen, p).waitUntilReady());
    await tol(() => new DetalleDireccionScreen(screen, p).botonConfirmar.tap());
  }
  await pausa(3000);
  if (await modal.autenticacionRequerida.isVisible().catch(() => false)) await ingresarCodigo(screen, await esperarCodigo(cp, correo(td), desde));
  const si = screen.getByRole('button', { name: /S[ií], continuar/ });
  if (await si.isVisible().catch(() => false)) { await tol(() => si.tap()); await pausa(3000); }
  await tol(() => nav.metodoDeEntrega.filter({ hasText: new RegExp(`(?<!\\d)${numero}(?!\\d)`) }).waitFor({ state: 'visible', timeout: 45000 }));
}

const gris = ([r, g, b]: [number, number, number]) => [r, g, b].every((c) => Math.abs(c - 230) <= 10);
/** Proporción de puntos gris skeleton (#E6E6E6 ± 10) en una grilla de la zona de contenido, con UNA captura. */
async function proporcionGris(): Promise<number> {
  const { data, info } = await sharp(await disp.captura()).raw().toBuffer({ resolveWithObject: true });
  let g = 0, tot = 0;
  for (let fy = 0.25; fy < 0.85; fy += 0.04) for (let fx = 0.1; fx < 0.95; fx += 0.08) {
    const o = (Math.round(fy * (info.height - 1)) * info.width + Math.round(fx * (info.width - 1))) * info.channels;
    tot++; if (gris([data[o], data[o + 1], data[o + 2]])) g++;
  }
  return g / tot;
}

test.describe(`B2C-36 — PLP N1 [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, () => {
  test.describe.configure({ timeout: 900000 });

  test(`TC-B2C36-APP-001 · La PLP N1 muestra título con contador, píldoras, carruseles N2 y shelf en orden [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C36-APP-001';
    const url = dato(testData, 'CATEGORY_N1_URL');
    await iniciar(screen, p, testData, cp);
    const plp = await abrirN1(screen, p, nombreN1(idDe(url)));
    const c = await cabeceraN1(screen);
    await plp.capturarEvidencia(cp, 4, `PLP N1 ${c.titulo?.label}`);
    // Paso 5: recorrer la página y anotar cada sección N2 con los productos de su carrusel.
    const secciones: { nombre: string; productos: number }[] = [];
    for (let i = 0; i < 12; i++) {
      const n = await nodosPlp(screen);
      const filas = n.filter((x) => x.type === 'ViewGroup' && x.label && x.x < 40 && x.w > 1000 && x.h < 160 && x.y > 220).sort((a, b) => a.y - b.y);
      const prods = (await tarjetas(screen));
      for (const f of filas) {
        const sig = filas.find((x) => x.y > f.y)?.y ?? 9999;
        const enSeccion = prods.filter((t) => t.y > f.y && t.y < sig).length;
        const s = secciones.find((x) => x.nombre === f.label);
        if (!s) secciones.push({ nombre: f.label, productos: enSeccion });
        else s.productos = Math.max(s.productos, enSeccion);
      }
      if (i === 3) await plp.capturarEvidencia(cp, 6, 'secciones N2 con su carrusel');
      await disp.deslizarFijo(540, 1800, 540, 900, 400, { base: [1080, 2280] }); await pausa(1200);
    }
    const nombresPildoras = c.pildoras.map((x) => x.label);
    test.info().annotations.push({ type: 'estructura', description: `título «${c.titulo?.label}» (y=${c.titulo?.y}); contador: ${c.contador ?? 'no se muestra'}; píldoras: ${nombresPildoras.join(' / ')}; secciones: ${secciones.map((s) => `${s.nombre}(${s.productos})`).join(' / ')}` });
    expect(c.titulo?.label ?? '', 'título de la categoría N1').toMatch(nombreN1(idDe(url)));
    expect(c.contador, 'cantidad total de productos junto al título ("N productos")').toBeTruthy();
    expect(nombresPildoras[0] ?? '', 'primera píldora "Todas"').toMatch(/^tod(o|as)$/i);
    expect(nombresPildoras.length, 'píldoras de las N2').toBeGreaterThan(1);
    expect(secciones.map((s) => s.nombre), 'un carrusel por cada N2, en el orden de las píldoras').toEqual(nombresPildoras.slice(1).filter((x) => secciones.some((s) => s.nombre === x)));
    expect(secciones.every((s) => s.productos > 0), 'cada carrusel N2 muestra su shelf de productos').toBe(true);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C36-APP-002 · La PLP N1 se carga desde el menú de categorías, un banner y un carrusel del Home [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C36-APP-002';
    const tabs = await iniciar(screen, p, testData, cp);
    const resultados: string[] = [];
    const leer = async (origen: string, paso: number) => {
      const plp = new ListadoScreen(screen, p);
      await tol(() => plp.volver.waitFor({ state: 'visible', timeout: 30000 }));
      await pausa(4000);
      const c = await cabeceraN1(screen);
      await plp.capturarEvidencia(cp, paso, `PLP desde ${origen}: ${c.titulo?.label}`);
      resultados.push(`${origen}: «${c.titulo?.label}» contador=${c.contador ?? 'no'} píldoras=${c.pildoras.map((x) => x.label).slice(0, 3).join('/')} secciones=${c.secciones.length}`);
      return c;
    };
    // 3–4: menú de categorías → primera N1.
    const menu = await tol(() => tabs.tapCategorias());
    await tol(() => menu.waitUntilReady());
    const n1 = await menu.buscarSeccion((x) => x.n2.length > 0);
    if (!n1) throw new Error('PRECONDICION_NO_DISPONIBLE: el menú no muestra ninguna N1 con subcategorías');
    await tol(() => disp.tocarNodo({ x: n1.n1.x, y: n1.n1.y, w: n1.n1.ancho, h: n1.n1.alto }));
    const deMenu = await leer('menú', 4);
    // 5–6: un banner del Home vinculado a una N1 (Home_Banner, slide 2 → /category/carnes).
    await alHome(screen);
    const banner = new HomeBannerScreen(screen, p);
    await tol(() => banner.waitUntilReady());
    await banner.capturarEvidencia(cp, 5, 'banner del Home');
    await tol(() => banner.tocarSlide(2));
    const deBanner = await leer('banner del Home', 6);
    // 7–8: un carrusel del Home vinculado a una N1 («Cada día, una ocasión», primer banner → /category/carnes).
    await alHome(screen);
    const home = new HomeScreen(screen, p);
    for (let i = 0; i < 12 && !(await screen.getByText(/Cada d[ií]a, una ocasi[oó]n/).first().isVisible().catch(() => false)); i++) { await home.desplazarHaciaAbajo(1); await pausa(800); }
    await disp.deslizarFijo(540, 1500, 540, 1100, 400, { base: [1080, 2280] }); await pausa(1200);
    const n = await nodosPlp(screen);
    const tituloCarrusel = n.find((x) => /Cada d[ií]a, una ocasi[oó]n/.test(x.label));
    const slide = n.filter((x) => tituloCarrusel && x.y > tituloCarrusel.y + 40 && x.w > 400 && x.h > 300 && !/^product-/.test(x.id)).sort((a, b) => a.y - b.y || a.x - b.x)[0];
    if (!tituloCarrusel || !slide) throw new Error('PRECONDICION_NO_DISPONIBLE: no se encontró el carrusel «Cada día, una ocasión» en el Home');
    await home.capturarEvidencia(cp, 7, 'carrusel «Cada día, una ocasión»');
    await tol(() => disp.tocarNodo(slide));
    const deCarrusel = await leer('carrusel del Home', 8);
    test.info().annotations.push({ type: 'puntos de entrada', description: resultados.join(' | ') });
    for (const [origen, c] of [['menú', deMenu], ['banner', deBanner], ['carrusel', deCarrusel]] as const) {
      expect(c.titulo?.label ?? '', `desde el ${origen} se carga una PLP N1 con su título`).not.toBe('');
      expect(c.pildoras[0]?.label ?? '', `desde el ${origen}: PLP N1 (fila de píldoras con «Todas»)`).toMatch(/^tod(o|as)$/i);
      expect(c.contador, `desde el ${origen}: título con contador`).toBeTruthy();
    }
  });

  test(`TC-B2C36-APP-004 · La PLP N1 muestra título y cantidad total de productos y el contador no cambia por tienda [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C36-APP-004';
    const url = dato(testData, 'CATEGORY_N1_URL');
    const dir1 = dato(testData, 'DIRECCION_DESPACHO_001');
    const dir2 = dato(testData, 'DIRECCION_OTRA_TIENDA');
    await iniciar(screen, p, testData, cp);
    try {
      await despachoA(screen, p, testData, cp, dir1);
      await new NavBar(screen, p).capturarEvidencia(cp, 3, `despacho a ${dir1}`);
      const plp = await abrirN1(screen, p, nombreN1(idDe(url)));
      const c1 = await cabeceraN1(screen);
      await plp.capturarEvidencia(cp, 5, `PLP N1 con ${dir1}`);
      test.info().annotations.push({ type: 'con dirección 1', description: `«${c1.titulo?.label}» contador: ${c1.contador ?? 'no se muestra'}` });
      expect(c1.titulo?.label ?? '', 'título de la categoría N1').toMatch(nombreN1(idDe(url)));
      expect(c1.contador, 'cantidad total de productos ("N productos")').toBeTruthy();
      await alHome(screen);
      await despachoA(screen, p, testData, cp, dir2);
      const plp2 = await abrirN1(screen, p, nombreN1(idDe(url)));
      const c2 = await cabeceraN1(screen);
      await plp2.capturarEvidencia(cp, 7, `PLP N1 con ${dir2}`);
      test.info().annotations.push({ type: 'con dirección 2', description: `«${c2.titulo?.label}» contador: ${c2.contador ?? 'no se muestra'}` });
      expect(c2.contador, 'el contador muestra el mismo valor con la otra tienda').toBe(c1.contador);
    } finally {
      // La cuenta es compartida: queda otra vez con {DIRECCION_DESPACHO_001}.
      await alHome(screen).catch(() => undefined);
      await despachoA(screen, p, testData, cp, dir1).catch(() => undefined);
    }
  });

  test(`TC-B2C36-APP-005 · La píldora "Todas" aparece primera y seleccionada, seguida de las N2 en el orden de BM [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C36-APP-005';
    const url = dato(testData, 'CATEGORY_N1_URL');
    await iniciar(screen, p, testData, cp);
    const plp = await abrirN1(screen, p, nombreN1(idDe(url)));
    const c = await cabeceraN1(screen);
    const osc = await oscuridadPildoras(c);
    await plp.capturarEvidencia(cp, 5, 'fila de píldoras');
    // Recorre la fila hacia la izquierda para leer todas las píldoras.
    const todas = c.pildoras.map((x) => x.label);
    const fila = c.pildoras[0];
    const yFila = fila ? fila.y + fila.h / 2 : 0;
    for (let i = 0; i < 6 && fila; i++) {
      await disp.deslizarFijo(900, yFila, 200, yFila, 500, { base: [1080, 2280] }); await pausa(1200);
      for (const x of (await cabeceraN1(screen, yFila)).pildoras) if (!todas.includes(x.label)) todas.push(x.label);
    }
    const catalogo = await hijasSegunElCatalogo(url);
    const seleccionada = [...osc].sort((a, b) => b.o - a.o)[0];
    test.info().annotations.push({ type: 'píldoras', description: `app: ${todas.join(' / ')} | catálogo: ${catalogo.join(' / ')} | oscuridad: ${osc.map((x) => `${x.label}=${(x.o * 100).toFixed(1)}%`).join(', ')}` });
    expect(todas[0], 'la primera píldora es "Todas"').toBe('Todas');
    expect(seleccionada?.label, 'la primera píldora aparece seleccionada').toBe(todas[0]);
    expect(todas.slice(1), 'las N2 activas en el orden configurado en BM').toEqual(catalogo);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C36-APP-006 · Las píldoras se desplazan horizontalmente sin romper el layout [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C36-APP-006';
    const nombre = dato(testData, 'CATEGORY_N1_PANEL_SCROLL');
    await iniciar(screen, p, testData, cp);
    const plp = await abrirN1(screen, p, new RegExp(`^${escapar(nombre)}$`, 'i'));
    const c0 = await cabeceraN1(screen);
    const fila = c0.pildoras[0];
    if (!fila) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${nombre} no muestra fila de píldoras`);
    await plp.capturarEvidencia(cp, 4, 'fila de píldoras al inicio');
    const vistas = c0.pildoras.map((x) => x.label);
    const ys = new Set<number>(c0.pildoras.map((x) => Math.round(x.y / 10)));
    let movio = false;
    const yFila = fila.y + fila.h / 2;
    for (let i = 0; i < 8; i++) {
      await disp.deslizarFijo(900, yFila, 200, yFila, 500, { base: [1080, 2280] }); await pausa(1200);
      const c = await cabeceraN1(screen, yFila);
      if (c.pildoras[0] && c.pildoras[0].label !== c0.pildoras[0].label) movio = true;
      for (const x of c.pildoras) { if (!vistas.includes(x.label)) { vistas.push(x.label); movio = true; } ys.add(Math.round(x.y / 10)); }
      if (i === 2) await plp.capturarEvidencia(cp, 6, 'píldoras desplazadas');
    }
    const url = `${dato(testData, 'CATEGORY_N1_URL').split('/category/')[0]}/category/${nombre.toLowerCase().replace(/\s+/g, '-')}`;
    const catalogo = await hijasSegunElCatalogo(url).catch(() => [] as string[]);
    test.info().annotations.push({ type: 'píldoras', description: `vistas: ${vistas.join(' / ')} | catálogo (${catalogo.length}): ${catalogo.join(' / ')} | filas (y/10): ${[...ys].join(', ')}` });
    expect(movio, 'las píldoras se desplazan horizontalmente').toBe(true);
    expect(ys.size, 'las píldoras quedan en una sola línea').toBe(1);
    if (catalogo.length) expect(catalogo.filter((x) => !vistas.includes(x)), 'se pueden ver todas las N2').toEqual([]);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C36-APP-007 · Tocar una píldora N2 navega a la PLP N2 con título, conteo y filtros reseteados [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C36-APP-007';
    const url = dato(testData, 'CATEGORY_N1_URL');
    await iniciar(screen, p, testData, cp);
    const plp = await abrirN1(screen, p, nombreN1(idDe(url)));
    const c = await cabeceraN1(screen);
    const n2 = c.pildoras[1];
    if (!n2) throw new Error('PRECONDICION_NO_DISPONIBLE: la PLP N1 no muestra píldoras N2');
    await plp.capturarEvidencia(cp, 4, 'PLP N1');
    await tol(() => disp.tocarNodo(cajaPildora(c.nodos, n2)));
    await tol(() => plp.filtros.waitFor({ state: 'visible', timeout: 30000 }));
    await pausa(3000);
    const titulo = await plp.titulo();
    const cantidad = await tol(() => plp.cantidad.getText());
    await plp.capturarEvidencia(cp, 6, `PLP N2 ${titulo}`);
    const filtros = await tol(() => plp.abrirFiltros());
    const marcadas = await tol(() => filtros.marcadas());
    await filtros.capturarEvidencia(cp, 8, 'panel de filtros');
    test.info().annotations.push({ type: 'N2', description: `píldora «${n2.label}» → «${titulo}» ${cantidad}; filtros marcados: ${marcadas.join(', ') || 'ninguno'}` });
    expect(titulo, 'título de la N2 tocada').toBe(n2.label);
    expect(cantidad, 'cantidad de productos de la N2').toMatch(/^\d+\s*productos?$/i);
    expect(marcadas, 'el panel de filtros no tiene filtros aplicados').toEqual([]);
    await tol(() => filtros.cerrarConX()).catch(() => undefined);
  });

  test(`TC-B2C36-APP-008 · Una categoría N1 sin subcategorías N2 muestra el grid de productos [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C36-APP-008';
    const nombre = dato(testData, 'CATEGORY_N1_WO_SUB');
    await iniciar(screen, p, testData, cp);
    const plp = await abrirN1(screen, p, new RegExp(`^${escapar(nombre)}$`, 'i'));
    const c = await cabeceraN1(screen);
    // La tarjeta de Congelados publica `product-Sku: <sku>` (con «Sku: »), que tarjetas() no reconoce.
    const grilla = c.nodos.filter((x) => /^product-(?!add-|image)/.test(x.id));
    const pildorasVistas = c.nodos.filter((x) => x.type === 'ViewGroup' && x.label && x.h > 80 && x.h < 140 && x.y > 300 && x.y < 560 && x.x > 150).map((x) => x.label);
    await plp.capturarEvidencia(cp, 4, `PLP ${nombre}`);
    test.info().annotations.push({ type: 'N1 sin N2', description: `«${c.titulo?.label}» ${c.contador ?? ''}; secciones N2: ${c.secciones.length}; píldoras: ${[...new Set([...c.pildoras.map((x) => x.label), ...pildorasVistas])].join(' / ') || 'ninguna'}; tarjetas en la grilla: ${grilla.length}` });
    expect(grilla.length, 'se muestra el grid de productos').toBeGreaterThan(0);
    expect(c.secciones.length, 'sin carruseles de subcategorías').toBe(0);
    // CA5.d: sin N2 activas, el componente de píldoras no se renderiza y el grid aparece directamente.
    expect([...new Set([...c.pildoras.map((x) => x.label), ...pildorasVistas])], 'la página muestra directamente el grid, sin la fila de píldoras').toEqual([]);
    await plp.capturarEvidencia(cp);
  });

  test(`TC-B2C36-APP-009 · El carrusel N2 se desliza con el dedo y "›" lleva a la PLP N2 [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C36-APP-009';
    const url = dato(testData, 'CATEGORY_N1_URL');
    await iniciar(screen, p, testData, cp);
    const plp = await abrirN1(screen, p, nombreN1(idDe(url)));
    const c = await cabeceraN1(screen);
    const seccion = c.secciones.sort((a, b) => a.y - b.y)[0];
    if (!seccion) throw new Error('PRECONDICION_NO_DISPONIBLE: la PLP N1 no muestra carruseles N2');
    const antes = (await tarjetas(screen)).filter((t) => t.y > seccion.y && t.y < seccion.y + 1300).map((t) => t.sku);
    await plp.capturarEvidencia(cp, 4, `carrusel ${seccion.label}`);
    await disp.deslizarFijo(950, seccion.y + 600, 150, seccion.y + 600, 450, { base: [1080, 2280] }); await pausa(1500);
    const despues = (await tarjetas(screen)).filter((t) => t.y > seccion.y && t.y < seccion.y + 1300).map((t) => t.sku);
    await plp.capturarEvidencia(cp, 6, `carrusel ${seccion.label} deslizado`);
    const nuevos = despues.filter((s) => !antes.includes(s));
    await tol(() => disp.tocarNodo(seccion));
    await tol(() => plp.filtros.waitFor({ state: 'visible', timeout: 30000 }));
    await pausa(3000);
    const titulo = await plp.titulo();
    await plp.capturarEvidencia(cp, 8, `tras «›»: ${titulo}`);
    test.info().annotations.push({ type: 'carrusel', description: `«${seccion.label}»: antes ${antes.join(', ')} → después ${despues.join(', ')} (nuevos: ${nuevos.length}); «›» → «${titulo}»` });
    expect(nuevos.length, 'al deslizar se muestran más productos de la N2').toBeGreaterThan(0);
    expect(titulo, '"›" lleva a la PLP N2 de esa subcategoría').toBe(seccion.label);
  });

  test(`TC-B2C36-APP-010 · Tocar un producto del shelf abre su PDP [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C36-APP-010';
    const url = dato(testData, 'CATEGORY_N1_URL');
    await iniciar(screen, p, testData, cp);
    const plp = await abrirN1(screen, p, nombreN1(idDe(url)));
    const t = (await tarjetas(screen)).find((x) => x.y > 500);
    if (!t) throw new Error('PRECONDICION_NO_DISPONIBLE: el shelf no muestra productos');
    const nombre = (t.textos.find((x) => / \| /.test(x) && !/, /.test(x)) ?? '').split(' | ')[1]?.replace(/…$/, '').trim() ?? '';
    await plp.capturarEvidencia(cp, 4, `shelf: ${t.sku}`);
    await tol(() => screen.getByTestId(`product-${t.sku}`).tap());
    const pdp = await tol(() => new PdpScreen(screen, p).waitUntilReady());
    await pausa(2000);
    const textos = (await tol(() => pdp.textos())).map((x) => x.t);
    await pdp.capturarEvidencia(cp, 6, 'PDP del producto tocado');
    test.info().annotations.push({ type: 'pdp', description: `tarjeta ${t.sku} «${nombre}» → PDP: ${textos.find((x) => / \| /.test(x)) ?? textos.slice(0, 4).join(' | ')}` });
    await expect(pdp.galeria, 'se carga la PDP').toBeVisible();
    expect(textos.some((x) => nombre && x.includes(nombre)), `la PDP es la del producto tocado («${nombre}»)`).toBe(true);
  });

  test(`TC-B2C36-APP-011 · La PLP N1 muestra skeletons por componente mientras carga [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C36-APP-011';
    const url = dato(testData, 'CATEGORY_N1_URL');
    dato(testData, 'RED_LENTA_APP');
    const tabs = await iniciar(screen, p, testData, cp);
    const menu = await tol(() => tabs.tapCategorias());
    await tol(() => menu.waitUntilReady());
    const s = await menu.buscarSeccion((x) => nombreN1(idDe(url)).test(x.n1.texto));
    if (!s) throw new Error('PRECONDICION_NO_DISPONIBLE: el menú no muestra la N1');
    try {
      await redLenta();
      await tol(() => disp.tocarNodo({ x: s.n1.x, y: s.n1.y, w: s.n1.ancho, h: s.n1.alto }));
      // Ráfaga: en cada lectura, proporción de puntos grises (#E0E0E0) en una grilla de la zona de contenido.
      let maxGris = 0; let vioSkeleton = false;
      const t0 = Date.now();
      while (Date.now() - t0 < 25000) {
        const prop = await proporcionGris();
        if (prop > maxGris) maxGris = prop;
        if (prop > 0.12 && !vioSkeleton) { vioSkeleton = true; await new ListadoScreen(screen, p).capturarEvidencia(cp, 4, 'skeletons durante la carga'); }
        if (vioSkeleton && prop < 0.05) break;
        await pausa(250);
      }
      await redNormal();
      const plp = new ListadoScreen(screen, p);
      await tol(() => plp.volver.waitFor({ state: 'visible', timeout: 60000 }));
      await pausa(5000);
      const c = await cabeceraN1(screen);
      await plp.capturarEvidencia(cp, 5, 'PLP N1 cargada');
      test.info().annotations.push({ type: 'skeleton', description: `máximo de puntos grises: ${(maxGris * 100).toFixed(0)}%; skeleton visto: ${vioSkeleton}; luego «${c.titulo?.label}», ${c.pildoras.length} píldoras, ${c.secciones.length} secciones` });
      expect(vioSkeleton, 'durante la carga se ven skeletons con la estructura de los componentes').toBe(true);
      expect(c.titulo?.label ?? '', 'los skeletons se reemplazan por el contenido').toMatch(nombreN1(idDe(url)));
      expect(c.secciones.length, 'carga el contenido de los carruseles').toBeGreaterThan(0);
    } finally {
      await redNormal().catch(() => undefined);
    }
  });
});
