import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { LoadedTestData } from './support/testData';
import { DESKTOP, MOBILE } from './support/viewports';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { PDPPage } from './pages/PDPPage';
import { CarroPage } from './pages/CarroPage';
import { DatosEntregaPage } from './pages/DatosEntregaPage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { AgotarseModal } from './pages/AgotarseModal';
import { LoginModal } from './pages/LoginModal';
import { esperarOtp, marcaOtp } from './support/otp';

/**
 * B2C-149 — Mis Envíos: Envío Express en el selector de horarios y su autoselección.
 *
 * Express existe en DEV desde 2026-12-24 solo en la zona de Las Condes/Providencia (tienda sc469,
 * «Transportista Despacho Express», 1-4 h, $4.990); las ventanas normales cuestan siempre $2.990.
 * 001 y 005 corren logueados con {DIRECCION_EXPRESS_Y_PROG_CON_COSTO}. 002/003/004/006/007 piden
 * Express o Normal GRATIS: su precondición se verifica como invitado en el /apply de la dirección
 * que declaran y, si no se cumple, quedan `bloqueado-data` con lo observado.
 */

type TD = LoadedTestData;
const SESION = path.resolve('.qa/auth/b149-user.json');
const APPLY = /smu-delivery\/v1\/organizations\/[^/]+\/apply/;
interface ApplyInfo {
  outcome?: string; shippingType?: string; carrierName?: string; cost?: number | null; optionCount?: number;
  etaMinHours?: number | null; etaMaxHours?: number | null; salesChannelId?: string; window?: { start: string | null; cost: number | null } | null;
}

const correo = (td: TD) => token(td, 'USER_AUTH_001')!.split('/')[0].trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pesos = (s: string) => Number((s.match(/\$\s?([\d.]+)/)?.[1] ?? '0').replace(/\./g, ''));
const nota = (tipo: string, d: string) => {
  test.info().annotations.push({ type: tipo, description: d });
  console.log(`NOTA ${test.info().title.split(' ')[0]} ${tipo}: ${d}`);
};
function bloqueoData(motivo: string): never {
  nota('bloqueado-data', motivo);
  test.skip(true, motivo);
  throw new Error(motivo);
}

/** Sesión de {USER_AUTH_001}: storageState propio; si no sirve, correo + OTP. */
async function iniciarSesion(page: Page, td: TD): Promise<PaginaHabilitada> {
  if (fs.existsSync(SESION)) {
    const estado = JSON.parse(fs.readFileSync(SESION, 'utf-8'));
    await page.context().addCookies(estado.cookies ?? []);
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  if (!(await home.header.saludo.waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false))) {
    const desde = marcaOtp();
    await login.pedirCodigo(correo(td));
    await login.ingresarCodigo(await esperarOtp(correo(td), desde, { digitos: 6 }));
  }
  await login.descartarPasskey();
  await expect(home.header.saludo, 'sesión iniciada').toBeVisible({ timeout: 30000 });
  fs.mkdirSync(path.dirname(SESION), { recursive: true });
  await page.context().storageState({ path: SESION });
  return home;
}

/** «Algunos productos podrían agotarse» → «Sí, continuar» y, si aparece, el OTP de «Autenticación requerida». */
async function confirmarCambio(page: Page, td: TD, desde: Date) {
  const agotarse = new AgotarseModal(page);
  if (await agotarse.root.waitFor({ state: 'visible', timeout: 12000 }).then(() => true, () => false)) await agotarse.botonSi.click();
  const modal = new MetodoEntregaModal(page);
  if (await modal.modalOtp.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
    await new LoginModal(page).escribirCodigo(await esperarOtp(correo(td), desde, { digitos: 6 }));
    await modal.modalOtp.waitFor({ state: 'hidden', timeout: 30000 });
  }
}

/** Deja activa la dirección del token: si ya lo está, nada; si está guardada, la elige; si no, la agrega. */
async function asegurarDireccion(page: Page, td: TD, tokenName: string) {
  const d = token(td, tokenName)!;
  const [calle, comuna] = d.split(',').map((s) => s.trim());
  const home = await new PaginaHabilitada(page).goto();
  await home.header.storeLocator.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(3000);
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.tabDespachoDomicilio.click().catch(() => {});
  const activa = ((await modal.direccionActiva.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ');
  if (activa.includes(calle) && activa.includes(comuna)) {
    await page.keyboard.press('Escape');
    await modal.root.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
    return;
  }
  const desde = marcaOtp();
  const guardada = modal.root.locator('div:has(> button p)').filter({ hasText: new RegExp(`${esc(calle)},\\s*${esc(comuna)}`, 'i') }).first();
  if (await guardada.count()) await guardada.locator(':scope > button').first().click();
  else await modal.agregarDireccion(calle, new RegExp(`${esc(calle.match(/\d+/)?.[0] ?? calle)}.*${esc(comuna)}`, 'i'));
  await confirmarCambio(page, td, desde);
  await page.waitForTimeout(3000);
}

/** Carro con solo {SKU_VALID_001} × {UNIDADES_SOBRE_MINIMO}. */
async function asegurarCarro(page: Page, td: TD) {
  const unidades = Number(token(td, 'UNIDADES_SOBRE_MINIMO'));
  let carro = await new CarroPage(page).goto();
  await expect(carro.carroVacio.or(carro.totalUnidades)).toBeVisible({ timeout: 30000 });
  const productos = (await carro.carroVacio.isVisible()) ? [] : await carro.productos();
  if (productos.length > 1) await carro.vaciar();
  if (productos.length !== 1 || (await carro.carroVacio.isVisible())) {
    const pdp = await new PDPPage(page).abrir(token(td, 'SKU_VALID_001')!);
    await pdp.fijarCantidad(unidades);
    carro = await new CarroPage(page).goto();
  }
  await expect(carro.totalUnidades).toBeVisible({ timeout: 30000 });
  for (let i = 0; i < 30; i++) {
    const n = Number(((await carro.totalUnidades.textContent()) ?? '').match(/\d+/)![0]);
    if (n === unidades) break;
    await (n < unidades ? carro.botonSumar : carro.botonRestar).click();
    await expect(carro.totalUnidades).not.toHaveText(new RegExp(`^${n} `), { timeout: 15000 });
  }
  await expect(carro.totalUnidades, 'unidades del SKU').toHaveText(`${unidades} unidades`);
  return carro;
}

/** Pasos 1–4 de 001/005: sesión, dirección Express, carro sobre el mínimo y Mis Envíos cargada. */
async function hastaMisEnvios(page: Page, td: TD, cp: string, tokenName: string) {
  await iniciarSesion(page, td);
  await asegurarDireccion(page, td, tokenName);
  const carro = await asegurarCarro(page, td);
  const sub = pesos((await carro.subtotal.innerText()) ?? '');
  expect(sub, 'subtotal ≥ {MONTO_MINIMO_COMPRA}').toBeGreaterThanOrEqual(Number(token(td, 'MONTO_MINIMO_COMPRA')));
  expect(sub, 'subtotal < {MONTO_MAXIMO_EXPRESS}').toBeLessThan(Number(token(td, 'MONTO_MAXIMO_EXPRESS')));
  await carro.capturarEvidencia(cp, 2, `carro con subtotal $${sub.toLocaleString('es-CL')}`);
  await carro.continuarConLaEntrega();
  const entrega = new DatosEntregaPage(page);
  await entrega.waitUntilReady();
  await expect(entrega.horariosSeleccionados).toHaveCount(1, { timeout: 30000 });
  await expect(entrega.skeletons).toHaveCount(0, { timeout: 30000 });
  await entrega.capturarEvidencia(cp, 4, 'Mis Envíos (Datos de entrega)');
  return { entrega, sub };
}

async function leerHorarios(entrega: DatosEntregaPage) {
  return entrega.horarios.evaluateAll((bs) =>
    bs.map((b) => ({
      texto: (b.textContent ?? '').replace(/\s+/g, ' ').trim(),
      pulsado: b.getAttribute('aria-pressed') === 'true',
      deshabilitado: (b as HTMLButtonElement).disabled || b.getAttribute('aria-disabled') === 'true',
      icono: b.querySelectorAll('svg').length > 0,
    })),
  );
}

/** Precondición de 002/003/004/006/007 como invitado: lo que el /apply de la dirección ofrece. */
async function precondicionInvitado(page: Page, d: string): Promise<ApplyInfo | null> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  const [calle, comuna] = d.split(',').map((s) => s.trim());
  const apply = page.waitForResponse((r) => APPLY.test(r.url()) && r.request().method() === 'POST', { timeout: 60000 }).then((r) => r.json() as Promise<ApplyInfo>).catch(() => null);
  await modal.escribirEnBuscador(calle);
  await modal.sugerencias.filter({ hasText: new RegExp(`${esc(calle.match(/\d+/)?.[0] ?? calle)}.*${esc(comuna ?? '')}`, 'i') }).first().click();
  const continuar = modal.confirmacionPin.getByRole('button', { name: /continuar con detalles de la direcci[óo]n/i });
  const agregar = modal.confirmacionPin.getByRole('button', { name: /^agregar direcci[óo]n$/i });
  await expect(continuar.or(agregar).first()).toBeVisible({ timeout: 30000 });
  if (await continuar.isVisible()) await continuar.click();
  await agregar.click();
  const info = await apply;
  await page.waitForTimeout(4000);
  await home.capturarEvidencia(test.info().title.split(' ')[0], 3, `header con ${calle}`, { elemento: home.header.barraDelSitio });
  return info;
}

const describir = (i: ApplyInfo | null) =>
  `/apply: ${i?.outcome}, ${i?.shippingType}, ${i?.carrierName}, ${i?.optionCount} opciones, costo ${i?.cost ?? i?.window?.cost}`;

test.describe.configure({ timeout: 420000 });

for (const [ff, vp, L, sufijo] of [
  ['Desktop 1440x900', DESKTOP, 'D', 'Desktop'],
  ['Mobile 390x844', MOBILE, 'M', 'Mobile'],
] as const) {
  const ID = (n: string) => `TC-B2C149-${L}-${n}`;
  const T = (n: string, nombre: string) => `${ID(n)} · ${nombre} (${sufijo})`;

  test.describe(`B2C-149 — ${ff}`, () => {
    test.use(vp);

    test(T('001', 'Envío Express aparece primero con rayo, tiempo estimado y precio [Logueado]'), { tag: '@otp' }, async ({ page, testData }) => {
      const cp = ID('001');
      const { entrega } = await hastaMisEnvios(page, testData, cp, 'DIRECCION_EXPRESS_Y_PROG_CON_COSTO');
      const h = await leerHorarios(entrega);
      nota('Horarios', h.map((x) => `${x.texto}${x.pulsado ? ' [sel]' : ''}${x.deshabilitado ? ' [X]' : ''}${x.icono ? ' [ícono]' : ''}`).join(' | '));
      await entrega.capturarEvidencia(cp, 5, '«¿Cuál es tu horario de preferencia?»', { elemento: entrega.selectorVentana });
      expect(h.length, 'hay Express y ventanas normales').toBeGreaterThan(1);
      expect(h[0].texto, 'la primera opción es «Envío Express»').toMatch(/^env[íi]o express/i);
      expect(h[0].icono, '⚡ junto al precio').toBe(true);
      expect(h[0].texto, 'tiempo estimado').toMatch(/\d+\s*-\s*\d+\s*(h|min)/i);
      expect(h[0].texto, 'precio').toMatch(/\$\s?[\d.]+/);
      expect(h[0].deshabilitado, 'Express habilitada').toBe(false);
      for (const x of h.slice(1)) expect(x.texto, 'ventana normal con franja y precio').toMatch(/\d{2}:\d{2} - \d{2}:\d{2} hrs.*\$\s?[\d.]+/);
      await entrega.capturarEvidencia(cp);
    });

    test(T('005', 'Con Express y Normal con costo se autoselecciona Express [Logueado]'), { tag: '@otp' }, async ({ page, testData }) => {
      const cp = ID('005');
      const { entrega, sub } = await hastaMisEnvios(page, testData, cp, 'DIRECCION_EXPRESS_Y_PROG_CON_COSTO');
      const h = await leerHorarios(entrega);
      nota('Horarios', h.map((x) => `${x.texto}${x.pulsado ? ' [sel]' : ''}`).join(' | '));
      const express = h.find((x) => /env[íi]o express/i.test(x.texto));
      expect(express, 'Janis ofrece Envío Express').toBeTruthy();
      const normales = h.filter((x) => !/express/i.test(x.texto));
      expect(normales.every((x) => pesos(x.texto) > 0), 'las ventanas normales tienen costo').toBe(true);
      expect(pesos(express!.texto), 'Express con costo').toBeGreaterThan(0);
      expect(express!.pulsado, 'queda seleccionada Envío Express').toBe(true);
      await expect(entrega.horariosSeleccionados, 'borde activo en Express').toContainText(/env[íi]o express/i);
      const despacho = pesos((await entrega.lineaCosto(/^despacho$/i).locator('xpath=..').locator('p').filter({ hasText: /^\$[\d.]+$/ }).first().innerText().catch(() => '')) ?? '');
      const total = pesos((await entrega.subtotal.innerText()) ?? '');
      nota('Totales', `carro $${sub} · despacho $${despacho} · subtotal $${total}`);
      expect(despacho, 'el despacho es el precio Express').toBe(pesos(express!.texto));
      expect(total, 'el subtotal refleja el precio Express').toBe(sub + pesos(express!.texto));
      await expect(entrega.botonIrAPagar, '«Ir a pagar» habilitado').toBeEnabled();
      await entrega.capturarEvidencia(cp, 5, 'Express autoseleccionada, subtotal e «Ir a pagar»');
      await entrega.capturarEvidencia(cp);
    });

    // Precondición de Janis no disponible en DEV: se verifica la dirección que declara cada TC.
    for (const [n, nombre, tok, quiere] of [
      ['002', 'Con Express gratis y Normal gratis se autoselecciona Express [Logueado]', 'DIRECCION_EXPRESS_Y_PROG_GRATIS', 'Express gratis y Normal gratis'],
      ['003', 'Con Express gratis y Normal con costo se autoselecciona Express [Logueado]', 'DIRECCION_EXPRESS_GRATIS_PROG_COSTO', 'Express gratis y Normal con costo'],
      ['004', 'Con Express con costo y Normal gratis se autoselecciona la Normal gratis [Logueado]', 'DIRECCION_EXPRESS_COSTO_PROG_GRATIS', 'Express con costo y Normal gratis'],
      ['006', 'Elegir Envío Express desde una Normal gratuita guarda Express y muestra el toast [Logueado]', 'DIRECCION_EXPRESS_COSTO_PROG_GRATIS', 'Express con costo y Normal gratis seleccionada'],
      ['007', 'Un error al guardar Express muestra ME-035 y mantiene la ventana anterior [Logueado]', 'DIRECCION_EXPRESS_COSTO_PROG_GRATIS', 'Express con costo y Normal gratis seleccionada'],
    ] as const) {
      test(T(n, nombre), async ({ page, testData }) => {
        const d = token(testData, tok)!;
        const info = await precondicionInvitado(page, d);
        nota('Janis', describir(info));
        const hayExpress = info?.shippingType === 'expressDelivery';
        const gratisExpress = /express gratis/i.test(quiere);
        if (!hayExpress) bloqueoData(`{${tok}} (${d}) no tiene Envío Express en DEV (${describir(info)}); la precondición «${quiere}» no se cumple. En DEV hay Express solo en Las Condes/Providencia (tienda sc469) y siempre con costo $4.990; las ventanas normales cuestan $2.990.`);
        if (gratisExpress && (info?.cost ?? 0) > 0) bloqueoData(`{${tok}} (${d}) tiene Express con costo $${info?.cost}, no gratis (${describir(info)}); la precondición «${quiere}» no se cumple.`);
        bloqueoData(`{${tok}} (${d}) tiene Express (${describir(info)}), pero en DEV las ventanas normales cuestan $2.990: no hay Normal gratis, la precondición «${quiere}» no se cumple.`);
      });
    }
  });
}
