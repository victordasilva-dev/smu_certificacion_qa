import type { Screen } from 'mobilewright';
import { expect } from './fixtures';
import { nodos, type Nodo } from './sesionOtp';
import * as disp from './dispositivo';
import { paso, pausa, textos, esperarCarroCargado, reabrirYVaciar, armarCarro, mas, tocar, esperarCantidad } from './carroEdicion';
import { TabBar } from '../pages/TabBar';
import { BuscarScreen } from '../pages/BuscarScreen';
import { tolerante } from './tolerante';
import { abrirMiCarro, darStock, LISTA_POR_TIENDA } from './noDisponibleApp';
import { cerrarEstanDeVuelta } from './carroApp';
import { fijarStock, leerStock, restaurarStock } from '../../tests/support/ocapiData';

/**
 * Ítems no disponibles del carro y modal «Productos similares» de la app (B2C-39 y B2C-40).
 * Sale de B2C-39.spec.ts (2026-12-30) para que las dos HU usen los mismos pasos.
 */

/** Guarda en `respaldo` el stock previo de `sku` en `lista` (una sola vez) para restaurarlo al final. */
export async function anotarPrevio(respaldo: string, lista: string, sku: string): Promise<void> {
  const fs = await import('fs');
  const r = fs.existsSync(respaldo) ? JSON.parse(fs.readFileSync(respaldo, 'utf-8')) : {};
  const k = `${lista}|${sku}`;
  if (!(k in r)) { r[k] = await leerStock(lista, sku); fs.writeFileSync(respaldo, JSON.stringify(r)); }
}

/** Devuelve el stock anotado en `respaldo` y borra el archivo. */
export async function restaurarRespaldo(respaldo: string): Promise<string[]> {
  const fs = await import('fs');
  if (!fs.existsSync(respaldo)) return [];
  const r = JSON.parse(fs.readFileSync(respaldo, 'utf-8')) as Record<string, number | null>;
  const hecho: string[] = [];
  for (const [k, previo] of Object.entries(r)) { const [lista, s] = k.split('|'); await restaurarStock(lista, s, previo); hecho.push(`${s}@${lista}=${previo}`); }
  fs.rmSync(respaldo, { force: true });
  return hecho;
}

/** Nodos de las tarjetas no disponibles (por «Faltantes:»), de arriba hacia abajo. */
export async function faltantes(screen: Screen): Promise<Nodo[]> {
  return (await nodos(screen)).filter((x) => /^Faltantes: /i.test(x.label)).sort((a, b) => a.y - b.y);
}

/**
 * Con la sesión (o el invitado) ya en retiro en `tienda`: vacía el carro, agrega `disponibles` y
 * `noDisp` con stock, y deja cada `noDisp` sin stock (OCAPI) hasta que el carro lo muestre como no
 * disponible. El stock previo queda en `respaldo`.
 */
/**
 * Busca `sku` y toca «Agregar» en su tarjeta del resultado (testID product-add-<sku>). En el emulador
 * el campo de búsqueda a veces pierde el último carácter: se reintenta hasta ver el botón del SKU.
 */
export async function agregarDesdeBusqueda(screen: Screen, p: any, sku: string): Promise<void> {
  const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
  const tabs = new TabBar(screen, p);
  for (let i = 0; i < 3; i++) {
    await tol(() => tabs.tapBuscar());
    const buscar = await tol(() => new BuscarScreen(screen, p).waitUntilReady());
    await tol(() => buscar.buscar(sku));
    const boton = screen.getByTestId(`product-add-${sku}`);
    if (!(await boton.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false))) continue;
    await tol(() => boton.tap());
    if (await tabs.floatingPill.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false)) return;
  }
  throw new Error(`no se pudo agregar ${sku} desde la búsqueda`);
}

export async function armarConNoDisponibles(screen: Screen, device: any, bundleId: string, p: any, tienda: string, respaldo: string, disponibles: [string, number][], noDisp: [string, number][], desdeBusqueda = false): Promise<void> {
  const lista = LISTA_POR_TIENDA[tienda.toLowerCase()];
  if (!lista) throw new Error(`PRECONDICION_NO_DISPONIBLE: no hay lista de inventario conocida para ${tienda}`);
  for (const [s] of noDisp) { await anotarPrevio(respaldo, lista, s); await paso(`stock 50 de ${s} (OCAPI)`, () => darStock(tienda, s, 50)); }
  await paso('cerrar «Están de vuelta»', async () => { await abrirMiCarro(screen, p).catch(() => undefined); await pausa(3000); await cerrarEstanDeVuelta(screen); });
  await paso('vaciar el carro', () => reabrirYVaciar(screen, device, bundleId, p));
  if (!desdeBusqueda) await armarCarro(screen, p, [...disponibles, ...noDisp]);
  else {
    const items = [...disponibles, ...noDisp];
    for (const [sku] of items) await paso(`agregar ${sku} desde la búsqueda`, () => agregarDesdeBusqueda(screen, p, sku));
    await paso('abrir el carro', () => abrirMiCarro(screen, p));
    await paso('esperar a que cargue el carro', () => esperarCarroCargado(screen));
    for (const [sku, n] of items) for (let i = 1; i < n; i++) {
      await paso(`tocar + de ${sku}`, () => tocar(screen, mas(screen, sku)));
      await paso(`esperar cantidad ${i + 1}`, async () => { await esperarCantidad(screen, sku, i + 1, 90000); });
    }
  }
  for (const [s] of noDisp) await paso(`stock 0 de ${s} (OCAPI)`, () => fijarStock(lista, s, 0));
  let ok = false;
  for (let i = 0; i < 18 && !ok; i++) {
    await abrirMiCarro(screen, p);
    await cerrarEstanDeVuelta(screen);
    await esperarCarroCargado(screen).catch(() => false);
    ok = (await faltantes(screen)).length >= noDisp.length;
    if (!ok) await pausa(8000);
  }
  if (!ok) throw new Error(`PRECONDICION_NO_DISPONIBLE: con stock 0 el carro no muestra ${noDisp.length} ítem(s) no disponible(s)`);
}

/** Lleva la tarjeta del no disponible `n` a la vista y devuelve sus nodos (Reemplazar, Eliminar, Faltantes). */
export async function noDisponible(screen: Screen, n = 0): Promise<{ faltan: Nodo; reemplazar?: Nodo; eliminar?: Nodo; todos: Nodo[] }> {
  for (let i = 0; i < 6 && (await faltantes(screen)).length <= n; i++) { await screen.swipe('up'); await pausa(1500); }
  const todos = await nodos(screen);
  const f = (await faltantes(screen))[n];
  if (!f) throw new Error('no se ve el ítem no disponible');
  const cerca = (re: RegExp) => todos.filter((x) => re.test(x.label) && Math.abs(x.y - f.y) < 260).sort((a, b) => Math.abs(a.y - f.y) - Math.abs(b.y - f.y))[0];
  return { faltan: f, reemplazar: cerca(/^Reemplazar$/i), eliminar: cerca(/^Eliminar$/i), todos };
}

/** Toca «Reemplazar» del no disponible y espera el modal «Productos similares». */
export async function abrirSimilares(screen: Screen, n = 0): Promise<void> {
  const nd = await noDisponible(screen, n);
  if (!nd.reemplazar) throw new Error('el ítem no disponible no muestra «Reemplazar»');
  await disp.tocarNodo(nd.reemplazar);
  await expect(screen.getByText(/^productos similares$/i).first(), 'se abre el modal «Productos similares»').toBeVisible({ timeout: 30000 });
  await pausa(2500);
}

/** Toca «Agregar» del primer similar del modal; devuelve su nombre (texto de la tarjeta). */
export async function agregarPrimerSimilar(screen: Screen): Promise<string> {
  const n = await nodos(screen);
  const b = n.filter((x) => x.type === 'Button' && /^agregar$/i.test(x.label)).sort((a, c) => a.y - c.y || a.x - c.x)[0];
  if (!b) throw new Error('el modal de similares no muestra ningún «Agregar»');
  const nombre = n.filter((x) => x.label.includes('|') && x.y < b.y && b.y - x.y < 500 && Math.abs(x.x - b.x) < 400).sort((a, c) => c.y - a.y)[0]?.label ?? '';
  await disp.tocarNodo(b);
  await pausa(3000);
  return nombre;
}

export const botonReemplazar = (screen: Screen) => screen.getByText(/^reemplazar productos?$/i).last();

/** Swipe sobre la tarjeta del no disponible y toque del botón rojo «Eliminar» (ancho > 150 px). */
export async function eliminarConSwipe(screen: Screen, n = 0): Promise<void> {
  const nd = await noDisponible(screen, n);
  await disp.deslizar(950, nd.faltan.y - 40, 250, nd.faltan.y - 40, 400);
  await pausa(1500);
  const b = (await nodos(screen)).filter((x) => /^eliminar$/i.test(x.label) && x.w > 150).sort((a, c) => Math.abs(a.y - nd.faltan.y) - Math.abs(c.y - nd.faltan.y))[0];
  if (!b) throw new Error('el swipe no revela el botón rojo «Eliminar»');
  await disp.tocarNodo(b);
}

/** Espera un toast «No pudimos…» o «¡Lo sentimos!…» y devuelve sus textos. */
export async function toastDeError(screen: Screen, ms = 60000): Promise<string[]> {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    const t = (await textos(screen)).map((x) => x.t).filter((x) => /No pudimos|Lo sentimos|CRT-\d+/i.test(x));
    if (t.length) return t;
    await pausa(1500);
  }
  return [];
}

/** Cierra el toast con la X más cercana a él (arriba hay otra X, la del aviso «¡Solo te faltan…!»). */
export async function cerrarToast(screen: Screen): Promise<void> {
  const ns = await nodos(screen);
  const tn = ns.find((x) => /No pudimos|Lo sentimos/i.test(x.label));
  const x = ns.filter((b) => b.type === 'Button' && /^(cerrar|close)/i.test(b.label)).sort((a, b) => Math.abs(a.y - (tn?.y ?? 0)) - Math.abs(b.y - (tn?.y ?? 0)))[0];
  if (!x) throw new Error('el toast no muestra la X de cierre');
  await disp.tocarNodo(x);
  await pausa(1500);
}
