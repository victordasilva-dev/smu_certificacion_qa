import * as fs from 'fs';
import * as path from 'path';
import { test } from '@playwright/test';

/**
 * Código OTP de un inicio de sesión, leído del correo por el agente.
 *
 * El spec corre en Node y no tiene acceso al buzón; quien sí lo tiene es el agente que conduce la
 * corrida, por el MCP de Gmail. Este módulo es el punto de encuentro entre los dos, por archivos:
 *
 *   1. El spec, **justo antes** de pedir el código en la UI, llama a `marcaOtp()` para fijar desde
 *      cuándo vale un correo. Un correo anterior es el OTP de otro intento, ya vencido.
 *   2. Tras pedirlo, llama a `esperarOtp(correo, desde)`. Eso deja el pedido en
 *      `.qa/otp/pedidos/<id>.json` y espera la respuesta en `.qa/otp/codigos/<id>.txt`.
 *   3. El agente ve el pedido, busca en Gmail el correo dirigido a `correo` recibido después de
 *      `desde`, extrae el código y lo escribe en el `.txt`. El spec lo lee, borra los dos archivos
 *      y sigue.
 *
 * Si el código no llega a tiempo, el caso falla con un error que empieza por `OTP_NO_RECIBIDO`:
 * es un impedimento de ambiente (buzón inaccesible, correo demorado), no un defecto del producto,
 * salvo que el TC trate justamente del envío del OTP.
 *
 * En una corrida manual, sin agente, el pedido se anuncia en la terminal con el correo y el comando
 * para responder (`echo <código> > .qa/otp/codigos/<id>.txt`): la persona busca el código en su
 * buzón y lo escribe ahí. Conviene `--workers=1`, para responder un pedido por vez.
 *
 * `OTP_CODE` en el entorno salta todo esto, pero solo sirve si el código ya se conoce antes de que
 * el caso lo pida (p. ej. un código vigente que el sitio no reenvía): el login envía uno nuevo cada vez.
 */

const RAIZ = path.resolve(process.cwd(), '.qa', 'otp');
const PEDIDOS = path.join(RAIZ, 'pedidos');
const CODIGOS = path.join(RAIZ, 'codigos');

/** Espera por defecto: el agente tiene que ver el pedido, buscar en Gmail y escribir el código. */
const ESPERA_MS = Number(process.env.OTP_TIMEOUT_MS) || 180_000;

/** Instante desde el que vale un correo. Se toma un margen hacia atrás por desfase de relojes. */
export function marcaOtp(): Date {
  return new Date(Date.now() - 30_000);
}

export interface OpcionesOtp {
  /** Cuánto esperar el código, en ms. Por defecto `OTP_TIMEOUT_MS` o 3 min. */
  timeout?: number;
  /** Largo esperado del código (ej. 6). Solo informa al agente qué buscar. */
  digitos?: number;
}

/**
 * Pide al agente el OTP enviado a `correo` después de `desde` y espera a que lo deje.
 *
 * Amplía el timeout del caso en lo que dure la espera, para que la espera del correo no se coma
 * el tiempo de los pasos que vienen después.
 */
export async function esperarOtp(correo: string, desde: Date, opciones: OpcionesOtp = {}): Promise<string> {
  const manual = process.env.OTP_CODE?.trim();
  if (manual) return manual;

  const timeout = opciones.timeout ?? ESPERA_MS;
  const info = test.info();
  if (process.env.QA_EN_CI === '1' && process.env.QA_CI_OTP !== 'true') {
    // Red de seguridad del pipeline: un caso que llega aquí sin `@otp` (lo pide solo a veces, o
    // nadie lo etiquetó) no se queda 3 min esperando un código que nadie va a responder.
    test.skip(true, 'Pide un OTP por correo y en CI nadie lo responde (etiquétalo con @otp).');
  }
  if (!info.tags.includes('@otp')) {
    console.warn(`[otp] ${info.title} pide OTP y no lleva { tag: '@otp' }.`);
  }
  info.setTimeout(info.timeout + timeout);

  const cpId = info.title.split(' ')[0];
  const id = `${cpId}-${info.project.name}-r${info.retry}-${Date.now()}`.replace(/[^\w.-]+/g, '_');
  const pedido = path.join(PEDIDOS, `${id}.json`);
  const respuesta = path.join(CODIGOS, `${id}.txt`);

  await fs.promises.mkdir(PEDIDOS, { recursive: true });
  await fs.promises.mkdir(CODIGOS, { recursive: true });
  await fs.promises.writeFile(
    pedido,
    JSON.stringify(
      {
        id,
        cp_id: cpId,
        correo,
        desde: desde.toISOString(),
        // Gmail filtra `after:` por segundos epoch.
        desde_epoch: Math.floor(desde.getTime() / 1000),
        digitos: opciones.digitos ?? null,
        respuesta: path.relative(process.cwd(), respuesta).split(path.sep).join('/'),
      },
      null,
      2,
    ),
    'utf-8',
  );

  // Corrida manual (sin agente): la persona que corre la suite ve el pedido en la terminal, busca el
  // código en el correo y lo deja en el archivo de respuesta. El agente lo resuelve igual, por archivos.
  const rel = path.relative(process.cwd(), respuesta).split(path.sep).join('/');
  console.log(
    [
      '',
      `┌─ OTP pedido · ${cpId} (${info.project.name})`,
      `│  Correo: ${correo}  ·  enviado después de las ${desde.toLocaleTimeString()}`,
      `│  Escribe el código de ${opciones.digitos ?? 6} dígitos en ${rel}, por ejemplo:`,
      `│    echo 123456 > "${rel}"`,
      `└─ Esperando hasta ${Math.round(timeout / 60_000)} min (OTP_TIMEOUT_MS para cambiarlo).`,
      '',
    ].join('\n'),
  );

  const limite = Date.now() + timeout;
  try {
    while (Date.now() < limite) {
      const codigo = await fs.promises.readFile(respuesta, 'utf-8').catch(() => '');
      const limpio = codigo.trim();
      if (/^\d{6}$/.test(limpio)) return limpio;
      if (limpio) throw new Error(`OTP_RESPUESTA_INVALIDA: la respuesta del pedido ${id} no tiene 6 dígitos`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  } finally {
    await fs.promises.rm(pedido, { force: true });
    await fs.promises.rm(respuesta, { force: true });
  }
  throw new Error(
    `OTP_NO_RECIBIDO: no llegó el código para ${correo} en ${Math.round(timeout / 1000)} s ` +
      `(pedido ${id}). Nadie respondió el pedido en .qa/otp/pedidos/.`,
  );
}
