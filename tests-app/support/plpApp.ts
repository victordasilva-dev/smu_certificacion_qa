import { execSync } from 'child_process';
import sharp from 'sharp';
import type { Screen } from 'mobilewright';
import type { Plataforma } from '../../tests/support/rutasEvidencia';
import { NavBar } from '../pages/NavBar';
import { MetodoEntregaModal } from '../pages/MetodoEntregaModal';
import { tolerante } from './tolerante';
import * as disp from './dispositivo';

/**
 * Soporte de los TC de PLP de la app (B2C-35). Verificado en Android, build v1.0.1, emulador Pixel 4
 * API 33 (2026-12-02).
 *
 * - La app abre una PLP por App Link: `https://<storefront>/category/<id>` (intent-filter con
 *   PREFIX /category/). Es la forma de "abrir la PLP de {URL}" que piden los TC sin depender de que
 *   la categoría esté en el menú (carnes_vacuno no está en el menú y la URL sí la abre).
 * - Tras el App Link el árbol de UI tarda unos segundos en reflejar la pantalla nueva: esperar el
 *   título antes de leerlo.
 * - La píldora seleccionada no se expone en el árbol (ni selected ni checked): se distingue por el
 *   borde y el texto negros, así que se mide en la captura.
 */
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Abre una URL del storefront en la app (App Link). */
export async function abrirUrl(url: string): Promise<void> {
  if (disp.esIos()) {
    execSync(`xcrun simctl openurl booted "${url}"`, { windowsHide: true, timeout: 20000 });
    return;
  }
  disp.adbShell(`am start -a android.intent.action.VIEW -d "${url}" -p ${disp.bundle()}`);
}

export interface Nodo { id: string; label: string; type: string; x: number; y: number; w: number; h: number; enabled: boolean }

/** Nodos visibles con nombre o identificador (sin la barra de estado del sistema). */
export async function nodosPlp(screen: Screen): Promise<Nodo[]> {
  const out: Nodo[] = [];
  const rec = (n: any) => {
    const id = String(n.identifier ?? n.resourceId ?? '');
    const label = String(n.label ?? n.text ?? '');
    const r = n.rect ?? n.bounds;
    if (r && !id.startsWith('com.android.systemui') && (label || id)) {
      out.push({ id, label, type: String(n.type ?? '').split('.').pop()!, x: r.x, y: r.y, w: r.width, h: r.height, enabled: n.enabled !== false });
    }
    for (const c of n.children ?? []) rec(c);
  };
  for (const n of (await tol(() => screen.viewTree())) as any[]) rec(n);
  return out;
}

/** Píldoras de la fila de subcategorías (los `viewgroup` con nombre entre el botón de filtros y la grilla). */
export async function pildoras(screen: Screen): Promise<Nodo[]> {
  const n = await nodosPlp(screen);
  const filtros = n.find((x) => x.label === 'Abrir filtros y ordenamiento');
  if (!filtros) return [];
  const yc = filtros.y + filtros.h / 2;
  const vistos = new Set<string>();
  return n
    .filter((x) => x.type === 'ViewGroup' && x.label && Math.abs(x.y + x.h / 2 - yc) < 40 && x.x > filtros.x + filtros.w && !/^tab-/.test(x.id))
    .sort((a, b) => a.x - b.x)
    .filter((x) => (vistos.has(x.label) ? false : (vistos.add(x.label), true)));
}

/** Cuántos píxeles casi negros tiene la píldora (borde + texto): la seleccionada tiene muchos más. */
async function oscuridad(png: Buffer, p: Nodo): Promise<number> {
  const meta = await sharp(png).metadata();
  const left = Math.max(0, Math.round(p.x));
  const width = Math.max(1, Math.min(Math.round(p.w), (meta.width ?? 1080) - left));
  const { data, info } = await sharp(png).extract({ left, top: Math.round(p.y), width, height: Math.round(p.h) }).raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) if (data[i] < 70 && data[i + 1] < 70 && data[i + 2] < 70) n++;
  return n / (info.width * info.height);
}

/** Nombre de la píldora seleccionada entre las visibles (la más oscura), o null si no hay píldoras. */
export async function pildoraSeleccionada(screen: Screen): Promise<{ nombre: string | null; detalle: string }> {
  disp.soloAndroid('lectura de la píldora seleccionada por píxeles', 'medido en el emulador Android');
  // La fila recorta en x≈1065: se miden también las píldoras cortadas por el borde derecho.
  const ps = (await pildoras(screen)).filter((p) => p.x >= 0 && p.x < 1000);
  if (!ps.length) return { nombre: null, detalle: 'sin píldoras' };
  const png = await disp.captura();
  const m = await Promise.all(ps.map(async (p) => ({ p, o: await oscuridad(png, p) })));
  m.sort((a, b) => b.o - a.o);
  return { nombre: m[0].p.label, detalle: m.map((x) => `${x.p.label}=${(x.o * 100).toFixed(1)}%`).join(', ') };
}

export interface Tarjeta { sku: string; label: string; x: number; y: number; w: number; h: number; agregar: boolean; sinStock: boolean; textos: string[] }

/** Las tarjetas de producto visibles, en orden de lectura. */
export async function tarjetas(screen: Screen): Promise<Tarjeta[]> {
  const out: Tarjeta[] = [];
  const textos = (n: any, acc: string[] = []): string[] => {
    const t = `${n.text ?? n.label ?? ''}`.trim();
    if (t) acc.push(t);
    for (const c of n.children ?? []) textos(c, acc);
    return acc;
  };
  const dentro = (n: any, pred: (x: any) => boolean): boolean => pred(n) || (n.children ?? []).some((c: any) => dentro(c, pred));
  const rec = (n: any) => {
    const id = String(n.identifier ?? n.resourceId ?? '');
    const m = /^product-(?!add-)([A-Z0-9][\w-]*)$/.exec(id); // SKU del catálogo (dígitos) o QA (QA-…)
    if (m) {
      const r = n.rect ?? n.bounds;
      const t = textos(n);
      out.push({
        sku: m[1], label: t.find((x) => /\$\d/.test(x)) ?? '', x: r?.x ?? 0, y: r?.y ?? 0, w: r?.width ?? 0, h: r?.height ?? 0,
        agregar: dentro(n, (x) => String(x.identifier ?? x.resourceId ?? '') === `product-add-${m[1]}`),
        sinStock: t.some((x) => /pronto disponible|ver similares|no disponible|agotado/i.test(x)), textos: t,
      });
      return;
    }
    for (const c of n.children ?? []) rec(c);
  };
  for (const n of (await tol(() => screen.viewTree())) as any[]) rec(n);
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Recorre la grilla hacia abajo y devuelve todas las tarjetas vistas (sku → tarjeta), en orden. */
export async function recorrerGrilla(screen: Screen, max = 60): Promise<Map<string, Tarjeta>> {
  const vistas = new Map<string, Tarjeta>();
  let quietas = 0;
  for (let i = 0; i < max && quietas < 3; i++) {
    const antes = vistas.size;
    for (const t of await tarjetas(screen)) {
      const previa = vistas.get(t.sku);
      // Una tarjeta cortada por el borde no trae su botón: se reemplaza por la lectura que muestra
      // «Agregar» o el aviso de sin stock (la tarjeta entera).
      // Sin stock, «Pronto disponible» queda arriba y «Ver similares» al pie: solo está entera si se ve el pie.
      const completa = (x: Tarjeta) => x.agregar || x.textos.some((s) => /ver similares/i.test(s));
      if (!previa || (!completa(previa) && (completa(t) || (!previa.label && t.label)))) vistas.set(t.sku, t);
    }
    quietas = vistas.size === antes ? quietas + 1 : 0;
    await disp.deslizarFijo(540, 1800, 540, 700, 350, { base: [1080, 2280] });
    await pausa(900);
  }
  return vistas;
}

/** Vuelve al inicio de la PLP. */
export async function alInicio(screen: Screen): Promise<void> {
  for (let i = 0; i < 25; i++) {
    if ((await nodosPlp(screen)).some((x) => x.label === 'Abrir filtros y ordenamiento' && x.y > 300)) return;
    await disp.deslizarFijo(540, 700, 540, 1900, 200, { base: [1080, 2280] });
    await pausa(400);
  }
}

/** Retiro en tienda como invitado, desde el selector de entrega del Home. */
export async function fijarRetiro(screen: Screen, p: Plataforma, tienda: string): Promise<void> {
  await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
  const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  await tol(() => modal.pestanaRetiro.tap());
  await modal.elegirTienda(tienda, tienda.replace(/^unimarc\s+/i, ''));
  await pausa(6000);
}

/**
 * ¿Hay una imagen (banner) en la franja entre el buscador y el título? El banner principal de la PLP
 * no tiene nodo en el árbol de Android (v1.0.1): se mide en la captura. Sin banner la franja es el
 * fondo gris claro liso; con banner, la mayoría de los píxeles tiene color o es oscura.
 */
export async function bannerSobreTitulo(yTitulo: number): Promise<{ hay: boolean; proporcion: number; caja: { x: number; y: number; w: number; h: number } | null }> {
  disp.soloAndroid('detección del banner de la PLP por píxeles', 'el banner no se expone en el árbol de Android');
  const top = 260;
  const alto = Math.max(0, Math.round(yTitulo - 30 - top));
  if (alto < 80) return { hay: false, proporcion: 0, caja: null };
  const png = await disp.captura();
  const { data, info } = await sharp(png).extract({ left: 66, top, width: 948, height: alto }).raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (Math.abs(r - g) + Math.abs(g - b) > 40 || (r + g + b) / 3 < 180) n++;
  }
  const proporcion = n / (info.width * info.height);
  return { hay: proporcion > 0.4, proporcion, caja: proporcion > 0.4 ? { x: 66, y: top, w: 948, h: alto } : null };
}

/**
 * URL de una categoría a partir de su NOMBRE (los tokens de algunas filas traen el nombre, no la
 * URL): recorre el árbol del storefront —N1 enlazadas desde el Home, y en cada página las hijas
 * que trae su SSR— hasta encontrarlo. Devuelve null si no existe.
 */
export async function urlDeCategoria(base: string, nombre: string): Promise<string | null> {
  const raiz = base.replace(/\/$/, '');
  const leer = async (ruta: string) => (await fetch(`${raiz}${ruta}${ruta.includes('?') ? '&' : '?'}qa=${Date.now()}`)).text();
  const norma = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const home = await leer('/');
  let nivel = [...new Set([...home.matchAll(/\/category\/([a-z0-9-]+)(?=["'?#])/g)].map((m) => m[1]))];
  const vistos = new Set<string>();
  for (let profundidad = 0; profundidad < 3 && nivel.length; profundidad++) {
    const siguiente: string[] = [];
    for (const id of nivel) {
      if (vistos.has(id)) continue;
      vistos.add(id);
      const html = await leer(`/category/${id}`);
      for (const m of html.matchAll(/"id":"([a-z0-9_-]+)","name":"([^"]+)"/g)) {
        if (!m[1].startsWith(`${id}_`)) continue;
        if (norma(m[2]) === norma(nombre)) return `${raiz}/category/${m[1]}`;
        if (!siguiente.includes(m[1])) siguiente.push(m[1]);
      }
    }
    nivel = siguiente;
  }
  return null;
}
