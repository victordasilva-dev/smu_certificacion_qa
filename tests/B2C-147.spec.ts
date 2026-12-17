import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { LoadedTestData } from './support/testData';
import { DESKTOP, MOBILE } from './support/viewports';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { PDPPage } from './pages/PDPPage';
import { CarroPage } from './pages/CarroPage';
import { DatosEntregaPage, Metodo } from './pages/DatosEntregaPage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { AgotarseModal } from './pages/AgotarseModal';
import { LoginModal } from './pages/LoginModal';
import { MiniCarro } from './pages/MiniCarro';
import { HeaderSimplificado } from './pages/HeaderSimplificado';
import { FooterSimplificado } from './pages/FooterSimplificado';
import { esperarOtp, marcaOtp } from './support/otp';

/**
 * B2C-147 — Mis Envíos ("Datos de entrega"): carga, acceso sin sesión, estructura en despacho y
 * retiro, selector de fechas y el modal "No te olvides".
 *
 * Logueados con {USER_AUTH_001} (correo + OTP; sesión reutilizada de `.qa/auth/`), carro con
 * {SKU_VALID_001} × {UNIDADES_SOBRE_MINIMO} y el método del TC. Invitados con
 * {DIRECCION_DESPACHO_001} fijada desde el Store Locator del header.
 *
 * El "Slow 3G" de las precondiciones se simula retrasando la consulta de ventanas
 * (`POST …/smu-delivery/…/schedule`, la llamada a Janis) para que el skeleton dure lo bastante
 * como para observarlo, en Chromium y en WebKit por igual.
 *
 * Quedan sin `test()` (Bloqueado Data, verificado en Janis el 2026-12-16 con 6 direcciones
 * guardadas: `express: null` y todas las ventanas con capacidad): 007/011/012 (ninguna dirección
 * con Envío Express), 008 ({DIRECCION_CON_VENTANA_SIN_CAPACIDAD} en TBD), 013–015
 * ({DIRECCION_SIN_SLA} sin cobertura) y D-022/M-020 ({TIENDA_SIN_SLA} sin cobertura).
 * 004 y 009 usan direcciones guardadas de la cuenta ({DIRECCION_SIN_NUMERO} = «Otra Casa»,
 * {DIRECCION_SIN_EXPRESS}); 016–018 cortan las requests de {JANIS_API_ENDPOINT}.
 */

const SESION = path.resolve('.qa/auth/b50-user.json');
const SCHEDULE = '**/smu-delivery/**/schedule**';

function correo(testData: LoadedTestData): string {
  return token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
}

function escapar(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Inicia sesión reutilizando el storageState guardado; si no sirve, por correo + OTP. */
async function iniciarSesion(page: Page, testData: LoadedTestData): Promise<PaginaHabilitada> {
  if (fs.existsSync(SESION)) {
    const estado = JSON.parse(fs.readFileSync(SESION, 'utf-8'));
    await page.context().addCookies(estado.cookies ?? []);
    const origen = (estado.origins ?? [])[0];
    if (origen?.localStorage?.length) {
      await page.addInitScript((items: { name: string; value: string }[]) => {
        if (sessionStorage.getItem('__b147_ls')) return;
        for (const { name, value } of items) localStorage.setItem(name, value);
        sessionStorage.setItem('__b147_ls', '1');
      }, origen.localStorage);
    }
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  const conSesion = await home.header.saludo
    .waitFor({ state: 'visible', timeout: 20000 })
    .then(() => true, () => false);
  if (!conSesion) {
    const desde = marcaOtp();
    await login.pedirCodigo(correo(testData));
    await login.ingresarCodigo(await esperarOtp(correo(testData), desde, { digitos: 6 }));
  }
  await login.descartarPasskey();
  await expect(home.header.saludo, 'sesión iniciada').toBeVisible({ timeout: 30000 });
  fs.mkdirSync(path.dirname(SESION), { recursive: true });
  await page.context().storageState({ path: SESION });
  return home;
}

/** "Algunos productos podrían agotarse" → "Sí, continuar" y, si aparece, el OTP de "Autenticación requerida". */
async function confirmarCambio(page: Page, testData: LoadedTestData): Promise<void> {
  const agotarse = new AgotarseModal(page);
  const desde = marcaOtp();
  if (await agotarse.root.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
    await agotarse.botonSi.click();
  }
  const modal = new MetodoEntregaModal(page);
  if (await modal.modalOtp.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
    await new LoginModal(page).escribirCodigo(await esperarOtp(correo(testData), desde, { digitos: 6 }));
    await modal.modalOtp.waitFor({ state: 'hidden', timeout: 30000 });
  }
}

/**
 * Deja activo el método del TC desde el Store Locator del header, solo si no lo está ya.
 * `direccion` ("Calle, Comuna") elige otra dirección guardada de la cuenta en vez de
 * {DIRECCION_DESPACHO_001}; en ese caso se cambia siempre, porque el header trunca la calle
 * ("Camino La Fuente 15…") y no distingue "Camino La Fuente" de "Camino La Fuente 1589".
 */
async function asegurarMetodo(page: Page, testData: LoadedTestData, metodo: Metodo, direccion?: string): Promise<void> {
  const destino = metodo === 'despacho' ? direccion ?? token(testData, 'DIRECCION_DESPACHO_001')! : token(testData, 'TIENDA_RETIRO_001')!;
  const home = await new PaginaHabilitada(page).goto();
  await home.header.storeLocator.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(3000);
  const enHeader = ((await home.header.storeLocator.innerText()) ?? '').replace(/\s+/g, ' ').trim();
  const calle = destino.split(',')[0].trim();
  const ok = metodo === 'despacho' ? new RegExp(`${escapar(calle)}|^casa\\b`, 'i').test(enHeader) : enHeader.toLowerCase().includes(destino.toLowerCase());
  if (ok && !direccion) return;

  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  if (metodo === 'despacho') {
    await modal.tabDespachoDomicilio.click();
    // {DIRECCION_DESPACHO_001} está guardada en la cuenta como "Casa"; las demás se eligen por su
    // texto completo ("Camino La Fuente, Las Condes, Metropolitana").
    const boton = direccion
      ? modal.root.getByRole('button').filter({ hasText: new RegExp(`${escapar(direccion)}, `) })
      : modal.root.getByRole('button').filter({ hasText: calle });
    // La dirección activa sale arriba ("Dirección de despacho") y no en la lista de guardadas.
    const activa = modal.root.locator('p').filter({ hasText: /^direcci[óo]n de despacho$/i }).locator('xpath=following-sibling::*[1]');
    if (direccion && !(await boton.first().waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) && (await activa.innerText().catch(() => '')).includes(`${direccion}, `)) {
      await page.keyboard.press('Escape');
      await modal.root.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
      return;
    }
    await boton.first().click();
  } else {
    await modal.tabRetiroEnTienda.click();
    await modal.elegirTienda(destino);
  }
  await confirmarCambio(page, testData);
  await page.waitForTimeout(3000);
}

/** Deja el carro con solo {SKU_VALID_001} × {UNIDADES_SOBRE_MINIMO}. */
async function asegurarCarro(page: Page, testData: LoadedTestData): Promise<void> {
  const unidades = Number(token(testData, 'UNIDADES_SOBRE_MINIMO'));
  let carro = await new CarroPage(page).goto();
  await expect(carro.carroVacio.or(carro.totalUnidades)).toBeVisible({ timeout: 30000 });
  const productos = (await carro.carroVacio.isVisible()) ? [] : await carro.productos();
  if (productos.length > 1) await carro.vaciar();
  if (productos.length !== 1 || (await carro.carroVacio.isVisible())) {
    const pdp = await new PDPPage(page).abrir(token(testData, 'SKU_VALID_001')!);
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
  await expect(carro.totalUnidades, 'unidades del SKU en el carro').toHaveText(`${unidades} unidades`);
  expect((await carro.productos()).length, 'solo {SKU_VALID_001} en el carro').toBe(1);
}

/** Fija como invitado la dirección `direccion` ("Calle, Comuna") desde el Store Locator del header. */
async function fijarDireccionInvitado(page: Page, direccion: string): Promise<PaginaHabilitada> {
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.campoBusqueda.fill(direccion);
  const [calle, comuna] = direccion.split(',').map((s) => s.trim());
  await modal.sugerencias.filter({ hasText: calle }).filter({ hasText: comuna ?? '' }).first().click();
  await page.getByRole('button', { name: /continuar con detalles de la direcci[óo]n/i }).click();
  await page.getByRole('button', { name: /^agregar direcci[óo]n$/i }).click();
  await home.header.storeLocator.filter({ hasText: calle }).waitFor({ state: 'visible', timeout: 30000 });
  return home;
}

/** Invitado con {DIRECCION_DESPACHO_001} y {SKU_VALID_001} × {UNIDADES_SOBRE_MINIMO} en el carro. */
async function carroInvitado(page: Page, testData: LoadedTestData): Promise<PaginaHabilitada> {
  const home = await fijarDireccionInvitado(page, token(testData, 'DIRECCION_DESPACHO_001')!);
  const pdp = await new PDPPage(page).abrir(token(testData, 'SKU_VALID_001')!);
  await pdp.fijarCantidad(Number(token(testData, 'UNIDADES_SOBRE_MINIMO')));
  return home;
}

/**
 * Registra en `window.__qaEntrega` lo que pasa por la página: si apareció el skeleton junto con el
 * título "Datos de entrega" y si en algún momento se pintó Mis Envíos. Se instala en el documento
 * actual y en los siguientes.
 */
async function vigilarEntrega(page: Page): Promise<void> {
  const instalar = () => {
    const w = window as unknown as { __qaEntrega?: { skeletonConTitulo: boolean; misEnvios: boolean } };
    if (w.__qaEntrega) return;
    w.__qaEntrega = { skeletonConTitulo: false, misEnvios: false };
    const mirar = () => {
      const titulo = [...document.querySelectorAll('h1,h2,h3')].some((h) => /^datos de entrega$/i.test((h.textContent ?? '').trim()));
      if (titulo) w.__qaEntrega!.misEnvios = true;
      if (titulo && document.querySelectorAll('.chakra-skeleton').length > 0) w.__qaEntrega!.skeletonConTitulo = true;
    };
    new MutationObserver(mirar).observe(document.documentElement, { childList: true, subtree: true, attributes: true });
    mirar();
  };
  await page.addInitScript(instalar);
  await page.evaluate(instalar);
}

async function registroEntrega(page: Page): Promise<{ skeletonConTitulo: boolean; misEnvios: boolean }> {
  return page.evaluate(() => (window as unknown as { __qaEntrega: { skeletonConTitulo: boolean; misEnvios: boolean } }).__qaEntrega);
}

/**
 * La request de Janis que el TC corta, sacada de {JANIS_API_ENDPOINT}
 * ("POST <ruta>/schedule?… ; POST <ruta>/window?…"): `schedule` = carga de ventanas, `window` =
 * guardado de la ventana elegida.
 */
function janis(testData: LoadedTestData, que: 'schedule' | 'window'): (url: URL) => boolean {
  const entrada = token(testData, 'JANIS_API_ENDPOINT')!
    .split(';')
    .map((s) => s.trim().replace(/^[A-Z]+\s+/, '').split('?')[0])
    .find((s) => s.endsWith(`/${que}`));
  if (!entrada) throw new Error(`PRECONDICION_NO_DISPONIBLE: {JANIS_API_ENDPOINT} no trae la request /${que}`);
  return (url: URL) => url.pathname === entrada;
}

/** Retrasa la consulta de ventanas (Janis) para que el skeleton se pueda observar. */
async function redLenta(page: Page): Promise<void> {
  await page.route(SCHEDULE, async (route) => {
    await new Promise((r) => setTimeout(r, 6000));
    await route.continue();
  });
}

/** Precondición logueada + pasos 1–2: sesión, método, carro y la página del carro cargada. */
async function carroLogueado(page: Page, testData: LoadedTestData, cp: string, metodo: Metodo, direccion?: string): Promise<CarroPage> {
  await iniciarSesion(page, testData);
  await asegurarMetodo(page, testData, metodo, direccion);
  await asegurarCarro(page, testData);
  const carro = await new CarroPage(page).goto();
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await expect(carro.titulo).toBeVisible({ timeout: 30000 });
  await carro.capturarEvidencia(cp, 2, 'carro cargado');
  return carro;
}

/** Hasta Mis Envíos cargada (pasos 1–4). */
async function hastaMisEnvios(page: Page, testData: LoadedTestData, cp: string, metodo: Metodo, direccion?: string): Promise<DatosEntregaPage> {
  const carro = await carroLogueado(page, testData, cp, metodo, direccion);
  await carro.continuarConLaEntrega();
  const entrega = new DatosEntregaPage(page);
  await entrega.waitUntilReady();
  await expect(entrega.horariosSeleccionados).toHaveCount(1, { timeout: 30000 });
  await expect(entrega.skeletons).toHaveCount(0, { timeout: 30000 });
  await entrega.capturarEvidencia(cp, 4, `Mis Envíos (${metodo})`);
  return entrega;
}

// El viernes sale como "Vier" (cuatro letras) y los demás con tres: se acepta como abreviatura.
const DIA = /^(hoy|lun|mar|mi[eé]|jue|vier?|s[aá]b|dom)\s*\d{1,2}$/i;
const FECHA_RESUMEN = /^(hoy|lunes|martes|mi[ée]rcoles|jueves|viernes|s[áa]bado|domingo|lun|mar|mi[ée]|jue|vie|s[áa]b|dom),\s*\d{1,2} de [a-záéíóú]+, de \d{2}:\d{2} - \d{2}:\d{2} hrs$/i;

test.describe('B2C-147 — Mis Envíos: ver y seleccionar la ventana de despacho o retiro', () => {
  test.describe.configure({ timeout: 300000 });

  for (const [ff, vp, sufijo, L, verbo] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'D', 'clic en'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'M', 'toque en'],
  ] as const) {
    const cpNoOlvides = L === 'D' ? 'TC-B2C147-D-021' : 'TC-B2C147-M-019';

    test.describe(ff, () => {
      test.use(vp);

      test(`TC-B2C147-${L}-001 · Al continuar desde el carro Mis Envíos muestra el skeleton y luego Datos de entrega [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = `TC-B2C147-${L}-001`;
        const carro = await carroLogueado(page, testData, cp, 'despacho');
        await vigilarEntrega(page);
        await redLenta(page);

        await carro.continuarConLaEntrega();
        const entrega = new DatosEntregaPage(page);
        await expect(entrega.titulo, 'título durante la carga').toBeVisible({ timeout: 30000 });
        await expect(entrega.skeletons.first(), 'skeleton de carga').toBeVisible({ timeout: 10000 });
        await entrega.capturarEvidencia(cp, 3, 'skeleton con el título Datos de entrega');

        await expect(entrega.skeletons, 'el skeleton desaparece').toHaveCount(0, { timeout: 60000 });
        await expect(entrega.horariosSeleccionados).toHaveCount(1, { timeout: 30000 });
        expect((await registroEntrega(page)).skeletonConTitulo, 'skeleton y título a la vez').toBe(true);
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C147-${L}-002 · Un usuario sin sesión que intenta ir a Mis Envíos es redirigido al inicio de sesión [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = `TC-B2C147-${L}-002`;
        await carroInvitado(page, testData);
        const carro = await new CarroPage(page).goto();
        await expect(carro.totalUnidades).toHaveText(`${token(testData, 'UNIDADES_SOBRE_MINIMO')} unidades`, { timeout: 30000 });
        await carro.capturarEvidencia(cp, 2, 'carro de invitado sobre el mínimo');
        await vigilarEntrega(page);

        await carro.botonContinuarEntrega.click();
        const login = new LoginModal(page);
        await expect(login.dialogo, 'flujo de inicio de sesión').toBeVisible({ timeout: 30000 });
        await page.waitForTimeout(3000);
        await carro.capturarEvidencia(cp, 3, 'inicio de sesión al continuar');
        expect(page.url(), 'no navega a Mis Envíos').not.toMatch(/\/checkout\/entrega/);
        expect((await registroEntrega(page)).misEnvios, 'Mis Envíos no se pintó').toBe(false);
        await carro.capturarEvidencia(cp);
      });

      test(`TC-B2C147-${L}-003 · Con despacho a domicilio la página Datos de entrega muestra todos sus elementos [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = `TC-B2C147-${L}-003`;
        const entrega = await hastaMisEnvios(page, testData, cp, 'despacho');
        const calle = token(testData, 'DIRECCION_DESPACHO_001')!.split(',')[0].trim();

        await expect(new HeaderSimplificado(page).logo, 'header simplificado').toBeVisible();
        await expect(new HeaderSimplificado(page).enlaces, 'header sin navegación').toHaveCount(0);
        await expect(entrega.botonVolver, 'ícono <').toBeVisible();
        await expect(entrega.titulo).toBeVisible();
        await expect(entrega.etiquetaDestino).toHaveText(/^enviaremos tu compra a:$/i);
        await expect(entrega.destino).toContainText(calle);
        await expect(entrega.botonCambiarUbicacion, 'chevron de la tarjeta').toBeVisible();
        await expect(entrega.etiquetaFecha('despacho')).toBeVisible();
        await expect(entrega.fechaResumen('despacho')).toHaveText(FECHA_RESUMEN);
        await expect(entrega.preguntaFecha('despacho')).toBeVisible();
        expect(await entrega.dias('despacho').count(), 'selector de fechas').toBeGreaterThan(0);
        await expect(entrega.preguntaHorario).toBeVisible();
        for (const t of await entrega.horarios.allInnerTexts()) {
          expect(t.replace(/\s+/g, ' '), 'horario con rango y precio').toMatch(/\d{2}:\d{2} - \d{2}:\d{2} hrs.*\$[\d.]+/);
        }
        await expect(entrega.recibeAlguienMas).toBeVisible();
        await expect(entrega.ayudaRecibeAlguienMas).toBeVisible();
        await expect(entrega.lineaCosto(/^despacho$/i)).toBeVisible();
        await expect(entrega.lineaCosto(/^subtotal$/i)).toBeVisible();
        await expect(entrega.lineaCosto(/^subtotal con unipay$/i)).toBeVisible();
        await expect(entrega.botonIrAPagar).toBeEnabled();
        await expect(new FooterSimplificado(page).items, 'footer simplificado').toHaveCount(3);
        if (L === 'D') {
          const izq = (await entrega.tarjetaDestino.boundingBox())!;
          const der = (await entrega.bloqueCostos.boundingBox())!;
          expect(der.x, 'resumen de totales en la columna derecha').toBeGreaterThan(izq.x + izq.width);
        }
        await entrega.capturarEvidencia(cp, 5, 'página Datos de entrega (despacho)', { fullPage: true });
        await entrega.capturarEvidencia(cp);
      });

      {
        test(`TC-B2C147-${L}-006 · El resumen de totales incluye despacho, subtotal y subtotal con Unipay [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C147-${L}-006`;
          await iniciarSesion(page, testData);
          await asegurarMetodo(page, testData, 'despacho');
          await asegurarCarro(page, testData);
          // Precondición: el carro también contiene {SKU_UNIPAY_001}.
          const pdp = await new PDPPage(page).abrir(token(testData, 'SKU_UNIPAY_001')!);
          await pdp.agregarVisible.click();
          await page.waitForTimeout(3000);
          const carro = await new CarroPage(page).goto();
          await expect(carro.titulo).toBeVisible({ timeout: 30000 });
          expect((await carro.productos()).length, 'el carro tiene {SKU_VALID_001} y {SKU_UNIPAY_001}').toBe(2);
          await carro.capturarEvidencia(cp, 2, 'carro con {SKU_VALID_001} y {SKU_UNIPAY_001}');
          await carro.continuarConLaEntrega();
          const entrega = new DatosEntregaPage(page);
          await entrega.waitUntilReady();
          await expect(entrega.skeletons).toHaveCount(0, { timeout: 30000 });
          await entrega.capturarEvidencia(cp, 4, 'Mis Envíos (despacho) con producto Unipay');
          const bloque = ((await entrega.bloqueCostos.innerText()) ?? '').replace(/\s+/g, ' ');
          test.info().annotations.push({ type: 'resumen de totales', description: bloque });
          await entrega.capturarEvidencia(cp, 5, 'resumen de totales', { elemento: entrega.bloqueCostos });
          await expect.soft(entrega.lineaCosto(/^despacho$/i), 'línea «Despacho»').toBeVisible();
          await expect.soft(entrega.lineaCosto(/^subtotal$/i), 'línea «Subtotal»').toBeVisible();
          await expect.soft(entrega.lineaCosto(/^subtotal con unipay$/i), 'línea «Subtotal con Unipay»').toBeVisible();
          const monto = (re: RegExp) => Number((bloque.match(re)?.[1] ?? '').replace(/\D/g, '')) || NaN;
          const sub = monto(/subtotal\s*\$\s*([\d.]+)/i);
          const unipay = monto(/subtotal con unipay\s*\$\s*([\d.]+)/i);
          test.info().annotations.push({ type: 'montos', description: `Subtotal ${sub}; Subtotal con Unipay ${unipay}` });
          expect.soft(unipay, 'Subtotal con Unipay menor que Subtotal (descuento Unipay)').toBeLessThan(sub);
          await entrega.capturarEvidencia(cp);
        });
      }

      test(`TC-B2C147-${L}-005 · El selector de fechas muestra los días de Janis con el primero disponible marcado [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = `TC-B2C147-${L}-005`;
        const entrega = await hastaMisEnvios(page, testData, cp, 'despacho');
        const dias = await entrega.dias('despacho').evaluateAll((bs) =>
          bs.map((b) => ({
            texto: (b.textContent ?? '').replace(/\s+/g, ' ').trim(),
            pulsado: b.getAttribute('aria-pressed') === 'true',
            deshabilitado: (b as HTMLButtonElement).disabled || b.getAttribute('aria-disabled') === 'true',
          })),
        );
        expect(dias.length, 'días que retorna Janis').toBeGreaterThan(0);
        expect(dias[0].texto, 'el primero es "Hoy" + número').toMatch(/^hoy\s*\d{1,2}$/i);
        for (const d of dias) expect(d.texto, 'abreviatura de día + número').toMatch(DIA);
        const primeroDisponible = dias.findIndex((d) => !d.deshabilitado);
        expect(dias.filter((d) => d.pulsado).length, 'un día seleccionado').toBe(1);
        expect(dias.findIndex((d) => d.pulsado), 'seleccionado = primer día disponible').toBe(primeroDisponible);
        for (const d of dias.filter((x) => x.deshabilitado)) expect(d.pulsado, `${d.texto} deshabilitado y no seleccionado`).toBe(false);
        await entrega.capturarEvidencia(cp, 5, 'selector de fechas', { elemento: entrega.selectorVentana });
        await entrega.capturarEvidencia(cp);
      });

      test(`${cpNoOlvides} · Continuar en el modal No te olvides lleva a Mis Envíos con skeleton y luego Datos de entrega [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = cpNoOlvides;
        const carro = await carroLogueado(page, testData, cp, 'despacho');
        await vigilarEntrega(page);
        await redLenta(page);

        await carro.botonContinuarEntrega.click();
        await expect(carro.modalSugeridos, 'modal de sugeridos').toBeVisible({ timeout: 30000 });
        await expect(carro.modalSugeridos.getByRole('button', { name: /^agregar$/i }).first(), 'productos sugeridos').toBeVisible();
        await carro.capturarEvidencia(cp, 4, 'modal No te olvides con sugeridos');

        await carro.continuarSugeridos.click();
        await expect(carro.modalSugeridos, 'el modal se cierra').toBeHidden({ timeout: 30000 });
        const entrega = new DatosEntregaPage(page);
        await expect(entrega.titulo).toBeVisible({ timeout: 30000 });
        await expect(entrega.skeletons.first(), 'skeleton de carga').toBeVisible({ timeout: 10000 });
        await entrega.capturarEvidencia(cp, 5, 'skeleton con el título Datos de entrega');
        await expect(entrega.skeletons, 'el skeleton desaparece').toHaveCount(0, { timeout: 60000 });
        await expect(entrega.horariosSeleccionados).toHaveCount(1, { timeout: 30000 });
        expect((await registroEntrega(page)).skeletonConTitulo, 'skeleton y título a la vez').toBe(true);
        await entrega.capturarEvidencia(cp);
      });

      if (L === 'D') {
        test(`TC-B2C147-D-020 · Un usuario sin sesión que usa Ir a pagar del minicarro es redirigido al inicio de sesión [Guest] (${sufijo})`, async ({ page, testData }) => {
          const cp = 'TC-B2C147-D-020';
          await carroInvitado(page, testData);
          const home = await new PaginaHabilitada(page).goto();
          await vigilarEntrega(page);

          await home.header.miniCarrito.first().click();
          const mini = await new MiniCarro(page).esperarAbierto();
          await home.capturarEvidencia(cp, 3, 'minicarro desplegado');
          await mini.botonIrAPagar.click();
          const login = new LoginModal(page);
          await expect(login.dialogo, 'flujo de inicio de sesión').toBeVisible({ timeout: 30000 });
          await page.waitForTimeout(3000);
          await home.capturarEvidencia(cp, 4, `inicio de sesión tras ${verbo} Ir a pagar`);
          expect(page.url(), 'no navega a Mis Envíos').not.toMatch(/\/checkout\/entrega/);
          expect((await registroEntrega(page)).misEnvios, 'Mis Envíos no se pintó').toBe(false);
          await home.capturarEvidencia(cp);
        });
      }

      test(`TC-B2C147-${L}-004 · Una dirección sin número se muestra con S/N y sin comas vacías [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = `TC-B2C147-${L}-004`;
        const direccion = token(testData, 'DIRECCION_SIN_NUMERO')!;
        const entrega = await hastaMisEnvios(page, testData, cp, 'despacho', direccion);
        const [calle, comuna] = direccion.split(',').map((s) => s.trim());

        const tarjeta = ((await entrega.destino.innerText()) ?? '').replace(/\s+/g, ' ').trim();
        test.info().annotations.push({ type: 'tarjeta de dirección', description: tarjeta });
        expect(tarjeta, 'la dirección de la precondición').toContain(comuna);
        expect(tarjeta, '"S/N" en lugar del número').toMatch(new RegExp(`^${escapar(calle)} S/N\\b`, 'i'));
        expect(tarjeta, 'sin coma vacía').not.toMatch(/,\s*,|,\s*$|^\s*,/);
        await entrega.capturarEvidencia(cp, 5, 'tarjeta de dirección con S/N', { elemento: entrega.tarjetaDestino });
        await entrega.capturarEvidencia(cp);
      });

      test(`TC-B2C147-${L}-009 · Sin Express disponible queda seleccionada la ventana más próxima [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = `TC-B2C147-${L}-009`;
        const entrega = await hastaMisEnvios(page, testData, cp, 'despacho', token(testData, 'DIRECCION_SIN_EXPRESS')!);
        await expect(entrega.destino, 'la dirección de la precondición').toContainText(token(testData, 'DIRECCION_SIN_EXPRESS')!.split(',')[0].trim());

        await expect(entrega.selectorVentana, 'no se muestra Envío Express').not.toContainText(/express/i);
        const dia = await entrega.dias('despacho').evaluateAll((bs) =>
          bs.map((b) => ({ pulsado: b.getAttribute('aria-pressed') === 'true', deshabilitado: (b as HTMLButtonElement).disabled || b.getAttribute('aria-disabled') === 'true' })),
        );
        expect(dia.findIndex((d) => d.pulsado), 'día seleccionado = el primero disponible').toBe(dia.findIndex((d) => !d.deshabilitado));
        const horarios = await entrega.horarios.evaluateAll((bs) =>
          bs.map((b) => ({
            texto: (b.textContent ?? '').replace(/\s+/g, ' ').trim(),
            pulsado: b.getAttribute('aria-pressed') === 'true',
            deshabilitado: (b as HTMLButtonElement).disabled || b.getAttribute('aria-disabled') === 'true',
          })),
        );
        test.info().annotations.push({ type: 'horarios', description: horarios.map((h) => `${h.texto}${h.pulsado ? ' [sel]' : ''}${h.deshabilitado ? ' [X]' : ''}`).join(' | ') });
        const sel = horarios.findIndex((h) => h.pulsado);
        expect(sel, 'ventana seleccionada = la más próxima disponible').toBe(horarios.findIndex((h) => !h.deshabilitado));
        expect(horarios[sel].texto, 'con rango horario y precio').toMatch(/\d{2}:\d{2} - \d{2}:\d{2} hrs.*\$[\d.]+/);
        await expect(entrega.fechaResumen('despacho'), 'el resumen muestra esa ventana').toContainText(horarios[sel].texto.match(/\d{2}:\d{2} - \d{2}:\d{2}/)![0]);
        await entrega.capturarEvidencia(cp, 5, 'horarios sin Envío Express, la más próxima seleccionada', { elemento: entrega.selectorVentana });
        await entrega.capturarEvidencia(cp);
      });

      // Errores de Janis: la request se corta con page.route; en WebKit el service worker de
      // PWA Kit la saltea, así que se bloquea el service worker.
      test.describe('Errores de Janis', () => {
        test.use({ serviceWorkers: 'block' });

        test(`TC-B2C147-${L}-016 · Un error al cargar las ventanas muestra ME-034 y Reintentar vuelve a consultar [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C147-${L}-016`;
          const carro = await carroLogueado(page, testData, cp, 'despacho');
          const schedule = janis(testData, 'schedule');
          await page.route(schedule, (r) => r.abort());

          await carro.continuarConLaEntrega();
          const entrega = new DatosEntregaPage(page);
          await expect(entrega.tituloError, '"Ups, algo salió mal"').toBeVisible({ timeout: 60000 });
          await expect(entrega.mensajeError).toHaveText(/^no logramos cargar la/i);
          await expect(entrega.codigoError).toHaveText(/^error: me-034$/i);
          await expect(entrega.imagenError, 'imagen del error').toBeVisible();
          await expect(entrega.botonReintentar).toBeVisible();
          await expect(entrega.botonVolverAlInicio).toBeVisible();
          await entrega.capturarEvidencia(cp, 4, 'pantalla de error ME-034');

          await page.unroute(schedule);
          const consulta = page.waitForRequest((r) => schedule(new URL(r.url())), { timeout: 30000 });
          await entrega.botonReintentar.click();
          await consulta;
          await expect(entrega.titulo, '"Datos de entrega"').toBeVisible({ timeout: 30000 });
          await expect(entrega.horariosSeleccionados, 'ventanas cargadas').toHaveCount(1, { timeout: 30000 });
          await expect(entrega.codigoError).toBeHidden();
          await entrega.capturarEvidencia(cp, 6, 'Datos de entrega tras Reintentar');
          await entrega.capturarEvidencia(cp);
        });

        test(`TC-B2C147-${L}-017 · Volver al inicio en el error de carga redirige al Home [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C147-${L}-017`;
          const carro = await carroLogueado(page, testData, cp, 'despacho');
          await page.route(janis(testData, 'schedule'), (r) => r.abort());

          await carro.continuarConLaEntrega();
          const entrega = new DatosEntregaPage(page);
          await expect(entrega.codigoError).toHaveText(/^error: me-034$/i, { timeout: 60000 });
          await entrega.capturarEvidencia(cp, 4, 'pantalla de error ME-034');

          await entrega.botonVolverAlInicio.click();
          await page.waitForURL((u) => u.pathname === '/' || u.pathname === '', { timeout: 30000 });
          const home = new PaginaHabilitada(page);
          await expect(home.header.storeLocator, 'Home cargado').toBeVisible({ timeout: 30000 });
          await home.capturarEvidencia(cp, 5, 'Home tras Volver al inicio');
          await home.capturarEvidencia(cp);
        });

        test(`TC-B2C147-${L}-018 · Un fallo al guardar la selección de ventana muestra el toast ME-035 [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C147-${L}-018`;
          const entrega = await hastaMisEnvios(page, testData, cp, 'despacho');
          await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
          const previa = ((await entrega.horariosSeleccionados.innerText()) ?? '').replace(/\s+/g, ' ').trim();
          const resumenPrevio = ((await entrega.fechaResumen('despacho').innerText()) ?? '').trim();

          // Paso 3: el guardado de ventana responde 503 (con 2 s de demora para poder ver el loader).
          await page.route(janis(testData, 'window'), async (r) => {
            await new Promise((ok) => setTimeout(ok, 2000));
            await r.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
          });
          await page.evaluate(() => {
            const w = window as unknown as { __qaLoader?: boolean };
            w.__qaLoader = false;
            new MutationObserver(() => {
              if (document.querySelector('.chakra-spinner, main .chakra-skeleton')) w.__qaLoader = true;
            }).observe(document.body, { childList: true, subtree: true, attributes: true });
          });
          const otro = entrega.otroHorario;
          const elegido = ((await otro.innerText()) ?? '').replace(/\s+/g, ' ').trim();
          await otro.click();
          await entrega.capturarEvidencia(cp, 4, `selección de otra ventana (${elegido})`);

          const toast = entrega.toast(/ME-035/);
          await expect(toast, 'toast de error').toBeVisible({ timeout: 30000 });
          expect(await page.evaluate(() => (window as unknown as { __qaLoader?: boolean }).__qaLoader), 'apareció el loader de confirmación').toBe(true);
          await expect(entrega.loader, 'el loader desaparece').toHaveCount(0, { timeout: 15000 });
          await expect(toast).toHaveText(/^lo sentimos, no pudimos cambiar tu fecha de entrega\. int[ée]ntalo nuevamente\. error: me-035$/i);
          await expect(entrega.horariosSeleccionados, 'los horarios revierten a la ventana confirmada').toHaveText(new RegExp(`^${escapar(previa.split(' ')[0])}`));
          await expect(entrega.horarios.filter({ hasText: elegido.split(' hrs')[0] }), 'la ventana elegida sigue disponible para reintentar').toBeEnabled();
          await expect(entrega.fechaResumen('despacho'), 'el card mantiene la ventana confirmada').toHaveText(resumenPrevio);
          await entrega.capturarEvidencia(cp, 9, 'toast ME-035 y horarios revertidos');

          await page.waitForTimeout(12000);
          await expect(toast, 'el toast persiste sin cerrarse solo').toBeVisible();
          await entrega.capturarEvidencia(cp, 10, 'el toast sigue visible a los 12 s');
          await entrega.cerrarToast(/ME-035/).click();
          await expect(toast, 'el toast se cierra con la ×').toBeHidden({ timeout: 10000 });
          await entrega.capturarEvidencia(cp, 11, 'toast cerrado con la ×');
          await entrega.capturarEvidencia(cp);
        });
      });

      // Retiro al final: cambiar de método con sesión pide un OTP.
      test(`TC-B2C147-${L}-010 · Con retiro en tienda la página muestra la tienda y horarios sin precio [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = `TC-B2C147-${L}-010`;
        const entrega = await hastaMisEnvios(page, testData, cp, 'retiro');
        const tienda = token(testData, 'TIENDA_RETIRO_001')!;

        await expect(entrega.etiquetaDestino).toHaveText(/^retira tu compra en:$/i);
        await expect(entrega.destino).toContainText(new RegExp(escapar(tienda), 'i'));
        await expect(entrega.destino, 'nombre y dirección de la tienda').toHaveText(/,/);
        await expect(entrega.botonCambiarUbicacion, 'chevron de la tarjeta').toBeVisible();
        await expect(entrega.etiquetaFecha('retiro')).toBeVisible();
        await expect(entrega.fechaResumen('retiro')).toHaveText(FECHA_RESUMEN);
        await expect(entrega.preguntaFecha('retiro')).toBeVisible();
        await expect(entrega.preguntaHorario).toBeVisible();
        const horarios = await entrega.horarios.allInnerTexts();
        expect(horarios.length).toBeGreaterThan(0);
        for (const t of horarios) expect(t, 'horario sin precio').not.toMatch(/\$/);
        await expect(entrega.lineaCosto(/^subtotal$/i)).toBeVisible();
        await expect(entrega.lineaCosto(/^subtotal con unipay$/i)).toBeVisible();
        await expect(entrega.recibeAlguienMas).toBeVisible();
        await expect(entrega.botonIrAPagar).toBeEnabled();
        if (L === 'D') {
          const izq = (await entrega.tarjetaDestino.boundingBox())!;
          const der = (await entrega.bloqueCostos.boundingBox())!;
          expect(der.x, 'resumen de totales en la columna derecha').toBeGreaterThan(izq.x + izq.width);
        }
        await entrega.capturarEvidencia(cp, 5, 'página Datos de entrega (retiro)', { fullPage: true });
        await entrega.capturarEvidencia(cp);
      });
    });
  }
});
