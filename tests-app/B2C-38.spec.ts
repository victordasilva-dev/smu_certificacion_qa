import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import type { Plataforma } from '../tests/support/rutasEvidencia';
import { TabBar } from './pages/TabBar';
import { CarroScreen } from './pages/CarroScreen';
import { tolerante } from './support/tolerante';

/** Con las animaciones del Home uiautomator a veces no vuelca la pantalla: se reintenta hasta 30 veces. */
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
import { esperarTabBar, fijarDireccionInvitado, agregarDesdePdp, abrirCarro } from './support/invitadoConCarro';
import { sesion } from './support/sesionOtp';
import { NavBar } from './pages/NavBar';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { asegurarApp } from './support/appLista';
import { AMBAS } from './support/plataformaApp';
import * as disp from './support/dispositivo';
import { cortarRed, restaurarRed } from './support/redApp';
import { nodos } from './support/sesionOtp';
import { retiroEn, despachoA, abrirMiCarro, darStock, dejarNoDisponible, restaurarNoDisponible, LISTA_POR_TIENDA } from './support/noDisponibleApp';

/**
 * B2C-38 — Control de cantidad y eliminación de ítems del carro (app nativa, Android, build v1.0.7).
 *
 * Las filas de invitado no declaran una dirección y un invitado sin dirección no puede agregar al
 * carro, así que la precondición la resuelve con {DIRECCION_DESPACHO_001} (ver `invitadoConCarro.ts`).
 *
 * 011 y 012 (ítem no disponible) arman la precondición con support/noDisponibleApp.ts (stock por OCAPI);
 * 013–015 cortan la red del emulador ({HERRAMIENTA_PROXY_APP}). Sin `test()`: 009 (el TC pide el tacho
 * con 2 unidades, que muestran el control −).
 */

const PLATAFORMA = 'Android' as const;
import { paso, pausa, textos, cantidad, subtotal, item, mas, menos, tacho, tocar, esperarCantidad, esperarCarroQuieto, esperarCarroCargado, reabrirYVaciar, armarCarro } from './support/carroEdicion';

for (const PLATAFORMA of AMBAS) test.describe(`B2C-38 — Cantidad e ítems del carro (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 600000 });

  test(`TC-B2C38-APP-000 · Precondición: invitado con {DIRECCION_DESPACHO_001} (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    await fijarDireccionInvitado(screen, device, bundleId!, p, testData);
  });

  test(`TC-B2C38-APP-001 · El + de un producto estándar suma 1 unidad y actualiza el precio [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-001';
    const v = token(testData, 'SKU_VALID_001')!;
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[v, 1]]);
    const antes = await subtotal(screen);
    await carro.capturarEvidencia(cp, 2, 'carro con 1 unidad');
    await tocar(screen, mas(screen, v));
    const q = await esperarCantidad(screen, v, 2);
    await carro.capturarEvidencia(cp, 4, 'carro tras tocar +');
    expect(q, 'la cantidad pasa de 1 a 2').toBe(2);
    expect(await subtotal(screen), 'el subtotal se recalcula').toBe(antes * 2);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C38-APP-002 · El − de un producto estándar con 2 unidades resta 1 unidad [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-002';
    const v = token(testData, 'SKU_VALID_001')!;
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[v, 2]]);
    expect(await esperarCantidad(screen, v, 2), 'precondición: 2 unidades').toBe(2);
    const antes = await subtotal(screen);
    await carro.capturarEvidencia(cp, 2, 'carro con 2 unidades');
    await tocar(screen, menos(screen, v));
    const q = await esperarCantidad(screen, v, 1);
    await carro.capturarEvidencia(cp, 4, 'carro tras tocar −');
    expect(q, 'la cantidad pasa de 2 a 1').toBe(1);
    expect(await subtotal(screen), 'el subtotal se recalcula').toBe(antes / 2);
    await expect(tacho(screen, v), 'el control − pasa a mostrarse como tacho').toBeVisible();
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C38-APP-003 · Con 1 unidad el − se muestra como tacho y elimina el ítem sin confirmar [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-003';
    const v = token(testData, 'SKU_VALID_001')!, u = token(testData, 'SKU_UNITARIO')!;
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[v, 1], [u, 1]]);
    await expect(tacho(screen, v), 'el − de {SKU_VALID_001} se muestra como tacho').toBeVisible();
    const antes = await subtotal(screen);
    await carro.capturarEvidencia(cp, 3, 'ítem con tacho');
    await tocar(screen, tacho(screen, v));
    const q = await esperarCantidad(screen, v, null);
    await carro.capturarEvidencia(cp, 5, 'carro tras tocar el tacho');
    expect(q, 'el ítem se elimina sin pedir confirmación').toBeNull();
    expect(await subtotal(screen), 'el subtotal se recalcula').toBeLessThan(antes);
    expect(await cantidad(screen, u), '{SKU_UNITARIO} se mantiene').toBe(1);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C38-APP-010 · El swipe to delete quita un ítem disponible sin confirmación [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-010';
    const v = token(testData, 'SKU_VALID_001')!, u = token(testData, 'SKU_UNITARIO')!;
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[v, 1], [u, 2]]);
    const antes = await subtotal(screen);
    await carro.capturarEvidencia(cp, 2, 'carro con {SKU_VALID_001} x1 y {SKU_UNITARIO} x2');
    await tol(() => item(screen, u).waitFor({ state: 'visible', timeout: 40000 }));
    await tol(() => item(screen, u).swipe({ direction: 'left' }));
    await pausa(1500);
    await carro.capturarEvidencia(cp, 3, 'ítem deslizado');
    await tol(() => screen.getByText(/^eliminar$/i).first().tap());
    const q = await esperarCantidad(screen, u, null);
    await carro.capturarEvidencia(cp, 5, 'carro tras el swipe');
    expect(q, '{SKU_UNITARIO} se elimina sin confirmación').toBeNull();
    expect(await subtotal(screen), 'el subtotal se recalcula').toBeLessThan(antes);
    await carro.capturarEvidencia(cp);
  });
  // Ítem no disponible ({SKU_NO_DISPONIBLE} sin stock en {TIENDA_SIN_STOCK}): retiro en la tienda, stock por
  // OCAPI para agregarlo y stock 0 para que quede no disponible (ver support/noDisponibleApp.ts). Al terminar
  // se restaura el registro de stock, se vacía el carro y la cuenta vuelve a despacho a {DIRECCION_DESPACHO_001}.
  for (const [n, como] of [['011', 'el ícono de eliminar'], ['012', 'el swipe to delete']] as const) {
    test(`TC-B2C38-APP-${n} · ${como === 'el ícono de eliminar' ? 'El ícono de eliminar' : 'El swipe to delete'} quita un ítem no disponible sin confirmación [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
      const cp = `TC-B2C38-APP-${n}`;
      const correo = token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
      const v = token(testData, 'SKU_VALID_001')!, nd = token(testData, 'SKU_NO_DISPONIBLE')!;
      const tienda = token(testData, 'TIENDA_SIN_STOCK')!;
      let estado: { lista: string; sku: string; previo: number | null } | undefined;
      try {
        await paso('iniciar sesión', async () => { await asegurarApp(screen); await sesion(screen, p, cp, correo, /Karl|Comprador/i); });
        await paso(`retiro en ${tienda}`, () => retiroEn(screen, p, cp, correo, tienda));
        await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
        const previo = await paso('stock para agregar (OCAPI)', () => darStock(tienda, nd, 50));
        estado = { lista: LISTA_POR_TIENDA[tienda.toLowerCase()], sku: nd, previo };
        await armarCarro(screen, p, [[v, 1], [nd, 1]]);
        await paso('stock 0 (OCAPI)', () => dejarNoDisponible(screen, p, tienda, nd, previo));
        const carro = await abrirMiCarro(screen, p);
        await esperarCarroCargado(screen);
        // El no disponible no publica `cart-item-<sku>`: se ubica por su texto («PRUEBA QA, NO COMPRAR» / «Faltantes:»).
        const tarjetaNd = async () => (await nodos(screen)).find((x) => /PRUEBA QA, NO COMPRAR|^Faltantes: /i.test(x.label));
        for (let i = 0; i < 6 && !(await tarjetaNd()); i++) { await screen.swipe('up'); await pausa(1500); }
        const antes = await subtotal(screen);
        await carro.capturarEvidencia(cp, 2, 'carro con el ítem no disponible');
        expect((await textos(screen)).some((x) => /^faltantes: /i.test(x.t)), 'precondición: el ítem aparece como no disponible').toBe(true);
        if (como === 'el ícono de eliminar') {
          // En un no disponible el ícono es el texto «Eliminar» de su tarjeta (no el control −).
          if (await tacho(screen, nd).isVisible().catch(() => false)) await tocar(screen, tacho(screen, nd));
          else await tol(() => screen.getByText(/^eliminar$/i).first().tap());
        } else {
          const t0 = await tarjetaNd();
          if (!t0) throw new Error('no se encuentra la tarjeta del ítem no disponible');
          await disp.deslizar(950, t0.y + t0.h / 2, 250, t0.y + t0.h / 2, 400);
          await pausa(1500);
          await carro.capturarEvidencia(cp, 3, 'ítem no disponible deslizado');
          let tocado = false;
          for (const e of await screen.getByText(/^eliminar$/i).all()) {
            const c = await e.boundingBox();
            if (c.width > 150) { await tol(() => e.tap()); tocado = true; break; }
          }
          expect(tocado, 'el swipe revela el botón rojo «Eliminar»').toBe(true);
        }
        const q = await esperarCantidad(screen, nd, null);
        await pausa(3000);
        await carro.capturarEvidencia(cp, 5, 'carro tras eliminar el no disponible');
        const t = await textos(screen);
        const despues = await subtotal(screen);
        test.info().annotations.push({ type: 'resumen', description: `subtotal antes ${antes} · después ${despues}` });
        expect(q, `${nd} se elimina sin pedir confirmación`).toBeNull();
        expect(t.some((x) => /PRUEBA QA, NO COMPRAR/.test(x.t) || /^faltantes: /i.test(x.t)), 'el ítem no disponible ya no está en el carro').toBe(false);
        expect(t.some((x) => /¿Est[áa]s seguro|Confirmar eliminaci/i.test(x.t)), 'no se pide confirmación').toBe(false);
        expect(await cantidad(screen, v), '{SKU_VALID_001} se mantiene').toBe(1);
        expect(despues, 'el resumen de precios se muestra recalculado').toBeGreaterThan(0);
        await carro.capturarEvidencia(cp);
      } finally {
        if (estado) await restaurarNoDisponible(estado).catch((e) => console.log(`RESTAURAR_STOCK_FALLO ${e}`));
        await reabrirYVaciar(screen, device, bundleId!, p).catch(() => undefined);
        await despachoA(screen, p, cp, correo, token(testData, 'DIRECCION_DESPACHO_001')!).catch((e) => console.log(`DESPACHO_FALLO ${e}`));
      }
    });
  }

  // Errores al modificar el carro: {HERRAMIENTA_PROXY_APP} = corte de red del emulador (modo avión por adb)
  // justo antes de la acción, sobre {CART_ITEM_API_ENDPOINT}. La red se restaura siempre.
  for (const [n, accion, codigo, texto, inicial] of [
    ['013', 'eliminar', 'CRT-021', /No pudimos eliminar el producto del carro/i, 1],
    ['014', 'sumar', 'CRT-022', /No pudimos sumar el producto a tu carro/i, 1],
    ['015', 'restar', 'CRT-023', /No pudimos disminuir la cantidad de tu producto/i, 2],
  ] as const) {
    test(`TC-B2C38-APP-${n} · Un error al ${accion} muestra el toast ${codigo} y el carro no cambia [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
      const cp = `TC-B2C38-APP-${n}`;
      const v = token(testData, 'SKU_VALID_001')!, u = token(testData, 'SKU_UNITARIO')!;
      const objetivo = n === '013' ? u : v;
      await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
      const carro = await armarCarro(screen, p, n === '013' ? [[v, 1], [u, 1]] : [[v, inicial]]);
      expect(await esperarCantidad(screen, objetivo, inicial), `precondición: ${objetivo} x${inicial}`).toBe(inicial);
      const antes = await subtotal(screen);
      await carro.capturarEvidencia(cp, 2, `carro con ${objetivo} x${inicial}`);
      const control = accion === 'eliminar' ? tacho(screen, objetivo) : accion === 'sumar' ? mas(screen, objetivo) : menos(screen, objetivo);
      await tol(() => control.waitFor({ state: 'visible', timeout: 40000 }));
      await esperarCarroQuieto(screen);
      try {
        await cortarRed();
        await tol(() => control.tap());
        // Se espera cualquier toast de error del carro y después se compara su texto y su código: si la app
        // muestra otro, falla enseguida con el texto real en vez de agotar la espera.
        const cualquiera = screen.getByText(/No pudimos/i).first();
        const aparecio = await cualquiera.waitFor({ state: 'visible', timeout: 60000 }).then(() => true, () => false);
        await carro.capturarEvidencia(cp, 4, aparecio ? 'toast de error' : 'sin toast tras 60 s sin red');
        const leidos = (await textos(screen)).filter((x) => /No pudimos|CRT-/i.test(x.t)).map((x) => x.t);
        test.info().annotations.push({ type: 'toast', description: leidos.join(' | ') || '(ninguno)' });
        expect(aparecio, `se muestra un toast de error (${codigo}) en 60 s sin red`).toBe(true);
        expect.soft(leidos.join(' '), `el toast dice el mensaje de ${codigo}`).toMatch(texto);
        const toast = screen.getByText(/No pudimos/i).first();
        expect.soft(leidos.some((x) => x.includes(codigo)), `el toast muestra el código [${codigo}]`).toBe(true);
        await pausa(5000);
        await expect(toast, 'el toast sigue visible a los 5 s (cierre manual)').toBeVisible();
        await carro.capturarEvidencia(cp, 5, 'toast visible a los 5 s');
        // La X del toast, no la del aviso «¡Solo te faltan…!» que también está arriba: la más cercana al toast.
        const ns = await nodos(screen);
        const tn = ns.find((x) => /No pudimos/i.test(x.label));
        const x = ns.filter((b) => b.type === 'Button' && /^(cerrar|close)/i.test(b.label)).sort((a, b) => Math.abs(a.y - (tn?.y ?? 0)) - Math.abs(b.y - (tn?.y ?? 0)))[0];
        if (!x) throw new Error('el toast no muestra la X de cierre');
        await disp.tocarNodo(x);
        await pausa(1500);
        await expect(toast, 'la X cierra el toast').toBeHidden({ timeout: 10000 });
        expect(await cantidad(screen, objetivo), `la cantidad de ${objetivo} no cambia`).toBe(inicial);
        expect(await subtotal(screen), 'el total no se actualiza').toBe(antes);
        await carro.capturarEvidencia(cp, 6, 'carro sin cambios tras cerrar el toast');
      } finally {
        await restaurarRed();
      }
    });
  }

  // El pesable {SKU_PESABLE} (mangos granel 500 g) se cuenta en «un.»: cada unidad son 0,5 kg y el precio c/u es el de 0,5 kg.
  test(`TC-B2C38-APP-004 · El + de un producto pesable suma 0,5 kg y actualiza el precio según el peso [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-004';
    const w = token(testData, 'SKU_PESABLE')!;
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[w, 1]]);
    expect(await esperarCantidad(screen, w, 1), 'precondición: 1 un. (0,5 kg)').toBe(1);
    const antes = await subtotal(screen);
    await carro.capturarEvidencia(cp, 2, 'carro con el pesable en 1 un. (0,5 kg)');
    await tocar(screen, mas(screen, w));
    const q = await esperarCantidad(screen, w, 2);
    await carro.capturarEvidencia(cp, 4, 'carro tras tocar +');
    expect(q, 'la cantidad sube un paso (0,5 kg → 1 kg)').toBe(2);
    expect(await subtotal(screen), 'el precio se actualiza según el peso').toBe(antes * 2);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C38-APP-005 · El − de un producto pesable resta 0,5 kg y actualiza el precio [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-005';
    const w = token(testData, 'SKU_PESABLE')!;
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[w, 2]]);
    expect(await esperarCantidad(screen, w, 2), 'precondición: 2 un. (1 kg)').toBe(2);
    const antes = await subtotal(screen);
    await carro.capturarEvidencia(cp, 2, 'carro con el pesable en 2 un. (1 kg)');
    await tocar(screen, menos(screen, w));
    const q = await esperarCantidad(screen, w, 1);
    await carro.capturarEvidencia(cp, 4, 'carro tras tocar −');
    expect(q, 'la cantidad baja un paso (1 kg → 0,5 kg)').toBe(1);
    expect(await subtotal(screen), 'el precio se actualiza según el peso').toBe(antes / 2);
    await expect(tacho(screen, w), 'el control − pasa a mostrarse como tacho').toBeVisible();
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C38-APP-006 · Un pesable en 0,5 kg muestra el tacho y se elimina sin confirmar [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-006';
    const w = token(testData, 'SKU_PESABLE')!, v = token(testData, 'SKU_VALID_001')!;
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[w, 1], [v, 1]]);
    await expect(tacho(screen, w), 'el − del pesable en 0,5 kg se muestra como tacho').toBeVisible();
    const antes = await subtotal(screen);
    await carro.capturarEvidencia(cp, 3, 'pesable con tacho');
    await tocar(screen, tacho(screen, w));
    const q = await esperarCantidad(screen, w, null);
    await carro.capturarEvidencia(cp, 5, 'carro tras tocar el tacho');
    expect(q, 'el pesable se elimina sin pedir confirmación').toBeNull();
    expect(await subtotal(screen), 'el resumen de precios se recalcula').toBeLessThan(antes);
    expect(await cantidad(screen, v), '{SKU_VALID_001} se mantiene').toBe(1);
    await carro.capturarEvidencia(cp);
  });

  /** Toca + hasta que el control pasa a «Máx»; devuelve si se vio el toast de máximo y la cantidad final. */
  async function subirAlMaximo(screen: Screen, sku: string, tope: number): Promise<{ toast: boolean; q: number | null; clics: number }> {
    const maxBtn = item(screen, sku).getByText(/^m[áa]x$/i);
    let toast = false, clics = 0;
    for (; clics < tope; clics++) {
      if (await tol(() => maxBtn.isVisible({ timeout: 1500 }))) break;
      const antes = await cantidad(screen, sku);
      await tocar(screen, mas(screen, sku));
      const fin = Date.now() + 90000;
      while (Date.now() < fin) {
        const t = await textos(screen);
        if (t.some((x) => /alcanzaste el m[áa]ximo/i.test(x.t))) toast = true;
        if ((await cantidad(screen, sku)) !== antes) break;
        await pausa(1200);
      }
      await esperarCarroQuieto(screen);
    }
    if ((await textos(screen)).some((x) => /alcanzaste el m[áa]ximo/i.test(x.t))) toast = true;
    return { toast, q: await cantidad(screen, sku), clics };
  }

  test(`TC-B2C38-APP-007 · Al llegar al cartlimit se muestra el toast de máximo y el botón Máx deshabilitado [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-007';
    const s = token(testData, 'SKU_CAR_LIMIT')!;
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[s, 1]]);
    const r = await subirAlMaximo(screen, s, 12);
    await carro.capturarEvidencia(cp, 4, 'carro al llegar al cartlimit');
    await expect(item(screen, s).getByText(/^m[áa]x$/i), 'el + se reemplaza por «Máx»').toBeVisible();
    expect(r.toast, 'se muestra el toast «Alcanzaste el máximo de productos»').toBe(true);
    expect(r.q, 'la cantidad queda en el cartlimit (5)').toBe(5);
    await tol(() => item(screen, s).getByText(/^m[áa]x$/i).tap()).catch(() => {});
    await pausa(1500);
    expect(await cantidad(screen, s), 'tocar «Máx» no agrega unidades').toBe(5);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C38-APP-008 · Al llegar al stock disponible se muestra el toast de máximo y el botón Máx deshabilitado [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-008';
    const s = token(testData, 'SKU_STOCK_LIMITADO')!;
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[s, 1]]);
    const r = await subirAlMaximo(screen, s, 40);
    await carro.capturarEvidencia(cp, 4, 'carro al llegar al stock disponible');
    await expect(item(screen, s).getByText(/^m[áa]x$/i), 'el + se reemplaza por «Máx»').toBeVisible();
    expect(r.toast, 'se muestra el toast «Alcanzaste el máximo de productos»').toBe(true);
    expect(r.q, `la cantidad queda en el stock disponible (${r.clics + 1} unidades con ${r.clics} toques)`).toBeLessThan(Number(token(testData, 'CART_LIMIT_QTY') ?? 30));
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C38-APP-017 · Al llegar al stock disponible de un pesable se muestra el toast de máximo y el botón Máx deshabilitado [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-017';
    const w = token(testData, 'SKU_PESABLE_STOCK_LIMITADO')!;
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[w, 1]]);
    const r = await subirAlMaximo(screen, w, 20);
    await carro.capturarEvidencia(cp, 4, 'carro al llegar al stock del pesable');
    await expect(item(screen, w).getByText(/^m[áa]x$/i), 'el + se reemplaza por «Máx»').toBeVisible();
    expect(r.toast, 'se muestra el toast «Alcanzaste el máximo de productos»').toBe(true);
    expect(r.q, 'la cantidad queda en el stock disponible').toBeGreaterThan(1);
    await carro.capturarEvidencia(cp);
  });
  test(`TC-B2C38-APP-016 · Al quedar bajo el mínimo de compra se deshabilita Continuar con la entrega [Logueado] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C38-APP-016';
    const v = token(testData, 'SKU_VALID_001')!;
    const minimo = Number(token(testData, 'MONTO_MINIMO_COMPRA')!);
    const unidades = Number(token(testData, 'UNIDADES_SOBRE_MINIMO')!);
    const correo = token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
    await paso('iniciar sesión', async () => { await asegurarApp(screen); await sesion(screen, p, cp, correo, /Karl|Comprador/i); });
    await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId!, p));
    const carro = await armarCarro(screen, p, [[v, unidades]]);
    expect(await subtotal(screen), 'precondición: subtotal mayor o igual al mínimo de compra').toBeGreaterThanOrEqual(minimo);
    await carro.capturarEvidencia(cp, 2, `carro con ${unidades} unidades sobre el mínimo`);
    for (let i = 0; i < unidades && (await subtotal(screen)) >= minimo; i++) {
      const q = await cantidad(screen, v);
      await tocar(screen, menos(screen, v));
      await esperarCantidad(screen, v, (q ?? 1) - 1);
    }
    await carro.capturarEvidencia(cp, 4, 'carro bajo el mínimo de compra');
    expect(await subtotal(screen), 'el subtotal queda bajo el mínimo').toBeLessThan(minimo);
    await esperarCarroQuieto(screen);
    let cta = '';
    for (let i = 0; i < 20 && !/m[ií]nimo de compra/i.test(cta); i++) { cta = (await textos(screen)).find((x) => /m[ií]nimo de compra/i.test(x.t))?.t ?? ''; if (!/m[ií]nimo de compra/i.test(cta)) await pausa(2000); }
    expect(cta, '«Continuar con la entrega» se deshabilita y muestra el mínimo de compra').toMatch(/m[ií]nimo de compra/i);
    await carro.capturarEvidencia(cp);
  });
  /** Cambia a retiro en la tienda `nombre` (la tienda donde el SKU no tiene stock). */
  async function cambiarATienda(screen: Screen, p: Plataforma, nombre: string): Promise<void> {
    await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await tol(() => modal.pestanaRetiro.tap());
    const campo = screen.getByPlaceholder('comuna o nombre', { exact: false });
    await tol(() => campo.tap());
    await tol(() => campo.fill(nombre.replace(/^Unimarc\s+/i, '')));
    const fila = screen.getByText(new RegExp(`^${nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\. `, 'i')).first();
    await tol(() => fila.waitFor({ state: 'visible', timeout: 30000 }));
    await tol(() => fila.tap());
    await tol(() => screen.getByRole('button', { name: 'Confirmar tienda' }).tap());
    await pausa(4000);
    if ((await textos(screen)).some((x) => /Algunos productos podr[ií]an agotarse/.test(x.t))) {
      await tol(() => screen.getByRole('button', { name: 'Sí, continuar' }).tap());
      await pausa(5000);
    }
    if ((await textos(screen)).some((x) => /Autenticaci[oó]n requerida/.test(x.t))) throw new Error('cambiar de tienda pidió un OTP');
  }

});
