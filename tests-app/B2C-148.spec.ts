import * as fs from 'fs';
import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import { NavBar } from './pages/NavBar';
import { TabBar } from './pages/TabBar';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { DatosEntregaScreen, type NodoEntrega } from './pages/DatosEntregaScreen';
import { tolerante } from './support/tolerante';
import { visibleEn } from './support/entregaApp';
import { nodos, tiene, sesion, esperarCodigo, ingresarCodigo, escribirTexto } from './support/sesionOtp';
import { asegurarApp } from './support/appLista';
import { cortarRed, restaurarRed } from './support/redApp';
import * as disp from './support/dispositivo';
import { AMBAS } from './support/plataformaApp';

/**
 * B2C-148 — Cambio de fecha y horario en «Datos de entrega» (Mis Envíos), app nativa, build v1.0.1.
 *
 * Precondición común (se arma en cada test() y se reutiliza si ya está): sesión con {USER_AUTH_001},
 * el carro con exactamente {SKU_VALID_001} × {UNIDADES_SOBRE_MINIMO} (subtotal ≥ {MONTO_MINIMO_COMPRA})
 * y despacho a {DIRECCION_DESPACHO_001} (001-003) o retiro en {TIENDA_RETIRO_001} (004-006). Pasar a
 * retiro pide OTP («Autenticación requerida»), por eso los de despacho van primero.
 *
 * 003/006: el error al guardar la ventana se provoca con {HERRAMIENTA_PROXY_APP} = modo avión del
 * emulador por adb, justo antes de tocar el horario (la request de {VENTANA_API_ENDPOINT} falla).
 */
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));
const localidad = (t: string) => t.replace(/^unimarc\s+/i, '').replace(/\s+[IVX]+$/, '');
const monto = (s: string) => Number(String(s).replace(/[^\d]/g, '')) || 0;
const rango = (label: string) => label.match(/\d{2}:\d{2} - \d{2}:\d{2}/)?.[0] ?? '';
const precondicion = (cond: unknown, falta: string) => { if (!cond) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${falta}`); };

/** Captura rápida por adb (screencap): los toasts duran ~4 s y `screen.screenshot()` tarda 1-3 s. */
async function capRapida(cp: string, paso: number, etiqueta: string): Promise<void> {
  fs.mkdirSync('test-results/evidence', { recursive: true });
  const slug = etiqueta.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  fs.writeFileSync(`test-results/evidence/${cp}-${disp.plataforma()}-p${String(paso).padStart(2, '0')}-${slug}.png`, await disp.captura());
}

/** Costo del horario: el primer monto que sigue al RadioButton del horario en el árbol. */
function costoDe(n: NodoEntrega[], id: string): number {
  const i = n.findIndex((x) => x.id === id);
  if (i < 0) return 0;
  const siguientes = n.slice(i + 1);
  const fin = siguientes.findIndex((x) => /^slot-/.test(x.id) || x.label === 'Subtotal');
  return monto((fin < 0 ? siguientes : siguientes.slice(0, fin)).find((x) => /^\$[\d.]+$/.test(x.label))?.label ?? '');
}

interface Lectura { t: number; e: ReturnType<typeof DatosEntregaScreen.estado>; n: NodoEntrega[] }
/** Lee el árbol en bucle durante `ms` desde `t0`; al ver `toast` por primera vez llama a `alVer`. */
async function vigilar(entrega: DatosEntregaScreen, t0: number, ms: number, toast?: RegExp, alVer?: () => Promise<void>, hasta?: (e: Lectura['e']) => boolean): Promise<Lectura[]> {
  const out: Lectura[] = [];
  let visto = false;
  while (Date.now() - t0 < ms) {
    const n = await entrega.nodos().catch(() => [] as NodoEntrega[]);
    if (!n.length) continue;
    const e = DatosEntregaScreen.estado(n);
    out.push({ t: Date.now() - t0, e, n });
    if (toast && !visto && e.textos.some((x) => toast.test(x))) { visto = true; if (alVer) await alVer(); }
    if (hasta && hasta(e)) break;
  }
  return out;
}

async function irAHome(screen: Screen): Promise<void> {
  for (let i = 0; i < 6 && !(await screen.getByTestId('tab-Home').isVisible().catch(() => false)); i++) { await tol(() => disp.volver()); await pausa(1500); }
  await tol(() => screen.getByTestId('tab-Home').tap());
  await pausa(3000);
}

/** Vacía el carro de la cuenta (eliminar / quitar una unidad hasta «carro vacío»). */
async function vaciarCarro(screen: Screen): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const b = screen.getByRole('button', { name: /^(eliminar( |$)|quitar una unidad)/i }).first();
    if (!(await b.isVisible().catch(() => false))) { if (tiene(await nodos(screen), /carro est[aá] vac[ií]o/i) || i > 6) break; await pausa(2500); continue; }
    await tol(() => b.tap()).catch(() => {});
    await pausa(2000);
  }
}

/** Deja el carro con exactamente `n` unidades del SKU (y nada más) y vuelve a la Home. */
async function prepararCarro(screen: Screen, p: any, sku: string, n: number): Promise<void> {
  const tabs = new TabBar(screen, p);
  await irAHome(screen);
  if (await visibleEn(tabs.floatingPill, 8000)) {
    await tol(() => tabs.tapFloatingPill());
    await tol(() => screen.getByTestId('cart-checkout').waitFor({ state: 'visible', timeout: 30000 }));
    await pausa(2500);
    const nn = await nodos(screen);
    const items = nn.filter((x) => /^cart-item-/.test(x.id));
    const cant = nn.find((x) => x.id === `cart-quantity-${sku}`)?.label ?? '';
    if (items.length === 1 && new RegExp(`^${n} un`).test(cant)) { await irAHome(screen); return; }
    await vaciarCarro(screen);
    await irAHome(screen);
  }
  await tol(() => tabs.tapBuscar());
  const campo = screen.getByTestId('product-search');
  await tol(() => campo.waitFor({ state: 'visible', timeout: 20000 }));
  await tol(() => campo.tap());
  await escribirTexto(campo, sku);
  await disp.tecla('enter');
  const agregar = screen.getByTestId(`product-add-${sku}`);
  precondicion(await visibleEn(agregar, 30000), `{SKU_VALID_001} (${sku}) no tiene «Agregar» en la búsqueda de la app (sin stock en la tienda de la cuenta)`);
  await tol(() => agregar.tap());
  const mas = screen.getByTestId(`product-increment-${sku}`);
  await tol(() => mas.waitFor({ state: 'visible', timeout: 20000 }));
  for (let u = 1; u < n; u++) { await tol(() => mas.tap()); await pausa(1200); }
  await pausa(2500);
  const pill = (await tabs.floatingPill.getText().catch(() => '')) || '';
  const etiqueta = (await nodos(screen)).find((x) => x.id === 'cart-open')?.label ?? pill;
  precondicion(new RegExp(`${n} unidades`).test(etiqueta), `el carro no quedó con ${n} unidades de ${sku} («${etiqueta}»)`);
  await irAHome(screen);
}

/** Carro → «Continuar con la entrega» → «Continuar» en sugeridos → «Datos de entrega» cargada. */
async function irADatosDeEntrega(screen: Screen, p: any, minimo: number): Promise<DatosEntregaScreen> {
  const tabs = new TabBar(screen, p);
  await tol(() => tabs.tapFloatingPill());
  const checkout = screen.getByTestId('cart-checkout');
  await tol(() => checkout.waitFor({ state: 'visible', timeout: 30000 }));
  await pausa(3000);
  const nn = await nodos(screen);
  const iSub = nn.findIndex((x) => x.label === 'Subtotal');
  const sub = monto(nn.slice(iSub + 1).find((x) => /^\$[\d.]+$/.test(x.label))?.label ?? '');
  precondicion(sub >= minimo, `subtotal del carro $${sub} menor que {MONTO_MINIMO_COMPRA} $${minimo}`);
  await tol(() => screen.getByText(/Continuar con la entrega/).first().tap());
  await pausa(5000);
  if (await visibleEn(screen.getByText(/Que no se te olviden/), 8000)) {
    await tol(() => screen.getByRole('button', { name: 'Continuar' }).last().tap());
  }
  const entrega = new DatosEntregaScreen(screen, p);
  await tol(() => entrega.ventanaConfirmada.waitFor({ state: 'visible', timeout: 45000 }));
  await pausa(2500);
  return entrega;
}

/** Cambia a retiro en la tienda (pide OTP) y responde los avisos que siguen. */
async function pasarARetiro(screen: Screen, p: any, cp: string, correo: string, tienda: string): Promise<void> {
  await irAHome(screen);
  await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
  const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  await tol(() => modal.pestanaRetiro.tap());
  await tol(() => modal.tituloSeleccionTienda.waitFor({ state: 'visible', timeout: 30000 }));
  await pausa(2500);
  const desde = new Date(Date.now() - 30000);
  await modal.elegirTienda(tienda, localidad(tienda));
  let otpHecho = false;
  for (let i = 0; i < 20; i++) {
    const n = await nodos(screen);
    // El aviso «Algunos productos podrían agotarse» queda en el árbol detrás de «Autenticación requerida»:
    // primero el OTP, y el botón del aviso solo si de verdad está visible.
    if (tiene(n, /Autenticaci[oó]n requerida/) && !otpHecho) { await ingresarCodigo(screen, await esperarCodigo(cp, correo, desde)); otpHecho = true; await pausa(4000); continue; }
    const si = screen.getByRole('button', { name: /S[ií], continuar/ });
    if (tiene(n, /Algunos productos podr[ií]an agotarse/) && (await si.isVisible().catch(() => false))) { await si.tap().catch(() => {}); await pausa(4000); continue; }
    if (tiene(n, /^Ahora no$/)) { await tol(() => screen.getByText('Ahora no').tap()); await pausa(3000); continue; }
    if (await screen.getByTestId('tab-Home').isVisible().catch(() => false) && i > 2) break;
    await pausa(2500);
  }
}

/** Sesión + carro + modo de entrega del caso, y deja «Datos de entrega» abierta. */
async function precondiciones(screen: Screen, p: any, testData: any, cp: string, modo: 'despacho' | 'retiro'): Promise<DatosEntregaScreen> {
  const correo = token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
  const sku = token(testData, 'SKU_VALID_001')!;
  const n = Number(token(testData, 'UNIDADES_SOBRE_MINIMO'));
  const minimo = Number(token(testData, 'MONTO_MINIMO_COMPRA'));
  await asegurarApp(screen);
  await sesion(screen, p, cp, correo, /Karl|Comprador/i);
  await prepararCarro(screen, p, sku, n);
  let entrega = await irADatosDeEntrega(screen, p, minimo);
  let e = DatosEntregaScreen.estado(await entrega.nodos());
  const esRetiro = e.textos.some((x) => /^Retirar[aá]s? tu compra en/i.test(x));
  if (modo === 'retiro') {
    const tienda = token(testData, 'TIENDA_RETIRO_001')!;
    if (!esRetiro || !new RegExp(localidad(tienda), 'i').test(e.destino + e.textos.join(' '))) {
      await pasarARetiro(screen, p, cp, correo, tienda);
      await prepararCarro(screen, p, sku, n);
      entrega = await irADatosDeEntrega(screen, p, minimo);
      e = DatosEntregaScreen.estado(await entrega.nodos());
    }
    precondicion(e.textos.some((x) => /^Retirar[aá]s? tu compra en/i.test(x)), `la página no quedó en retiro en ${tienda}`);
  } else {
    const dir = token(testData, 'DIRECCION_DESPACHO_001')!;
    precondicion(!esRetiro && e.destino.startsWith(dir.split(',')[0]), `despacho a ${dir} no configurado (la página muestra «${e.destino}»)`);
  }
  precondicion(e.horarios.length > 1, 'la fecha confirmada no ofrece otro horario para elegir');
  return entrega;
}

test.describe.configure({ timeout: 1200000 });
for (const PLATAFORMA of AMBAS) test.describe(`B2C-148 — Cambio de fecha y horario en Datos de entrega (${PLATAFORMA})`, { tag: '@otp' }, () => {
  for (const [modo, nFecha, nHorario, nError, palabra] of [['despacho', '001', '002', '003', 'despacho'], ['retiro', '004', '005', '006', 'retiro']] as const) {
    const etiquetaFecha = modo === 'despacho' ? 'Fecha de entrega' : 'Fecha de retiro';

    test(`TC-B2C148-APP-${nFecha} · En ${modo} cambiar solo la fecha refresca los horarios sin confirmar la ventana [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C148-APP-${nFecha}`;
      const entrega = await precondiciones(screen, p, testData, cp, modo);
      const n0 = await entrega.nodos();
      const e0 = DatosEntregaScreen.estado(n0);
      await entrega.capturarEvidencia(cp, 4, `Datos de entrega con ${e0.confirmada}`);
      const otro = e0.dias.find((d) => /^Seleccionar d[ií]a/.test(d.label));
      precondicion(otro, 'no hay otra fecha disponible en el selector de días');
      const fecha = otro!.id.replace(/^day-/, '');
      await tol(() => entrega.dia(fecha).tap());
      const lecturas = await vigilar(entrega, Date.now(), 4500);
      const e1 = DatosEntregaScreen.estado(await entrega.nodos());
      await entrega.capturarEvidencia(cp, 5, `horarios de ${otro!.label.replace(/^Seleccionar d[ií]a: /, '')}`);
      test.info().annotations.push({ type: 'observado', description: `antes: «${e0.confirmada}», subtotal ${e0.subtotal}; después: día «${e1.diaElegido?.label}», horarios ${e1.horarios.map((h) => h.label).join(' | ')}; «${e1.confirmada}», subtotal ${e1.subtotal}; loader visto: ${lecturas.some((l) => l.e.cargando)}` });
      expect.soft(e1.diaElegido?.id, 'la fecha tocada queda seleccionada').toBe(`day-${fecha}`);
      expect.soft(e1.horarios.length, 'se muestran horarios de la nueva fecha').toBeGreaterThan(0);
      expect.soft(e1.horarios.map((h) => DatosEntregaScreen.fechaDelHorario(h.id)).filter((f) => f !== fecha), `todos los horarios son del ${fecha}`).toEqual([]);
      expect.soft(e1.horarios.filter((h) => /^Horario seleccionado/.test(h.label)).length, 'un horario destacado por defecto').toBe(1);
      expect.soft(lecturas.some((l) => l.e.cargando), 'no hay loader al cambiar solo la fecha').toBe(false);
      expect.soft(e1.confirmada, `«${etiquetaFecha}» no cambia`).toBe(e0.confirmada);
      if (modo === 'despacho') expect.soft(e1.subtotal, 'el subtotal no cambia').toBe(e0.subtotal);
      expect.soft(e1.irAPagarHabilitado, '«Ir a pagar» sigue habilitado').toBe(true);
      await entrega.capturarEvidencia(cp);
    });

    test(`TC-B2C148-APP-${nHorario} · En ${modo} elegir otro horario lo guarda y muestra el toast de confirmación [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C148-APP-${nHorario}`;
      const entrega = await precondiciones(screen, p, testData, cp, modo);
      const n0 = await entrega.nodos();
      const e0 = DatosEntregaScreen.estado(n0);
      await entrega.capturarEvidencia(cp, 4, `Datos de entrega con ${e0.confirmada}`);
      const otro = e0.horarios.find((h) => /^Seleccionar horario/.test(h.label))!;
      const nuevo = rango(otro.label);
      const costoViejo = e0.horarioElegido ? costoDe(n0, e0.horarioElegido.id) : 0;
      const costoNuevo = costoDe(n0, otro.id);
      const textoToast = new RegExp(`La fecha de ${palabra} ha sido actualizada correctamente`);
      const t0 = Date.now();
      await tol(() => entrega.horario(otro.id).tap());
      let tToast = -1;
      const lecturas = await vigilar(entrega, t0, 14000, textoToast, async () => { tToast = Date.now() - t0; await capRapida(cp, 6, 'toast de confirmacion'); });
      const conToast = lecturas.filter((l) => l.e.textos.some((x) => textoToast.test(x)));
      const ultimoConToast = conToast.at(-1)?.t ?? -1;
      const cerrarConToast = conToast.some((l) => l.n.some((x) => /^Cerrar aviso$/.test(x.label)));
      const e1 = DatosEntregaScreen.estado(await entrega.nodos());
      await entrega.capturarEvidencia(cp, 7, `${etiquetaFecha} con ${nuevo}`);
      test.info().annotations.push({ type: 'observado', description: `elegido ${nuevo} (costo $${costoNuevo}); toast «${conToast[0]?.e.textos.find((x) => textoToast.test(x)) ?? 'no visto'}» de ${tToast} a ${ultimoConToast} ms tras el toque, con X: ${cerrarConToast}; loader visto: ${lecturas.some((l) => l.e.cargando)}; «${e1.confirmada}», subtotal ${e0.subtotal} → ${e1.subtotal}` });
      expect.soft(e1.confirmada, `«${etiquetaFecha}» muestra el nuevo horario`).toContain(nuevo);
      expect.soft(e1.horarioElegido?.id, 'el horario tocado queda seleccionado').toBe(otro.id);
      expect.soft(conToast.length, `toast «La fecha de ${palabra} ha sido actualizada correctamente.»`).toBeGreaterThan(0);
      expect.soft(cerrarConToast, 'el toast tiene la X para cerrarlo').toBe(true);
      expect.soft(ultimoConToast, 'el toast se cierra solo (~4 s)').toBeLessThan(12000);
      if (modo === 'despacho') expect.soft(monto(e1.subtotal), 'el subtotal refleja el costo de la ventana elegida').toBe(monto(e0.subtotal) - costoViejo + costoNuevo);
      expect.soft(e1.irAPagarHabilitado, '«Ir a pagar» sigue habilitado').toBe(true);
      await entrega.capturarEvidencia(cp);
    });

    test(`TC-B2C148-APP-${nError} · En ${modo} un error al guardar el horario muestra ME-035 y conserva la ventana [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C148-APP-${nError}`;
      const entrega = await precondiciones(screen, p, testData, cp, modo);
      const e0 = DatosEntregaScreen.estado(await entrega.nodos());
      await entrega.capturarEvidencia(cp, 4, `Datos de entrega con ${e0.confirmada}`);
      const otro = e0.horarios.find((h) => /^Seleccionar horario/.test(h.label))!;
      const me035 = /ME-035/;
      let lecturas: Lectura[] = [];
      let persiste = false;
      let e1: ReturnType<typeof DatosEntregaScreen.estado>;
      try {
        await cortarRed();
        const t0 = Date.now();
        await tol(() => entrega.horario(otro.id).tap());
        lecturas = await vigilar(entrega, t0, 45000, me035, () => capRapida(cp, 5, 'toast ME-035 tras elegir otro horario sin red'), (e) => e.textos.some((x) => me035.test(x)));
        await pausa(8000);
        e1 = DatosEntregaScreen.estado(await entrega.nodos());
        persiste = e1.textos.some((x) => me035.test(x));
        await entrega.capturarEvidencia(cp, 6, `toast ME-035 a los 8 s y ${etiquetaFecha} con la ventana anterior`);
      } finally {
        await restaurarRed();
      }
      const toast = lecturas.at(-1)?.e.textos.find((x) => me035.test(x)) ?? '';
      test.info().annotations.push({ type: 'observado', description: `toast: «${toast || 'no visto'}»; sigue a los 8 s: ${persiste}; «${etiquetaFecha}»: «${e0.confirmada}» → «${e1!.confirmada}»; horario elegido tras el error: ${e1!.horarioElegido?.label}; textos: ${e1!.textos.filter((x) => !/^\d|^\$|^(Hoy|Lun|Mar|Mié|Jue|Vie|Sáb|Dom)$/.test(x)).slice(0, 25).join(' | ')}` });
      expect.soft(toast, 'toast de error ME-035').toMatch(/Lo sentimos, no pudimos cambiar tu fecha de entrega\. Int[eé]ntalo nuevamente\.?\s*Error: ME-035/);
      expect.soft(persiste, 'el toast se mantiene hasta cerrarlo con la X').toBe(true);
      expect.soft(e1!.confirmada, `«${etiquetaFecha}» mantiene la ventana anterior`).toBe(e0.confirmada);
      if (persiste) {
        await tol(() => entrega.cerrarAviso.tap());
        await pausa(2000);
        const e2 = DatosEntregaScreen.estado(await entrega.nodos());
        expect.soft(e2.textos.some((x) => me035.test(x)), 'la X cierra el toast').toBe(false);
        await entrega.capturarEvidencia(cp, 7, 'toast cerrado con la X');
      }
      await entrega.capturarEvidencia(cp);
    });
  }
});
