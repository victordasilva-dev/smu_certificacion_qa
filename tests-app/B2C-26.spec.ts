import * as fs from 'fs';
import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import type { Plataforma } from '../tests/support/rutasEvidencia';
import { TabBar } from './pages/TabBar';
import { NavBar } from './pages/NavBar';
import { BuscarScreen } from './pages/BuscarScreen';
import { PdpScreen } from './pages/PdpScreen';
import type { ListadoScreen } from './pages/ListadoScreen';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { DireccionManualScreen } from './pages/DireccionManualScreen';
import { DetalleDireccionScreen } from './pages/DetalleDireccionScreen';
import { PermisoUbicacionDialog } from './pages/PermisoUbicacionDialog';
import { SinCoberturaModal } from './pages/SinCoberturaModal';
import { AgotarseModal } from './pages/AgotarseModal';
import { MiCuentaScreen } from './pages/MiCuentaScreen';
import { arrancarInvitado, invitadoConDireccion, elegirDireccion, visibleEn, calle } from './support/entregaApp';
import { tolerante } from './support/tolerante';
import { sesion, esperarCodigo, ingresarCodigo, nodos, tiene } from './support/sesionOtp';
import { asegurarApp } from './support/appLista';
import { cortarRed, restaurarRed } from './support/redApp';
import { agregarUnidades, vaciarCarro } from './support/carroApp';
import * as disp from './support/dispositivo';

/**
 * B2C-26 — Store Locator: setear el método de entrega con Despacho a domicilio (app nativa).
 *
 * Un solo spec con todos los TC de app de la HU (antes repartidos en B2C-26, B2C-26-logueado,
 * B2C-26-pendientes y B2C-26-sp2, unidos el 2026-12-24). Las filas dicen "Viewport: App iOS/Android"
 * sin "Plataforma:": se certifica solo Android en el emulador local; iOS queda Pendiente.
 * Build vigente: v1.0.1 ({APP_BUILD}); el login es por correo + OTP.
 *
 * Data:
 *   - {HERRAMIENTA_PROXY_APP} = corte de red del emulador (modo avión por adb). Induce el error de
 *     005, 020 y 027; en 009/010 no alcanza (el modal carga las direcciones de memoria) y quedan
 *     Bloqueado Data. Se restaura siempre en el `finally`.
 *   - Tokens declarados en las filas con `qa_excel.py declarar` el 2026-12-24 (ok del analista):
 *     {DIRECCION_DESPACHO_002} en 001, 004, 005, 007, 014, 029, 030 y 031; {REGION} + {COMUNA} en 018
 *     y 035 (+ {DIRECCION_MISMA_TIENDA} en 018); {COMPRADOR_DIRECCION_SIN_COBERTURA_USER} en 021;
 *     {SKU_VALID_001} en 023; {COMPRADOR_SIN_HISTORIAL_USER} en 029.
 *   - 014 deja el emulador sin ubicación (`cmd location set-location-enabled false`) y la restaura.
 *
 * Sin `test()`: 002 (el modo avión no registra el tráfico que el esperado pide inspeccionar), 011 (pide
 * el Store Locator en la PLP, que la app no tiene por diseño: B2C-1359/B2C-1165 DESCARTADO), 022 (DEV
 * no tiene direcciones sin ventanas) y 032 (pasos del login por RUT de la v1.0.7, {OTP_CODIGO} sin fila).
 * 019 y 033 están en "No aplica" (Store Locator en PLP/PDP, mismos bugs descartados).
 *
 * 029 agrega Vilanova 122 a {COMPRADOR_SIN_HISTORIAL_USER}: después de correrlo, dejar activa
 * "Camino La Fuente 1589" y eliminar Vilanova desde el modal (la activa no tiene ⋮).
 */

const PLATAFORMA = 'Android' as const;
// La hoja de regiones la rotula "Metropolitana" (el TC dice "Región Metropolitana").
const REGION_RM = 'Metropolitana';
const SALUDO = /Karl|Comprador/i;
const OTRA_CUENTA = /(?!)/; // fuerza el login con la cuenta del caso aunque haya otra sesión
const SIN_METODO = /Elige una forma de entrega/i;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const correo = (td: any) => token(td, 'COMPRADOR_USER')!;
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** "Vilanova 122, Las Condes" → número y comuna, para elegir la sugerencia correcta de Google. */
const patronSugerencia = (d: string) => new RegExp(`${d.match(/\d+/)![0]}.*${escapar(d.split(',').pop()!.trim())}`, 'i');
const foto = async (n: string) => fs.writeFileSync(`.qa/run/${n}.png`, await disp.captura());

// ───────────── Invitado ─────────────

/** Pasos 1–4: app con datos borrados → Store Locator del header → modal en "Despacho a domicilio". */
async function abrirModalInvitado(screen: Screen, device: any, bundleId: string, p: Plataforma, cp: string): Promise<MetodoEntregaModal> {
  await arrancarInvitado(screen, device, bundleId, p);
  const nav = new NavBar(screen, p);
  await tolerante(() => expect(nav.textoSinMetodo, 'sin método de entrega').toBeVisible({ timeout: 30000 }));
  await nav.capturarEvidencia(cp, 2, 'Home con el Store Locator sin método');
  await tolerante(() => nav.tapMetodoDeEntrega());
  const modal = await tolerante(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  await tolerante(() => expect(modal.pestanaDespacho, 'pestaña Despacho a domicilio').toBeVisible());
  await modal.capturarEvidencia(cp, 4, 'modal Elige tu método de entrega');
  return modal;
}

/** Paso 5–6 de los TC del formulario manual: 2 caracteres en el buscador → "Agregar". */
async function abrirFormularioManual(modal: MetodoEntregaModal, cp: string): Promise<DireccionManualScreen> {
  await modal.buscar('Av');
  await tolerante(() => expect(modal.botonAgregar, '"Agregar"').toBeVisible({ timeout: 20000 }));
  const form = await tolerante(() => modal.tapAgregar());
  await tolerante(() => form.waitUntilReady());
  await form.capturarEvidencia(cp, 6, 'formulario Dirección manual');
  return form;
}

async function camposDelFormulario(form: DireccionManualScreen): Promise<void> {
  await tolerante(() => expect(form.etiquetaRegion).toBeVisible());
  await tolerante(() => expect(form.etiquetaComuna).toBeVisible());
  await tolerante(() => expect(form.etiquetaDireccion).toBeVisible());
  await tolerante(() => expect(form.etiquetaNumeracion).toBeVisible());
  await tolerante(() => expect(form.desplegableRegion, 'placeholder de Región').toHaveText(/elegir regi[óo]n/i));
  await tolerante(() => expect(form.desplegableComuna, 'placeholder de Comuna').toHaveText(/elegir comuna/i));
  await tolerante(() => expect(form.calle, 'placeholder "Calle"').toBeVisible());
  await tolerante(() => expect(form.numeracion, 'placeholder "Ej. 2160"').toBeVisible());
}

async function completarFormulario(form: DireccionManualScreen, region: string, comuna: string, via: string, numero: string): Promise<void> {
  await tolerante(() => form.abrirRegion());
  await tolerante(() => form.elegir(region));
  await tolerante(() => form.abrirComuna());
  await tolerante(() => form.elegir(comuna));
  await tolerante(() => form.escribirCalle(via));
  await tolerante(() => form.numeracion.fill(numero));
  await disp.ocultarTeclado().catch(() => undefined);
}

// ───────────── Logueado ─────────────

async function abrirModalLogueado(screen: Screen, p: Plataforma, cp: string, correo: string, saludo: RegExp): Promise<{ nav: NavBar; modal: MetodoEntregaModal; header: string }> {
  await asegurarApp(screen);
  await sesion(screen, p, cp, correo, saludo);
  await tol(() => screen.getByTestId('tab-Home').tap());
  await dormir(3000);
  const nav = await tol(() => new NavBar(screen, p).waitUntilReady());
  const header = ((await tol(() => nav.metodoDeEntrega.getText())) || '').replace(/\s+/g, ' ').trim();
  await nav.capturarEvidencia(cp, 3, 'Home con la dirección activa en el header');
  await tol(() => nav.tapMetodoDeEntrega());
  const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
  await dormir(2500);
  return { nav, modal, header };
}

function nombreN2(url: string): RegExp {
  const segmento = new URL(url).pathname.split('/').pop()!.split('_').pop()!;
  return new RegExp(`^${segmento}$`, 'i');
}

async function abrirPlp(screen: Screen, p: Plataforma, td: any): Promise<ListadoScreen> {
  const tabs = await tol(() => new TabBar(screen, p).waitUntilReady());
  const modal = await tol(() => tabs.tapCategorias());
  await tol(() => modal.waitUntilReady());
  const plp = await tol(() => modal.tapN2(nombreN2(token(td, 'CATEGORY_N2_URL')!)));
  // La PLP ya cargó cuando muestra el contador «N productos».
  await tol(() => screen.getByText(/\d+ productos?/i).first().waitFor({ state: 'visible', timeout: 30000 }));
  await dormir(1500);
  return plp;
}

// ───────────── Lectura de pantalla ─────────────

/** Texto del Store Locator del header, o null si la pantalla no lo muestra. */
async function storeLocator(screen: Screen): Promise<string | null> {
  const loc = screen.getByTestId('delivery-open');
  for (let i = 0; i < 8; i++) {
    if (await loc.isVisible().catch(() => false)) return ((await loc.getText().catch(() => '')) || '').replace(/\s+/g, ' ').trim() || '(sin texto)';
    await dormir(1500);
  }
  return null;
}

const textoHeader = async (nav: NavBar) => ((await tol(() => nav.metodoDeEntrega.getText())) || '').replace(/\s+/g, ' ').trim();

/** Pantalla de error "Ups, algo salió mal" del Store Locator (CA de B2C-26). */
const ups = (screen: Screen) => ({
  titulo: screen.getByText(/Ups, algo sali[oó] mal/i),
  mensaje: screen.getByText(/No logramos cargar la informaci[oó]n de los m[eé]todos de entrega/i),
  reintentar: screen.getByText('Reintentar', { exact: true }),
  volver: screen.getByText(/Volver al inicio/i),
  codigo: screen.getByText(/c[oó]digo/i),
});

/**
 * ¿Hay un toast de error en pantalla? Franja rosada (~rgb 245,200,200) de ancho casi completo en el
 * tercio superior, con el ícono rojo a la izquierda. Se usa cuando el toast no está en el árbol.
 */
async function franjaToastError(screen: Screen): Promise<boolean> {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(await screen.screenshot()).raw().toBuffer({ resolveWithObject: true });
  let filas = 0;
  for (let y = Math.round(info.height * 0.04); y < info.height * 0.35; y += 4) {
    let rosa = 0;
    for (let x = 0; x < info.width; x += 4) {
      const i = (y * info.width + x) * info.channels;
      if (data[i] > 230 && data[i + 1] > 180 && data[i + 1] < 215 && data[i + 2] > 180 && data[i + 2] < 215) rosa++;
    }
    if (rosa > info.width / 4 * 0.6) filas++;
  }
  return filas >= 6;
}

async function textosDePantalla(modal: MetodoEntregaModal): Promise<string> {
  return (await modal.textos()).map((t) => t.texto).filter((t, i, a) => a.indexOf(t) === i).slice(0, 40).join(' | ');
}

test.describe.configure({ timeout: 900000 });

test.describe(`B2C-26 — Store Locator, invitado (${PLATAFORMA})`, () => {
  test(`TC-B2C26-APP-001 · Con 3 o más caracteres se sugieren direcciones de Google y una completa lleva al PIN [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-001';
    const dir = token(testData, 'DIRECCION_DESPACHO_002')!;
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    await modal.buscar(calle(dir));
    const sugerencia = screen.getByText(new RegExp(`${patronSugerencia(dir).source}.*, Chile$`, 'i')).first();
    await tolerante(() => sugerencia.waitFor({ state: 'visible', timeout: 30000 }));
    const lista = (await modal.textos()).filter((t) => /, Chile$/.test(t.texto)).map((t) => t.texto);
    test.info().annotations.push({ type: 'sugerencias sin tocar Buscar', description: lista.join(' | ') });
    expect(lista.length, 'hay sugerencias de Google en tiempo real').toBeGreaterThan(0);
    await modal.capturarEvidencia(cp, 6, 'sugerencias de Google sin tocar Buscar');
    await tolerante(() => sugerencia.tap());
    const detalle = new DetalleDireccionScreen(screen, p);
    await tolerante(() => expect(detalle.titulo, 'confirmación con PIN (B2C-99)').toBeVisible({ timeout: 45000 }));
    await tolerante(() => expect(detalle.mapa, 'mapa con el PIN').toBeVisible());
    const d = await tolerante(() => detalle.direccion());
    test.info().annotations.push({ type: 'dirección en B2C-99', description: d });
    expect(d, 'la confirmación trae la dirección elegida').toMatch(/122/);
    await detalle.capturarEvidencia(cp, 8, 'confirmación con PIN');
    await detalle.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-003 · Una búsqueda sin resultados ofrece Agregar y abre el formulario manual vacío [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p }) => {
    const cp = 'TC-B2C26-APP-003';
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    await modal.buscar('zzqxw 99999');
    await tolerante(() => expect(modal.noApareceTuDireccion, '"¿No aparece tu dirección?"').toBeVisible({ timeout: 20000 }));
    await tolerante(() => expect(modal.botonAgregar, '"Agregar"').toBeVisible());
    await tolerante(() => expect(modal.sugerencias, 'sin sugerencias de Google').toHaveCount(0));
    await modal.capturarEvidencia(cp, 6, 'sin sugerencias, con Agregar');
    const form = await tolerante(() => modal.tapAgregar());
    await tolerante(() => form.waitUntilReady());
    await camposDelFormulario(form);
    await tolerante(() => expect(form.calle, 'Dirección vacía').toHaveText(/^(Calle)?$/));
    await form.capturarEvidencia(cp, 8, 'formulario Dirección manual vacío');
    await form.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-004 · "Agregar" aparece al final de la lista también cuando hay resultados [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-004';
    const dir = token(testData, 'DIRECCION_DESPACHO_002')!;
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    await modal.buscar(calle(dir));
    await tolerante(() => modal.sugerencias.first().waitFor({ state: 'visible', timeout: 30000 }));
    await dormir(2500);
    await disp.ocultarTeclado().catch(() => undefined);
    await dormir(1000);
    const t = await modal.textos();
    const sug = t.filter((n) => /, Chile$/.test(n.texto) && /TextView|StaticText/.test(n.tipo));
    const noAparece = t.find((n) => n.texto === '¿No aparece tu dirección?');
    const agregar = t.filter((n) => n.texto === 'Agregar').pop();
    test.info().annotations.push({ type: 'orden', description: `${sug.map((s) => `${s.texto}@${s.y}`).join(' | ')} || ¿No aparece…?@${noAparece?.y} | Agregar@${agregar?.y}` });
    await modal.capturarEvidencia(cp, 6, 'sugerencias y "¿No aparece tu dirección?" + Agregar');
    expect(sug.length, 'hay sugerencias de Google').toBeGreaterThan(0);
    expect(noAparece, '"¿No aparece tu dirección?" visible').toBeTruthy();
    expect(agregar, 'botón "Agregar" visible').toBeTruthy();
    const ultima = Math.max(...sug.map((s) => s.y));
    expect(noAparece!.y, '"¿No aparece tu dirección?" va después de la última sugerencia').toBeGreaterThan(ultima);
    expect(agregar!.y, '"Agregar" va después de la última sugerencia').toBeGreaterThan(ultima);
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-005 · Un error de la API de Google ofrece agregar la dirección manualmente [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-005';
    const dir = token(testData, 'DIRECCION_DESPACHO_002')!;
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    try {
      await cortarRed();
      await modal.buscar(calle(dir));
      await dormir(8000);
      const textos = await textosDePantalla(modal);
      test.info().annotations.push({ type: 'pantalla sin red', description: textos });
      await modal.capturarEvidencia(cp, 6, 'sin sugerencias de Google con la request fallando');
      expect(await modal.sugerencias.count(), 'no hay sugerencias de Google').toBe(0);
      const manual = screen.getByText(/Agregar direcci[oó]n manualmente/i);
      const opcion = (await visibleEn(manual, 3000)) ? manual : modal.botonAgregar;
      await tolerante(() => expect(opcion, 'opción de agregar la dirección manualmente').toBeVisible({ timeout: 10000 }));
      await tolerante(() => opcion.tap());
      const form = new DireccionManualScreen(screen, p);
      await tolerante(() => expect(form.titulo, 'formulario "Dirección manual"').toBeVisible({ timeout: 20000 }));
      for (const [l, n] of [[form.etiquetaRegion, 'Región'], [form.etiquetaComuna, 'Comuna'], [form.etiquetaDireccion, 'Dirección'], [form.etiquetaNumeracion, 'Numeración']] as const) {
        await tolerante(() => expect(l, `campo ${n}`).toBeVisible());
      }
      await form.capturarEvidencia(cp, 8, 'formulario Dirección manual');
      await form.capturarEvidencia(cp);
    } finally {
      await restaurarRed();
    }
  });

  test(`TC-B2C26-APP-006 · Un resultado de Google sin calle usa el texto escrito como Calle y continúa al PIN [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p }) => {
    const cp = 'TC-B2C26-APP-006';
    const comuna = 'Providencia'; // paso 5 del TC: "el nombre de una comuna (ej. "Providencia")"
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    await tolerante(() => modal.elegirSugerencia(comuna, new RegExp(`^${comuna}`, 'i')));
    const detalle = new DetalleDireccionScreen(screen, p);
    await tolerante(() => expect(detalle.titulo, 'confirmación con PIN (B2C-99)').toBeVisible({ timeout: 45000 }));
    await detalle.capturarEvidencia(cp, 8, 'Detalles de la dirección con la comuna elegida');
    const direccion = await tolerante(() => detalle.direccion());
    test.info().annotations.push({ type: 'dirección en B2C-99', description: direccion });
    expect(direccion, 'Calle = el texto escrito').toMatch(new RegExp(comuna, 'i'));
    expect(direccion, 'Región prellenada desde Google').toMatch(/Metropolitana/i);
    await detalle.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-007 · El modal del invitado muestra su dirección activa marcada con el formato definido [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-007';
    const dir = token(testData, 'DIRECCION_DESPACHO_002')!;
    await invitadoConDireccion(screen, device, bundleId!, p, dir);
    const nav = new NavBar(screen, p);
    await nav.capturarEvidencia(cp, 2, 'Home con la dirección del invitado');
    await tolerante(() => nav.tapMetodoDeEntrega());
    const modal = await tolerante(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await dormir(2500);
    const activa = await modal.direccionActiva();
    test.info().annotations.push({ type: 'dirección activa', description: `${activa?.texto ?? '(sin sección "Dirección de despacho")'}; pantalla: ${await textosDePantalla(modal)}` });
    await modal.capturarEvidencia(cp, 4, 'modal con la dirección activa');
    expect(activa, 'el modal muestra la dirección activa en "Dirección de despacho"').not.toBeNull();
    expect(activa!.texto, 'calle').toMatch(new RegExp(escapar(calle(dir).replace(/\s*\d+$/, '')), 'i'));
    expect(activa!.texto, 'número').toMatch(/122/);
    expect(activa!.texto, 'comuna').toMatch(/Las Condes/i);
    expect(activa!.texto, 'región').toMatch(/Metropolitana/i);
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-012 · Aceptar el permiso de ubicación del sistema lleva al PIN [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p }) => {
    const cp = 'TC-B2C26-APP-012';
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    await tolerante(() => modal.tapActivarUbicacion());
    const permiso = new PermisoUbicacionDialog(screen, p);
    await tolerante(() => expect(permiso.mensaje, 'diálogo de permiso del sistema').toBeVisible({ timeout: 20000 }));
    await permiso.capturarEvidencia(cp, 6, 'diálogo de permiso de ubicación');
    await tolerante(() => permiso.aceptar());
    const detalle = new DetalleDireccionScreen(screen, p);
    await tolerante(() => expect(detalle.titulo, 'confirmación con PIN (B2C-99)').toBeVisible({ timeout: 45000 }));
    await tolerante(() => expect(detalle.mapa, 'mapa con el PIN').toBeVisible());
    await detalle.capturarEvidencia(cp, 9, 'Detalles de la dirección con el PIN en la ubicación actual');
    await detalle.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-013 · Denegar el permiso de ubicación vuelve al modal sin cambios [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p }) => {
    const cp = 'TC-B2C26-APP-013';
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    await tolerante(() => modal.tapActivarUbicacion());
    const permiso = new PermisoUbicacionDialog(screen, p);
    await tolerante(() => expect(permiso.mensaje, 'diálogo de permiso del sistema').toBeVisible({ timeout: 20000 }));
    await permiso.capturarEvidencia(cp, 6, 'diálogo de permiso de ubicación');
    await tolerante(() => permiso.rechazar());
    await tolerante(() => expect(modal.titulo, 'vuelve a "Elige tu método de entrega"').toBeVisible({ timeout: 20000 }));
    await tolerante(() => expect(modal.sinDireccionesGuardadas, 'sin dirección seteada').toBeVisible());
    expect(await visibleEn(new DetalleDireccionScreen(screen, p).titulo, 3000), 'no abre la confirmación con PIN').toBe(false);
    await modal.capturarEvidencia(cp, 8, 'de vuelta en el modal, sin dirección');
    await tolerante(() => modal.cerrar());
    await tolerante(() => expect(new NavBar(screen, p).textoSinMetodo, 'el header sigue sin método').toBeVisible({ timeout: 15000 }));
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-014 · Una falla al obtener coordenadas muestra el toast de error y permite reintentar [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-014';
    const dir = token(testData, 'DIRECCION_DESPACHO_002')!;
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    try {
      await disp.permisoUbicacion(true, bundleId!);
      disp.adbSoloAndroid('cmd location set-location-enabled false');
      await dormir(2500);
      // Android 13 avisa "No location access" (diálogo del sistema) al apagar la ubicación: se cierra
      // con "Close" para dejar el emulador sin ubicación y volver al modal.
      const cerrarAviso = screen.getByText('Close', { exact: true });
      if (await visibleEn(cerrarAviso, 5000)) await tolerante(() => cerrarAviso.tap());
      await dormir(1500);
      await tolerante(() => modal.tapActivarUbicacion());
      await tolerante(() => expect(modal.toastNoPudimosUbicar, 'toast "No pudimos obtener tu ubicación actual…"').toBeVisible({ timeout: 30000 }));
      const toast = await modal.toastNoPudimosUbicar.getText().catch(() => '');
      test.info().annotations.push({ type: 'toast', description: toast });
      await modal.capturarEvidencia(cp, 6, 'toast de error de ubicación con el modal abierto');
      await tolerante(() => expect(modal.titulo, 'el modal sigue abierto').toBeVisible());
      await tolerante(() => expect(modal.activarUbicacion, '"Activar mi ubicación actual" sigue disponible para reintentar').toBeVisible());
      await modal.buscar(calle(dir));
      await tolerante(() => expect(modal.sugerencias.first(), 'sugerencias de Google').toBeVisible({ timeout: 30000 }));
      await modal.capturarEvidencia(cp, 8, 'sugerencias de Google tras el error');
      await modal.capturarEvidencia(cp);
    } finally {
      try { disp.adbSoloAndroid('cmd location set-location-enabled true'); } catch { /* restauración */ }
    }
  });

  test(`TC-B2C26-APP-015 · El formulario manual muestra sus campos con Continuar deshabilitado [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p }) => {
    const cp = 'TC-B2C26-APP-015';
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    const form = await abrirFormularioManual(modal, cp);
    await camposDelFormulario(form);
    await tolerante(() => expect(form.continuar, '"Continuar con detalle de la dirección" deshabilitado').toBeDisabled());
    await form.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-016 · Completar los obligatorios habilita Continuar con detalle de la dirección [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-016';
    // La fila no declara región, comuna ni calle: se toman de {DIRECCION_SIN_NUMERO} de esta misma
    // planilla (Región Metropolitana, Las Condes, "Las Condes"), solo para completar el formulario.
    const [, comuna, via] = token(testData, 'DIRECCION_SIN_NUMERO')!.split(',').map((s) => s.trim());
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    const form = await abrirFormularioManual(modal, cp);
    await tolerante(() => form.abrirRegion());
    await tolerante(() => form.elegir(REGION_RM));
    await tolerante(() => form.abrirComuna());
    await tolerante(() => form.elegir(comuna));
    await tolerante(() => expect(form.continuar, 'sigue deshabilitado sin Dirección').toBeDisabled());
    await form.capturarEvidencia(cp, 8, 'Región y Comuna elegidas, botón deshabilitado');
    await tolerante(() => form.escribirCalle(via));
    await tolerante(() => expect(form.continuar, 'habilitado con Región, Comuna y Dirección').toBeEnabled({ timeout: 10000 }));
    await form.capturarEvidencia(cp, 10, 'botón habilitado');
    await form.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-017 · Los dropdown de Región y Comuna muestran los catálogos de Chile [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p }) => {
    const cp = 'TC-B2C26-APP-017';
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    const form = await abrirFormularioManual(modal, cp);
    await tolerante(() => form.abrirRegion());
    const regiones = await tolerante(() => form.opcionesDeLaHoja('Seleccionar región'));
    await form.capturarEvidencia(cp, 8, 'lista de regiones');
    expect(regiones.length, `16 regiones de Chile (${regiones.join(' | ')})`).toBe(16);
    expect(regiones, 'la Región Metropolitana figura como "Metropolitana"').toContain(REGION_RM);
    await tolerante(() => form.elegir(REGION_RM));
    await tolerante(() => form.abrirComuna());
    const comunas = await tolerante(() => form.opcionesDeLaHoja('Seleccionar comuna'));
    await form.capturarEvidencia(cp, 10, 'lista de comunas de la Región Metropolitana');
    for (const c of ['Santiago', 'Las Condes', 'La Florida', 'Maipú', 'Puente Alto']) expect(comunas, `incluye ${c}`).toContain(c);
    const ajenas = comunas.filter((c) => ['Machalí', 'Rancagua', 'Valparaíso', 'Viña del Mar', 'Concepción'].includes(c));
    expect(ajenas, `comunas de otras regiones en la lista de la RM (${comunas.length} comunas)`).toEqual([]);
    await form.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-018 · Continuar desde el formulario manual lleva al PIN con la dirección precargada [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-018';
    const region = token(testData, 'REGION')!;
    const comuna = token(testData, 'COMUNA')!;
    const [callenum] = token(testData, 'DIRECCION_MISMA_TIENDA')!.split(',');
    const numero = callenum.match(/\d+/)![0];
    const via = callenum.replace(numero, '').trim();
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    await modal.buscar(via.slice(0, 2));
    await tolerante(() => expect(modal.botonAgregar, '"Agregar"').toBeVisible({ timeout: 20000 }));
    const form = await tolerante(() => modal.tapAgregar());
    await tolerante(() => form.waitUntilReady());
    await form.capturarEvidencia(cp, 6, 'formulario Dirección manual');
    await completarFormulario(form, region, comuna, via, numero);
    await form.capturarEvidencia(cp, 7, 'formulario completo');
    await tolerante(() => form.continuar.tap());
    const detalle = new DetalleDireccionScreen(screen, p);
    await tolerante(() => expect(detalle.titulo, 'confirmación con PIN (B2C-99)').toBeVisible({ timeout: 45000 }));
    await tolerante(() => expect(detalle.mapa, 'mapa con el PIN').toBeVisible());
    const d = await tolerante(() => detalle.direccion());
    test.info().annotations.push({ type: 'dirección en B2C-99', description: d });
    await detalle.capturarEvidencia(cp, 8, 'Detalles de la dirección precargados');
    expect(d, 'calle precargada').toMatch(/Vicu[ñn]a Mackenna/i);
    expect(d, 'numeración precargada').toMatch(new RegExp(`(?<!\\d)${numero}(?!\\d)`));
    expect(d, 'comuna precargada').toMatch(new RegExp(comuna, 'i'));
    expect(d, 'región precargada').toMatch(new RegExp(region, 'i'));
    await detalle.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-030 · El header del invitado muestra la dirección de la sesión con el formato definido [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-030';
    const dir = token(testData, 'DIRECCION_DESPACHO_002')!;
    await invitadoConDireccion(screen, device, bundleId!, p, dir);
    const nav = new NavBar(screen, p);
    const header = await textoHeader(nav);
    const icono = await nav.iconoDerechoEsMas().catch((e) => ({ esMas: null as any, detalle: String(e) }));
    test.info().annotations.push({ type: 'Store Locator', description: `«${header}»; ícono derecho: ${icono.esMas ? '+' : 'edición'} (${icono.detalle})` });
    await nav.capturarEvidencia(cp, 4, 'Store Locator del header con la dirección');
    expect(header, 'calle').toMatch(/Vilanova/i);
    expect(header, 'numeración').toMatch(/122/);
    expect(header, 'comuna').toMatch(/Las Condes/i);
    expect(icono.esMas, 'el ícono derecho es el de edición, no el "+" de sin método').toBe(false);
    await nav.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-031 · La dirección del invitado no persiste al cerrar y volver a abrir la App [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-031';
    const dir = token(testData, 'DIRECCION_DESPACHO_002')!;
    await invitadoConDireccion(screen, device, bundleId!, p, dir);
    const nav = new NavBar(screen, p);
    const antes = await textoHeader(nav);
    await nav.capturarEvidencia(cp, 4, 'dirección del invitado en el header');
    await device.terminateApp(bundleId!);
    await dormir(3000);
    await device.launchApp(bundleId!);
    await dormir(12000);
    await tolerante(() => nav.waitUntilReady());
    const despues = await textoHeader(nav);
    test.info().annotations.push({ type: 'Store Locator', description: `antes de cerrar: «${antes}»; tras reabrir: «${despues}»` });
    await nav.capturarEvidencia(cp, 6, 'Home tras cerrar y reabrir la App');
    expect(despues, 'el header vuelve a "Elige una forma de entrega"').toMatch(/Elige una forma de entrega/i);
    expect(despues, 'la dirección anterior no se muestra').not.toMatch(/Vilanova/i);
    await nav.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-035 · El formulario manual acepta los caracteres especiales +, - y / en la dirección [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-035';
    const region = token(testData, 'REGION')!;
    const comuna = token(testData, 'COMUNA')!;
    const especial = token(testData, 'DIRECCION_CARACTERES_ESPECIALES')!;
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    await modal.buscar('Pa');
    await tolerante(() => expect(modal.botonAgregar, '"Agregar"').toBeVisible({ timeout: 20000 }));
    const form = await tolerante(() => modal.tapAgregar());
    await tolerante(() => form.waitUntilReady());
    await form.capturarEvidencia(cp, 6, 'formulario Dirección manual');
    await completarFormulario(form, region, comuna, especial, '120');
    const escrito = ((await tol(() => form.calle.getText())) || '').trim();
    test.info().annotations.push({ type: 'campo Dirección', description: `«${escrito}»` });
    await form.capturarEvidencia(cp, 8, 'Dirección con caracteres especiales');
    expect(escrito, 'el campo mantiene el texto tal como se escribió').toBe(especial);
    expect(await visibleEn(screen.getByText(/inv[aá]lid|no permitid|caracteres/i), 2000), 'sin mensaje de error').toBe(false);
    await tolerante(() => expect(form.continuar, '"Continuar con detalle de la dirección" habilitado').toBeEnabled({ timeout: 10000 }));
    await tolerante(() => form.continuar.tap());
    const detalle = new DetalleDireccionScreen(screen, p);
    await tolerante(() => expect(detalle.titulo, 'confirmación con PIN (B2C-99)').toBeVisible({ timeout: 45000 }));
    const d = await tolerante(() => detalle.direccion());
    test.info().annotations.push({ type: 'dirección en B2C-99', description: d });
    await detalle.capturarEvidencia(cp, 10, 'Detalles de la dirección');
    expect(d, 'la calle se muestra precargada con +, - y /').toContain(especial);
    await detalle.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-036 · Una dirección manual sin numeración se visualiza con S/N [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-036';
    // {DIRECCION_SIN_NUMERO} = "Metropolitana, Las Condes, Las Condes": Región, Comuna y Dirección.
    const [, comuna, via] = token(testData, 'DIRECCION_SIN_NUMERO')!.split(',').map((s) => s.trim());
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    const form = await abrirFormularioManual(modal, cp);
    await tolerante(() => form.abrirRegion());
    await tolerante(() => form.elegir(REGION_RM));
    await tolerante(() => form.abrirComuna());
    await tolerante(() => form.elegir(comuna));
    await tolerante(() => form.escribirCalle(via));
    await form.capturarEvidencia(cp, 7, 'Región, Comuna y Dirección sin numeración');
    await tolerante(() => form.continuar.tap());
    const detalle = new DetalleDireccionScreen(screen, p);
    await tolerante(() => expect(detalle.titulo, 'confirmación con PIN (B2C-99)').toBeVisible({ timeout: 45000 }));
    await detalle.capturarEvidencia(cp, 8, 'Detalles de la dirección');
    await tolerante(() => detalle.botonConfirmar.tap());

    const sinCobertura = new SinCoberturaModal(screen, p);
    expect(await visibleEn(sinCobertura.titulo, 8000), 'precondición: la dirección tiene cobertura').toBe(false);
    const nav = new NavBar(screen, p);
    await tolerante(() => expect(nav.metodoDeEntrega, 'dirección en el header').toHaveText(new RegExp(via, 'i'), { timeout: 45000 }));
    await nav.capturarEvidencia(cp, 10, 'Store Locator del header con la dirección');
    await tolerante(() => expect(nav.metodoDeEntrega, 'S/N en el header').toHaveText(/S\/N/));
    await tolerante(() => nav.tapMetodoDeEntrega());
    await tolerante(() => modal.waitUntilReady());
    const activa = await tolerante(() => modal.direccionActiva());
    await modal.capturarEvidencia(cp, 12, 'modal con la dirección activa');
    expect(activa?.texto ?? '', 'dirección activa con S/N en el modal').toMatch(/S\/N/);
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-038 · Al buscar un Plus Code de Google la dirección se agrega sin problemas [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-038';
    const plus = token(testData, 'DIRECCION_PLUS_CODE')!; // "HG74+86G Las Condes, Chile"
    const modal = await abrirModalInvitado(screen, device, bundleId!, p, cp);
    await modal.buscar(plus);
    // El token ya termina en ", Chile", así que el texto del buscador casaría con cualquier regex
    // que busque la sugerencia por ese final. La fila de Google trae dos renglones ("HG74+86G Las
    // Condes" / "Chile"): se toca el primero con texto exacto, que el buscador no iguala.
    const sugerencia = screen.getByText(plus.replace(/,\s*Chile$/i, ''), { exact: true });
    await tolerante(() => sugerencia.waitFor({ state: 'visible', timeout: 30000 }));
    await modal.capturarEvidencia(cp, 6, 'sugerencia de Google para el Plus Code');
    await tolerante(() => sugerencia.tap());
    const detalle = new DetalleDireccionScreen(screen, p);
    await tolerante(() => expect(detalle.titulo, 'confirmación con PIN (B2C-99)').toBeVisible({ timeout: 45000 }));
    await detalle.capturarEvidencia(cp, 8, 'Detalles de la dirección con el Plus Code');
    const direccion = await tolerante(() => detalle.direccion());
    test.info().annotations.push({ type: 'dirección en B2C-99', description: direccion });
    expect(direccion, 'Comuna Las Condes precargada').toMatch(/Las Condes/i);
    expect(direccion, 'Región Metropolitana precargada').toMatch(/Metropolitana/i);
    await tolerante(() => detalle.botonConfirmar.tap());
    expect(await visibleEn(new SinCoberturaModal(screen, p).titulo, 8000), 'la dirección tiene cobertura (sin mensaje de error)').toBe(false);
    const nav = new NavBar(screen, p);
    await tolerante(() => expect(nav.metodoDeEntrega, 'el header muestra la dirección seteada').toHaveText(/Las Condes/i, { timeout: 45000 }));
    await nav.capturarEvidencia(cp, 10, 'Store Locator del header con la dirección');
    await nav.capturarEvidencia(cp);
  });
});

test.describe(`B2C-26 — Store Locator, logueado (${PLATAFORMA})`, () => {
  test(`TC-B2C26-APP-008 · El modal del logueado muestra skeleton y luego la dirección activa y las guardadas [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-008';
    await asegurarApp(screen);
    await sesion(screen, p, cp, correo(testData), SALUDO);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(3000);
    const nav = await tol(() => new NavBar(screen, p).waitUntilReady());
    await nav.capturarEvidencia(cp, 2, 'Home con el Store Locator');
    await tol(() => nav.tapMetodoDeEntrega());
    // Cuadros inmediatos tras el toque: el skeleton dura un instante.
    for (let i = 0; i < 3; i++) await foto(`apk-008-f${i}`);
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await dormir(2000);
    await modal.capturarEvidencia(cp, 4, 'modal con la dirección activa y las guardadas');
    const activa = await modal.direccionActiva();
    const guardadas = await modal.direccionesGuardadas();
    test.info().annotations.push({ type: 'modal', description: `activa: ${activa?.texto ?? '(ninguna)'}; guardadas: ${guardadas.map((g) => g.etiqueta).join(' | ')}` });
    expect(activa, 'la dirección activa aparece marcada').not.toBeNull();
    await expect(modal.tituloDireccionesGuardadas, 'lista de direcciones guardadas').toBeVisible();
    expect(guardadas.length, 'al menos una dirección guardada además de la activa').toBeGreaterThan(0);
    await expect(modal.buscador, 'buscador «Calle, dirección o lugar»').toBeVisible();
    await expect(modal.activarUbicacion, '«Activar mi ubicación actual»').toBeVisible();
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-009 · Un error al cargar los métodos de entrega muestra la pantalla de error con código [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-009';
    await asegurarApp(screen);
    await sesion(screen, p, cp, token(testData, 'COMPRADOR_USER')!, SALUDO);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(3000);
    const nav = await tol(() => new NavBar(screen, p).waitUntilReady());
    const antes = await textoHeader(nav);
    await nav.capturarEvidencia(cp, 3, 'dirección activa anotada');
    const u = ups(screen);
    let despues = '';
    try {
      await cortarRed();
      await tol(() => nav.tapMetodoDeEntrega());
      await dormir(6000);
      test.info().annotations.push({ type: 'pantalla sin red', description: await textosDePantalla(new MetodoEntregaModal(screen, p)) });
      await nav.capturarEvidencia(cp, 5, 'pantalla al abrir el Store Locator con la request fallando');
      await tolerante(() => expect(u.titulo, '"Ups, algo salió mal"').toBeVisible({ timeout: 20000 }));
      await tolerante(() => expect(u.mensaje, 'mensaje "No logramos cargar la información de los métodos de entrega…"').toBeVisible());
      await tolerante(() => expect(u.codigo, 'código de error').toBeVisible());
      await tolerante(() => expect(u.reintentar, '"Reintentar"').toBeVisible());
      await tolerante(() => expect(u.volver, '"Volver al inicio"').toBeVisible());
    } finally {
      await restaurarRed();
    }
    await tol(() => u.volver.tap());
    await dormir(3000);
    despues = await textoHeader(nav);
    test.info().annotations.push({ type: 'Store Locator', description: `antes: «${antes}»; después: «${despues}»` });
    expect(despues, 'la dirección activa no cambia').toBe(antes);
    await nav.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-010 · "Reintentar" vuelve a cargar los métodos de entrega [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-010';
    await asegurarApp(screen);
    await sesion(screen, p, cp, token(testData, 'COMPRADOR_USER')!, SALUDO);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(3000);
    const nav = await tol(() => new NavBar(screen, p).waitUntilReady());
    const u = ups(screen);
    try {
      await cortarRed();
      await tol(() => nav.tapMetodoDeEntrega());
      await dormir(6000);
      test.info().annotations.push({ type: 'pantalla sin red', description: await textosDePantalla(new MetodoEntregaModal(screen, p)) });
      await nav.capturarEvidencia(cp, 4, 'pantalla de error sin red');
      await tolerante(() => expect(u.titulo, '"Ups, algo salió mal"').toBeVisible({ timeout: 20000 }));
    } finally {
      await restaurarRed();
    }
    await dormir(2000);
    await tol(() => u.reintentar.tap());
    const modal = new MetodoEntregaModal(screen, p);
    await tolerante(() => expect(modal.titulo, 'modal "Elige tu método de entrega"').toBeVisible({ timeout: 30000 }));
    await dormir(2500);
    const activa = await modal.direccionActiva();
    const guardadas = await modal.direccionesGuardadas();
    test.info().annotations.push({ type: 'modal tras Reintentar', description: `activa: ${activa?.texto}; guardadas: ${guardadas.map((g) => g.etiqueta).join(' | ')}` });
    await modal.capturarEvidencia(cp, 6, 'modal recargado');
    expect(activa, 'dirección activa marcada').not.toBeNull();
    expect(guardadas.length, 'lista de direcciones guardadas').toBeGreaterThan(0);
    await tolerante(() => expect(modal.buscador, 'buscador').toBeVisible());
    await tolerante(() => expect(modal.activarUbicacion, '"Activar mi ubicación actual"').toBeVisible());
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-019 · Elegir una dirección guardada la setea sin PIN ni OTP y mantiene la pantalla [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-019';
    await asegurarApp(screen);
    await sesion(screen, p, cp, correo(testData), SALUDO);
    const plp = await abrirPlp(screen, p, testData);
    await plp.capturarEvidencia(cp, 3, 'PLP');
    const antes = await storeLocator(screen);
    test.info().annotations.push({ type: 'Store Locator en la PLP', description: antes ?? '(no se muestra)' });
    expect(antes, 'la PLP muestra el Store Locator en el header').not.toBeNull();
    await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await dormir(2000);
    const activa = (await modal.direccionActiva())?.texto ?? '';
    const otra = (await modal.direccionesGuardadas()).find((g) => !activa.includes(g.etiqueta));
    expect(otra, 'hay una dirección guardada distinta de la activa').toBeTruthy();
    await modal.capturarEvidencia(cp, 5, 'modal antes de elegir otra dirección');
    const desde = new Date(Date.now() - 30000);
    await tol(() => modal.elegirDireccionGuardada(otra!.etiqueta));
    await dormir(5000);
    const pideOtp = await modal.autenticacionRequerida.isVisible().catch(() => false);
    await modal.capturarEvidencia(cp, 6, 'tras elegir otra dirección guardada');
    test.info().annotations.push({ type: 'OTP al elegir', description: String(pideOtp) });
    if (pideOtp) await ingresarCodigo(screen, await esperarCodigo(cp, correo(testData), desde));
    const despues = await storeLocator(screen);
    test.info().annotations.push({ type: 'Store Locator tras elegir', description: despues ?? '(no se muestra)' });
    expect(pideOtp, 'no se pide PIN ni OTP al elegir una dirección guardada').toBe(false);
    expect(despues, 'el header muestra la nueva dirección').toContain(otra!.etiqueta);
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-020 · Un error de API al cambiar de dirección muestra toast y mantiene la dirección anterior [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-020';
    const { nav, modal, header } = await abrirModalLogueado(screen, p, cp, token(testData, 'COMPRADOR_USER')!, SALUDO);
    const guardadas = await modal.direccionesGuardadas();
    expect(guardadas.length, 'precondición: al menos 2 direcciones guardadas').toBeGreaterThan(0);
    const objetivo = guardadas[0];
    await modal.capturarEvidencia(cp, 5, 'modal con las direcciones guardadas');
    const toast = screen.getByText(/no pudimos cambiar tu direcci[oó]n/i);
    try {
      await cortarRed();
      await tol(() => modal.elegirDireccionGuardada(objetivo.etiqueta));
      // Sin red la request de cambio tarda en vencer (~30-60 s) antes del toast. El toast de error
      // (franja rosada arriba del modal) no siempre llega al árbol de accesibilidad: se acepta el
      // texto o la franja en la captura.
      let visto = false;
      for (let t0 = Date.now(); !visto && Date.now() - t0 < 90000; ) {
        visto = (await visibleEn(toast, 3000)) || (await franjaToastError(screen));
        if (!visto) await dormir(3000);
      }
      test.info().annotations.push({ type: 'tras tocar sin red', description: `${objetivo.etiqueta}: toast ${visto}; pantalla: ${await textosDePantalla(modal)}` });
      await modal.capturarEvidencia(cp, 7, 'toast de error al cambiar de dirección');
      expect(visto, 'toast "Lo sentimos, no pudimos cambiar tu dirección. Inténtalo nuevamente."').toBe(true);
      await tolerante(() => expect(modal.tituloDireccionesGuardadas, 'el modal vuelve a la lista').toBeVisible({ timeout: 10000 }));
    } finally {
      await restaurarRed();
    }
    // La X del modal no está en el árbol: la dirección activa se lee en el propio modal.
    await dormir(2000);
    const despues = (await modal.direccionActiva())?.texto ?? '';
    test.info().annotations.push({ type: 'dirección activa', description: `header antes: «${header}»; activa en el modal después: «${despues}»` });
    expect(despues, 'la dirección activa sigue siendo la anotada').toContain(header.split(',')[0].trim());
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-021 · Elegir una dirección guardada sin cobertura deriva al flujo Sin cobertura [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-021';
    const { modal } = await abrirModalLogueado(screen, p, cp, token(testData, 'COMPRADOR_DIRECCION_SIN_COBERTURA_USER')!, OTRA_CUENTA);
    const activa = await modal.direccionActiva();
    const guardadas = await modal.direccionesGuardadas();
    test.info().annotations.push({ type: 'modal', description: `activa: ${activa?.texto}; guardadas: ${guardadas.map((g) => g.descripcion).join(' | ')}` });
    await modal.capturarEvidencia(cp, 4, 'modal con las direcciones de la cuenta');
    expect(guardadas.length, 'precondición: una dirección guardada no activa').toBeGreaterThan(0);
    const objetivo = guardadas.find((g) => !/Metropolitana/i.test(g.detalle)) ?? guardadas[0];
    await tol(() => modal.elegirDireccionGuardada(objetivo.etiqueta));
    const sinCob = new SinCoberturaModal(screen, p);
    const visto = await visibleEn(sinCob.titulo, 45000);
    test.info().annotations.push({ type: 'tras elegir', description: `${objetivo.descripcion}: Sin cobertura ${visto}; pantalla: ${await textosDePantalla(modal)}` });
    await sinCob.capturarEvidencia(cp, 6, 'flujo Sin cobertura (B2C-123)');
    expect(visto, 'se inicia el flujo Sin cobertura ("Aún no llegamos a esta dirección")').toBe(true);
    await tol(() => sinCob.botonCerrar.tap()).catch(() => undefined);
    await sinCob.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-023 · Elegir una dirección guardada con productos en el carro inicia el flujo de B2C-122 [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-023';
    const sku = token(testData, 'SKU_VALID_001')!;
    await asegurarApp(screen);
    await sesion(screen, p, cp, token(testData, 'COMPRADOR_USER')!, SALUDO);
    try {
      await agregarUnidades(screen, p, sku, 1);
      await tol(() => screen.getByTestId('tab-Home').tap());
      await dormir(3000);
      const nav = await tol(() => new NavBar(screen, p).waitUntilReady());
      const header = await textoHeader(nav);
      await tol(() => nav.tapMetodoDeEntrega());
      const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
      await dormir(2500);
      const activa = (await modal.direccionActiva())?.texto ?? header;
      const comunaActiva = activa.split(',').map((s) => s.trim()).find((s) => !/^\D*\d|Metropolitana|Regi[oó]n/i.test(s)) ?? '';
      const guardadas = await modal.direccionesGuardadas();
      // Una dirección de otra comuna, para que el cambio pase por otra tienda (flujo de B2C-122).
      const objetivo = guardadas.find((g) => comunaActiva && !g.detalle.includes(comunaActiva)) ?? guardadas[0];
      test.info().annotations.push({ type: 'cambio', description: `activa: ${activa}; elegida: ${objetivo?.descripcion}` });
      expect(objetivo, 'precondición: otra dirección guardada').toBeTruthy();
      await modal.capturarEvidencia(cp, 4, 'modal con el carro con productos');
      await tol(() => modal.elegirDireccionGuardada(objetivo.etiqueta));
      const agotarse = new AgotarseModal(screen, p);
      const visto = await visibleEn(agotarse.titulo, 30000);
      test.info().annotations.push({ type: 'tras elegir', description: `modal de B2C-122: ${visto}; pantalla: ${await textosDePantalla(modal)}` });
      await modal.capturarEvidencia(cp, 6, 'flujo de B2C-122 al cambiar de dirección con carro');
      expect(visto, 'se inicia el flujo de B2C-122 ("Algunos productos podrían agotarse")').toBe(true);
      // Se mantiene la dirección original.
      await tol(() => agotarse.botonNo.tap());
      await dormir(3000);
      await modal.capturarEvidencia(cp);
    } finally {
      await vaciarCarro(screen, p).catch(() => undefined);
    }
  });

  test(`TC-B2C26-APP-024 · El menú ⋮ aparece solo en las direcciones guardadas no activas [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-024';
    await asegurarApp(screen);
    await sesion(screen, p, cp, correo(testData), SALUDO);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(3000);
    const nav = await tol(() => new NavBar(screen, p).waitUntilReady());
    await tol(() => nav.tapMetodoDeEntrega());
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await dormir(2500);
    await modal.capturarEvidencia(cp, 4, 'modal con la dirección activa y las guardadas');
    const activa = await modal.direccionActiva();
    const guardadas = await modal.direccionesGuardadas();
    test.info().annotations.push({ type: 'modal', description: `activa: ${activa?.texto ?? '(ninguna)'} (menú ⋮: ${activa?.conMenu}); guardadas: ${guardadas.map((g) => `${g.etiqueta}=${g.conMenu}`).join(' | ')}` });
    expect(activa, 'la dirección activa aparece marcada').not.toBeNull();
    expect(guardadas.length, 'al menos una dirección guardada no activa').toBeGreaterThan(0);
    expect(activa!.conMenu, 'la dirección activa no muestra el menú ⋮').toBe(false);
    for (const g of guardadas) expect.soft(g.conMenu, `"${g.etiqueta}" muestra el menú ⋮`).toBe(true);
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-025 · "No gracias" en la confirmación de eliminar mantiene la dirección [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-025';
    await asegurarApp(screen);
    await sesion(screen, p, cp, correo(testData), SALUDO);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(3000);
    const nav = await tol(() => new NavBar(screen, p).waitUntilReady());
    await tol(() => nav.tapMetodoDeEntrega());
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await dormir(2500);
    const antes = await modal.direccionesGuardadas();
    expect(antes.length, 'hay una dirección guardada no activa').toBeGreaterThan(0);
    const objetivo = antes[0].etiqueta;
    await modal.capturarEvidencia(cp, 4, 'modal con las direcciones guardadas');
    await tol(() => modal.tapOpcionesDe(objetivo));
    // En la v1.0.7 el ⋮ abre directo la confirmación; si la v1.0.1 muestra antes una opción
    // "Eliminar dirección", se toca. Nunca se toca "Aceptar".
    if (!(await modal.confirmarEliminar.isVisible().catch(() => false))) {
      await tol(() => screen.getByText(/eliminar direcci[oó]n/i).first().tap());
    }
    await tol(() => expect(modal.confirmarEliminar, 'modal "¿Quieres eliminar tu dirección?"').toBeVisible({ timeout: 20000 }));
    await modal.capturarEvidencia(cp, 6, 'confirmación de eliminar con Aceptar y No gracias');
    await tol(() => modal.tapNoGracias());
    await dormir(2000);
    expect(await visibleEn(modal.confirmarEliminar, 3000), 'el modal de confirmación se cierra').toBe(false);
    const despues = await modal.direccionesGuardadas();
    test.info().annotations.push({ type: 'guardadas', description: `antes: ${antes.map((g) => g.etiqueta).join(' | ')}; después: ${despues.map((g) => g.etiqueta).join(' | ')}` });
    expect(despues.map((g) => g.etiqueta), 'la dirección sigue en la lista').toContain(objetivo);
    expect(despues.length, 'no se eliminó ninguna dirección').toBe(antes.length);
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-026 · "Aceptar" elimina la dirección y muestra el toast de éxito [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-026';
    await asegurarApp(screen);
    await sesion(screen, p, cp, correo(testData), SALUDO);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(3000);
    const nav = await tol(() => new NavBar(screen, p).waitUntilReady());
    await tol(() => nav.tapMetodoDeEntrega());
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await dormir(2500);
    const antes = await modal.direccionesGuardadas();
    // Se elimina una dirección duplicada ("Calle Uno 23 (N)", la de N más alto) para no perder
    // "Casa" ni las direcciones con nombre propio de la cuenta.
    const duplicadas = antes.filter((g) => /^Calle Uno 23 \(\d+\)$/.test(g.etiqueta))
      .sort((a, b) => Number(b.etiqueta.match(/\d+/g)!.pop()) - Number(a.etiqueta.match(/\d+/g)!.pop()));
    expect(duplicadas.length, 'hay una dirección duplicada no activa que eliminar').toBeGreaterThan(0);
    const objetivo = duplicadas[0].etiqueta;
    test.info().annotations.push({ type: 'dirección eliminada', description: `${objetivo}; guardadas antes: ${antes.map((g) => g.etiqueta).join(' | ')}` });
    await modal.capturarEvidencia(cp, 4, 'modal con las direcciones guardadas');
    await tol(() => modal.tapOpcionesDe(objetivo));
    if (!(await modal.confirmarEliminar.isVisible().catch(() => false))) {
      await tol(() => screen.getByText(/eliminar direcci[oó]n/i).first().tap());
    }
    await tol(() => expect(modal.confirmarEliminar, 'modal "¿Quieres eliminar tu dirección?"').toBeVisible({ timeout: 20000 }));
    await modal.capturarEvidencia(cp, 6, 'confirmación de eliminar');
    await tol(() => screen.getByRole('button', { name: 'Aceptar' }).tap());
    const toast = screen.getByText(/Tu direcci[oó]n fue eliminada con [eé]xito/i);
    await tol(() => expect(toast, 'toast "Tu dirección fue eliminada con éxito."').toBeVisible({ timeout: 30000 }));
    await modal.capturarEvidencia(cp, 8, 'toast de éxito tras eliminar');
    await tol(() => expect(toast, 'el toast se cierra solo (a los 4 s)').not.toBeVisible({ timeout: 12000 }));
    const despues = await modal.direccionesGuardadas();
    test.info().annotations.push({ type: 'guardadas después', description: despues.map((g) => g.etiqueta).join(' | ') });
    expect(despues.map((g) => g.etiqueta), 'la dirección desaparece de la lista').not.toContain(objetivo);
    expect(despues.length, 'la lista tiene una dirección menos').toBe(antes.length - 1);
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-027 · Un error al eliminar muestra el toast de error y la dirección permanece [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-027';
    const { modal } = await abrirModalLogueado(screen, p, cp, token(testData, 'COMPRADOR_USER')!, SALUDO);
    const antes = await modal.direccionesGuardadas();
    expect(antes.length, 'precondición: una dirección no activa').toBeGreaterThan(0);
    // Si la request llegara a salir, que se borre una duplicada y no "Casa".
    const objetivo = (antes.find((g) => /\(\d+\)$/.test(g.etiqueta)) ?? antes[antes.length - 1]).etiqueta;
    await modal.capturarEvidencia(cp, 4, 'modal con las direcciones guardadas');
    const toast = screen.getByText(/no pudimos eliminar tu direcci[oó]n/i);
    try {
      await tol(() => modal.tapOpcionesDe(objetivo));
      if (!(await modal.confirmarEliminar.isVisible().catch(() => false))) await tol(() => screen.getByText(/eliminar direcci[oó]n/i).first().tap());
      await tolerante(() => expect(modal.confirmarEliminar, '"¿Quieres eliminar tu dirección?"').toBeVisible({ timeout: 20000 }));
      await modal.capturarEvidencia(cp, 6, 'confirmación de eliminar');
      await cortarRed();
      await tol(() => screen.getByRole('button', { name: 'Aceptar' }).tap());
      const visto = await visibleEn(toast, 30000);
      test.info().annotations.push({ type: 'tras Aceptar sin red', description: `${objetivo}: toast ${visto}; pantalla: ${await textosDePantalla(modal)}` });
      await modal.capturarEvidencia(cp, 8, 'toast de error al eliminar');
      expect(visto, 'toast "Lo sentimos, no pudimos eliminar tu dirección. Inténtalo nuevamente."').toBe(true);
      await dormir(8000);
      expect(await toast.isVisible().catch(() => false), 'el toast no se cierra solo (se cierra con la X)').toBe(true);
    } finally {
      await restaurarRed();
    }
    await dormir(2000);
    const despues = await modal.direccionesGuardadas();
    test.info().annotations.push({ type: 'guardadas', description: `antes: ${antes.map((g) => g.etiqueta).join(' | ')}; después: ${despues.map((g) => g.etiqueta).join(' | ')}` });
    expect(despues.map((g) => g.etiqueta), 'la dirección sigue en la lista').toContain(objetivo);
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-028 · El header del logueado sin dirección en sesión muestra la de su última compra [Logueado] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-028';
    await arrancarInvitado(screen, device, bundleId!, p);
    const nav0 = new NavBar(screen, p);
    await tolerante(() => expect(nav0.textoSinMetodo, 'precondición: sin dirección activa en la sesión').toBeVisible({ timeout: 30000 }));
    await nav0.capturarEvidencia(cp, 2, 'Home sin dirección activa');
    await sesion(screen, p, cp, correo(testData), SALUDO);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(4000);
    const header = await storeLocator(screen);
    test.info().annotations.push({ type: 'Store Locator tras el login', description: header ?? '(no se muestra)' });
    await new NavBar(screen, p).capturarEvidencia(cp, 6, 'Store Locator del header tras iniciar sesión');
    expect(header, 'el header muestra el Store Locator').not.toBeNull();
    expect(header, 'ya no pide elegir una forma de entrega').not.toMatch(SIN_METODO);
    expect(header, 'muestra "Desde" con la ventana de la última compra').toMatch(/Desde/i);
    await new NavBar(screen, p).capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-029 · El header del logueado sin historial muestra la dirección seteada en la sesión [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-029';
    const dir = token(testData, 'DIRECCION_DESPACHO_002')!;
    await asegurarApp(screen);
    await sesion(screen, p, cp, token(testData, 'COMPRADOR_SIN_HISTORIAL_USER')!, OTRA_CUENTA);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(3000);
    const nav = await tol(() => new NavBar(screen, p).waitUntilReady());
    await nav.capturarEvidencia(cp, 2, 'Home de la cuenta sin historial');
    const detalle = await elegirDireccion(screen, p, calle(dir), patronSugerencia(dir));
    // "Lo sentimos, no pudimos procesar tu solicitud" es intermitente en DEV al agregar la dirección:
    // es la precondición del paso 3, así que se reintenta hasta 3 veces.
    const errorProcesar = screen.getByText(/no pudimos procesar tu solicitud/i);
    const otp = screen.getByText('Autenticación requerida');
    for (let i = 1; ; i++) {
      const desde = new Date(Date.now() - 30000);
      await tolerante(() => detalle.botonConfirmar.tap());
      // Agregar una dirección con sesión pide OTP ("Autenticación requerida", v1.0.1).
      if (await visibleEn(otp, 20000)) {
        await nav.capturarEvidencia(cp, 3, 'OTP al agregar la dirección');
        await ingresarCodigo(screen, await esperarCodigo(cp, token(testData, 'COMPRADOR_SIN_HISTORIAL_USER')!, desde));
      }
      if (await visibleEn(nav.metodoDeEntrega.filter({ hasText: /122/ }), 45000)) break;
      const err = await visibleEn(errorProcesar, 1000);
      test.info().annotations.push({ type: `agregar dirección, intento ${i}`, description: err ? 'Lo sentimos, no pudimos procesar tu solicitud' : 'sin respuesta' });
      if (i >= 3) break;
      await dormir(5000);
    }
    await tolerante(() => expect(nav.metodoDeEntrega, 'el header muestra la dirección seteada').toHaveText(/122/, { timeout: 15000 }));
    const header = await textoHeader(nav);
    await nav.capturarEvidencia(cp, 4, 'Store Locator con la dirección seteada');
    await tol(() => nav.tapMetodoDeEntrega());
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await dormir(2500);
    const activa = await modal.direccionActiva();
    test.info().annotations.push({ type: 'header / activa', description: `«${header}» / ${activa?.texto}; guardadas: ${(await modal.direccionesGuardadas()).map((g) => g.descripcion).join(' | ')}` });
    await modal.capturarEvidencia(cp, 6, 'modal con la dirección seteada como activa');
    expect(header, 'header con la dirección seteada').toMatch(/Vilanova/i);
    expect(activa?.texto ?? '', 'el modal la muestra como activa').toMatch(/Vilanova.*122|122.*Vilanova/i);
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-033 · La dirección activa se mantiene en el header al navegar por la App [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-033';
    await asegurarApp(screen);
    await sesion(screen, p, cp, correo(testData), SALUDO);
    const vistas: Record<string, string | null> = {};
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(3000);
    vistas.Home = await storeLocator(screen);
    await new NavBar(screen, p).capturarEvidencia(cp, 2, 'Home');
    const plp = await abrirPlp(screen, p, testData);
    vistas.PLP = await storeLocator(screen);
    await plp.capturarEvidencia(cp, 3, 'PLP');
    await tol(() => plp.abrirPrimerProducto());
    const pdp = await tol(() => new PdpScreen(screen, p).waitUntilReady());
    await dormir(2500);
    vistas.PDP = await storeLocator(screen);
    await pdp.capturarEvidencia(cp, 4, 'PDP');
    // La PDP no tiene barra de pestañas: se vuelve con «atrás» hasta verla.
    for (let i = 0; i < 3 && !(await screen.getByTestId('tab-Buscar').isVisible().catch(() => false)); i++) { await disp.volver(); await dormir(2000); }
    const tabs = await tol(() => new TabBar(screen, p).waitUntilReady());
    await tol(() => tabs.tapBuscar());
    const buscar = await tol(() => new BuscarScreen(screen, p).waitUntilReady());
    const termino = token(testData, 'SEARCH_TERM_001')!;
    const srp = await tol(() => buscar.buscar(termino));
    await tol(() => buscar.resultadoPara(termino).waitFor({ state: 'visible', timeout: 30000 }));
    vistas['Resultados de búsqueda'] = await storeLocator(screen);
    await srp.capturarEvidencia(cp, 5, 'resultados de búsqueda');
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(2500);
    const n = await nodos(screen);
    const carro = n.find((x) => /^Ir al carro$|^Mi carro$/i.test(x.label));
    if (carro) await tol(() => screen.getByText(carro.label).first().tap());
    else await tol(() => screen.getByRole('button', { name: /carro/i }).first().tap());
    await dormir(4000);
    vistas.Carro = tiene(await nodos(screen), /Mi carro|Tu carro est/i) ? await storeLocator(screen) : '(no se abrió el carro)';
    await new NavBar(screen, p).capturarEvidencia(cp, 6, 'Carro');
    test.info().annotations.push({ type: 'Store Locator por pantalla', description: Object.entries(vistas).map(([k, v]) => `${k}: ${v ?? '(no se muestra)'}`).join(' | ') });
    for (const [k, v] of Object.entries(vistas)) expect.soft(v, `${k} muestra el Store Locator`).not.toBeNull();
    const textos = Object.values(vistas).filter((v): v is string => !!v && !v.startsWith('('));
    expect.soft(new Set(textos).size, 'la misma dirección en todas las pantallas').toBeLessThanOrEqual(1);
  });

  test(`TC-B2C26-APP-034 · Al reiniciar sesión se recupera la dirección de la última compra o la última seteada [Logueado] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-034';
    await arrancarInvitado(screen, device, bundleId!, p);
    const nav0 = new NavBar(screen, p);
    const antes = await storeLocator(screen);
    await nav0.capturarEvidencia(cp, 2, 'Home antes de iniciar sesión');
    await sesion(screen, p, cp, correo(testData), SALUDO);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(4000);
    const despues = await storeLocator(screen);
    test.info().annotations.push({ type: 'Store Locator', description: `antes: ${antes ?? '(no se muestra)'}; después del login: ${despues ?? '(no se muestra)'}` });
    await new NavBar(screen, p).capturarEvidencia(cp, 6, 'Store Locator del header tras iniciar sesión');
    expect(despues, 'el header muestra el Store Locator').not.toBeNull();
    expect(despues, 'el header muestra una dirección (no pide elegir una forma de entrega)').not.toMatch(SIN_METODO);
    await new NavBar(screen, p).capturarEvidencia(cp);
  });

  test(`TC-B2C26-APP-037 · Una dirección sin numeración se guarda en el perfil con "S/N" [Logueado] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C26-APP-037';
    // {DIRECCION_SIN_NUMERO} = "Metropolitana, Las Condes, Las Condes": Región, Comuna y Dirección.
    const [region, comuna, via] = token(testData, 'DIRECCION_SIN_NUMERO')!.split(',').map((s) => s.trim());
    await asegurarApp(screen);
    await sesion(screen, p, cp, correo(testData), SALUDO);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(3000);
    const nav = await tol(() => new NavBar(screen, p).waitUntilReady());
    await tol(() => nav.tapMetodoDeEntrega());
    const modal = await tol(() => new MetodoEntregaModal(screen, p).waitUntilReady());
    await dormir(2500);
    await modal.capturarEvidencia(cp, 4, 'modal del logueado');
    await modal.buscar('Av');
    await tol(() => expect(modal.botonAgregar, '"Agregar"').toBeVisible({ timeout: 20000 }));
    const form = await tol(() => modal.tapAgregar());
    await tol(() => form.waitUntilReady());
    await tol(() => form.abrirRegion());
    await tol(() => form.elegir(region));
    await tol(() => form.abrirComuna());
    await tol(() => form.elegir(comuna));
    await tol(() => form.escribirCalle(via));
    await form.capturarEvidencia(cp, 7, 'Región, Comuna y Dirección sin numeración');
    await tol(() => form.continuar.tap());
    const detalle = new DetalleDireccionScreen(screen, p);
    await tol(() => expect(detalle.titulo, 'confirmación con PIN (B2C-99)').toBeVisible({ timeout: 45000 }));
    await detalle.capturarEvidencia(cp, 8, 'Detalles de la dirección');
    const desde = new Date(Date.now() - 30000);
    await tol(() => detalle.botonConfirmar.tap());
    // El flujo puede pedir OTP (B2C-125) tras un loader: se espera hasta 45 s a que aparezca el
    // modal y el código se busca en Gmail como en el login.
    if (await visibleEn(modal.autenticacionRequerida, 45000)) {
      await ingresarCodigo(screen, await esperarCodigo(cp, correo(testData), desde));
    }
    expect(await visibleEn(new SinCoberturaModal(screen, p).titulo, 6000), 'precondición: la dirección tiene cobertura').toBe(false);
    await tol(() => expect(nav.metodoDeEntrega, 'dirección seteada en el header').toHaveText(new RegExp(via, 'i'), { timeout: 60000 }));
    await nav.capturarEvidencia(cp, 10, 'Store Locator del header con la dirección nueva');
    // Paso 9: la dirección nueva en el modal con "S/N".
    await tol(() => nav.tapMetodoDeEntrega());
    await tol(() => modal.waitUntilReady());
    await dormir(2500);
    const antesTextos = (await modal.textos()).map((t) => t.texto);
    await modal.capturarEvidencia(cp, 12, 'modal con la dirección nueva');
    test.info().annotations.push({ type: 'modal tras guardar', description: antesTextos.filter((t) => /S\/N|Las Condes/i.test(t)).join(' | ') });
    expect(antesTextos.some((t) => /S\/N/.test(t)), 'la dirección nueva se muestra con S/N en el modal').toBe(true);
    await tol(() => modal.cerrar());
    // Paso 10: cerrar sesión, volver a entrar y revisar de nuevo.
    await tol(() => screen.getByTestId('tab-Mi cuenta').tap());
    await dormir(3000);
    await tol(() => new MiCuentaScreen(screen, p).cerrarSesion());
    await dormir(4000);
    await sesion(screen, p, cp, correo(testData), SALUDO);
    await tol(() => screen.getByTestId('tab-Home').tap());
    await dormir(3000);
    await tol(() => new NavBar(screen, p).tapMetodoDeEntrega());
    await tol(() => modal.waitUntilReady());
    await dormir(2500);
    const despuesTextos = (await modal.textos()).map((t) => t.texto);
    await modal.capturarEvidencia(cp, 14, 'modal tras volver a iniciar sesión');
    test.info().annotations.push({ type: 'modal tras relogin', description: despuesTextos.filter((t) => /S\/N|Las Condes/i.test(t)).join(' | ') });
    expect(despuesTextos.some((t) => /S\/N/.test(t)), 'la dirección sigue con S/N tras volver a iniciar sesión').toBe(true);
    await modal.capturarEvidencia(cp);
  });
});
