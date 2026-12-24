import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { HomePage } from './pages/HomePage';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { OtpEntregaModal } from './pages/OtpEntregaModal';
import { DatosEntregaPage } from './pages/DatosEntregaPage';
import { CarroPage } from './pages/CarroPage';
import { PDPPage } from './pages/PDPPage';
import { AgotarseModal } from './pages/AgotarseModal';
import { loginConOtp } from './support/loginOtp';
import { esperarOtp, marcaOtp } from './support/otp';
import { capturarEvidencia } from './support/evidencia';

/**
 * B2C-126 — casos de usuario logueado (005–007 despacho, 009 y 011–013 retiro). Cada test inicia
 * sesión con {USER_AUTH_001} (OTP) y arma el carro con {SKU_VALID_001} y {SKU_STOCK_SOLO_TIENDA_A}.
 */

type TD = Parameters<typeof token>[0];
const t = (td: TD, k: string) => token(td, k)!;
const correo = (td: TD) => t(td, 'USER_AUTH_001').split('/')[0].trim();
const toast = (p: Page) => p.getByText(/algunos de los productos ya no est[aá]n disponibles/i).first();
const texto = async (p: Page) => (await p.locator('main').innerText()).replace(/\s+/g, ' ');
/** La página del carro no tiene footer: `CarroPage.goto` espera `contentinfo` y no sirve aquí. */
async function irAlCarro(page: Page, td: TD): Promise<void> {
  await page.goto(t(td, 'CART_URL'), { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(2500);
}
/** Despacho a {DIRECCION_DESPACHO_001}: el header muestra la calle («Calle Uno 23…») o su etiqueta guardada («Casa»). */
const ES_DESPACHO = /(?<!\d)23(?!\d)|^\s*casa\b/i;

/** Espera el modal «Algunos productos podrían agotarse»; si antes aparece «Autenticación requerida», lo resuelve. */
async function hastaAgotarse(page: Page, td: TD, desde: Date): Promise<AgotarseModal> {
  const otp = new OtpEntregaModal(page);
  const ag = new AgotarseModal(page);
  const fin = Date.now() + 90000;
  let hecho = false;
  while (Date.now() < fin) {
    if (await ag.titulo.isVisible().catch(() => false)) return ag;
    if (!hecho && (await otp.root.isVisible().catch(() => false))) {
      await otp.escribir(await esperarOtp(correo(td), desde, { digitos: 6 }));
      await otp.continuar.click({ timeout: 5000 }).catch(() => {});
      hecho = true;
      continue;
    }
    await page.waitForTimeout(500);
  }
  throw new Error('no apareció el modal «Algunos productos podrían agotarse»');
}

async function sesionConCarro(page: Page, td: TD): Promise<{ valido: string; sinStock: string }> {
  const home = new HomePage(page);
  await home.goto();
  await home.cookies.aceptarSiAparece();
  await loginConOtp(page, correo(td));
  await home.header.esperarDireccionEnStoreLocator().catch(() => '');
  const dir = await expect.poll(() => home.header.direccionDelStoreLocator(), { timeout: 30000 }).toMatch(ES_DESPACHO).then(() => 'ok', () => home.header.direccionDelStoreLocator());
  if (dir !== 'ok') throw new Error(`PRECONDICION_NO_DISPONIBLE: la dirección activa no es {DIRECCION_DESPACHO_001} («${dir}»)`);
  const n: string[] = [];
  // Precondición «subtotal sobre el mínimo» (mínimo de compra $20.000): {SKU_VALID_001} × 13 + {SKU_STOCK_SOLO_TIENDA_A} × 1.
  for (const [k, cant] of [['SKU_VALID_001', 13], ['SKU_STOCK_SOLO_TIENDA_A', 1]] as const) {
    const pdp = await new PDPPage(page).abrir(t(td, k));
    n.push((await pdp.nombreDelProducto.innerText()).trim());
    await pdp.fijarCantidad(cant);
  }
  return { valido: n[0], sinStock: n[1] };
}

async function aRetiroDesdeMisEnvios(page: Page, td: TD): Promise<void> {
  await irAlCarro(page, td);
  await new CarroPage(page).continuarConLaEntrega();
  await new DatosEntregaPage(page).botonCambiarUbicacion.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.tabRetiroEnTienda.click();
  const desde = marcaOtp();
  await modal.elegirTienda(t(td, 'TIENDA_RETIRO_001'));
  const ag = await hastaAgotarse(page, td, desde);
  await confirmarCambio(page, td, ag);
}

/** «Sí, continuar»; el sitio puede pedir «Autenticación requerida» después de confirmar. */
async function confirmarCambio(page: Page, td: TD, ag: AgotarseModal): Promise<void> {
  const desde = marcaOtp();
  await ag.botonSi.click();
  const otp = new OtpEntregaModal(page);
  if (await otp.root.waitFor({ state: 'visible', timeout: 20000 }).then(() => true, () => false)) {
    await otp.escribir(await esperarOtp(correo(td), desde, { digitos: 6 }));
    await otp.continuar.click({ timeout: 5000 }).catch(() => {});
    await otp.root.waitFor({ state: 'hidden', timeout: 45000 }).catch(() => {});
  }
}

const seAgotaron = (p: Page) => p.getByRole('dialog').filter({ hasText: /se agotaron/i }).last();
const cap = (p: Page, cp: string, n: number, et: string) => capturarEvidencia(p, cp, n, et);
const numero = (td: TD) => t(td, 'DIRECCION_OTRA_TIENDA').match(/\d+/)![0];
const patronOtra = (td: TD) => new RegExp(`(?<!\\d)${numero(td)}(?!\\d).*${t(td, 'DIRECCION_OTRA_TIENDA').split(',').pop()!.trim()}`, 'i');

/** Mis envíos → cambiar ubicación → {DIRECCION_OTRA_TIENDA} por la sugerencia de Google (pasos 1-8 de 005–007). */
async function aOtraDireccionDesdeMisEnvios(page: Page, td: TD, cp: string): Promise<void> {
  await irAlCarro(page, td);
  await cap(page, cp, 2, 'carro con {SKU_VALID_001} y {SKU_STOCK_SOLO_TIENDA_A}');
  await new CarroPage(page).continuarConLaEntrega();
  await new DatosEntregaPage(page).botonCambiarUbicacion.waitFor({ state: 'visible', timeout: 30000 });
  await cap(page, cp, 4, 'Datos de entrega (Mis envíos)');
  await new DatosEntregaPage(page).botonCambiarUbicacion.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  const desde = marcaOtp();
  await modal.agregarDireccion(t(td, 'DIRECCION_OTRA_TIENDA'), patronOtra(td));
  const ag = await hastaAgotarse(page, td, desde);
  await cap(page, cp, 7, 'modal Algunos productos podrían agotarse');
  await confirmarCambio(page, td, ag);
}

/**
 * Deja la cuenta como la pide la precondición del siguiente caso: despacho a «Casa» ({DIRECCION_DESPACHO_001})
 * y sin copias de {DIRECCION_OTRA_TIENDA} en la libreta. Elegir «Casa» puede pedir OTP y «Algunos productos podrían agotarse».
 */
async function restaurar(page: Page, td: TD): Promise<string> {
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const home = new HomePage(page);
    await home.header.esperarDireccionEnStoreLocator().catch(() => '');
    let accion = 'despacho a Casa ya activo';
    if (!ES_DESPACHO.test(await home.header.direccionDelStoreLocator().catch(() => ''))) {
      await home.header.storeLocator.click();
      const modal = await new MetodoEntregaModal(page).esperarAbierto();
      await modal.tabDespachoDomicilio.click().catch(() => {});
      await modal.tarjetaGuardada('Casa').waitFor({ state: 'visible', timeout: 30000 });
      const desde = marcaOtp();
      await modal.elegirGuardada('Casa');
      // Con el carro armado aparece «Algunos productos podrían agotarse» (y quizá el OTP): los mismos
      // pasos que usan los casos, que sí lo resuelven.
      const ag = await hastaAgotarse(page, td, desde).catch(() => null);
      if (ag) await confirmarCambio(page, td, ag);
      await page.waitForTimeout(4000);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await home.header.esperarDireccionEnStoreLocator().catch(() => '');
      const ahora = await home.header.direccionDelStoreLocator().catch(() => '');
      accion = `reseleccionada «Casa»: header «${ahora}»`;
      if (!ES_DESPACHO.test(ahora)) return `no se pudo restaurar: el header quedó en «${ahora}»`;
    }
    let borradas = 0;
    for (let i = 0; i < 10; i++) {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      const h = new HomePage(page);
      await h.header.esperarDireccionEnStoreLocator().catch(() => '');
      await h.header.storeLocator.click();
      const m = await new MetodoEntregaModal(page).esperarAbierto();
      await page.waitForTimeout(2500);
      const copia = (await m.direccionesGuardadas()).find((g) => g.direccion.includes(numero(td)));
      if (!copia) break;
      await m.pedirEliminar(copia.etiqueta);
      await m.botonAceptarEliminar.click();
      await page.waitForTimeout(3000);
      borradas++;
    }
    return `${accion}; copias de {DIRECCION_OTRA_TIENDA} eliminadas: ${borradas}`;
  } catch (e) {
    return `no se pudo restaurar: ${(e as Error).message.slice(0, 160)}`;
  }
}

test.describe.configure({ timeout: 360000 });
test.describe('B2C-126 — Logueado: cambio a retiro en tienda', () => {
  for (const [tipo, vp, ff] of [['D', DESKTOP, 'Desktop'], ['M', MOBILE, 'Mobile']] as const) {
    test.describe(ff, () => {
      test.use(vp);
      const id = (n: string) => `TC-B2C126-${tipo}-${n}`;

      test(`${id('009')} · Logueado cambia a retiro desde el Home con productos no disponibles (${ff})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('009');
        const n = await sesionConCarro(page, testData);
        try {
          const home = new HomePage(page);
          await home.goto();
          await cap(page, cp, 2, 'Home con despacho a {DIRECCION_DESPACHO_001} y el carro armado');
          await home.header.storeLocator.click();
          const modal = await new MetodoEntregaModal(page).esperarAbierto();
          await modal.tabRetiroEnTienda.click();
          const desde = marcaOtp();
          await modal.elegirTienda(t(testData, 'TIENDA_RETIRO_001'));
          const ag = await hastaAgotarse(page, testData, desde);
          await cap(page, cp, 10, 'modal Algunos productos podrían agotarse');
          await confirmarCambio(page, testData, ag);
          await expect(toast(page), 'toast de alerta «Algunos de los productos ya no están disponibles»').toBeVisible({ timeout: 30000 });
          const enHome = new URL(page.url()).pathname === '/';
          const header = await home.header.direccionDelStoreLocator().catch(() => '');
          await cap(page, cp, 12, 'Home con el toast de alerta y Revisar');
          await page.getByRole('button', { name: /^revisar$/i }).first().click();
          await page.waitForTimeout(3000);
          const c = await texto(page);
          await cap(page, cp, 13, 'carro abierto desde Revisar');
          test.info().annotations.push({ type: 'Tras el cambio', description: `${enHome ? 'Home' : 'otra página'} · header «${header}»` });
          expect(enHome, 'redirige al Home').toBe(true);
          expect(header, 'retiro en {TIENDA_RETIRO_001} seteado').toMatch(/las condes/i);
          expect(c, 'el carro conserva {SKU_VALID_001}').toContain(n.valido.slice(0, 25));
          expect(c, 'el carro no incluye {SKU_STOCK_SOLO_TIENDA_A}').not.toContain(n.sinStock.slice(0, 25));
        } finally {
          test.info().annotations.push({ type: 'Restauración', description: await restaurar(page, testData) });
        }
      });

      // 005–007 (despacho a {DIRECCION_OTRA_TIENDA}) y 011–013 (retiro en {TIENDA_RETIRO_001}) desde Mis envíos.
      for (const [num, destino, nombre, cerrar] of [
        ['005', 'despacho', 'Mis envíos muestra el modal Se agotaron al cambiar de dirección', null],
        ['006', 'despacho', 'Entendido en Se agotaron lleva al carro actualizado (dirección)', 'entendido'],
        ['007', 'despacho', 'la X de Se agotaron lleva al carro actualizado (dirección)', 'x'],
        ['011', 'retiro', 'Mis envíos muestra el modal Se agotaron con los productos eliminados', null],
        ['012', 'retiro', 'Entendido en Se agotaron lleva al carro actualizado', 'entendido'],
        ['013', 'retiro', 'la X de Se agotaron lleva al carro actualizado', 'x'],
      ] as const) {
        test(`${id(num)} · Logueado desde ${nombre} (${ff})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = id(num);
          const n = await sesionConCarro(page, testData);
          try {
            if (destino === 'despacho') await aOtraDireccionDesdeMisEnvios(page, testData, cp);
            else await aRetiroDesdeMisEnvios(page, testData);
            const m = seAgotaron(page);
            await expect(m, 'modal «Se agotaron»').toBeVisible({ timeout: 30000 });
            const lista = (await m.innerText()).replace(/\s+/g, ' ');
            const conX = await m.getByRole('button', { name: /cerrar|close/i }).first().isVisible().catch(() => false);
            const imagenes = await m.locator('img').count();
            await cap(page, cp, destino === 'despacho' ? 9 : 10, 'modal Se agotaron');
            test.info().annotations.push({ type: 'Modal «Se agotaron»', description: `${lista.slice(0, 220)} · X: ${conX} · imágenes: ${imagenes}` });
            expect(lista, 'título «Se agotaron»').toMatch(/se agotaron/i);
            expect(lista, 'lista con {SKU_STOCK_SOLO_TIENDA_A}').toContain(n.sinStock.slice(0, 25));
            expect(lista, 'la lista no incluye {SKU_VALID_001}').not.toContain(n.valido.slice(0, 25));
            if (!cerrar) {
              expect(conX, 'botón X').toBe(true);
              expect(imagenes, 'la fila muestra la imagen del producto').toBeGreaterThan(0);
              await expect(m.getByRole('button', { name: /^entendido$/i }), 'botón «Entendido»').toBeVisible();
              if (destino === 'retiro') expect(page.url(), 'sigue en el contexto de Mis envíos').not.toMatch(/\/$|\/cart(\?|$)/);
              return;
            }
            await (cerrar === 'entendido'
              ? m.getByRole('button', { name: /^entendido$/i })
              : m.getByRole('button', { name: /cerrar|close/i }).first()
            ).click();
            await expect(m, 'el modal se cierra').toBeHidden({ timeout: 15000 });
            await page.waitForTimeout(3000);
            const enCarro = /\/cart/.test(page.url());
            const c = await texto(page);
            await cap(page, cp, destino === 'despacho' ? 10 : 11, `tras ${cerrar === 'x' ? 'la X' : 'Entendido'}`);
            test.info().annotations.push({ type: 'Tras cerrar', description: page.url().replace(/^https:\/\/[^/]+/, '') });
            expect(enCarro, 'llega al carro').toBe(true);
            expect(c, 'el carro conserva {SKU_VALID_001}').toContain(n.valido.slice(0, 25));
            expect(c, 'el carro no incluye {SKU_STOCK_SOLO_TIENDA_A}').not.toContain(n.sinStock.slice(0, 25));
          } finally {
            test.info().annotations.push({ type: 'Restauración', description: await restaurar(page, testData) });
          }
        });
      }
    });
  }
});
