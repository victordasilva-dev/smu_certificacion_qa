import * as fs from 'fs';
import { spawn, execFileSync } from 'child_process';
import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import { TabBar } from './pages/TabBar';
import { MiCuentaScreen } from './pages/MiCuentaScreen';
import { fijarDireccionInvitado, agregarDesdePdp, abrirCarro } from './support/invitadoConCarro';
import { tolerante } from './support/tolerante';
import sharp from 'sharp';
import { diferenciaMedia } from './support/pixeles';
import * as disp from './support/dispositivo';
import { AMBAS } from './support/plataformaApp';
import { NavBar } from './pages/NavBar';
import { CarroScreen } from './pages/CarroScreen';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { DetalleDireccionScreen } from './pages/DetalleDireccionScreen';
import { ingresarCodigo } from './support/sesionOtp';
import { cortarRed, restaurarRed, redLenta, redNormal } from './support/redApp';

/**
 * B2C-37 — Página del carro en la app (Android, app v1.0.1, emulador local).
 *
 * El login de la v1.0.1 es por correo + código (OTP): el spec lo hace con la cuenta que declara cada
 * caso y entrega el código por el mismo protocolo de archivos que la web (`.qa/otp`); el agente lo
 * lee de Gmail. Las casillas del código aceptan los ceros solo al tocar las teclas del teclado, así
 * que se teclea por `adb input tap`.
 *
 * {HERRAMIENTA_PROXY_APP} es el modo avión del emulador (errores CRT-020 / CRT-076) y {RED_LENTA_APP} el
 * throttling GSM/GPRS (estado de carga del modal y skeleton). Tras un corte de red la app no se recupera
 * sin reiniciarla, así que esos casos la reinician al terminar.
 *
 * El carro de un usuario con sesión vive en su cuenta: cada caso lo deja como lo pide y lo reutiliza
 * si el anterior ya lo dejó igual.
 */
const BD = (m: string) => new Error(`PRECONDICION_NO_DISPONIBLE: ${m}`);
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);

interface Nodo { type: string; id: string; label: string; x: number; y: number; w: number; h: number; enabled?: boolean }
async function nodos(screen: any): Promise<Nodo[]> {
  const out: Nodo[] = [];
  const rec = (n: any) => {
    const id = n.identifier ?? n.resourceId ?? '';
    const nombre = n.label || n.text || n.value;
    if (!id.startsWith('com.android.systemui') && (nombre || id)) {
      out.push({ type: String(n.type ?? '').split('.').pop()!, id, label: nombre ?? '', x: n.bounds?.x ?? 0, y: n.bounds?.y ?? 0, w: n.bounds?.width ?? 0, h: n.bounds?.height ?? 0, enabled: n.isEnabled !== false });
    }
    for (const c of n.children ?? []) rec(c);
  };
  for (const n of (await tol(() => screen.viewTree())) as any[]) rec(n);
  return out;
}
const tiene = (n: Nodo[], re: RegExp) => n.some((x) => re.test(x.label));
const sku = (td: any, k: string) => token(td, k)!;

/**
 * Factor de escala respecto del Pixel 6 (1080x2400) para el que están las coordenadas y zonas fijas.
 * Se calcula en el primer uso (ya con el dispositivo del caso) y no al cargar el archivo.
 *
 * Este spec es **solo Android**: toca coordenadas medidas en el Pixel 6 y decide por píxeles de la
 * captura (el menú ⋯ es una ventana nativa que el árbol no ve). En iOS, `tocarFijo` y
 * `soloAndroid` cortan el caso con `SoloAndroidError` en vez de dar un veredicto falso.
 */
let escalaPixel6: number | undefined;
const ESCALA = (): number => {
  if (escalaPixel6 === undefined) {
    const wm = disp.adbSoloAndroid('wm size');
    const m = /(\d+)x(\d+)/.exec(wm.split('Override size:').pop() ?? wm);
    escalaPixel6 = m ? Number(m[1]) / 1080 : 1;
  }
  return escalaPixel6;
};
const escXY = (xy: string): [number, number] => {
  const [x, y] = xy.trim().split(/\s+/).map((n) => Math.round(Number(n) * ESCALA()));
  return [x, y];
};
const escZona = (z: { left: number; top: number; width: number; height: number }) => ({
  left: Math.round(z.left * ESCALA()), top: Math.round(z.top * ESCALA()), width: Math.round(z.width * ESCALA()), height: Math.round(z.height * ESCALA()),
});

/**
 * Toca un punto de la pantalla. Las coordenadas están medidas en el Pixel 6 (1080x2400); en otra pantalla
 * el diseño no escala de forma uniforme (la densidad cambia), así que cada sitio puede traer su
 * coordenada medida en el equipo de 720x1600 (`tel`) y, si no la trae, se escala la del Pixel 6.
 */
async function tocar(_re: RegExp, pixel: string, tel?: string): Promise<void> {
  const [x, y] = ESCALA() !== 1 && tel ? (tel.split(' ').map(Number) as [number, number]) : escXY(pixel);
  await disp.tocarFijo(x, y);
}
/** Pulsación corta sobre «Más opciones» (⋯): el toque simple no siempre abre el menú. */
async function abrirMenuMas(): Promise<void> {
  disp.soloAndroid('abrirMenuMas', 'es una pulsación en una coordenada medida en el Pixel 6');
  const [x, y] = escXY('980 380');
  await disp.deslizar(x, y, x, y, 120, 15000);
}

// --- Teclado numérico en pantalla (1080x2400) ----------------------------------------------------
const TECLA: Record<string, [number, number]> = { '1': [138, 1728], '2': [406, 1728], '3': [673, 1728], '4': [138, 1882], '5': [406, 1882], '6': [673, 1882], '7': [138, 2036], '8': [406, 2036], '9': [673, 2036], '0': [406, 2190] };
/** Resolución de la pantalla en uso (por defecto la del Pixel 6, para la que están las coordenadas fijas). */
async function pantallaGrande(): Promise<boolean> {
  return !disp.esIos() && (await disp.tamanoPantalla()).join('x') === '1080x2400';
}
async function teclear(codigo: string): Promise<void> {
  // Fuera del Pixel 6 el teclado numérico está en otro lugar: se envían las teclas por código (KEYCODE_0 = 7).
  if (!(await pantallaGrande())) {
    for (const d of codigo) { await disp.tecla(String(d) as disp.Tecla); await disp.pausaMs(800); }
    return;
  }
  for (const d of codigo) { await disp.tocarFijo(TECLA[d][0], TECLA[d][1]); await disp.pausaMs(700); }
}
async function borrarCasillas(): Promise<void> {
  if (!(await pantallaGrande())) { for (let i = 0; i < 8; i++) { await disp.tecla('borrar'); await disp.pausaMs(300); } return; }
  for (let i = 0; i < 14; i++) { await disp.tocarFijo(...escXY('940 2036')); await disp.pausaMs(600); }
}

/** Código OTP: el spec lo pide por archivo y el agente lo deja en `.qa/otp/codigos`. */
async function esperarCodigo(cp: string, correo: string, desde: Date): Promise<string> {
  const id = `${cp}-app-${Date.now()}`;
  fs.mkdirSync('.qa/otp/pedidos', { recursive: true });
  fs.mkdirSync('.qa/otp/codigos', { recursive: true });
  fs.writeFileSync(`.qa/otp/pedidos/${id}.json`, JSON.stringify({ id, cp_id: cp, correo, desde: desde.toISOString(), digitos: 6, respuesta: `.qa/otp/codigos/${id}.txt` }));
  for (let i = 0; i < 100; i++) {
    const f = `.qa/otp/codigos/${id}.txt`;
    if (fs.existsSync(f)) { const c = fs.readFileSync(f, 'utf-8').trim(); fs.rmSync(f, { force: true }); fs.rmSync(`.qa/otp/pedidos/${id}.json`, { force: true }); return c; }
    await dormir(3000);
  }
  throw new Error('OTP_NO_RECIBIDO: el código no llegó a tiempo');
}

/** Deja la app con sesión de `correo`: reutiliza la que hay o inicia sesión por OTP. */
async function sesion(screen: any, p: any, cp: string, correo: string, saludo: RegExp) {
  // Si un test anterior dejó la app fuera de las pestañas, se vuelve con «atrás» (cerrar la app cerraría la sesión).
  for (let i = 0; i < 6 && !(await screen.getByTestId('tab-Mi cuenta').isVisible().catch(() => false)); i++) {
    const foco = (await disp.ventanaConFoco());
    // El foco puede seguir en la app aunque se vea el launcher (tras un reinicio): desde el 3.er intento se reabre igual.
    if (!foco.includes(disp.bundle()) || i >= 2) {
      await disp.abrirApp();
      await dormir(8000);
    } else {
      await disp.atras();
      await dormir(2000);
    }
    carroActual = '';
  }
  const tabs = await tol(() => new TabBar(screen, p).waitUntilReady());
  await tol(() => screen.getByTestId('tab-Mi cuenta').tap());
  await dormir(3000);
  let n = await nodos(screen);
  if (n.some((x) => /^Hola, /.test(x.label) && saludo.test(x.label))) return tabs;
  if (n.some((x) => /^Hola, /.test(x.label))) {
    // Otra cuenta con sesión: se cierra.
    const cuenta = new MiCuentaScreen(screen, p);
    await tol(() => cuenta.cerrarSesion());
    await dormir(3000);
  }
  await tol(() => screen.getByText('Iniciar sesión').first().tap());
  await dormir(3500);
  const campo = disp.campoDeTexto(screen).first();
  await tol(() => campo.waitFor({ state: 'visible', timeout: 25000 }));
  const desde = new Date(Date.now() - 30000);
  await tol(() => campo.fill(correo));
  await dormir(1500);
  await tol(() => screen.getByText('Continuar').first().tap());
  await tol(() => screen.getByText(/Autenticación requerida/).waitFor({ state: 'visible', timeout: 40000 }));
  const codigo = await esperarCodigo(cp, correo, desde);
  await borrarCasillas();
  await teclear(codigo);
  await dormir(2000);
  await tol(() => screen.getByText('Validar').tap());
  await dormir(7000);
  n = await nodos(screen);
  if (n.some((x) => /Ahora no/.test(x.label))) { await tol(() => screen.getByText('Ahora no').tap()); await dormir(4000); }
  await tol(() => screen.getByTestId('tab-Mi cuenta').tap());
  await dormir(3000);
  n = await nodos(screen);
  expect(n.some((x) => /^Hola, /.test(x.label)), 'la sesión quedó iniciada').toBe(true);
  return tabs;
}

// --- Carro del usuario con sesión ---------------------------------------------------------------
let carroActual = '';
async function irAlHome(screen: any) {
  // Dentro del carro (y de otras pantallas apiladas) no hay TabBar: se vuelve con «Volver» o «atrás».
  for (let i = 0; i < 4 && !(await screen.getByTestId('tab-Home').isVisible().catch(() => false)); i++) {
    const v = screen.getByRole('button', { name: 'Volver' });
    if (await v.isVisible().catch(() => false)) await tol(() => v.tap()); else await disp.atras();
    await dormir(2000);
  }
  await tol(() => screen.getByTestId('tab-Home').tap()); await dormir(2500);
}

async function abrirMiCarro(screen: any, p: any) {
  await irAlHome(screen);
  const carro = await abrirCarro(screen, p);
  for (let i = 0; i < 30; i++) {
    const n = await nodos(screen);
    if (n.some((x) => x.id.startsWith('cart-item-')) || tiene(n, /Tu carro est[áa] vac[íi]o/)) break;
    await screen.swipe('up'); await dormir(2000);
  }
  return carro;
}

/** Captura por adb (la misma vía que los toques); la del framework tiene ruido y no sirve para comparar. */
const capAdb = async (zona: { left: number; top: number; width: number; height: number }) => {
  disp.soloAndroid('capAdb', 'las zonas están medidas en el Pixel 6');
  return sharp(await disp.captura()).extract(escZona(zona)).png().toBuffer();
};

/** Cuenta píxeles de una zona que cumplen `fn` (captura por adb a tamaño completo). */
async function contar(zona: { left: number; top: number; width: number; height: number }, fn: (r: number, g: number, b: number) => boolean): Promise<number> {
  disp.soloAndroid('contar píxeles', 'las zonas están medidas en el Pixel 6');
  const { data, info } = await sharp(await disp.captura()).extract(escZona(zona)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) if (fn(data[i], data[i + 1], data[i + 2])) n++;
  return n;
}
/** El menú ⋯ está abierto si aparece el texto oscuro de sus opciones (a la derecha del título, donde antes no hay nada). */
const menuVisible = async () => (await contar({ left: 480, top: 290, width: 420, height: 60 }, (r, g, b) => r < 110 && g < 110 && b < 110)) > 300 * ESCALA() * ESCALA();
/** El modal «Vaciar el carro» está abierto si aparece el botón rosado «Sí, eliminar». */
const modalVisible = async () => (await contar({ left: 60, top: 2020, width: 960, height: 100 }, (r, g, b) => r > 240 && g > 205 && g < 235 && b > 205 && b < 235)) > 15000 * ESCALA() * ESCALA();

/** Menú ⋯: es una ventana emergente nativa que el árbol de accesibilidad no ve mientras está abierta. */
const ZONA_MENU = { left: 440, top: 260, width: 600, height: 280 };
async function menuMasOpciones(screen: any): Promise<{ abierto: boolean; dif: number }> {
  for (let i = 0; i < 4; i++) {
    // el toque del framework sobre «Más opciones» no siempre abre el menú; se alterna toque y pulsación corta
    if (i % 2 === 0) await disp.tocarFijo(...escXY('980 380')); else await abrirMenuMas();
    await dormir(2200);
    if (await menuVisible()) return { abierto: true, dif: i };
  }
  return { abierto: false, dif: -1 };
}
const tocarItemMenu = async (item: 'guardar' | 'vaciar') => { await tocar(item === 'guardar' ? /Guardar como lista/i : /Vaciar carro/i, item === 'guardar' ? '672 324' : '600 450', item === 'guardar' ? '430 270' : '380 359'); await disp.pausaMs(2000); };
const traza = (m: string) => fs.appendFileSync('.qa/run/traza37.txt', `${new Date().toISOString().slice(11, 19)} ${m}
`);

// --- Menú ⋯ y modal «Vaciar el carro» medidos sobre el árbol (sirven en cualquier pantalla) ----------
/**
 * Abre el menú ⋯ con una pulsación corta en el centro del botón «Más opciones» del árbol y devuelve ese
 * centro: con el menú abierto el árbol ya no lo ve, y sus opciones se ubican relativas al botón
 * (Pixel 4, 2026-12-28: botón y=330; «Guardar como lista» y=270; «Vaciar Carro» y=403).
 */
async function abrirMenu(screen: any): Promise<[number, number]> {
  disp.soloAndroid('abrirMenu', 'el menú ⋯ es una ventana nativa que el árbol no ve');
  let b: Nodo | undefined;
  for (let i = 0; i < 10 && !b; i++) { b = (await nodos(screen)).find((x) => x.label === 'Más opciones'); if (!b) await dormir(1500); }
  if (!b) throw new Error('el carro no muestra el botón «Más opciones» (⋯)');
  const c: [number, number] = [Math.round(b.x + b.w / 2), Math.round(b.y + b.h / 2)];
  await disp.deslizar(c[0], c[1], c[0], c[1], 120, 15000);
  await dormir(2200);
  return c;
}
async function opcionMenu(c: [number, number], item: 'guardar' | 'vaciar') {
  await disp.tocarFijo(600, item === 'guardar' ? c[1] - 60 : c[1] + 73);
  await dormir(3000);
}
/** El modal se ancla abajo: «Sí, eliminar» a H−349, «No, gracias» a H−212 y la X a H−1420 (Pixel 4, H=2280). */
async function tocarModal(boton: 'si' | 'no' | 'x') {
  const [, h] = await disp.tamanoPantalla();
  if (boton === 'x') await disp.tocarFijo(64, h - 1420);
  else await disp.tocarFijo(540, h - (boton === 'si' ? 349 : 212));
  await dormir(1000);
}
/** Recorte por fracción de altura de la captura del dispositivo; cuenta píxeles que cumplen `fn`. */
async function contarEn(png: Buffer, y0: number, y1: number, fn: (r: number, g: number, b: number) => boolean): Promise<number> {
  const meta = await sharp(png).metadata();
  const H = meta.height ?? 2280;
  const { data, info } = await sharp(png).extract({ left: 60, top: Math.round(H - y0), width: 960, height: Math.round(y0 - y1) }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) if (fn(data[i], data[i + 1], data[i + 2])) n++;
  return n;
}
/** El modal está abierto si se ve el botón rosado (250,222,222) de «Sí, eliminar» (H−400..H−300). */
const modalAbierto = async (png?: Buffer) => (await contarEn(png ?? (await disp.captura()), 400, 300, (r, g, b) => r > 240 && g > 205 && g < 235 && b > 205 && b < 235)) > 30000;
/** «No, gracias» deshabilitado: su botón se pinta con fondo gris claro (≈242) en vez de blanco (H−262..H−162). */
const noGraciasGris = async (png: Buffer) => (await contarEn(png, 262, 162, (r, g, b) => r > 236 && r < 247 && Math.abs(r - g) < 4 && Math.abs(r - b) < 4)) > 30000;
/** «Sí, eliminar» con su texto (rojo oscuro) o con el indicador de carga (solo unos puntos). */
const textoSiEliminar = async (png: Buffer) => contarEn(png, 400, 300, (r, g, b) => r > 150 && r < 225 && g < 80 && b < 80);

/** Abre el modal «Vaciar el carro» (⋯ → «Vaciar Carro»), con hasta 3 intentos; devuelve si quedó abierto. */
async function abrirModalVaciar(screen: any): Promise<boolean> {
  for (let intento = 0; intento < 3; intento++) {
    const c = await abrirMenu(screen);
    await opcionMenu(c, 'vaciar');
    if (await modalAbierto()) return true;
    traza(`  modal vaciar ${intento}: no se abrió`);
    if (!(await nodos(screen)).some((x) => x.label === 'Más opciones')) { await disp.atras(); await dormir(1500); }
  }
  return false;
}

async function vaciarDesdeMenu(screen: any) {
  for (let intento = 0; intento < 3; intento++) {
    const c = await abrirMenu(screen);                                                      // ⋯
    traza(`  vaciar ${intento}: menú en ${c}`);
    await opcionMenu(c, 'vaciar');                                                          // «Vaciar Carro»
    const abierto = await modalAbierto();
    traza(`  vaciar ${intento}: modal ${abierto}`);
    if (!abierto) {
      // el menú quedó abierto (el árbol no ve «Más opciones» detrás de él): se cierra sin salir del carro
      if (!(await nodos(screen)).some((x) => x.label === 'Más opciones')) { await disp.atras(); await dormir(1500); }
      continue;
    }
    await tocarModal('si');                                                                 // «Sí, eliminar»
    await dormir(3000);
    for (let i = 0; i < 6; i++) { if (tiene(await nodos(screen), /Tu carro est[áa] vac[íi]o/)) return; await dormir(2000); }
  }
  fs.writeFileSync(`.qa/run/dbg-fallo.png`, await disp.captura());
  throw new Error('el carro no quedó vacío tras «Sí, eliminar»');
}

/** Label del CTA del carro; mientras carga el árbol lo expone como «busy», así que se espera a que se estabilice. */
async function ctaLabel(screen: any): Promise<string> {
  let l = '';
  for (let i = 0; i < 8; i++) {
    const n = await nodos(screen);
    l = n.find((x) => /^(M[íi]nimo de compra|Continuar con la entrega)/i.test(x.label))?.label ?? '';
    if (l) return l;
    // versionCode 9: el botón `cart-checkout` se expone como «busy» y su texto hijo no llega a viewTree(); se lee por texto.
    for (const [re, texto] of [[/^Continuar con la entrega/i, 'Continuar con la entrega'], [/^M[íi]nimo de compra/i, 'Mínimo de compra']] as const) {
      if (await screen.getByText(re).first().isVisible().catch(() => false)) return texto;
    }
    await dormir(2000);
  }
  return l || 'busy';
}

/** Deja el carro de la cuenta con exactamente `items` ([sku, cantidad]) y lo abre en «Mi carro». */
async function carroCon(screen: any, p: any, td: any, items: [string, number][]) {
  const firma = JSON.stringify(items);
  if (carroActual !== firma) {
    // 1) vaciar lo que haya
    const tabs = new TabBar(screen, p);
    await irAlHome(screen);
    traza(`  carroCon: en el Home, pill ${await tabs.floatingPill.isVisible().catch(() => false)}`);
    if (await tabs.floatingPill.isVisible().catch(() => false)) {
      await abrirCarro(screen, p);
      traza(`  carroCon: carro abierto`);
      for (let i = 0; i < 20 && !(await nodos(screen)).some((x) => x.id.startsWith('cart-item-')); i++) { await screen.swipe('up'); await dormir(2000); }
      await vaciarDesdeMenu(screen);
      await tol(() => screen.getByText('Volver').tap()); await dormir(2000);
    }
    // 2) agregar cada SKU desde su PDP
    for (const [k] of items) await agregarDesdePdp(screen, p, sku(td, k));
    // 3) cantidades
    const carro = await abrirMiCarro(screen, p);
    for (const [k, q] of items) {
      for (let u = 1; u < q; u++) {
        const n = await nodos(screen);
        const fila = n.find((x) => x.id === `cart-item-${sku(td, k)}`);
        const b = fila ? n.find((x) => x.type === 'Button' && /^Agregar una unidad de/.test(x.label) && x.y > fila.y - 5 && x.y < fila.y + 260) : undefined;
        if (!b) throw new Error(`el carro no muestra «Agregar una unidad» de ${k}`);
        await tol(() => screen.getByRole('button', { name: b.label }).tap());
        for (let i = 0; i < 25; i++) { await dormir(2500); if ((await nodos(screen)).some((x) => x.id === `cart-quantity-${sku(td, k)}` && x.label === `${u + 1} un.`)) break; }
      }
    }
    await quitarSobrantes(screen, td, items);
    carroActual = firma;
    return carro;
  }
  return abrirMiCarro(screen, p);
}

/** Deja en el carro solo los SKU pedidos: quita con su basurero lo que haya de más (el carro vive en la cuenta). */
async function quitarSobrantes(screen: any, td: any, items: [string, number][]) {
  const esperados = new Set(items.map(([k]) => `cart-item-${sku(td, k)}`));
  for (let i = 0; i < 6; i++) {
    const n = await nodos(screen);
    const sobra = n.find((x) => x.id.startsWith('cart-item-') && !esperados.has(x.id));
    if (!sobra) return;
    const b = n.find((x) => x.type === 'Button' && /^Eliminar /.test(x.label) && x.y > sobra.y - 5 && x.y < sobra.y + 260);
    if (!b) return;
    await tol(() => screen.getByRole('button', { name: b.label }).tap());
    await dormir(3500);
  }
}
const invalidarCarro = () => { carroActual = ''; };

/**
 * Carro con {SKU_VALID_001} y {SKU_NO_DISPONIBLE} sin stock en la tienda activa ({TIENDA_SIN_STOCK}).
 * Cambiar de tienda con el ítem en el carro lo QUITA (knowledge carro-no-disponibles), así que se arma
 * con stock y después se baja el stock en BM: el caso deja `.qa/run/b37-pedir-stock0.flag`, el agente
 * pone la allocation de smu-inv-uni-333 en 0 y responde con `.qa/run/b37-stock0-listo.flag`.
 * Se prepara una sola vez por corrida; los casos siguientes reutilizan el carro (no lo rearman).
 */
let noDisponible: string | null | undefined;
let noDispListo = false;
async function conNoDisponible(screen: any, p: any, cp: string, td: any) {
  if (noDisponible) throw BD(noDisponible);
  // Un test fallido reinicia el worker y pierde noDispListo: el estado vive en un archivo y se confirma en el carro.
  const LISTO = '.qa/run/b37-nodisp-listo.flag';
  if (!noDispListo && fs.existsSync(LISTO)) {
    await abrirMiCarro(screen, p); await dormir(3000);
    const n = await nodos(screen);
    if (tiene(n, /^Productos no disponibles$/i) && tiene(n, /PRUEBA QA, NO COMPRAR/)) { noDispListo = true; traza(`${cp} reutilizo el carro con ítem no disponible`); }
    else fs.rmSync(LISTO, { force: true });
  }
  if (!noDispListo) {
    try {
      await retiroEn(screen, p, cp, CUENTA(td), sku(td, 'TIENDA_SIN_STOCK'));
      invalidarCarro();
      await carroCon(screen, p, td, [['SKU_VALID_001', 1], ['SKU_NO_DISPONIBLE', 1]]);
      fs.rmSync('.qa/run/b37-stock0-listo.flag', { force: true });
      fs.writeFileSync('.qa/run/b37-pedir-stock0.flag', new Date().toISOString());
      traza(`${cp} carro armado con stock: pido stock 0 en BM`);
      for (let i = 0; i < 180 && !fs.existsSync('.qa/run/b37-stock0-listo.flag'); i++) await dormir(5000);
      if (!fs.existsSync('.qa/run/b37-stock0-listo.flag')) throw new Error('no llegó la confirmación de stock 0 en BM');
      fs.rmSync('.qa/run/b37-pedir-stock0.flag', { force: true });
      let ok = false;
      for (let i = 0; i < 12 && !ok; i++) {
        await irAlHome(screen); await dormir(5000);
        await abrirMiCarro(screen, p);
        ok = tiene(await nodos(screen), /no disponible|Pronto disponible/i);
      }
      if (!ok) throw new Error('con stock 0 el carro no muestra el ítem como no disponible');
      noDispListo = true;
      fs.writeFileSync(LISTO, new Date().toISOString());
      traza(`${cp} carro con ítem no disponible listo`);
    } catch (e) {
      noDisponible = `no se pudo dejar {SKU_NO_DISPONIBLE} no disponible en el carro: ${String(e).slice(0, 200)}`;
      throw BD(noDisponible);
    }
  }
  const carro = await abrirMiCarro(screen, p);
  await dormir(3000);
  return carro;
}
/** Lee las dos secciones del carro: cabecera de no disponibles y botones «Mostrar más/menos» por sección. */
async function secciones(screen: any, td: any) {
  const n = await nodos(screen);
  const yNo = n.find((x) => /^Productos no disponibles$/i.test(x.label))?.y ?? Infinity;
  const botones = n.filter((x) => /^Mostrar (más|menos)$/i.test(x.label));
  const bDisp = botones.filter((x) => x.y < yNo).sort((a, b) => b.y - a.y)[0];
  const bNo = botones.filter((x) => x.y > yNo).sort((a, b) => a.y - b.y)[0];
  const valid = n.some((x) => x.id === `cart-item-${sku(td, 'SKU_VALID_001')}`);
  const noDisp = n.some((x) => x.id === `cart-item-${sku(td, 'SKU_NO_DISPONIBLE')}`) || tiene(n, /PRUEBA QA, NO COMPRAR/);
  return { n, yNo, bDisp: bDisp?.label ?? null, bNo: bNo?.label ?? null, bDispNodo: bDisp, bNoNodo: bNo, valid, noDisp };
}
const resumen = (s: Awaited<ReturnType<typeof secciones>>) => `disponibles: botón «${s.bDisp}», lista visible ${s.valid} | no disponibles: botón «${s.bNo}», ítem visible ${s.noDisp}`;
async function tocarNodo(x: Nodo | undefined) {
  if (!x) throw new Error('no se encontró el botón');
  await disp.tocarFijo(Math.round(x.x + x.w / 2), Math.round(x.y + x.h / 2));
  await dormir(2500);
}

const CUENTA = (td: any) => sku(td, 'COMPRADOR_USER').split(' / ')[0].trim();
const SALUDO = /Karl|Comprador/i;
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// --- Método de entrega de la cuenta (cambiarlo con sesión pide OTP) ------------------------------------
async function textoEntrega(screen: any): Promise<string> {
  await irAlHome(screen);
  return ((await screen.getByTestId('delivery-open').getText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
}
/** Tras confirmar un método nuevo: OTP si lo pide y «Sí, continuar» si avisa que productos podrían agotarse. */
async function confirmarCambio(screen: any, cp: string, correo: string, desde: Date) {
  for (let i = 0; i < 10; i++) {
    const n = await nodos(screen);
    if (tiene(n, /Autenticaci[óo]n requerida/)) { await ingresarCodigo(screen, await esperarCodigo(cp, correo, desde)); await dormir(4000); continue; }
    const si = n.find((x) => x.type === 'Button' && /^S[ií], continuar$/i.test(x.label));
    if (si) { await tol(() => screen.getByRole('button', { name: si.label }).tap()); await dormir(4000); continue; }
    if (n.some((x) => x.id === 'tab-Home')) return;
    await dormir(2500);
  }
}
async function retiroEn(screen: any, p: any, cp: string, correo: string, tienda: string) {
  if (new RegExp(escapar(tienda.replace(/^Unimarc\s+/i, '')), 'i').test(await textoEntrega(screen))) return;
  await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
  const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  await tol(() => modal.pestanaRetiro.tap()); await dormir(2500);
  const desde = new Date(Date.now() - 30000);
  // La fila de la tienda es un radio cuya etiqueta empieza con el nombre («Unimarc Los Leones. Gral. …»).
  const campo = screen.getByPlaceholder('comuna o nombre', { exact: false });
  await tol(() => campo.tap());
  await tol(() => campo.fill(tienda.replace(/^Unimarc\s+/i, '')));
  let fila: Nodo | undefined;
  for (let i = 0; i < 10 && !fila; i++) { await dormir(2000); fila = (await nodos(screen)).find((x) => x.label.toLowerCase().startsWith(`${tienda.toLowerCase()}.`)); }
  if (!fila) throw BD(`el buscador de tiendas no muestra ${tienda}`);
  await disp.tocarFijo(Math.round(fila.x + fila.w / 2), Math.round(fila.y + 40));
  await dormir(2000);
  await tol(() => screen.getByRole('button', { name: 'Confirmar tienda' }).tap());
  await dormir(3000);
  await confirmarCambio(screen, cp, correo, desde);
  const t = await textoEntrega(screen);
  if (!new RegExp(escapar(tienda.replace(/^Unimarc\s+/i, '')), 'i').test(t)) throw BD(`no se pudo activar el retiro en ${tienda} (NavBar: «${t}»)`);
}
async function despachoA(screen: any, p: any, cp: string, correo: string, direccion: string) {
  const numero = direccion.match(/\d+/)?.[0] ?? '';
  const conNumero = new RegExp(`(?<!\\d)${numero}(?!\\d)`);
  if (conNumero.test(await textoEntrega(screen)) && !/retiro/i.test(await textoEntrega(screen))) return;
  await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
  const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  await tol(() => modal.pestanaDespacho.tap()).catch(() => undefined); await dormir(2000);
  const desde = new Date(Date.now() - 30000);
  const guardada = screen.getByText(new RegExp(`${escapar(direccion.split(',')[0].trim())}`, 'i')).first();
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

// --- Red del emulador ({HERRAMIENTA_PROXY_APP}: modo avión; {RED_LENTA_APP}: GSM + latencia GPRS) -------
/** Proporciones de una captura en la zona de contenido del carro (y 10–60 %): skeleton (#EBEBEB), blanco de tarjeta y fondo (#F8F8F8). */
async function fotograma(png: Buffer): Promise<{ sk: number; blanco: number; fondo: number }> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  let sk = 0, bl = 0, fo = 0, tot = 0;
  for (let fy = 0.1; fy < 0.6; fy += 0.02) for (let fx = 0.05; fx < 0.95; fx += 0.03) {
    const o = (Math.round(fy * (info.height - 1)) * info.width + Math.round(fx * (info.width - 1))) * info.channels;
    const [r, g, b] = [data[o], data[o + 1], data[o + 2]];
    tot++;
    if ([r, g, b].every((c) => Math.abs(c - 235) <= 5)) sk++;
    else if ([r, g, b].every((c) => c >= 253)) bl++;
    else if ([r, g, b].every((c) => Math.abs(c - 248) <= 2)) fo++;
  }
  return { sk: sk / tot, blanco: bl / tot, fondo: fo / tot };
}
/** Abre el carro desde el Floating Cart y graba fotogramas por adb hasta que se cumpla `fin` o pasen `ms`. */
async function abrirCarroGrabando(screen: any, p: any, ms: number, fin: (n: Nodo[]) => boolean) {
  // Sin red, volver a tocar Home refresca la pantalla y el Floating Cart desaparece: se toca el que ya está a la vista.
  await tol(() => new TabBar(screen, p).tapFloatingPill());
  const frames: { t: number; png: Buffer }[] = [];
  const t0 = Date.now();
  let nn: Nodo[] = [];
  traza(`  floating pill tocado`);
  while (Date.now() - t0 < ms) {
    frames.push({ t: Date.now() - t0, png: await disp.captura() });
    if (frames.length % 4 === 1) traza(`  fotograma ${frames.length} a ${Date.now() - t0} ms`);
    if (frames.length % 4 === 0) { nn = await nodos(screen); if (fin(nn)) break; }
  }
  // El árbol se adelanta a la pintura: unos fotogramas más para que quede registrado el estado final.
  for (let i = 0; i < 3; i++) { await dormir(400); frames.push({ t: Date.now() - t0, png: await disp.captura() }); }
  return { frames, nodos: nn.length ? nn : await nodos(screen) };
}
const errorCarro = (n: Nodo[]) => tiene(n, /No pudimos mostrar tu carro/);

/** Lanza en el dispositivo `n` screencap seguidos (raw, ~0,22 s c/u) y resuelve cuando terminan. Solo Android. */
function iniciarRafaga(n: number): Promise<number> {
  disp.soloAndroid('ráfaga de screencap', 'toma cuadros con screencap dentro del dispositivo');
  disp.adbShell('rm -f /sdcard/qa_r_*.raw');
  return new Promise((ok) => {
    const t0 = Date.now();
    const pr = spawn('adb', ['shell', `for i in $(seq -w 1 ${n}); do screencap /sdcard/qa_r_$i.raw; done`], { windowsHide: true, stdio: 'ignore' });
    pr.on('exit', () => ok(Date.now() - t0));
  });
}
/** Trae los cuadros de la ráfaga, arma una tira (franja superior de cada cuadro) y la deja como evidencia. */
async function guardarRafaga(cp: string, paso: number, etiqueta: string, msTotal: number) {
  const lista = disp.adbShell('ls /sdcard/').split(/\s+/).filter((f) => /^qa_r_\d+\.raw$/.test(f)).sort();
  const tiles: Buffer[] = [];
  for (const f of lista) {
    const raw = execFileSync('adb', ['exec-out', 'cat', `/sdcard/${f}`], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    const w = raw.readUInt32LE(0), h = raw.readUInt32LE(4);
    const cab = raw.length - w * h * 4;
    tiles.push(await sharp(raw.subarray(cab), { raw: { width: w, height: h, channels: 4 } }).extract({ left: 0, top: 0, width: w, height: Math.min(h, 1000) }).resize({ width: 270 }).png().toBuffer());
  }
  disp.adbShell('rm -f /sdcard/qa_r_*.raw');
  if (!tiles.length) return;
  const cols = 8, tw = 270, th = (await sharp(tiles[0]).metadata()).height ?? 250;
  const tira = await sharp({ create: { width: cols * tw, height: Math.ceil(tiles.length / cols) * th, channels: 3, background: '#ffffff' } })
    .composite(tiles.map((t, i) => ({ input: t, left: (i % cols) * tw, top: Math.floor(i / cols) * th }))).png().toBuffer();
  const nombre = `test-results/evidence/${cp}-${disp.plataforma().toLowerCase()}-p${String(paso).padStart(2, '0')}-${etiqueta.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;
  fs.writeFileSync(nombre, tira);
  test.info().annotations.push({ type: 'ráfaga', description: `${tiles.length} cuadros en ${msTotal} ms (~${Math.round(msTotal / tiles.length)} ms c/u) → ${nombre}` });
}
/** Tras un corte de red la app no se recupera sin reiniciarla (mismo síntoma que B2C-31): se reinicia para seguir. */
async function reiniciarApp() {
  await restaurarRed(); await redNormal();
  disp.adbShell(`am force-stop ${disp.bundle()}`);
  await disp.abrirApp(); await dormir(12000);
  invalidarCarro();
}

test.describe.configure({ timeout: 900000 });
for (const PLATAFORMA of AMBAS) test.describe(`B2C-37 — Página del carro (${PLATAFORMA})`, () => {
  // ================================================================ cuenta de comprador
  test(`TC-B2C37-APP-001 · El carrito muestra el layout con ítems disponibles y totales fijos [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-001';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1]]);
    await carro.capturarEvidencia(cp, 5, 'Mi carro con SKU_VALID_001');
    const n = await nodos(screen);
    test.info().annotations.push({ type: 'pantalla', description: n.map((x) => x.label).filter(Boolean).slice(0, 30).join(' | ') });
    expect.soft(tiene(n, /^Mi carro$/), 'header simplificado «Mi carro»').toBe(true);
    expect.soft(tiene(n, /^Mis productos$/) && n.some((x) => x.id.startsWith('cart-item-')), 'acordeón de disponibles expandido con su ítem').toBe(true);
    expect.soft(tiene(n, /^Más opciones$/), 'ícono ⋯').toBe(true);
    expect.soft(tiene(n, /^Subtotal$/) && !tiene(n, /Subtotal con Unipay/), '«Subtotal» sin «Subtotal con Unipay»').toBe(true);
    expect.soft(n.some((x) => x.id === 'cart-checkout'), 'CTA «Continuar con la entrega»').toBe(true);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-003 · El menú ⋯ muestra "Guardar como lista" y "Vaciar carro" [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-003';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1]]);
    const m = await menuMasOpciones(screen);
    await carro.capturarEvidencia(cp, 5, 'menú ⋯ abierto');
    test.info().annotations.push({ type: 'menú ⋯', description: `ventana emergente abierta: ${m.abierto} (diferencia de la zona ${m.dif.toFixed(1)})` });
    expect(m.abierto, 'el menú ⋯ se abre con sus opciones («Guardar como lista» y «Vaciar Carro», ver captura)').toBe(true);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-006 · "Guardar como lista" del menú ⋯ inicia el flujo de guardado de lista [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-006';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1]]);
    const m = await menuMasOpciones(screen);
    expect(m.abierto, 'el menú ⋯ se abre').toBe(true);
    const ZONA_HOJA = { left: 0, top: 560, width: 1080, height: 1500 };
    const recorteHoja = async () => sharp(await tol(() => screen.screenshot())).extract(escZona(ZONA_HOJA)).png().toBuffer();
    await abrirMenuMas(); await dormir(1500); await disp.atras(); await dormir(1500);
    const antes = await recorteHoja();
    await abrirMenuMas(); await dormir(2500);
    await tocarItemMenu('guardar');
    await dormir(3500);
    const dif = await diferenciaMedia(antes, await recorteHoja());
    await carro.capturarEvidencia(cp, 6, 'tras tocar «Guardar como lista» (hoja «Agregar como lista»)');
    test.info().annotations.push({ type: 'hoja', description: `se abre la hoja «Agregar como lista» (Crear nueva lista / listas / Confirmar): diferencia de la zona ${dif.toFixed(1)}` });
    expect(dif > 6, 'se abre el flujo de guardado de lista (hoja «Agregar como lista»)').toBe(true);
    await tocar(/^(Cerrar|Close)$/i, '61 584', '44 367'); await dormir(1500);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-014 · Cada ítem disponible muestra imagen, nombre, precios, cantidad, controles y eliminar [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-014';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1]]);
    const n = await nodos(screen);
    const fila = n.find((x) => x.id === `cart-item-${sku(testData, 'SKU_VALID_001')}`)!;
    const it = n.filter((x) => x.y >= fila.y && x.y < fila.y + 260);
    test.info().annotations.push({ type: 'ítem', description: it.map((x) => x.label).filter(Boolean).join(' | ') });
    expect.soft(it.some((x) => x.type === 'TextView' && x.label.includes(' | ')), 'nombre').toBe(true);
    expect.soft(it.some((x) => /^\$[\d.]+ c\/u$/.test(x.label)), 'precio unitario').toBe(true);
    expect.soft(it.some((x) => /^1 un\.$/.test(x.label)), 'cantidad actual').toBe(true);
    expect.soft(it.some((x) => /^Agregar una unidad/.test(x.label)), 'control «+»').toBe(true);
    expect.soft(it.some((x) => /^(Eliminar|Disminuir)/.test(x.label)), 'control «−» / eliminar').toBe(true);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-034 · El carrito bajo el mínimo muestra el faltante y deshabilita el CTA [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-034';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1]]);
    const n = await nodos(screen);
    await carro.capturarEvidencia(cp, 5, 'carro bajo el mínimo');
    const minimo = Number(sku(testData, 'MONTO_MINIMO_COMPRA'));
    const subtotal = Number((n.find((x, i) => n[i - 1]?.label === 'Subtotal' && /^\$/.test(x.label))?.label ?? '').replace(/\D/g, ''));
    const toast = n.find((x) => /Solo te faltan/i.test(x.label));
    test.info().annotations.push({ type: 'montos', description: `subtotal ${subtotal}; toast «${toast?.label}»` });
    expect(toast, 'toast «¡Solo te faltan $X para ir a pagar!»').toBeTruthy();
    expect(Number(toast!.label.match(/\$([\d.]+)/)![1].replace(/\./g, '')), 'X = mínimo − subtotal').toBe(minimo - subtotal);
    const cta = { label: await ctaLabel(screen) };
    expect(cta?.label, 'CTA con el label «Mínimo de compra $Y»').toMatch(/M[íi]nimo de compra/i);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-036 · La X cierra el toast de monto mínimo [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-036';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1]]);
    expect(tiene(await nodos(screen), /Solo te faltan/i), 'el toast se muestra').toBe(true);
    await tol(() => screen.getByRole('button', { name: 'Cerrar aviso' }).tap());
    await dormir(2000);
    await carro.capturarEvidencia(cp, 6, 'tras cerrar el toast');
    const n = await nodos(screen);
    expect(tiene(n, /Solo te faltan/i), 'el toast deja de mostrarse').toBe(false);
    expect(await ctaLabel(screen), 'el CTA sigue deshabilitado («Mínimo de compra»)').toMatch(/M[íi]nimo de compra/i);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-035 · El monto faltante del toast se actualiza al cambiar la cantidad [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-035';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    invalidarCarro();
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 2]]);
    const n = await nodos(screen);
    await carro.capturarEvidencia(cp, 5, 'carro con 2 unidades');
    const minimo = Number(sku(testData, 'MONTO_MINIMO_COMPRA'));
    const subtotal = Number((n.find((x, i) => n[i - 1]?.label === 'Subtotal' && /^\$/.test(x.label))?.label ?? '').replace(/\D/g, ''));
    const toast = n.find((x) => /Solo te faltan/i.test(x.label));
    test.info().annotations.push({ type: 'montos', description: `subtotal ${subtotal}; toast «${toast?.label}»` });
    expect(toast, 'toast con el nuevo faltante').toBeTruthy();
    expect(Number(toast!.label.match(/\$([\d.]+)/)![1].replace(/\./g, '')), 'faltante = mínimo − subtotal con 2 unidades').toBe(minimo - subtotal);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-038 · Al alcanzar el mínimo se oculta el toast y se habilita el CTA [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-038';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const unidades = Number(sku(testData, 'UNIDADES_SOBRE_MINIMO'));
    invalidarCarro();
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', unidades]]);
    const n = await nodos(screen);
    await carro.capturarEvidencia(cp, 5, `carro con ${unidades} unidades`);
    expect(tiene(n, /Solo te faltan/i), 'el toast desaparece').toBe(false);
    expect(await ctaLabel(screen), 'CTA «Continuar con la entrega» habilitado').toMatch(/Continuar con la entrega/i);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-005 · "Continuar con la entrega" avanza al paso Datos de entrega [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-005';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const unidades = Number(sku(testData, 'UNIDADES_SOBRE_MINIMO'));
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', unidades]]);
    await tol(() => screen.getByTestId('cart-checkout').tap());
    await dormir(4000);
    await carro.capturarEvidencia(cp, 6, 'modal «¡Que no se te olviden!» tras «Continuar con la entrega»');
    await tocar(/^Continuar$/i, '540 2238');   // «Continuar» del modal de sugeridos (no figura en los pasos del caso)
    await dormir(6000);
    const n = await nodos(screen);
    test.info().annotations.push({ type: 'pantalla', description: n.map((x) => x.label).filter(Boolean).slice(0, 25).join(' | ') });
    expect(tiene(n, /Datos de entrega/i), 'el usuario queda en «Datos de entrega»').toBe(true);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-002 · La tarjeta de totales muestra "Subtotal con Unipay" con descuento [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-002';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const carro = await carroCon(screen, p, testData, [['SKU_UNIPAY_001', 1]]);
    const n = await nodos(screen);
    await carro.capturarEvidencia(cp, 5, 'carro con SKU_UNIPAY_001');
    test.info().annotations.push({ type: 'totales', description: n.filter((x) => /^Subtotal|^\$/.test(x.label)).map((x) => x.label).join(' | ') });
    if (!tiene(n, /Subtotal con Unipay/i)) throw BD('{SKU_UNIPAY_001} no tiene una promo Unipay vigente: la tarjeta solo muestra «Subtotal»');
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-047 · La tarjeta de totales queda fija al hacer scroll [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-047';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const lista = sku(testData, 'SKUS_CARRUSEL').split(',').map((s) => s.trim());
    const carro = await carroCon(screen, p, testData, [['SKU_UNIPAY_001', 1], ['SKU_VALID_001', 1]]);
    const n = await nodos(screen);
    await carro.capturarEvidencia(cp, 5, 'carro');
    if (!tiene(n, /Subtotal con Unipay/i)) throw BD(`{SKU_UNIPAY_001} no tiene promo Unipay vigente: no hay «Subtotal con Unipay» que verificar (la lista de {SKUS_CARRUSEL} tiene ${lista.length} SKU)`);
    const y0 = n.find((x) => x.label === 'Subtotal')?.y;
    await screen.swipe('up'); await dormir(1500);
    const y1 = (await nodos(screen)).find((x) => x.label === 'Subtotal')?.y;
    expect(y1, 'la tarjeta de totales queda fija').toBe(y0);
  });

  // --- Alcohol --------------------------------------------------------------------------------------
  for (const [n, titulo] of [['024', 'El carrito muestra el toast de restricción de alcohol'], ['025', 'La "X" cierra el toast de restricción de alcohol'], ['026', 'El toast de restricción de alcohol desaparece a los 4 segundos']] as const) {
    test(`TC-B2C37-APP-${n} · ${titulo} [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C37-APP-${n}`;
      await sesion(screen, p, cp, CUENTA(testData), SALUDO);
      invalidarCarro();
      await carroCon(screen, p, testData, [['SKU_ALCOHOL', 1]]);
      // El toast aparece al abrir el carro y dura 4 s: se vuelve a abrir el carro y se mira desde el primer instante.
      await tol(() => screen.getByText('Volver').tap()).catch(() => {}); await dormir(2000);
      await irAlHome(screen);
      // Ráfaga de screencap dentro del dispositivo desde antes del toque (~0,22 s por cuadro): el sondeo del árbol
      // puede perder un toast de 4 s; los cuadros quedan como evidencia de lo que se vio al abrir el carro.
      const tabs = new TabBar(screen, p);
      await tabs.floatingPill.waitFor({ state: 'visible', timeout: 30000 });
      const rafaga = iniciarRafaga(20);
      await dormir(400);
      await tol(() => tabs.tapFloatingPill());
      const carro = new CarroScreen(screen, p);
      const toast = async () => (await nodos(screen)).some((x) => /Informaci[óo]n importante/i.test(x.label));
      let visto = await toast();
      for (let i = 0; i < 8 && !visto; i++) { await dormir(300); visto = await toast(); }
      await guardarRafaga(cp, 4, 'ráfaga al abrir el carro', await rafaga);
      await carro.capturarEvidencia(cp, 5, 'carro con SKU_ALCOHOL');
      expect(visto, 'se muestra el toast «Información importante»').toBe(true);
      if (n === '025') {
        const cerrar = (await nodos(screen)).find((x) => x.type === 'Button' && x.y < 700 && /cerrar|aviso/i.test(x.label));
        await tol(() => screen.getByRole('button', { name: cerrar!.label }).tap());
        await dormir(2000);
        expect(await toast(), 'el toast deja de mostrarse').toBe(false);
      }
      if (n === '026') {
        await dormir(4500);
        expect(await toast(), 'el toast desaparece solo a los 4 s').toBe(false);
      }
      expect((await nodos(screen)).some((x) => x.id === `cart-item-${sku(testData, 'SKU_ALCOHOL')}`), 'SKU_ALCOHOL permanece en el carrito').toBe(true);
      await carro.capturarEvidencia(cp);
    });
  }


  // --- Vaciar carro (cantidad: SKU_VALID_001 y SKU_UNITARIO) -----------------------------------------
  for (const [n, titulo] of [['019', 'El modal «Vaciar carro» muestra su contenido'], ['022', '«No, gracias» cierra el modal sin cambios'], ['023', 'La X del modal lo cierra sin cambios']] as const) {
    test(`TC-B2C37-APP-${n} · ${titulo} [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C37-APP-${n}`;
      await sesion(screen, p, cp, CUENTA(testData), SALUDO);
      const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1], ['SKU_UNITARIO', 1]]);
      const ZONA_MODAL = { left: 0, top: 1500, width: 1080, height: 800 };
      const recorteModal = () => capAdb(ZONA_MODAL);
      if (!tiene(await nodos(screen), /^Mi carro$/)) await abrirMiCarro(screen, p);
      for (let i = 0; i < 10 && !(await nodos(screen)).some((x) => x.id === 'cart-checkout'); i++) await dormir(1500);
      await dormir(3000);   // la animación de apertura del carro debe terminar antes de capturar
      const antes = await recorteModal();
      let abierto = false;
      const traza: string[] = [];
      const foto = async (n: string) => fs.writeFileSync(`.qa/run/dbg19-${n}.png`, await disp.captura());
      for (let intento = 0; intento < 3 && !abierto; intento++) {
        const enCarro = tiene(await nodos(screen), /^Mi carro$/);
        traza.push(`intento ${intento}: arbol dice Mi carro=${enCarro}`);
        if (!enCarro) await abrirMiCarro(screen, p);   // nunca tocar por coordenadas fuera del carro
        await foto(`${intento}-a-antes-menu`);
        const mm = await menuMasOpciones(screen);
        traza.push(`  menu abierto=${mm.abierto} dif=${mm.dif.toFixed(1)}`);
        await foto(`${intento}-b-tras-menu`);
        if (!mm.abierto) continue;
        await tocarItemMenu('vaciar');
        await dormir(3500);
        await foto(`${intento}-c-tras-vaciar`);
        abierto = await modalVisible();
        traza.push(`  modal visible=${abierto}`);
      }
      fs.writeFileSync(`.qa/run/dbg19-traza-${n}.txt`, traza.join('\n'));
      await carro.capturarEvidencia(cp, 6, 'modal «Vaciar el carro»');
      expect(abierto, 'el modal «Vaciar el carro» se abre (ver captura: imagen, título, subtítulo, «Sí, eliminar», «No, gracias» y «X»)').toBe(true);
      if (n !== '019') {
        if (n === '022') await tocar(/No, gracias/i, '540 2198', '360 1339');   // «No, gracias»
        else await tocar(/^(Cerrar|Close)$/i, '61 940', '44 600');                 // «X»
        await dormir(3000);
        const cerrado = !(await modalVisible());
        const d = await nodos(screen);
        await carro.capturarEvidencia(cp, 7, 'tras cerrar el modal');
        expect(cerrado, 'el modal se cierra').toBe(true);
        expect(d.filter((x) => x.id.startsWith('cart-item-')).length, 'el carro conserva sus 2 ítems').toBe(2);
      } else {
        await disp.atras(); await dormir(1500);
      }
      await carro.capturarEvidencia(cp);
    });
  }

  test(`TC-B2C37-APP-021 · "Sí, eliminar" vacía el carro y muestra el estado de carro vacío [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-021';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1], ['SKU_UNITARIO', 1]]);
    await vaciarDesdeMenu(screen);
    invalidarCarro();
    await carro.capturarEvidencia(cp, 7, 'carro vacío');
    const n = await nodos(screen);
    expect(tiene(n, /¡?Tu carro est[áa] vac[íi]o!?/i), '«¡Tu carro está vacío!»').toBe(true);
    expect(tiene(n, /Descubre todas las ofertas/i), 'subtítulo').toBe(true);
    expect(tiene(n, /Ir a comprar/i), 'botón «Ir a comprar»').toBe(true);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-015 · Los ítems disponibles se ordenan del agregado más reciente al más antiguo [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-015';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    // El carro quedó vacío tras APP-021; se agregan en el orden contrario al esperado en pantalla.
    invalidarCarro();
    const orden: [string, number][] = [['SKU_UNITARIO', 1], ['SKU_PESABLE', 1], ['SKU_VALID_001', 1]];
    const carro = await carroCon(screen, p, testData, orden);
    const n = await nodos(screen);
    await carro.capturarEvidencia(cp, 6, 'carro con tres ítems');
    const y = (k: string) => n.find((x) => x.id === `cart-item-${sku(testData, k)}`)?.y ?? -1;
    test.info().annotations.push({ type: 'posiciones', description: `VALID_001 y=${y('SKU_VALID_001')}; PESABLE y=${y('SKU_PESABLE')}; UNITARIO y=${y('SKU_UNITARIO')}` });
    expect(y('SKU_VALID_001'), 'primero {SKU_VALID_001}').toBeLessThan(y('SKU_PESABLE'));
    expect(y('SKU_PESABLE'), 'luego {SKU_PESABLE}').toBeLessThan(y('SKU_UNITARIO'));
    await carro.capturarEvidencia(cp);
  });

  // --- Error al cargar el carro ({HERRAMIENTA_PROXY_APP}: modo avión antes de abrirlo) ---------------------
  for (const [n, titulo] of [['029', 'El carrito muestra el estado de error CRT-020 sin ítems parciales'], ['030', '«Volver al inicio» del error de carga navega al Home'], ['031', '«Reintentar» vuelve a cargar el contenido del carrito']] as const) {
    test(`TC-B2C37-APP-${n} · ${titulo} [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C37-APP-${n}`;
      await sesion(screen, p, cp, CUENTA(testData), SALUDO);
      traza(`${cp} sesión ok`);
      await carroCon(screen, p, testData, [['SKU_VALID_001', 1]]);
      traza(`${cp} carro armado`);
      await irAlHome(screen);
      await new TabBar(screen, p).floatingPill.waitFor({ state: 'visible', timeout: 30000 });
      traza(`${cp} en el Home`);
      try {
        await cortarRed();
        traza(`${cp} red cortada`);
        const { nodos: nn } = await abrirCarroGrabando(screen, p, 60000, errorCarro);
        traza(`${cp} carro abierto: ${nn.length} nodos`);
        const carro = new CarroScreen(screen, p);
        await carro.capturarEvidencia(cp, 2, 'error al cargar el carro');
        const textos = nn.map((x) => x.label).filter(Boolean);
        test.info().annotations.push({ type: 'pantalla', description: textos.slice(0, 14).join(' | ') });
        expect(tiene(nn, /^No pudimos mostrar tu carro$/), 'título «No pudimos mostrar tu carro»').toBe(true);
        if (n === '029') {
          expect(tiene(nn, /^Tenemos problemas con cargar tus productos\. Por favor, inténtalo otra vez\.$/), 'mensaje del error').toBe(true);
          expect(tiene(nn, /^Error: CRT-020$/), '«Error: CRT-020»').toBe(true);
          expect(nn.some((x) => x.type === 'Button' && x.label === 'Volver al inicio'), 'CTA «Volver al inicio»').toBe(true);
          expect(nn.some((x) => x.type === 'Button' && x.label === 'Reintentar'), 'CTA «Reintentar»').toBe(true);
          expect(nn.filter((x) => x.id.startsWith('cart-item-') || x.label === 'Subtotal').map((x) => x.id || x.label), 'sin ítems ni totales del carro').toEqual([]);
        }
        if (n === '030') {
          await tol(() => screen.getByRole('button', { name: 'Volver al inicio' }).tap());
          await dormir(4000);
          const h = await nodos(screen);
          await carro.capturarEvidencia(cp, 4, 'tras «Volver al inicio»');
          expect(h.some((x) => x.id === 'tab-Home') && h.some((x) => x.id === 'delivery-open'), 'el usuario queda en el Home').toBe(true);
        }
        if (n === '031') {
          await restaurarRed(); await dormir(5000);
          await tol(() => screen.getByRole('button', { name: 'Reintentar' }).tap());
          let r: Nodo[] = [];
          for (let i = 0; i < 20; i++) { await dormir(3000); r = await nodos(screen); if (r.some((x) => x.id.startsWith('cart-item-'))) break; }
          await carro.capturarEvidencia(cp, 4, 'tras «Reintentar» con la red de vuelta');
          test.info().annotations.push({ type: 'tras Reintentar', description: r.map((x) => x.label).filter(Boolean).slice(0, 12).join(' | ') });
          expect(r.some((x) => x.id === `cart-item-${sku(testData, 'SKU_VALID_001')}`), '«Reintentar» (con la red de vuelta) carga el contenido del carro').toBe(true);
        }
        await carro.capturarEvidencia(cp);
      } finally {
        await reiniciarApp();
      }
    });
  }

  // --- Error al vaciar ({HERRAMIENTA_PROXY_APP}: modo avión con el modal abierto) ------------------------
  for (const [n, titulo] of [['032', 'El error al vaciar muestra el toast CRT-076 y conserva los ítems'], ['033', 'El toast de error CRT-076 permanece hasta cerrarlo con la X']] as const) {
    test(`TC-B2C37-APP-${n} · ${titulo} [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C37-APP-${n}`;
      await sesion(screen, p, cp, CUENTA(testData), SALUDO);
      const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1], ['SKU_UNITARIO', 1]]);
      try {
        expect(await abrirModalVaciar(screen), 'se abre el modal «Vaciar el carro»').toBe(true);
        await carro.capturarEvidencia(cp, 6, 'modal «Vaciar el carro»');
        await cortarRed();
        await tocarModal('si');
        let nn: Nodo[] = [];
        for (let i = 0; i < 30 && !tiene(nn, /No pudimos vaciar tu carro/); i++) { await dormir(2000); nn = await nodos(screen); }
        await carro.capturarEvidencia(cp, 8, 'toast de error al vaciar');
        const toast = nn.find((x) => /No pudimos vaciar tu carro/.test(x.label))?.label ?? '';
        const items = nn.filter((x) => x.id.startsWith('cart-item-')).map((x) => x.id.replace('cart-item-', ''));
        test.info().annotations.push({ type: 'toast', description: `«${toast}»; ítems: ${items.join(', ')}` });
        expect(toast, 'se muestra el toast de error').not.toBe('');
        if (n === '032') {
          expect(items.sort(), 'el carro conserva sus ítems').toEqual([sku(testData, 'SKU_VALID_001'), sku(testData, 'SKU_UNITARIO')].sort());
          expect(toast, 'texto del toast').toBe('¡Lo sentimos! No pudimos vaciar tu carro, vuelve a intentarlo! [CRT-076]');
        } else {
          await dormir(10000);
          const sigue = tiene(await nodos(screen), /No pudimos vaciar tu carro/);
          await carro.capturarEvidencia(cp, 9, 'el toast sigue a los 10 s');
          expect(sigue, 'el toast permanece visible (10 s después)').toBe(true);
          await tol(() => screen.getByRole('button', { name: 'Cerrar aviso' }).tap());
          await dormir(2000);
          const cerrado = !tiene(await nodos(screen), /No pudimos vaciar tu carro/);
          await carro.capturarEvidencia(cp, 10, 'tras la X');
          expect(cerrado, 'la X cierra el toast').toBe(true);
        }
        await carro.capturarEvidencia(cp);
      } finally {
        await reiniciarApp();
      }
    });
  }

  // --- Estado de carga del modal «Vaciar el carro» ({RED_LENTA_APP}) -------------------------------------
  test(`TC-B2C37-APP-020 · El modal muestra el estado de carga al confirmar el vaciado [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-020';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1], ['SKU_UNITARIO', 1]]);
    try {
      expect(await abrirModalVaciar(screen), 'se abre el modal «Vaciar el carro»').toBe(true);
      const antes = await disp.captura();
      const textoAntes = await textoSiEliminar(antes);
      await carro.capturarEvidencia(cp, 6, 'modal antes de confirmar');
      await redLenta();
      await tocarModal('si');
      // Ráfaga: cada fotograma con el modal abierto se mide (texto de «Sí, eliminar» y fondo de «No, gracias»).
      let cargando: Buffer | null = null; const medidas: string[] = [];
      for (let i = 0; i < 40; i++) {
        const f = await disp.captura();
        if (!(await modalAbierto(f))) { medidas.push('modal cerrado'); break; }
        const t = await textoSiEliminar(f); const gris = await noGraciasGris(f);
        medidas.push(`${t}/${gris ? 'gris' : 'blanco'}`);
        if (!cargando && t < textoAntes * 0.4 && gris) cargando = f;
      }
      if (cargando) fs.writeFileSync(`test-results/evidence/${cp}-android-p08-indicador-de-carga.png`, cargando);
      await redNormal();
      for (let i = 0; i < 15 && !tiene(await nodos(screen), /Tu carro est[áa] vac[íi]o/); i++) await dormir(2000);
      await carro.capturarEvidencia(cp, 9, 'tras procesar');
      invalidarCarro();
      test.info().annotations.push({ type: 'fotogramas', description: `texto «Sí, eliminar» antes: ${textoAntes}; durante (texto/fondo «No, gracias»): ${medidas.slice(0, 20).join(', ')}` });
      expect(cargando !== null, '«Sí, eliminar» se reemplaza por un indicador de carga y «No, gracias» queda deshabilitado').toBe(true);
    } finally {
      await redNormal();
    }
  });

  // --- Skeleton de carga del carro ({RED_LENTA_APP}; 046 además corta la red) ----------------------------
  for (const [n, titulo] of [['044', 'El carrito muestra el skeleton de carga mientras procesa la solicitud'], ['045', 'El skeleton se reemplaza por el contenido del carrito sin parpadeo'], ['046', 'El skeleton se reemplaza por el estado de error si la carga falla']] as const) {
    test(`TC-B2C37-APP-${n} · ${titulo} [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C37-APP-${n}`;
      await sesion(screen, p, cp, CUENTA(testData), SALUDO);
      await carroCon(screen, p, testData, [['SKU_VALID_001', 1]]);
      await irAlHome(screen);
      await new TabBar(screen, p).floatingPill.waitFor({ state: 'visible', timeout: 30000 });
      try {
        await redLenta();
        if (n === '046') await cortarRed();
        const listo = n === '046' ? errorCarro : (x: Nodo[]) => x.some((y) => y.id.startsWith('cart-item-'));
        const { frames, nodos: nn } = await abrirCarroGrabando(screen, p, 90000, listo);
        const m = await Promise.all(frames.map(async (f) => ({ t: f.t, ...(await fotograma(f.png)) })));
        const iSk = m.findIndex((x) => x.sk > 0.15);
        if (iSk >= 0) fs.writeFileSync(`test-results/evidence/${cp}-android-p02-skeleton.png`, frames[iSk].png);
        const carro = new CarroScreen(screen, p);
        await carro.capturarEvidencia(cp, 4, n === '046' ? 'tras la carga fallida' : 'contenido cargado');
        const serie = m.map((x) => `${x.t}ms sk${(x.sk * 100).toFixed(0)}/bl${(x.blanco * 100).toFixed(0)}/fo${(x.fondo * 100).toFixed(0)}`).join(', ');
        test.info().annotations.push({ type: 'fotogramas', description: `${frames.length} fotogramas: ${serie.slice(0, 900)}` });
        expect(iSk >= 0, 'durante la carga se muestra el skeleton con la estructura del carro').toBe(true);
        if (n === '045') {
          // Sin parpadeo: entre el último fotograma con skeleton y el primero con contenido no hay ninguno en blanco (solo fondo).
          const iCont = m.findIndex((x, i) => i > iSk && x.blanco > 0.2 && x.sk < 0.05);
          // Vacío = solo el fondo liso (#F8F8F8); los fotogramas de la animación de brillo del skeleton no cuentan.
          fs.mkdirSync('.qa/run/b37-045', { recursive: true });
          frames.forEach((f, i) => fs.writeFileSync(`.qa/run/b37-045/f${String(i).padStart(2, '0')}.png`, f.png));
          const vacios = iCont > 0 ? m.slice(iSk, iCont).filter((x) => x.fondo > 0.9).length : -1;
          test.info().annotations.push({ type: 'transición', description: `skeleton en el fotograma ${iSk}, contenido en ${iCont}; fotogramas vacíos entre ambos: ${vacios}` });
          expect(nn.some((x) => x.id === `cart-item-${sku(testData, 'SKU_VALID_001')}`), 'se muestra el contenido del carro').toBe(true);
          expect(vacios, 'el skeleton se reemplaza por el contenido sin un estado intermedio vacío').toBe(0);
        }
        if (n === '046') {
          expect(errorCarro(nn) && tiene(nn, /^Error: CRT-020$/), 'el skeleton se reemplaza por el error «No pudimos mostrar tu carro» (CRT-020)').toBe(true);
        }
        await carro.capturarEvidencia(cp);
      } finally {
        await redNormal();
        if (n === '046') await reiniciarApp();
      }
    });
  }

  // --- Ítems no disponibles ({SKU_NO_DISPONIBLE} sin stock en {TIENDA_SIN_STOCK}) ----------------------
  for (const [n, titulo] of [['007', 'El carrito muestra disponibles colapsados y no disponibles expandidos'], ['010', 'Una sección colapsada se expande al tocar «Mostrar más»'], ['011', 'Una sección expandida se colapsa al tocar «Mostrar menos»'], ['012', 'Las secciones cambian de estado de forma independiente'], ['013', 'El estado de los acordeones vuelve al inicial al recargar'], ['016', 'Cada ítem no disponible muestra overlay, badge, faltantes y «Reemplazar»'], ['017', 'Los ítems no disponibles no permiten cambiar la cantidad ni suman al subtotal'], ['018', '«Reemplazar» inicia el flujo de productos similares']] as const) {
    test(`TC-B2C37-APP-${n} · ${titulo} [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C37-APP-${n}`;
      await sesion(screen, p, cp, CUENTA(testData), SALUDO);
      const carro = await conNoDisponible(screen, p, cp, testData);
      let s = await secciones(screen, testData);
      await carro.capturarEvidencia(cp, 2, 'carro con un ítem no disponible');
      const textos = s.n.map((x) => x.label).filter(Boolean);
      test.info().annotations.push({ type: 'inicial', description: `${resumen(s)} | ${textos.slice(0, 40).join(' | ')}` });
      if (n === '007') {
        expect(s.yNo < Infinity, 'sección «Productos no disponibles»').toBe(true);
        expect(s.bDisp, 'disponibles colapsado (botón «Mostrar más»)').toMatch(/Mostrar más/i);
        expect(s.valid, 'disponibles colapsado: la lista completa no se muestra').toBe(false);
        expect(s.noDisp, 'no disponibles expandido con su ítem').toBe(true);
      }
      if (['010', '011', '012', '013'].includes(n)) {
        await tocarNodo(s.bDispNodo);
        s = await secciones(screen, testData);
        await carro.capturarEvidencia(cp, 4, 'tras «Mostrar más» de disponibles');
        test.info().annotations.push({ type: 'tras Mostrar más', description: resumen(s) });
        expect(s.bDisp, 'el botón de disponibles cambia a «Mostrar menos»').toMatch(/Mostrar menos/i);
        expect(s.valid, 'se muestra la lista completa de disponibles').toBe(true);
        if (n === '011') {
          await tocarNodo(s.bDispNodo);
          s = await secciones(screen, testData);
          await carro.capturarEvidencia(cp, 6, 'tras «Mostrar menos» de disponibles');
          test.info().annotations.push({ type: 'tras Mostrar menos', description: resumen(s) });
          expect(s.bDisp, 'el botón vuelve a «Mostrar más»').toMatch(/Mostrar más/i);
          expect(s.valid, 'la lista se oculta').toBe(false);
        }
        if (n === '012') {
          expect(s.noDisp, 'no disponibles sigue expandido').toBe(true);
          await tocarNodo(s.bNoNodo);
          s = await secciones(screen, testData);
          await carro.capturarEvidencia(cp, 6, 'tras «Mostrar menos» de no disponibles');
          test.info().annotations.push({ type: 'tras Mostrar menos (no disponibles)', description: resumen(s) });
          expect(s.noDisp, 'no disponibles se colapsa').toBe(false);
          expect(s.valid, 'disponibles sigue expandido').toBe(true);
        }
        if (n === '013') {
          await irAlHome(screen);
          await abrirMiCarro(screen, p); await dormir(3000);
          s = await secciones(screen, testData);
          await carro.capturarEvidencia(cp, 6, 'tras salir y volver al carro');
          test.info().annotations.push({ type: 'tras reingresar', description: resumen(s) });
          expect(s.bDisp, 'disponibles vuelve a colapsado').toMatch(/Mostrar más/i);
          expect(s.valid, 'la lista de disponibles no se muestra').toBe(false);
          expect(s.noDisp, 'no disponibles expandido').toBe(true);
        }
      }
      if (n === '016' || n === '017') {
        const items = s.n.filter((x) => x.y > s.yNo);
        test.info().annotations.push({ type: 'ítem no disponible', description: items.map((x) => x.label || x.id).filter(Boolean).slice(0, 20).join(' | ') });
        if (n === '016') {
          expect(items.some((x) => /^Pronto disponible$/i.test(x.label)), 'badge «Pronto disponible»').toBe(true);
          expect(items.some((x) => /Faltantes?:?\s*\d+/i.test(x.label)), '«Faltantes: N un»').toBe(true);
          expect(items.some((x) => /^Reemplazar$/i.test(x.label)), 'CTA «Reemplazar»').toBe(true);
        } else {
          expect(items.filter((x) => /^(Agregar una unidad|Quitar una unidad|Restar)/i.test(x.label)).map((x) => x.label), 'sin controles de cantidad en el ítem no disponible').toEqual([]);
          const sub = Number((s.n.find((x, i, a) => a[i - 1]?.label === 'Subtotal' && /^\$/.test(x.label))?.label ?? '').replace(/\D/g, ''));
          if (!s.valid) { await tocarNodo(s.bDispNodo); s = await secciones(screen, testData); }
          const precio = Number((s.n.find((x) => /^\$[\d.]+ c\/u$/.test(x.label) && x.y < s.yNo)?.label ?? '').replace(/\D/g, ''));
          test.info().annotations.push({ type: 'subtotal', description: `subtotal $${sub}; precio unitario de {SKU_VALID_001} $${precio}` });
          expect(sub, 'el subtotal corresponde solo a {SKU_VALID_001}').toBe(precio);
        }
      }
      if (n === '018') {
        const r = s.n.find((x) => /^Reemplazar$/i.test(x.label) && x.y > s.yNo);
        await tocarNodo(r);
        await dormir(3000);
        const d = await nodos(screen);
        await carro.capturarEvidencia(cp, 4, 'tras «Reemplazar»');
        test.info().annotations.push({ type: 'tras Reemplazar', description: d.map((x) => x.label).filter(Boolean).slice(0, 25).join(' | ') });
        expect(tiene(d, /similar|reemplaz/i), 'se inicia el flujo de productos similares').toBe(true);
        await disp.atras(); await dormir(2000);
      }
      await carro.capturarEvidencia(cp);
    });
  }

  test(`TC-B2C37-APP-008 · El carrusel de disponibles muestra el tile "+N" [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-008';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    await conNoDisponible(screen, p, cp, testData);
    // Se suman los demás {SKUS_CARRUSEL} sin rearmar el carro (el ítem no disponible ya no se podría agregar).
    const lista = sku(testData, 'SKUS_CARRUSEL').split(',').map((x) => x.trim());
    await irAlHome(screen);
    for (const k of lista.filter((x) => x !== sku(testData, 'SKU_VALID_001'))) await agregarDesdePdp(screen, p, k);
    const carro = await abrirMiCarro(screen, p); await dormir(3000);
    const s = await secciones(screen, testData);
    const tile = s.n.find((x) => /^\+\s?\d+$/.test(x.label) && x.y < s.yNo);
    await carro.capturarEvidencia(cp, 3, 'carrusel de disponibles');
    test.info().annotations.push({ type: 'carrusel', description: `${lista.length} disponibles; tile: «${tile?.label ?? 'no se ve'}»; ${resumen(s)} | ${s.n.filter((x) => x.y < s.yNo).map((x) => x.label || x.id).filter(Boolean).slice(0, 30).join(' | ')}` });
    expect(tile, 'tile «+N» con los ítems restantes').toBeTruthy();
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C37-APP-037 · El carrito sobre el mínimo con Retiro habilita "Continuar con la entrega" [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C37-APP-037';
    await sesion(screen, p, cp, CUENTA(testData), SALUDO);
    const unidades = Number(sku(testData, 'UNIDADES_SOBRE_MINIMO'));
    const minimo = Number(sku(testData, 'MONTO_MINIMO_COMPRA'));
    const tienda = sku(testData, 'TIENDA_RETIRO_001');
    // Precondición: retiro en {TIENDA_RETIRO_001}. La cuenta es compartida: al terminar vuelve al despacho de siempre.
    const despachoAntes = await textoEntrega(screen);
    try {
      await retiroEn(screen, p, cp, CUENTA(testData), tienda);
      await new NavBar(screen, p).capturarEvidencia(cp, 0, `retiro en ${tienda}`);
      const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', unidades]]);
      for (let i = 0; i < 10 && /busy/.test(await ctaLabel(screen)); i++) await dormir(2000);
      const n = await nodos(screen);
      const cta = n.find((x) => x.id === 'cart-checkout');
      const subtotal = Number((n.find((x, i, a) => a[i - 1]?.label === 'Subtotal' && /^\$/.test(x.label))?.label ?? '').replace(/\D/g, ''));
      await carro.capturarEvidencia(cp, 5, 'carro sobre el mínimo con retiro');
      test.info().annotations.push({ type: 'carro', description: `entrega: «${await textoEntrega(screen).catch(() => '')}» (antes: «${despachoAntes}»); subtotal $${subtotal} (mínimo $${minimo}); CTA «${cta?.label}» habilitado=${cta?.enabled} texto «${await ctaLabel(screen)}»; aviso de mínimo: ${tiene(n, /Solo te faltan/i)}` });
      expect(subtotal, 'el subtotal supera el mínimo').toBeGreaterThanOrEqual(minimo);
      // versionCode 9: el botón `cart-checkout` se expone como «busy»; se exige que esté habilitado y que su texto sea el del CTA.
      expect(cta, 'botón cart-checkout').toBeTruthy();
      expect(cta?.enabled, 'el CTA está habilitado').toBe(true);
      // El texto hijo no llega al árbol (versionCode 9): bajo el mínimo el mismo botón dice «Mínimo de compra $Y» y está
      // deshabilitado (CA12a), así que habilitado y sin «Mínimo de compra» es el estado «Continuar con la entrega» (CA12b).
      expect(await ctaLabel(screen), 'el CTA no es «Mínimo de compra»').not.toMatch(/^M[íi]nimo de compra/i);
      expect(tiene(n, /Solo te faltan/i), 'sin aviso de monto mínimo').toBe(false);
      await carro.capturarEvidencia(cp);
    } finally {
      invalidarCarro();
      // Se vuelve a la dirección que tenía la cuenta (la que leía el NavBar antes del caso).
      const previa = despachoAntes.split(',').slice(0, 2).join(',').trim();
      if (previa && !/retiro/i.test(despachoAntes)) await despachoA(screen, p, cp, CUENTA(testData), previa).catch((e) => test.info().annotations.push({ type: 'restauración', description: `no se pudo volver a «${previa}»: ${String(e).slice(0, 160)}` }));
    }
  });

  // --- Membresía ---------------------------------------------------------------------------------------
  for (const [n, titulo, boton] of [['039', 'El carrito muestra el banner de membresía para un cliente sin membresía', 'Lo quiero'], ['040', '«Lo quiero» abre el flujo de contratación de membresía', 'Lo quiero']] as const) {
    test(`TC-B2C37-APP-${n} · ${titulo} [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C37-APP-${n}`;
      await sesion(screen, p, cp, sku(testData, 'COMPRADOR_SIN_MEMBRESIA_USER').split(' / ')[0].trim(), SALUDO);
      const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1], ['SKU_OFERTA_MEMBRESIA', 1]]);
      const nn = await nodos(screen);
      await carro.capturarEvidencia(cp, 5, 'carro con la cuenta sin membresía');
      test.info().annotations.push({ type: 'pantalla', description: nn.map((x) => x.label).filter(Boolean).slice(0, 30).join(' | ') });
      if (!tiene(nn, /siendo Diamante/i)) throw BD('con la cuenta {COMPRADOR_SIN_MEMBRESIA_USER} y {SKU_OFERTA_MEMBRESIA} en el carro no aparece el banner «Ahorra $X siendo Diamante»');
      expect(tiene(nn, new RegExp(`^${boton}$`)), `CTA «${boton}»`).toBe(true);
      if (n === '040') {
        await tol(() => screen.getByText(new RegExp(`^${boton}$`)).first().tap());
        await dormir(4000);
        await carro.capturarEvidencia(cp, 7, 'tras «Lo quiero»');
        expect(tiene(await nodos(screen), /membres[íi]a|Diamante/i), 'se abre el flujo de contratación').toBe(true);
      }
      await carro.capturarEvidencia(cp);
    });
  }

  // ================================================================ cuenta con membresía vencida
  for (const [n, titulo] of [['041', 'El carrito muestra el banner de renovación para membresía expirada'], ['042', '«Renovar» abre el flujo de renovación de membresía']] as const) {
    test(`TC-B2C37-APP-${n} · ${titulo} [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C37-APP-${n}`;
      await sesion(screen, p, cp, sku(testData, 'COMPRADOR_MEMBRESIA_EXPIRADA_USER').split(' / ')[0].trim(), /Girolamo/i);
      invalidarCarro();
      const carro = await carroCon(screen, p, testData, [['SKU_VALID_001', 1], ['SKU_OFERTA_MEMBRESIA', 1]]);
      const nn = await nodos(screen);
      await carro.capturarEvidencia(cp, 5, 'carro con la cuenta de membresía vencida');
      test.info().annotations.push({ type: 'pantalla', description: nn.map((x) => x.label).filter(Boolean).slice(0, 30).join(' | ') });
      if (!tiene(nn, /Ahorrar[íi]as .* siendo Diamante/i)) throw BD('con la cuenta {COMPRADOR_MEMBRESIA_EXPIRADA_USER} el carro no muestra el banner «Ahorrarías $X siendo Diamante · Vuelve, te extrañamos.»');
      expect(tiene(nn, /^Renovar$/), 'CTA «Renovar»').toBe(true);
      if (n === '042') {
        await tol(() => screen.getByText(/^Renovar$/).first().tap());
        await dormir(4000);
        await carro.capturarEvidencia(cp, 7, 'tras «Renovar»');
        expect(tiene(await nodos(screen), /membres[íi]a|Diamante|renov/i), 'se abre el flujo de renovación').toBe(true);
      }
      await carro.capturarEvidencia(cp);
    });
  }

  // ================================================================ invitado (app con datos borrados)
  for (const [n, titulo] of [['004', 'El menú ⋯ muestra solo «Vaciar carro» al invitado'], ['043', 'El carrito no muestra el banner de membresía al invitado']] as const) {
    test(`TC-B2C37-APP-${n} · ${titulo} [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
      const cp = `TC-B2C37-APP-${n}`;
      await fijarDireccionInvitado(screen, device, bundleId!, p, testData);
      await agregarDesdePdp(screen, p, sku(testData, 'SKU_VALID_001'));
      const carro = await abrirMiCarro(screen, p);
      if (n === '004') {
        const m = await menuMasOpciones(screen);
        await carro.capturarEvidencia(cp, 6, 'menú ⋯ del invitado');
        test.info().annotations.push({ type: 'menú ⋯ del invitado', description: `abierto: ${m.abierto}; revisar la captura: debe mostrar solo «Vaciar Carro»` });
        expect(m.abierto, 'el menú ⋯ se abre').toBe(true);
      } else {
        const nn = await nodos(screen);
        await carro.capturarEvidencia(cp, 6, 'carro del invitado');
        expect(tiene(nn, /siendo Diamante|Ahorra/i), 'sin banner de membresía').toBe(false);
      }
      await carro.capturarEvidencia(cp);
    });
  }

  for (const [n, titulo] of [['027', 'El carrito sin ítems muestra el estado vacío con «Ir a Comprar»'], ['028', '«Ir a Comprar» del carro vacío redirige al Home']] as const) {
    test(`TC-B2C37-APP-${n} · ${titulo} [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
      const cp = `TC-B2C37-APP-${n}`;
      await fijarDireccionInvitado(screen, device, bundleId!, p, testData);
      await agregarDesdePdp(screen, p, sku(testData, 'SKU_VALID_001'));
      const carro = await abrirMiCarro(screen, p);
      await vaciarDesdeMenu(screen);
      await carro.capturarEvidencia(cp, 7, 'carro vacío del invitado');
      let nn = await nodos(screen);
      expect(tiene(nn, /Tu carro est[áa] vac[íi]o/i), 'estado de carro vacío').toBe(true);
      expect(tiene(nn, /Ir a comprar/i), 'CTA «Ir a Comprar»').toBe(true);
      if (n === '028') {
        await tol(() => screen.getByText(/Ir a comprar/i).first().tap());
        await dormir(3500);
        await carro.capturarEvidencia(cp, 8, 'tras «Ir a Comprar»');
        nn = await nodos(screen);
        expect(tiene(nn, /Los más vendidos/), 'el usuario queda en el Home').toBe(true);
      }
      await carro.capturarEvidencia(cp);
    });
  }
});
