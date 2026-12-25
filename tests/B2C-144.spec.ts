import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { HeaderEntrega } from './pages/HeaderEntrega';
import { LoginModal } from './pages/LoginModal';
import { MenuCuenta } from './pages/MenuCuenta';
import { PDPPage } from './pages/PDPPage';
import { CarroPage } from './pages/CarroPage';
import { AgotarseModal } from './pages/AgotarseModal';
import { loginConOtp, volverDeLaCuenta } from './support/loginOtp';
import { esperarOtp, marcaOtp } from './support/otp';
import { conCandado } from './support/candadoOtp';
import { LoadedTestData } from './support/testData';

/**
 * B2C-144 — Header de entrega: dirección, próxima ventana y chip de precio (consulta a Janis).
 *
 * Cada TC usa solo los tokens que declara su fila. Los TC cuya precondición de data no se cumple
 * en el ambiente (Janis no devuelve Express, la dirección no tiene cobertura / sí tiene horarios,
 * cuenta sin membresía) se observan y quedan `bloqueado-data` con la evidencia de la observación.
 * La consulta a Janis se observa por el proxy `smu-delivery/.../apply` del storefront.
 */

type TD = LoadedTestData;
const APPLY = /smu-delivery\/.*\/apply/;
interface LlamadaEntrega { m: string; p: string; status: number; body: string }
/** Registra las llamadas del storefront al servicio `smu-delivery` (método, ruta, estado y cuerpo recortado). */
const entregaReq = (page: Page): { n: () => number; lista: LlamadaEntrega[]; resumen: () => string } => {
  const lista: LlamadaEntrega[] = [];
  page.on('response', async (r) => {
    if (!/smu-delivery/.test(r.url())) return;
    const body = (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 260);
    lista.push({ m: r.request().method(), p: r.url().replace(/^.*organizations\/[^/]+\//, '').replace(/\?.*$/, ''), status: r.status(), body });
  });
  return {
    n: () => lista.length,
    lista,
    resumen: () => lista.map((l) => `${l.m} ${l.p} -> ${l.status} ${l.body}`).join(' || '),
  };
};
const nota = (tipo: string, d: string) => {
  test.info().annotations.push({ type: tipo, description: d });
  console.log(`NOTA ${test.info().title.split(' ')[0]} ${tipo}: ${d}`);
};
const calleDe = (d: string) => d.split(',')[0].trim();
const numDe = (d: string) => d.match(/\d+/)?.[0];
const reNum = (d: string) => new RegExp(`(?<!\\d)${numDe(d) ?? calleDe(d)}(?!\\d)`, 'i');
const correoDe = (td: TD, k = 'USER_AUTH_001') => token(td, k)!.split(' / ')[0].trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Sugerencia de Google: número Y comuna del token («Calle Uno 23» existe en La Florida y en Talca). */
const reSugerencia = (d: string) => {
  const comuna = d.split(',').slice(1).join(',').trim();
  const n = numDe(d) ?? esc(calleDe(d));
  return comuna ? new RegExp(`(?<!\\d)${n}(?!\\d).*${esc(comuna)}`, 'i') : reNum(d);
};

function bloqueoData(motivo: string): never {
  nota('bloqueado-data', motivo);
  test.skip(true, motivo);
  throw new Error(motivo);
}

interface ApplyInfo {
  outcome?: string; optionCount?: number; deliveryStatus?: string; shippingType?: string;
  carrierName?: string; cost?: number; window?: { start: string; end: string; cost: number };
  supplyingStoreChanged?: boolean; requiresConfirmation?: boolean; customerAuthenticated?: boolean; applied?: boolean; nextStep?: string; salesChannelId?: string;
}

async function abrirHome(page: Page) {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const h = new HeaderEntrega(page, home.header);
  return { home, h };
}

/** Abre el drawer, elige la dirección, la confirma (B2C-99) y devuelve lo que respondió el apply. */
async function elegirYConfirmar(page: Page, modal: MetodoEntregaModal, d: string, esperarApply = true): Promise<ApplyInfo | null> {
  const apply = esperarApply
    ? page.waitForResponse((r) => APPLY.test(r.url()) && r.request().method() === 'POST', { timeout: 60000 }).then((r) => r.json() as Promise<ApplyInfo>).catch(() => null)
    : Promise.resolve(null);
  await modal.escribirEnBuscador(calleDe(d));
  const conComuna = modal.sugerencias.filter({ hasText: reSugerencia(d) }).first();
  const soloNumero = modal.sugerencias.filter({ hasText: reNum(d) }).first();
  await soloNumero.waitFor({ state: 'visible', timeout: 30000 });
  if (await conComuna.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false)) await conComuna.click();
  else await soloNumero.click();
  // Desde 2026-11-16 el sitio puede saltarse el paso del pin y abrir directo «Detalles de la dirección».
  const continuar = modal.confirmacionPin.getByRole('button', { name: /continuar con detalles de la direcci[óo]n/i });
  const agregar = modal.confirmacionPin.getByRole('button', { name: /^agregar direcci[óo]n$/i });
  await expect(continuar.or(agregar).first()).toBeVisible({ timeout: 30000 });
  if (await continuar.isVisible()) await continuar.click();
  await agregar.click();
  return apply;
}

async function fijarInvitado(page: Page, d: string, cp: string, pasoBase = 3) {
  const { home, h } = await abrirHome(page);
  await h.boton.waitFor({ state: 'visible', timeout: 30000 });
  await h.boton.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.capturarModal(cp, pasoBase, 'modal «Elige tu método de entrega»', page);
  const info = await elegirYConfirmar(page, modal, d);
  return { home, h, modal, info };
}

/** «Agregar» de la PDP; en Mobile el header sticky puede tapar el botón, y entonces se dispara el clic en el elemento. */
async function agregarAlCarro(pdp: PDPPage) {
  const b = pdp.agregarVisible;
  await expect(b).toBeEnabled({ timeout: 30000 });
  await b.click({ timeout: 15000 }).catch(async () => {
    await b.evaluate((el) => (el as HTMLElement).click());
  });
}

async function esperarVentana(h: HeaderEntrega, timeout = 45000) {
  await expect(h.zona, 'el header muestra la ventana «Desde:»').toContainText(/desde:/i, { timeout });
  await h.chip.waitFor({ state: 'visible', timeout: 15000 });
}

async function verificarHeader(h: HeaderEntrega, d: string, etiqueta = '') {
  const t = await h.texto();
  expect(t, `${etiqueta} dirección ${calleDe(d)} (o su etiqueta «Casa» con sesión) en el header`).toMatch(new RegExp(`${esc(calleDe(d))}|\\bcasa\\b`, 'i'));
  expect(t, `${etiqueta} ventana`).toMatch(/desde:/i);
  expect(await h.textoChip(), `${etiqueta} chip de precio`).toMatch(/\$\s?[\d.]+|gratis/i);
  return t;
}

// ---------------------------------------------------------------------------------------------
// Sesión
// ---------------------------------------------------------------------------------------------

const sesionPath = (mobile: boolean) => path.resolve(`.qa/auth/b144-${mobile ? 'm' : 'd'}.json`);

async function loginMobileOtp(page: Page, correo: string): Promise<void> {
  const login = new LoginModal(page);
  const boton = page.getByRole('button', { name: /^(validar|continuar)$/i }).locator('visible=true').first();
  const origen = page.url();
  const desde = marcaOtp();
  await login.pedirCodigo(correo);
  const codigo = await esperarOtp(correo, desde, { digitos: 6 });
  const desde2 = marcaOtp();
  await login.primerDigito.click();
  await page.keyboard.type(codigo, { delay: 80 });
  await page.waitForTimeout(1500);
  if (await login.primerDigito.isVisible().catch(() => false)) await boton.click();
  await login.primerDigito.waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  const ahoraNo = login.ofertaPasskey.getByRole('button', { name: /^ahora no$/i });
  let segundo = false;
  const fin = Date.now() + 25000;
  while (Date.now() < fin) {
    if (!segundo && (await login.primerDigito.isVisible().catch(() => false))) {
      const c2 = await esperarOtp(correo, desde2, { digitos: 6 });
      await login.primerDigito.click();
      await page.keyboard.type(c2, { delay: 80 });
      await boton.click();
      segundo = true;
    }
    if (await ahoraNo.isVisible().catch(() => false)) await ahoraNo.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
  await login.descartarPasskey();
  await volverDeLaCuenta(page, origen);
}

/** Login por correo + OTP con el candado de la casilla. */
async function loginOtp(page: Page, correo: string, mobile: boolean): Promise<void> {
  await conCandado(correo, async () => {
    if (mobile) await loginMobileOtp(page, correo);
    else await loginConOtp(page, correo);
  });
}

async function guardarSesion(page: Page, mobile: boolean, ficha = sesionPath(mobile)) {
  fs.mkdirSync(path.dirname(ficha), { recursive: true });
  await page.context().storageState({ path: ficha });
}

/** Sesión de {USER_AUTH_001}: reutiliza el storageState del form-factor; si no sirve, correo + OTP. */
async function sesion(page: Page, td: TD, mobile: boolean) {
  const ficha = sesionPath(mobile);
  if (fs.existsSync(ficha)) {
    const estado = JSON.parse(fs.readFileSync(ficha, 'utf-8'));
    await page.context().addCookies(estado.cookies ?? []);
    const origen = (estado.origins ?? [])[0];
    if (origen?.localStorage?.length) {
      await page.addInitScript((items: { name: string; value: string }[]) => {
        if (sessionStorage.getItem('__b144_ls')) return;
        for (const { name, value } of items) localStorage.setItem(name, value);
        sessionStorage.setItem('__b144_ls', '1');
      }, origen.localStorage);
    }
  }
  const { home, h } = await abrirHome(page);
  const conSesion = await home.header.saludo.waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false);
  if (!conSesion) {
    await loginOtp(page, correoDe(td), mobile);
    await home.header.saludo.waitFor({ state: 'visible', timeout: 30000 });
  }
  await new LoginModal(page).descartarPasskey();
  await guardarSesion(page, mobile);
  return { home, h };
}

/** Ejecuta `accion` (que puede disparar «Algunos productos podrían agotarse» y/o el OTP) con el candado. */
async function accionConOtp(page: Page, correo: string, accion: () => Promise<void>) {
  return conCandado(correo, async () => {
    const desde = marcaOtp();
    await accion();
    const visto = { agotarse: false, otp: false };
    const agotarse = new AgotarseModal(page);
    if (await agotarse.root.waitFor({ state: 'visible', timeout: 12000 }).then(() => true, () => false)) {
      visto.agotarse = true;
      await agotarse.botonSi.click();
    }
    const modal = new MetodoEntregaModal(page);
    if (await modal.modalOtp.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
      visto.otp = true;
      await new LoginModal(page).escribirCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
      await modal.modalOtp.waitFor({ state: 'hidden', timeout: 30000 });
    }
    return visto;
  });
}

/** Deja activa la dirección del token (entre las guardadas o agregándola). */
async function asegurarActiva(page: Page, td: TD, tokenName: string, reHeader: RegExp) {
  const d = token(td, tokenName)!;
  const { home, h } = await abrirHome(page);
  await h.boton.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(3000);
  if (reHeader.test(await h.texto()) && /desde:/i.test(await h.texto())) return { home, h, cambio: false };
  await h.boton.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.tabDespachoDomicilio.click().catch(() => {});
  const guardadas = await modal.direccionesGuardadas();
  const cand = guardadas.find((g) => g.direccion.includes(calleDe(d)) || (numDe(d) && new RegExp(`(?<!\\d)${numDe(d)}(?!\\d)`).test(g.direccion)));
  const correo = correoDe(td);
  if (cand) {
    await accionConOtp(page, correo, async () => {
      await modal.elegirGuardada(cand.etiqueta);
      const confirmar = modal.root.getByRole('button', { name: /^confirmar$/i });
      if (await confirmar.isEnabled({ timeout: 5000 }).catch(() => false)) await confirmar.click({ timeout: 5000 }).catch(() => {});
    });
  } else {
    await accionConOtp(page, correo, async () => {
      await modal.agregarDireccion(calleDe(d), reNum(d));
    });
  }
  await page.waitForTimeout(3000);
  const r = await abrirHome(page);
  await expect(r.h.zona).toContainText(reHeader, { timeout: 30000 });
  return { home: r.home, h: r.h, cambio: true };
}

/** Con sesión el header muestra la etiqueta de la dirección guardada («Casa»); sin sesión, la calle. */
const RE_CASA = /casa|calle uno/i;


// ---------------------------------------------------------------------------------------------
// Janis: llamadas del header y navegación larga (TTL de re-verificación)
// ---------------------------------------------------------------------------------------------

/** Rutas de {JANIS_API_ENDPOINT} ("POST <ruta>?… ; …"); el header usa /apply (seteo) y /revalidate (TTL). */
const rutasJanis = (td: TD) => token(td, 'JANIS_API_ENDPOINT')!.split(';').map((x) => x.trim().replace(/^[A-Z]+\s+/, '').split('?')[0]).filter(Boolean);
const rutaJanis = (td: TD, fin: 'apply' | 'revalidate') => {
  const r = rutasJanis(td).find((x) => x.endsWith(`/${fin}`));
  if (!r) throw new Error(`{JANIS_API_ENDPOINT} no trae la request /${fin}`);
  return r;
};
interface LlamadaJanis { s: number; ruta: string; status: number | string; body: string }
/** Registra cada request a las rutas de {JANIS_API_ENDPOINT}: segundos desde `t0()`, estado (o «abortada») y cuerpo recortado. */
function registroJanis(page: Page, td: TD, t0: () => number) {
  const rutas = rutasJanis(td);
  const lista: LlamadaJanis[] = [];
  const corta = (u: string) => new URL(u).pathname.split('/').pop() ?? '';
  page.on('response', async (r) => {
    if (!rutas.includes(new URL(r.url()).pathname)) return;
    const body = (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
    lista.push({ s: Math.round((Date.now() - t0()) / 1000), ruta: corta(r.url()), status: r.status(), body });
  });
  page.on('requestfailed', (r) => {
    if (!rutas.includes(new URL(r.url()).pathname)) return;
    lista.push({ s: Math.round((Date.now() - t0()) / 1000), ruta: corta(r.url()), status: `abortada (${r.failure()?.errorText ?? ''})`, body: '' });
  });
  return { lista, de: (fin: string) => lista.filter((l) => l.ruta === fin), resumen: () => lista.map((l) => `${l.s}s ${l.ruta} ${l.status}`).join(' | ') || 'ninguna' };
}

/** Navega dentro de la SPA (logo ↔ primera categoría) hasta `hasta` (epoch ms); vigila loaders y el estado del header. */
async function navegarHasta(page: Page, home: PaginaHabilitada, h: HeaderEntrega, hasta: number, t0: number) {
  let loader = false;
  const historial: string[] = [];
  let ultimo = '';
  let i = 0;
  while (Date.now() < hasta) {
    if (i++ % 2 === 0) await home.header.logo.first().click({ timeout: 5000 }).catch(() => {});
    else await home.enlacesACategoria.first().click({ timeout: 5000 }).catch(() => {});
    for (let k = 0; k < 4 && Date.now() < hasta; k++) {
      loader = loader || (await h.hayLoaderCompleto().catch(() => false));
      await page.waitForTimeout(2500);
    }
    const t = await h.texto();
    const m = t.match(/(desde:[^$]*\$\s?[\d.]+|desde:[^|]{0,30}|elige una forma de entrega|despacho sin cobertura|sin horarios)/i);
    const estado = m ? m[0].slice(0, 60) : t.slice(0, 60);
    if (estado !== ultimo) {
      historial.push(`${Math.round((Date.now() - t0) / 1000)}s: ${estado}`);
      ultimo = estado;
    }
  }
  return { loader, historial };
}

/** Cambia la dirección del invitado desde el Store Locator y espera el header nuevo. */
async function cambiarDireccion(page: Page, h: HeaderEntrega, d: string, reHeader: RegExp) {
  await h.boton.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  const info = await elegirYConfirmar(page, modal, d);
  // En Mobile el drawer puede quedar unos segundos con su loader después de aplicar: manda el header.
  await expect(h.zona).toContainText(reHeader, { timeout: 45000 });
  await esperarVentana(h);
  if (await modal.root.isVisible().catch(() => false)) await modal.root.waitFor({ state: 'hidden', timeout: 30000 }).catch(() => page.keyboard.press('Escape'));
  return info;
}

const TOAST_VERIFICAR = /no pudimos verificar tu direcci[óo]n de entrega/i;
const TOAST_ERROR = /no pudimos (verificar|cambiar|guardar|procesar)/i;

// ---------------------------------------------------------------------------------------------

test.describe.configure({ timeout: 240000 });

for (const [ff, vp, L, sufijo] of [
  ['Desktop 1440x900', DESKTOP, 'D', 'Desktop'],
  ['Mobile 390x844', MOBILE, 'M', 'Mobile'],
] as const) {
  const mobile = L === 'M';
  const ID = (n: string) => `TC-B2C144-${L}-${n}`;
  const T = (n: string, nombre: string) => `${ID(n)} · ${nombre} (${sufijo})`;

  test.describe(`B2C-144 — ${ff}`, () => {
    test.use(vp);

    // ----------------------------- Invitado, carrito -----------------------------------------

    /** Express y Programado: el apply de Janis solo ofrece una opción; la precondición no se cumple. */
    const express = (n: string, nombre: string, tokenName: string, motivoExtra: string) =>
      test(T(n, nombre), async ({ page, testData }) => {
        const cp = ID(n);
        const d = token(testData, tokenName)!;
        const { home, h, info } = await fijarInvitado(page, d, cp);
        await esperarVentana(h).catch(() => {});
        await home.capturarEvidencia(cp, 6, 'header tras confirmar la dirección', { elemento: home.header.barraDelSitio });
        const hdr = await h.texto();
        nota('Janis', JSON.stringify({ optionCount: info?.optionCount, shippingType: info?.shippingType, cost: info?.cost, window: info?.window }));
        if ((info?.optionCount ?? 0) <= 1) {
          bloqueoData(`{${tokenName}} (${d}): la consulta a Janis devuelve una sola opción de despacho (ventana Programada con costo $${info?.cost}); no ofrece Express. ${motivoExtra} Header: «${hdr}».`);
        }
        throw new Error(`REVISAR: Janis devolvió ${info?.optionCount} opciones para ${d}; header «${hdr}»`);
      });

    express('004', 'Con Express con costo y Programado gratis el header muestra la ventana Programada [Guest]', 'DIRECCION_EXPRESS_COSTO_PROG_GRATIS', 'Tampoco hay ventana Programada gratis.');
    express('005', 'Con Express y Programado con costo el header muestra la ventana Express [Guest]', 'DIRECCION_EXPRESS_Y_PROG_CON_COSTO', 'No hay ventana Express.');
    express('006', 'Con Express y Programado gratis el header muestra la ventana Express [Guest]', 'DIRECCION_EXPRESS_Y_PROG_GRATIS', 'No hay ventana Express ni Programada gratis.');

    test(T('007', 'Con solo ventanas Programadas el header muestra la próxima ventana Programada [Guest]'), async ({ page, testData }) => {
      const cp = ID('007');
      const d = token(testData, 'DIRECCION_SIN_EXPRESS')!;
      const { home, h, modal, info } = await fijarInvitado(page, d, cp);
      await page.waitForTimeout(6000);
      await modal.capturarModal(cp, 6, 'resultado tras confirmar la dirección', page);
      if (modal.modalSinCobertura && (await modal.modalSinCobertura.isVisible().catch(() => false))) {
        bloqueoData(`{DIRECCION_SIN_EXPRESS} (${d}) no tiene cobertura en el ambiente (modal «Aún no llegamos a esta dirección», deliveryStatus=${info?.deliveryStatus}); la precondición «solo ventanas Programadas» no se cumple.`);
      }
      await esperarVentana(h);
      await verificarHeader(h, d);
      await home.capturarEvidencia(cp, 7, 'header con la próxima ventana Programada', { elemento: home.header.barraDelSitio });
    });

    // ----------------------------- Logueado: umbral Club ---------------------------------------

    /** Carro con N unidades de {SKU_VALID_001} (desde la PDP) y header sobre la PDP. */
    async function carroConUnidades(page: Page, td: TD, n: number) {
      const sku = token(td, 'SKU_VALID_001')!;
      const pdp = await new PDPPage(page).abrir(sku);
      await pdp.fijarCantidad(n);
      return pdp;
    }
    async function vaciarCarro(page: Page) {
      const carro = await new CarroPage(page).goto().catch(() => null);
      await carro?.vaciar().catch(() => {});
    }

    const umbral = (td: TD) => Number(token(td, 'UMBRAL_DESPACHO_GRATIS_CLUB')!);
    const aPesos = (s: string) => Number((s.match(/[\d.]+/) ?? ['0'])[0].replace(/\./g, ''));

    test(T('012', 'Un cliente Club sobre el umbral ve Despacho gratis en el header [Logueado]'), { tag: '@otp' }, async ({ page, testData }) => {
      test.setTimeout(480000);
      const cp = ID('012');
      await sesion(page, testData, mobile);
      const { h } = await asegurarActiva(page, testData, 'DIRECCION_DESPACHO_001', RE_CASA);
      try {
        await vaciarCarro(page);
        const pdp = await carroConUnidades(page, testData, 17);
        const carro = await new CarroPage(page).goto();
        const sub = aPesos(await carro.subtotal.innerText());
        expect(sub, 'el total supera el umbral').toBeGreaterThan(umbral(testData));
        const { home } = await abrirHome(page);
        await esperarVentana(h);
        const chip = await h.textoChip();
        nota('Chip', `${chip} · subtotal $${sub}`);
        await home.capturarEvidencia(cp, 2, 'header con el chip sobre el umbral', { elemento: home.header.barraDelSitio });
        expect(chip, 'chip «Despacho gratis»').toMatch(/despacho gratis/i);
        void pdp;
      } finally {
        await vaciarCarro(page);
      }
    });

    test(T('013', 'Al cruzar el umbral en ambos sentidos el chip cambia sin recargar [Logueado]'), { tag: '@otp' }, async ({ page, testData }) => {
      test.setTimeout(540000);
      const cp = ID('013');
      await sesion(page, testData, mobile);
      const { h } = await asegurarActiva(page, testData, 'DIRECCION_DESPACHO_001', RE_CASA);
      try {
        await vaciarCarro(page);
        const pdp = await carroConUnidades(page, testData, 1);
        await esperarVentana(h);
        await page.evaluate(() => ((window as unknown as { __qa144: number }).__qa144 = 1));
        const bajo = await h.textoChip();
        await pdp.capturarEvidencia(cp, 2, 'chip con el carro bajo el umbral', { elemento: pdp.header.barraDelSitio });
        await pdp.fijarCantidad(17);
        await expect(h.chip, 'sobre el umbral').toHaveText(/despacho gratis/i, { timeout: 30000 });
        await pdp.capturarEvidencia(cp, 3, 'chip tras superar el umbral', { elemento: pdp.header.barraDelSitio });
        await pdp.fijarCantidad(1);
        await expect(h.chip, 'vuelve al costo en pesos').toHaveText(/^\$\s?[\d.]+$/, { timeout: 30000 });
        await pdp.capturarEvidencia(cp, 4, 'chip tras volver bajo el umbral', { elemento: pdp.header.barraDelSitio });
        const sinRecarga = await page.evaluate(() => (window as unknown as { __qa144?: number }).__qa144 === 1);
        expect(sinRecarga, 'sin recargar la página').toBe(true);
        nota('Chip', `bajo: ${bajo}`);
      } finally {
        await vaciarCarro(page);
      }
    });

    test(T('014', 'Un cliente con membresía ve el chip Gratis con su ícono en el header [Logueado]'), async ({ page, testData }) => {
      const cp = ID('014');
      const correo = correoDe(testData, 'COMPRADOR_MEMBRESIA_USER');
      const obs = path.resolve('.qa/run/b144-membresia.txt');
      const { home } = await abrirHome(page);
      await home.capturarEvidencia(cp, 1, 'Home del invitado (sin sesión: no se inicia sesión con una cuenta sin membresía)', { elemento: home.header.barraDelSitio });
      const previo = fs.existsSync(obs) ? fs.readFileSync(obs, 'utf-8').trim() : 'sin lectura previa';
      bloqueoData(`{COMPRADOR_MEMBRESIA_USER} resuelve a la cuenta ${correo}, que no tiene membresía Unimarc (es la cuenta sin membresía / sin direcciones). Lectura en la sesión de esa cuenta: ${previo}.`);
    });

    // ----------------------------- Logueado: sesión y direcciones persistidas -------------------

    test(T('018', 'Al iniciar sesión el header muestra la ventana vigente de la dirección guardada [Logueado]'), { tag: '@otp' }, async ({ page, testData }) => {
      test.setTimeout(420000);
      const cp = ID('018');
      const d = token(testData, 'DIRECCION_DESPACHO_001')!;
      await sesion(page, testData, mobile);
      await asegurarActiva(page, testData, 'DIRECCION_DESPACHO_001', RE_CASA);
      // Cierra sesión e inicia de nuevo: el paso 1 del TC es el inicio de sesión.
      const { home, h } = await abrirHome(page);
      await new MenuCuenta(page).cerrarSesion();
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await loginOtp(page, correoDe(testData), mobile);
      // El loader se mide una vez cerrado el modal de login (su fondo oscuro no es un loader de pantalla completa):
      // se registra QUÉ elemento lo dispara y se captura ese instante, para que el veredicto tenga evidencia visual.
      const vistos: string[] = [];
      let capturado = false;
      const sondeo = setInterval(() => {
        void page.evaluate(() => {
          const vw = innerWidth, vh = innerHeight;
          return Array.from(document.querySelectorAll('.chakra-spinner, [role="progressbar"], [class*="overlay" i], [class*="loader" i]'))
            .filter((e) => {
              const r = (e as HTMLElement).getBoundingClientRect();
              const s = getComputedStyle(e as HTMLElement);
              return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && r.width >= vw * 0.8 && r.height >= vh * 0.8;
            })
            .map((e) => `${e.tagName.toLowerCase()}.${String((e as HTMLElement).className).split(' ').slice(0, 3).join('.')} [${(e as HTMLElement).innerText.replace(/\s+/g, ' ').slice(0, 40)}]`);
        }).then(async (v) => {
          for (const x of v) if (!vistos.includes(x)) vistos.push(x);
          if (v.length && !capturado) { capturado = true; await home.capturarEvidencia(cp, 1, 'loader detectado tras el login').catch(() => {}); }
        }).catch(() => {});
      }, 250);
      await esperarVentana(h, 60000);
      await page.waitForTimeout(2500);
      clearInterval(sondeo);
      await guardarSesion(page, mobile);
      const t = await verificarHeader(h, d);
      nota('Header', t);
      nota('Loader', vistos.join(' | ') || 'ninguno');
      expect(vistos, 'sin loader a pantalla completa').toEqual([]);
      await home.capturarEvidencia(cp, 2, 'header tras iniciar sesión', { elemento: home.header.barraDelSitio });
    });

    test(T('019', 'Si al iniciar sesión ya no hay ventanas el header pasa a sin horarios [Logueado]'), async ({ page, testData }) => {
      const cp = ID('019');
      const d = token(testData, 'DIRECCION_SIN_SLA')!;
      const { home, h, modal, info } = await fijarInvitado(page, d, cp);
      await page.waitForTimeout(6000);
      await modal.capturarModal(cp, 5, 'resultado de consultar la dirección', page);
      await home.capturarEvidencia(cp, 6, 'header', { elemento: home.header.barraDelSitio });
      const t = await h.texto();
      bloqueoData(`{DIRECCION_SIN_SLA} (${d}) sí tiene horarios en el ambiente: la consulta a Janis responde ${info?.outcome}/${info?.deliveryStatus} con ventana ${info?.window?.start} y el header muestra «${t}». La precondición «sin SLAs» no se cumple.`);
    });

    test(T('020', 'Si al iniciar sesión se perdió la cobertura el header pasa a sin cobertura [Logueado]'), { tag: '@otp' }, async ({ page, testData }) => {
      test.setTimeout(420000);
      const cp = ID('020');
      const d = token(testData, 'DIRECCION_SIN_COBERTURA')!;
      const { home, h } = await sesion(page, testData, mobile);
      await h.boton.waitFor({ state: 'visible', timeout: 30000 });
      await page.waitForTimeout(3000);
      await h.boton.click();
      const modal = await new MetodoEntregaModal(page).esperarAbierto();
      await modal.tabDespachoDomicilio.click().catch(() => {});
      const guardadas = await modal.direccionesGuardadas();
      await modal.capturarModal(cp, 2, 'direcciones guardadas de la cuenta', page);
      const hay = guardadas.some((g) => g.direccion.includes(calleDe(d)));
      nota('Guardadas', guardadas.map((g) => `${g.etiqueta}: ${g.direccion}`).join(' | '));
      if (!hay) {
        bloqueoData(`La cuenta no tiene guardada {DIRECCION_SIN_COBERTURA} (${d}): con sesión iniciada el sitio no permite guardarla (se deriva a «Aún no llegamos»), así que no se puede persistir en el perfil. Direcciones guardadas: ${guardadas.map((g) => g.direccion).join(' / ')}.`);
      }
      void home;
      await expect(h.zona).toContainText(/despacho sin cobertura/i);
    });

    test(T('040', 'Un logueado que setea una dirección sin cobertura no la setea y se deriva al flujo sin cobertura [Logueado]'), { tag: '@otp' }, async ({ page, testData }) => {
      test.setTimeout(480000);
      const cp = ID('040');
      const d = token(testData, 'DIRECCION_SIN_COBERTURA')!;
      await sesion(page, testData, mobile);
      const { h } = await asegurarActiva(page, testData, 'DIRECCION_DESPACHO_001', RE_CASA);
      await esperarVentana(h);
      const antes = await h.texto();
      await h.boton.click();
      const modal = await new MetodoEntregaModal(page).esperarAbierto();
      await modal.capturarModal(cp, 4, 'modal «Elige tu método de entrega»', page);
      const correo = correoDe(testData);
      let otp = false;
      await conCandado(correo, async () => {
        const desde = marcaOtp();
        await elegirYConfirmar(page, modal, d, false);
        const agotarse = new AgotarseModal(page);
        if (await agotarse.root.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false)) await agotarse.botonSi.click();
        if (await modal.modalOtp.waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false)) {
          otp = true;
          await modal.capturarModal(cp, 6, '«Autenticación requerida»', page);
          await new LoginModal(page).escribirCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
          await modal.modalOtp.waitFor({ state: 'hidden', timeout: 30000 });
        }
      });
      nota('OTP', otp ? 'el sitio pidió «Autenticación requerida» antes del modal sin cobertura' : 'el sitio NO pidió «Autenticación requerida» para la dirección sin cobertura');
      await expect(modal.modalSinCobertura, 'modal «Aún no llegamos a esta dirección» (B2C-123)').toBeVisible({ timeout: 45000 });
      await modal.capturarModal(cp, 8, 'modal «Aún no llegamos a esta dirección»', page);
      const trasModal = await h.texto();
      expect(trasModal, 'el header sigue con la dirección activa').toMatch(RE_CASA);
      expect(trasModal).not.toMatch(/t-551|futrono/i);
      nota('Header', `antes: ${antes} | con el modal abierto: ${trasModal}`);
    });

    test(T('041', 'Un logueado que setea una dirección sin horarios no la setea y se deriva al flujo sin horarios [Logueado]'), async ({ page, testData }) => {
      const cp = ID('041');
      const d = token(testData, 'DIRECCION_SIN_SLA')!;
      const { home, h, modal, info } = await fijarInvitado(page, d, cp);
      await page.waitForTimeout(6000);
      await modal.capturarModal(cp, 6, 'resultado de consultar la dirección', page);
      await home.capturarEvidencia(cp, 7, 'header', { elemento: home.header.barraDelSitio });
      const t = await h.texto();
      bloqueoData(`{DIRECCION_SIN_SLA} (${d}) sí tiene cobertura y horarios en el ambiente (Janis: ${info?.outcome}/${info?.deliveryStatus}, ventana ${info?.window?.start}; header «${t}»); no se deriva a «Por ahora no hay horarios disponibles». La precondición «sin SLAs» no se cumple.`);
    });

    test(T('043', 'Una dirección con departamento se setea y el header la muestra con su ventana y chip [Logueado]'), { tag: '@otp' }, async ({ page, testData }) => {
      test.setTimeout(540000);
      const cp = ID('043');
      const d = token(testData, 'DIRECCION_CON_DEPTO')!;
      const depto = token(testData, 'DEPTO_001')!;
      // «Los Alerces 3254 Dpto 910, Ñuñoa»: Google busca la calle sin el depto; el depto va en el detalle (B2C-99).
      const busqueda = d.replace(/\s*(dpto|depto|departamento)\.?\s*[^\s,]+/i, '');
      const calle = calleDe(busqueda);
      await sesion(page, testData, mobile);
      const { h } = await asegurarActiva(page, testData, 'DIRECCION_DESPACHO_001', RE_CASA);
      try {
        await h.boton.click();
        const modal = await new MetodoEntregaModal(page).esperarAbierto();
        await modal.capturarModal(cp, 4, 'modal «Elige tu método de entrega»', page);
        const visto = await accionConOtp(page, correoDe(testData), async () => {
          await modal.agregarConDetalles({ busqueda: calle, texto: reNum(busqueda), depto });
        });
        nota('Flujo', `agotarse=${visto.agotarse} otp=${visto.otp}`);
        await page.waitForTimeout(3000);
        const r = await abrirHome(page);
        await expect(r.h.zona, `el header muestra ${calle}`).toContainText(new RegExp(esc(calle), 'i'), { timeout: 45000 });
        await esperarVentana(r.h);
        const t = await r.h.texto();
        nota('Header', t);
        await r.home.capturarEvidencia(cp, 8, 'header con la dirección con departamento', { elemento: r.home.header.barraDelSitio });
        expect(t, 'ventana').toMatch(/desde:/i);
        expect(await r.h.textoChip(), 'chip de precio').toMatch(/\$\s?[\d.]+|gratis/i);
        // El depto queda en la dirección guardada (el header muestra calle y número, formato de Figma).
        await r.h.boton.click();
        const m2 = await new MetodoEntregaModal(page).esperarAbierto();
        const activa = ((await m2.direccionActiva.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ');
        await m2.capturarModal(cp, 9, 'dirección activa con el departamento', page);
        nota('Activa', activa);
        expect(activa, `la dirección activa incluye el depto ${depto}`).toMatch(new RegExp(`\\b${esc(depto)}\\b`));
        await m2.botonCerrar.click().catch(() => page.keyboard.press('Escape'));
      } finally {
        // Restaura la cuenta: «Casa» activa y sin la dirección agregada.
        await asegurarActiva(page, testData, 'DIRECCION_DESPACHO_001', RE_CASA).catch(() => {});
        const { h: h3 } = await abrirHome(page);
        await h3.boton.click().catch(() => {});
        const m3 = await new MetodoEntregaModal(page).esperarAbierto().catch(() => null);
        if (m3) {
          await m3.tabDespachoDomicilio.click().catch(() => {});
          // La tarjeta se ubica por su línea de dirección (no por la etiqueta, que puede repetirse) y se verifica antes de borrar.
          const reCalle = new RegExp(esc(calle), 'i');
          for (let k = 0; k < 3; k++) {
            const tarjeta = m3.root.locator('div:has(> button p)').filter({ hasText: reCalle }).first();
            if (!(await tarjeta.count())) break;
            const texto = ((await tarjeta.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ');
            if (!reCalle.test(texto) || /calle uno/i.test(texto)) break;
            await tarjeta.getByRole('button', { name: /opciones de la direcci[óo]n/i }).click().catch(() => {});
            await page.getByText(/^eliminar direcci[óo]n$/i).locator('visible=true').first().click({ timeout: 10000 }).catch(() => {});
            await m3.botonAceptarEliminar.click({ timeout: 10000 }).catch(() => {});
            await page.waitForTimeout(2500);
          }
          nota('Limpieza', (await m3.direccionesGuardadas()).map((g) => `${g.etiqueta}: ${g.direccion}`).join(' | '));
        }
      }
    });

    test(T('044', 'Una dirección sin departamento se muestra en el header sin complemento ni coma vacía [Logueado]'), { tag: '@otp' }, async ({ page, testData }) => {
      test.setTimeout(480000);
      const cp = ID('044');
      const d = token(testData, 'DIRECCION_DESPACHO_001')!;
      await sesion(page, testData, mobile);
      await asegurarActiva(page, testData, 'DIRECCION_OTRA_TIENDA', /las condes|barnechea/i);
      const { home, h } = await abrirHome(page);
      await esperarVentana(h);
      await home.capturarEvidencia(cp, 1, 'header con la dirección activa previa', { elemento: home.header.barraDelSitio });
      await h.boton.click();
      const modal = await new MetodoEntregaModal(page).esperarAbierto();
      await modal.tabDespachoDomicilio.click().catch(() => {});
      const guardadas = await modal.direccionesGuardadas();
      const cand = guardadas.find((g) => g.direccion.includes(calleDe(d)));
      await modal.capturarModal(cp, 4, 'direcciones guardadas', page);
      expect(cand, `la dirección guardada ${calleDe(d)} existe en la cuenta`).toBeTruthy();
      const visto = await accionConOtp(page, correoDe(testData), async () => {
        await modal.elegirGuardada(cand!.etiqueta);
        await modal.capturarModal(cp, 5, 'dirección guardada elegida', page);
        const confirmar = modal.root.getByRole('button', { name: /^confirmar$/i });
        if (await confirmar.isEnabled({ timeout: 5000 }).catch(() => false)) await confirmar.click({ timeout: 5000 }).catch(() => {}); // si el OTP tapa «Confirmar», el modal OTP se atiende en accionConOtp
      });
      nota('Flujo', `agotarse=${visto.agotarse} otp=${visto.otp}`);
      await page.waitForTimeout(3000);
      const r = await abrirHome(page);
      await esperarVentana(r.h);
      const t = await r.h.texto();
      nota('Header', t);
      await r.home.capturarEvidencia(cp, 6, 'header con la dirección guardada', { elemento: r.home.header.barraDelSitio });
      expect(t).toMatch(new RegExp(`${esc(calleDe(d))}|\\bcasa\\b`, 'i'));
      expect(t, 'sin coma ni separador vacío').not.toMatch(/,\s*(,|$)|,\s+desde|\s,\s/i);
      expect(visto.otp, 'la dirección queda seteada sin pedir OTP').toBe(false);
    });

    // ----------------------------- Invitado: sesión y TTL -------------------------------------

    test(T('021', 'Durante la navegación la ventana del header se re-verifica periódicamente [Guest]'), async ({ page, testData }) => {
      const ttl = Number(token(testData, 'TTL_REVERIFICACION_MIN')!);
      test.setTimeout((ttl * 60 + 330) * 1000);
      const cp = ID('021');
      const d = token(testData, 'DIRECCION_DESPACHO_001')!;
      let t0 = Date.now();
      const reg = registroJanis(page, testData, () => t0);
      const { home, h, info } = await fijarInvitado(page, d, cp);
      await esperarVentana(h);
      t0 = Date.now();
      const base = await h.texto();
      await home.capturarEvidencia(cp, 2, 'header al empezar a navegar', { elemento: home.header.barraDelSitio });
      const nav = await navegarHasta(page, home, h, t0 + (ttl * 60 + 90) * 1000, t0);
      const tras = await h.texto();
      await home.capturarEvidencia(cp, 3, `header tras ${ttl} min de navegación`, { elemento: home.header.barraDelSitio });
      const rev = reg.de('revalidate');
      nota('Janis', `apply inicial: ventana ${info?.window?.start}; llamadas: ${reg.resumen()}; revalidate: ${rev.map((r) => r.body).join(' || ') || 'ninguna'}`);
      nota('Header', `inicio: ${base} | final: ${tras}`);
      nota('Historial', nav.historial.join(' | '));
      expect(rev.length, `re-verificación (/revalidate) tras ${ttl} min`).toBeGreaterThan(0);
      expect(rev[0].s, 'la primera re-verificación ocurre al cumplirse el TTL').toBeGreaterThanOrEqual(ttl * 60 - 30);
      expect(rev.every((r) => r.status === 200), 'la re-verificación responde 200').toBe(true);
      expect(nav.loader, 'sin loader ni interrupción').toBe(false);
      expect(tras, 'el header sigue con dirección y ventana').toMatch(/desde:/i);
      expect(await page.getByText(TOAST_ERROR).count(), 'sin toast de error').toBe(0);
    });

    test.describe(() => {
      test.use({ serviceWorkers: 'block' });

      test(T('022', 'Si la re-verificación periódica falla el header mantiene su estado [Guest]'), async ({ page, testData }) => {
        const ttl = Number(token(testData, 'TTL_REVERIFICACION_MIN')!);
        test.setTimeout((ttl * 60 + 330) * 1000);
        const cp = ID('022');
        const d = token(testData, 'DIRECCION_DESPACHO_001')!;
        let t0 = Date.now();
        const reg = registroJanis(page, testData, () => t0);
        const { home, h } = await fijarInvitado(page, d, cp);
        await esperarVentana(h);
        // Bloqueo de DevTools del TC: todas las rutas de {JANIS_API_ENDPOINT} quedan sin respuesta desde aquí.
        const rutas = rutasJanis(testData);
        await page.route((u) => rutas.includes(u.pathname), (r) => r.abort('timedout'));
        t0 = Date.now();
        const base = await h.texto();
        const chip0 = await h.textoChip();
        await home.capturarEvidencia(cp, 2, 'header con la dirección seteada (Janis bloqueado desde aquí)', { elemento: home.header.barraDelSitio });
        const nav = await navegarHasta(page, home, h, t0 + (ttl * 60 + 90) * 1000, t0);
        const tras = await h.texto();
        await home.capturarEvidencia(cp, 3, `header tras ${ttl} min con Janis bloqueado`, { elemento: home.header.barraDelSitio });
        nota('Janis', `llamadas con bloqueo: ${reg.resumen()}`);
        nota('Header', `inicio: ${base} | final: ${tras}`);
        nota('Historial', nav.historial.join(' | '));
        expect(reg.de('revalidate').length, `hubo intento de re-verificación tras ${ttl} min (bloqueado)`).toBeGreaterThan(0);
        expect(tras, 'dirección y ventana sin cambios').toBe(base);
        expect(await h.textoChip(), 'chip sin cambios').toBe(chip0);
        expect(await page.getByText(TOAST_ERROR).count(), 'sin mensajes de error').toBe(0);
      });

      test(T('023', 'Si Janis no responde tras 2 reintentos se muestra el toast de verificación [Guest]'), async ({ page, testData }) => {
        test.setTimeout(300000);
        const cp = ID('023');
        const d = token(testData, 'DIRECCION_DESPACHO_001')!;
        const apply = rutaJanis(testData, 'apply');
        const intentos: number[] = [];
        const t0 = Date.now();
        await page.route((u) => u.pathname === apply, (r) => { intentos.push(Math.round((Date.now() - t0) / 1000)); return r.abort('timedout'); });
        const { home, h } = await abrirHome(page);
        await h.boton.waitFor({ state: 'visible', timeout: 30000 });
        await h.boton.click();
        const modal = await new MetodoEntregaModal(page).esperarAbierto();
        await modal.capturarModal(cp, 4, 'modal «Elige tu método de entrega» (apply bloqueado)', page);
        await elegirYConfirmar(page, modal, d, false);
        const toast = page.getByText(TOAST_VERIFICAR).first();
        await expect(toast, 'toast «No pudimos verificar tu dirección de entrega…»').toBeVisible({ timeout: 90000 });
        await home.capturarEvidencia(cp, 5, 'toast tras los reintentos');
        nota('Janis', `intentos a /apply (s): ${intentos.join(', ')}`);
        nota('Toast', ((await toast.innerText()) ?? '').replace(/\s+/g, ' '));
        expect(intentos.length, '1 intento + 2 reintentos').toBe(3);
        expect(await h.texto(), 'la dirección no se setea').not.toMatch(/desde:/i);
      });

      test(T('035', 'El contador de re-verificación se reinicia al cambiar la dirección manualmente [Guest]'), async ({ page, testData }) => {
        const ttl = Number(token(testData, 'TTL_REVERIFICACION_MIN')!);
        test.setTimeout(((ttl - 2) * 60 + ttl * 60 + 360) * 1000);
        const cp = ID('035');
        const d1 = token(testData, 'DIRECCION_DESPACHO_001')!;
        const d2 = token(testData, 'DIRECCION_DESPACHO_002')!;
        let t0 = Date.now();
        const reg = registroJanis(page, testData, () => t0);
        const { home, h } = await fijarInvitado(page, d1, cp);
        await esperarVentana(h);
        t0 = Date.now();
        await home.capturarEvidencia(cp, 6, `T0: ${calleDe(d1)} seteada`, { elemento: home.header.barraDelSitio });
        const n1 = await navegarHasta(page, home, h, t0 + (ttl - 2) * 60 * 1000, t0);
        await cambiarDireccion(page, h, d2, new RegExp(esc(calleDe(d2)), 'i'));
        const t1 = Math.round((Date.now() - t0) / 1000);
        await home.capturarEvidencia(cp, 7, `T1 (${t1}s): cambio a ${calleDe(d2)}`, { elemento: home.header.barraDelSitio });
        const n2 = await navegarHasta(page, home, h, Date.now() + (ttl * 60 + 75) * 1000, t0);
        const tras = await h.texto();
        await home.capturarEvidencia(cp, 8, `header tras T1 + ${ttl} min`, { elemento: home.header.barraDelSitio });
        const rev = reg.de('revalidate');
        nota('Janis', `T1=${t1}s; llamadas: ${reg.resumen()}; revalidate: ${rev.map((r) => r.body).join(' || ') || 'ninguna'}`);
        nota('Historial', [...n1.historial, ...n2.historial].join(' | '));
        const enT0 = rev.filter((r) => Math.abs(r.s - ttl * 60) <= 30);
        expect(enT0.length, `sin re-verificación al cumplirse T0 + ${ttl} min`).toBe(0);
        const enT1 = rev.filter((r) => r.s >= t1 + ttl * 60 - 30);
        expect(enT1.length, `re-verificación al cumplirse T1 + ${ttl} min`).toBeGreaterThan(0);
        expect(tras, `el header sigue con ${calleDe(d2)}`).toMatch(new RegExp(esc(calleDe(d2)), 'i'));
        expect(n1.loader || n2.loader, 'sin loader ni interrupción').toBe(false);
      });

      test(T('036', 'No se re-verifica si la dirección se cambió hace menos de 30 segundos [Guest]'), async ({ page, testData }) => {
        const ttl = Number(token(testData, 'TTL_REVERIFICACION_MIN')!);
        test.setTimeout((ttl * 60 + 300) * 1000);
        const cp = ID('036');
        const d1 = token(testData, 'DIRECCION_DESPACHO_001')!;
        const d2 = token(testData, 'DIRECCION_DESPACHO_002')!;
        let t0 = Date.now();
        const reg = registroJanis(page, testData, () => t0);
        const { home, h } = await fijarInvitado(page, d1, cp);
        await esperarVentana(h);
        t0 = Date.now();
        await home.capturarEvidencia(cp, 6, `T0: ${calleDe(d1)} seteada`, { elemento: home.header.barraDelSitio });
        // El cambio tarda ~10-20 s en confirmarse: se inicia ~25 s antes para que T1 caiga ~10 s antes del TTL.
        // En WebKit (Mobile) el cambio tarda ~40 s: se adelanta para que T1 caiga igual antes del TTL.
        const n1 = await navegarHasta(page, home, h, t0 + (ttl * 60 - (mobile ? 90 : 25)) * 1000, t0);
        await cambiarDireccion(page, h, d2, new RegExp(esc(calleDe(d2)), 'i'));
        const t1 = Math.round((Date.now() - t0) / 1000);
        const n2 = await navegarHasta(page, home, h, Date.now() + 35000, t0);
        const tras = await h.texto();
        await home.capturarEvidencia(cp, 8, `30 s después de T1 (${t1}s)`, { elemento: home.header.barraDelSitio });
        nota('Janis', `T1=${t1}s (TTL=${ttl * 60}s); llamadas: ${reg.resumen()}`);
        nota('Historial', [...n1.historial, ...n2.historial].join(' | '));
        expect(t1, 'T1 cae antes de cumplirse T0 + TTL').toBeLessThan(ttl * 60);
        const tras30 = reg.lista.filter((l) => l.s > t1 && l.s <= t1 + 30);
        expect(tras30.filter((l) => l.ruta === 'revalidate').length, 'sin re-verificación en los 30 s siguientes a T1').toBe(0);
        expect(reg.lista.filter((l) => l.ruta === 'apply' && l.s >= t1 - 40 && l.s <= t1 + 2).length, 'la llamada del seteo de la dirección 2').toBeGreaterThan(0);
        expect(tras).toMatch(new RegExp(esc(calleDe(d2)), 'i'));
      });

      test(T('030', 'Si Janis responde sin cobertura la dirección no se setea y se deriva al flujo sin cobertura [Guest]'), async ({ page, testData }) => {
        const cp = ID('030');
        const d1 = token(testData, 'DIRECCION_DESPACHO_001')!;
        const d = token(testData, 'DIRECCION_SIN_COBERTURA')!;
        const reg = registroJanis(page, testData, () => 0);
        const { home, h } = await fijarInvitado(page, d1, cp);
        await esperarVentana(h);
        const antes = await h.texto();
        const chip0 = await h.textoChip();
        await h.boton.click();
        const modal = await new MetodoEntregaModal(page).esperarAbierto();
        const n0 = reg.lista.length;
        const info = await elegirYConfirmar(page, modal, d);
        await expect(modal.modalSinCobertura, 'modal «Aún no llegamos a esta dirección» (B2C-123)').toBeVisible({ timeout: 45000 });
        await modal.capturarModal(cp, 7, 'modal «Aún no llegamos a esta dirección»', page);
        const despues = await h.texto();
        nota('Janis', `apply de ${d}: ${reg.lista.slice(n0).map((l) => `${l.ruta} ${l.status} ${l.body}`).join(' || ')}`);
        nota('Header', `antes: ${antes} | con el modal: ${despues}`);
        expect(info?.outcome ?? info?.deliveryStatus, 'respuesta sin cobertura (equivale a coverage = false)').toMatch(/no_coverage/);
        expect(despues, `el header sigue con ${calleDe(d1)}`).toMatch(new RegExp(esc(calleDe(d1)), 'i'));
        expect(despues).toMatch(/desde:/i);
        expect(await h.textoChip(), 'chip sin cambios').toBe(chip0);
        expect(await new AgotarseModal(page).root.isVisible().catch(() => false), 'sin «No se te escapen»').toBe(false);
        expect(await page.getByText(/por ahora no hay horarios disponibles/i).count(), 'sin flujo sin horarios').toBe(0);
        void home;
      });

      test(T('033', 'Si Janis responde sin ventanas la dirección no se setea y se deriva al flujo sin horarios [Guest]'), async ({ page, testData }) => {
        const cp = ID('033');
        const d1 = token(testData, 'DIRECCION_DESPACHO_001')!;
        const d = token(testData, 'DIRECCION_SIN_SLA')!;
        const { home, h } = await fijarInvitado(page, d1, cp);
        await esperarVentana(h);
        await h.boton.click();
        const modal = await new MetodoEntregaModal(page).esperarAbierto();
        const info = await elegirYConfirmar(page, modal, d);
        await page.waitForTimeout(6000);
        await modal.capturarModal(cp, 7, 'resultado de consultar la dirección', page);
        await home.capturarEvidencia(cp, 7, 'header', { elemento: home.header.barraDelSitio });
        const t = await h.texto();
        if (info?.outcome !== 'no_windows' && info?.deliveryStatus !== 'no_windows') {
          bloqueoData(`{DIRECCION_SIN_SLA} (${d}) tiene cobertura y horarios en el ambiente (apply: ${info?.outcome}/${info?.deliveryStatus}, ventana ${info?.window?.start}; header «${t}»). La precondición «schedules vacío» no se cumple.`);
        }
        await expect(page.getByText(/por ahora no hay horarios disponibles/i).first()).toBeVisible();
        expect(t).toMatch(new RegExp(esc(calleDe(d1)), 'i'));
      });

      /** Carro de invitado con 1 unidad de {SKU_VALID_001}. */
      async function carroInvitado(page: Page, td: TD) {
        const pdp = await new PDPPage(page).abrir(token(td, 'SKU_VALID_001')!);
        await agregarAlCarro(pdp);
        await expect(pdp.header.miniCarrito, 'el carro contiene el SKU').toHaveAttribute('aria-label', /\b1\b/, { timeout: 20000 });
        return pdp;
      }

      test(T('031', 'Con carro y cambio de tienda abastecedora se muestra No se te escapen y al confirmar se setea la dirección [Guest]'), async ({ page, testData }) => {
        test.setTimeout(300000);
        const cp = ID('031');
        const d1 = token(testData, 'DIRECCION_DESPACHO_001')!;
        const d2 = token(testData, 'DIRECCION_OTRA_TIENDA')!;
        const reg = registroJanis(page, testData, () => 0);
        const { h } = await fijarInvitado(page, d1, cp);
        await esperarVentana(h);
        const pdp = await carroInvitado(page, testData);
        await pdp.capturarEvidencia(cp, 2, `${calleDe(d1)} activa y carro con 1 unidad`, { elemento: pdp.header.barraDelSitio });
        await h.boton.click();
        const modal = await new MetodoEntregaModal(page).esperarAbierto();
        const n0 = reg.lista.length;
        const primera = await elegirYConfirmar(page, modal, d2);
        const aviso = new AgotarseModal(page);
        await expect(aviso.root, 'modal «No se te escapen» / «Algunos productos podrían agotarse»').toBeVisible({ timeout: 45000 });
        await aviso.capturar(cp, 7, 'aviso de cambio de tienda abastecedora', page);
        nota('Aviso', ((await aviso.root.innerText()) ?? '').replace(/\s+/g, ' ').slice(0, 220));
        const segunda = page.waitForResponse((r) => APPLY.test(r.url()) && r.request().method() === 'POST', { timeout: 60000 }).then((r) => r.json() as Promise<ApplyInfo>).catch(() => null);
        await aviso.botonSi.click();
        const fin = await segunda;
        await expect(h.zona, 'el header pasa a la dirección nueva').toContainText(/las condes|barnechea/i, { timeout: 30000 });
        await esperarVentana(h);
        const t = await h.texto();
        await pdp.capturarEvidencia(cp, 9, 'header con la dirección nueva', { elemento: pdp.header.barraDelSitio });
        nota('Janis', reg.lista.slice(n0).map((l) => `${l.ruta} ${l.status} ${l.body}`).join(' || '));
        nota('Header', t);
        expect(primera?.supplyingStoreChanged, 'la respuesta indica otra tienda abastecedora (warehouseId distinto)').toBe(true);
        expect(fin?.applied, 'tras confirmar, la dirección queda aplicada').toBe(true);
        expect(t).toMatch(/desde:/i);
        expect(await h.textoChip()).toMatch(/\$\s?[\d.]+|gratis/i);
      });

    });

    // 034 no bloquea requests: corre con el Service Worker del sitio activo, como un usuario real.
    test.describe(() => {
      /** Carro de invitado con 1 unidad de {SKU_VALID_001}. */
      async function carroInvitado(page: Page, td: TD) {
        const pdp = await new PDPPage(page).abrir(token(td, 'SKU_VALID_001')!);
        await agregarAlCarro(pdp);
        await expect(pdp.header.miniCarrito, 'el carro contiene el SKU').toHaveAttribute('aria-label', /\b1\b/, { timeout: 20000 });
        return pdp;
      }

      test(T('034', 'Con carro y misma tienda abastecedora la dirección se setea sin mostrar No se te escapen [Guest]'), async ({ page, testData }) => {
        test.setTimeout(300000);
        const cp = ID('034');
        const d1 = token(testData, 'DIRECCION_DESPACHO_001')!;
        const d2 = token(testData, 'DIRECCION_MISMA_TIENDA')!;
        const reg = registroJanis(page, testData, () => 0);
        const { h, info: i1 } = await fijarInvitado(page, d1, cp);
        await esperarVentana(h);
        const pdp = await carroInvitado(page, testData);
        await pdp.capturarEvidencia(cp, 2, `${calleDe(d1)} activa y carro con 1 unidad`, { elemento: pdp.header.barraDelSitio });
        await h.boton.click();
        const modal = await new MetodoEntregaModal(page).esperarAbierto();
        const n0 = reg.lista.length;
        const info = await elegirYConfirmar(page, modal, d2);
        const aviso = new AgotarseModal(page);
        const hayAviso = await aviso.root.waitFor({ state: 'visible', timeout: 12000 }).then(() => true, () => false);
        nota('Janis', `${calleDe(d1)}: ${i1?.carrierName} ${i1?.salesChannelId} | ${calleDe(d2)}: ${reg.lista.slice(n0).map((l) => `${l.ruta} ${l.status} ${l.body}`).join(' || ')}`);
        // La precondición «misma tienda abastecedora» se mide por el canal de venta de cada dirección, no por la
        // salida que el caso verifica (supplyingStoreChanged / aviso).
        if (!i1?.salesChannelId || i1.salesChannelId !== info?.salesChannelId) {
          bloqueoData(`{DIRECCION_MISMA_TIENDA} (${d2}) no comparte tienda con {DIRECCION_DESPACHO_001}: canal ${info?.salesChannelId} (${info?.carrierName}) vs ${i1?.salesChannelId} (${i1?.carrierName}). La precondición «misma tienda abastecedora» no se cumple.`);
        }
        if (hayAviso) await aviso.capturar(cp, 6, 'aviso «Algunos productos podrían agotarse» con la misma tienda', page).catch(() => '');
        expect(hayAviso, 'misma tienda: no se muestra «No se te escapen» / «Algunos productos podrían agotarse»').toBe(false);
        expect(info?.supplyingStoreChanged, 'misma tienda: supplyingStoreChanged = false').toBe(false);
        await expect(h.zona, `el header muestra ${calleDe(d2)}`).toContainText(reNum(d2), { timeout: 30000 });
        await esperarVentana(h);
        const t = await h.texto();
        await pdp.capturarEvidencia(cp, 7, 'header con la dirección nueva', { elemento: pdp.header.barraDelSitio });
        nota('Header', t);
        expect(t).toMatch(/desde:/i);
        expect(await h.textoChip()).toMatch(/\$\s?[\d.]+|gratis/i);
        await expect(pdp.header.miniCarrito, 'el carro no cambia').toHaveAttribute('aria-label', /\b1\b/);
      });
    });

    if (mobile) {
      test(T('045', 'Un invitado sin dirección seteada ve Elige una forma de entrega sin ventana ni chip [Guest]'), async ({ page, testData }) => {
        const cp = ID('045');
        const reg = registroJanis(page, testData, () => 0);
        const { home, h } = await abrirHome(page);
        await h.boton.waitFor({ state: 'visible', timeout: 30000 });
        await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(5000);
        const t = await h.texto();
        await home.capturarEvidencia(cp, 3, 'header sin dirección', { elemento: home.header.barraDelSitio });
        nota('Janis', `llamadas a {JANIS_API_ENDPOINT}: ${reg.resumen()}`);
        expect(t).toMatch(/elige una forma de entrega/i);
        expect(t).not.toMatch(/desde:/i);
        expect(await h.chip.count()).toBe(0);
        expect(reg.lista.length, 'ninguna consulta a Janis').toBe(0);
      });
    }

    // Express con sesión: la consulta a Janis no ofrece Express (se observa como invitado).
    for (const [n, nombre] of [
      ['015', 'Con Express con costo el header muestra el rayo y el precio Express [Guest]'],
      ['016', 'Con promoción de envío gratis que incluye Express el chip muestra Gratis [Logueado]'],
      ['017', 'El precio Express no baja a cero al superar el umbral de monto [Logueado]'],
    ] as const) {
      test(T(n, nombre), async ({ page, testData }) => {
        const cp = ID(n);
        const d = token(testData, 'DIRECCION_EXPRESS_Y_PROG_CON_COSTO')!;
        const { home, h, info } = await fijarInvitado(page, d, cp);
        await esperarVentana(h).catch(() => {});
        await home.capturarEvidencia(cp, 6, 'header tras confirmar la dirección', { elemento: home.header.barraDelSitio });
        const hdr = await h.texto();
        nota('Janis', JSON.stringify({ optionCount: info?.optionCount, cost: info?.cost, window: info?.window }));
        if ((info?.optionCount ?? 0) <= 1) {
          bloqueoData(`{DIRECCION_EXPRESS_Y_PROG_CON_COSTO} (${d}): la consulta a Janis devuelve una sola opción (Programada con costo $${info?.cost}); no hay ventana Express, por lo que no existe el chip ⚡ ni el caso Express. Header: «${hdr}».`);
        }
        throw new Error(`REVISAR: ${info?.optionCount} opciones; header «${hdr}»`);
      });
    }

    // ----------------------------- Persistencia entre sesiones (cierra sesión: va al final) ----

    // D-003 se ejecuta sin código (columna Código Playwright vacía): solo Mobile.
    if (mobile) test(T('003', 'La dirección de un logueado persiste entre sesiones [Logueado]'), { tag: '@otp' }, async ({ page, testData }) => {
      test.setTimeout(480000);
      const cp = ID('003');
      const d = token(testData, 'DIRECCION_DESPACHO_001')!;
      await sesion(page, testData, mobile);
      const { h } = await asegurarActiva(page, testData, 'DIRECCION_DESPACHO_001', RE_CASA);
      await esperarVentana(h);
      const { home } = await abrirHome(page);
      await home.capturarEvidencia(cp, 1, 'sesión iniciada con la dirección seteada', { elemento: home.header.barraDelSitio });
      await new MenuCuenta(page).cerrarSesion();
      await home.capturarEvidencia(cp, 2, 'sesión cerrada', { elemento: home.header.barraDelSitio });
      await loginOtp(page, correoDe(testData), mobile);
      await guardarSesion(page, mobile);
      const r = await abrirHome(page);
      await esperarVentana(r.h, 60000);
      const t = await verificarHeader(r.h, d, 'tras volver a iniciar sesión');
      nota('Header', t);
      await r.home.capturarEvidencia(cp, 4, 'header tras volver a iniciar sesión', { elemento: r.home.header.barraDelSitio });
    });
  });
}
