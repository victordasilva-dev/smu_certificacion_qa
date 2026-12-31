import * as fs from 'fs';
import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import { TabBar } from './pages/TabBar';
import { BuscarScreen } from './pages/BuscarScreen';
import { CarroScreen } from './pages/CarroScreen';
import { arrancarInvitado, visibleEn } from './support/entregaApp';
import { tolerante } from './support/tolerante';
import { sesion, nodos } from './support/sesionOtp';
import { asegurarApp } from './support/appLista';
import * as disp from './support/dispositivo';
import { pausa, esperarCarroCargado, reabrirYVaciar, armarCarro } from './support/carroEdicion';
import { retiroEn, despachoA, abrirMiCarro, irAlHome, textoEntrega } from './support/noDisponibleApp';
import { armarConNoDisponibles, faltantes, restaurarRespaldo, anotarPrevio } from './support/similaresApp';
import { cerrarEstanDeVuelta } from './support/carroApp';
import { fijarStock } from '../tests/support/ocapiData';

/**
 * B2C-46 — Modal "Están de vuelta" al ingresar al carro (app nativa).
 *
 * Las filas dicen "Viewport: App iOS/Android" sin "Plataforma:"; se certifica **solo Android** en el
 * emulador local. iOS queda Pendiente.
 *
 * - 007: invitado, carro con {SKU_VALID_001} (2026-10-16).
 * - 006 y 005 (2026-12-31, app v1.0.1, login por correo + OTP): una sesión de {USER_AUTH_001}.
 *   006 = carro solo con {SKU_VALID_001}. 005 = retiro en {TIENDA_SIN_STOCK} y, con OK del usuario,
 *   {SKU_NO_DISPONIBLE} con allocation 50 por OCAPI para agregarlo y luego 0 (sin restock): al volver a
 *   entrar al carro no debe salir el modal. Al terminar se restaura el stock, se vacía el carro y la
 *   cuenta vuelve a despacho a {DIRECCION_DESPACHO_001}. Veredictos en .qa/run/res46.json.
 * - 001–004 no llevan `test()` (Código Playwright = No: Fuera de alcance).
 */

const PLATAFORMA = 'Android' as const;
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const SALUDO = /Karl|Comprador/i;
const RESPALDO = '.qa/run/b46-stock-previo.json';
const RES = '.qa/run/res46.json';
const guardar = (cp: string, status: string, obs: string) => {
  const r = fs.existsSync(RES) ? JSON.parse(fs.readFileSync(RES, 'utf-8')) : {};
  r[cp] = { status, obs };
  fs.writeFileSync(RES, JSON.stringify(r, null, 1));
};
let nCap = 0;
const cap = async (cp: string, slug: string) => {
  fs.mkdirSync('test-results/evidence', { recursive: true });
  fs.writeFileSync(`test-results/evidence/${cp}-${disp.plataforma()}-p${String(++nCap).padStart(2, '0')}-${slug}.png`, await disp.captura());
};
const verif = async (cp: string, fn: () => Promise<[boolean, string]>) => {
  nCap = 0;
  try { const [ok, obs] = await fn(); guardar(cp, ok ? 'Aprobado' : 'Rechazado', obs); }
  catch (e) {
    await cap(cp, 'al-fallar').catch(() => undefined);
    const donde = String((e as Error)?.stack ?? '').split(String.fromCharCode(10)).filter((l) => /tests-app/.test(l)).slice(0, 4).map((l) => l.trim()).join(' < ');
    guardar(cp, /PRECONDICION_NO_DISPONIBLE/.test(String(e)) ? 'PRECONDICION' : 'ERROR', `${String(e).slice(0, 300)} @ ${donde}`);
  }
};

/** Reinicia la app (la sesión se conserva): tras armar el carro el árbol mezcla el carro con el Home y no muestra «delivery-open». */
async function reiniciarApp(screen: Screen, device: any, bundleId: string): Promise<void> {
  await device.terminateApp(bundleId);
  await device.launchApp(bundleId);
  await asegurarApp(screen);
  await screen.getByTestId('tab-Home').waitFor({ state: 'visible', timeout: 60000 }).catch(() => undefined);
  await pausa(4000);
}

/** Reintenta un paso que lee el Home: con sesión, sus carruseles no dejan que uiautomator lo vuelque ("no matching element"). */
async function conReintento<T>(screen: Screen, device: any, bundleId: string, fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= 3 || !/no matching element/.test(String(e))) throw e;
      await reiniciarApp(screen, device, bundleId);
    }
  }
}

/** Vuelve al Home, espera y entra de nuevo al carro (paso 1 del TC); devuelve si salió «Están de vuelta» en 10 s. */
async function entrarAlCarro(screen: Screen, p: any): Promise<boolean> {
  await irAlHome(screen);
  await pausa(4000);
  // Con el modal «Están de vuelta» encima, CarroScreen.waitUntilReady no ve su ancla (008, 2026-12-31): se ignora ese fallo y se mira el modal.
  await abrirMiCarro(screen, p).catch(() => undefined);
  const modal = await visibleEn(screen.getByText(/est[áa]n de vuelta/i), 10000);
  if (!modal) await esperarCarroCargado(screen).catch(() => false);
  return modal;
}

test.describe(`B2C-46 — Modal Están de vuelta (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 300000 });

  test(`TC-B2C46-APP-007 · Un invitado sin productos no disponibles no ve el modal Están de vuelta [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C46-APP-007';
    const sku = token(testData, 'SKU_VALID_001')!;

    // Precondición: carro de invitado solo con {SKU_VALID_001}, agregado desde la SRP.
    const tabs: TabBar = await arrancarInvitado(screen, device, bundleId!, p);
    await tolerante(() => tabs.tapBuscar());
    const buscar = await tolerante(() => new BuscarScreen(screen, p).waitUntilReady());
    const srp = await tolerante(() => buscar.buscar(sku));
    await tolerante(() => expect(srp.botonAgregar(sku), 'el SKU tiene "Agregar" (con stock)').toBeVisible({ timeout: 30000 }));
    await tolerante(() => srp.botonAgregar(sku).tap());
    await tolerante(() => expect(tabs.floatingPill, 'precondición: el carro tiene el SKU').toContainText('1 unidad', { timeout: 20000 }));
    await srp.capturarEvidencia(cp, 0, 'carro de invitado con el SKU disponible');

    // Paso 1–2: toca el carro y el sistema lo carga.
    await tolerante(() => tabs.tapFloatingPill());
    const carro = await tolerante(() => new CarroScreen(screen, p).waitUntilReady());
    await tolerante(() => expect(carro.item(sku), '{SKU_VALID_001} en el carro').toBeVisible({ timeout: 30000 }));
    await tolerante(() => expect(carro.cantidad(sku)).toContainText('1'));
    expect(await visibleEn(carro.modalEstanDeVuelta, 8000), 'sin modal "Están de vuelta"').toBe(false);
    await carro.capturarEvidencia(cp, 2, 'carro en su estado habitual, sin modal');
    await carro.capturarEvidencia(cp);
  });

  test(`LOG · TC-B2C46-APP-006/005 · Logueado sin restock no ve el modal Están de vuelta (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    test.setTimeout(1500000);
    const correo = token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
    const valido = token(testData, 'SKU_VALID_001')!;
    const noDisp = token(testData, 'SKU_NO_DISPONIBLE')!;
    const tienda = token(testData, 'TIENDA_SIN_STOCK')!;
    await asegurarApp(screen);
    await sesion(screen, p, 'TC-B2C46-APP-006', correo, SALUDO);
    for (let i = 0; i < 3 && !(await screen.getByTestId('tab-Home').waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)); i++) {
      await disp.volver(); await pausa(2000);
    }
    try {
      // 006 — carro solo con {SKU_VALID_001} (disponible).
      if (process.env.B46_SOLO !== '005') await verif('TC-B2C46-APP-006', async () => {
        await reabrirYVaciar(screen, device, bundleId!, p);
        await armarCarro(screen, p, [[valido, 1]]);
        await cap('TC-B2C46-APP-006', 'carro-solo-con-el-sku-disponible');
        const modal = await entrarAlCarro(screen, p);
        await cap('TC-B2C46-APP-006', modal ? 'modal-estan-de-vuelta' : 'carro-sin-modal');
        const n = await nodos(screen);
        const items = n.filter((x) => /^cart-item-/.test(x.id)).map((x) => x.id.replace(/^cart-item-/, ''));
        const nd = (await faltantes(screen)).length;
        return [!modal && items.includes(valido) && nd === 0,
          `Modal «Están de vuelta»: ${modal ? 'sí' : 'no'} (10 s); ítems del carro: ${[...new Set(items)].join(', ') || 'ninguno'}; no disponibles: ${nd}.`];
      });

      // 005 — retiro en {TIENDA_SIN_STOCK}; {SKU_NO_DISPONIBLE} agregado con stock y dejado sin stock (no recupera).
      await verif('TC-B2C46-APP-005', async () => {
        await reiniciarApp(screen, device, bundleId!);
        await conReintento(screen, device, bundleId!, () => retiroEn(screen, p, 'TC-B2C46-APP-005', correo, tienda));
        await armarConNoDisponibles(screen, device, bundleId!, p, tienda, RESPALDO, [[valido, 1]], [[noDisp, 1]]);
        await cap('TC-B2C46-APP-005', 'carro-con-el-sku-no-disponible');
        const modal = await entrarAlCarro(screen, p);
        await cap('TC-B2C46-APP-005', modal ? 'modal-estan-de-vuelta' : 'carro-sin-modal');
        const f = await faltantes(screen);
        const n = await nodos(screen);
        const seccion = n.some((x) => /^Productos no disponibles$/i.test(x.label));
        const conNoDisp = n.some((x) => x.id === `cart-item-${noDisp}`) || n.some((x) => /PRUEBA QA, NO COMPRAR/i.test(x.label));
        if (f.length) { await screen.swipe('up'); await pausa(1500); await cap('TC-B2C46-APP-005', 'seccion-de-no-disponibles'); }
        return [!modal && f.length >= 1,
          `Modal «Están de vuelta»: ${modal ? 'sí' : 'no'} (10 s); sección «Productos no disponibles»: ${seccion}; tarjetas con «Faltantes:»: ${f.length} (${f.map((x) => x.label).join(' | ')}); ítem ${noDisp} visible: ${conNoDisp}.`];
      });
    } finally {
      // Restaurar: stock previo, carro vacío y despacho a {DIRECCION_DESPACHO_001}.
      const hecho = await restaurarRespaldo(RESPALDO).catch((e) => [`ERROR ${String(e).slice(0, 120)}`]);
      fs.writeFileSync('.qa/run/b46-restaurado.txt', `${new Date().toISOString()} stock: ${hecho.join(', ') || '(nada)'}\n`);
      await reabrirYVaciar(screen, device, bundleId!, p).catch(() => undefined);
      await reiniciarApp(screen, device, bundleId!).catch(() => undefined);
      await conReintento(screen, device, bundleId!, () => despachoA(screen, p, 'TC-B2C46-APP-005', correo, token(testData, 'DIRECCION_DESPACHO_001')!)).catch((e) => fs.appendFileSync('.qa/run/b46-restaurado.txt', `despacho: ${String(e).slice(0, 200)}\n`));
    }
  });

  // 008 — restock parcial (2026-12-31, con OK del usuario): {COMPRADOR_RESTOCK_PARCIAL_USER} en retiro en
  // {TIENDA_RESTOCK}; {SKU_RESTOCK_PARCIAL} x {CANTIDAD_CARRO_RESTOCK_PARCIAL} en el carro; por OCAPI su
  // allocation en {INVENTORY_LIST_TIENDA_RESTOCK} pasa a 0 (no disponible) y luego a
  // {STOCK_REPUESTO_RESTOCK_PARCIAL}. Al terminar: stock previo, carro vacío y la entrega de la cuenta como estaba.
  test(`RESTOCK · TC-B2C46-APP-008 · Restock parcial: el modal lista solo la cantidad repuesta [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    test.setTimeout(1500000);
    const cp = 'TC-B2C46-APP-008';
    const correo = token(testData, 'COMPRADOR_RESTOCK_PARCIAL_USER')!.split('/')[0].trim();
    const sku = token(testData, 'SKU_RESTOCK_PARCIAL')!;
    const enCarro = Number(token(testData, 'CANTIDAD_CARRO_RESTOCK_PARCIAL'));
    const repuesto = Number(token(testData, 'STOCK_REPUESTO_RESTOCK_PARCIAL'));
    const tienda = token(testData, 'TIENDA_RESTOCK')!;
    const lista = token(testData, 'INVENTORY_LIST_TIENDA_RESTOCK')!;
    const R8 = '.qa/run/b46-008-stock-previo.json';
    await asegurarApp(screen);
    // /(?!)/ nunca coincide: fuerza cerrar la sesión que haya y entrar con la cuenta del caso.
    await sesion(screen, p, cp, correo, /(?!)/);
    for (let i = 0; i < 3 && !(await screen.getByTestId('tab-Home').waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)); i++) {
      await disp.volver(); await pausa(2000);
    }
    await reiniciarApp(screen, device, bundleId!);
    const original = await conReintento(screen, device, bundleId!, () => textoEntrega(screen));
    fs.writeFileSync('.qa/run/b46-008-entrega-original.txt', original);
    try {
      await verif(cp, async () => {
        if (!(enCarro > repuesto && repuesto > 0)) throw new Error(`PRECONDICION_NO_DISPONIBLE: la data no es un restock parcial (carro ${enCarro}, repuesto ${repuesto})`);
        await conReintento(screen, device, bundleId!, () => retiroEn(screen, p, cp, correo, tienda));
        await anotarPrevio(R8, lista, sku);
        await fijarStock(lista, sku, 50);
        await abrirMiCarro(screen, p).catch(() => undefined); await pausa(3000); await cerrarEstanDeVuelta(screen);
        await reabrirYVaciar(screen, device, bundleId!, p);
        await armarCarro(screen, p, [[sku, enCarro]]);
        await cap(cp, `carro-con-${enCarro}-unidades`);
        await fijarStock(lista, sku, 0);
        let nd = false;
        for (let i = 0; i < 18 && !nd; i++) {
          await abrirMiCarro(screen, p);
          await esperarCarroCargado(screen).catch(() => false);
          nd = (await faltantes(screen)).length >= 1;
          if (!nd) await pausa(8000);
        }
        if (!nd) throw new Error('PRECONDICION_NO_DISPONIBLE: con stock 0 el carro no muestra el ítem como no disponible');
        await cap(cp, 'sku-no-disponible-en-el-carro');
        await fijarStock(lista, sku, repuesto);
        // Paso 1–2: vuelve a entrar al carro hasta que la app detecte el restock.
        let modal = false;
        for (let i = 0; i < 12 && !modal; i++) { modal = await entrarAlCarro(screen, p); if (!modal) await pausa(8000); }
        await cap(cp, modal ? 'modal-estan-de-vuelta' : 'sin-modal-tras-el-restock');
        const t = (await nodos(screen)).map((x) => x.label.replace(/\s+/g, ' ').trim()).filter(Boolean);
        const iRep = new RegExp(`(^|\\D)${repuesto}\\s*(un|unidad|unidades)\\b`, 'i');
        const iCarro = new RegExp(`(^|\\D)${enCarro}\\s*(un|unidad|unidades)\\b`, 'i');
        const conRep = t.some((x) => iRep.test(x));
        const conCarro = t.some((x) => iCarro.test(x));
        const titulo = t.some((x) => /^Est[aá]n de vuelta$/i.test(x));
        const entendido = t.some((x) => /^Entendido$/i.test(x));
        if (modal) await cerrarEstanDeVuelta(screen);
        return [modal && titulo && conRep && !conCarro && entendido,
          `Modal «Están de vuelta»: ${modal}; textos: ${t.filter((x) => !/^(Android System|Google Play)/.test(x)).slice(0, 25).join(' | ')}; cantidad ${repuesto} con unidad: ${conRep}; muestra ${enCarro} unidades: ${conCarro}; «Entendido»: ${entendido}.`];
      });
    } finally {
      const hecho = await restaurarRespaldo(R8).catch((e) => [`ERROR ${String(e).slice(0, 120)}`]);
      fs.writeFileSync('.qa/run/b46-008-restaurado.txt', `${new Date().toISOString()} stock: ${hecho.join(', ') || '(nada)'} | entrega original: ${original}\n`);
      await reabrirYVaciar(screen, device, bundleId!, p).catch(() => undefined);
      await reiniciarApp(screen, device, bundleId!).catch(() => undefined);
      const dir = original.split(/,\s*Desde/i)[0].trim();
      if (dir && !/retiro/i.test(original) && /\d/.test(dir)) {
        await conReintento(screen, device, bundleId!, () => despachoA(screen, p, cp, correo, dir)).catch((e) => fs.appendFileSync('.qa/run/b46-008-restaurado.txt', `despacho: ${String(e).slice(0, 200)}\n`));
      } else fs.appendFileSync('.qa/run/b46-008-restaurado.txt', 'entrega original no es un despacho con dirección: revisar a mano\n');
    }
  });
});
