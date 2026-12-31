import type { Screen } from 'mobilewright';
import type { Plataforma } from '../../tests/support/rutasEvidencia';
import { TabBar } from '../pages/TabBar';
import { CarroScreen } from '../pages/CarroScreen';
import { tolerante } from './tolerante';
import { esperarTabBar, agregarDesdePdp, abrirCarro } from './invitadoConCarro';
import * as disp from './dispositivo';

/**
 * Edición del carro en la app (B2C-38/39): armar, vaciar, leer cantidades y subtotal, tocar controles
 * y esperar a que el carro termine de cargar o de recalcular. Salió de tests-app/B2C-38.spec.ts el
 * 2026-12-30 para reutilizarlo en B2C-39.
 */
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);

/** Antepone el nombre de la etapa al error, para saber dónde se rompió. */
export async function paso<T>(nombre: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e: any) {
    throw new Error(`[${nombre}] ${String(e?.message ?? e).split('\n')[0]}`);
  }
}

export const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));

export async function textos(screen: Screen): Promise<{ t: string; id: string }[]> {
  const out: { t: string; id: string }[] = [];
  const walk = (n: any) => {
    const t = (n.label ?? n.text ?? n.value ?? '').toString().trim();
    const id = (n.identifier ?? n.resourceId ?? '').toString();
    if (t || id) out.push({ t, id });
    for (const c of n.children ?? []) walk(c);
  };
  for (const n of await tol(() => screen.viewTree())) walk(n);
  return out;
}

/** "1 un." → 1 · "0,5 kg" → 0.5 · null si el ítem no está. */
export async function cantidad(screen: Screen, sku: string): Promise<number | null> {
  const t = (await textos(screen)).find((x) => x.id === `cart-quantity-${sku}`);
  if (!t) return null;
  const m = /([\d.,]+)/.exec(t.t);
  return m ? Number(m[1].replace(',', '.')) : null;
}

/** El monto que sigue a "Subtotal". */
export async function subtotal(screen: Screen): Promise<number> {
  const t = await textos(screen);
  const i = t.findIndex((x) => /^subtotal$/i.test(x.t));
  return Number((t[i + 1]?.t ?? '').replace(/[^\d]/g, ''));
}

export function item(screen: Screen, sku: string) {
  return screen.getByTestId(`cart-item-${sku}`);
}
export const mas = (screen: Screen, sku: string) => item(screen, sku).getByRole('button', { name: /^agregar una unidad/i });
export const menos = (screen: Screen, sku: string) => item(screen, sku).getByRole('button', { name: /^(quitar una unidad|eliminar)/i });
export const tacho = (screen: Screen, sku: string) => item(screen, sku).getByRole('button', { name: /^eliminar/i });

/** Los botones del ítem se dibujan unos segundos después que el ítem: se espera a verlos antes de tocar. */
export async function tocar(screen: Screen, l: { waitFor(o: { state: 'visible'; timeout: number }): Promise<unknown>; tap(): Promise<unknown> }): Promise<void> {
  // El carro se vuelve a dibujar tras cargar (el CTA muestra puntos de carga): el toque puede perder su
  // objetivo, así que se reintenta mientras el error sea de "no encuentro el elemento".
  for (let i = 0; ; i++) {
    try {
      await tol(() => l.waitFor({ state: 'visible', timeout: 40000 }));
      await esperarCarroQuieto(screen);
      await tol(() => l.tap());
      return;
    } catch (e) {
      if (i >= 5 || !/no matching element|timed out/i.test(String(e))) throw e;
      await pausa(3000);
    }
  }
}

export async function esperarCantidad(screen: Screen, sku: string, valor: number | null, ms = 90000): Promise<number | null> {
  const fin = Date.now() + ms;
  let v: number | null = await cantidad(screen, sku);
  while (Date.now() < fin && v !== valor) {
    await pausa(1500);
    v = await cantidad(screen, sku);
  }
  await esperarCarroQuieto(screen);
  return v;
}

/**
 * Mientras el carro recalcula, el botón "Continuar" (`cart-checkout`) queda en `busy` y la app ignora los
 * toques: se espera a que deje de estarlo antes de interactuar.
 */
export async function esperarCarroQuieto(screen: Screen, ms = 20000): Promise<void> {
  const ini = Date.now();
  const fin = ini + ms;
  while (Date.now() < fin) {
    const c = (await textos(screen)).find((x) => x.id === 'cart-checkout');
    // Bajo el mínimo de compra el CTA queda deshabilitado («Mínimo de compra $20.000»), no ocupado (2026-12-30).
    if (!c || !/busy/i.test(c.t) || /m[íi]nimo de compra/i.test(c.t)) { if (Date.now() - ini > 3000) console.log(`CARRO_OCUPADO ${((Date.now() - ini) / 1000).toFixed(1)} s`); return; }
    await pausa(1500);
  }
  console.log(`CARRO_OCUPADO >${(ms / 1000).toFixed(0)} s (no terminó)`);
}

/** El carro muestra un esqueleto gris mientras carga: espera a ver un ítem o el estado vacío. */
export async function esperarCarroCargado(screen: Screen, ms = 90000): Promise<boolean> {
  const ini = Date.now();
  const fin = ini + ms;
  while (Date.now() < fin) {
    const t = await textos(screen);
    if (t.some((x) => /^cart-item-/.test(x.id) || /^(reemplazar|faltantes: )/i.test(x.t))) { console.log(`CARRO_CARGADO ${((Date.now() - ini) / 1000).toFixed(1)} s`); await esperarCarroQuieto(screen); return true; }
    if (t.some((x) => /tu carro est[áa] vac[íi]o/i.test(x.t))) return false;
    await pausa(2000);
  }
  throw new Error('el carro no terminó de cargar en 90 s');
}

/** App abierta con los datos que ya tiene (dirección fijada), sin ítems en el carro. */
export async function reabrirYVaciar(screen: Screen, device: any, bundleId: string, p: Plataforma): Promise<void> {
  await device.terminateApp(bundleId);
  await device.launchApp(bundleId);
  const tabs = new TabBar(screen, p);
  await esperarTabBar(tabs);
  await pausa(3000);
  // El botón flotante del carro tarda en aparecer tras abrir la app: sin esperarlo se daría por vacío un carro que no lo está.
  await tol(() => tabs.floatingPill.waitFor({ state: 'visible', timeout: 20000 })).catch(() => {});
  if (!(await tol(() => tabs.floatingPill.isVisible({ timeout: 2000 })))) return;
  await abrirCarro(screen, p);
  if (!(await esperarCarroCargado(screen))) { await tol(() => disp.volver()); return; }
  // Con 1 unidad el control es "Eliminar <nombre>"; con más, "Quitar una unidad de <nombre>".
  // Tras cada toque la lista vuelve a mostrar el esqueleto: el carro solo se da por vacío cuando aparece
  // "¡Tu carro está vacío!", nunca porque no se vea ningún botón.
  for (let i = 0; i < 40; i++) {
    if (!(await esperarCarroCargado(screen))) break;
    const b = screen.getByRole('button', { name: /^(eliminar( |$)|quitar una unidad)/i }).first();
    try {
      await tol(() => b.tap());
    } catch (e) {
      if (!/no matching element|timed out/i.test(String(e))) throw e;
    }
    await pausa(2000);
  }
  await tol(() => disp.volver());
  await pausa(1500);
}

/** Deja el carro con [SKU, cantidad en unidades de "+"] y lo deja abierto. */
export async function armarCarro(screen: Screen, p: Plataforma, items: [string, number][]): Promise<CarroScreen> {
  for (const [sku] of items) await paso(`agregar ${sku} desde la PDP`, () => agregarDesdePdp(screen, p, sku));
  const carro = await paso('abrir el carro', () => abrirCarro(screen, p));
  await paso('esperar a que cargue el carro', () => esperarCarroCargado(screen));
  for (const [sku, n] of items) {
    for (let i = 1; i < n; i++) {
      await paso(`tocar + de ${sku}`, () => tocar(screen, mas(screen, sku)));
      await paso(`esperar cantidad ${i + 1}`, async () => { await esperarCantidad(screen, sku, i + 1, 90000); });
    }
  }
  return carro;
}
