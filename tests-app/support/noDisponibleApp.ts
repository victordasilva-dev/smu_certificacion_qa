import { NavBar } from '../pages/NavBar';
import { MetodoEntregaModal } from '../pages/MetodoEntregaModal';
import { DetalleDireccionScreen } from '../pages/DetalleDireccionScreen';
import { tolerante } from './tolerante';
import { nodos, tiene, esperarCodigo, ingresarCodigo, type Nodo } from './sesionOtp';
import { abrirCarro } from './invitadoConCarro';
import { leerStock, fijarStock, restaurarStock, ocapiDisponible } from '../../tests/support/ocapiData';
import * as disp from './dispositivo';

/**
 * Ítem no disponible en el carro de la app (B2C-37/38): con la cuenta en retiro en {TIENDA_SIN_STOCK},
 * agregar {SKU_NO_DISPONIBLE} con stock y bajar la allocation a 0 por OCAPI. Cambiar de tienda con el
 * ítem en el carro lo quita (knowledge carro-no-disponibles), por eso el orden es: tienda → stock →
 * agregar → stock 0. Sale de B2C-37 (`conNoDisponible`), con OCAPI en lugar del pedido por archivo a BM.
 *
 * El registro de stock se restaura con `restaurarNoDisponible` (o, si el caso se corta,
 * `qa_ocapi.py restaurar --respaldo .qa/run/data-prueba/<fecha>/respaldo-ocapi.json`).
 */
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const BD = (m: string) => new Error(`PRECONDICION_NO_DISPONIBLE: ${m}`);

/** Lista de inventario de cada tienda de retiro usada como {TIENDA_SIN_STOCK}. */
export const LISTA_POR_TIENDA: Record<string, string> = { 'unimarc los leones': 'smu-inv-uni-333' };

export async function irAlHome(screen: any): Promise<void> {
  for (let i = 0; i < 4 && !(await screen.getByTestId('tab-Home').isVisible().catch(() => false)); i++) {
    const v = screen.getByRole('button', { name: 'Volver' });
    if (await v.isVisible().catch(() => false)) await tol(() => v.tap());
    else await disp.atras();
    await dormir(2000);
  }
  await tol(() => screen.getByTestId('tab-Home').tap());
  await dormir(2500);
}

export async function textoEntrega(screen: any): Promise<string> {
  await irAlHome(screen);
  return ((await screen.getByTestId('delivery-open').getText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
}

/** Tras confirmar un método nuevo: OTP si lo pide y «Sí, continuar» si avisa que productos podrían agotarse. */
async function confirmarCambio(screen: any, cp: string, correo: string, desde: Date): Promise<void> {
  for (let i = 0; i < 10; i++) {
    const n = await nodos(screen);
    if (tiene(n, /Autenticaci[óo]n requerida/)) {
      await ingresarCodigo(screen, await esperarCodigo(cp, correo, desde));
      await dormir(4000);
      continue;
    }
    const si = n.find((x) => x.type === 'Button' && /^S[ií], continuar$/i.test(x.label));
    if (si) {
      await tol(() => screen.getByRole('button', { name: si.label }).tap());
      await dormir(4000);
      continue;
    }
    if (n.some((x) => x.id === 'tab-Home')) return;
    await dormir(2500);
  }
}

/** Deja la cuenta en retiro en `tienda` (con sesión pide OTP). */
export async function retiroEn(screen: any, p: any, cp: string, correo: string, tienda: string): Promise<void> {
  const corta = tienda.replace(/^Unimarc\s+/i, '');
  if (new RegExp(escapar(corta), 'i').test(await textoEntrega(screen))) return;
  await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
  const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  await tol(() => modal.pestanaRetiro.tap());
  await dormir(2500);
  const desde = new Date(Date.now() - 30000);
  const campo = screen.getByPlaceholder('comuna o nombre', { exact: false });
  await tol(() => campo.tap());
  await tol(() => campo.fill(corta));
  let fila: Nodo | undefined;
  for (let i = 0; i < 10 && !fila; i++) {
    await dormir(2000);
    fila = (await nodos(screen)).find((x) => x.label.toLowerCase().startsWith(`${tienda.toLowerCase()}.`));
  }
  if (!fila) throw BD(`el buscador de tiendas no muestra ${tienda}`);
  // Con el teclado abierto, el primer toque solo lo cierra (Pixel 4, 2026-12-31): se toca hasta que la
  // fila quede seleccionada y «Confirmar tienda» se habilite. La fila se vuelve a leer por si se movió.
  for (let i = 0; i < 3; i++) {
    const f = (await nodos(screen)).find((x) => x.label.toLowerCase().startsWith(`${tienda.toLowerCase()}.`)) ?? fila;
    await disp.tocarFijo(Math.round(f.x + f.w / 2), Math.round(f.y + Math.min(40, f.h / 2)));
    await dormir(2000);
    if (await screen.getByRole('button', { name: 'Confirmar tienda' }).isEnabled().catch(() => false)) break;
  }
  await tol(() => screen.getByRole('button', { name: 'Confirmar tienda' }).tap());
  await dormir(3000);
  await confirmarCambio(screen, cp, correo, desde);
  const t = await textoEntrega(screen);
  if (!new RegExp(escapar(corta), 'i').test(t)) throw BD(`no se pudo activar el retiro en ${tienda} (NavBar: «${t}»)`);
}

/** Devuelve la cuenta a despacho a `direccion` (una dirección guardada de la cuenta). */
export async function despachoA(screen: any, p: any, cp: string, correo: string, direccion: string): Promise<void> {
  const numero = direccion.match(/\d+/)?.[0] ?? '';
  const t0 = await textoEntrega(screen);
  if (new RegExp(`(?<!\\d)${numero}(?!\\d)`).test(t0) && !/retiro/i.test(t0)) return;
  await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
  const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  await tol(() => modal.pestanaDespacho.tap()).catch(() => undefined);
  await dormir(2000);
  const desde = new Date(Date.now() - 30000);
  const guardada = screen.getByText(new RegExp(escapar(direccion.split(',')[0].trim()), 'i')).first();
  if (await guardada.isVisible().catch(() => false)) await tol(() => guardada.tap());
  else {
    const comuna = direccion.split(',').pop()!.trim();
    await modal.elegirSugerencia(direccion, new RegExp(`${numero}.*${escapar(comuna)}`, 'i'));
    await tol(() => new DetalleDireccionScreen(screen, p).waitUntilReady());
    await tol(() => new DetalleDireccionScreen(screen, p).botonConfirmar.tap());
  }
  await dormir(3000);
  await confirmarCambio(screen, cp, correo, desde);
}

export async function abrirMiCarro(screen: any, p: any) {
  await irAlHome(screen);
  return abrirCarro(screen, p);
}

export interface EstadoNoDisponible {
  lista: string;
  sku: string;
  previo: number | null;
}

/**
 * Con el carro ya armado (con stock), deja `sku` sin stock en la lista de `tienda` y espera a que el
 * carro lo muestre como no disponible. Devuelve lo necesario para restaurar.
 */
export async function dejarNoDisponible(screen: any, p: any, tienda: string, sku: string, previo: number | null): Promise<EstadoNoDisponible> {
  const lista = LISTA_POR_TIENDA[tienda.toLowerCase()];
  if (!lista) throw BD(`no hay lista de inventario conocida para ${tienda}`);
  await fijarStock(lista, sku, 0);
  for (let i = 0; i < 18; i++) {
    await abrirMiCarro(screen, p);
    await dormir(5000);
    if (tiene(await nodos(screen), /no disponible|Pronto disponible|Faltantes/i)) return { lista, sku, previo };
    await dormir(5000);
  }
  throw BD(`con stock 0 en ${lista} el carro no muestra ${sku} como no disponible (3 min)`);
}

/** Pone stock en la lista de `tienda` para poder agregar `sku`. Devuelve la allocation previa. */
export async function darStock(tienda: string, sku: string, cantidad = 50): Promise<number | null> {
  if (!ocapiDisponible()) throw BD('el .env no trae el API client de OCAPI (SFCC_*)');
  const lista = LISTA_POR_TIENDA[tienda.toLowerCase()];
  if (!lista) throw BD(`no hay lista de inventario conocida para ${tienda}`);
  const previo = await leerStock(lista, sku);
  await fijarStock(lista, sku, cantidad);
  return previo;
}

export async function restaurarNoDisponible(e: EstadoNoDisponible | { lista: string; sku: string; previo: number | null }): Promise<void> {
  await restaurarStock(e.lista, e.sku, e.previo);
}
