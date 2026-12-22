import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token, LoadedTestData } from '../tests/support/testData';
import type { Plataforma } from '../tests/support/rutasEvidencia';
import { TabBar } from './pages/TabBar';
import { NavBar } from './pages/NavBar';
import { BuscarScreen } from './pages/BuscarScreen';
import { ListadoScreen } from './pages/ListadoScreen';
import { PdpScreen } from './pages/PdpScreen';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { tolerante } from './support/tolerante';
import { arrancarInvitado, invitadoConDireccion, visibleEn } from './support/entregaApp';
import { adbSoloAndroid, adbEmu, captura, tamanoPantalla } from './support/dispositivo';
import { proporcionClara } from './support/pixeles';
import { nodos, tiene, sesion, esperarCodigo, ingresarCodigo } from './support/sesionOtp';
import { irAHome } from './support/carroApp';

/**
 * B2C-18 — SRP en la app nativa (Android, build v1.0.1, invitado).
 *
 * La planilla no declara `Plataforma:` (trae "Viewport: App iOS/Android"): se corre en Android y
 * iOS queda Pendiente, como el resto de las planillas APP de Unimarc.
 *
 * APP-006 usa {DIRECCION_DESPACHO_002}, declarado en su fila el 2026-12-01 (antes no declaraba dirección).
 *
 * 2026-12-21: APP-012/013 corren LOGUEADOS ({USER_AUTH_001} declarado en la fila): la App exige sesión
 * para confirmar retiro. 013 usa {SKU_SIN_STOCK_RETIRO} y ambos necesitan ese SKU con allocation 0 en
 * la tienda de {TIENDA_RETIRO_001} (smu-inv-uni-671). APP-015 necesita un producto de la SRP con
 * isSponsor=Yes en BM; 028/030/034, los content assets <término>-srp-grid-banner / -srp-banner-circular
 * (data temporal: se crea en BM antes de correr y se borra al terminar).
 *
 * Sin `test()` (Bloqueado Data): APP-016 a 019 (srpLeche con imágenes de banners-sponsor inexistentes)
 * y 020 a 024 (el content asset srp-term-banners no existe en DEV y su formato no está documentado).
 */
const PLATAFORMA = 'Android' as const;
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));

function dato(testData: LoadedTestData, nombre: string): string {
  const v = token(testData, nombre);
  if (!v) throw new Error(`Falta {${nombre}} en el Excel de data`);
  return v;
}

/** Abre el tab Buscar, escribe el término y confirma con "Buscar" del teclado; espera el encabezado. */
async function buscarDesdeTab(screen: Screen, p: Plataforma, termino: string, esperarResultados = true): Promise<{ buscar: BuscarScreen; srp: ListadoScreen }> {
  // Tras borrar los datos la app a veces vuelve al splash o abre sola «Elige tu método de entrega»
  // sobre el Home: se espera la TabBar y se cierra el modal si quedó abierto.
  const tab = screen.getByTestId('tab-Buscar');
  for (let i = 0; i < 4 && !(await visibleEn(tab, 20000)); i++) {
    const modal = new MetodoEntregaModal(screen, p);
    if (await visibleEn(modal.titulo, 2000)) await tol(() => modal.cerrar());
  }
  await tol(() => tab.tap());
  const buscar = await tol(() => new BuscarScreen(screen, p).waitUntilReady());
  // El emulador a veces pierde una tecla ("lech"): se confirma lo escrito antes de dar Enter.
  for (let i = 0; i < 3; i++) {
    await tol(() => buscar.campo.fill(termino));
    if ((await tol(() => buscar.campo.getText())).trim() === termino) break;
  }
  await tol(() => screen.pressButton('ENTER'));
  const srp = new ListadoScreen(screen, p);
  if (esperarResultados) await tol(() => buscar.resultadoPara(termino).waitFor({ state: 'visible', timeout: 45000 }));
  return { buscar, srp };
}

interface Tarjeta {
  sku: string;
  label: string;
  y: number;
  x: number;
  w: number;
  h: number;
  agregar: boolean;
  /** Texto de la tarjeta que dice que no se puede agregar ("Ver similares", "No disponible"…). */
  sinStock: boolean;
}

/** Las tarjetas de producto visibles, en orden de lectura, con su botón «Agregar» y su imagen. */
async function tarjetasVisibles(screen: Screen): Promise<Tarjeta[]> {
  const out: Tarjeta[] = [];
  const dentro = (n: any, pred: (x: any) => boolean): boolean => pred(n) || (n.children ?? []).some((c: any) => dentro(c, pred));
  const recorrer = (n: any) => {
    const id = n.identifier ?? n.resourceId ?? '';
    const m = /^product-(\d[\w-]*)$/.exec(id);
    if (m) {
      const sku = m[1];
      const b = n.bounds ?? n.rect;
      const label = (n.children ?? []).map((c: any) => c.label ?? '').find((l: string) => /\$\d/.test(l)) ?? '';
      out.push({
        sku,
        label,
        y: b?.y ?? 0,
        x: b?.x ?? 0,
        w: b?.width ?? 0,
        h: b?.height ?? 0,
        agregar: dentro(n, (x) => (x.identifier ?? x.resourceId ?? '') === `product-add-${sku}`),
        sinStock: dentro(n, (x) => /ver (productos )?similares|no disponible|pronto disponible|agotado/i.test(`${x.text ?? ''} ${x.label ?? ''}`)),
      });
      return;
    }
    for (const c of n.children ?? []) recorrer(c);
  };
  for (const n of await screen.viewTree()) recorrer(n);
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * ¿La tarjeta muestra imagen? El árbol no expone la imagen del shelf: se mira la mitad superior de
 * la tarjeta en la captura; sin imagen es casi todo blanco (el fondo de la tarjeta).
 */
async function tieneImagen(t: Tarjeta): Promise<boolean> {
  const png = await captura();
  const recorte = { left: Math.round(t.x + 30), top: Math.round(t.y + 30), width: Math.round(t.w - 120), height: Math.round(t.h * 0.3) };
  return (await proporcionClara(png, recorte)) < 0.9;
}

/** Disponibilidad de las primeras `n` tarjetas (sku → tiene «Agregar»), desplazándose y volviendo arriba. */
async function disponibilidad(screen: Screen, n = 16): Promise<Map<string, boolean>> {
  const vistos = new Map<string, boolean>();
  const limite = (await tamanoPantalla())[1] - 300;
  let swipes = 0;
  let quietas = 0;
  for (let i = 0; i < 40 && vistos.size < n; i++) {
    const antes = vistos.size;
    // Solo tarjetas enteras a la vista: una cortada por la TabBar no muestra su «Agregar».
    for (const t of await tol(() => tarjetasVisibles(screen))) {
      if (vistos.has(t.sku) || !t.label || t.y < 0 || t.y + t.h > limite) continue;
      vistos.set(t.sku, t.agregar && !t.sinStock);
    }
    if (vistos.size >= n) break;
    quietas = vistos.size === antes ? quietas + 1 : 0;
    if (quietas >= 3) break;
    await tol(() => screen.swipe('up'));
    swipes++;
  }
  for (let i = 0; i <= swipes; i++) await tol(() => screen.swipe('down'));
  return new Map([...vistos].slice(0, n));
}

function resumen(m: Map<string, boolean>): string {
  return [...m].map(([s, a]) => `${s.replace(/^0+/, '')}:${a ? 'Agregar' : 'sin Agregar'}`).join(', ');
}

function cambios(a: Map<string, boolean>, b: Map<string, boolean>): string[] {
  return [...b].filter(([s, v]) => a.has(s) && a.get(s) !== v).map(([s]) => s);
}

/** Pone la app en retiro en tienda con la tienda dada (desde el selector de entrega del Home). */
async function fijarRetiro(screen: Screen, p: Plataforma, tienda: string): Promise<void> {
  await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
  const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  await tol(() => modal.pestanaRetiro.tap());
  await modal.elegirTienda(tienda, tienda.replace(/^unimarc\s+/i, ''));
  await pausa(5000);
}

/**
 * Responde lo que sigue a un cambio de método de entrega con sesión: «Autenticación requerida» (OTP),
 * «Algunos productos podrían agotarse» (Sí, continuar) y «Ahora no».
 */
async function seguirCambio(screen: Screen, cp: string, correo: string, desde: Date): Promise<void> {
  let otp = false;
  for (let i = 0; i < 20; i++) {
    const n = await nodos(screen);
    if (!otp && tiene(n, /Autenticaci[oó]n requerida/)) { await ingresarCodigo(screen, await esperarCodigo(cp, correo, desde)); otp = true; await pausa(4000); continue; }
    const si = screen.getByRole('button', { name: /S[ií], continuar/ });
    if (tiene(n, /Algunos productos podr[ií]an agotarse/) && (await si.isVisible().catch(() => false))) { await si.tap().catch(() => {}); await pausa(4000); continue; }
    if (tiene(n, /^Ahora no$/)) { await tol(() => screen.getByText('Ahora no').tap()); await pausa(3000); continue; }
    if (i > 3 && !tiene(n, /Autenticaci[oó]n requerida|Algunos productos podr[ií]an agotarse/)) return;
    await pausa(2500);
  }
}

/** Sesión con {USER_AUTH_001} y retiro en la tienda dada (la App exige sesión para confirmar retiro). */
async function logueadoConRetiro(screen: Screen, p: Plataforma, cp: string, testData: LoadedTestData, tienda: string): Promise<string> {
  const correo = dato(testData, 'USER_AUTH_001').split('/')[0].trim();
  await sesion(screen, p, cp, correo, /Karl|Comprador/i);
  // sesion() deja la app en «Mi cuenta»: el selector de entrega está en el Home.
  await irAHome(screen);
  const nav = new NavBar(screen, p);
  const cabecera = async () => (await screen.getByTestId('delivery-open').getText().catch(() => '')) || '';
  const lugar = tienda.replace(/^unimarc\s+/i, '');
  if (!(await cabecera()).includes(lugar)) {
    const desde = new Date(Date.now() - 30000);
    await fijarRetiro(screen, p, tienda);
    await seguirCambio(screen, cp, correo, desde);
  }
  const ahora = await cabecera();
  test.info().annotations.push({ type: 'cabecera de entrega', description: ahora });
  if (!ahora.includes(lugar)) throw new Error(`PRECONDICION_NO_DISPONIBLE: no quedó retiro en ${tienda} (cabecera «${ahora}»)`);
  await nav.capturarEvidencia(cp, 1, `sesión iniciada con retiro en ${tienda}`);
  return correo;
}

/** Vuelve la cuenta a despacho a {DIRECCION_DESPACHO_001} (estado habitual de la cuenta compartida). */
async function volverADespacho(screen: Screen, p: Plataforma, cp: string, correo: string, testData: LoadedTestData): Promise<void> {
  const calle = dato(testData, 'DIRECCION_DESPACHO_001').split(',')[0].trim();
  for (let i = 0; i < 4 && !(await visibleEn(screen.getByTestId('delivery-open'), 3000)); i++) await screen.pressButton('BACK').catch(() => {});
  if (((await screen.getByTestId('delivery-open').getText().catch(() => '')) || '').includes(calle)) return;
  await tol(() => screen.getByTestId('delivery-open').tap());
  const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  await tol(() => modal.pestanaDespacho.tap());
  await pausa(4000);
  const desde = new Date(Date.now() - 30000);
  await tol(() => screen.getByText(new RegExp(`^${calle}`)).first().tap());
  await pausa(4000);
  await seguirCambio(screen, cp, correo, desde);
}

/** Textos de los nodos que quedan entre `arriba` (y) y `abajo` (y), sin contar las tarjetas de producto. */
async function textosEntre(screen: Screen, arriba: number, abajo: number, excluir?: { y: number; h: number }): Promise<string[]> {
  const out: string[] = [];
  const r = (x: any) => {
    const b = x.bounds ?? x.rect;
    const id = String(x.identifier ?? x.resourceId ?? '');
    if (/^product-/.test(id)) return;
    const t = String(x.label ?? x.text ?? '').trim();
    const enExcluida = excluir && b && b.y >= excluir.y && b.y + (b.height ?? 0) <= excluir.y + excluir.h;
    if (b && t && !enExcluida && b.y >= arriba && b.y + (b.height ?? 0) <= abajo) out.push(t);
    for (const c of x.children ?? []) r(c);
  };
  for (const x of await screen.viewTree()) r(x);
  return [...new Set(out)];
}

/** Recorre el listado hasta que deja de crecer; devuelve los SKU en orden de aparición (con repetidos contados aparte). */
async function recorrerHastaElFinal(screen: Screen): Promise<{ orden: string[]; vistas: number }> {
  const orden: string[] = [];
  let vistas = 0;
  let quietas = 0;
  for (let i = 0; i < 90 && quietas < 4; i++) {
    const antes = orden.length;
    for (const t of await tol(() => tarjetasVisibles(screen))) { vistas++; if (!orden.includes(t.sku)) orden.push(t.sku); }
    quietas = orden.length === antes ? quietas + 1 : 0;
    await tol(() => screen.swipe('up'));
    await pausa(1500);
  }
  return { orden, vistas };
}

/**
 * Recorre el listado con la red del emulador lenta hasta que dejan de aparecer productos nuevos:
 * eso es la carga inicial (la página siguiente queda pendiente, con el indicador al pie). Devuelve
 * los SKU en orden y restaura la red al terminar.
 */
async function contarConRedLenta(screen: Screen, alFinal: () => Promise<void>): Promise<string[]> {
  const orden: string[] = [];
  adbSoloAndroid('svc wifi disable');
  adbEmu('network speed gsm');
  adbEmu('network delay umts');
  try {
    let quietas = 0;
    for (let i = 0; i < 60 && quietas < 3; i++) {
      const antes = orden.length;
      for (const t of await tol(() => tarjetasVisibles(screen))) if (!orden.includes(t.sku)) orden.push(t.sku);
      quietas = orden.length === antes ? quietas + 1 : 0;
      await tol(() => screen.swipe('up'));
    }
    await alFinal();
  } finally {
    adbEmu('network speed full');
    adbEmu('network delay none');
    adbSoloAndroid('svc wifi enable');
  }
  return orden;
}

test.describe(`B2C-18 — SRP en la app (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 600000 });

  test(`TC-B2C18-APP-001 · «Buscar» del teclado abre la SRP con filtros y chips de categorías [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-001';
    const termino = dato(testData, 'SEARCH_TERM_001');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { buscar, srp } = await buscarDesdeTab(screen, p, termino);
    await srp.capturarEvidencia(cp, 4, `SRP de "${termino}"`);
    await expect(buscar.resultadoPara(termino), 'encabezado de la SRP del término').toBeVisible();
    await expect(srp.iconoFiltros, 'acceso a filtros').toBeVisible();
    await expect(screen.getByRole('button', { name: /^Filtrar por / }).first(), 'chips de categorías asociadas').toBeVisible();
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-002 · «Ver todos los productos» de las sugerencias abre la SRP [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-002';
    const termino = dato(testData, 'SEARCH_TERM_001');
    await arrancarInvitado(screen, device, bundleId!, p);
    await tol(() => new TabBar(screen, p).tapBuscar());
    const buscar = await tol(() => new BuscarScreen(screen, p).waitUntilReady());
    await tol(() => buscar.campo.fill(termino));
    await pausa(6000);
    adbSoloAndroid('input keyevent 111'); // oculta el teclado para ver el panel completo
    await pausa(1500);
    await buscar.capturarEvidencia(cp, 4, 'sugerencias del término (sin tocar Buscar)');
    // El panel puede ser más largo que la pantalla: se recorre antes de concluir.
    const verTodos = screen.getByText(/ver todos( los productos)?/i).first();
    let visible = await visibleEn(verTodos, 3000);
    for (let i = 0; i < 4 && !visible; i++) {
      await tol(() => screen.swipe('up'));
      visible = await visibleEn(verTodos, 1500);
    }
    await buscar.capturarEvidencia(cp, 5, 'final del panel de sugerencias');
    expect(visible, 'el panel de sugerencias ofrece «Ver todos los productos»').toBe(true);
    await tol(() => verTodos.tap());
    await expect(buscar.resultadoPara(termino)).toBeVisible({ timeout: 30000 });
    await buscar.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-003 · La SRP muestra término, cantidad, chips, grilla, filtros y ordenamiento [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-003';
    const termino = dato(testData, 'SEARCH_TERM_001');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { buscar, srp } = await buscarDesdeTab(screen, p, termino);
    await srp.capturarEvidencia(cp, 5, 'elementos de la SRP');
    await expect(buscar.resultadoPara(termino), 'término destacado').toHaveText(new RegExp(`Resultado para .${termino}.`));
    await expect(screen.getByText(/^\s*\d+ productos?$/).first(), 'cantidad total de resultados').toBeVisible();
    await expect(screen.getByRole('button', { name: /^Filtrar por / }).first(), 'chips de categorías').toBeVisible();
    expect((await tarjetasVisibles(screen)).length, 'grilla de productos').toBeGreaterThan(1);
    await expect(srp.iconoFiltros, 'acceso a filtros').toBeVisible();
    // El orden vive dentro del mismo modal («Ordena tus productos»).
    await tol(() => srp.iconoFiltros.tap());
    await expect(screen.getByText('Ordena tus productos'), 'opciones de ordenamiento').toBeVisible({ timeout: 15000 });
    await srp.capturarEvidencia(cp, 6, 'opciones de ordenamiento en «Selecciona tus filtros»');
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-004 · Tocar un producto de la SRP abre su PDP [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-004';
    const termino = dato(testData, 'SEARCH_TERM_001');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { srp } = await buscarDesdeTab(screen, p, termino);
    const [primera] = await tol(() => tarjetasVisibles(screen));
    const nombre = (primera.label.split(', ').find((x) => x.includes('|')) ?? '').split('|').pop()!.trim().replace(/…$/, '');
    await srp.capturarEvidencia(cp, 5, `primer producto: ${nombre}`);
    await tol(() => srp.tarjeta(primera.sku).tap());
    const pdp = await tol(() => new PdpScreen(screen, p).waitUntilReady());
    await pausa(2000);
    await expect(screen.getByText(new RegExp(nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).first(), `la PDP es de "${nombre}"`).toBeVisible({ timeout: 15000 });
    await pdp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-005 · Tocar un chip de categoría abre la PLP de esa categoría [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-005';
    const termino = dato(testData, 'SEARCH_TERM_001');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { buscar, srp } = await buscarDesdeTab(screen, p, termino);
    const chip = screen.getByRole('button', { name: /^Filtrar por / }).first();
    const nombre = (await chip.getText()).replace(/^Filtrar por /, '').trim();
    await srp.capturarEvidencia(cp, 5, `primer chip: ${nombre}`);
    await tol(() => chip.tap());
    await pausa(6000);
    await srp.capturarEvidencia(cp, 6, 'tras tocar el chip');
    const sigueEnSrp = await buscar.resultadoPara(termino).isVisible().catch(() => false);
    const titulo = await new ListadoScreen(screen, p).titulo();
    test.info().annotations.push({ type: 'tras el chip', description: `sigue en la SRP: ${sigueEnSrp}; primer texto: ${titulo}` });
    expect(sigueEnSrp, `el chip «${nombre}» abre la PLP y no se queda en la SRP de "${termino}" filtrada`).toBe(false);
    expect(titulo, 'el título de la PLP coincide con el chip').toBe(nombre);
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-006 · Agregar desde la SRP suma el producto al carro sin salir de la SRP [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-006';
    const termino = dato(testData, 'SEARCH_TERM_001');
    const direccion = dato(testData, 'DIRECCION_DESPACHO_002');
    // Precondición: invitado recién instalado (carro vacío) con la dirección que declara la fila.
    const tabs = await invitadoConDireccion(screen, device, bundleId!, p, direccion);
    await expect(tabs.floatingPill, 'precondición: carro vacío').toBeHidden({ timeout: 5000 });
    const { buscar, srp } = await buscarDesdeTab(screen, p, termino);
    const limite = (await tamanoPantalla())[1] - 300;
    const disponible = (await tarjetasVisibles(screen)).find((t) => t.agregar && t.y >= 0 && t.y + t.h <= limite);
    expect(disponible, 'hay un producto disponible a la vista').toBeTruthy();
    await srp.capturarEvidencia(cp, 4, `SRP de "${termino}" antes de agregar`);
    await tol(() => srp.botonAgregar(disponible!.sku).tap());
    await pausa(4000);
    await srp.capturarEvidencia(cp, 5, 'tras tocar «Agregar»');
    // El carro flotante se anuncia "Ver carro, 1 unidades" (y muestra "$58.810 para despacho gratis" + "1"), y el shelf pasa a "En carro 1 un.".
    await expect(tabs.floatingPill, 'aparece el carro flotante').toBeVisible({ timeout: 20000 });
    const pill = (await tabs.floatingPill.getText()).replace(/\s+/g, ' ').trim();
    test.info().annotations.push({ type: 'carro flotante', description: pill });
    expect(pill, 'el contador del carro muestra 1').toMatch(/(^|\D)1 unidad(es)?/);
    await expect(screen.getByText(/^1 un\.?$/).first(), 'el shelf queda «En carro 1 un.»').toBeVisible({ timeout: 10000 });
    await expect(buscar.resultadoPara(termino), `la App sigue en la SRP de "${termino}"`).toBeVisible();
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-007 · «Filtros» en la SRP abre el modal de filtros [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-007';
    const termino = dato(testData, 'SEARCH_TERM_001');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { srp } = await buscarDesdeTab(screen, p, termino);
    await tol(() => srp.iconoFiltros.tap());
    await expect(screen.getByText('Selecciona tus filtros'), 'modal de filtros').toBeVisible({ timeout: 15000 });
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-008 · La carga inicial muestra 50 productos con la estructura de shelf [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-008';
    const termino = dato(testData, 'SEARCH_TERM_50+_SKUS');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { srp } = await buscarDesdeTab(screen, p, termino);
    const total = Number((await screen.getByText(/^\s*\d+ productos?$/).first().getText()).replace(/\D/g, ''));
    test.info().annotations.push({ type: 'total', description: String(total) });
    expect(total, 'precondición: el término devuelve más de 50 productos').toBeGreaterThan(50);

    // Paso 6: tres productos de la grilla (tarjetas enteras a la vista).
    const limite = (await tamanoPantalla())[1] - 300;
    const tres = (await tarjetasVisibles(screen)).filter((t) => t.label && t.y >= 0 && t.y + t.h <= limite).slice(0, 3);
    await srp.capturarEvidencia(cp, 6, 'estructura de shelf de los primeros productos');
    expect(tres.length, 'tarjetas enteras a la vista').toBeGreaterThan(0);
    for (const t of tres) {
      expect.soft(await tieneImagen(t), `${t.sku}: imagen`).toBe(true);
      expect.soft(t.label, `${t.sku}: nombre ("Marca | Nombre")`).toMatch(/\|/);
      expect.soft(t.label, `${t.sku}: precio`).toMatch(/\$[\d.]+/);
      expect.soft(t.agregar, `${t.sku}: botón «Agregar»`).toBe(true);
    }

    // Paso 5: contar lo cargado antes del indicador. La página siguiente llega en menos de un
    // segundo y el indicador (un ícono giratorio, fuera del árbol) no alcanza a verse: con la red
    // del emulador lenta, el listado se detiene en la carga inicial con el indicador al pie.
    const orden = await contarConRedLenta(screen, async () => {
      await srp.capturarEvidencia(cp, 5, 'final de la carga inicial con el indicador de carga');
    });
    test.info().annotations.push({ type: 'carga inicial', description: String(orden.length) });
    expect(orden.length, 'la carga inicial muestra 50 productos').toBe(50);
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-009 · Al final del listado se carga el siguiente bloque con scroll infinito [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-009';
    const termino = dato(testData, 'SEARCH_TERM_50+_SKUS');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { srp } = await buscarDesdeTab(screen, p, termino);
    const inicial = await contarConRedLenta(screen, async () => {
      await srp.capturarEvidencia(cp, 5, 'producto 50: indicador de carga al pie');
    });
    // Con la red normal, seguir desplazándose agrega el bloque siguiente sin tocar nada.
    const orden = [...inicial];
    for (let i = 0; i < 12 && orden.length <= inicial.length + 4; i++) {
      await tol(() => screen.swipe('up'));
      await pausa(1500);
      for (const t of await tol(() => tarjetasVisibles(screen))) if (!orden.includes(t.sku)) orden.push(t.sku);
    }
    await srp.capturarEvidencia(cp, 6, `listado con ${orden.length} productos tras seguir desplazándose`);
    test.info().annotations.push({ type: 'productos', description: `carga inicial ${inicial.length}; después ${orden.length}` });
    expect(inicial.length, 'carga inicial de 50').toBe(50);
    expect(orden.length, 'se agregan los siguientes productos sin paginación').toBeGreaterThan(50);
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-010 · Sin método de entrega la SRP muestra la disponibilidad general [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-010';
    const termino = dato(testData, 'SEARCH_TERM_001');
    const tabs = await arrancarInvitado(screen, device, bundleId!, p);
    const nav = new NavBar(screen, p);
    await expect(nav.metodoDeEntrega, 'precondición: sin dirección ni tienda').toHaveText(/Elige una forma de entrega/);
    await nav.capturarEvidencia(cp, 1, 'invitado sin método de entrega');
    void tabs;
    const { srp } = await buscarDesdeTab(screen, p, termino);
    const disp = await disponibilidad(screen, 12);
    test.info().annotations.push({ type: 'disponibilidad', description: resumen(disp) });
    await srp.capturarEvidencia(cp, 5, 'disponibilidad sin método de entrega');
    expect(disp.size, 'la SRP muestra productos').toBeGreaterThan(0);
    expect([...disp.values()].every(Boolean), `todos con «Agregar» (catálogo general): ${resumen(disp)}`).toBe(true);
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-011 · Con despacho a domicilio la SRP muestra disponibilidad según la tienda de la dirección [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-011';
    const termino = dato(testData, 'SEARCH_TERM_001');
    const direccion = dato(testData, 'DIRECCION_DESPACHO_002');
    await arrancarInvitado(screen, device, bundleId!, p);
    await buscarDesdeTab(screen, p, termino);
    const general = await disponibilidad(screen, 30);
    await invitadoConDireccion(screen, device, bundleId!, p, direccion);
    const nav = new NavBar(screen, p);
    await nav.capturarEvidencia(cp, 1, `despacho a ${direccion}`);
    const { srp } = await buscarDesdeTab(screen, p, termino);
    const tienda = await disponibilidad(screen, 30);
    const distintos = cambios(general, tienda);
    test.info().annotations.push({ type: 'general', description: resumen(general) }, { type: 'con despacho', description: resumen(tienda) });
    await srp.capturarEvidencia(cp, 5, `disponibilidad con despacho (${distintos.length} cambian)`);
    expect(distintos.length, `la disponibilidad se resuelve por la tienda de la dirección (cambia respecto del catálogo general): general ${resumen(general)} / despacho ${resumen(tienda)}`).toBeGreaterThan(0);
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-012 · Con retiro en tienda la SRP muestra disponibilidad según el stock de la tienda [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-012';
    const termino = dato(testData, 'SEARCH_TERM_001');
    const tiendaRetiro = dato(testData, 'TIENDA_RETIRO_001');
    // Sin stock en la tienda (allocation 0 en smu-inv-uni-671 durante la corrida, BM 2026-12-21).
    const sinStock = dato(testData, 'SKU_SIN_STOCK_RETIRO');
    // Línea base: catálogo general (invitado sin método de entrega).
    await arrancarInvitado(screen, device, bundleId!, p);
    await buscarDesdeTab(screen, p, termino);
    const general = await disponibilidad(screen, 30);
    // La App exige sesión para confirmar retiro: el caso corre con {USER_AUTH_001} (declarado en la fila).
    const correo = await logueadoConRetiro(screen, p, cp, testData, tiendaRetiro);
    const { srp } = await buscarDesdeTab(screen, p, termino);
    const tienda = await disponibilidad(screen, 30);
    const distintos = cambios(general, tienda);
    test.info().annotations.push({ type: 'general', description: resumen(general) }, { type: 'con retiro', description: resumen(tienda) });
    await srp.capturarEvidencia(cp, 5, `disponibilidad con retiro (${distintos.length} cambian)`);
    if (!general.has(sinStock) || !tienda.has(sinStock)) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${sinStock} no está entre los primeros productos de la SRP`);
    expect.soft(general.get(sinStock), `${sinStock} se puede agregar en el catálogo general`).toBe(true);
    expect(tienda.get(sinStock), `${sinStock} (stock 0 en ${tiendaRetiro}) no se puede agregar con retiro en ${tiendaRetiro}: general ${resumen(general)} / retiro ${resumen(tienda)}`).toBe(false);
    await srp.capturarEvidencia(cp);
    await volverADespacho(screen, p, cp, correo, testData).catch(() => {});
  });

  test(`TC-B2C18-APP-013 · Un producto sin stock se muestra como «Pronto disponible», sin «Agregar» y con «Ver similares» [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-013';
    const termino = dato(testData, 'SEARCH_TERM_001');
    const tiendaRetiro = dato(testData, 'TIENDA_RETIRO_001');
    const sku = dato(testData, 'SKU_SIN_STOCK_RETIRO');
    const correo = await logueadoConRetiro(screen, p, cp, testData, tiendaRetiro);
    const { srp } = await buscarDesdeTab(screen, p, termino);
    await srp.capturarEvidencia(cp, 4, `SRP de ${termino} con retiro en ${tiendaRetiro}`);
    // Paso 5: ubicar la tarjeta del producto sin stock.
    const tarjeta = screen.getByTestId(`product-${sku}`);
    for (let i = 0; i < 25 && !(await visibleEn(tarjeta, 1500)); i++) await tol(() => screen.swipe('up'));
    if (!(await visibleEn(tarjeta, 3000))) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${sku} no aparece en la SRP de ${termino}`);
    // La tarjeta tiene que quedar entera sobre la TabBar y el «Ver carro» flotante (si no, sus botones no están en el árbol).
    const limiteInferior = (await tamanoPantalla())[1] - 450;
    for (let i = 0; i < 6; i++) {
      const b = await tarjeta.boundingBox().catch(() => null);
      if (b && b.y >= 250 && b.y + b.height <= limiteInferior) break;
      if (!b || b.y + b.height > limiteInferior) await tol(() => screen.swipe('up'));
      else await tol(() => screen.swipe('down'));
      await pausa(1500);
    }
    await pausa(1000);
    const textos: string[] = [];
    const r = (x: any) => { const t = String(x.label ?? x.text ?? '').trim(); if (t) textos.push(t); for (const c of x.children ?? []) r(c); };
    const buscarNodo = (n: any): any => ((n.identifier ?? n.resourceId) === `product-${sku}` ? n : (n.children ?? []).map(buscarNodo).find(Boolean));
    const nodo = (await screen.viewTree()).map(buscarNodo).find(Boolean);
    if (nodo) r(nodo);
    const agregar = await screen.getByTestId(`product-add-${sku}`).isVisible().catch(() => false);
    test.info().annotations.push({ type: 'tarjeta', description: [...new Set(textos)].join(' | ').slice(0, 500) });
    await srp.capturarEvidencia(cp, 5, `tarjeta de ${sku} sin stock en ${tiendaRetiro}`, { elemento: tarjeta });
    expect.soft(textos.some((t) => /Pronto disponible/i.test(t)), 'etiqueta «Pronto disponible»').toBe(true);
    expect.soft(agregar, 'sin botón «Agregar»').toBe(false);
    expect(textos.some((t) => /Ver similares/i.test(t)), 'botón «Ver similares»').toBe(true);
    await srp.capturarEvidencia(cp);
    await volverADespacho(screen, p, cp, correo, testData).catch(() => {});
  });

  test(`TC-B2C18-APP-014 · Cambiar el método de entrega desde la SRP actualiza la disponibilidad sin salir [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-014';
    const termino = dato(testData, 'SEARCH_TERM_001');
    const direccion = dato(testData, 'DIRECCION_DESPACHO_002');
    const tiendaRetiro = dato(testData, 'TIENDA_RETIRO_001');
    await invitadoConDireccion(screen, device, bundleId!, p, direccion);
    const { buscar, srp } = await buscarDesdeTab(screen, p, termino);
    await srp.capturarEvidencia(cp, 4, `SRP con despacho a ${direccion}`);
    // Paso 5: el cambio de método tiene que hacerse desde la SRP.
    const selector = screen.getByTestId('delivery-open');
    const enSrp = await visibleEn(selector, 5000);
    await srp.capturarEvidencia(cp, 5, enSrp ? 'selector de entrega en la SRP' : 'la SRP no muestra el selector de entrega');
    expect(enSrp, 'la SRP ofrece cambiar el método de entrega').toBe(true);
    await tol(() => selector.tap());
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await tol(() => modal.pestanaRetiro.tap());
    await modal.elegirTienda(tiendaRetiro, tiendaRetiro.replace(/^unimarc\s+/i, ''));
    await pausa(6000);
    await expect(buscar.resultadoPara(termino), 'la App sigue en la SRP').toBeVisible({ timeout: 30000 });
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-025 · Mientras carga la SRP se muestra un skeleton que luego se reemplaza [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-025';
    const termino = dato(testData, 'SEARCH_TERM_001');
    await arrancarInvitado(screen, device, bundleId!, p);
    await tol(() => new TabBar(screen, p).tapBuscar());
    const buscar = await tol(() => new BuscarScreen(screen, p).waitUntilReady());
    // La SRP carga en menos de un segundo: se enlentece la red del emulador para poder verla cargar.
    adbSoloAndroid('svc wifi disable');
    adbEmu('network speed gsm');
    adbEmu('network delay umts');
    try {
      await tol(() => buscar.buscar(termino));
      await pausa(1500);
      const durante = await tarjetasVisibles(screen);
      await buscar.capturarEvidencia(cp, 4, 'mientras carga la SRP');
      expect(durante.length, 'mientras carga no hay productos todavía (se ve el skeleton)').toBe(0);
    } finally {
      adbEmu('network speed full');
      adbEmu('network delay none');
      adbSoloAndroid('svc wifi enable');
    }
    await tol(() => buscar.resultadoPara(termino).waitFor({ state: 'visible', timeout: 90000 }));
    expect((await tarjetasVisibles(screen)).length, 'al terminar, el skeleton se reemplaza por los productos').toBeGreaterThan(0);
    await buscar.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-026 · Una búsqueda sin resultados muestra la pantalla «Sin resultados» SRP-014 [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-026';
    const termino = dato(testData, 'SEARCH_NO_RESULTS_001');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { buscar } = await buscarDesdeTab(screen, p, termino, false);
    await pausa(8000);
    await buscar.capturarEvidencia(cp, 5, `pantalla de "${termino}"`);
    await expect.soft(screen.getByText(/Parece que no encontramos lo que buscas/i).first(), '"Parece que no encontramos lo que buscas"').toBeVisible({ timeout: 5000 });
    await expect.soft(screen.getByText(/Revisa la ortograf/i).first(), '"Revisa la ortografía…"').toBeVisible({ timeout: 3000 });
    await expect.soft(screen.getByText(/SRP-014/).first(), 'código SRP-014').toBeVisible({ timeout: 3000 });
    const verCategorias = screen.getByText(/^Ver categor[ií]as$/).first();
    await expect(verCategorias, 'botón «Ver categorías»').toBeVisible({ timeout: 3000 });
    await tol(() => verCategorias.tap());
    await expect(new NavBar(screen, p).metodoDeEntrega, 'vuelve al Home').toBeVisible({ timeout: 20000 });
    await buscar.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-027 · Un error al cargar la SRP muestra la pantalla de error SRP-012 [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-027';
    const termino = dato(testData, 'SEARCH_TERM_001');
    await arrancarInvitado(screen, device, bundleId!, p);
    await tol(() => new TabBar(screen, p).tapBuscar());
    const buscar = await tol(() => new BuscarScreen(screen, p).waitUntilReady());
    adbSoloAndroid('svc wifi disable');
    adbSoloAndroid('svc data disable');
    const reintentar = screen.getByText(/^Reintentar$/).first();
    try {
      for (let i = 0; i < 3; i++) {
        await tol(() => buscar.campo.fill(termino));
        if ((await tol(() => buscar.campo.getText())).trim() === termino) break;
      }
      await tol(() => screen.pressButton('ENTER'));
      await reintentar.waitFor({ state: 'visible', timeout: 90000 }).catch(() => {});
      await buscar.capturarEvidencia(cp, 4, 'pantalla sin conexión');
      const textos: string[] = [];
      const r = (n: any) => { const t = String(n.text ?? n.label ?? '').trim(); if (t) textos.push(t); for (const c of n.children ?? []) r(c); };
      for (const n of await screen.viewTree()) r(n);
      test.info().annotations.push({ type: 'textos en pantalla', description: [...new Set(textos)].join(' | ').slice(0, 900) });
      await expect.soft(screen.getByText(/Tuvimos un problema al cargar los productos/i).first(), '"Tuvimos un problema al cargar los productos"').toBeVisible({ timeout: 3000 });
      await expect.soft(screen.getByText(/Estamos trabajando para solucionarlo/i).first(), '"Estamos trabajando para solucionarlo…"').toBeVisible({ timeout: 3000 });
      await expect.soft(screen.getByText(/SRP-012/).first(), 'código SRP-012').toBeVisible({ timeout: 3000 });
      await expect.soft(screen.getByText(/^Ir al Inicio$/i).first(), 'botón «Ir al Inicio»').toBeVisible({ timeout: 3000 });
      await expect(reintentar, 'botón «Reintentar»').toBeVisible({ timeout: 3000 });
    } finally {
      adbSoloAndroid('svc wifi enable');
      adbSoloAndroid('svc data enable');
    }
    await pausa(8000);
    await tol(() => reintentar.tap());
    await tol(() => buscar.resultadoPara(termino).waitFor({ state: 'visible', timeout: 60000 }));
    await buscar.capturarEvidencia(cp, 5, 'SRP cargada tras «Reintentar» con conexión');
    await buscar.capturarEvidencia(cp);
  });

  for (const [n, que, comp] of [
    ['029', 'Grid Banners', /grid|banner/i],
    ['031', 'Banner circular', /banner|circular/i],
  ] as const) {
    test(`TC-B2C18-APP-${n} · La SRP sin content asset ${que} no muestra el componente ni deja espacio vacío [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
      const cp = `TC-B2C18-APP-${n}`;
      const termino = dato(testData, 'SEARCH_TERM_001');
      await arrancarInvitado(screen, device, bundleId!, p);
      const { srp } = await buscarDesdeTab(screen, p, termino);
      await pausa(3000);
      await srp.capturarEvidencia(cp, 5, 'zona superior de la SRP');
      // Entre los chips de categorías y la primera fila de la grilla no hay nada más.
      const chips = await screen.getByRole('button', { name: /^Filtrar por / }).first().boundingBox();
      const [primera] = await tarjetasVisibles(screen);
      const hueco = primera.y - (chips.y + chips.height);
      const intrusos: string[] = [];
      const r = (x: any) => {
        const b = x.bounds ?? x.rect;
        const id = String(x.identifier ?? x.resourceId ?? '');
        const etiqueta = `${id} ${x.label ?? ''} ${x.text ?? ''}`;
        if (b && b.y > chips.y + chips.height && b.y + (b.height ?? 0) < primera.y && comp.test(etiqueta)) intrusos.push(etiqueta.trim());
        for (const c of x.children ?? []) r(c);
      };
      for (const x of await screen.viewTree()) r(x);
      test.info().annotations.push({ type: 'hueco chips→grilla', description: `${hueco} (chips y=${chips.y}+${chips.height}, primera tarjeta y=${primera.y})` });
      expect(intrusos, `ningún ${que} entre el encabezado y la grilla`).toEqual([]);
      // El margen normal chips→grilla mide ~61 px (≈23 dp en el Pixel 4); un banner vacío dejaría cientos.
      expect(hueco, 'no queda espacio vacío entre los chips y la grilla').toBeLessThan(120);
      await srp.capturarEvidencia(cp);
    });
  }

  // ─── Monetización y banners con data preparada en BM (2026-12-21, temporal) ───────────────────
  test(`TC-B2C18-APP-015 · La SRP muestra Sponsor Products integrados en la grilla [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-015';
    const termino = dato(testData, 'SEARCH_SPONSOR_PRODUCTS');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { srp } = await buscarDesdeTab(screen, p, termino);
    await srp.capturarEvidencia(cp, 4, `SRP de ${termino}`);
    // Paso 5: recorrer la grilla buscando la identificación de patrocinado en las tarjetas.
    const patrocinados = new Set<string>();
    const vistos = new Set<string>();
    for (let i = 0; i < 40 && patrocinados.size === 0; i++) {
      const recorrer = (n: any, sku?: string) => {
        const id = String(n.identifier ?? n.resourceId ?? '');
        const m = /^product-(\d[\w-]*)$/.exec(id);
        const actual = m ? m[1] : sku;
        if (actual) vistos.add(actual);
        if (actual && /patrocinad|sponsor/i.test(`${n.label ?? ''} ${n.text ?? ''}`)) patrocinados.add(actual);
        for (const c of n.children ?? []) recorrer(c, actual);
      };
      for (const n of await screen.viewTree()) recorrer(n);
      if (patrocinados.size) break;
      await tol(() => screen.swipe('up'));
      await pausa(1200);
    }
    test.info().annotations.push({ type: 'patrocinados', description: [...patrocinados].join(', ') || 'ninguno' }, { type: 'tarjetas revisadas', description: String(vistos.size) });
    await srp.capturarEvidencia(cp, 5, patrocinados.size ? 'producto patrocinado en la grilla' : `grilla sin productos patrocinados (${vistos.size} tarjetas revisadas)`);
    expect(patrocinados.size, `la grilla muestra productos identificados como patrocinados (${vistos.size} tarjetas revisadas)`).toBeGreaterThan(0);
    await srp.capturarEvidencia(cp);
  });

  for (const [n, que, tok, paso] of [
    ['028', 'Grid de banners', 'SEARCH_GRID_BANNERS', 'Grid de banners'],
    ['030', 'banner circular bajo el título', 'SEARCH_BANNER_CIRCULAR', 'zona bajo el título'],
    ['034', 'todos los banners circulares configurados', 'SEARCH_BANNER_CIRCULAR', 'banners circulares bajo el título'],
  ] as const) {
    test(`TC-B2C18-APP-${n} · La SRP con content asset muestra ${que} [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
      const cp = `TC-B2C18-APP-${n}`;
      const termino = dato(testData, tok);
      await arrancarInvitado(screen, device, bundleId!, p);
      const { srp } = await buscarDesdeTab(screen, p, termino);
      await pausa(4000);
      // El content asset existe y la web lo pinta (/contents/<término>-srp-…, 200): se busca en la App
      // cualquier elemento entre el encabezado (título y chips) y la primera fila de la grilla.
      const titulo = await screen.getByText(/^Resultado para/).first().boundingBox();
      const [primera] = await tarjetasVisibles(screen);
      if (!primera) throw new Error(`PRECONDICION_NO_DISPONIBLE: la SRP de ${termino} no tiene productos en la App`);
      // Se excluye la fila de chips (botón de filtros y categorías): todo lo demás en esa franja es ajeno a la grilla.
      const chips = await screen.getByRole('button', { name: /^Filtrar por / }).first().boundingBox();
      const entre = (await textosEntre(screen, titulo.y + titulo.height, primera.y, { y: chips.y - 40, h: chips.height + 80 }))
        .filter((t) => !/^(Abrir filtros.*|Mostrar todos los resultados|\s*\d+ productos?)$/.test(t));
      test.info().annotations.push({ type: 'entre encabezado y grilla', description: entre.join(' | ') || '(nada)' });
      await srp.capturarEvidencia(cp, 5, entre.length ? paso : `${paso}: la SRP no muestra banners`);
      expect(entre.length, `la SRP de ${termino} muestra ${que} (content asset configurado)`).toBeGreaterThan(0);
      if (n === '034') expect(entre.length, 'al menos 4 banners circulares').toBeGreaterThanOrEqual(4);
      await srp.capturarEvidencia(cp);
    });
  }

  test(`TC-B2C18-APP-032 · Una SRP con 50 productos o menos no activa el scroll infinito [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-032';
    const termino = dato(testData, 'SEARCH_TERM_HASTA_50_SKUS');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { srp } = await buscarDesdeTab(screen, p, termino);
    const total = Number((await screen.getByText(/^\s*\d+ productos?$/).first().getText()).replace(/\D/g, ''));
    test.info().annotations.push({ type: 'total informado', description: String(total) });
    if (!(total >= 1 && total <= 50)) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${termino} informa ${total} productos (se piden entre 1 y 50)`);
    await srp.capturarEvidencia(cp, 4, `SRP de ${termino} con ${total} productos`);
    const { orden } = await recorrerHastaElFinal(screen);
    await srp.capturarEvidencia(cp, 5, `final del listado: ${orden.length} productos, sin carga adicional`);
    test.info().annotations.push({ type: 'listados', description: String(orden.length) });
    expect(orden.length, `la SRP lista los ${total} productos informados y no agrega más`).toBe(total);
    await srp.capturarEvidencia(cp);
  });

  test(`TC-B2C18-APP-033 · El scroll infinito carga solo los productos restantes en el último bloque [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C18-APP-033';
    const termino = dato(testData, 'SEARCH_TERM_50+_SKUS');
    await arrancarInvitado(screen, device, bundleId!, p);
    const { srp } = await buscarDesdeTab(screen, p, termino);
    const total = Number((await screen.getByText(/^\s*\d+ productos?$/).first().getText()).replace(/\D/g, ''));
    test.info().annotations.push({ type: 'total informado', description: String(total) });
    if (!(total > 50 && total % 50 !== 0)) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${termino} informa ${total} productos (se pide más de 50 y no múltiplo de 50)`);
    await srp.capturarEvidencia(cp, 4, `SRP de ${termino} con ${total} productos`);
    const { orden } = await recorrerHastaElFinal(screen);
    const repetidos = orden.length - new Set(orden).size;
    test.info().annotations.push({ type: 'listados', description: `${orden.length} (último bloque esperado: ${total % 50})` });
    await srp.capturarEvidencia(cp, 6, `final del listado: ${orden.length} de ${total}`);
    expect.soft(repetidos, 'sin productos repetidos').toBe(0);
    expect(orden.length, `el total listado es igual al informado (${total})`).toBe(total);
    await srp.capturarEvidencia(cp);
  });
});
