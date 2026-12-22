import type { Screen } from 'mobilewright';
import { TabBar } from '../pages/TabBar';
import { tolerante } from './tolerante';
import { visibleEn } from './entregaApp';
import { nodos, tiene, escribirTexto } from './sesionOtp';
import * as disp from './dispositivo';
import type { Plataforma } from '../../tests/support/rutasEvidencia';

/**
 * Carro de la app por testID (explorado en Android, build v1.0.1, 2026-12-18):
 * buscador `product-search`, `product-add-<SKU>` / `product-increment-<SKU>` en la SRP,
 * pill `cart-open` («Ver carro, N unidades»), filas `cart-item-<SKU>`, `cart-quantity-<SKU>` («15 un.»)
 * y `cart-checkout` («Continuar con la entrega»).
 */
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));
const precondicion = (cond: unknown, falta: string) => { if (!cond) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${falta}`); };

/** Vuelve a la Home con «atrás» y toca la pestaña Home. */
export async function irAHome(screen: Screen): Promise<void> {
  for (let i = 0; i < 6 && !(await screen.getByTestId('tab-Home').isVisible().catch(() => false)); i++) { await tol(() => disp.volver()); await pausa(1500); }
  await tol(() => screen.getByTestId('tab-Home').tap());
  await pausa(2500);
}

/**
 * Cierra con «Entendido» el modal «Están de vuelta» (B2C-35: productos que vuelven a estar disponibles
 * se agregan de nuevo al carro) si está abierto. Tapa el carro y el botón «Continuar con la entrega».
 */
export async function cerrarEstanDeVuelta(screen: Screen): Promise<boolean> {
  if (!tiene(await nodos(screen), /^Est[aá]n de vuelta$/)) return false;
  await tol(() => screen.getByText(/^Entendido$/).first().tap());
  await pausa(2500);
  return true;
}

/** Abre el carro (pill) y espera el botón «Continuar con la entrega». */
export async function abrirCarro(screen: Screen, p: Plataforma): Promise<void> {
  await tol(() => new TabBar(screen, p).tapFloatingPill());
  const checkout = screen.getByTestId('cart-checkout');
  for (let i = 0; i < 6 && !(await checkout.isVisible().catch(() => false)); i++) {
    await cerrarEstanDeVuelta(screen);
    await pausa(2500);
  }
  await tol(() => checkout.waitFor({ state: 'visible', timeout: 30000 }));
  await pausa(2500);
  await cerrarEstanDeVuelta(screen);
}

/** SKU y cantidad de cada fila del carro abierto. */
export async function filasDelCarro(screen: Screen): Promise<{ sku: string; cantidad: string }[]> {
  const n = await nodos(screen);
  return n.filter((x) => /^cart-item-/.test(x.id)).map((x) => {
    const sku = x.id.replace(/^cart-item-/, '');
    return { sku, cantidad: n.find((y) => y.id === `cart-quantity-${sku}`)?.label ?? '' };
  });
}

/** Vacía el carro (si hay pill) y vuelve a la Home. */
export async function vaciarCarro(screen: Screen, p: Plataforma): Promise<void> {
  await irAHome(screen);
  if (!(await visibleEn(new TabBar(screen, p).floatingPill, 8000))) return;
  await abrirCarro(screen, p);
  for (let i = 0; i < 60; i++) {
    const b = screen.getByRole('button', { name: /^(eliminar( |$)|quitar una unidad)/i }).first();
    if (!(await b.isVisible().catch(() => false))) { if (tiene(await nodos(screen), /carro est[aá] vac[ií]o/i) || i > 6) break; await pausa(2500); continue; }
    await tol(() => b.tap()).catch(() => {});
    await pausa(1500);
  }
  await irAHome(screen);
}

/** Busca el SKU, toca «Agregar» y suma unidades hasta `n` con el stepper de la SRP. Vuelve a la Home. */
export async function agregarUnidades(screen: Screen, p: Plataforma, sku: string, n: number): Promise<void> {
  const tabs = new TabBar(screen, p);
  await tol(() => tabs.tapBuscar());
  const campo = screen.getByTestId('product-search');
  await tol(() => campo.waitFor({ state: 'visible', timeout: 20000 }));
  await tol(() => campo.tap());
  await escribirTexto(campo, sku);
  await disp.tecla('enter');
  const agregar = screen.getByTestId(`product-add-${sku}`);
  precondicion(await visibleEn(agregar, 30000), `${sku} no tiene «Agregar» en la búsqueda de la app`);
  await tol(() => agregar.tap());
  const mas = screen.getByTestId(`product-increment-${sku}`);
  await tol(() => mas.waitFor({ state: 'visible', timeout: 20000 }));
  for (let u = 1; u < n; u++) { await tol(() => mas.tap()); await pausa(1200); }
  await pausa(2000);
  await irAHome(screen);
}
