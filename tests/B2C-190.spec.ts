import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { LoadedTestData } from './support/testData';
import { esperarOtp, marcaOtp } from './support/otp';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { LoginModal } from './pages/LoginModal';
import { PDPPage } from './pages/PDPPage';
import { CarroPage } from './pages/CarroPage';
import { DatosEntregaPage } from './pages/DatosEntregaPage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { AgotarseModal } from './pages/AgotarseModal';
import { RecibeAlguienMasModal } from './pages/RecibeAlguienMasModal';

/**
 * B2C-190 — "¿Recibe alguien más?": registrar a un tercero que recibe el pedido, en Datos de entrega.
 *
 * Quedan sin `test()`, y conviene que se entienda por qué:
 * - D/M-004, 005, 007, 008, 010, 018, 019 y 020: necesitan registrar (o corregir hacia) un tercero
 *   válido con {RUT_TERCERO}, y ese RUT (12.345.678-9) tiene el dígito verificador mal (el de
 *   12.345.678 es 5): el modal lo rechaza con "Ingrese un valor válido" y "Confirmar" no se habilita.
 *   Además {TELEFONO_TERCERO} trae el prefijo 569, y el campo solo acepta los 8 dígitos posteriores.
 * - D/M-006, 009 y 011: {TERCERO_API_ENDPOINT} en TBD. D/M-022: {TARJETA_ONECLICK_001} sin fila.
 *
 * El CTA del modal se llama "Confirmar" en DEV; la planilla lo llama "Guardar datos de tercero".
 * Solo D/M-003 afirma el nombre; las validaciones afirman el estado del CTA, sea cual sea su nombre.
 */

/** Sesión de {USER_AUTH_001} para esta suite. No se commitea. */
const SESION = path.resolve('.qa/auth/b190-user.json');

function correoUsuario(testData: LoadedTestData): string {
  return token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
}

function declarado(testData: LoadedTestData, nombre: string): string {
  const valor = token(testData, nombre);
  if (!valor) throw new Error(`Falta {${nombre}} en el Excel de data: el TC lo declara en su Test data`);
  return valor;
}

/** Inicia sesión reutilizando el storageState; si no sirve, por correo + OTP. */
async function iniciarSesion(page: Page, testData: LoadedTestData): Promise<PaginaHabilitada> {
  if (fs.existsSync(SESION)) {
    await page.context().addCookies(JSON.parse(fs.readFileSync(SESION, 'utf-8')).cookies ?? []);
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  if (await login.disparador.isVisible().catch(() => false)) {
    const desde = marcaOtp();
    await login.pedirCodigo(correoUsuario(testData));
    await login.ingresarCodigo(await esperarOtp(correoUsuario(testData), desde, { digitos: 6 }));
  }
  await login.descartarPasskey();
  fs.mkdirSync(path.dirname(SESION), { recursive: true });
  await page.context().storageState({ path: SESION });
  return home;
}

/** "Algunos productos podrían agotarse" → "Sí, continuar" (si aparece) y el OTP de "Autenticación requerida". */
async function confirmarConOtp(page: Page, testData: LoadedTestData, cuenta = 'USER_AUTH_001'): Promise<void> {
  const correo = declarado(testData, cuenta).split('/')[0].trim();
  const agotarse = new AgotarseModal(page);
  const desde = marcaOtp();
  if (await agotarse.root.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
    await agotarse.botonSi.click();
  }
  const modal = new MetodoEntregaModal(page);
  if (await modal.modalOtp.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
    await new LoginModal(page).escribirCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
    await modal.modalOtp.waitFor({ state: 'hidden', timeout: 30000 });
  }
}

/** Precondición común: sesión, carro con {SKU_VALID_001} x {UNIDADES_SOBRE_MINIMO} y Datos de entrega cargada. */
async function irADatosDeEntrega(page: Page, testData: LoadedTestData, cp: string): Promise<DatosEntregaPage> {
  await iniciarSesion(page, testData);
  const pdp = await new PDPPage(page).abrir(declarado(testData, 'SKU_VALID_001'));
  await pdp.fijarCantidad(Number(declarado(testData, 'UNIDADES_SOBRE_MINIMO')));
  const carro = await new CarroPage(page).goto();
  await expect(carro.botonContinuarEntrega, 'el carro supera el mínimo de compra').toBeVisible({ timeout: 30000 });
  await carro.capturarEvidencia(cp, 2, 'carro sobre el mínimo de compra');
  await carro.continuarConLaEntrega();
  const entrega = new DatosEntregaPage(page);
  await entrega.waitUntilReady();
  await expect(page.getByText(/ME-034/), 'Datos de entrega carga sin el error ME-034').toHaveCount(0);
  return entrega;
}

/** Deja activo el despacho a {DIRECCION_DESPACHO_001} desde el Store Locator del header. */
async function volverADespacho(page: Page, testData: LoadedTestData, cuenta = 'USER_AUTH_001'): Promise<void> {
  const direccion = declarado(testData, 'DIRECCION_DESPACHO_001');
  const home = await new PaginaHabilitada(page).goto();
  await home.header.storeLocator.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(3000);
  const enHeader = ((await home.header.storeLocator.innerText()) ?? '').replace(/\s+/g, ' ');
  if (enHeader.includes(direccion.split(',')[0])) return;
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.tabDespachoDomicilio.click();
  await modal.root.getByRole('button').filter({ hasText: direccion.split(',')[0] }).first().click();
  await confirmarConOtp(page, testData, cuenta);
  await page.waitForTimeout(3000);
}

/** Caso de validación: completa los campos que el TC da por válidos, aplica el valor inválido y sale del campo. */
async function casoValidacion(
  page: Page,
  testData: LoadedTestData,
  cp: string,
  campo: 'rut' | 'nombre' | 'telefono',
  valorInvalido: string | null,
) {
  test.setTimeout(300000);
  const entrega = await irADatosDeEntrega(page, testData, cp);
  const modal = await new RecibeAlguienMasModal(page).abrir();
  await entrega.capturarEvidencia(cp, 6, 'modal «¿Recibe alguien más?»', { elemento: modal.root });
  const validos = {
    rut: declarado(testData, 'RUT_TERCERO'),
    nombre: declarado(testData, 'NOMBRE_TERCERO'),
    telefono: declarado(testData, 'TELEFONO_TERCERO'),
  };
  const campos = { rut: modal.rut, nombre: modal.nombre, telefono: modal.telefono };
  for (const c of ['rut', 'nombre', 'telefono'] as const) {
    if (c !== campo) await modal.escribir(campos[c], validos[c]);
  }
  await modal.escribir(modal.apellido, declarado(testData, 'APELLIDO_TERCERO'));
  if (valorInvalido === null) {
    await campos[campo].click();
    await campos[campo].fill('');
  } else {
    await modal.escribir(campos[campo], valorInvalido);
  }
  await modal.salir();
  const valor = await campos[campo].inputValue();
  test.info().annotations.push({ type: 'valor en el campo', description: JSON.stringify({ campo, valor, largo: valor.length }) });
  await entrega.capturarEvidencia(cp, 8, `campo ${campo} tras salir`, { elemento: modal.root });
  await expect(modal.errorDe(campo), `bajo ${campo} se muestra «Ingrese un valor válido»`).toBeVisible({ timeout: 10000 });
  await expect(modal.cta, 'el CTA del modal queda deshabilitado').toBeDisabled();
  await entrega.capturarEvidencia(cp);
}

test.describe('B2C-190 — ¿Recibe alguien más?', () => {
  for (const [ff, vp, L, sufijo] of [
    ['Desktop 1440x900', DESKTOP, 'D', 'Desktop'],
    ['Mobile 390x844', MOBILE, 'M', 'Mobile'],
  ] as const) {
    test.describe(ff, () => {
      test.use(vp);

      test(`TC-B2C190-${L}-001 · Con despacho sin tercero se muestra la opción «¿Recibe alguien más?» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        test.setTimeout(300000);
        const cp = `TC-B2C190-${L}-001`;
        const entrega = await irADatosDeEntrega(page, testData, cp);
        await expect(entrega.contenido, 'despacho a la dirección declarada').toContainText(declarado(testData, 'DIRECCION_DESPACHO_001').split(',')[0]);
        const modal = new RecibeAlguienMasModal(page);
        await expect(modal.disparador, 'se muestra «¿Recibe alguien más?»').toBeVisible({ timeout: 20000 });
        await entrega.capturarEvidencia(cp, 4, 'Datos de entrega con «¿Recibe alguien más?»');
        await modal.abrir();
        await expect(modal.root, 'la opción es seleccionable: abre su modal').toBeVisible();
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-003 · El modal «¿Recibe alguien más?» muestra todos sus elementos [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        test.setTimeout(300000);
        const cp = `TC-B2C190-${L}-003`;
        const entrega = await irADatosDeEntrega(page, testData, cp);
        const modal = await new RecibeAlguienMasModal(page).abrir();
        await entrega.capturarEvidencia(cp, 6, 'modal «¿Recibe alguien más?»', { elemento: modal.root });
        await expect.soft(modal.cerrar, 'X para cerrar').toBeVisible();
        await expect.soft(modal.titulo, 'título').toHaveText(/^¿recibe alguien m[áa]s\?$/i);
        await expect.soft(modal.textoSeguridad, 'texto de seguridad').toHaveText(
          'Por tu seguridad, deberás completar todos los datos para validar la identidad de quien recibe.',
        );
        for (const [nombre, campo] of [['RUT', modal.rut], ['Nombre', modal.nombre], ['Apellido', modal.apellido], ['Teléfono', modal.telefono]] as const) {
          await expect.soft(campo, `campo ${nombre}* vacío`).toHaveValue('');
        }
        await expect.soft(modal.rut, 'RUT con placeholder 12.345.678-9').toHaveAttribute('placeholder', '12.345.678-9');
        await expect.soft(modal.prefijoTelefono, 'Teléfono con prefijo «+569»').toBeVisible();
        await expect.soft(modal.cta, 'CTA «Guardar datos de tercero»').toHaveText(/^guardar datos de tercero$/i);
        await expect.soft(modal.cta, 'CTA deshabilitado').toBeDisabled();
        await expect.soft(modal.loRecibireYo, 'botón «Lo recibiré yo»').toBeVisible();
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-012 · Un RUT con dígito verificador inválido muestra «Ingrese un valor válido» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        await casoValidacion(page, testData, `TC-B2C190-${L}-012`, 'rut', declarado(testData, 'RUT_DV_INVALIDO'));
      });

      test(`TC-B2C190-${L}-013 · Un RUT sin puntos ni guion muestra «Ingrese un valor válido» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        await casoValidacion(page, testData, `TC-B2C190-${L}-013`, 'rut', declarado(testData, 'RUT_SIN_FORMATO'));
      });

      test(`TC-B2C190-${L}-014 · Un campo obligatorio vacío muestra «Ingrese un valor válido» al salir [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        await casoValidacion(page, testData, `TC-B2C190-${L}-014`, 'nombre', null);
      });

      test(`TC-B2C190-${L}-015 · Un nombre con números o símbolos muestra «Ingrese un valor válido» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        await casoValidacion(page, testData, `TC-B2C190-${L}-015`, 'nombre', declarado(testData, 'NOMBRE_CON_NUMEROS'));
      });

      test(`TC-B2C190-${L}-016 · Un nombre de más de 30 caracteres muestra «Ingrese un valor válido» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        await casoValidacion(page, testData, `TC-B2C190-${L}-016`, 'nombre', declarado(testData, 'NOMBRE_31_CARACTERES'));
      });

      test(`TC-B2C190-${L}-017 · Un teléfono sin 9 dígitos muestra «Ingrese un valor válido» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        await casoValidacion(page, testData, `TC-B2C190-${L}-017`, 'telefono', declarado(testData, 'TELEFONO_CORTO'));
      });

      test(`TC-B2C190-${L}-021 · Dejar Teléfono vacío muestra «Ingrese un valor válido» al salir [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        await casoValidacion(page, testData, `TC-B2C190-${L}-021`, 'telefono', null);
      });

      test(`TC-B2C190-${L}-002 · Con retiro en tienda sin tercero se muestra la opción «¿Recibe alguien más?» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        test.setTimeout(480000);
        const cp = `TC-B2C190-${L}-002`;
        await iniciarSesion(page, testData);
        try {
          // Precondición: retiro en {TIENDA_RETIRO_001}.
          const home = await new PaginaHabilitada(page).goto();
          await home.header.storeLocator.click();
          const metodo = await new MetodoEntregaModal(page).esperarAbierto();
          await metodo.tabRetiroEnTienda.click();
          await metodo.elegirTienda(declarado(testData, 'TIENDA_RETIRO_001'));
          await confirmarConOtp(page, testData);
          await page.waitForTimeout(3000);
          const entrega = await irADatosDeEntrega(page, testData, cp);
          await expect(entrega.contenido, 'retiro en la tienda declarada').toContainText(declarado(testData, 'TIENDA_RETIRO_001').replace(/^unimarc\s+/i, ''));
          const modal = new RecibeAlguienMasModal(page);
          await expect(modal.disparador, 'se muestra «¿Recibe alguien más?»').toBeVisible({ timeout: 20000 });
          await entrega.capturarEvidencia(cp, 4, 'Datos de entrega con retiro y «¿Recibe alguien más?»');
          await modal.abrir();
          await expect(modal.root, 'la opción es seleccionable: abre su modal').toBeVisible();
          await entrega.capturarEvidencia(cp);
        } finally {
          await volverADespacho(page, testData);
        }
      });
    });
  }
});

// ---------------------------------------------------------------- registro, edición y eliminación del tercero (2026-12-11)
//
// Data corregida el 2026-12-11 (con ok del analista): {RUT_TERCERO} 12345678-5, {TELEFONO_TERCERO} 8 dígitos,
// {UNIDADES_SOBRE_MINIMO} 15 (11 × $1.350 ya no supera $20.000), {TARJETA_ONECLICK_001} …6623 (la enrolada) y
// {TERCERO_API_ENDPOINT} con los dos endpoints que usa la HU, separados por « ; »: el alta (POST smu-otp/recipient,
// tras el OTP) y la edición/eliminación (PATCH del shipment del basket, sin OTP). Los errores ME-038/039/040 se
// provocan bloqueando esa request en el navegador del test, como el «Network request blocking» que pide el TC.

/** Las URL de {TERCERO_API_ENDPOINT}: [alta, edición/eliminación]. */
function endpointsTercero(testData: LoadedTestData): [RegExp, RegExp] {
  const globs = declarado(testData, 'TERCERO_API_ENDPOINT').split(/\s*;\s*/);
  const re = (g: string) => new RegExp('^' + g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^?]*') + '(\\?.*)?$');
  return [re(globs[0]), re(globs[1])];
}

async function bloquear(page: Page, url: RegExp, metodo: 'POST' | 'PATCH'): Promise<void> {
  await page.route((u) => url.test(u.href), (r) => (r.request().method() === metodo ? r.abort('failed') : r.fallback()));
  test.info().annotations.push({ type: 'bloqueo', description: `${metodo} ${url.source.slice(0, 120)}` });
}

/** Login por correo + OTP en Mobile (pantalla del código con botón «Validar»), como B2C-193. */
async function loginMobile(page: Page, correo: string): Promise<void> {
  const login = new LoginModal(page);
  const boton = page.getByRole('button', { name: /^(validar|continuar)$/i }).locator('visible=true').first();
  const desde = marcaOtp();
  await login.pedirCodigo(correo);
  await login.primerDigito.fill(await esperarOtp(correo, desde, { digitos: 6 }));
  await boton.click();
  await login.primerDigito.waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(3000);
  await login.descartarPasskey();
}

/** Sesión de la cuenta del token, con storageState propio por cuenta y form-factor. */
async function sesionDe(page: Page, testData: LoadedTestData, cuenta: string, movil: boolean): Promise<void> {
  const correo = declarado(testData, cuenta).split('/')[0].trim();
  const ruta = path.resolve(`.qa/auth/b190-${cuenta.toLowerCase()}-${movil ? 'm' : 'd'}.json`);
  if (fs.existsSync(ruta)) {
    const g = JSON.parse(fs.readFileSync(ruta, 'utf-8'));
    await page.context().addCookies(g.cookies ?? []);
    const ls: Record<string, string> = {};
    for (const o of g.origins ?? []) for (const e of o.localStorage ?? []) ls[e.name] = e.value;
    await page.addInitScript((d) => { for (const [k, v] of Object.entries(d)) { try { localStorage.setItem(k, v as string); } catch { /* sin acceso */ } } }, ls);
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  if (await login.disparador.isVisible().catch(() => false)) {
    test.info().setTimeout(test.info().timeout + 10 * 60_000);
    if (movil) await loginMobile(page, correo);
    else {
      const desde = marcaOtp();
      await login.pedirCodigo(correo);
      await login.ingresarCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
    }
  }
  await login.descartarPasskey();
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  await page.context().storageState({ path: ruta });
}

/**
 * Precondición común de los casos de tercero: sesión de la cuenta, despacho a {DIRECCION_DESPACHO_001}, carro con
 * exactamente {SKU_VALID_001} x {UNIDADES_SOBRE_MINIMO} y «Datos de entrega» cargada sin tercero registrado.
 */
async function entregaSinTercero(page: Page, testData: LoadedTestData, cp: string, cuenta: string, movil: boolean): Promise<{ entrega: DatosEntregaPage; modal: RecibeAlguienMasModal }> {
  test.setTimeout(600000);
  await sesionDe(page, testData, cuenta, movil);
  await volverADespacho(page, testData, cuenta);
  const vacio = await new CarroPage(page).goto();
  if (!(await vacio.carroVacio.isVisible().catch(() => false))) await vacio.vaciar();
  const pdp = await new PDPPage(page).abrir(declarado(testData, 'SKU_VALID_001'));
  await pdp.fijarCantidad(Number(declarado(testData, 'UNIDADES_SOBRE_MINIMO')));
  const carro = await new CarroPage(page).goto();
  await expect(carro.botonContinuarEntrega, 'el carro supera el mínimo de compra').toBeVisible({ timeout: 30000 });
  await carro.capturarEvidencia(cp, 2, 'carro sobre el mínimo de compra');
  await carro.continuarConLaEntrega();
  const entrega = new DatosEntregaPage(page);
  await entrega.waitUntilReady();
  await expect(entrega.contenido, 'despacho a la dirección declarada').toContainText(declarado(testData, 'DIRECCION_DESPACHO_001').split(',')[0], { timeout: 20000 });
  const modal = new RecibeAlguienMasModal(page);
  await modal.disparador.or(modal.editar).first().waitFor({ state: 'visible', timeout: 20000 });
  if (await modal.editar.isVisible().catch(() => false)) {
    // Un tercero de un caso anterior: se quita para partir de la precondición del TC.
    await modal.abrirEdicion();
    await modal.loRecibireYo.click();
    await modal.root.waitFor({ state: 'hidden', timeout: 30000 });
    await modal.disparador.waitFor({ state: 'visible', timeout: 30000 });
    await page.waitForTimeout(5000); // deja pasar el toast de eliminación antes de seguir
    test.info().annotations.push({ type: 'preparación', description: 'se quitó un tercero que quedó de un caso anterior' });
  }
  await entrega.capturarEvidencia(cp, 4, 'Datos de entrega con «¿Recibe alguien más?»');
  return { entrega, modal };
}

/** Completa el modal con el tercero de la planilla (o el que se pase). */
async function completarTercero(modal: RecibeAlguienMasModal, testData: LoadedTestData, sobre: Partial<Record<'rut' | 'nombre' | 'apellido' | 'telefono', string>> = {}): Promise<void> {
  await modal.escribir(modal.rut, sobre.rut ?? declarado(testData, 'RUT_TERCERO'));
  await modal.escribir(modal.nombre, sobre.nombre ?? declarado(testData, 'NOMBRE_TERCERO'));
  await modal.escribir(modal.apellido, sobre.apellido ?? declarado(testData, 'APELLIDO_TERCERO'));
  await modal.escribir(modal.telefono, sobre.telefono ?? declarado(testData, 'TELEFONO_TERCERO'));
  await modal.salir();
}

/** «Guardar datos de tercero» → «Autenticación requerida» → código del correo del comprador → «Continuar». */
async function guardarConOtp(page: Page, testData: LoadedTestData, modal: RecibeAlguienMasModal, cuenta: string): Promise<string[]> {
  const correo = declarado(testData, cuenta).split('/')[0].trim();
  const otp = new MetodoEntregaModal(page).modalOtp;
  const desde = marcaOtp();
  await modal.cta.click();
  await otp.waitFor({ state: 'visible', timeout: 30000 });
  // Este «Autenticación requerida» se envía solo al completar los 6 dígitos (sin «Continuar», 2026-12-11).
  const login = new LoginModal(page);
  await login.primerDigito.fill(await esperarOtp(correo, desde, { digitos: 6 }));
  const avisos = modal.textosDeAvisos(9000);
  const continuar = login.botonContinuarCodigo;
  if (await continuar.waitFor({ state: 'visible', timeout: 2000 }).then(() => true, () => false)) await continuar.click().catch(() => {});
  await otp.waitFor({ state: 'hidden', timeout: 30000 });
  return avisos;
}

/** Precondición «Hay un tercero registrado en la sesión»: lo registra con su OTP. */
async function conTercero(page: Page, testData: LoadedTestData, cp: string, cuenta: string, movil: boolean) {
  const r = await entregaSinTercero(page, testData, cp, cuenta, movil);
  await r.modal.abrir();
  await completarTercero(r.modal, testData);
  await guardarConOtp(page, testData, r.modal, cuenta);
  await expect(r.modal.resumen, 'precondición: tercero registrado').toBeVisible({ timeout: 30000 });
  await r.entrega.capturarEvidencia(cp, 4, 'precondición: tercero registrado');
  return r;
}

const soloDigitos = (s: string) => s.replace(/\D/g, '');
const ME_ACTUALIZAR = /no pudimos actualizar los datos de qui[ée]n recibir[áa] tu compra\.? int[ée]ntalo nuevamente/i;

test.describe('B2C-190 — Registrar, editar y quitar al tercero', { tag: '@otp' }, () => {
  for (const [ff, vp, L, sufijo] of [
    ['Desktop 1440x900', DESKTOP, 'D', 'Desktop'],
    ['Mobile 390x844', MOBILE, 'M', 'Mobile'],
  ] as const) {
    const movil = L === 'M';
    test.describe(ff, () => {
      // serviceWorkers: 'block' — en WebKit (Mobile) el page.route no veía las requests del tercero y el bloqueo
      // de ME-038/039/040 no se aplicaba (2026-12-11: el alta respondió 200 con la ruta activa).
      test.use({ ...vp, serviceWorkers: 'block' });
      const C = 'USER_AUTH_001';

      test(`TC-B2C190-${L}-004 · Con datos válidos Guardar datos de tercero envía el OTP al correo del comprador [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-004`;
        const { entrega, modal } = await entregaSinTercero(page, testData, cp, C, movil);
        await modal.abrir();
        await completarTercero(modal, testData);
        await entrega.capturarEvidencia(cp, 7, 'modal completo', { elemento: modal.root });
        const pedidoOtp = page.waitForRequest((r) => /\/smu-otp\/v1\/organizations\/[^/]+\/request/.test(r.url()), { timeout: 30000 });
        const otp = new MetodoEntregaModal(page).modalOtp;
        const desde = marcaOtp();
        await modal.cta.click();
        const cuerpo = JSON.parse((await pedidoOtp).postData() ?? '{}');
        await expect(otp, 'se abre «Autenticación requerida»').toBeVisible({ timeout: 30000 });
        await entrega.capturarEvidencia(cp, 9, 'modal «Autenticación requerida»');
        const correo = declarado(testData, C).split('/')[0].trim();
        test.info().annotations.push({ type: 'pedido de OTP', description: JSON.stringify(cuerpo) });
        expect(cuerpo.identifier, 'el OTP se pide para el correo del comprador').toBe(correo);
        expect(JSON.stringify(cuerpo), 'el pedido de OTP no lleva el teléfono del tercero').not.toContain(soloDigitos(declarado(testData, 'TELEFONO_TERCERO')));
        // El código llega al correo del comprador (esperarOtp lo lee de su casilla).
        const codigo = await esperarOtp(correo, desde, { digitos: 6 });
        expect(codigo, 'llega un código OTP al correo del comprador').toMatch(/^\d{6}$/);
        await expect(otp).toContainText(/c[óo]digo de verificaci[óo]n al correo/i);
        await new MetodoEntregaModal(page).cerrarOtp();
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-005 · Con OTP válido el tercero queda registrado y se muestra su resumen [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-005`;
        const { entrega, modal } = await entregaSinTercero(page, testData, cp, C, movil);
        await modal.abrir();
        await completarTercero(modal, testData);
        const avisos = await guardarConOtp(page, testData, modal, C);
        test.info().annotations.push({ type: 'avisos', description: JSON.stringify(avisos) });
        await entrega.capturarEvidencia(cp, 10, 'Mis Envíos tras el OTP');
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 15000 });
        await expect(modal.resumen, 'resumen con el nombre').toContainText(declarado(testData, 'NOMBRE_TERCERO'));
        await expect(modal.resumen, 'resumen con el teléfono').toContainText(declarado(testData, 'TELEFONO_TERCERO'));
        await expect(modal.editar, 'opción «Editar»').toBeVisible();
        await expect(modal.disparador, 'ya no se muestra «¿Recibe alguien más?»').toBeHidden();
        expect(avisos.join(' | '), 'toast de guardado').toMatch(/los datos de quien recibir[áa] tu compra se guardaron correctamente/i);
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-006 · Un error al guardar el tercero muestra el banner ME-038 y no lo registra [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-006`;
        const { entrega, modal } = await entregaSinTercero(page, testData, cp, C, movil);
        await bloquear(page, endpointsTercero(testData)[0], 'POST');
        await modal.abrir();
        await completarTercero(modal, testData);
        await guardarConOtp(page, testData, modal, C);
        await page.waitForTimeout(2000);
        await entrega.capturarEvidencia(cp, 10, 'Mis Envíos tras el error');
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 15000 });
        await expect(modal.aviso(/no pudimos guardar los datos de quien recibir[áa] tu compra\.? int[ée]ntalo nuevamente/i), 'banner ME-038').toBeVisible({ timeout: 15000 });
        await expect(modal.resumen, 'el tercero no queda registrado').toBeHidden();
        await expect(modal.disparador, '«¿Recibe alguien más?» sigue visible').toBeVisible();
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-007 · Editar abre el modal con los datos del tercero precargados [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-007`;
        const { entrega, modal } = await conTercero(page, testData, cp, C, movil);
        await modal.abrirEdicion();
        await entrega.capturarEvidencia(cp, 6, 'modal de edición', { elemento: modal.root });
        expect(soloDigitos(await modal.rut.inputValue()), 'RUT precargado').toBe(soloDigitos(declarado(testData, 'RUT_TERCERO')));
        await expect(modal.nombre, 'Nombre precargado').toHaveValue(declarado(testData, 'NOMBRE_TERCERO'));
        await expect(modal.apellido, 'Apellido precargado').toHaveValue(declarado(testData, 'APELLIDO_TERCERO'));
        await expect(modal.telefono, 'Teléfono precargado').toHaveValue(declarado(testData, 'TELEFONO_TERCERO'));
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-008 · Guardar la edición actualiza el tercero sin pedir OTP [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-008`;
        const { entrega, modal } = await conTercero(page, testData, cp, C, movil);
        await modal.abrirEdicion();
        await modal.escribir(modal.nombre, declarado(testData, 'NOMBRE_TERCERO_2'));
        await modal.escribir(modal.telefono, declarado(testData, 'TELEFONO_TERCERO_2'));
        await modal.salir();
        await entrega.capturarEvidencia(cp, 7, 'edición con los nuevos datos', { elemento: modal.root });
        await modal.cta.click();
        const pidioOtp = await new MetodoEntregaModal(page).modalOtp.waitFor({ state: 'visible', timeout: 6000 }).then(() => true, () => false);
        await entrega.capturarEvidencia(cp, 9, 'Mis Envíos tras guardar');
        expect(pidioOtp, 'no se solicita OTP').toBe(false);
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 15000 });
        await expect(modal.resumen, 'nuevo nombre').toContainText(declarado(testData, 'NOMBRE_TERCERO_2'));
        await expect(modal.resumen, 'nuevo teléfono').toContainText(declarado(testData, 'TELEFONO_TERCERO_2'));
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-009 · Un error al actualizar el tercero muestra ME-039 y conserva los datos [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-009`;
        const { entrega, modal } = await conTercero(page, testData, cp, C, movil);
        await bloquear(page, endpointsTercero(testData)[1], 'PATCH');
        await modal.abrirEdicion();
        await modal.escribir(modal.nombre, declarado(testData, 'NOMBRE_TERCERO_2'));
        await modal.salir();
        await modal.cta.click();
        await page.waitForTimeout(2500);
        await entrega.capturarEvidencia(cp, 8, 'Mis Envíos tras el error');
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 15000 });
        await expect(modal.aviso(ME_ACTUALIZAR), 'mensaje ME-039').toBeVisible({ timeout: 15000 });
        await expect(modal.resumen, 'la tarjeta mantiene el nombre original').toContainText(declarado(testData, 'NOMBRE_TERCERO'));
        await expect(modal.editar, '«Editar» disponible').toBeVisible();
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-011 · Un error al eliminar el tercero muestra ME-040, cierra el modal y conserva los datos [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-011`;
        const { entrega, modal } = await conTercero(page, testData, cp, C, movil);
        await bloquear(page, endpointsTercero(testData)[1], 'PATCH');
        await modal.abrirEdicion();
        await modal.loRecibireYo.click();
        await page.waitForTimeout(2500);
        await entrega.capturarEvidencia(cp, 7, 'Mis Envíos tras el error');
        await expect(modal.aviso(ME_ACTUALIZAR), 'mensaje ME-040').toBeVisible({ timeout: 15000 });
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 15000 });
        await expect(modal.resumen, 'mantiene el nombre').toContainText(declarado(testData, 'NOMBRE_TERCERO'));
        await expect(modal.resumen, 'mantiene el teléfono').toContainText(declarado(testData, 'TELEFONO_TERCERO'));
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-018 · Al corregir el campo el error desaparece y se habilita el CTA [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-018`;
        const { entrega, modal } = await entregaSinTercero(page, testData, cp, C, movil);
        await modal.abrir();
        await completarTercero(modal, testData, { rut: declarado(testData, 'RUT_DV_INVALIDO') });
        await expect(modal.errorDe('rut'), 'paso 9: error bajo RUT').toBeVisible({ timeout: 10000 });
        await entrega.capturarEvidencia(cp, 9, 'RUT inválido con error', { elemento: modal.root });
        await modal.escribir(modal.rut, declarado(testData, 'RUT_TERCERO'));
        await modal.salir();
        await entrega.capturarEvidencia(cp, 10, 'RUT corregido', { elemento: modal.root });
        await expect(modal.errorDe('rut'), 'el error desaparece').toBeHidden({ timeout: 10000 });
        await expect(modal.cta, 'CTA «Guardar datos de tercero» habilitado').toBeEnabled();
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-019 · En la edición un dato inválido deja deshabilitado Guardar datos de tercero [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-019`;
        const { entrega, modal } = await conTercero(page, testData, cp, C, movil);
        await modal.abrirEdicion();
        await modal.escribir(modal.nombre, declarado(testData, 'NOMBRE_CON_NUMEROS'));
        await modal.salir();
        await entrega.capturarEvidencia(cp, 7, 'Nombre inválido en la edición', { elemento: modal.root });
        await expect(modal.errorDe('nombre'), 'bajo Nombre «Ingrese un valor válido»').toBeVisible({ timeout: 10000 });
        await expect(modal.cta, 'CTA deshabilitado').toBeDisabled();
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-020 · El tercero se mantiene al salir y volver a Mis Envíos en la misma sesión [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-020`;
        const { modal } = await conTercero(page, testData, cp, C, movil);
        const carro = await new CarroPage(page).goto();
        await carro.capturarEvidencia(cp, 5, 'de vuelta en el carro');
        await carro.continuarConLaEntrega();
        const entrega = new DatosEntregaPage(page);
        await entrega.waitUntilReady();
        await modal.resumen.or(modal.disparador).first().waitFor({ state: 'visible', timeout: 20000 });
        await entrega.capturarEvidencia(cp, 6, 'Mis Envíos al volver');
        await expect(modal.resumen, 'resumen con el nombre').toContainText(declarado(testData, 'NOMBRE_TERCERO'));
        await expect(modal.resumen, 'resumen con el teléfono').toContainText(declarado(testData, 'TELEFONO_TERCERO'));
        await expect(modal.editar, 'opción «Editar»').toBeVisible();
        await entrega.capturarEvidencia(cp);
      });

      // Al final del grupo: deja la cuenta sin tercero.
      test(`TC-B2C190-${L}-010 · Lo recibiré yo elimina al tercero sin OTP y muestra el toast [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-010`;
        const { entrega, modal } = await conTercero(page, testData, cp, C, movil);
        await modal.abrirEdicion();
        await entrega.capturarEvidencia(cp, 6, 'modal de edición', { elemento: modal.root });
        await modal.loRecibireYo.click();
        const [avisos, pidioOtp] = await Promise.all([
          modal.textosDeAvisos(7000),
          new MetodoEntregaModal(page).modalOtp.waitFor({ state: 'visible', timeout: 6000 }).then(() => true, () => false),
        ]);
        test.info().annotations.push({ type: 'avisos', description: JSON.stringify(avisos) });
        await entrega.capturarEvidencia(cp, 8, 'Mis Envíos sin tercero');
        expect(pidioOtp, 'no pide OTP').toBe(false);
        await expect(modal.root, 'el modal se cierra').toBeHidden({ timeout: 15000 });
        await expect(modal.resumen, 'el resumen del tercero desaparece').toBeHidden();
        await expect(modal.disparador, 'vuelve «¿Recibe alguien más?»').toBeVisible();
        expect(avisos.join(' | '), 'toast de eliminación').toMatch(/los datos fueron eliminados correctamente/i);
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C190-${L}-022 · Al generar la compra los datos del tercero se eliminan de la sesión [Logueado] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C190-${L}-022`;
        const O = 'COMPRADOR_ONECLICK_USER';
        const { entrega, modal } = await conTercero(page, testData, cp, O, movil);
        // Pasos 5-8 — Ir a pagar, tarjeta OneClick, Pagar y finalizar.
        await entrega.botonIrAPagar.click();
        await page.waitForURL(/\/checkout(\?|$)/, { timeout: 60000 });
        const ultimos4 = declarado(testData, 'TARJETA_ONECLICK_001').slice(-4);
        const tarjeta = page.getByText(new RegExp(`\\*{4}${ultimos4}`)).locator('visible=true').first();
        await tarjeta.waitFor({ state: 'visible', timeout: 30000 });
        await tarjeta.click();
        const pagar = page.getByRole('button', { name: /pagar y finalizar/i }).locator('visible=true').first();
        await expect(pagar, '«Pagar y finalizar» habilitado con la tarjeta elegida').toBeEnabled({ timeout: 15000 });
        await entrega.capturarEvidencia(cp, 7, 'Mi Pago con la tarjeta OneClick');
        await pagar.click();
        await page.waitForURL((u) => !/\/checkout\/?$/.test(u.pathname), { timeout: 120000 });
        await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(4000);
        const confirmacion = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
        test.info().annotations.push({ type: 'confirmación', description: `${page.url()} — ${confirmacion.slice(0, 300)}` });
        await entrega.capturarEvidencia(cp, 8, 'Confirmación del pedido', { fullPage: true });
        expect(confirmacion, 'paso 8: el pago termina en la Confirmación del pedido').toMatch(/gracias|confirmaci[óo]n|n[°ºo]\.? de pedido|tu pedido/i);
        // Pasos 9-11 — nueva compra, sin cerrar sesión.
        const pdp = await new PDPPage(page).abrir(declarado(testData, 'SKU_VALID_001'));
        await pdp.fijarCantidad(Number(declarado(testData, 'UNIDADES_SOBRE_MINIMO')));
        const carro = await new CarroPage(page).goto();
        await carro.continuarConLaEntrega();
        const nueva = new DatosEntregaPage(page);
        await nueva.waitUntilReady();
        await modal.disparador.or(modal.resumen).first().waitFor({ state: 'visible', timeout: 20000 });
        await nueva.capturarEvidencia(cp, 10, 'Mis Envíos de la nueva compra');
        await expect(modal.resumen, 'sin el resumen del tercero').toBeHidden();
        await expect(modal.editar, 'sin «Editar»').toBeHidden();
        await expect(modal.disparador, 'se ofrece «¿Recibe alguien más?»').toBeVisible();
        await modal.abrir();
        await nueva.capturarEvidencia(cp, 11, 'modal vacío', { elemento: modal.root });
        for (const [n, c] of [['RUT', modal.rut], ['Nombre', modal.nombre], ['Apellido', modal.apellido], ['Teléfono', modal.telefono]] as const) {
          await expect(c, `${n} vacío`).toHaveValue('');
        }
        await nueva.capturarEvidencia(cp);
      });
    });
  }
});
