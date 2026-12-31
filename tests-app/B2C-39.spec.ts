import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import type { Plataforma } from '../tests/support/rutasEvidencia';
import { tolerante } from './support/tolerante';
import { CarroScreen } from './pages/CarroScreen';
import { sesion, nodos, tiene, type Nodo } from './support/sesionOtp';
import { asegurarApp } from './support/appLista';
import { cortarRed, restaurarRed } from './support/redApp';
import * as disp from './support/dispositivo';
import { paso, pausa, textos, cantidad, subtotal, esperarCarroCargado, reabrirYVaciar, armarCarro } from './support/carroEdicion';
import { retiroEn, despachoA, abrirMiCarro, darStock, LISTA_POR_TIENDA } from './support/noDisponibleApp';
import { arrancarInvitado } from './support/entregaApp';
import { cerrarEstanDeVuelta } from './support/carroApp';
import { fijarStock, restaurarStock } from '../tests/support/ocapiData';
import { anotarPrevio as anotar, faltantes, noDisponible, abrirSimilares, agregarPrimerSimilar, botonReemplazar, eliminarConSwipe, toastDeError, cerrarToast } from './support/similaresApp';
const anotarPrevio = (lista: string, sku: string) => anotar(RESPALDO, lista, sku);

/**
 * B2C-39 — Ítems no disponibles en el carro de la app: «Reemplazar» (modal de similares, B2C-40) y
 * «Eliminar». Android, app v1.0.1 ya instalada; la fila declara «Plataforma: App iOS/Android» y se
 * certifica Android (iOS queda Pendiente).
 *
 * Precondición (con OK del usuario): retiro en {TIENDA_SIN_STOCK}; por OCAPI cada {SKU_NO_DISPONIBLE*}
 * con allocation 50 para agregarlo y luego 0 (support/noDisponibleApp.ts). El carro se arma UNA vez
 * por combinación y los casos que no lo modifican lo reutilizan (`asegurarCarro`). El último caso,
 * «B2C39 · Restaurar», devuelve el stock, vacía el carro y deja la cuenta en {DIRECCION_DESPACHO_001}.
 */
const PLATAFORMA = 'Android' as const;
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const SALUDO = /Karl|Comprador/i;
const RESPALDO = '.qa/run/b39-stock-previo.json';

type Carro = { disponibles: [string, number][]; noDisp: [string, number][] };
let firmaActual = '';
const firma = (c: Carro) => JSON.stringify(c);


/**
 * Deja el carro de la cuenta (o del invitado) exactamente como `c`, con los `noDisp` sin stock en
 * {TIENDA_SIN_STOCK}. Si ya estaba así (misma firma y el carro lo confirma), no lo rearma.
 */
async function asegurarCarro(screen: Screen, device: any, bundleId: string, p: Plataforma, td: any, cp: string, c: Carro, logueado = true): Promise<void> {
  const tienda = token(td, 'TIENDA_SIN_STOCK')!;
  const lista = LISTA_POR_TIENDA[tienda.toLowerCase()];
  if (firmaActual === firma(c)) {
    // Entre tests la app se cierra: se vuelve a abrir antes de mirar el carro.
    await asegurarApp(screen);
    await abrirMiCarro(screen, p);
    await esperarCarroCargado(screen).catch(() => false);
    if ((await faltantes(screen)).length === c.noDisp.length) return;
  }
  firmaActual = '';
  if (!logueado) {
    await paso('app como invitado', async () => { await arrancarInvitado(screen, device, bundleId, p); });
    await paso(`retiro en ${tienda} (invitado)`, () => retiroEn(screen, p, cp, '', tienda));
  }
  if (logueado) {
    const correo = token(td, 'USER_AUTH_001')!.split('/')[0].trim();
    await paso('iniciar sesión', async () => { await asegurarApp(screen); await sesion(screen, p, cp, correo, SALUDO); });
    await paso(`retiro en ${tienda}`, () => retiroEn(screen, p, cp, correo, tienda));
  }
  // Primero el stock: si quedó un no disponible de un caso anterior, vuelve a estar disponible y el
  // vaciado lo puede quitar. Al volver, la app muestra «Están de vuelta»: se cierra con «Entendido».
  for (const [s] of c.noDisp) { await anotarPrevio(lista, s); await paso(`stock 50 de ${s} (OCAPI)`, () => darStock(tienda, s, 50)); }
  await paso('cerrar «Están de vuelta»', async () => { await abrirMiCarro(screen, p).catch(() => undefined); await pausa(3000); await cerrarEstanDeVuelta(screen); });
  await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId, p));
  await armarCarro(screen, p, [...c.disponibles, ...c.noDisp]);
  for (const [s] of c.noDisp) await paso(`stock 0 de ${s} (OCAPI)`, () => fijarStock(lista, s, 0));
  let ok = false;
  for (let i = 0; i < 18 && !ok; i++) {
    await abrirMiCarro(screen, p);
    await cerrarEstanDeVuelta(screen);
    await esperarCarroCargado(screen).catch(() => false);
    ok = (await faltantes(screen)).length >= c.noDisp.length;
    if (!ok) await pausa(8000);
  }
  if (!ok) throw new Error(`PRECONDICION_NO_DISPONIBLE: con stock 0 el carro no muestra ${c.noDisp.length} ítem(s) no disponible(s)`);
  firmaActual = firma(c);
}


test.describe(`B2C-39 — Ítems no disponibles del carro (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 900000 });

  const A = (td: any): Carro => ({ disponibles: [[token(td, 'SKU_VALID_001')!, 1]], noDisp: [[token(td, 'SKU_NO_DISPONIBLE')!, 1]] });

  test(`TC-B2C39-APP-002 · El ítem no disponible muestra el CTA Reemplazar y el link Eliminar [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C39-APP-002';
    await asegurarCarro(screen, device, bundleId!, p, testData, cp, A(testData));
    const nd = await noDisponible(screen);
    const carro = new CarroScreen(screen, p);
    await carro.capturarEvidencia(cp, 3, 'ítem no disponible con Reemplazar y Eliminar');
    test.info().annotations.push({ type: 'tarjeta', description: nd.todos.filter((x) => Math.abs(x.y - nd.faltan.y) < 260).map((x) => `${x.type}:${x.label}`).join(' | ') });
    expect(nd.reemplazar, 'CTA «Reemplazar»').toBeTruthy();
    expect(nd.eliminar, 'link de texto «Eliminar»').toBeTruthy();
    expect(nd.todos.some((x) => Math.abs(x.y - nd.faltan.y) < 260 && /^(✕|×|x|cerrar)$/i.test(x.label)), 'no se muestra un ícono ✕').toBe(false);
  });

  test(`TC-B2C39-APP-001 · Reemplazar de un ítem no disponible abre el modal de productos similares [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C39-APP-001';
    await asegurarCarro(screen, device, bundleId!, p, testData, cp, A(testData));
    const carro = new CarroScreen(screen, p);
    await carro.capturarEvidencia(cp, 2, 'carro con el ítem no disponible');
    await abrirSimilares(screen);
    await carro.capturarEvidencia(cp, 4, 'modal Productos similares');
    const n = await nodos(screen);
    test.info().annotations.push({ type: 'modal', description: n.map((x) => x.label).filter(Boolean).slice(0, 40).join(' | ') });
    expect(n.some((x) => /^agregar$/i.test(x.label)), 'el modal lista similares con «Agregar»').toBe(true);
    await disp.atras();
    await pausa(2000);
  });

  test(`TC-B2C39-APP-008 · Un error al eliminar un no disponible muestra el toast CRT-021 [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C39-APP-008';
    await asegurarCarro(screen, device, bundleId!, p, testData, cp, A(testData));
    const carro = new CarroScreen(screen, p);
    await carro.capturarEvidencia(cp, 2, 'carro con el ítem no disponible');
    try {
      await cortarRed();
      await eliminarConSwipe(screen);
      const t = await toastDeError(screen);
      await carro.capturarEvidencia(cp, 4, t.length ? 'toast de error' : 'sin toast tras 60 s sin red');
      test.info().annotations.push({ type: 'toast', description: t.join(' | ') || '(ninguno)' });
      expect(t.length, 'se muestra un toast de error').toBeGreaterThan(0);
      expect.soft(t.join(' '), 'el toast dice el mensaje de CRT-021').toMatch(/No pudimos eliminar el producto del carro/i);
      expect.soft(t.some((x) => x.includes('CRT-021')), 'el toast muestra el código [CRT-021]').toBe(true);
      await pausa(5000);
      expect((await toastDeError(screen, 2000)).length, 'el toast sigue visible (cierre manual)').toBeGreaterThan(0);
      await cerrarToast(screen);
      expect((await toastDeError(screen, 2000)).length, 'la X cierra el toast').toBe(0);
      expect((await faltantes(screen)).length, 'el ítem sigue en no disponibles').toBe(1);
      await carro.capturarEvidencia(cp, 6, 'carro sin cambios tras cerrar el toast');
    } finally {
      await restaurarRed();
    }
  });

  test(`TC-B2C39-APP-009 · Un error al agregar el sustituto muestra el toast CRT-025 [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C39-APP-009';
    await asegurarCarro(screen, device, bundleId!, p, testData, cp, A(testData));
    const carro = new CarroScreen(screen, p);
    await abrirSimilares(screen);
    await carro.capturarEvidencia(cp, 4, 'modal de similares');
    let similar = '';
    try {
      // En la app «Agregar» del modal ya llama al servicio de agregar al carro: la red se corta antes.
      await cortarRed();
      similar = await agregarPrimerSimilar(screen);
      let t = await toastDeError(screen, 30000);
      if (!t.length) {
        await carro.capturarEvidencia(cp, 5, 'tras «Agregar» sin red');
        await tol(() => botonReemplazar(screen).tap());
        t = await toastDeError(screen, 30000);
      }
      await carro.capturarEvidencia(cp, 7, t.length ? 'toast de error' : 'sin toast tras 60 s sin red');
      test.info().annotations.push({ type: 'toast', description: t.join(' | ') || '(ninguno)' });
      expect(t.length, 'se muestra un toast de error').toBeGreaterThan(0);
      expect.soft(t.join(' '), 'el toast dice el mensaje de CRT-025').toMatch(/No pudimos reemplazar tu producto/i);
      expect.soft(t.some((x) => x.includes('CRT-025')), 'el toast muestra el código (CRT-025)').toBe(true);
    } finally {
      await restaurarRed();
    }
    for (let i = 0; i < 3 && (await screen.getByText(/^productos similares$/i).first().isVisible().catch(() => false)); i++) { await disp.atras(); await pausa(2000); }
    await abrirMiCarro(screen, p);
    await esperarCarroCargado(screen).catch(() => false);
    await carro.capturarEvidencia(cp, 8, 'carro tras el error');
    expect((await faltantes(screen)).length, 'el ítem sigue en no disponibles sin cambios').toBe(1);
  });

  test(`TC-B2C39-APP-007 · Eliminar el último no disponible hace desaparecer la sección [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C39-APP-007';
    const v = token(testData, 'SKU_VALID_001')!;
    await asegurarCarro(screen, device, bundleId!, p, testData, cp, A(testData));
    const carro = new CarroScreen(screen, p);
    await carro.capturarEvidencia(cp, 2, 'carro con el ítem no disponible');
    await eliminarConSwipe(screen);
    firmaActual = '';
    await pausa(4000);
    await carro.capturarEvidencia(cp, 4, 'carro tras eliminar el no disponible');
    const t = await textos(screen);
    expect(t.some((x) => /¿Est[áa]s seguro|Confirmar eliminaci/i.test(x.t)), 'no se pide confirmación').toBe(false);
    expect((await faltantes(screen)).length, 'el no disponible se elimina').toBe(0);
    expect(t.some((x) => /^Productos no disponibles$/i.test(x.t)), 'la sección de no disponibles desaparece').toBe(false);
    expect(await cantidad(screen, v), '{SKU_VALID_001} se mantiene').toBe(1);
  });

  test(`TC-B2C39-APP-003 · Reemplazar por un similar lo agrega a disponibles y quita el no disponible [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C39-APP-003';
    await asegurarCarro(screen, device, bundleId!, p, testData, cp, A(testData));
    const carro = new CarroScreen(screen, p);
    const antes = await subtotal(screen);
    await abrirSimilares(screen);
    const similar = await agregarPrimerSimilar(screen);
    await carro.capturarEvidencia(cp, 5, `similar agregado en el modal (${similar})`);
    await tol(() => botonReemplazar(screen).tap());
    firmaActual = '';
    let toast = '';
    for (let i = 0; i < 10 && !toast; i++) { toast = (await textos(screen)).map((x) => x.t).find((x) => /Tu carro ha sido actualizado/i.test(x)) ?? ''; if (!toast) await pausa(800); }
    await carro.capturarEvidencia(cp, 7, toast ? 'toast «¡Tu carro ha sido actualizado!»' : 'tras «Reemplazar producto»');
    await esperarCarroCargado(screen).catch(() => false);
    await pausa(3000);
    // Con más de un ítem el carro queda colapsado (solo miniaturas): «Mostrar más» lista los nombres.
    const mas = screen.getByText(/^Mostrar más$/).first();
    if (await mas.isVisible().catch(() => false)) { await tol(() => mas.tap()); await pausa(1500); }
    await carro.capturarEvidencia(cp, 8, 'carro tras el reemplazo');
    const t = (await textos(screen)).map((x) => x.t);
    const despues = await subtotal(screen);
    test.info().annotations.push({ type: 'reemplazo', description: `similar «${similar}» · subtotal ${antes} → ${despues} · toast «${toast}»` });
    expect((await faltantes(screen)).length, '{SKU_NO_DISPONIBLE} sale de no disponibles').toBe(0);
    const nombreCorto = similar.split('|').pop()!.trim().slice(0, 18);
    expect(t.some((x) => nombreCorto.length > 0 && x.includes(nombreCorto)), `el similar queda en disponibles (${similar})`).toBe(true);
    expect(despues, 'el resumen de precios se recalcula').not.toBe(antes);
    expect(toast, 'se muestra el toast «¡Tu carro ha sido actualizado!»').toMatch(/Tu carro ha sido actualizado/i);
  });

  test(`TC-B2C39-APP-004 · Un reemplazo parcial deja en no disponibles la cantidad restante [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C39-APP-004';
    const c: Carro = { disponibles: [[token(testData, 'SKU_VALID_001')!, 1]], noDisp: [[token(testData, 'SKU_NO_DISPONIBLE')!, 3]] };
    await asegurarCarro(screen, device, bundleId!, p, testData, cp, c);
    const carro = new CarroScreen(screen, p);
    const f0 = (await faltantes(screen))[0]?.label ?? '';
    await carro.capturarEvidencia(cp, 2, `carro con el no disponible (${f0})`);
    expect(f0, 'precondición: faltan 3').toMatch(/Faltantes: 3/i);
    await abrirSimilares(screen);
    const similar = await agregarPrimerSimilar(screen);
    await carro.capturarEvidencia(cp, 5, `similar agregado con cantidad 1 (${similar})`);
    await tol(() => botonReemplazar(screen).tap());
    firmaActual = '';
    await pausa(3000);
    await esperarCarroCargado(screen).catch(() => false);
    await pausa(3000);
    const f1 = (await faltantes(screen)).map((x) => x.label);
    await carro.capturarEvidencia(cp, 8, 'carro tras el reemplazo parcial');
    test.info().annotations.push({ type: 'parcial', description: `similar «${similar}» · faltantes ${f0} → ${f1.join(', ')}` });
    expect(f1.join(' '), '{SKU_NO_DISPONIBLE} queda en no disponibles con cantidad 2 (3 − 1)').toMatch(/Faltantes: 2/i);
    const nombreCorto = similar.split('|').pop()!.trim().slice(0, 18);
    expect((await textos(screen)).some((x) => nombreCorto.length > 0 && x.t.includes(nombreCorto)), 'el similar se agrega a disponibles').toBe(true);
  });

  test(`TC-B2C39-APP-006 · Eliminar un no disponible sin confirmar mantiene la sección si quedan otros [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C39-APP-006';
    const c: Carro = { disponibles: [[token(testData, 'SKU_VALID_001')!, 1]], noDisp: [[token(testData, 'SKU_NO_DISPONIBLE')!, 1], [token(testData, 'SKU_NO_DISPONIBLE_2')!, 1]] };
    await asegurarCarro(screen, device, bundleId!, p, testData, cp, c);
    const carro = new CarroScreen(screen, p);
    await carro.capturarEvidencia(cp, 2, 'carro con dos no disponibles');
    expect((await faltantes(screen)).length, 'precondición: dos no disponibles').toBe(2);
    await eliminarConSwipe(screen, 0);
    firmaActual = '';
    await pausa(4000);
    await carro.capturarEvidencia(cp, 4, 'carro tras eliminar uno');
    const t = await textos(screen);
    expect(t.some((x) => /¿Est[áa]s seguro|Confirmar eliminaci/i.test(x.t)), 'no se pide confirmación').toBe(false);
    expect((await faltantes(screen)).length, 'queda un no disponible').toBe(1);
    expect(t.some((x) => /^Productos no disponibles$/i.test(x.t)), 'la sección de no disponibles sigue visible').toBe(true);
  });

  test(`TC-B2C39-APP-005 · Un carro solo con no disponibles muestra la sección expandida y el CTA deshabilitado [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C39-APP-005';
    const c: Carro = { disponibles: [], noDisp: [[token(testData, 'SKU_NO_DISPONIBLE')!, 1]] };
    await asegurarCarro(screen, device, bundleId!, p, testData, cp, c);
    const carro = new CarroScreen(screen, p);
    const nd = await noDisponible(screen);
    await carro.capturarEvidencia(cp, 3, 'carro solo con el no disponible');
    const t = await textos(screen);
    const cta = t.find((x) => x.id === 'cart-checkout');
    test.info().annotations.push({ type: 'cta', description: `cart-checkout: «${cta?.t ?? '(no está)'}»` });
    expect(t.some((x) => /Pronto disponible/i.test(x.t)), 'badge «Pronto disponible»').toBe(true);
    expect(nd.reemplazar, 'CTA «Reemplazar»').toBeTruthy();
    expect(nd.eliminar, 'link «Eliminar»').toBeTruthy();
    expect(t.some((x) => /^cart-item-/.test(x.id)), 'no hay ítems disponibles').toBe(false);
    const habilitado = await screen.getByTestId('cart-checkout').isEnabled().catch(() => null);
    expect(habilitado, '«Continuar con la entrega» está deshabilitado').toBe(false);
  });

  test(`TC-B2C39-APP-010 · Un invitado ve la sección de no disponibles con Reemplazar y Eliminar [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C39-APP-010';
    firmaActual = '';
    await asegurarCarro(screen, device, bundleId!, p, testData, cp, A(testData), false);
    firmaActual = '';
    const carro = new CarroScreen(screen, p);
    const nd = await noDisponible(screen);
    await carro.capturarEvidencia(cp, 3, 'invitado: sección de no disponibles');
    const t = await textos(screen);
    expect(t.some((x) => /^Productos no disponibles$/i.test(x.t)), 'sección de no disponibles').toBe(true);
    expect(t.some((x) => /PRUEBA QA, NO COMPRAR/.test(x.t)), '{SKU_NO_DISPONIBLE} en la sección').toBe(true);
    expect(t.some((x) => /Pronto disponible/i.test(x.t)), 'badge «Pronto disponible»').toBe(true);
    expect(nd.reemplazar, 'CTA «Reemplazar»').toBeTruthy();
    expect(nd.eliminar, 'link «Eliminar»').toBeTruthy();
  });

  // No es un TC de la planilla: deja el ambiente como estaba (stock, carro y método de entrega de la cuenta).
  test(`B2C39 · Restaurar stock, carro y despacho de la cuenta (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const fs = await import('fs');
    if (fs.existsSync(RESPALDO)) {
      const r = JSON.parse(fs.readFileSync(RESPALDO, 'utf-8')) as Record<string, number | null>;
      for (const [k, previo] of Object.entries(r)) { const [lista, s] = k.split('|'); await restaurarStock(lista, s, previo); }
      fs.rmSync(RESPALDO, { force: true });
    }
    const correo = token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
    await asegurarApp(screen);
    await sesion(screen, p, 'TC-B2C39-RESTAURAR', correo, SALUDO);
    await reabrirYVaciar(screen, device, bundleId!, p);
    await despachoA(screen, p, 'TC-B2C39-RESTAURAR', correo, token(testData, 'DIRECCION_DESPACHO_001')!);
  });
});

