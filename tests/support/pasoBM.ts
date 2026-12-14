import * as fs from 'fs';
import * as path from 'path';
import { test } from '@playwright/test';

/**
 * Paso de Business Manager dentro de un spec de storefront (B2C-46: bajar y reponer stock).
 *
 * BM pide aprobar cada ingreso en Salesforce Authenticator y la instancia DEV no tiene API client,
 * así que el spec no puede cambiar el inventario por su cuenta. Igual que con el OTP (support/otp.ts),
 * el intercambio es por archivos: el spec deja `.qa/bm/pedidos/<id>.json` con el SKU y la acción, el
 * agente la hace en BM (con su captura de evidencia) y responde `.qa/bm/hechos/<id>.txt` con la fila
 * del registro tal como quedó. El spec la lee, la anota en el caso y sigue.
 *
 * En CI (`QA_EN_CI=1`) nadie atiende el pedido: el caso se salta. Llevan `@bm`.
 */

export interface PedidoBM {
  /** Lista de inventario, p. ej. smu-inv-uni-333. */
  lista: string;
  sku: string;
  /** "N" fija la allocation, "crear:N" crea el registro, "borrar" lo elimina. */
  accion: string;
  /** Ruta (relativa al proyecto) donde dejar la captura de BM, si el paso es evidencia del caso. */
  captura?: string;
}

const RAIZ = path.resolve('.qa/bm');
const TIMEOUT = Number(process.env.QA_BM_TIMEOUT_MS ?? 15 * 60_000);

export async function pasoBM(pedido: PedidoBM): Promise<string> {
  if (process.env.QA_EN_CI === '1') test.skip(true, 'Cambia el inventario en Business Manager: en CI nadie atiende el pedido (@bm).');
  const id = `${Date.now()}-${pedido.sku.replace(/[^\w.-]+/g, '_')}`;
  const pedidos = path.join(RAIZ, 'pedidos');
  const hechos = path.join(RAIZ, 'hechos');
  fs.mkdirSync(pedidos, { recursive: true });
  fs.mkdirSync(hechos, { recursive: true });
  const respuesta = path.join(hechos, `${id}.txt`);
  fs.writeFileSync(path.join(pedidos, `${id}.json`), JSON.stringify({ ...pedido, respuesta }, null, 2));
  test.info().setTimeout(test.info().timeout + TIMEOUT);
  const limite = Date.now() + TIMEOUT;
  while (!fs.existsSync(respuesta)) {
    if (Date.now() > limite) throw new Error(`BM_NO_ATENDIDO: nadie hizo «${pedido.accion}» de ${pedido.sku} en ${pedido.lista} en ${TIMEOUT / 1000} s`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  await new Promise((r) => setTimeout(r, 300));
  const fila = fs.readFileSync(respuesta, 'utf-8').trim();
  fs.rmSync(respuesta, { force: true });
  fs.rmSync(path.join(pedidos, `${id}.json`), { force: true });
  if (/^ERROR/i.test(fila)) throw new Error(`BM_FALLO: ${fila}`);
  test.info().annotations.push({ type: `BM ${pedido.lista}`, description: `${pedido.accion} → ${fila}` });
  return fila;
}
