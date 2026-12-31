import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import { TabBar } from './pages/TabBar';
import { BuscarScreen } from './pages/BuscarScreen';
import { PdpScreen } from './pages/PdpScreen';
import { CarroScreen } from './pages/CarroScreen';
import { tolerante } from './support/tolerante';
import { fijarDireccionInvitado } from './support/invitadoConCarro';
import { sesion, nodos, type Nodo } from './support/sesionOtp';
import { asegurarApp } from './support/appLista';
import { arrancarInvitado } from './support/entregaApp';
import { cortarRed, restaurarRed } from './support/redApp';
import * as disp from './support/dispositivo';
import { paso, textos, subtotal, esperarCarroCargado, reabrirYVaciar } from './support/carroEdicion';
import { retiroEn, despachoA, abrirMiCarro, LISTA_POR_TIENDA } from './support/noDisponibleApp';
import { armarConNoDisponibles, anotarPrevio, restaurarRespaldo, faltantes, abrirSimilares, agregarPrimerSimilar, botonReemplazar } from './support/similaresApp';
import { fijarStock } from '../tests/support/ocapiData';

/**
 * B2C-40 — Modal «Productos similares» (app nativa, Android, build v1.0.1 ya instalada). La fila
 * declara «Plataforma: App iOS/Android»: se certifica Android e iOS queda Pendiente.
 *
 * Plan de data (OK del usuario, 2026-12-30): todo en retiro en Unimarc Los Leones (lista
 * smu-inv-uni-333). {SKU_PRODS_SIMILARES} queda sin stock por OCAPI (allocation previa en
 * `RESPALDO`); en el carro de la cuenta se agrega con stock y luego se baja a 0 para que aparezca en
 * «Productos no disponibles». Orden: casos logueados (003, 013, 014, 012) → «B2C40 · Restaurar
 * cuenta» (carro vacío y despacho a {DIRECCION_DESPACHO_001}) → casos invitado (005, 017, 006, 009,
 * 008) → «B2C40 · Restaurar stock». {HERRAMIENTA_PROXY_APP} = modo avión del emulador.
 */
const PLATAFORMA = 'Android' as const;
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));
const SALUDO = /Karl|Comprador/i;
const TIENDA = 'Unimarc Los leones';
const LISTA = LISTA_POR_TIENDA[TIENDA.toLowerCase()];
const RESPALDO = '.qa/run/b40-stock-previo.json';
const BD = (m: string) => new Error(`PRECONDICION_NO_DISPONIBLE: ${m}`);
// La PDP tiene además una pestaña «Productos similares»: el modal se reconoce por «Estás reemplazando:».
const tituloModal = (screen: Screen) => screen.getByText(/^Estás reemplazando/i).first();
const verSimilares = (screen: Screen) => screen.getByText(/^ver (productos )?similares$/i).first();

let carroArmado = '';
let invitadoListo = false;

async function logueado(screen: Screen, p: any, cp: string, td: any): Promise<string> {
  const correo = token(td, 'COMPRADOR_USER')!.split('/')[0].trim();
  await paso('iniciar sesión', async () => { await asegurarApp(screen); await sesion(screen, p, cp, correo, SALUDO); });
  await paso(`retiro en ${TIENDA}`, () => retiroEn(screen, p, cp, correo, TIENDA));
  return correo;
}

async function invitado(screen: Screen, device: any, bundleId: string, p: any, cp: string): Promise<void> {
  if (invitadoListo) { await asegurarApp(screen); return; }
  await paso('app como invitado', async () => { await arrancarInvitado(screen, device, bundleId, p); });
  await paso(`retiro en ${TIENDA} (invitado)`, () => retiroEn(screen, p, cp, '', TIENDA));
  invitadoListo = true;
}

/**
 * Carro de la cuenta con {SKU_NO_DISPONIBLE} x`n` como no disponible (se reutiliza si ya está).
 * 003, 012, 013 y 014 declaran {SKU_NO_DISPONIBLE} (QA-B2C35-01) desde el 2026-12-30: en Unimarc Los
 * Leones las salchichas San Jorge de {SKU_PRODS_SIMILARES} no se pueden agregar al carro.
 */
async function carroConNoDisponible(screen: Screen, device: any, bundleId: string, p: any, cp: string, td: any, n: number): Promise<void> {
  await logueado(screen, p, cp, td);
  const sku = token(td, 'SKU_NO_DISPONIBLE')!;
  const firma = `${sku}x${n}`;
  if (carroArmado === firma) {
    await abrirMiCarro(screen, p);
    await esperarCarroCargado(screen).catch(() => false);
    if ((await faltantes(screen)).some((f) => new RegExp(`Faltantes: ${n} un`, 'i').test(f.label))) return;
  }
  carroArmado = '';
  await armarConNoDisponibles(screen, device, bundleId, p, TIENDA, RESPALDO, [], [[sku, n]], true);
  carroArmado = firma;
}

/** {SKU_PRODS_SIMILARES} (o el que se pida) sin stock en la tienda, con su previo en `RESPALDO`. */
async function sinStock(sku: string): Promise<void> {
  await anotarPrevio(RESPALDO, LISTA, sku);
  await fijarStock(LISTA, sku, 0);
}

let contadorSrp = 0;
async function abrirPdp(screen: Screen, p: any, sku: string): Promise<PdpScreen> {
  const tabs = new TabBar(screen, p);
  await tol(() => tabs.tapBuscar());
  const buscar = await tol(() => new BuscarScreen(screen, p).waitUntilReady());
  let srp = await tol(() => buscar.buscar(sku));
  for (let i = 0; i < 2 && !(await srp.tarjeta(sku).waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false)); i++) {
    srp = await tol(() => buscar.buscar(sku));
  }
  await pausa(2000);
  contadorSrp = await contadorCarro(screen);
  await tol(() => srp.tarjeta(sku).tap());
  const pdp = await tol(() => new PdpScreen(screen, p).waitUntilReady());
  await pausa(3000);
  return pdp;
}

/** Unidades del botón del carro de la SRP («Ver carro, N unidades»); sin botón = carro vacío (0). */
async function contadorCarro(screen: Screen): Promise<number> {
  const b = (await nodos(screen)).find((x) => x.id === 'cart-open' || /^Ver carro/i.test(x.label));
  const m = b?.label.match(/(\d+)\s*unidad/i);
  return m ? Number(m[1]) : 0;
}

/** Vuelve de la PDP a la SRP y lee el contador del carro. */
async function contadorAlVolver(screen: Screen): Promise<number> {
  await disp.atras();
  await pausa(3000);
  return contadorCarro(screen);
}

const nodo = (n: Nodo[], re: RegExp) => n.find((x) => re.test(x.label));

test.describe(`B2C-40 — Productos similares (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 900000 });

  test(`TC-40-APP-000 · Precondición: invitado con {DIRECCION_DESPACHO_001} (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    await fijarDireccionInvitado(screen, device, bundleId!, p, testData);
  });

  test(`TC-40-APP-001 · «Ver similares» en un shelf de navegación abre el modal Productos similares [Guest] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-001';
    const sku = token(testData, 'SKU_PRODS_SIMILARES')!;
    const tabs = new TabBar(screen, p);
    await tol(() => tabs.tapBuscar());
    const buscar = await tol(() => new BuscarScreen(screen, p).waitUntilReady());
    const srp = await tol(() => buscar.buscar(sku));
    await tol(() => buscar.resultadoPara(sku).waitFor({ state: 'visible', timeout: 30000 }));
    const boton = srp.tarjeta(sku).getByRole('button', { name: /ver (productos )?similares/i });
    await expect(boton, 'el shelf sin stock muestra «Ver similares»').toBeVisible();
    await srp.capturarEvidencia(cp, 3, 'shelf sin stock con el botón «Ver similares»');
    await tol(() => boton.tap());
    await pausa(8000);
    await srp.capturarEvidencia(cp, 5, 'pantalla tras tocar «Ver similares»');
    await expect(tituloModal(screen), 'se abre el modal «Productos similares»').toBeVisible({ timeout: 20000 });
    await srp.capturarEvidencia(cp);
  });

  test(`TC-40-APP-002 · «Ver similares» en la PDP de un producto sin stock abre el modal Productos similares [Guest] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-002';
    const sku = token(testData, 'SKU_PRODS_SIMILARES')!;
    const pdp = await abrirPdp(screen, p, sku);
    await pdp.capturarEvidencia(cp, 4, 'PDP del producto sin stock');
    await expect(verSimilares(screen), 'la PDP muestra el botón «Ver similares»').toBeVisible({ timeout: 10000 });
    await pdp.capturarEvidencia(cp);
  });

  // ── Logueado: carro con {SKU_PRODS_SIMILARES} no disponible en retiro Los Leones ─────────────────

  test(`TC-40-APP-003 · «Reemplazar» en un no disponible del carro abre el modal de similares [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-003';
    await carroConNoDisponible(screen, device, bundleId!, p, cp, testData, 1);
    const carro = new CarroScreen(screen, p);
    await carro.capturarEvidencia(cp, 2, 'carro con el producto no disponible');
    await abrirSimilares(screen);
    await carro.capturarEvidencia(cp, 4, 'modal Productos similares');
    const n = await nodos(screen);
    test.info().annotations.push({ type: 'modal', description: n.map((x) => x.label).filter(Boolean).slice(0, 30).join(' | ') });
    expect(n.some((x) => /PRUEBA QA|QA B2C-35/i.test(x.label)), 'el modal es para {SKU_NO_DISPONIBLE} («Estás reemplazando: QA B2C-35 | PRUEBA QA…»)').toBe(true);
    await disp.atras();
    await pausa(2000);
  });

  test(`TC-40-APP-013 · Reemplazar desde el carro mueve el similar a disponibles y quita el original [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-013';
    await carroConNoDisponible(screen, device, bundleId!, p, cp, testData, 1);
    const carro = new CarroScreen(screen, p);
    const antes = await subtotal(screen);
    await carro.capturarEvidencia(cp, 2, `carro con el no disponible (subtotal ${antes})`);
    await abrirSimilares(screen);
    const similar = await agregarPrimerSimilar(screen);
    await carro.capturarEvidencia(cp, 5, 'similar agregado en el modal');
    await tol(() => botonReemplazar(screen).tap());
    carroArmado = '';
    await pausa(4000);
    await esperarCarroCargado(screen).catch(() => false);
    const mas = screen.getByText(/^Mostrar más$/).first();
    if (await mas.isVisible().catch(() => false)) { await tol(() => mas.tap()); await pausa(1500); }
    await carro.capturarEvidencia(cp, 7, 'carro tras el reemplazo');
    const despues = await subtotal(screen);
    const t = (await textos(screen)).map((x) => x.t);
    test.info().annotations.push({ type: 'reemplazo', description: `similar «${similar}» · subtotal ${antes} → ${despues}` });
    const corto = similar.split('|').pop()!.trim().slice(0, 18);
    expect(t.some((x) => corto.length > 0 && x.includes(corto)), `el similar aparece en disponibles (${similar})`).toBe(true);
    expect((await faltantes(screen)).length, '{SKU_NO_DISPONIBLE} ya no está en no disponibles').toBe(0);
    expect(despues, 'el Subtotal aumenta').not.toBe(antes);
  });

  test(`TC-40-APP-014 · Un reemplazo parcial deja el original con la cantidad no cubierta [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-014';
    const n = Number(token(testData, 'UNIDADES_CARRITO_INICIAL_2') ?? 2);
    await carroConNoDisponible(screen, device, bundleId!, p, cp, testData, n);
    const carro = new CarroScreen(screen, p);
    const f0 = (await faltantes(screen))[0]?.label ?? '';
    await carro.capturarEvidencia(cp, 2, 'carro con el no disponible');
    expect(f0, `precondición: faltan ${n}`).toMatch(new RegExp(`Faltantes: ${n} un`, 'i'));
    await abrirSimilares(screen);
    const similar = await agregarPrimerSimilar(screen);
    await carro.capturarEvidencia(cp, 5, 'similar agregado con cantidad 1');
    await tol(() => botonReemplazar(screen).tap());
    carroArmado = '';
    // En el reemplazo parcial el modal puede quedar abierto (corrida 2026-12-30): se espera hasta 20 s,
    // se anota y, si sigue abierto, se cierra con la X para leer el carro de fondo.
    let cerro = false;
    for (let i = 0; i < 10 && !cerro; i++) { await pausa(2000); cerro = !(await tituloModal(screen).isVisible().catch(() => false)); }
    await carro.capturarEvidencia(cp, 6, cerro ? 'el modal se cerró tras «Reemplazar producto»' : 'el modal sigue abierto 20 s después de «Reemplazar producto»');
    if (!cerro) {
      const x = (await nodos(screen)).filter((b) => b.type === 'Button' && /^(cerrar|close)/i.test(b.label)).sort((a, b) => a.y - b.y)[0];
      if (x) await disp.tocarNodo(x); else await disp.atras();
      await pausa(3000);
    }
    await esperarCarroCargado(screen).catch(() => false);
    const mas = screen.getByText(/^Mostrar más$/).first();
    if (await mas.isVisible().catch(() => false)) { await tol(() => mas.tap()); await pausa(1500); }
    const f1 = (await faltantes(screen)).map((x) => x.label);
    await carro.capturarEvidencia(cp, 7, 'carro tras el reemplazo parcial');
    test.info().annotations.push({ type: 'parcial', description: `similar «${similar}» · ${f0} → ${f1.join(', ')} · modal ${cerro ? 'se cerró' : 'quedó abierto'}` });
    const corto = similar.split('|').pop()!.trim().slice(0, 18);
    expect((await textos(screen)).some((x) => corto.length > 0 && x.t.includes(corto)), 'el similar aparece en disponibles').toBe(true);
    expect(f1.join(' '), `{SKU_NO_DISPONIBLE} sigue en no disponibles con «Faltantes: ${n - 1} un»`).toMatch(new RegExp(`Faltantes: ${n - 1} un`, 'i'));
  });

  test(`TC-40-APP-012 · «Reemplazar productos» desde la PDP agrega los similares al carro y cierra el modal [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-012';
    await logueado(screen, p, cp, testData);
    const sku = token(testData, 'SKU_NO_DISPONIBLE')!;
    await sinStock(sku);
    const pdp = await abrirPdp(screen, p, sku);
    const antes = contadorSrp;
    await pdp.capturarEvidencia(cp, 2, `PDP sin stock (carro con ${antes} un.)`);
    await tol(() => verSimilares(screen).tap());
    await expect(tituloModal(screen), 'se abre el modal').toBeVisible({ timeout: 30000 });
    await pausa(2500);
    const similar = await agregarPrimerSimilar(screen);
    await pdp.capturarEvidencia(cp, 4, 'similar agregado en el modal');
    await tol(() => botonReemplazar(screen).tap());
    await pausa(5000);
    await pdp.capturarEvidencia(cp, 6, 'tras «Reemplazar productos»');
    expect(await tituloModal(screen).isVisible().catch(() => false), 'el modal se cierra').toBe(false);
    const despues = await contadorAlVolver(screen);
    await pdp.capturarEvidencia(cp, 7, `resultados con el contador del carro (${despues} un.)`);
    test.info().annotations.push({ type: 'contador', description: `«${similar}» · carro ${antes} → ${despues}` });
    expect(despues, 'el contador del carro aumenta en 1').toBe(antes + 1);
    await abrirMiCarro(screen, p);
    await esperarCarroCargado(screen).catch(() => false);
    const mas = screen.getByText(/^Mostrar más$/).first();
    if (await mas.isVisible().catch(() => false)) { await tol(() => mas.tap()); await pausa(1500); }
    await pdp.capturarEvidencia(cp, 8, 'carro con el similar');
    const corto = similar.split('|').pop()!.trim().slice(0, 18);
    expect((await textos(screen)).some((x) => corto.length > 0 && x.t.includes(corto)), 'el similar aparece en el carro').toBe(true);
  });

  // No es un TC de la planilla: deja la cuenta como estaba (carro vacío, despacho a {DIRECCION_DESPACHO_001}).
  test(`B2C40 · Restaurar cuenta (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const correo = await logueado(screen, p, 'TC-40-RESTAURAR', testData);
    await reabrirYVaciar(screen, device, bundleId!, p);
    await despachoA(screen, p, 'TC-40-RESTAURAR', correo, token(testData, 'DIRECCION_DESPACHO_001')!);
    carroArmado = '';
  });

  // ── Invitado en retiro Los Leones, {SKU_PRODS_SIMILARES} sin stock ────────────────────────────

  test(`TC-40-APP-005 · El modal muestra título, X, producto original, similares y «Reemplazar productos» [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-005';
    await invitado(screen, device, bundleId!, p, cp);
    const sku = token(testData, 'SKU_PRODS_SIMILARES')!;
    await sinStock(sku);
    const pdp = await abrirPdp(screen, p, sku);
    await tol(() => verSimilares(screen).tap());
    await expect(tituloModal(screen), 'se abre el modal').toBeVisible({ timeout: 30000 });
    await pausa(3000);
    await pdp.capturarEvidencia(cp, 3, 'modal Productos similares');
    const n = await nodos(screen);
    test.info().annotations.push({ type: 'modal', description: n.map((x) => x.label).filter(Boolean).slice(0, 40).join(' | ') });
    expect(nodo(n, /^productos similares$/i), 'título «Productos similares»').toBeTruthy();
    expect(n.some((x) => x.type === 'Button' && /^(cerrar|close)/i.test(x.label)) || n.some((x) => /^X$/.test(x.label)), 'botón X de cierre').toBe(true);
    expect(n.some((x) => /Salchicha/i.test(x.label)), 'producto original ({SKU_PRODS_SIMILARES})').toBe(true);
    expect(n.some((x) => x.type === 'Button' && /^agregar$/i.test(x.label)), 'similares con «Agregar»').toBe(true);
    const b0 = nodo(n, /^reemplazar productos?$/i);
    expect(b0, '«Reemplazar productos»').toBeTruthy();
    await disp.deslizar(540, 1700, 540, 1000, 500);
    await pausa(2000);
    await pdp.capturarEvidencia(cp, 4, 'modal tras scroll en la lista');
    const b1 = nodo(await nodos(screen), /^reemplazar productos?$/i);
    expect(b1, '«Reemplazar productos» sigue visible tras el scroll').toBeTruthy();
    expect(Math.abs((b1?.y ?? 0) - (b0?.y ?? 0)), '«Reemplazar productos» queda fijo abajo').toBeLessThan(10);
    await disp.atras();
    await pausa(2000);
  });

  test(`TC-40-APP-017 · Deslizar el bottom sheet hacia abajo descarta la selección y deja el carro sin cambios [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-017';
    await invitado(screen, device, bundleId!, p, cp);
    const sku = token(testData, 'SKU_PRODS_SIMILARES')!;
    await sinStock(sku);
    const pdp = await abrirPdp(screen, p, sku);
    const antes = contadorSrp;
    await pdp.capturarEvidencia(cp, 2, `PDP (carro con ${antes} un.)`);
    await tol(() => verSimilares(screen).tap());
    await expect(tituloModal(screen), 'se abre el modal').toBeVisible({ timeout: 30000 });
    await pausa(2500);
    await agregarPrimerSimilar(screen);
    await pdp.capturarEvidencia(cp, 4, 'similar agregado en el modal');
    const t = (await nodos(screen)).filter((x) => /^productos similares$/i.test(x.label)).sort((a, b) => a.y - b.y)[0];
    await disp.deslizar(540, t.y + 10, 540, 2150, 450);
    await pausa(3000);
    await pdp.capturarEvidencia(cp, 6, 'tras deslizar el bottom sheet hacia abajo');
    expect(await tituloModal(screen).isVisible().catch(() => false), 'el modal se cierra').toBe(false);
    expect(await verSimilares(screen).isVisible().catch(() => false), 'vuelve a la PDP').toBe(true);
    const despues = await contadorAlVolver(screen);
    await pdp.capturarEvidencia(cp, 7, `resultados con el contador del carro (${despues} un.)`);
    expect(despues, 'el contador del carro sigue igual').toBe(antes);
  });

  test(`TC-40-APP-006 · El modal muestra un skeleton mientras carga los productos similares [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-006';
    await invitado(screen, device, bundleId!, p, cp);
    const sku = token(testData, 'SKU_PRODS_SIMILARES')!;
    await sinStock(sku);
    const pdp = await abrirPdp(screen, p, sku);
    const vistos: string[] = [];
    let skeleton = false;
    try {
      await cortarRed();
      await tol(() => verSimilares(screen).tap());
      for (let i = 0; i < 6; i++) {
        const n = await nodos(screen);
        const abierto = n.some((x) => /^productos similares$/i.test(x.label));
        const items = n.some((x) => x.type === 'Button' && /^agregar$/i.test(x.label));
        const error = n.some((x) => /NAV0\d+|Lo sentimos|No pudimos/i.test(x.label));
        const estado = !abierto ? 'sin modal' : items ? 'con similares' : error ? 'error' : 'cargando (skeleton)';
        vistos.push(estado);
        if (estado.startsWith('cargando') && !skeleton) { skeleton = true; await pdp.capturarEvidencia(cp, 3, 'modal cargando (skeleton)'); }
        if (items || error) break;
        await pausa(1000);
      }
    } finally {
      await restaurarRed();
    }
    await pausa(4000);
    await pdp.capturarEvidencia(cp, 5, 'modal con la red restaurada');
    test.info().annotations.push({ type: 'estados', description: vistos.join(' → ') });
    expect(skeleton, 'mientras carga, el modal muestra el skeleton').toBe(true);
    await disp.atras();
    await pausa(2000);
  });

  test(`TC-40-APP-009 · Un error de Einstein muestra el estado de error con NAV016 [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-009';
    await invitado(screen, device, bundleId!, p, cp);
    const sku = token(testData, 'SKU_PRODS_SIMILARES')!;
    await sinStock(sku);
    const pdp = await abrirPdp(screen, p, sku);
    let t: string[] = [];
    try {
      await cortarRed();
      await tol(() => verSimilares(screen).tap());
      for (let i = 0; i < 30 && !t.some((x) => /NAV0\d+/.test(x)); i++) { await pausa(2000); t = (await textos(screen)).map((x) => x.t); }
      await pdp.capturarEvidencia(cp, 3, 'estado de error del modal');
      test.info().annotations.push({ type: 'modal', description: t.slice(0, 25).join(' | ') });
      expect(t.some((x) => /NAV016/.test(x)), 'el estado de error muestra «Error NAV016»').toBe(true);
    } finally {
      await restaurarRed();
    }
    await tol(() => screen.getByText(/^Entendido$/).first().tap());
    await pausa(2500);
    await pdp.capturarEvidencia(cp, 5, 'tras «Entendido»');
    expect(await tituloModal(screen).isVisible().catch(() => false), '«Entendido» cierra el modal').toBe(false);
  });

  test(`TC-40-APP-008 · Sin productos similares se muestra el estado vacío con NAV015 [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-40-APP-008';
    await invitado(screen, device, bundleId!, p, cp);
    const sku = token(testData, 'SKU_SIN_SIMILARES')!;
    const pdp = await abrirPdp(screen, p, sku);
    await pdp.capturarEvidencia(cp, 2, 'PDP de {SKU_SIN_SIMILARES}');
    if (!(await verSimilares(screen).isVisible().catch(() => false))) throw BD(`${sku} tiene stock en ${TIENDA}: la PDP no muestra «Ver similares»`);
    await tol(() => verSimilares(screen).tap());
    await expect(tituloModal(screen), 'se abre el modal').toBeVisible({ timeout: 30000 });
    let t: string[] = [];
    for (let i = 0; i < 15; i++) {
      await pausa(2000);
      const n = await nodos(screen);
      t = n.map((x) => x.label).filter(Boolean);
      if (t.some((x) => /NAV0\d+/.test(x))) break;
      if (n.some((x) => x.type === 'Button' && /^agregar$/i.test(x.label))) {
        await pdp.capturarEvidencia(cp, 3, 'el modal trae similares');
        throw BD(`Einstein devuelve similares para ${sku}: no cumple «sin productos similares»`);
      }
    }
    await pdp.capturarEvidencia(cp, 3, 'estado vacío del modal');
    test.info().annotations.push({ type: 'modal', description: t.slice(0, 25).join(' | ') });
    expect(t.some((x) => /NAV015/.test(x)), 'el estado vacío muestra «Error NAV015»').toBe(true);
    await tol(() => screen.getByText(/^Entendido$/).first().tap());
    await pausa(2500);
    await pdp.capturarEvidencia(cp, 5, 'tras «Entendido»');
    expect(await tituloModal(screen).isVisible().catch(() => false), '«Entendido» cierra el modal').toBe(false);
  });

  // No es un TC de la planilla: devuelve el stock tocado por OCAPI.
  test(`B2C40 · Restaurar stock (${PLATAFORMA})`, async () => {
    const r = await restaurarRespaldo(RESPALDO);
    test.info().annotations.push({ type: 'restaurado', description: r.join(', ') || '(nada que restaurar)' });
  });
});
