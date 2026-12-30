import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import { TabBar } from './pages/TabBar';
import { BuscarScreen } from './pages/BuscarScreen';
import { ListadoScreen } from './pages/ListadoScreen';
import { PdpScreen } from './pages/PdpScreen';
import { CucardaShelf, type NodoShelf } from './pages/CucardaShelf';
import { tolerante } from './support/tolerante';
import { asegurarApp } from './support/appLista';
import { arrancarInvitado, invitadoConDireccion, visibleEn } from './support/entregaApp';
import { sesion } from './support/sesionOtp';
import * as disp from './support/dispositivo';
import { AMBAS } from './support/plataformaApp';

/**
 * B2C-64 APP — Shelf simplificada en los resultados del buscador de la app (planilla SP1, 23 TC).
 *
 * APP-001…019 los ejecutó Daniel Uñuruco el 2026-11-27 en un Samsung SM-A075M, sin spec. Aquí están
 * los que quedaron Pendiente en Android (020–023). La planilla no declara «Plataforma:», así que
 * corren solo en Android (la app ya instalada) e iOS queda Pendiente.
 *
 * Explorado en el emulador Pixel 4 API 33 (1080x2280) con la app v1.0.1, el 2026-12-30:
 * - Buscar por el SKU («000000000000007407-UN») trae un único resultado, la tarjeta `product-<sku>`.
 *   Los términos de texto («leche descremada colun») no lo traen.
 * - Favoritos es un Button «Agregar a mis productos» / «Quitar de mis productos» en la franja superior
 *   de la tarjeta (ver CucardaShelf). Si un invitado lo toca, se abre «¡Hola, inicia sesión o regístrate!».
 * - uiautomator a veces no vuelca los resultados: los pasos van con `tolerante`.
 */
const SALUDO = /Karl|Comprador/i;
const LOGIN = /inicia sesi[óo]n o reg[íi]strate/i;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sku = (td: any) => token(td, 'SKU_VALID_001')!;

/** Reintenta `leer` hasta que cumpla `ok` (mobilewright no trae expect.poll). Devuelve el último valor. */
async function hasta<T>(leer: () => Promise<T>, ok: (v: T) => boolean, ms = 20000): Promise<T> {
  const fin = Date.now() + ms;
  let v = await leer().catch(() => undefined as unknown as T);
  while (!ok(v) && Date.now() < fin) { await dormir(1500); v = await leer().catch(() => undefined as unknown as T); }
  return v;
}

async function abrirShelf(screen: any, p: any, cp: string, s: string, paso = 2): Promise<{ srp: ListadoScreen; shelf: CucardaShelf }> {
  await asegurarApp(screen);
  const tabs = await tolerante(() => new TabBar(screen, p).waitUntilReady());
  await tolerante(() => tabs.tapBuscar());
  const buscar = await tolerante(() => new BuscarScreen(screen, p).waitUntilReady());
  const srp = await tolerante(() => buscar.buscar(s));
  await expect(buscar.resultadoPara(s), `resultados para ${s}`).toBeVisible({ timeout: 30000 });
  await expect(srp.tarjeta(s), `shelf simplificada de ${s}`).toBeVisible({ timeout: 20000 });
  await dormir(1500);
  await srp.capturarEvidencia(cp, paso, 'modal de búsqueda con la shelf del producto');
  return { srp, shelf: new CucardaShelf(screen, p) };
}

/** El botón de Favoritos de la tarjeta (con su label: «Agregar…» inactivo, «Quitar…» activo). */
async function favorito(shelf: CucardaShelf, s: string): Promise<NodoShelf> {
  const f = await tolerante(async () => {
    const r = (await shelf.franja(s))?.favorito;
    if (!r) throw new Error(`no se ve el botón de Favoritos de ${s}`);
    return r;
  });
  return f;
}

/** Nodo de un texto dentro de la tarjeta (nombre del producto). */
async function nodoEnShelf(shelf: CucardaShelf, s: string, re: RegExp): Promise<NodoShelf> {
  return tolerante(async () => {
    const n = (await shelf.delShelf(s)).find((x) => re.test(x.label));
    if (!n) throw new Error(`la tarjeta de ${s} no muestra ${re}`);
    return n;
  });
}

for (const PLATAFORMA of AMBAS) test.describe(`B2C-64 — Shelf simplificada del buscador (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 600000 });

  test(`TC-B2C64-APP-020 · Favoritos en la shelf simplificada pide iniciar sesión al invitado [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C64-APP-020';
    const tabs = await arrancarInvitado(screen, device, bundleId!, p);
    await tabs.capturarEvidencia(cp, 1, 'app abierta sin sesión');
    const { srp, shelf } = await abrirShelf(screen, p, cp, sku(testData));
    const antes = await favorito(shelf, sku(testData));
    expect(antes.label, 'Favoritos inactivo antes del toque').toMatch(/^Agregar a mis productos$/);
    await disp.tocarNodo(antes);
    await expect(screen.getByText(LOGIN), 'la app pide iniciar sesión o registrarse').toBeVisible({ timeout: 15000 });
    await srp.capturarEvidencia(cp, 4, 'toque en Favoritos: pide iniciar sesión');
    await tolerante(() => screen.getByRole('button', { name: 'Cerrar' }).tap());
    await dormir(2000);
    const despues = await favorito(shelf, sku(testData));
    expect(despues.label, 'Favoritos no cambia de estado: el producto no queda como favorito').toMatch(/^Agregar a mis productos$/);
    await srp.capturarEvidencia(cp, 5, 'tras cerrar el login, Favoritos sigue inactivo');
  });

  test(`TC-B2C64-APP-021 · Favoritos en la shelf simplificada marca y desmarca el producto [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C64-APP-021';
    const s = sku(testData);
    const nombre = /Leche descremada Colun 1 L/i;
    const correo = token(testData, 'COMPRADOR_USER')!.split('/')[0].trim();
    await asegurarApp(screen);
    const tabs = await sesion(screen, p, cp, correo, SALUDO);
    await tabs.capturarEvidencia(cp, 1, 'app con sesión iniciada');
    let { srp, shelf } = await abrirShelf(screen, p, cp, s);
    const inicial = await favorito(shelf, s);
    if (!/^Agregar a mis productos$/.test(inicial.label)) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${s} ya está en Mis Favoritos de ${correo}`);
    await disp.tocarNodo(inicial);
    expect(await hasta(async () => (await favorito(shelf, s)).label, (v) => /^Quitar de mis productos$/.test(String(v)), 15000), 'al marcarlo, Favoritos queda activo').toMatch(/^Quitar de mis productos$/);
    await srp.capturarEvidencia(cp, 3, 'Favoritos activo tras marcarlo');
    await tolerante(() => tabs.tab('Mis productos').tap());
    await dormir(5000);
    await expect(screen.getByText(nombre).first(), 'el producto aparece en Mis Favoritos').toBeVisible({ timeout: 20000 });
    await srp.capturarEvidencia(cp, 4, 'Mis productos con el producto marcado');
    ({ srp, shelf } = await abrirShelf(screen, p, cp, s, 5));
    const activo = await favorito(shelf, s);
    await disp.tocarNodo(activo);
    expect(await hasta(async () => (await favorito(shelf, s)).label, (v) => /^Agregar a mis productos$/.test(String(v)), 15000), 'al desmarcarlo, Favoritos vuelve a inactivo').toMatch(/^Agregar a mis productos$/);
    await srp.capturarEvidencia(cp, 6, 'Favoritos inactivo tras desmarcarlo');
    await tolerante(() => tabs.tab('Mis productos').tap());
    await dormir(5000);
    await expect(screen.getByText(nombre), 'el producto sale de Mis Favoritos').toHaveCount(0, { timeout: 20000 });
    await srp.capturarEvidencia(cp, 7, 'Mis productos sin el producto');
  });

  test(`TC-B2C64-APP-022 · Agregar en la shelf simplificada agrega el producto al carro [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C64-APP-022';
    const s = sku(testData);
    const tabs = await invitadoConDireccion(screen, device, bundleId!, p, token(testData, 'DIRECCION_DESPACHO_001')!);
    await tabs.capturarEvidencia(cp, 1, 'invitado con método de entrega configurado');
    const { srp } = await abrirShelf(screen, p, cp, s);
    await tolerante(() => srp.botonAgregar(s).tap());
    const mas = screen.getByTestId(`product-increment-${s}`);
    await expect(mas, 'la shelf pasa a «En carro» con stepper').toBeVisible({ timeout: 20000 });
    await expect(srp.tarjeta(s), 'sigue en el modal de búsqueda (no abre la PDP)').toBeVisible();
    await expect(new PdpScreen(screen, p).galeria, 'no se abre la PDP').toHaveCount(0);
    expect(await hasta(() => tabs.unidadesEnElPill(), (v) => v === 1, 20000), 'el carro marca 1 unidad').toBe(1);
    await srp.capturarEvidencia(cp, 3, 'producto agregado: stepper con cantidad 1');
    await tolerante(() => mas.tap());
    expect(await hasta(() => tabs.unidadesEnElPill(), (v) => v === 2, 20000), 'con «+» el carro pasa a 2').toBe(2);
    await srp.capturarEvidencia(cp, 4, 'con «+» la cantidad pasa a 2');
    test.info().annotations.push({ type: 'Floating Pill', description: await tabs.textoDelPill() });
  });

  test(`TC-B2C64-APP-023 · Tocar la imagen o el nombre en la shelf simplificada abre la PDP [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C64-APP-023';
    const s = sku(testData);
    const nombre = /Leche descremada Colun 1 L/i;
    await arrancarInvitado(screen, device, bundleId!, p);
    let { srp, shelf } = await abrirShelf(screen, p, cp, s);
    const pdp = new PdpScreen(screen, p);
    // Favoritos y "Agregar" no abren la PDP (sin método de entrega "Agregar" pide elegirlo).
    await disp.tocarNodo(await favorito(shelf, s));
    await dormir(3000);
    expect(await visibleEn(pdp.galeria, 2000), 'Favoritos no abre la PDP').toBe(false);
    await srp.capturarEvidencia(cp, 3, 'Favoritos: no abre la PDP');
    if (await visibleEn(screen.getByRole('button', { name: 'Cerrar' }), 2000)) await tolerante(() => screen.getByRole('button', { name: 'Cerrar' }).tap());
    await dormir(1500);
    await tolerante(() => srp.botonAgregar(s).tap());
    await dormir(3000);
    expect(await visibleEn(pdp.galeria, 2000), '«Agregar» no abre la PDP').toBe(false);
    await srp.capturarEvidencia(cp, 4, '«Agregar»: no abre la PDP');
    await disp.atras();
    await dormir(2000);
    // Imagen: el tercio superior de la tarjeta, bajo la franja de Favoritos.
    ({ srp, shelf } = await abrirShelf(screen, p, cp, s, 5));
    const tarjeta = (await shelf.franja(s))!.shelf;
    await disp.tocarNodo(tarjeta, tarjeta.w / 2, 250);
    await expect(pdp.galeria, 'tocar la imagen abre la PDP').toBeVisible({ timeout: 30000 });
    await expect(screen.getByText(nombre).first(), `PDP de ${s}`).toBeVisible({ timeout: 15000 });
    await pdp.capturarEvidencia(cp, 6, 'PDP abierta desde la imagen');
    await disp.atras();
    await dormir(2500);
    ({ srp, shelf } = await abrirShelf(screen, p, cp, s, 7));
    await disp.tocarNodo(await nodoEnShelf(shelf, s, /Leche descremada/i));
    await expect(pdp.galeria, 'tocar el nombre abre la PDP').toBeVisible({ timeout: 30000 });
    await expect(screen.getByText(nombre).first(), `PDP de ${s}`).toBeVisible({ timeout: 15000 });
    await pdp.capturarEvidencia(cp, 8, 'PDP abierta desde el nombre');
  });
});
