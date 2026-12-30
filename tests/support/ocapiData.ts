import * as fs from 'fs';
import * as path from 'path';
import { loadDotEnv } from './dotenv';

/**
 * Data de prueba por OCAPI Data API desde un spec, sin pasar por Business Manager.
 *
 * Para los casos que necesitan cambiar la data A MITAD del caso —el ejemplo de siempre: agregar un
 * producto al carro con stock y después dejarlo sin stock para que aparezca como no disponible—.
 * Antes eso era un pedido por archivo (`pasoBM`) que el agente atendía en la pantalla de BM, con
 * Authenticator y varios minutos por cambio; con el API client son segundos.
 *
 * - Credenciales: las SFCC_* del `.env` (SFCC_SERVER, SFCC_CLIENT_ID, SFCC_CLIENT_SECRET). En el CI
 *   del cliente no están: `ocapiDisponible()` da false y el caso decide (saltarse con su tag `@bm`, o
 *   caer al pedido por archivo). Nunca se imprimen ni el secret ni el token.
 * - Cada escritura anota el valor previo en `.qa/run/data-prueba/<fecha>/respaldo-ocapi.json`, con
 *   el mismo formato que `qa_ocapi.py`, así `qa_ocapi.py restaurar --respaldo <ese archivo>` deshace
 *   lo que haya cambiado el spec si el caso se corta antes de restaurar.
 * - Se niega a escribir en un host que parezca producción.
 * - Tras cambiar stock o precios que se miran en el storefront o en la app, sigue haciendo falta
 *   invalidar la caché de página de BM y la CDN de MRT (el agente lo hace; ver SKILL.md).
 */
loadDotEnv();

const PROD = /(^|[.-])(production|prod|prd)([.-]|$)/i;
let token: { valor: string; vence: number } | undefined;

const host = () => (process.env.SFCC_SERVER ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '');
const base = () => `https://${host()}/s/-/dw/data/${process.env.SFCC_OCAPI_VERSION ?? 'v25_6'}`;

/** true si el `.env` trae el API client (no dice si tiene permisos: eso lo dice `qa_ocapi.py check`). */
export function ocapiDisponible(): boolean {
  return Boolean(host() && process.env.SFCC_CLIENT_ID && process.env.SFCC_CLIENT_SECRET);
}

async function bearer(): Promise<string> {
  if (token && token.vence > Date.now() + 60_000) return token.valor;
  const basic = Buffer.from(`${process.env.SFCC_CLIENT_ID}:${process.env.SFCC_CLIENT_SECRET}`).toString('base64');
  const r = await fetch('https://account.demandware.com/dwsso/oauth2/access_token', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) throw new Error(`OCAPI: Account Manager no entregó token (HTTP ${r.status})`);
  const j = (await r.json()) as { access_token: string; expires_in: number };
  token = { valor: j.access_token, vence: Date.now() + j.expires_in * 1000 };
  return token.valor;
}

async function pedir(metodo: string, ruta: string, cuerpo?: unknown): Promise<{ status: number; json: any }> {
  const r = await fetch(base() + ruta, {
    method: metodo,
    headers: { Authorization: `Bearer ${await bearer()}`, 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const t = await r.text();
  let json: any = {};
  try { json = t ? JSON.parse(t) : {}; } catch { json = { fault: { message: t.slice(0, 200) } }; }
  return { status: r.status, json };
}

function exigirEscritura(): void {
  if (!ocapiDisponible()) throw new Error('OCAPI: faltan SFCC_SERVER / SFCC_CLIENT_ID / SFCC_CLIENT_SECRET en el .env');
  if (PROD.test(host())) throw new Error(`OCAPI: ${host()} parece producción; en PROD la data no se cambia`);
}

/** Respaldo compartido con qa_ocapi.py: se escribe ANTES de cada cambio. */
function respaldar(cambio: Record<string, unknown>): void {
  const dia = new Date().toISOString().slice(0, 10);
  const archivo = path.join('.qa', 'run', 'data-prueba', dia, 'respaldo-ocapi.json');
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const r = fs.existsSync(archivo) ? JSON.parse(fs.readFileSync(archivo, 'utf-8')) : { instancia: host(), cambios: [] };
  r.cambios.push({ ...cambio, en: new Date().toISOString() });
  fs.writeFileSync(archivo, JSON.stringify(r, null, 1));
}

const q = encodeURIComponent;
const motivo = (s: number, j: any) => `HTTP ${s} ${j?.fault?.type ?? ''}: ${j?.fault?.message ?? ''}`.trim();

/** Allocation actual de `sku` en `lista`, o `null` si no tiene registro. */
export async function leerStock(lista: string, sku: string): Promise<number | null> {
  const { status, json } = await pedir('GET', `/inventory_lists/${q(lista)}/product_inventory_records/${q(sku)}`);
  if (status === 404) return null;
  if (status !== 200) throw new Error(`OCAPI: no se pudo leer ${sku} en ${lista}: ${motivo(status, json)}`);
  return json.allocation?.amount ?? 0;
}

/**
 * Fija la allocation de `sku` en `lista` (lo crea si no tenía registro). Devuelve el valor previo
 * (`null` = no había registro) para que el caso lo restaure con `restaurarStock`.
 */
export async function fijarStock(lista: string, sku: string, amount: number): Promise<number | null> {
  exigirEscritura();
  const previo = await leerStock(lista, sku);
  respaldar({ tipo: 'stock', lista, sku, existia: previo !== null, previo, nuevo: amount });
  const ruta = `/inventory_lists/${q(lista)}/product_inventory_records/${q(sku)}`;
  const { status, json } = await pedir(previo === null ? 'PUT' : 'PATCH', ruta, { allocation: { amount } });
  if (status !== 200 && status !== 201) throw new Error(`OCAPI: no se pudo fijar el stock de ${sku} en ${lista}: ${motivo(status, json)}`);
  return previo;
}

/** Deja el registro como estaba: vuelve a la allocation previa, o lo borra si no existía. */
export async function restaurarStock(lista: string, sku: string, previo: number | null): Promise<void> {
  exigirEscritura();
  const ruta = `/inventory_lists/${q(lista)}/product_inventory_records/${q(sku)}`;
  const { status, json } = previo === null ? await pedir('DELETE', ruta) : await pedir('PATCH', ruta, { allocation: { amount: previo } });
  if (![200, 204, 404].includes(status)) throw new Error(`OCAPI: no se pudo restaurar ${sku} en ${lista}: ${motivo(status, json)}`);
}

/**
 * Fija atributos propios (`c_*`) de un producto. Devuelve sus valores previos, que se pasan tal cual a
 * `fijarAtributos` para restaurar (un `null` borra el valor).
 */
export async function fijarAtributos(sku: string, attrs: Record<string, unknown>): Promise<Record<string, unknown>> {
  exigirEscritura();
  const claves = Object.keys(attrs);
  if (!claves.every((k) => k.startsWith('c_'))) throw new Error('OCAPI: solo se cambian atributos propios (c_*)');
  const leido = await pedir('GET', `/products/${q(sku)}?select=(id,${claves.join(',')})`);
  if (leido.status !== 200) throw new Error(`OCAPI: no se pudo leer ${sku}: ${motivo(leido.status, leido.json)}`);
  const previo = Object.fromEntries(claves.map((k) => [k, leido.json[k] ?? null]));
  respaldar({ tipo: 'producto', sku, previo, nuevo: attrs });
  const { status, json } = await pedir('PATCH', `/products/${q(sku)}`, attrs);
  if (status !== 200) throw new Error(`OCAPI: no se pudo cambiar ${sku}: ${motivo(status, json)}`);
  return previo;
}
