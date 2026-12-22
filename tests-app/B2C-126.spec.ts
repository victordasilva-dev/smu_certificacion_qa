import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import { NavBar } from './pages/NavBar';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { tolerante } from './support/tolerante';
import { invitadoConDireccion, elegirDireccion, visibleEn } from './support/entregaApp';
import { nodos, tiene, sesion, esperarCodigo, ingresarCodigo } from './support/sesionOtp';
import { asegurarApp } from './support/appLista';
import { abrirCarro, agregarUnidades, filasDelCarro, irAHome, vaciarCarro } from './support/carroApp';
import * as disp from './support/dispositivo';
import { AMBAS } from './support/plataformaApp';

/**
 * B2C-126 — Cambio de dirección o tienda con carro: productos no disponibles (app nativa, build v1.0.1).
 *
 * Data verificada en BM (2026-12-18): {SKU_STOCK_SOLO_TIENDA_A} 674797 tiene ATS 999 en smu-inv-uni-581
 * (Calle Uno 23, La Florida) y ATS 0 en smu-inv-uni-671 (Unimarc Las Condes, Av. Las Condes 14791,
 * Lo Barnechea); {SKU_VALID_001} 7407 tiene stock en las dos. Por eso cada caso comprueba que el carro
 * tenga los SKU de la precondición antes del cambio (si no, PRECONDICION_NO_DISPONIBLE), y lo que la app
 * haga después del cambio es el resultado del caso.
 */
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));
const textos = async (screen: Screen) => (await nodos(screen)).map((n) => n.label).filter(Boolean);
const patron = (dir: string) => new RegExp(`${dir.match(/\d+/)?.[0] ?? ''}.*${dir.split(',').pop()!.trim()}`, 'i');
const localidad = (t: string) => t.replace(/^unimarc\s+/i, '').replace(/\s+[IVX]+$/, '');
const paso = async <T>(n: string, f: () => Promise<T>): Promise<T> => { try { return await f(); } catch (e: any) { throw new Error(`[${n}] ${String(e?.message ?? e).split('\n')[0]}`); } };
const BD = (m: string) => new Error(`PRECONDICION_NO_DISPONIBLE: ${m}`);
const TOAST = /Algunos de los productos ya no est[aá]n disponibles/i;
const anotar = (tipo: string, d: string) => test.info().annotations.push({ type: tipo, description: d.slice(0, 900) });
const util = (t: string[]) => t.filter((x) => !/^(Calendar|Google Play|Android System)/.test(x));

/** Carro con los SKU pedidos; corta con PRECONDICION si alguno no quedó. Devuelve las filas. */
async function verificarCarro(screen: Screen, p: any, skus: string[]): Promise<{ sku: string; cantidad: string }[]> {
  await abrirCarro(screen, p);
  const filas = await filasDelCarro(screen);
  anotar('carro antes del cambio', filas.map((f) => `${f.sku} ${f.cantidad}`).join(' | '));
  for (const s of skus) if (!filas.some((f) => f.sku === s)) throw BD(`el carro no quedó con ${s} antes del cambio`);
  await irAHome(screen);
  return filas;
}

/** Responde los modales que siguen a un cambio de dirección o tienda: OTP, «Algunos productos podrían agotarse», «Ahora no». */
async function seguirCambio(screen: Screen, cp: string, correo: string | null, desde: Date, hasta?: RegExp): Promise<void> {
  let otp = false;
  for (let i = 0; i < 20; i++) {
    const n = await nodos(screen);
    if (hasta && tiene(n, hasta)) return;
    if (correo && !otp && tiene(n, /Autenticaci[oó]n requerida/)) { await ingresarCodigo(screen, await esperarCodigo(cp, correo, desde)); otp = true; await pausa(4000); continue; }
    const si = screen.getByRole('button', { name: /S[ií], continuar/ });
    if (tiene(n, /Algunos productos podr[ií]an agotarse/) && (await si.isVisible().catch(() => false))) { await si.tap().catch(() => {}); await pausa(4000); continue; }
    if (tiene(n, /^Ahora no$/)) { await tol(() => screen.getByText('Ahora no').tap()); await pausa(3000); continue; }
    if (i > 3 && !tiene(n, /Autenticaci[oó]n requerida|Algunos productos podr[ií]an agotarse/)) return;
    await pausa(2500);
  }
}

/**
 * Cuando la app no muestra el aviso esperado, el carro dice si el destino tiene o no stock de `a`:
 * si `a` sigue como fila disponible (cart-item-<a>), el destino SÍ tiene stock y la precondición no se
 * cumple (PRECONDICION_NO_DISPONIBLE); si pasó a «Productos no disponibles», el destino no tiene stock y
 * lo que falta es el comportamiento del caso. Deja una captura del carro y vuelve.
 */
async function confirmarSinStockEnDestino(screen: Screen, p: any, cp: string, a: string, n: number): Promise<string> {
  await irAHome(screen);
  await abrirCarro(screen, p);
  const filas = await filasDelCarro(screen);
  const t = util(await textos(screen));
  const enNoDisponibles = t.some((x) => /^Productos no disponibles$/.test(x));
  await new NavBar(screen, p).capturarEvidencia(cp, n, 'carro tras el cambio: el producto sin stock queda en Productos no disponibles');
  const estado = `carro tras el cambio: ${filas.map((f) => `${f.sku} ${f.cantidad}`).join(' | ')}; sección «Productos no disponibles»: ${enNoDisponibles}; ${t.filter((x) => /Pronto disponible|Faltantes|Quix/i.test(x)).join(' | ')}`;
  anotar('carro tras el cambio', estado);
  if (filas.some((f) => f.sku === a)) throw BD(`${a} sigue disponible en el carro tras el cambio: la tienda de destino tiene stock`);
  return estado;
}

// ─── Invitado ────────────────────────────────────────────────────────────────────────────────────
/** Invitado con {DIRECCION_DESPACHO_001}, carro con los SKU y cambio a {DIRECCION_OTRA_TIENDA} con «Sí, continuar». */
async function invitadoCambiaDireccion(screen: Screen, device: any, bundleId: string, p: any, cp: string, testData: any, skus: string[]): Promise<string[]> {
  await paso('invitado con la dirección inicial', () => invitadoConDireccion(screen, device, bundleId, p, token(testData, 'DIRECCION_DESPACHO_001')!));
  for (const s of skus) await paso(`agregar ${s}`, () => agregarUnidades(screen, p, s, 1));
  await verificarCarro(screen, p, skus);
  await new NavBar(screen, p).capturarEvidencia(cp, 2, 'Home con la dirección inicial y el carro');
  const otra = token(testData, 'DIRECCION_OTRA_TIENDA')!;
  const det = await paso('elegir la otra dirección', () => elegirDireccion(screen, p, otra, patron(otra)));
  await pausa(3000);
  await paso('Confirmar dirección', () => tol(() => det.botonConfirmar.tap()));
  await pausa(4000);
  const agotarse = await visibleEn(screen.getByText(/Algunos productos podr[ií]an agotarse/).first(), 20000);
  anotar('modal agotarse', String(agotarse));
  if (agotarse) {
    await new NavBar(screen, p).capturarEvidencia(cp, 6, 'modal Algunos productos podrían agotarse');
    await paso('Sí, continuar', () => tol(() => screen.getByRole('button', { name: /S[ií], continuar/ }).tap()));
  }
  await pausa(6000);
  // Al invitado la app le ofrece iniciar sesión tras el cambio: se cierra ese prompt.
  if (tiene(await nodos(screen), /inicia sesi[oó]n o reg[ií]strate/i)) {
    await screen.getByRole('button', { name: /^Cerrar$/ }).first().tap().catch(() => {});
    await pausa(3000);
  }
  const t = util(await textos(screen));
  anotar('pantalla tras el cambio', t.slice(0, 40).join(' | '));
  return t;
}

// ─── Logueado ────────────────────────────────────────────────────────────────────────────────────
/** Sesión con {USER_AUTH_001}, despacho a {DIRECCION_DESPACHO_001} («Casa») y el carro con `items`. */
async function cuentaConCarro(screen: Screen, p: any, cp: string, testData: any, items: { sku: string; unidades: number }[]): Promise<string> {
  const correo = token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
  await paso('iniciar sesión', async () => { await asegurarApp(screen); await sesion(screen, p, cp, correo, /Karl|Comprador/i); await irAHome(screen); });
  await paso('vaciar el carro', () => vaciarCarro(screen, p));
  const calle = token(testData, 'DIRECCION_DESPACHO_001')!.split(',')[0].trim();
  const loc = (await screen.getByTestId('delivery-open').getText().catch(() => '')) || '';
  if (!loc.includes(calle)) {
    await paso('abrir el Store Locator', () => tol(() => screen.getByTestId('delivery-open').tap()));
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await paso('pestaña despacho', () => tol(() => modal.pestanaDespacho.tap()));
    await pausa(4000);
    const desde = new Date(Date.now() - 30000);
    await paso(`elegir ${calle}`, () => tol(() => screen.getByText(new RegExp(`^${calle}`)).first().tap()));
    await pausa(4000);
    await seguirCambio(screen, cp, correo, desde);
    await irAHome(screen);
    const ahora = (await screen.getByTestId('delivery-open').getText().catch(() => '')) || '';
    if (!ahora.includes(calle)) throw BD(`no se pudo volver a despacho a ${calle} (cabecera «${ahora}»)`);
  }
  for (const it of items) await paso(`agregar ${it.sku}`, () => agregarUnidades(screen, p, it.sku, it.unidades));
  return correo;
}

/** Carro → «Continuar con la entrega» → «Continuar» en sugeridos → «Datos de entrega». */
async function irAMisEnvios(screen: Screen, p: any, cp: string): Promise<void> {
  await abrirCarro(screen, p);
  await tol(() => screen.getByText(/Continuar con la entrega/).first().tap());
  await pausa(5000);
  if (await visibleEn(screen.getByText(/Que no se te olviden/), 8000)) await tol(() => screen.getByRole('button', { name: 'Continuar' }).last().tap());
  await tol(() => screen.getByTestId('confirmed-window-label').waitFor({ state: 'visible', timeout: 45000 }));
  await pausa(2000);
  await new NavBar(screen, p).capturarEvidencia(cp, 4, 'Datos de entrega antes del cambio');
}

/** Desde Mis envíos abre el Store Locator con «Cambiar» de la tarjeta de destino. */
async function abrirCambioDesdeMisEnvios(screen: Screen, p: any): Promise<MetodoEntregaModal> {
  await paso('Cambiar en la tarjeta de destino', () => tol(() => screen.getByRole('button', { name: 'Cambiar' }).first().tap()));
  return tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
}

const SE_AGOTARON = /^Se agotaron$/i;
/** Espera el modal «Se agotaron» y devuelve sus textos (o los de la pantalla si no aparece). */
async function modalSeAgotaron(screen: Screen, p: any, cp: string, n: number): Promise<{ visible: boolean; t: string[] }> {
  const visible = await visibleEn(screen.getByText(SE_AGOTARON).first(), 30000);
  await new NavBar(screen, p).capturarEvidencia(cp, n, visible ? 'modal Se agotaron' : 'pantalla tras Sí, continuar');
  const t = util(await textos(screen));
  anotar('pantalla tras el cambio', t.slice(0, 50).join(' | '));
  return { visible, t };
}

/** Cierra «Se agotaron» con «Entendido» o con su X y devuelve las filas del carro al que llega. */
async function cerrarSeAgotaron(screen: Screen, p: any, cp: string, como: 'Entendido' | 'X', n: number): Promise<{ filas: { sku: string; cantidad: string }[]; enCarro: boolean }> {
  if (como === 'Entendido') await paso('Entendido', () => tol(() => screen.getByText(/^Entendido$/).first().tap()));
  else {
    const x = screen.getByRole('button', { name: /^(Cerrar|Close|✕|×)$/i }).first();
    if (await x.isVisible().catch(() => false)) await tol(() => x.tap());
    else await paso('X del modal', () => tol(() => screen.getByText(/^[✕×]$/).first().tap()));
  }
  await pausa(5000);
  const enCarro = await visibleEn(screen.getByTestId('cart-checkout'), 20000);
  await new NavBar(screen, p).capturarEvidencia(cp, n, enCarro ? 'carro tras cerrar Se agotaron' : 'pantalla tras cerrar Se agotaron');
  const filas = enCarro ? await filasDelCarro(screen) : [];
  anotar('carro tras cerrar', `${enCarro ? 'carro' : 'no es el carro'}: ${filas.map((f) => `${f.sku} ${f.cantidad}`).join(' | ')} · ${util(await textos(screen)).slice(0, 25).join(' | ')}`);
  return { filas, enCarro };
}

test.describe.configure({ timeout: 1200000 });
for (const PLATAFORMA of AMBAS) test.describe(`B2C-126 — Cambio con carro (${PLATAFORMA})`, { tag: '@otp' }, () => {
  // ── Logueado: cambio a retiro desde la Home (008, 009) ─────────────────────────────────────────
  test(`TC-B2C126-APP-008 · Un logueado al cambiar a retiro con productos no disponibles ve el toast y Revisar lleva al carro [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C126-APP-008';
    const a = token(testData, 'SKU_STOCK_SOLO_TIENDA_A')!, v = token(testData, 'SKU_VALID_001')!;
    const tienda = token(testData, 'TIENDA_RETIRO_001')!;
    const correo = await cuentaConCarro(screen, p, cp, testData, [{ sku: v, unidades: 1 }, { sku: a, unidades: 1 }]);
    await verificarCarro(screen, p, [v, a]);
    await paso('abrir el Store Locator', () => tol(() => screen.getByTestId('delivery-open').tap()));
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await paso('pestaña retiro', () => tol(() => modal.pestanaRetiro.tap()));
    await tol(() => modal.tituloSeleccionTienda.waitFor({ state: 'visible', timeout: 30000 }));
    const desde = new Date(Date.now() - 30000);
    await paso('elegir la tienda', () => modal.elegirTienda(tienda, localidad(tienda)));
    await pausa(3000);
    await seguirCambio(screen, cp, correo, desde, TOAST);
    await pausa(3000);
    await new NavBar(screen, p).capturarEvidencia(cp, 12, 'Home tras el cambio a retiro');
    const t = util(await textos(screen));
    const loc = (await screen.getByTestId('delivery-open').getText().catch(() => '')) || '';
    anotar('observado', `cabecera «${loc.replace(/\s+/g, ' ')}»; toast: ${t.some((x) => TOAST.test(x))}; Revisar: ${t.some((x) => /^Revisar$/.test(x))}; textos: ${t.slice(0, 30).join(' | ')}`);
    expect.soft(loc, `retiro en ${tienda} queda seteado`).toMatch(new RegExp(localidad(tienda), 'i'));
    if (!t.some((x) => TOAST.test(x))) await confirmarSinStockEnDestino(screen, p, cp, a, 13);
    expect(t.some((x) => TOAST.test(x)), 'el Home muestra el toast «Algunos de los productos ya no están disponibles»').toBe(true);
    expect(t.some((x) => /^Revisar$/.test(x)), 'el toast muestra «Revisar»').toBe(true);
    await pausa(6000);
    expect.soft(tiene(await nodos(screen), TOAST), 'el toast persiste hasta cerrarlo').toBe(true);
    await tol(() => screen.getByText(/^Revisar$/).first().tap());
    const enCarro = await visibleEn(screen.getByTestId('cart-checkout'), 20000);
    const filas = enCarro ? await filasDelCarro(screen) : [];
    await new NavBar(screen, p).capturarEvidencia(cp, 13, 'carro tras tocar Revisar');
    anotar('carro tras Revisar', filas.map((f) => `${f.sku} ${f.cantidad}`).join(' | '));
    expect(enCarro, 'Revisar abre el carro').toBe(true);
    expect(filas.map((f) => f.sku), `el carro solo tiene ${v}`).toEqual([v]);
    expect(util(await textos(screen)).some((x) => /^Productos no disponibles$/.test(x)), `${a} fue eliminado (no queda en «Productos no disponibles»)`).toBe(false);
  });

  test(`TC-B2C126-APP-009 · Al cambiar a una tienda de retiro donde todos los productos siguen disponibles no se muestra el toast [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C126-APP-009';
    const v = token(testData, 'SKU_VALID_001')!, tienda = token(testData, 'TIENDA_RETIRO_001')!;
    const correo = await cuentaConCarro(screen, p, cp, testData, [{ sku: v, unidades: 2 }]);
    await verificarCarro(screen, p, [v]);
    await paso('abrir el Store Locator', () => tol(() => screen.getByTestId('delivery-open').tap()));
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await paso('pestaña retiro', () => tol(() => modal.pestanaRetiro.tap()));
    await tol(() => modal.tituloSeleccionTienda.waitFor({ state: 'visible', timeout: 30000 }));
    const desde = new Date(Date.now() - 30000);
    await paso('elegir la tienda', () => modal.elegirTienda(tienda, localidad(tienda)));
    await pausa(3000);
    await seguirCambio(screen, cp, correo, desde);
    await irAHome(screen);
    await new NavBar(screen, p).capturarEvidencia(cp, 12, 'Home tras el cambio a retiro');
    const t = await textos(screen);
    const loc = (await screen.getByTestId('delivery-open').getText().catch(() => '')) || '';
    expect(loc, 'retiro en {TIENDA_RETIRO_001} queda seteado').toMatch(new RegExp(localidad(tienda), 'i'));
    expect(t.some((x) => TOAST.test(x)), 'no se muestra el toast').toBe(false);
    await abrirCarro(screen, p);
    const filas = await filasDelCarro(screen);
    await new NavBar(screen, p).capturarEvidencia(cp, 13, 'carro tras el cambio');
    expect(filas.find((f) => f.sku === v)?.cantidad, `el carro mantiene ${v} x 2`).toMatch(/^2 un/);
  });

  // ── Logueado: Mis envíos (005–007 despacho a otra dirección, 010–012 retiro) ──────────────────────
  for (const [modo, nModal, nEntendido, nX] of [['despacho', '005', '006', '007'], ['retiro', '010', '011', '012']] as const) {
    for (const [n, cierre] of [[nModal, null], [nEntendido, 'Entendido'], [nX, 'X']] as const) {
      const titulo = cierre === null
        ? `desde Mis envíos ${modo === 'retiro' ? 'al cambiar a retiro en tienda ' : ''}se muestra el modal Se agotaron con los productos eliminados`
        : `${cierre === 'X' ? 'la X de' : 'Entendido en'} Se agotaron ${modo === 'retiro' ? 'tras cambiar a retiro en tienda desde Mis envíos ' : ''}lleva al carro actualizado`;
      test(`TC-B2C126-APP-${n} · ${titulo} [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
        const cp = `TC-B2C126-APP-${n}`;
        const a = token(testData, 'SKU_STOCK_SOLO_TIENDA_A')!, v = token(testData, 'SKU_VALID_001')!;
        const correo = await cuentaConCarro(screen, p, cp, testData, [{ sku: v, unidades: Number(token(testData, 'UNIDADES_SOBRE_MINIMO') ?? 15) }, { sku: a, unidades: 1 }]);
        await verificarCarro(screen, p, [v, a]);
        await irAMisEnvios(screen, p, cp);
        const modal = await abrirCambioDesdeMisEnvios(screen, p);
        const desde = new Date(Date.now() - 30000);
        if (modo === 'retiro') {
          const tienda = token(testData, 'TIENDA_RETIRO_001')!;
          await paso('pestaña retiro', () => tol(() => modal.pestanaRetiro.tap()));
          await tol(() => modal.tituloSeleccionTienda.waitFor({ state: 'visible', timeout: 30000 }));
          await paso('elegir la tienda', () => modal.elegirTienda(tienda, localidad(tienda)));
        } else {
          const otra = token(testData, 'DIRECCION_OTRA_TIENDA')!;
          const num = otra.match(/\d+/)?.[0] ?? '';
          await paso('pestaña despacho', () => tol(() => modal.pestanaDespacho.tap()));
          await pausa(4000);
          // La cuenta guarda {DIRECCION_OTRA_TIENDA} como «Avenida Las Condes 14791, Las Condes».
          await paso(`elegir la dirección guardada ${num}`, () => tol(() => screen.getByText(new RegExp(`${num}, `)).first().tap()));
        }
        await pausa(3000);
        await seguirCambio(screen, cp, correo, desde, SE_AGOTARON);
        const { visible, t } = await modalSeAgotaron(screen, p, cp, 9);
        const nombreA = 'Quix';
        if (!visible) await confirmarSinStockEnDestino(screen, p, cp, a, 10);
        if (cierre === null) {
          expect(visible, 'se muestra el modal «Se agotaron»').toBe(true);
          expect.soft(t.some((x) => /^Entendido$/.test(x)), 'botón «Entendido»').toBe(true);
          expect.soft(t.some((x) => new RegExp(nombreA, 'i').test(x)), `la lista incluye ${a} (Lavalozas Quix)`).toBe(true);
          expect.soft(t.some((x) => /\d+\s*(un|unidad)/i.test(x)), 'la lista muestra la cantidad').toBe(true);
          expect.soft((await nodos(screen)).some((x) => /^(Cerrar|Close|✕|×)$/i.test(x.label)), 'el modal tiene X').toBe(true);
          return;
        }
        expect(visible, 'se muestra el modal «Se agotaron»').toBe(true);
        const { filas, enCarro } = await cerrarSeAgotaron(screen, p, cp, cierre, 11);
        expect(enCarro, 'el usuario llega al carro').toBe(true);
        expect(filas.map((f) => f.sku), `el carro ya no tiene ${a}`).not.toContain(a);
        expect.soft(util(await textos(screen)).some((x) => /^Productos no disponibles$/.test(x)), `${a} fue eliminado (no queda en «Productos no disponibles»)`).toBe(false);
        expect.soft(filas.map((f) => f.sku), `el carro mantiene ${v}`).toContain(v);
      });
    }
  }

  // ── Invitado (001–004) ───────────────────────────────────────────────────────────────────────────
  test(`TC-B2C126-APP-001 · Sí, continuar elimina los no disponibles, aplica el cambio y redirige al Home [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C126-APP-001';
    const a = token(testData, 'SKU_STOCK_SOLO_TIENDA_A')!, v = token(testData, 'SKU_VALID_001')!;
    await invitadoCambiaDireccion(screen, device, bundleId!, p, cp, testData, [v, a]);
    await irAHome(screen);
    const loc = (await screen.getByTestId('delivery-open').getText().catch(() => '')) || '';
    await new NavBar(screen, p).capturarEvidencia(cp, 7, 'Home con la nueva dirección');
    await abrirCarro(screen, p);
    const filas = await filasDelCarro(screen);
    const noDisp = util(await textos(screen)).some((x) => /^Productos no disponibles$/.test(x));
    await new NavBar(screen, p).capturarEvidencia(cp, 8, 'carro tras el cambio');
    anotar('observado', `cabecera «${loc.replace(/\s+/g, ' ')}»; carro: ${filas.map((f) => `${f.sku} ${f.cantidad}`).join(' | ')}; sección «Productos no disponibles»: ${noDisp}`);
    if (filas.some((f) => f.sku === a)) throw BD(`${a} sigue disponible en el carro tras el cambio: la tienda de {DIRECCION_OTRA_TIENDA} tiene stock`);
    expect(loc, 'la nueva dirección queda seteada').toMatch(/(?<!\d)14791(?!\d)/);
    expect(filas.map((f) => f.sku), `el carro solo contiene ${v}`).toEqual([v]);
    expect(noDisp, `${a} fue eliminado (no queda en «Productos no disponibles»)`).toBe(false);
  });

  test(`TC-B2C126-APP-002 · Tras el cambio con productos no disponibles el Home muestra el toast con Revisar [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C126-APP-002';
    const a = token(testData, 'SKU_STOCK_SOLO_TIENDA_A')!, v = token(testData, 'SKU_VALID_001')!;
    const t = await invitadoCambiaDireccion(screen, device, bundleId!, p, cp, testData, [v, a]);
    await new NavBar(screen, p).capturarEvidencia(cp, 7, 'Home tras Sí, continuar');
    if (!t.some((x) => TOAST.test(x))) await confirmarSinStockEnDestino(screen, p, cp, a, 9);
    expect(t.some((x) => TOAST.test(x)), 'el Home muestra el toast «Algunos de los productos ya no están disponibles»').toBe(true);
    expect.soft(t.some((x) => /^Revisar$/.test(x)), 'el toast tiene «Revisar»').toBe(true);
    await pausa(8000);
    const n = await nodos(screen);
    await new NavBar(screen, p).capturarEvidencia(cp, 8, 'el toast sigue a los 8 s');
    expect.soft(tiene(n, TOAST), 'el toast persiste hasta cerrarlo').toBe(true);
    expect.soft(n.some((x) => /^(Cerrar aviso|Cerrar|✕|×)$/i.test(x.label)), 'el toast tiene X').toBe(true);
  });

  test(`TC-B2C126-APP-003 · Si todos los productos siguen disponibles no se muestra el toast [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C126-APP-003';
    const v = token(testData, 'SKU_VALID_001')!;
    const t = await invitadoCambiaDireccion(screen, device, bundleId!, p, cp, testData, [v]);
    await irAHome(screen);
    const loc = (await screen.getByTestId('delivery-open').getText().catch(() => '')) || '';
    await new NavBar(screen, p).capturarEvidencia(cp, 7, 'Home tras el cambio');
    anotar('observado', `cabecera «${loc.replace(/\s+/g, ' ')}»; toast: ${t.some((x) => TOAST.test(x))}`);
    expect(loc, 'el cambio se aplica').toMatch(/(?<!\d)14791(?!\d)/);
    expect(t.some((x) => TOAST.test(x)), 'no se muestra el toast «Algunos de los productos ya no están disponibles»').toBe(false);
  });

  test(`TC-B2C126-APP-004 · Revisar lleva al carro con solo los productos disponibles [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C126-APP-004';
    const a = token(testData, 'SKU_STOCK_SOLO_TIENDA_A')!, v = token(testData, 'SKU_VALID_001')!;
    const t = await invitadoCambiaDireccion(screen, device, bundleId!, p, cp, testData, [v, a]);
    await new NavBar(screen, p).capturarEvidencia(cp, 7, 'Home tras Sí, continuar');
    if (!t.some((x) => /^Revisar$/.test(x))) await confirmarSinStockEnDestino(screen, p, cp, a, 9);
    expect(t.some((x) => /^Revisar$/.test(x)), 'hay toast con «Revisar»').toBe(true);
    await tol(() => screen.getByText(/^Revisar$/).first().tap());
    const enCarro = await visibleEn(screen.getByTestId('cart-checkout'), 20000);
    const filas = enCarro ? await filasDelCarro(screen) : [];
    await new NavBar(screen, p).capturarEvidencia(cp, 8, 'carro tras Revisar');
    anotar('observado', `carro: ${enCarro}; filas: ${filas.map((f) => `${f.sku} ${f.cantidad}`).join(' | ')}`);
    expect(enCarro, 'Revisar abre el carro').toBe(true);
    expect(filas.map((f) => f.sku), `el carro solo muestra ${v}`).toEqual([v]);
    expect(util(await textos(screen)).some((x) => /^Productos no disponibles$/.test(x)), `${a} fue eliminado (no queda en «Productos no disponibles»)`).toBe(false);
  });
});
