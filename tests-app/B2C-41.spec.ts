import * as fs from 'fs';
import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import { TabBar } from './pages/TabBar';
import { tolerante } from './support/tolerante';
import { agregarDesdePdp } from './support/invitadoConCarro';
import { nodos, tiene, tocarEscalado, sesion, esperarCodigo, ingresarCodigo } from './support/sesionOtp';
import { NavBar } from './pages/NavBar';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { cortarRed, restaurarRed } from './support/redApp';
import { mas } from './support/carroEdicion';
import { asegurarApp } from './support/appLista';
import * as disp from './support/dispositivo';
import { AMBAS } from './support/plataformaApp';

/**
 * B2C-41 — Modal de sugeridos «¡Que no se te olviden!» (app nativa, Android, build v1.0.1).
 */
const PLATAFORMA = 'Android' as const;
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));
const textos = async (screen: Screen) => (await nodos(screen)).map((n) => n.label).filter(Boolean);
const correoDe = (td: any, k: string) => token(td, k)!.split('/')[0].trim();

test.describe.configure({ timeout: 900000 });
for (const PLATAFORMA of AMBAS) test.describe(`B2C-41 — Modal de sugeridos (${PLATAFORMA})`, () => {
  /** Sesión de la cuenta, carro con {SKU_VALID_001} x N y el carro abierto. */
  async function carroListo(screen: Screen, p: any, cp: string, testData: any, cuentaToken: string, saludo: RegExp, retiro?: string) {
    await asegurarApp(screen);
    await sesion(screen, p, cp, correoDe(testData, cuentaToken), saludo);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await pausa(3000);
    if (retiro) await asegurarRetiro(screen, p, cp, correoDe(testData, cuentaToken), token(testData, retiro)!);
    const tabs = new TabBar(screen, p);
    if (await tabs.floatingPill.isVisible().catch(() => false)) {
      await tol(() => tabs.tapFloatingPill());
      await pausa(5000);
      for (let i = 0; i < 40; i++) {
        const b = screen.getByRole('button', { name: /^(eliminar( |$)|quitar una unidad)/i }).first();
        if (!(await b.isVisible().catch(() => false))) { if (tiene(await nodos(screen), /carro est[aá] vac[ií]o/i) || i > 6) break; await pausa(2500); continue; }
        await tol(() => b.tap()).catch(() => {});
        await pausa(2500);
      }
      await tol(() => disp.volver());
      await pausa(2000);
    }
    await agregarDesdePdp(screen, p, token(testData, 'SKU_VALID_001')!).catch((e) => { if (!/no matching element/.test(String(e))) throw e; });
    for (let i = 0; i < 5 && !(await screen.getByTestId('tab-Home').isVisible().catch(() => false)); i++) { await tol(() => disp.volver()); await pausa(1500); }
    await tol(() => screen.getByTestId('tab-Home').tap());
    await pausa(3000);
    await tol(() => tabs.tapFloatingPill());
    await pausa(6000);
    // «+» de la fila del producto en el carro (720x1600): sube la cantidad hasta superar el mínimo de compra.
    // Antes era disp.tocarFijo(626, 421), medido en un 720x1600: en el Pixel 4 (1080x2280) no le pegaba al «+» (2026-12-31).
    const sku = token(testData, 'SKU_VALID_001')!;
    for (let u = 1; u < Number(token(testData, 'UNIDADES_SOBRE_MINIMO') ?? 11); u++) { await tol(() => mas(screen, sku).tap()); await pausa(1500); }
    await pausa(3000);
  }

  /**
   * Precondición «Método de entrega activo» de una cuenta sin dirección (APP-002, plan de data 2026-12-31):
   * activa Retiro en {TIENDA_RETIRO_001} desde el selector del header, como lo haría el cliente.
   */
  async function asegurarRetiro(screen: Screen, p: any, cp: string, correo: string, tienda: string) {
    const corto = tienda.replace(/^Unimarc\s+/i, '');
    const hdr = ((await screen.getByTestId('delivery-open').getText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (hdr.includes(corto)) return;
    await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await tol(() => modal.pestanaRetiro.tap()); await pausa(2500);
    const desde = new Date(Date.now() - 30000);
    await modal.elegirTienda(tienda, corto);
    if (await screen.getByText('Autenticación requerida').first().waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false)) {
      await ingresarCodigo(screen, await esperarCodigo(cp, correo, desde)); await pausa(5000);
    }
    await pausa(3000);
    await cap(cp, 'retiro-activo');
  }

  test(`TC-B2C41-APP-001 · Continuar con la entrega abre el modal de sugeridos cuando hay sugerencias [Logueado] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C41-APP-001';
    await carroListo(screen, p, cp, testData, 'COMPRADOR_USUALS_FAVORITOS_USER', /Karl|Comprador/i);
    await tol(() => screen.getByText(/Continuar con la entrega/).first().tap());
    await pausa(6000);
    const t = await textos(screen);
    fs.writeFileSync('.qa/probe41-modal.txt', t.filter((x) => !/^Notificaci|Timbre|Modo/.test(x)).join('\n'));
    await expect(screen.getByText(/Que no se te olviden/i).first(), 'se muestra el modal «¡Que no se te olviden!»').toBeVisible({ timeout: 20000 });
  });

  // ── Verificación por cuenta: una sesión y un carro por cuenta, un veredicto por CP-ID (.qa/run/res41.json) ──
  /** Veredictos de la corrida, uno por plataforma: correr iOS no pisa los de Android. */
  const RES = () => `.qa/run/res41${disp.esIos() ? '-ios' : ''}.json`;
  const guardar = (cp: string, status: string, obs: string) => {
    const r = fs.existsSync(RES()) ? JSON.parse(fs.readFileSync(RES(), 'utf-8')) : {};
    r[cp] = { status, obs };
    fs.writeFileSync(RES(), JSON.stringify(r, null, 1));
  };
  let nCap = 0;
  const cap = async (cp: string, slug: string) => {
    fs.mkdirSync('test-results/evidence', { recursive: true });
    const f = `test-results/evidence/${cp}-${disp.plataforma()}-p${String(++nCap).padStart(2, '0')}-${slug}.png`;
    fs.writeFileSync(f, (await disp.captura()));
  };
  const verif = async (cp: string, fn: () => Promise<[boolean, string]>) => {
    nCap = 0;
    try { const [ok, obs] = await fn(); guardar(cp, ok ? 'Aprobado' : 'Rechazado', obs); }
    catch (e) { guardar(cp, 'ERROR', String(e).slice(0, 300)); }
  };
  const abrirModal = async (screen: Screen) => {
    await tol(() => screen.getByText(/Continuar con la entrega/).first().tap());
    await pausa(6000);
  };
  const pestanas = async (screen: Screen) => {
    const t = await textos(screen);
    return ['Imperdibles', 'Lo que más compro', 'Mis favoritos'].filter((x) => t.includes(x));
  };
  const cerrarModalYCarro = async (screen: Screen) => {
    for (let i = 0; i < 4; i++) { await disp.atras(); await pausa(1500); }
  };
  const grupo = (titulo: string, cuenta: string, saludo: RegExp, cuerpo: (screen: Screen, p: any, td: any) => Promise<void>, retiro?: string) =>
    test(titulo, async ({ screen, plataforma: p, testData }) => {
      const cp = `TC-B2C41-APP-${titulo.slice(0, 3)}`;
      try { await carroListo(screen, p, cp, testData, cuenta, saludo, retiro); }
      catch (e) { await cap(cp, 'fallo-armando-el-carro'); throw e; }
      // Precondición: subtotal ≥ {MONTO_MINIMO_COMPRA}. Si el carro sigue bajo el mínimo (tope «Máx» de la tienda), no hay caso.
      const t = await textos(screen);
      if (/^\d{3}$/.test(titulo.slice(0, 3)) && t.some((x) => /Te faltan \$|M[íi]nimo de compra \$/i.test(x))) {
        await cap(cp, 'carro-bajo-el-minimo');
        guardar(cp, 'PRECONDICION', `Carro bajo el mínimo de compra: ${t.filter((x) => /\$|M[áa]x/.test(x)).slice(0, 8).join(' | ')}.`);
        return;
      }
      await cuerpo(screen, p, testData);
    });

  grupo('FAV · TC-B2C41-APP-003/006/008/012/009/010 (cuenta con My Usuals y favoritos)', 'COMPRADOR_USUALS_FAVORITOS_USER', /Karl|Comprador/i, async (screen) => {
    await abrirModal(screen);
    await verif('TC-B2C41-APP-003', async () => {
      const ps = await pestanas(screen); await cap('TC-B2C41-APP-003', 'pestanas-del-modal');
      return [ps.length === 2 && ps[0] === 'Lo que más compro' && ps[1] === 'Mis favoritos', `Pestañas visibles en orden: ${ps.join(' → ')}.`];
    });
    await verif('TC-B2C41-APP-006', async () => {
      await tol(() => screen.getByText('Lo que más compro').first().tap()); await pausa(3000);
      await cap('TC-B2C41-APP-006', 'lo-que-mas-compro');
      const n = await nodos(screen); const cards = n.filter((x) => /^\$[\d.]+,/.test(x.label) && x.w > 250);
      const cols = new Set(cards.map((c) => Math.round(c.x / 40))).size;
      const cont = n.find((x) => x.label === 'Continuar');
      return [cards.length >= 2 && cols === 2 && !!cont, `Cards visibles: ${cards.length}, columnas: ${cols}, botón «Continuar» ${cont ? 'visible' : 'ausente'} (y=${cont?.y}).`];
    });
    await verif('TC-B2C41-APP-012', async () => {
      const antes = (await nodos(screen)).find((x) => x.label === 'Continuar');
      for (let i = 0; i < 8; i++) { await screen.swipe('up').catch(() => {}); await pausa(900); }
      await cap('TC-B2C41-APP-012', 'scroll-hasta-el-final');
      const desp = (await nodos(screen)).find((x) => x.label === 'Continuar');
      return [!!antes && !!desp && Math.abs(antes.y - desp.y) < 5, `«Continuar» antes del scroll y=${antes?.y}, después y=${desp?.y}.`];
    });
    await verif('TC-B2C41-APP-008', async () => {
      await tol(() => screen.getByText('Mis favoritos').first().tap()); await pausa(3000);
      await cap('TC-B2C41-APP-008', 'mis-favoritos');
      const n = await nodos(screen); const cards = n.filter((x) => /^\$[\d.]+,/.test(x.label) && x.w > 250);
      const cols = new Set(cards.map((c) => Math.round(c.x / 40))).size;
      const cont = n.find((x) => x.label === 'Continuar');
      return [cards.length >= 1 && cols <= 2 && !!cont, `Cards visibles: ${cards.length}, columnas: ${cols}, botón «Continuar» ${cont ? 'visible' : 'ausente'}.`];
    });
    await verif('TC-B2C41-APP-009', async () => {
      const antes = (await textos(screen)).filter((x) => x === 'Agregar').length;
      await tol(() => screen.getByRole('button', { name: 'Agregar' }).first().tap()); await pausa(4000);
      await cap('TC-B2C41-APP-009', 'tras-agregar-un-sugerido');
      const t = await textos(screen); const despues = t.filter((x) => x === 'Agregar').length;
      const abierto = t.some((x) => /Que no se te olviden/i.test(x));
      return [abierto && t.includes('Continuar') && despues < antes, `Botones «Agregar» antes: ${antes}, después: ${despues}; modal ${abierto ? 'sigue abierto' : 'se cerró'}. El contador del carro queda detrás del modal y no se pudo leer.`];
    });
    await verif('TC-B2C41-APP-010', async () => {
      await tol(() => screen.getByRole('button', { name: 'Continuar' }).first().tap()); await pausa(6000);
      await cap('TC-B2C41-APP-010', 'tras-continuar');
      const t = await textos(screen);
      return [!t.some((x) => /Que no se te olviden/i.test(x)) && t.some((x) => /Mis Env[ií]os|Env[ií]o|Retiro/i.test(x)), `Pantalla tras «Continuar»: ${t.filter((x) => x.length < 40).slice(0, 12).join(' | ')}.`];
    });
  });

  const simple = (cp: string, cuenta: string, fn: (screen: Screen, td: any) => Promise<[boolean, string]>, retiro?: string) =>
    grupo(`${cp.slice(-3)} · ${cp}`, cuenta, /^\b$/, async (screen, _p, td) => { await cap(cp, 'carro-listo'); await abrirModal(screen); await verif(cp, () => fn(screen, td)); }, retiro);

  simple('TC-B2C41-APP-002', 'COMPRADOR_SIN_SUGERENCIAS_USER', async (screen) => {
    await cap('TC-B2C41-APP-002', 'tras-continuar-con-la-entrega');
    const t = await textos(screen); const modal = t.some((x) => /Que no se te olviden/i.test(x));
    const paso = t.filter((x) => /Mis Env[ií]os|Mis Retiros|Datos de (entrega|retiro)|Retiro en tienda/i.test(x));
    return [!modal && paso.length > 0, `Modal «¡Que no se te olviden!» ${modal ? 'SE MUESTRA' : 'no se muestra'} (pestañas: ${(await pestanas(screen)).join(', ') || 'ninguna'}). Pantalla siguiente: ${paso.join(' | ') || 'no identificada'} — textos: ${t.filter((x) => x.length < 40).slice(0, 12).join(' | ')}.`];
  }, 'TIENDA_RETIRO_001');

  // APP-011: el error de «Agregar» se induce con {HERRAMIENTA_PROXY_APP} = modo avión del emulador por adb.
  simple('TC-B2C41-APP-011', 'COMPRADOR_USUALS_FAVORITOS_USER', async (screen, td) => {
    const cp = 'TC-B2C41-APP-011';
    const nAgregar = async () => (await textos(screen)).filter((x) => x === 'Agregar').length;
    const enCarro = async () => (await textos(screen)).filter((x) => /^En carro$/i.test(x)).length;
    const antesA = await nAgregar(); const antesC = await enCarro();
    await cap(cp, 'modal-antes-de-agregar');
    await cortarRed();
    try {
      await tol(() => screen.getByRole('button', { name: 'Agregar' }).first().tap());
      let n = await nodos(screen);
      for (let i = 0; i < 20 && !tiene(n, /No pudimos agregar/i); i++) { await pausa(1500); n = await nodos(screen); }
      await cap(cp, 'toast-de-error');
      const toast = n.find((x) => /No pudimos agregar/i.test(x.label))?.label ?? '';
      await pausa(10000);
      const n2 = await nodos(screen);
      const sigue = tiene(n2, /No pudimos agregar/i);
      const abierto = tiene(n2, /Que no se te olviden/i);
      const cont = n2.some((x) => x.label === 'Continuar');
      await cap(cp, 'toast-a-los-10-s');
      let cerrado = false;
      if (sigue && await screen.getByRole('button', { name: 'Cerrar aviso' }).first().tap().then(() => true, () => false)) {
        await pausa(2000); cerrado = !tiene(await nodos(screen), /No pudimos agregar/i); await cap(cp, 'tras-la-x');
      }
      // El toast tapa la primera fila de tarjetas en el árbol: el «Agregar» se cuenta ya cerrado (2026-12-31).
      const despA = await nAgregar(); const despC = await enCarro();
      // «El carrito no se modifica»: con la red restaurada se cierra el modal y se leen los ítems del carro de fondo.
      await restaurarRed(); await pausa(3000);
      // Hay dos «Cerrar sugerencias»: el primero es el fondo (no cierra); el segundo es la X del modal.
      await tol(() => screen.getByRole('button', { name: /^Cerrar sugerencias/ }).last().tap()); await pausa(5000);
      const items = (await nodos(screen)).filter((x) => x.id.startsWith('cart-item-')).map((x) => x.id.replace('cart-item-', ''));
      await cap(cp, 'carro-tras-cerrar-el-modal');
      const sku = token(td, 'SKU_VALID_001')!;
      const carroIgual = items.length === 1 && items[0] === sku;
      const ok = /No pudimos agregar el producto al carro\. Int[ée]ntalo nuevamente\.?\s*\(?\[?CRT-024\]?\)?/i.test(toast) && sigue && cerrado && abierto && cont && despC === antesC && carroIgual;
      return [ok, `Toast: «${toast || 'no apareció'}»; sigue visible a los 10 s: ${sigue}; la X lo cierra: ${cerrado}; modal abierto: ${abierto}; «Continuar» visible: ${cont}; tarjetas «En carro» antes/después: ${antesC}/${despC} (botones «Agregar» en el árbol ${antesA}/${despA}, informativo); ítems del carro tras cerrar el modal: ${items.join(', ') || 'ninguno'} (antes: solo ${sku}).`];
    } finally {
      await restaurarRed();
    }
  });
  simple('TC-B2C41-APP-004', 'COMPRADOR_SOLO_USUALS_USER', async (screen) => {
    // «Imperdibles» (B2C-308) no cuenta: la HU la deja fuera de alcance y la PO la dio por correcta (B2C-1410/1411 descartados).
    const ps = await pestanas(screen); await cap('TC-B2C41-APP-004', 'pestanas-del-modal');
    const enAlcance = ps.filter((x) => x !== 'Imperdibles');
    return [enAlcance.length === 1 && enAlcance[0] === 'Lo que más compro', `Pestañas visibles: ${ps.join(', ') || 'ninguna'} (en alcance: ${enAlcance.join(', ') || 'ninguna'}).`];
  });
  simple('TC-B2C41-APP-005', 'COMPRADOR_SOLO_FAVORITOS_USER', async (screen) => {
    const ps = await pestanas(screen); await cap('TC-B2C41-APP-005', 'pestanas-del-modal');
    return [ps.length === 1 && ps[0] === 'Mis favoritos', `Pestañas visibles: ${ps.join(', ') || 'ninguna'}.`];
  });
  simple('TC-B2C41-APP-007', 'COMPRADOR_USUALS_MAS_24_USER', async (screen) => {
    await tol(() => screen.getByText('Lo que más compro').first().tap()); await pausa(3000);
    const vistos = new Set<string>(); let sinNuevos = 0;
    for (let i = 0; i < 80 && sinNuevos < 4; i++) {
      const antes = vistos.size;
      (await nodos(screen)).filter((x) => /^\$[\d.]+,/.test(x.label) && x.w > 250).forEach((x) => vistos.add(x.label));
      sinNuevos = vistos.size === antes ? sinNuevos + 1 : 0;
      await disp.deslizarFijo(360, 1200, 360, 850, 400, { base: [720, 1600], timeout: 15000 }); await pausa(900);
    }
    await cap('TC-B2C41-APP-007', 'final-de-lo-que-mas-compro');
    return [vistos.size === 24, `Productos distintos contados al recorrer «Lo que más compro» hasta el final: ${vistos.size}.`];
  });
});
