import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { LoadedTestData } from './support/testData';
import { DESKTOP, MOBILE } from './support/viewports';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { PDPPage } from './pages/PDPPage';
import { CarroPage } from './pages/CarroPage';
import { CarroSecciones } from './pages/CarroSecciones';
import { DatosEntregaPage, Metodo } from './pages/DatosEntregaPage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { AgotarseModal } from './pages/AgotarseModal';
import { LoginModal } from './pages/LoginModal';
import { esperarOtp, marcaOtp } from './support/otp';
import { capturarEvidencia } from './support/evidencia';

/**
 * B2C-189 — Mis Envíos ("Datos de entrega"): cambiar la dirección o la tienda desde el ícono ▾ de
 * la tarjeta, que abre el Store Locator (B2C-26 / B2C-121) encima de `/checkout/entrega`.
 *
 * Precondición común: sesión con {USER_AUTH_001}, carro con {SKU_VALID_001} × {UNIDADES_SOBRE_MINIMO}
 * y el método del TC (despacho a {DIRECCION_DESPACHO_001} o retiro en {TIENDA_RETIRO_001}). Se arma
 * solo si falta, porque cada cambio de método con sesión pide un OTP ("Autenticación requerida").
 * El método se comprueba en la tarjeta de Mis Envíos y en el header a la vez: en la exploración del
 * 2026-10-14 la tarjeta no reflejó un cambio hecho desde ella mientras el header sí.
 *
 * Retiro va primero y despacho después: la cuenta queda en retiro al terminar la exploración, y
 * así hay un cambio de método menos (un OTP menos).
 *
 * Queda sin `test()`: 017 ({VENTANA_ESPERADA_POR_REGLA} en TBD).
 */

const SESION = path.resolve('.qa/auth/b189-user.json');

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
        if (sessionStorage.getItem('__b189_ls')) return;
        for (const { name, value } of items) localStorage.setItem(name, value);
        sessionStorage.setItem('__b189_ls', '1');
      }, origen.localStorage);
    }
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  // En Mobile el header logueado a veces muestra solo el avatar (iniciales), sin "Hola,": la sesión
  // se decide por el saludo o por la ausencia de "Ingresa aquí".
  await home.header.saludo.or(login.disparador).first().waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  const conSesion =
    (await home.header.saludo.isVisible().catch(() => false)) || !(await login.disparador.isVisible().catch(() => false));
  if (!conSesion) {
    const desde = marcaOtp();
    await login.pedirCodigo(correo(testData));
    await login.ingresarCodigo(await esperarOtp(correo(testData), desde, { digitos: 6 }));
  }
  await login.descartarPasskey();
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

/** Deja activo el método del TC, desde el header; solo lo cambia si la tarjeta o el header no coinciden. */
async function asegurarMetodo(page: Page, testData: LoadedTestData, metodo: Metodo): Promise<void> {
  const destino = metodo === 'despacho' ? token(testData, 'DIRECCION_DESPACHO_001')! : token(testData, 'TIENDA_RETIRO_001')!;
  const entrega = await new DatosEntregaPage(page).goto();
  await entrega.etiquetaDestino.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  const etiqueta = metodo === 'despacho' ? /enviaremos tu compra a/i : /retira tu compra en/i;
  const tarjetaOk =
    etiqueta.test((await entrega.etiquetaDestino.textContent().catch(() => '')) ?? '') &&
    ((await entrega.destino.textContent().catch(() => '')) ?? '').toLowerCase().includes(destino.toLowerCase());

  const home = await new PaginaHabilitada(page).goto();
  await home.header.storeLocator.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(3000);
  const enHeader = ((await home.header.storeLocator.innerText()) ?? '').replace(/\s+/g, ' ');
  const headerOk =
    metodo === 'despacho' ? /calle uno 23|^casa\b/i.test(enHeader.trim()) : enHeader.toLowerCase().includes(destino.toLowerCase());
  if (tarjetaOk && headerOk) return;

  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  if (metodo === 'despacho') {
    await modal.tabDespachoDomicilio.click();
    // {DIRECCION_DESPACHO_001} está guardada en la cuenta como "Casa".
    await modal.root.getByRole('button').filter({ hasText: destino }).first().click();
  } else {
    await modal.tabRetiroEnTienda.click();
    await modal.elegirTienda(destino);
  }
  await confirmarCambio(page, testData);
  await page.waitForTimeout(3000);
}

/** Abre /cart y cierra el drawer «Están de vuelta» si aparece (tapa el footer, que es el ready). */
async function irAlCarro(page: Page): Promise<CarroPage> {
  await page.goto('/cart', { waitUntil: 'domcontentloaded', timeout: 60000 });
  const carro = new CarroPage(page);
  await carro.cookies.aceptarSiAparece();
  await new CarroSecciones(page).cerrarEstanDeVueltaSiEsta();
  return carro.waitUntilReady();
}

/** Deja el carro con exactamente {SKU_VALID_001} × {UNIDADES_SOBRE_MINIMO}. */
async function asegurarCarro(page: Page, testData: LoadedTestData): Promise<void> {
  const unidades = Number(token(testData, 'UNIDADES_SOBRE_MINIMO'));
  const ficha = await new PDPPage(page).abrir(token(testData, 'SKU_VALID_001')!);
  const nombre = (await ficha.nombreDelProducto.innerText()).trim().toLowerCase();
  let carro = await irAlCarro(page);
  await expect(carro.carroVacio.or(carro.totalUnidades)).toBeVisible({ timeout: 30000 });
  // Un producto de otra corrida (p. ej. uno que "volvió a estar disponible") cambia el carro del
  // caso y suma unidades al contador: se vacía y se arma de nuevo.
  if (!(await carro.carroVacio.isVisible()) && (await carro.productos()).some((p) => p.toLowerCase() !== nombre)) {
    await carro.vaciar();
  }
  if (await carro.carroVacio.isVisible()) {
    const pdp = await new PDPPage(page).abrir(token(testData, 'SKU_VALID_001')!);
    await pdp.agregarVisible.click();
    await expect(pdp.cantidadEnCarro).toBeVisible({ timeout: 15000 });
    carro = await irAlCarro(page);
    await expect(carro.totalUnidades).toBeVisible({ timeout: 30000 });
  }
  for (let i = 0; i < 30; i++) {
    const n = Number(((await carro.totalUnidades.textContent()) ?? '').match(/\d+/)![0]);
    if (n === unidades) break;
    await (n < unidades ? carro.botonSumar : carro.botonRestar).click();
    await expect(carro.totalUnidades).not.toHaveText(new RegExp(`^${n} `), { timeout: 15000 });
  }
  await expect(carro.totalUnidades, 'unidades del SKU en el carro').toHaveText(`${unidades} unidades`);
}

/** Agrega {SKU_STOCK_SOLO_TIENDA_A} al carro si aún no aparece. */
async function asegurarSkuStockEnCarro(page: Page, testData: LoadedTestData): Promise<string> {
  const sku = token(testData, 'SKU_STOCK_SOLO_TIENDA_A')!;
  const pdp = await new PDPPage(page).abrir(sku);
  const nombre = (await pdp.nombreDelProducto.innerText()).trim();
  const carro = await irAlCarro(page);
  if ((await carro.productos()).some((p) => p.toLowerCase() === nombre.toLowerCase())) return nombre;
  const ficha = await new PDPPage(page).abrir(sku);
  await expect(ficha.agregarVisible, `Agregar ${sku} desde la PDP`).toBeVisible({ timeout: 20000 });
  await ficha.agregarVisible.click();
  await expect(ficha.cantidadEnCarro, `${sku} agregado al carro`).toBeVisible({ timeout: 20000 });
  return nombre;
}

/** Precondición + pasos 1–4: carro → "Continuar con la entrega" → Mis Envíos. */
async function hastaMisEnvios(page: Page, testData: LoadedTestData, cp: string, metodo: Metodo, conSkuStock = false) {
  await iniciarSesion(page, testData);
  await asegurarMetodo(page, testData, metodo);
  await asegurarCarro(page, testData);
  if (conSkuStock) await asegurarSkuStockEnCarro(page, testData);

  const carro = await irAlCarro(page);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await expect(carro.titulo).toBeVisible({ timeout: 30000 });
  await carro.capturarEvidencia(cp, 2, 'carro cargado');

  await carro.continuarConLaEntrega();
  const entrega = new DatosEntregaPage(page);
  await entrega.waitUntilReady();
  await expect(entrega.horariosSeleccionados).toHaveCount(1, { timeout: 30000 });
  await expect(entrega.botonCambiarUbicacion, 'ícono ▾ de la tarjeta').toBeVisible();
  await entrega.capturarEvidencia(cp, 4, `Mis Envíos (${metodo})`);
  return entrega;
}

async function abrirFlujoNoDisponibles(page: Page) {
  const modal = page.getByRole('dialog').filter({ hasText: /se agotaron|productos no disponibles|producto no disponible/i }).last();
  await expect(modal, 'flujo de productos no disponibles de B2C-126').toBeVisible({ timeout: 45000 });
  return modal;
}

async function aplicarDireccionNueva(page: Page, testData: LoadedTestData, entrega: DatosEntregaPage, tokenDireccion: string): Promise<MetodoEntregaModal> {
  const direccion = token(testData, tokenDireccion)!;
  const modal = await abrirStoreLocator(page, entrega);
  const numero = direccion.match(/\d+/)?.[0] ?? '';
  const comuna = direccion.split(',').pop()!.trim();
  await modal.agregarDireccion(direccion, new RegExp(`${numero}[\\s\\S]*${escapar(comuna)}`, 'i'));
  await confirmarCambio(page, testData);
  return modal;
}

/** Lo que el TC compara antes y después: destino, ventana seleccionada y subtotal. */
async function estado(entrega: DatosEntregaPage) {
  const limpio = async (l: import('@playwright/test').Locator) =>
    ((await l.first().innerText({ timeout: 15000 }).catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  return {
    destino: await limpio(entrega.destino),
    horario: await limpio(entrega.horariosSeleccionados),
    subtotal: await limpio(entrega.subtotal),
    url: entrega.url,
  };
}

/** Las requests de {JANIS_API_ENDPOINT} ("POST <path>?… ; POST <path>?…"), comparadas por pathname. */
function janis(testData: LoadedTestData): (url: URL) => boolean {
  const rutas = token(testData, 'JANIS_API_ENDPOINT')!
    .split(';')
    .map((s) => s.trim().replace(/^[A-Z]+\s+/, '').split('?')[0])
    // Mis Envíos consulta Janis por /schedule y /window; /apply y /revalidate (también en el token) son del header (B2C-144).
    .filter((s) => /\/(schedule|window)$/.test(s));
  if (!rutas.length) throw new Error('PRECONDICION_NO_DISPONIBLE: {JANIS_API_ENDPOINT} sin rutas');
  return (url: URL) => rutas.includes(url.pathname);
}

/** Clic en ▾ y espera el drawer; devuelve el modal. */
async function abrirStoreLocator(page: Page, entrega: DatosEntregaPage): Promise<MetodoEntregaModal> {
  await entrega.botonCambiarUbicacion.click();
  return new MetodoEntregaModal(page).esperarAbierto();
}

test.describe('B2C-189 — Mis Envíos: cambiar dirección o tienda desde la tarjeta', () => {
  test.describe.configure({ timeout: 300000 });

  for (const [ff, vp, sufijo, L, verbo] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'D', 'clic'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'M', 'toque'],
  ] as const) {
    test.describe(ff, () => {
      test.use(vp);

      for (const [metodo, nAbrir, nCancelar, nCambiar, cosa] of [
        ['retiro', '003', '004', '006', 'tienda'],
        ['despacho', '001', '002', '005', 'dirección'],
      ] as const) {
        const tab = (m: MetodoEntregaModal) => (metodo === 'despacho' ? m.tabDespachoDomicilio : m.tabRetiroEnTienda);

        test(`TC-B2C189-${L}-${nAbrir} · El ícono de la tarjeta de ${cosa} abre el Store Locator de ${metodo} [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C189-${L}-${nAbrir}`;
          const entrega = await hastaMisEnvios(page, testData, cp, metodo);
          const antes = await estado(entrega);
          const detras = ((await entrega.contenido.textContent()) ?? '').replace(/\s+/g, ' ').trim();

          const modal = await abrirStoreLocator(page, entrega);
          await expect(tab(modal), `pestaña ${metodo} activa`).toHaveAttribute('aria-pressed', 'true');
          await modal.capturarModal(cp, 6, `Store Locator de ${metodo}`, page);
          expect(page.url(), 'se queda en Mis Envíos').toBe(antes.url);
          expect(((await entrega.contenido.textContent()) ?? '').replace(/\s+/g, ' ').trim(), 'Mis Envíos sin cambios detrás').toBe(detras);
          await modal.capturarModal(cp, undefined, undefined, page);
        });

        test(`TC-B2C189-${L}-${nCancelar} · Al cancelar el Store Locator Mis Envíos mantiene la ${cosa} y la ventana [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C189-${L}-${nCancelar}`;
          const entrega = await hastaMisEnvios(page, testData, cp, metodo);
          const antes = await estado(entrega);
          const destino = metodo === 'despacho' ? token(testData, 'DIRECCION_DESPACHO_001')! : token(testData, 'TIENDA_RETIRO_001')!;

          const modal = await abrirStoreLocator(page, entrega);
          await modal.capturarModal(cp, 6, `Store Locator de ${metodo}`, page);
          await modal.cerrarConX();

          await expect(entrega.destino, `misma ${cosa}`).toContainText(destino);
          expect(await estado(entrega), 'misma ventana y subtotal').toEqual(antes);
          await entrega.capturarEvidencia(cp, 7, `Mis Envíos tras cerrar con la X`);
          await entrega.capturarEvidencia(cp);
        });

        test(`TC-B2C189-${L}-${nCambiar} · Una nueva ${cosa} con todo disponible actualiza la tarjeta y las ventanas [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C189-${L}-${nCambiar}`;
          const entrega = await hastaMisEnvios(page, testData, cp, metodo);

          const modal = await abrirStoreLocator(page, entrega);
          await modal.capturarModal(cp, 6, `Store Locator de ${metodo}`, page);
          let esperado: RegExp;
          if (metodo === 'despacho') {
            // {DIRECCION_OTRA_TIENDA} = "A. Las Conder 14791, Lo Barnechea": Google la normaliza a
            // "Avenida Las Condes 14791"; se elige la sugerencia con el número y la comuna del token.
            const dir = token(testData, 'DIRECCION_OTRA_TIENDA')!;
            const numero = dir.match(/\d+/)![0];
            const comuna = dir.split(',').pop()!.trim();
            await modal.agregarDireccion(dir, new RegExp(`${numero}[\\s\\S]*${escapar(comuna)}`, 'i'));
            esperado = new RegExp(numero);
          } else {
            const tienda = token(testData, 'TIENDA_RETIRO_002')!;
            await modal.elegirTienda(tienda);
            esperado = new RegExp(escapar(tienda), 'i');
          }
          await modal.capturarModal(cp, 7, `${cosa} nueva confirmada`, page);

          await page.evaluate(() => {
            const w = window as unknown as { __qaLoader: boolean };
            w.__qaLoader = false;
            new MutationObserver(() => {
              if (document.querySelector('.chakra-spinner, [class*="skeleton"]')) w.__qaLoader = true;
            }).observe(document.body, { childList: true, subtree: true });
          });
          await confirmarCambio(page, testData);
          await entrega.capturarEvidencia(cp, 8, 'OTP validado');

          await expect(page, 'vuelve a Mis Envíos').toHaveURL(/\/checkout\/entrega/, { timeout: 30000 });
          await expect(modal.root, 'el Store Locator se cierra').toBeHidden({ timeout: 30000 });
          await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
          const huboLoader = await page.evaluate(() => (window as unknown as { __qaLoader: boolean }).__qaLoader).catch(() => false);
          await expect(entrega.horariosSeleccionados, 'una ventana seleccionada por defecto').toHaveCount(1, { timeout: 30000 });
          await entrega.capturarEvidencia(cp, 9, 'Mis Envíos tras el cambio');
          await expect(entrega.destino, `la tarjeta muestra la ${cosa} nueva`).toHaveText(esperado, { timeout: 15000 });
          expect(huboLoader, 'loader mientras recarga las ventanas').toBe(true);
          await entrega.capturarEvidencia(cp);
        });
      }
    });
  }

  test.describe('Desktop 1440x900 · interacción parcial con el Store Locator', () => {
    test.use(DESKTOP);

    test('TC-B2C189-D-016 · Mis Envíos mantiene su estado mientras el Store Locator completa parcialmente el flujo sin confirmar [Logueado] (Desktop)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-B2C189-D-016';
      const entrega = await hastaMisEnvios(page, testData, cp, 'despacho');
      const antes = await estado(entrega);
      await expect(entrega.destino, 'dirección activa anotada en el paso 5').toContainText(token(testData, 'DIRECCION_DESPACHO_001')!);

      // Pasos 6–8: abrir el Store Locator y escribir una dirección nueva en el buscador, sin confirmarla.
      const modal = await abrirStoreLocator(page, entrega);
      await modal.escribirEnBuscador(token(testData, 'DIRECCION_DESPACHO')!);
      await expect(modal.sugerencias.first(), 'Google sugiere direcciones para la nueva dirección').toBeVisible({ timeout: 30000 });
      await modal.capturarModal(cp, 8, 'dirección nueva escrita en el buscador, sin confirmar', page);

      // Pasos 9–11: cerrar con la X y verificar que Mis Envíos no cambió.
      await modal.cerrarConX();
      await expect(entrega.destino, 'sigue la dirección activa').toContainText(token(testData, 'DIRECCION_DESPACHO_001')!);
      expect(await estado(entrega), 'misma dirección, ventana y subtotal').toEqual(antes);
      await entrega.capturarEvidencia(cp, 11, 'Mis Envíos tras cerrar con la X');
      await entrega.capturarEvidencia(cp);
    });
  });

  for (const [ff, vp, sufijo, L] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'D'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'M'],
  ] as const) {
    test.describe(`${ff} · casos pendientes con dirección de despacho`, () => {
      test.use(vp);

      for (const n of ['007', '008'] as const) {
        test(`TC-B2C189-${L}-${n} · Cambio a otra dirección activa el flujo de productos no disponibles [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C189-${L}-${n}`;
          const skuPdp = await new PDPPage(page).abrir(token(testData, 'SKU_STOCK_SOLO_TIENDA_A')!);
          const nombreSku = (await skuPdp.nombreDelProducto.innerText()).trim().toLowerCase();
          const entrega = await hastaMisEnvios(page, testData, cp, 'despacho', true);
          const antes = await estado(entrega);
          await entrega.capturarEvidencia(cp, 4, 'Mis Envíos antes del cambio');
          await aplicarDireccionNueva(page, testData, entrega, 'DIRECCION_OTRA_TIENDA');
          const agotados = await abrirFlujoNoDisponibles(page);
          await capturarEvidencia(agotados, cp, 9, 'flujo de productos no disponibles');
          if (n === '008') {
            await agotados.getByRole('button', { name: /^entendido$/i }).click();
            await expect(page).toHaveURL(/\/cart(?:\?|$)/, { timeout: 30000 });
            const carro = await irAlCarro(page);
            const nombres = (await carro.productos()).map((x) => x.toLowerCase());
            expect(nombres.some((x) => x === nombreSku), 'el SKU no disponible fue retirado del carro').toBe(false);
            await carro.capturarEvidencia(cp);
          } else {
            expect(antes.destino, 'el caso parte de la dirección configurada').toMatch(/casa|calle uno 23/i);
            await entrega.capturarEvidencia(cp);
          }
        });
      }

      for (const n of ['012', '013', '014'] as const) {
        test(`TC-B2C189-${L}-${n} · Flujo Sin horarios disponibles y sus acciones [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C189-${L}-${n}`;
          const entrega = await hastaMisEnvios(page, testData, cp, 'despacho');
          await entrega.capturarEvidencia(cp, 4, 'Mis Envíos antes del cambio');
          await aplicarDireccionNueva(page, testData, entrega, 'DIRECCION_SIN_SLA');
          const sinHorarios = page.getByText(/sin horarios disponibles/i).locator('visible=true').first();
          await expect(sinHorarios, 'pantalla Sin horarios disponibles').toBeVisible({ timeout: 45000 });
          await expect(page.getByText(/STL-041/i), 'código STL-041 legible').toBeVisible();
          await expect(page.getByRole('button', { name: /cambiar direcci[oó]n/i })).toBeVisible();
          await expect(page.getByRole('button', { name: /volver al inicio/i })).toBeVisible();
          await capturarEvidencia(page, cp, 9, 'pantalla Sin horarios disponibles');
          if (n === '013') {
            await page.getByRole('button', { name: /cambiar direcci[oó]n/i }).click();
            await expect(new MetodoEntregaModal(page).root, 'Store Locator vuelve a abrirse').toBeVisible({ timeout: 20000 });
            await new MetodoEntregaModal(page).capturarModal(cp, 10, 'Store Locator tras Cambiar dirección', page);
          } else if (n === '014') {
            await page.getByRole('button', { name: /volver al inicio/i }).click();
            await expect(page).toHaveURL(/\/$/, { timeout: 30000 });
            await new PaginaHabilitada(page).capturarEvidencia(cp, 10, 'redirigido al Home');
          }
          await capturarEvidencia(page, cp);
        });
      }

      test(`TC-B2C189-${L}-015 · Dirección de la misma tienda actualiza Mis Envíos sin validar productos [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = `TC-B2C189-${L}-015`;
        const entrega = await hastaMisEnvios(page, testData, cp, 'despacho', true);
        const antes = await estado(entrega);
        await aplicarDireccionNueva(page, testData, entrega, 'DIRECCION_MISMA_TIENDA');
        // Google normaliza la abreviatura ("Gral." → "General"): se compara número y nombre de calle.
        const nueva = token(testData, 'DIRECCION_MISMA_TIENDA')!.split(',')[0];
        const numeroNueva = nueva.match(/\d+/)![0];
        const calle = nueva.replace(/\d+/, '').trim().split(/\s+/).pop()!;
        await expect(entrega.destino, 'la tarjeta muestra la nueva dirección').toHaveText(new RegExp(`${escapar(calle)}\\s+${numeroNueva}`, 'i'), { timeout: 15000 });
        await expect(entrega.horariosSeleccionados, 'se mantiene una ventana seleccionada').toHaveCount(1, { timeout: 30000 });
        expect(await estado(entrega)).toMatchObject({ subtotal: antes.subtotal });
        await expect(page.getByRole('dialog').filter({ hasText: /se agotaron|productos no disponibles/i })).toBeHidden();
        await entrega.capturarEvidencia(cp, 9, 'Mis Envíos tras cambiar a dirección de la misma tienda');
        await entrega.capturarEvidencia(cp);
      });
    });
  }

  for (const [ff, vp, sufijo, L] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'D'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'M'],
  ] as const) {
    test.describe(`${ff} · retiro con productos no disponibles`, () => {
      test.use(vp);

      test(`TC-B2C189-${L}-018 · Cambio a otra tienda de retiro activa el flujo de productos no disponibles [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = `TC-B2C189-${L}-018`;
        const entrega = await hastaMisEnvios(page, testData, cp, 'retiro', true);
        await entrega.capturarEvidencia(cp, 4, 'Mis Envíos antes del cambio de tienda');
        const modal = await abrirStoreLocator(page, entrega);
        await modal.elegirTienda(token(testData, 'TIENDA_RETIRO_002')!);
        await confirmarCambio(page, testData);
        const agotados = await abrirFlujoNoDisponibles(page);
        await capturarEvidencia(agotados, cp, 9, 'flujo de productos no disponibles');
        await entrega.capturarEvidencia(cp);
      });
    });
  }

  // 009–011: el bloqueo de DevTools del TC se reproduce con page.route sobre {JANIS_API_ENDPOINT}
  // (/schedule y /window), activado después de confirmar la dirección y antes del OTP. En WebKit el
  // service worker de PWA Kit saltea page.route: se bloquea (knowledge checkout-datos-entrega).
  for (const [ff, vp, sufijo, L] of [
    ['Desktop 1440x900', DESKTOP, 'Desktop', 'D'],
    ['Mobile 390x844', MOBILE, 'Mobile', 'M'],
  ] as const) {
    test.describe(`${ff} · error ME-034 tras cambiar la dirección`, () => {
      test.use({ ...vp, serviceWorkers: 'block' });

      for (const n of ['009', '010', '011'] as const) {
        const que = n === '009' ? 'muestra el error ME-034' : n === '010' ? 'Reintentar vuelve a consultar las ventanas' : 'Volver al inicio redirige al Home';
        test(`TC-B2C189-${L}-${n} · Si falla el servicio de ventanas tras el cambio, ${que} [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = `TC-B2C189-${L}-${n}`;
          const entrega = await hastaMisEnvios(page, testData, cp, 'despacho');
          const bloqueadas = janis(testData);

          // Pasos 5–7: ▾ → Store Locator → {DIRECCION_OTRA_TIENDA} confirmada.
          const direccion = token(testData, 'DIRECCION_OTRA_TIENDA')!;
          const numero = direccion.match(/\d+/)![0];
          const comuna = direccion.split(',').pop()!.trim();
          const modal = await abrirStoreLocator(page, entrega);
          await modal.agregarDireccion(direccion, new RegExp(`${numero}[\\s\\S]*${escapar(comuna)}`, 'i'));
          await modal.capturarModal(cp, 7, 'dirección nueva confirmada', page);

          // Bloqueo de la request, después de confirmar la dirección (precondición del TC). En Mobile
          // "Confirmar" sigue procesando (spinner) al volver de agregarDireccion y consulta /schedule:
          // se espera a que termine (aviso "podrían agotarse" u OTP) antes de bloquear.
          await new AgotarseModal(page).root
            .or(new MetodoEntregaModal(page).modalOtp)
            .first()
            .waitFor({ state: 'visible', timeout: 45000 })
            .catch(() => {});
          let cortadas = 0;
          await page.route(bloqueadas, (r) => { cortadas++; return r.abort(); });

          // Paso 8: OTP. Paso 9: loader → pantalla de error.
          await confirmarCambio(page, testData);
          await expect(entrega.tituloError, '"Ups, algo salió mal"').toBeVisible({ timeout: 60000 });
          expect(cortadas, 'la consulta de ventanas se cortó').toBeGreaterThan(0);
          await expect(entrega.codigoError, 'código ME-034').toHaveText(/^error: me-034$/i);
          await expect(entrega.botonReintentar, 'botón Reintentar').toBeVisible();
          await expect(entrega.botonVolverAlInicio, 'botón Volver al inicio').toBeVisible();
          await entrega.capturarEvidencia(cp, 9, 'pantalla de error ME-034');

          if (n === '010') {
            // Paso 10: se quita el bloqueo. Paso 11: Reintentar.
            await page.unroute(bloqueadas);
            const consulta = page.waitForRequest((r) => bloqueadas(new URL(r.url())), { timeout: 30000 });
            await entrega.botonReintentar.click();
            await consulta;
            await expect(entrega.codigoError, 'el error desaparece').toBeHidden({ timeout: 30000 });
            await expect(entrega.horariosSeleccionados, 'una ventana seleccionada por defecto').toHaveCount(1, { timeout: 30000 });
            await expect(entrega.destino, 'Mis Envíos muestra la nueva dirección').toContainText(numero, { timeout: 15000 });
            await entrega.capturarEvidencia(cp, 11, 'Mis Envíos tras Reintentar');
          } else if (n === '011') {
            await page.unroute(bloqueadas);
            await entrega.botonVolverAlInicio.click();
            await page.waitForURL((u) => u.pathname === '/' || u.pathname === '', { timeout: 30000 });
            const home = new PaginaHabilitada(page);
            await expect(home.header.storeLocator, 'Home cargado').toBeVisible({ timeout: 30000 });
            await home.capturarEvidencia(cp, 10, 'Home tras Volver al inicio');
          }
          await capturarEvidencia(page, cp);
        });
      }
    });
  }

  test.describe('Mobile 390x844 · interacción parcial con el Store Locator', () => {
    test.use(MOBILE);

    test('TC-B2C189-M-016 · Mis Envíos mantiene su estado mientras el Store Locator completa parcialmente el flujo sin confirmar [Logueado] (Mobile)', { tag: '@otp' }, async ({ page, testData }) => {
      const cp = 'TC-B2C189-M-016';
      const entrega = await hastaMisEnvios(page, testData, cp, 'despacho');
      const antes = await estado(entrega);
      const modal = await abrirStoreLocator(page, entrega);
      const direccion = token(testData, 'DIRECCION_OTRA_TIENDA')!;
      await modal.escribirEnBuscador(direccion);
      await expect(modal.sugerencias.first(), 'Google sugiere la dirección alternativa').toBeVisible({ timeout: 30000 });
      await modal.capturarModal(cp, 8, 'dirección alternativa escrita, sin confirmar', page);
      await modal.cerrarConX();
      expect(await estado(entrega), 'Mis Envíos conserva dirección, ventana y subtotal').toEqual(antes);
      await entrega.capturarEvidencia(cp, 11, 'Mis Envíos tras cerrar el Store Locator');
      await entrega.capturarEvidencia(cp);
    });
  });
});
