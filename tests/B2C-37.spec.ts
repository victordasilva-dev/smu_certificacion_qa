import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect, token } from './support/fixtures';
import { DESKTOP, MOBILE } from './support/viewports';
import { LoadedTestData } from './support/testData';
import { esperarOtp, marcaOtp } from './support/otp';
import { rutaEvidencia } from './support/rutasEvidencia';
import { exigir, exigirVisible } from './support/precondicion';
import { CarroSecciones } from './pages/CarroSecciones';
import { ModalSimilares } from './pages/ModalSimilares';
import { PaginaHabilitada } from './pages/PaginaHabilitada';
import { LoginModal } from './pages/LoginModal';
import { PDPPage } from './pages/PDPPage';
import { CarroPage } from './pages/CarroPage';
import { CarroOpciones } from './pages/CarroOpciones';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { AgotarseModal } from './pages/AgotarseModal';
import { HomeSkeletonCarga } from './pages/HomeSkeletonCarga';

/**
 * B2C-37 — Página del carro: layout, totales, vaciar, mínimo de compra, membresía y carga.
 *
 * Los de ítems no disponibles (D-006, 007, 009–012, 015–018; M-007, 008, 010–013, 016–018) solo
 * comprueban su precondición: mientras {SKU_NO_DISPONIBLE} figure «Pronto disponible» con el
 * despacho activo no hay cómo dejarlo en el carro antes de pasar a {TIENDA_SIN_STOCK}.
 */

const SESIONES: Record<string, string> = {
  COMPRADOR_USER: '.qa/auth/b37-user.json',
  COMPRADOR_SIN_MEMBRESIA_USER: '.qa/auth/b37-user.json',
  COMPRADOR_MEMBRESIA_EXPIRADA_USER: '.qa/auth/b37-expirada.json',
};

function declarado(testData: LoadedTestData, nombre: string): string {
  const valor = token(testData, nombre);
  if (!valor) throw new Error(`Falta {${nombre}} en el Excel de data: el TC lo declara en su Test data`);
  return valor;
}

/** Candado atómico por cuenta: otros co-workers piden OTP con la misma casilla (mkdir es atómico). */
async function conCandado<T>(correo: string, fn: () => Promise<T>): Promise<T> {
  const dir = path.resolve('.qa/otp', `lock-${correo.replace(/[^\w.-]+/g, '_')}`);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const limite = Date.now() + 15 * 60_000;
  for (;;) {
    try { fs.mkdirSync(dir); break; } catch { if (Date.now() > limite) throw new Error('OTP_CANDADO_NO_OBTENIDO'); await new Promise((r) => setTimeout(r, 20_000)); }
  }
  try { return await fn(); } finally { try { fs.rmdirSync(dir); } catch { /* ya liberado */ } }
}

/** Inicia sesión con la cuenta del token, reutilizando su storageState; si no sirve, por OTP. */
async function iniciarSesion(page: Page, testData: LoadedTestData, cuenta = 'COMPRADOR_USER'): Promise<void> {
  const correo = declarado(testData, cuenta).split('/')[0].trim();
  const sesion = path.resolve(SESIONES[cuenta]);
  if (fs.existsSync(sesion)) {
    const estado = JSON.parse(fs.readFileSync(sesion, 'utf-8'));
    await page.context().addCookies(estado.cookies ?? []);
    const origen = (estado.origins ?? [])[0];
    if (origen?.localStorage?.length) {
      await page.addInitScript((items: { name: string; value: string }[]) => {
        if (sessionStorage.getItem('__b37_ls')) return;
        for (const { name, value } of items) localStorage.setItem(name, value);
        sessionStorage.setItem('__b37_ls', '1');
      }, origen.localStorage);
    }
  }
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  const login = new LoginModal(page);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  if (await login.disparador.isVisible().catch(() => false)) {
    test.info().setTimeout(test.info().timeout + 15 * 60_000);
    await conCandado(correo, async () => {
      const desde = marcaOtp();
      await login.pedirCodigo(correo);
      await login.ingresarCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
    });
  }
  await login.descartarPasskey();
  fs.mkdirSync(path.dirname(sesion), { recursive: true });
  await page.context().storageState({ path: sesion });
}

/** Deja el carro exactamente con estos productos: lo vacía y agrega cada uno con su cantidad. */
async function dejarCarro(page: Page, testData: LoadedTestData, items: [string, number][]): Promise<CarroPage> {
  const carro = await new CarroPage(page).goto();
  await new CarroOpciones(page).cerrarToastSiEsta();
  await carro.vaciar();
  for (const [sku, n] of items) {
    const pdp = await new PDPPage(page).abrir(declarado(testData, sku));
    await pdp.fijarCantidad(n);
  }
  const c = await new CarroPage(page).goto();
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2000);
  return c;
}

async function nombreDe(page: Page, testData: LoadedTestData, sku: string): Promise<string> {
  const pdp = await new PDPPage(page).abrir(declarado(testData, sku));
  return (await pdp.nombreDelProducto.innerText()).trim();
}

/** Nombre de producto por token, una sola visita a la PDP por SKU y worker. */
const nombresPorSku = new Map<string, string>();
async function nombreCacheado(page: Page, testData: LoadedTestData, tk: string, sku = declarado(testData, tk)): Promise<string> {
  if (!nombresPorSku.has(sku)) {
    const pdp = await new PDPPage(page).abrir(sku);
    nombresPorSku.set(sku, (await pdp.nombreDelProducto.innerText()).trim());
  }
  return nombresPorSku.get(sku)!;
}

/**
 * Abre /cart y cierra el drawer «Están de vuelta», que el carro abre al cargar después de un cambio en el
 * carro aunque el ítem siga sin stock (2026-12-10) y que, por ser modal, oculta el footer que `goto` espera.
 */
async function abrirCarroNoDisponible(page: Page, sec: CarroSecciones): Promise<CarroPage> {
  const c = new CarroPage(page);
  await c.goto().catch(async () => {
    if (!(await sec.cerrarEstanDeVueltaSiEsta())) throw new Error('el carro no terminó de cargar');
    await c.waitUntilReady();
  });
  if (await sec.cerrarEstanDeVueltaSiEsta()) test.info().annotations.push({ type: 'drawer «Están de vuelta»', description: 'apareció al cargar el carro y se cerró con «Entendido»' });
  await new CarroOpciones(page).cerrarToastSiEsta();
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  return c;
}

/**
 * Carro de los casos de no disponibles: {SKU_NO_DISPONIBLE} en «Productos no disponibles» (preparado fuera
 * del spec, ver el bloque de esos casos) y como disponibles exactamente los SKU de los tokens que declara la
 * fila. Quita y agrega solo disponibles; el no disponible no se toca porque sin stock no se puede re-agregar.
 */
async function prepararNoDisponible(page: Page, testData: LoadedTestData, tokens: string[]): Promise<{ carro: CarroPage; sec: CarroSecciones; nombreND: string }> {
  await iniciarSesion(page, testData);
  const nombreND = await nombreCacheado(page, testData, 'SKU_NO_DISPONIBLE');
  const skus = tokens.flatMap((tk) => declarado(testData, tk).split(',').map((s) => s.trim()).filter(Boolean));
  const deseados: string[] = [];
  for (const sku of skus) deseados.push(await nombreCacheado(page, testData, tokens[0], sku));
  const sec = new CarroSecciones(page);
  const abrir = () => abrirCarroNoDisponible(page, sec);
  let carro = await abrir();
  await exigirVisible(sec.eliminar(nombreND), `{SKU_NO_DISPONIBLE} («${nombreND}») no está en «Productos no disponibles»: dejarlo en el carro con stock en {TIENDA_SIN_STOCK} y bajar su stock a 0`, 30000);
  const disp = sec.seccionDisponibles;
  const enCarro = async () => {
    const labels = await disp.getByRole('button', { name: /^eliminar .+/i }).evaluateAll((bs) => bs.map((b) => (b.getAttribute('aria-label') ?? '').replace(/^eliminar\s+/i, '').trim()));
    return [...new Set(labels.filter(Boolean))];
  };
  // Colapsada, la sección solo trae miniaturas: se expande para leer y quitar ítems, y al final se recarga
  // para que el caso parta del estado inicial de los acordeones.
  // Sin disponibles el carro no muestra «Mis productos» (2026-12-10, tras una corrida interrumpida).
  const hayDisponibles = await sec.encabezadoDisponibles.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
  if (hayDisponibles && (await sec.encabezadoDisponibles.getAttribute('aria-expanded', { timeout: 5000 })) !== 'true') {
    const toggle = sec.mostrar(disp);
    if (await toggle.isVisible().catch(() => false)) await toggle.click(); else await sec.encabezadoDisponibles.click();
    await expect(sec.encabezadoDisponibles).toHaveAttribute('aria-expanded', 'true', { timeout: 10000 });
  }
  const actuales = hayDisponibles ? await enCarro() : [];
  const igual = actuales.length === deseados.length && deseados.every((n) => actuales.includes(n));
  if (igual) carro = await abrir();
  else {
    for (const nombre of actuales.filter((n) => !deseados.includes(n))) {
      const b = disp.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }).first();
      await b.dispatchEvent('click');
      const confirmar = page.getByRole('alertdialog').getByRole('button', { name: /^s[íi], eliminar$/i });
      if (await confirmar.waitFor({ state: 'visible', timeout: 2000 }).then(() => true, () => false)) await confirmar.click();
      await expect(disp.getByRole('button', { name: `Eliminar ${nombre}`, exact: true })).toHaveCount(0, { timeout: 20000 });
    }
    for (const [i, sku] of skus.entries()) {
      if (actuales.includes(deseados[i])) continue;
      const pdp = await new PDPPage(page).abrir(sku);
      const agotado = await page.locator('[data-testid="unimarc-product-core"]').getByText(/^pronto disponible$/i).locator('visible=true').first().waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false);
      exigir(!agotado, `${sku} («${deseados[i]}», de ${tokens.join('/')}) figura «Pronto disponible» en {TIENDA_SIN_STOCK}: no se puede dejar como disponible en el carro`);
      await pdp.fijarCantidad(1);
    }
    carro = await abrir();
  }
  await sec.encabezadoNoDisponibles.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(1500);
  test.info().annotations.push({ type: 'carro preparado', description: `disponibles: ${deseados.join(' · ')} | no disponible: ${nombreND}` });
  return { carro, sec, nombreND };
}

function pesos(texto: string): number {
  return Number(texto.replace(/[^\d]/g, ''));
}

/** "Algunos productos podrían agotarse" → "Sí, continuar" (si aparece) y el OTP de "Autenticación requerida". */
async function confirmarConOtp(page: Page, testData: LoadedTestData): Promise<void> {
  const correo = declarado(testData, 'COMPRADOR_USER');
  const agotarse = new AgotarseModal(page);
  const desde = marcaOtp();
  if (await agotarse.root.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) await agotarse.botonSi.click();
  const modal = new MetodoEntregaModal(page);
  if (await modal.modalOtp.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
    await new LoginModal(page).escribirCodigo(await esperarOtp(correo, desde, { digitos: 6 }));
    await modal.modalOtp.waitFor({ state: 'hidden', timeout: 30000 });
  }
}

/** Deja activo el despacho a {DIRECCION_DESPACHO_001} si el header muestra otra cosa. */
async function volverADespacho(page: Page, testData: LoadedTestData): Promise<void> {
  const calle = (token(testData, 'DIRECCION_DESPACHO_001') ?? 'Calle Uno 23').split(',')[0];
  const home = await new PaginaHabilitada(page).goto();
  await home.header.storeLocator.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(3000);
  if (((await home.header.storeLocator.innerText()) ?? '').includes(calle)) return;
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.tabDespachoDomicilio.click();
  await modal.root.getByRole('button').filter({ hasText: calle }).first().click();
  await confirmarConOtp(page, testData);
  await page.waitForTimeout(3000);
}

/** Invitado: fija la dirección del token como despacho y agrega {SKU_VALID_001} (como B2C-122). */
async function carroInvitado(page: Page, testData: LoadedTestData, tokenDireccion: string): Promise<CarroPage> {
  const direccion = declarado(testData, tokenDireccion);
  const n = direccion.match(/\d{2,}/)?.[0];
  if (!n) throw new Error(`La dirección '${direccion}' no trae número para elegir la sugerencia`);
  const home = await new PaginaHabilitada(page).goto();
  await home.cookies.aceptarSiAparece();
  await home.header.storeLocator.click();
  const modal = await new MetodoEntregaModal(page).esperarAbierto();
  await modal.fijarDireccionComoInvitado(direccion, new RegExp(`(?<!\\d)${n}(?!\\d)`));
  const pdp = await new PDPPage(page).abrir(declarado(testData, 'SKU_VALID_001'));
  await pdp.agregarVisible.click();
  await expect(pdp.header.miniCarrito, 'el carro contiene el SKU').toHaveAttribute('aria-label', /\b1\b/, { timeout: 15000 });
  const carro = await new CarroPage(page).goto();
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2000);
  return carro;
}

/**
 * Bloquea la request del carro: {CART_API_ENDPOINT} lleva el id de un cliente fijo, y cada cuenta
 * pide la suya, así que se bloquea esa misma ruta para cualquier id de cliente.
 */
async function bloquearCarro(page: Page, testData: LoadedTestData): Promise<() => Promise<void>> {
  const base = declarado(testData, 'CART_API_ENDPOINT').replace(/^\*:\/\//, '').split('/customers/')[0];
  const coincide = (u: URL) => `${u.host}${u.pathname}`.startsWith(base + '/customers/') && /\/baskets$/.test(u.pathname);
  const bloqueo = (r: import('@playwright/test').Route) => r.abort();
  await page.route(coincide, bloqueo);
  return () => page.unroute(coincide, bloqueo);
}

/** El monto que sigue a una etiqueta de la tarjeta de totales ("Subtotal con Unipay" → $X). */
async function montoTras(etiqueta: import('@playwright/test').Locator): Promise<number> {
  return pesos(await etiqueta.locator('xpath=following-sibling::*[1]').innerText());
}

test.describe('B2C-37 — Página del carro', () => {
  for (const [ff, vp, L, sufijo] of [
    ['Desktop 1440x900', DESKTOP, 'D', 'Desktop'],
    ['Mobile 390x844', MOBILE, 'M', 'Mobile'],
  ] as const) {
    test.describe(ff, () => {
      test.use(vp);
      test.describe.configure({ timeout: 360000 });
      const movil = L === 'M';
      /** El CP-ID de este form-factor: la numeración Mobile no siempre coincide con la Desktop. */
      const id = (d: string, m = d) => `TC-B2C37-${L}-${movil ? m : d}`;

      test(`${id('001')} · El carrito muestra el layout con ítems disponibles sin Unipay [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('001');
        await iniciarSesion(page, testData);
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        const op = new CarroOpciones(page);
        await carro.capturarEvidencia(cp, 2, 'carrito con un ítem disponible');
        await expect.soft(carro.titulo, 'header simplificado con «Mi Carro»').toBeVisible();
        await expect.soft(page.getByRole('button', { name: /^volver$/i }), 'flecha «<» de volver').toBeVisible();
        await expect.soft(op.acordeonDisponibles, 'acordeón de disponibles expandido').toHaveAttribute('aria-expanded', 'true');
        await expect.soft(op.lineaSubtotal, 'tarjeta de totales con «Subtotal»').toBeVisible();
        await expect.soft(op.lineaSubtotalUnipay, 'sin «Subtotal con Unipay»').toHaveCount(0);
        await expect.soft(op.cta, 'CTA de la tarjeta de totales').toBeVisible();
        await expect.soft(carro.footer.root, 'footer simplificado').toBeVisible();
        if (movil) {
          await expect.soft(op.masOpciones, 'ícono de menú ⋯').toBeVisible();
        } else {
          await expect.soft(page.getByRole('button', { name: /^guardar como lista$/i }), '«Guardar como lista»').toBeVisible();
          await expect.soft(page.getByRole('button', { name: /^vaciar carro$/i }), '«Vaciar carro»').toBeVisible();
        }
        await carro.capturarEvidencia(cp);
      });

      if (movil) {
        test(`TC-B2C37-M-003 · El menú ⋯ muestra «Guardar como lista» y «Vaciar carro» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = 'TC-B2C37-M-003';
          await iniciarSesion(page, testData);
          const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
          const op = new CarroOpciones(page);
          await op.abrirMenu();
          await carro.capturarEvidencia(cp, 4, 'menú ⋯ abierto');
          await expect(op.menuItem(/^guardar como lista$/i), '«Guardar como lista»').toBeVisible();
          await expect(op.menuItem(/^vaciar carro$/i), '«Vaciar carro»').toBeVisible();
          for (const n of [/^guardar como lista$/i, /^vaciar carro$/i]) {
            expect.soft(await op.menuItem(n).locator('svg, img').count(), `ícono junto a ${n}`).toBeGreaterThan(0);
          }
          await carro.capturarEvidencia(cp);
        });
      }

      test(`${id('004', '006')} · «Guardar como lista» inicia el flujo de guardado de lista [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('004', '006');
        await iniciarSesion(page, testData);
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        const op = new CarroOpciones(page);
        if (movil) {
          await op.abrirMenu();
          await op.menuItem(/^guardar como lista$/i).click();
        } else {
          await op.guardarComoLista.click();
        }
        await expect(op.dialogoGuardarLista, 'se abre el flujo «Agregar como lista» (B2C-54)').toBeVisible({ timeout: 20000 });
        await carro.capturarEvidencia(cp, undefined, undefined, { elemento: op.dialogoGuardarLista });
      });

      test(`${id('005')} · «Continuar con la entrega» avanza al paso Datos de entrega [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('005');
        await iniciarSesion(page, testData);
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', Number(declarado(testData, 'UNIDADES_SOBRE_MINIMO'))]]);
        await expect(carro.botonContinuarEntrega, 'CTA habilitado sobre el mínimo').toBeEnabled({ timeout: 30000 });
        await carro.capturarEvidencia(cp, 2, 'carro sobre el mínimo');
        await carro.continuarConLaEntrega();
        await expect(page, 'queda en Datos de entrega').toHaveURL(/\/checkout\/entrega/, { timeout: 30000 });
        await expect(page.getByRole('heading', { name: /datos de entrega/i })).toBeVisible({ timeout: 30000 });
        await carro.capturarEvidencia(cp);
      });

      test(`${id('013', '014')} · Cada ítem disponible muestra imagen, nombre, precios, cantidad y controles [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('013', '014');
        await iniciarSesion(page, testData);
        const nombre = await nombreDe(page, testData, 'SKU_VALID_001');
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 2]]);
        const item = page.locator('main').last().locator('div').filter({ has: page.getByRole('button', { name: `Sumar ${nombre}` }) }).filter({ has: page.locator('img') }).last();
        await carro.capturarEvidencia(cp, 2, 'ítem disponible', { elemento: item });
        await expect.soft(item.locator('img').first(), 'imagen').toBeVisible();
        await expect.soft(item.getByText(new RegExp(nombre.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).first(), 'nombre').toBeVisible();
        await expect.soft(item.getByText(/\$[\d.]+ c\/u/).first(), 'precio unitario').toBeVisible();
        await expect.soft(item.getByText(/^\d+ un\.$/).first(), 'cantidad actual').toBeVisible();
        await expect.soft(page.getByRole('button', { name: `Sumar ${nombre}` }), 'control +').toBeVisible();
        await expect.soft(page.getByRole('button', { name: `Restar ${nombre}` }), 'control −').toBeVisible();
        await expect.soft(page.getByRole('button', { name: `Eliminar ${nombre}` }).first(), 'acción de eliminar').toBeVisible();
        await carro.capturarEvidencia(cp);
      });

      test(`${id('014', '015')} · Los ítems disponibles se ordenan del agregado más reciente al más antiguo [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('014', '015');
        await iniciarSesion(page, testData);
        const esperado = [
          await nombreDe(page, testData, 'SKU_VALID_001'),
          await nombreDe(page, testData, 'SKU_PESABLE'),
          await nombreDe(page, testData, 'SKU_UNITARIO'),
        ];
        const carro = await dejarCarro(page, testData, [['SKU_UNITARIO', 1], ['SKU_PESABLE', 1], ['SKU_VALID_001', 1]]);
        const orden = await new CarroOpciones(page).nombresEnOrden();
        test.info().annotations.push({ type: 'orden', description: JSON.stringify(orden) });
        await carro.capturarEvidencia(cp, 6, 'orden de los ítems');
        expect(orden, 'del más reciente al más antiguo').toEqual(esperado);
      });

      // D-019 se lleva a mano (planilla); aqui solo corre M-019.
      if (movil) test(`${id('019')} · «Vaciar carro» abre el modal de confirmación con su contenido [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('019');
        await iniciarSesion(page, testData);
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1], ['SKU_UNITARIO', 1]]);
        const op = new CarroOpciones(page);
        await op.abrirVaciar(movil);
        await carro.capturarEvidencia(cp, 4, 'modal «Vaciar el carro»', { elemento: op.modalVaciar });
        await expect.soft(op.modalVaciar.locator('img, svg').first(), 'imagen').toBeVisible();
        await expect.soft(op.modalVaciar.getByText(/^vaciar el carro$/i), 'título').toBeVisible();
        await expect.soft(op.modalVaciar.getByText('¿Deseas eliminar todos los productos de tu carro?'), 'subtítulo').toBeVisible();
        await expect.soft(op.botonSiEliminar, '«Sí, eliminar»').toBeVisible();
        await expect.soft(op.botonNoGracias, '«No, gracias»').toBeVisible();
        await expect.soft(op.botonCerrarModal, 'ícono X').toBeVisible();
        const x = await op.botonCerrarModal.boundingBox();
        const m = await op.modalVaciar.boundingBox();
        if (x && m) {
          test.info().annotations.push({ type: 'posición de la X', description: JSON.stringify({ x: x.x - m.x, ancho: m.width }) });
          expect.soft(x.x - m.x, 'la X está en la esquina superior izquierda').toBeLessThan(m.width / 2);
        }
        await op.botonNoGracias.click();
      });

      test(`${id('020')} · El modal muestra el estado de carga al confirmar el vaciado [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('020');
        await iniciarSesion(page, testData);
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1], ['SKU_UNITARIO', 1]]);
        const op = new CarroOpciones(page);
        await op.abrirVaciar(movil);
        // Red lenta solo para el vaciado: cada DELETE de ítem del basket se demora 4 s. Reemplaza el
        // throttling por CDP, que solo existe en Chromium (Mobile corre en WebKit) y que además colgaba
        // las capturas de la página entera.
        // Cualquier escritura (no GET) contra el proxy de la API: el vaciado ya no va solo por DELETE de
        // ítems (2026-12-10 el carro se vació sin pasar por esa ruta).
        const escrituras: string[] = [];
        await page.route((u) => u.pathname.includes('/mobify/proxy/api/'), async (r) => {
          if (r.request().method() !== 'GET') {
            escrituras.push(`${r.request().method()} ${new URL(r.request().url()).pathname}`);
            await new Promise((res) => setTimeout(res, 4000));
          }
          await r.continue().catch(() => {});
        });
        await op.botonSiEliminar.click();
        // Se muestrea el modal cada 100 ms durante 4 s: una sola lectura a los 300 ms no distingue «el botón se
        // reemplazó por el indicador» de «el modal ya se cerró». En WebKit el vaciado no pasa por page.route
        // (service worker), así que ahí se observa con la latencia real del ambiente.
        const muestras = await page.evaluate(async () => {
          const out: { t: number; modal: boolean; carga: boolean; si: boolean; noDeshab: boolean | null }[] = [];
          const t0 = performance.now();
          while (performance.now() - t0 < 4000) {
            const d = [...document.querySelectorAll('[role="alertdialog"]')].find((e) => /vaciar el carro/i.test(e.textContent ?? '')) as HTMLElement | undefined;
            const vis = !!d && d.getClientRects().length > 0;
            const botones = d ? [...d.querySelectorAll('button')] : [];
            const no = botones.find((b) => /^no, gracias$/i.test((b.textContent ?? '').trim()));
            out.push({
              t: Math.round(performance.now() - t0),
              modal: vis,
              carga: !!d && (!!d.querySelector('.chakra-spinner, [class*="spinner" i], [role="progressbar"], [aria-busy="true"], [data-loading]')),
              si: botones.some((b) => /^s[íi], eliminar$/i.test((b.textContent ?? '').trim())),
              noDeshab: no ? (no as HTMLButtonElement).disabled || no.getAttribute('aria-disabled') === 'true' : null,
            });
            await new Promise((r) => setTimeout(r, 100));
          }
          return out;
        });
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        const conModal = muestras.filter((m) => m.modal);
        const enCarga = conModal.some((m) => m.carga || !m.si);
        const noDeshabilitado = conModal.some((m) => m.noDeshab === true);
        test.info().annotations.push({ type: 'estado de carga', description: JSON.stringify({ escrituras, enCarga, noDeshabilitado, modalVisibleMs: conModal.at(-1)?.t ?? 0, muestras: muestras.filter((_, i) => i % 3 === 0) }) });
        await page.screenshot({ path: rutaEvidencia(cp, 6, 'tras confirmar el vaciado'), timeout: 15000 }).catch(() => {});
        expect.soft(enCarga, '«Sí, eliminar» se muestra como indicador de carga mientras el modal sigue abierto').toBe(true);
        expect.soft(noDeshabilitado, '«No, gracias» queda deshabilitado mientras procesa').toBe(true);
        await op.tituloVacio.waitFor({ state: 'visible', timeout: 60000 }).catch(() => {});
      });

      test(`${id('021')} · «Sí, eliminar» vacía el carro y muestra el estado de carro vacío [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('021');
        await iniciarSesion(page, testData);
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1], ['SKU_UNITARIO', 1]]);
        const op = new CarroOpciones(page);
        await op.abrirVaciar(movil);
        await op.botonSiEliminar.click();
        await expect(op.tituloVacio, '«¡Tu carro está vacío!»').toBeVisible({ timeout: 30000 });
        await expect(op.subtituloVacio, 'subtítulo').toHaveText('Descubre todas las ofertas que tenemos para ti y llena tu despensa.');
        await expect(op.irAComprar, '«Ir a comprar»').toBeVisible();
        await carro.capturarEvidencia(cp);
      });

      for (const [d, cierre] of [['022', 'No, gracias'], ['023', 'X']] as const) {
        test(`${id(d)} · ${cierre === 'X' ? 'La «X»' : '«No, gracias»'} cierra el modal sin cambios en el carro [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = id(d);
          await iniciarSesion(page, testData);
          const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1], ['SKU_UNITARIO', 1]]);
          const op = new CarroOpciones(page);
          const antes = await op.nombresEnOrden();
          await op.abrirVaciar(movil);
          await (cierre === 'X' ? op.botonCerrarModal : op.botonNoGracias).click();
          await expect(op.modalVaciar, 'el modal se cierra').toBeHidden({ timeout: 15000 });
          expect(await op.nombresEnOrden(), 'el carro conserva sus productos').toEqual(antes);
          await carro.capturarEvidencia(cp);
        });
      }

      test(`${id('027')} · El carrito sin ítems muestra el estado vacío con «Ir a Comprar» [Guest] (${sufijo})`, async ({ page }) => {
        const cp = id('027');
        const carro = await new CarroPage(page).goto();
        const op = new CarroOpciones(page);
        await expect(op.tituloVacio, 'estado de carro vacío').toBeVisible({ timeout: 30000 });
        await expect(op.subtituloVacio, 'mensaje que invita a agregar productos').toBeVisible();
        await expect(op.irAComprar, 'CTA «Ir a Comprar»').toBeVisible();
        await carro.capturarEvidencia(cp);
      });

      test(`${id('028')} · «Ir a Comprar» del carro vacío redirige al Home [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('028');
        await new CarroPage(page).goto();
        const op = new CarroOpciones(page);
        await op.irAComprar.click({ timeout: 30000 });
        const base = declarado(testData, 'BASE_URL').replace(/\/$/, '');
        await expect(page, 'queda en el Home').toHaveURL(new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?(\\?.*)?$`), { timeout: 30000 });
        await new PaginaHabilitada(page).capturarEvidencia(cp);
      });

      test(`${id('034')} · Bajo el mínimo se muestra el faltante y el CTA queda deshabilitado [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('034');
        const minimo = Number(declarado(testData, 'MONTO_MINIMO_COMPRA'));
        await iniciarSesion(page, testData);
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        const op = new CarroOpciones(page);
        await expect(op.toastMinimo, 'toast «¡Solo te faltan $X para ir a pagar!»').toBeVisible({ timeout: 20000 });
        const subtotal = pesos(await carro.subtotal.innerText());
        await carro.capturarEvidencia(cp, 2, 'toast de monto mínimo y CTA');
        expect(await op.faltante(), `faltante = ${minimo} − ${subtotal}`).toBe(minimo - subtotal);
        await expect(op.cta, 'CTA deshabilitado').toBeDisabled();
        await expect(op.cta, 'label «Mínimo de compra $Y»').toHaveText(new RegExp(`m[íi]nimo de compra \\$${minimo.toLocaleString('es-CL').replace('.', '\\.')}`, 'i'));
      });

      test(`${id('035')} · El faltante del toast se actualiza al cambiar la cantidad [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('035');
        const minimo = Number(declarado(testData, 'MONTO_MINIMO_COMPRA'));
        await iniciarSesion(page, testData);
        const nombre = await nombreDe(page, testData, 'SKU_VALID_001');
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        const op = new CarroOpciones(page);
        await expect(op.toastMinimo).toBeVisible({ timeout: 20000 });
        await carro.capturarEvidencia(cp, 2, 'toast con 1 unidad');
        await page.getByRole('button', { name: `Sumar ${nombre}` }).click();
        await expect.poll(async () => (await carro.cantidadDe(nombre).innerText()).trim(), { timeout: 20000 }).toMatch(/^2 un\.$/);
        await page.waitForTimeout(2000);
        const subtotal = pesos(await carro.subtotal.innerText());
        await expect(op.toastMinimo, 'el toast sigue visible con el nuevo faltante').toBeVisible({ timeout: 15000 });
        await carro.capturarEvidencia(cp, 4, 'toast con 2 unidades');
        await expect.poll(() => op.faltante(), { message: `faltante = ${minimo} − ${subtotal}`, timeout: 15000 }).toBe(minimo - subtotal);
      });

      test(`${id('036')} · La X cierra el toast de monto mínimo [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('036');
        await iniciarSesion(page, testData);
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        const op = new CarroOpciones(page);
        await expect(op.toastMinimo).toBeVisible({ timeout: 20000 });
        await op.toastMinimo.getByRole('button', { name: /^cerrar el aviso$/i }).click();
        await expect(op.toastMinimo, 'el toast deja de mostrarse').toBeHidden({ timeout: 10000 });
        await expect(op.cta, 'el CTA sigue deshabilitado').toBeDisabled();
        await carro.capturarEvidencia(cp);
      });

      test(`${id('038')} · Al alcanzar el mínimo se oculta el toast y se habilita el CTA [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('038');
        const meta = Number(declarado(testData, 'UNIDADES_SOBRE_MINIMO'));
        await iniciarSesion(page, testData);
        const nombre = await nombreDe(page, testData, 'SKU_VALID_001');
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        const op = new CarroOpciones(page);
        await expect(op.toastMinimo).toBeVisible({ timeout: 20000 });
        for (let i = 1; i < meta; i++) {
          await op.cerrarToastSiEsta();
          await page.getByRole('button', { name: `Sumar ${nombre}` }).click();
          await expect.poll(async () => (await carro.cantidadDe(nombre).innerText()).trim(), { timeout: 20000 }).toBe(`${i + 1} un.`);
        }
        await page.waitForTimeout(2500);
        await carro.capturarEvidencia(cp, 4, `carro con ${meta} unidades`);
        await expect(carro.botonContinuarEntrega, '«Continuar con la entrega» habilitado').toBeEnabled({ timeout: 20000 });
        await expect(op.toastMinimo, 'el toast desaparece').toBeHidden({ timeout: 15000 });
      });

      test(`${id('040')} · «Lo quiero» abre el flujo de contratación de membresía [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('040');
        await iniciarSesion(page, testData, 'COMPRADOR_SIN_MEMBRESIA_USER');
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        const op = new CarroOpciones(page);
        const banner = await op.bannerMembresia.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
        await carro.capturarEvidencia(cp, 2, 'carro de la cuenta sin membresía');
        if (!banner) throw new Error('PRECONDICION_NO_DISPONIBLE: el carro de {COMPRADOR_SIN_MEMBRESIA_USER} no muestra el banner de membresía; la cuenta no cumple «nunca tuvo membresía» o el carro no tiene ahorro Diamante');
        await page.getByRole('button', { name: /^lo quiero$/i }).click();
        await page.waitForTimeout(4000);
        await carro.capturarEvidencia(cp);
        await expect(page.getByText(/membres[íi]a|diamante|15 d[íi]as gratis/i).first(), 'se abre el flujo de contratación (B2C-42)').toBeVisible({ timeout: 20000 });
      });

      for (const [d, cta] of [['041', null], ['042', 'Renovar']] as const) {
        test(`${id(d)} · ${cta ? '«Renovar» abre el flujo de renovación de membresía' : 'El carrito muestra el banner de renovación para membresía expirada'} [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = id(d);
          await iniciarSesion(page, testData, 'COMPRADOR_MEMBRESIA_EXPIRADA_USER');
          const items: [string, number][] = [['SKU_VALID_001', 1]];
          if (!cta) items.push(['SKU_OFERTA_MEMBRESIA', 1]);
          const carro = await dejarCarro(page, testData, items);
          const op = new CarroOpciones(page);
          const visible = await op.bannerMembresia.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
          await carro.capturarEvidencia(cp, 2, 'carro de la cuenta con membresía expirada');
          if (!visible) throw new Error('PRECONDICION_NO_DISPONIBLE: el carro de {COMPRADOR_MEMBRESIA_EXPIRADA_USER} no muestra ningún banner de membresía');
          const texto = (await op.bannerMembresia.innerText()).replace(/\s+/g, ' ');
          test.info().annotations.push({ type: 'banner', description: texto });
          await expect(page.getByText(/ahorrar[íi]as \$[\d.]+ siendo diamante/i).first(), 'banner «Ahorrarías $X siendo Diamante»').toBeVisible();
          await expect(page.getByText(/vuelve, te extra[ñn]amos/i).first(), '«Vuelve, te extrañamos.»').toBeVisible();
          await expect(page.getByRole('button', { name: /^renovar$/i }), 'CTA «Renovar»').toBeVisible();
          if (cta) {
            await page.getByRole('button', { name: /^renovar$/i }).click();
            await page.waitForTimeout(4000);
            await carro.capturarEvidencia(cp);
            await expect(page.getByText(/membres[íi]a|diamante/i).first(), 'se abre el flujo de renovación (B2C-42)').toBeVisible({ timeout: 20000 });
          } else {
            await carro.capturarEvidencia(cp);
          }
        });
      }

      for (const d of ['044', '045'] as const) {
        test(`${id(d)} · ${d === '044' ? 'Se muestra el skeleton de carga mientras se procesa' : 'El skeleton se reemplaza por el contenido sin parpadeo'} [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = id(d);
          await iniciarSesion(page, testData);
          const nombre = await nombreDe(page, testData, 'SKU_VALID_001');
          await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
          const sk = new HomeSkeletonCarga(page);
          await sk.registrar();
          await sk.activarSlow3G();
          await page.goto('cart', { waitUntil: 'commit' });
          const carro = new CarroPage(page);
          await expect.poll(() => sk.skeletonsAhora(), { message: 'aparece el skeleton', timeout: 60000, intervals: [200] }).toBeGreaterThan(0);
          await carro.capturarEvidencia(cp, 2, 'skeleton de carga del carrito');
          await sk.desactivarThrottling();
          await expect(page.getByRole('button', { name: `Sumar ${nombre}` }), 'el carrito carga su contenido').toBeVisible({ timeout: 90000 });
          const r = await sk.registro();
          test.info().annotations.push({ type: 'skeleton', description: JSON.stringify(r) });
          expect(r.max, 'se registró skeleton durante la carga').toBeGreaterThan(0);
          if (d === '045') {
            await page.waitForTimeout(1500);
            expect(await sk.skeletonsAhora(), 'no quedan skeletons tras la carga').toBe(0);
          }
          await carro.capturarEvidencia(cp);
        });
      }

      test(`${id('037')} · Con Retiro y sobre el mínimo se habilita «Continuar con la entrega» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('037');
        await iniciarSesion(page, testData);
        try {
          const home = await new PaginaHabilitada(page).goto();
          await home.header.storeLocator.click();
          const metodo = await new MetodoEntregaModal(page).esperarAbierto();
          await metodo.tabRetiroEnTienda.click();
          await metodo.elegirTienda(declarado(testData, 'TIENDA_RETIRO_001'));
          await confirmarConOtp(page, testData);
          await page.waitForTimeout(3000);
          const carro = await dejarCarro(page, testData, [['SKU_VALID_001', Number(declarado(testData, 'UNIDADES_SOBRE_MINIMO'))]]);
          const op = new CarroOpciones(page);
          await carro.capturarEvidencia(cp, 2, 'carro con retiro sobre el mínimo');
          await expect(carro.botonContinuarEntrega, '«Continuar con la entrega» habilitado').toBeEnabled({ timeout: 20000 });
          await expect(op.toastMinimo, 'sin toast de monto faltante').toBeHidden();
        } finally {
          await volverADespacho(page, testData);
        }
      });

      test(`${id('002', '004')} · Al invitado ${movil ? 'el menú ⋯ muestra solo «Vaciar carro»' : 'el carrito no muestra «Guardar como lista»'} [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('002', '004');
        const carro = await carroInvitado(page, testData, movil ? 'DIRECCION_DESPACHO_003' : 'DIRECCION_DESPACHO_002');
        const op = new CarroOpciones(page);
        if (movil) {
          await op.abrirMenu();
          await carro.capturarEvidencia(cp, 3, 'menú ⋯ del invitado');
          await expect(op.menuItem(/^vaciar carro$/i), '«Vaciar carro» en el menú').toBeVisible();
          await expect(op.menu.locator('svg, img').first(), 'ícono del ítem').toBeVisible();
          await expect(op.menuItem(/^guardar como lista$/i), 'sin «Guardar como lista»').toHaveCount(0);
        } else {
          await carro.capturarEvidencia(cp, 2, 'columna derecha del carro invitado');
          await expect(page.getByRole('button', { name: /^vaciar carro$/i }).locator('visible=true').first(), 'botón «Vaciar carro»').toBeVisible();
          await expect(page.getByRole('button', { name: /^guardar como lista$/i }).locator('visible=true'), 'sin «Guardar como lista»').toHaveCount(0);
        }
        await carro.capturarEvidencia(cp);
      });

      test(`${id('043')} · El carrito no muestra el banner de membresía al usuario invitado [Guest] (${sufijo})`, async ({ page, testData }) => {
        const cp = id('043');
        const carro = await carroInvitado(page, testData, movil ? 'DIRECCION_DESPACHO_003' : 'DIRECCION_DESPACHO_001');
        const op = new CarroOpciones(page);
        await expect(op.lineaSubtotal, 'el carro invitado cargó').toBeVisible({ timeout: 20000 });
        await carro.capturarEvidencia(cp);
        await expect(op.bannerMembresia, 'sin banner de membresía').toBeHidden();
      });

      test(`${id('003', '002')} · La tarjeta de totales muestra «Subtotal con Unipay» con descuento Unipay [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('003', '002');
        await iniciarSesion(page, testData);
        const carro = await dejarCarro(page, testData, [['SKU_UNIPAY_001', 1]]);
        const op = new CarroOpciones(page);
        await expect(op.lineaSubtotal, 'línea «Subtotal»').toBeVisible({ timeout: 20000 });
        await carro.capturarEvidencia(cp);
        await expect(op.lineaSubtotalUnipay.locator('visible=true').first(), 'línea «Subtotal con Unipay»').toBeVisible();
        const subtotal = pesos(await carro.subtotal.innerText());
        const unipay = await montoTras(op.lineaSubtotalUnipay.locator('visible=true').first());
        test.info().annotations.push({ type: 'totales', description: `Subtotal $${subtotal} · Subtotal con Unipay $${unipay}` });
        expect(unipay, '«Subtotal con Unipay» menor al «Subtotal»').toBeLessThan(subtotal);
      });

      test(`${id('024')} · El carrito muestra el toast de restricción de alcohol [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('024');
        await iniciarSesion(page, testData);
        const nombre = await nombreDe(page, testData, 'SKU_ALCOHOL');
        await dejarCarro(page, testData, [['SKU_ALCOHOL', 1]]);
        const carro = await new CarroPage(page).goto();
        const op = new CarroOpciones(page);
        await expect(op.toastAlcohol, 'toast «Información importante»').toBeVisible({ timeout: 20000 });
        await carro.capturarEvidencia(cp);
        await expect(op.toastAlcohol, 'mensaje de carnet').toContainText('Deberás mostrar tu carnet al recibir compras de bebidas alcohólicas.');
        await expect(op.cerrarToastAlcohol, 'ícono «X»').toBeVisible();
        await expect(page.getByRole('button', { name: `Sumar ${nombre}` }), '{SKU_ALCOHOL} sigue en el carrito').toBeVisible();
      });

      test(`${id('025')} · La «X» cierra el toast de restricción de alcohol [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('025');
        await iniciarSesion(page, testData);
        const nombre = await nombreDe(page, testData, 'SKU_ALCOHOL');
        await dejarCarro(page, testData, [['SKU_ALCOHOL', 1]]);
        const carro = await new CarroPage(page).goto();
        const op = new CarroOpciones(page);
        await expect(op.toastAlcohol, 'toast «Información importante»').toBeVisible({ timeout: 20000 });
        await carro.capturarEvidencia(cp, 2, 'toast de alcohol visible');
        await op.cerrarToastAlcohol.click();
        await expect(page.getByText(/deber[áa]s mostrar tu carnet/i).locator('visible=true'), 'el toast deja de mostrarse').toHaveCount(0, { timeout: 3000 });
        await carro.capturarEvidencia(cp);
        await expect(page.getByRole('button', { name: `Sumar ${nombre}` }), '{SKU_ALCOHOL} sigue en el carrito').toBeVisible();
      });

      test(`${id('026')} · El toast de restricción de alcohol desaparece a los 4 segundos [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('026');
        await iniciarSesion(page, testData);
        await dejarCarro(page, testData, [['SKU_ALCOHOL', 1]]);
        const carro = await new CarroPage(page).goto();
        const op = new CarroOpciones(page);
        await expect(op.toastAlcohol, 'toast «Información importante»').toBeVisible({ timeout: 20000 });
        const inicio = Date.now();
        await carro.capturarEvidencia(cp, 2, 'toast de alcohol al aparecer');
        const texto = page.getByText(/deber[áa]s mostrar tu carnet/i).locator('visible=true');
        const oculto = await expect(texto).toHaveCount(0, { timeout: 15000 }).then(() => true, () => false);
        const duracion = (Date.now() - inicio) / 1000;
        test.info().annotations.push({ type: 'duración del toast', description: `${duracion.toFixed(1)} s${oculto ? '' : ' (seguía visible)'}` });
        await carro.capturarEvidencia(cp, 3, oculto ? `toast oculto a los ${duracion.toFixed(1)} s` : 'toast todavía visible a los 15 s');
        expect(oculto, 'el toast se oculta solo').toBe(true);
        expect(duracion, 'se oculta a los 4 segundos (±1 s)').toBeLessThanOrEqual(5);
        await carro.capturarEvidencia(cp);
      });

      test(`${id('029')} · El carrito muestra el estado de error CRT-020 sin ítems parciales [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('029');
        await iniciarSesion(page, testData);
        await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        await bloquearCarro(page, testData);
        const carro = await new CarroPage(page).goto();
        const op = new CarroOpciones(page);
        await expect(op.tituloError, 'título «No pudimos mostrar tu carro»').toBeVisible({ timeout: 30000 });
        await carro.capturarEvidencia(cp);
        await expect.soft(op.mensajeError, 'mensaje del error').toBeVisible();
        await expect.soft(op.volverAlInicio, 'CTA «Volver al inicio»').toBeVisible();
        await expect.soft(op.reintentar, 'CTA «Reintentar»').toBeVisible();
        await expect.soft(op.codigoError, '«Error: CRT-020»').toBeVisible();
        await expect.soft(page.locator('main img').locator('visible=true').first(), 'imagen del estado de error').toBeVisible();
        await expect(page.getByRole('button', { name: /^sumar /i }), 'sin ítems del carro').toHaveCount(0);
        await expect(op.lineaSubtotal, 'sin totales del carro').toBeHidden();
      });

      test(`${id('030')} · «Volver al inicio» del error de carga navega al Home [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('030');
        await iniciarSesion(page, testData);
        await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        await bloquearCarro(page, testData);
        const carro = await new CarroPage(page).goto();
        const op = new CarroOpciones(page);
        await expect(op.codigoError, 'estado de error CRT-020').toBeVisible({ timeout: 30000 });
        await carro.capturarEvidencia(cp, 2, 'estado de error CRT-020');
        await op.volverAlInicio.click();
        const base = declarado(testData, 'BASE_URL').replace(/\/$/, '');
        await expect(page, 'queda en el Home').toHaveURL(new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?(\\?.*)?$`), { timeout: 30000 });
        await new PaginaHabilitada(page).capturarEvidencia(cp);
      });

      test(`${id('031')} · «Reintentar» vuelve a cargar el contenido del carrito [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('031');
        await iniciarSesion(page, testData);
        const nombre = await nombreDe(page, testData, 'SKU_VALID_001');
        await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        const desbloquear = await bloquearCarro(page, testData);
        const carro = await new CarroPage(page).goto();
        const op = new CarroOpciones(page);
        await expect(op.codigoError, 'estado de error CRT-020').toBeVisible({ timeout: 30000 });
        await carro.capturarEvidencia(cp, 2, 'estado de error CRT-020');
        await desbloquear();
        await op.reintentar.click();
        await expect(page.getByRole('button', { name: `Sumar ${nombre}` }), 'el carrito carga y muestra {SKU_VALID_001}').toBeVisible({ timeout: 30000 });
        await carro.capturarEvidencia(cp);
      });

      test(`${id('046')} · El skeleton se reemplaza por el estado de error si la carga falla [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('046');
        await iniciarSesion(page, testData);
        await dejarCarro(page, testData, [['SKU_VALID_001', 1]]);
        await bloquearCarro(page, testData);
        const sk = new HomeSkeletonCarga(page);
        await sk.registrar();
        await sk.activarSlow3G();
        await page.goto('cart', { waitUntil: 'commit' });
        const carro = new CarroPage(page);
        const op = new CarroOpciones(page);
        await expect.poll(() => sk.skeletonsAhora(), { message: 'aparece el skeleton', timeout: 60000, intervals: [200] }).toBeGreaterThan(0);
        await carro.capturarEvidencia(cp, 2, 'skeleton de carga del carrito');
        await expect(op.codigoError, 'el skeleton se reemplaza por el error CRT-020').toBeVisible({ timeout: 120000 });
        await expect(op.tituloError, '«No pudimos mostrar tu carro»').toBeVisible();
        await sk.desactivarThrottling();
        await page.waitForTimeout(1500);
        expect(await sk.skeletonsAhora(), 'no quedan skeletons junto al error').toBe(0);
        await carro.capturarEvidencia(cp);
      });

      test(`${id('039')} · El carrito muestra el banner de membresía para cliente sin membresía previa [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('039');
        await iniciarSesion(page, testData, 'COMPRADOR_SIN_MEMBRESIA_USER');
        const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1], ['SKU_OFERTA_MEMBRESIA', 1]]);
        const op = new CarroOpciones(page);
        const visible = await op.bannerMembresia.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
        await carro.capturarEvidencia(cp);
        if (!visible) throw new Error('PRECONDICION_NO_DISPONIBLE: el carro de {COMPRADOR_SIN_MEMBRESIA_USER} no muestra ningún banner de membresía');
        const texto = (await op.bannerMembresia.innerText()).replace(/\s+/g, ' ');
        test.info().annotations.push({ type: 'banner', description: texto });
        await expect(page.getByText(/ahorra \$[\d.]+ siendo diamante/i).first(), 'banner «Ahorra $X siendo Diamante»').toBeVisible();
        await expect(page.getByText(/prueba y disfruta 15 d[íi]as gratis/i).first(), '«Prueba y disfruta 15 días gratis.»').toBeVisible();
        await expect(page.getByRole('button', { name: /^lo quiero$/i }), 'CTA «Lo quiero»').toBeVisible();
        expect(pesos(texto.match(/\$[\d.]+/)?.[0] ?? ''), '$X calculado sobre el carro').toBeGreaterThan(0);
      });

      if (movil) {
        test(`TC-B2C37-M-047 · La tarjeta de totales queda fija al hacer scroll en la lista de productos [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = 'TC-B2C37-M-047';
          await iniciarSesion(page, testData);
          const skus = declarado(testData, 'SKUS_CARRUSEL').split(',').map((s) => s.trim()).filter(Boolean);
          const carro = await new CarroPage(page).goto();
          await new CarroOpciones(page).cerrarToastSiEsta();
          await carro.vaciar();
          for (const sku of [...skus, declarado(testData, 'SKU_UNIPAY_001')]) await new PDPPage(page).abrir(sku).then((p) => p.fijarCantidad(1));
          await new CarroPage(page).goto();
          await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
          await page.waitForTimeout(2000);
          const op = new CarroOpciones(page);
          await expect(op.cta, 'CTA de la tarjeta de totales').toBeVisible({ timeout: 20000 });
          const alto = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
          if (alto < 100) throw new Error('PRECONDICION_NO_DISPONIBLE: la lista no supera la altura visible de la pantalla');
          await carro.capturarEvidencia(cp, 2, 'carro al inicio de la lista');
          const antes = await op.cta.boundingBox();
          for (const f of [0.5, 1]) {
            await page.mouse.wheel(0, alto * f);
            await page.waitForTimeout(800);
            const ahora = await op.cta.boundingBox();
            expect.soft(Math.abs((ahora?.y ?? -1) - (antes?.y ?? -2)), `CTA fijo al ${f * 100}% del scroll`).toBeLessThan(2);
          }
          await carro.capturarEvidencia(cp, 3, 'carro al final de la lista');
          await expect.soft(op.lineaSubtotal.locator('visible=true').first(), '«Subtotal» visible al final').toBeInViewport();
          await expect.soft(op.lineaSubtotalUnipay.locator('visible=true').first(), '«Subtotal con Unipay» visible al final').toBeInViewport();
          await expect(op.cta, '«Continuar con la entrega» visible al final').toBeInViewport();
          await carro.capturarEvidencia(cp);
        });
      }

      // ---------------------------------------------------------------- Ítems no disponibles (CA3–CA6)
      // Precondición compartida, preparada fuera del spec: la cuenta en retiro {TIENDA_SIN_STOCK} y
      // {SKU_NO_DISPONIBLE} agregado al carro con stock en esa tienda y llevado después a 0 en su lista de
      // inventario. Cambiar de tienda con el ítem en el carro no sirve: el sitio lo quita del carro en vez de
      // dejarlo como no disponible (2026-12-10). Cada caso arma solo los disponibles de su fila y nunca toca
      // el no disponible, salvo D-018 (que lo elimina y por eso se corre al final y aparte).

      test(`${id('006', '007')} · El carrito muestra disponibles colapsados y no disponibles expandidos [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('006', '007');
        const { carro, sec, nombreND } = await prepararNoDisponible(page, testData, ['SKU_VALID_001']);
        const op = new CarroOpciones(page);
        await carro.capturarEvidencia(cp, 2, 'carrito con disponibles y no disponibles', { fullPage: true });
        await expect.soft(sec.encabezadoDisponibles, 'acordeón de disponibles colapsado').toHaveAttribute('aria-expanded', 'false');
        expect.soft(await sec.carruselVisible(sec.seccionDisponibles), 'carrusel de miniaturas de disponibles').toBe(true);
        expect.soft(await sec.expandida(sec.encabezadoNoDisponibles, sec.seccionNoDisponibles), 'acordeón de no disponibles expandido').toBe(true);
        await expect.soft(sec.itemNoDisponible(nombreND), 'lista de ítems no disponibles').toBeVisible();
        await expect.soft(sec.encabezadoNoDisponibles, '«Productos no disponibles» + «N producto(s)»').toContainText(/Productos no disponibles\s*\d+ productos?/);
        await expect.soft(op.lineaSubtotal, 'tarjeta de totales').toBeVisible();
        if (movil) {
          await expect.soft(op.masOpciones, 'ícono de menú ⋯').toBeVisible();
          await expect.soft(sec.mostrar(sec.seccionDisponibles), 'botón «Mostrar más» de disponibles').toHaveText(/Mostrar más/);
        } else {
          await expect.soft(page.getByRole('button', { name: /^guardar como lista$/i }), '«Guardar como lista»').toBeVisible();
          await expect.soft(page.getByRole('button', { name: /^vaciar carro$/i }), '«Vaciar carro»').toBeVisible();
        }
        await carro.capturarEvidencia(cp);
      });

      test(`${id('007', '008')} · El carrusel de disponibles muestra el tile «+N» con los ítems restantes [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('007', '008');
        const { carro, sec } = await prepararNoDisponible(page, testData, ['SKUS_CARRUSEL']);
        const disp = sec.seccionDisponibles;
        await carro.capturarEvidencia(cp, 2, 'carrito con el carrusel de disponibles', { fullPage: true });
        await expect.soft(sec.encabezadoDisponibles, 'acordeón de disponibles colapsado').toHaveAttribute('aria-expanded', 'false');
        const total = declarado(testData, 'SKUS_CARRUSEL').split(',').filter((s) => s.trim()).length;
        const tile = sec.tileMas(disp);
        await expect(tile, 'tile «+N» en el carrusel').toBeVisible({ timeout: 10000 });
        const visibles = await sec.miniaturas(disp).locator('visible=true').count();
        await expect(tile, `«+N» = ${total} disponibles − ${visibles} miniaturas`).toHaveText(`+${total - visibles}`);
        await carro.capturarEvidencia(cp, 2, 'tile +N', { elemento: disp });
        await carro.capturarEvidencia(cp);
      });

      test(`${id('009', '010')} · Una sección colapsada se expande ${movil ? 'al tocar «Mostrar más»' : 'al hacer clic en su encabezado'} [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('009', '010');
        const { carro, sec } = await prepararNoDisponible(page, testData, ['SKU_VALID_001']);
        const disp = sec.seccionDisponibles;
        await carro.capturarEvidencia(cp, 2, 'estado inicial de los acordeones', { fullPage: true });
        await expect.soft(sec.encabezadoDisponibles, 'disponibles colapsado al cargar').toHaveAttribute('aria-expanded', 'false');
        expect.soft(await sec.expandida(sec.encabezadoNoDisponibles, sec.seccionNoDisponibles), 'no disponibles expandido al cargar').toBe(true);
        if (movil) {
          await expect.soft(sec.mostrar(disp), 'disponibles ofrece «Mostrar más»').toHaveText(/Mostrar más/);
          await sec.mostrar(disp).click();
        } else {
          await sec.encabezadoDisponibles.click();
        }
        await page.waitForTimeout(1200);
        await carro.capturarEvidencia(cp, 4, 'disponibles tras expandir', { fullPage: true });
        await expect.soft(sec.encabezadoDisponibles, 'disponibles expandido (chevron ↑)').toHaveAttribute('aria-expanded', 'true');
        if (movil) await expect.soft(sec.mostrar(disp), 'el botón pasa a «Mostrar menos»').toHaveText(/Mostrar menos/);
        await expect.soft(sec.tileMas(disp), 'carrusel oculto').toHaveCount(0);
        await expect(sec.itemsDeLista(disp).first(), 'lista completa de ítems visible').toBeVisible();
        await carro.capturarEvidencia(cp);
      });

      test(`${id('010', '011')} · Una sección expandida se colapsa ${movil ? 'al tocar «Mostrar menos»' : 'al hacer clic en su encabezado'} [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('010', '011');
        const { carro, sec, nombreND } = await prepararNoDisponible(page, testData, ['SKU_VALID_001']);
        await carro.capturarEvidencia(cp, 2, 'estado inicial de los acordeones', { fullPage: true });
        await expect.soft(sec.encabezadoDisponibles, 'disponibles colapsado al cargar').toHaveAttribute('aria-expanded', 'false');
        expect.soft(await sec.expandida(sec.encabezadoNoDisponibles, sec.seccionNoDisponibles), 'no disponibles expandido al cargar').toBe(true);
        if (movil) {
          // M-011: «Mostrar más» y después «Mostrar menos» del acordeón de disponibles.
          const disp = sec.seccionDisponibles;
          await expect.soft(sec.mostrar(disp), 'disponibles ofrece «Mostrar más»').toHaveText(/Mostrar más/);
          await sec.mostrar(disp).click();
          await page.waitForTimeout(1200);
          await expect.soft(sec.mostrar(disp), 'tras expandir: «Mostrar menos»').toHaveText(/Mostrar menos/);
          await carro.capturarEvidencia(cp, 4, 'disponibles expandido', { fullPage: true });
          await sec.mostrar(disp).click();
          await page.waitForTimeout(1200);
          await carro.capturarEvidencia(cp, 6, 'disponibles colapsado', { fullPage: true });
          await expect.soft(sec.mostrar(disp), 'el botón vuelve a «Mostrar más»').toHaveText(/Mostrar más/);
          await expect.soft(sec.itemsDeLista(disp), 'lista de ítems oculta').toHaveCount(0);
          expect(await sec.carruselVisible(disp), 'carrusel de miniaturas visible').toBe(true);
        } else {
          // D-010: clic en el encabezado de «Productos no disponibles».
          const nd = sec.seccionNoDisponibles;
          await sec.encabezadoNoDisponibles.click();
          await page.waitForTimeout(1200);
          await carro.capturarEvidencia(cp, 4, 'no disponibles tras colapsar', { fullPage: true });
          expect.soft(await sec.expandida(sec.encabezadoNoDisponibles, sec.seccionNoDisponibles), 'no disponibles colapsado (chevron ↓)').toBe(false);
          await expect(sec.itemNoDisponible(nombreND), 'lista de no disponibles oculta').toBeHidden();
          await expect.soft(sec.miniaturas(nd).or(nd.getByLabel(/^y \d+ productos? más$/)).or(nd.getByText(/imagen no disponible/i)).first(), 'carrusel de miniaturas de no disponibles').toBeVisible();
        }
        await carro.capturarEvidencia(cp);
      });

      test(`${id('011', '012')} · Las secciones disponibles y no disponibles cambian de estado de forma independiente [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('011', '012');
        const { carro, sec } = await prepararNoDisponible(page, testData, ['SKU_VALID_001']);
        await carro.capturarEvidencia(cp, 2, 'estado inicial de los acordeones', { fullPage: true });
        await expect.soft(sec.encabezadoDisponibles, 'disponibles colapsado al cargar').toHaveAttribute('aria-expanded', 'false');
        expect.soft(await sec.expandida(sec.encabezadoNoDisponibles, sec.seccionNoDisponibles), 'no disponibles expandido al cargar').toBe(true);
        if (movil) await sec.mostrar(sec.seccionDisponibles).click();
        else await sec.encabezadoDisponibles.click();
        await page.waitForTimeout(1200);
        await carro.capturarEvidencia(cp, 4, 'disponibles expandido, no disponibles sin cambios', { fullPage: true });
        await expect.soft(sec.encabezadoDisponibles, 'paso 4: disponibles expandido').toHaveAttribute('aria-expanded', 'true');
        expect.soft(await sec.expandida(sec.encabezadoNoDisponibles, sec.seccionNoDisponibles), 'paso 4: no disponibles sigue expandido').toBe(true);
        if (movil) await sec.mostrar(sec.seccionNoDisponibles).click();
        else await sec.encabezadoNoDisponibles.click();
        await page.waitForTimeout(1200);
        await carro.capturarEvidencia(cp, 6, 'no disponibles colapsado, disponibles sin cambios', { fullPage: true });
        expect.soft(await sec.expandida(sec.encabezadoNoDisponibles, sec.seccionNoDisponibles), 'paso 6: no disponibles colapsado').toBe(false);
        await expect(sec.encabezadoDisponibles, 'paso 6: disponibles sigue expandido').toHaveAttribute('aria-expanded', 'true');
        await carro.capturarEvidencia(cp);
      });

      test(`${id('012', '013')} · El estado de los acordeones vuelve al inicial al recargar el carrito [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('012', '013');
        const { carro, sec } = await prepararNoDisponible(page, testData, ['SKU_VALID_001']);
        await carro.capturarEvidencia(cp, 2, 'estado inicial de los acordeones', { fullPage: true });
        await expect.soft(sec.encabezadoDisponibles, 'disponibles colapsado al cargar').toHaveAttribute('aria-expanded', 'false');
        expect.soft(await sec.expandida(sec.encabezadoNoDisponibles, sec.seccionNoDisponibles), 'no disponibles expandido al cargar').toBe(true);
        const inicial = await sec.encabezadoDisponibles.getAttribute('aria-expanded');
        if (movil) await sec.mostrar(sec.seccionDisponibles).click();
        else await sec.encabezadoDisponibles.click();
        await page.waitForTimeout(1200);
        await carro.capturarEvidencia(cp, 4, 'disponibles tras el clic', { fullPage: true });
        test.info().annotations.push({ type: 'acordeón de disponibles', description: `al cargar: aria-expanded=${inicial}; tras el clic: ${await sec.encabezadoDisponibles.getAttribute('aria-expanded')}` });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await sec.cerrarEstanDeVueltaSiEsta();
        await sec.encabezadoNoDisponibles.waitFor({ state: 'visible', timeout: 30000 });
        await page.waitForTimeout(1500);
        await carro.capturarEvidencia(cp, 6, 'tras recargar', { fullPage: true });
        await expect.soft(sec.encabezadoDisponibles, 'tras recargar: disponibles colapsado').toHaveAttribute('aria-expanded', 'false');
        expect(await sec.expandida(sec.encabezadoNoDisponibles, sec.seccionNoDisponibles), 'tras recargar: no disponibles expandido').toBe(true);
        await carro.capturarEvidencia(cp);
      });

      test(`${id('015', '016')} · Cada ítem no disponible muestra overlay, badge, faltantes y «Reemplazar» [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('015', '016');
        const { carro, sec, nombreND } = await prepararNoDisponible(page, testData, ['SKU_VALID_001']);
        const item = sec.itemNoDisponible(nombreND);
        await item.scrollIntoViewIfNeeded();
        await carro.capturarEvidencia(cp, 2, 'ítem no disponible', { elemento: sec.seccionNoDisponibles });
        const overlay = await sec.overlayImagen(item);
        test.info().annotations.push({ type: 'overlay de la imagen', description: String(overlay) });
        expect.soft(overlay, 'imagen con overlay blanco semitransparente').not.toBeNull();
        await expect.soft(sec.badge(item), 'badge «Pronto disponible»').toBeVisible();
        const fondo = await sec.badge(item).evaluate((b) => getComputedStyle(b).backgroundColor).catch(() => '');
        expect.soft(fondo, 'badge con fondo gris').toMatch(/rgb\((2[0-4]\d|23\d), \1, \1\)|rgb\(2\d\d, 2\d\d, 2\d\d\)/);
        await expect.soft(item.getByText(nombreND, { exact: true }), 'nombre del producto').toBeVisible();
        await expect.soft(sec.faltantes(item), '«Faltantes: N un»').toBeVisible();
        await expect.soft(sec.reemplazar(item), 'CTA «Reemplazar»').toBeVisible();
        if (!movil) await expect.soft(sec.eliminar(nombreND), 'link «Eliminar»').toBeVisible();
        await carro.capturarEvidencia(cp);
      });

      test(`${id('016', '017')} · Los ítems no disponibles no permiten cambiar cantidad ni suman al subtotal [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('016', '017');
        test.setTimeout(600000);
        const { carro, sec, nombreND } = await prepararNoDisponible(page, testData, ['SKU_VALID_001']);
        const op = new CarroOpciones(page);
        const item = sec.itemNoDisponible(nombreND);
        await item.scrollIntoViewIfNeeded();
        await carro.capturarEvidencia(cp, 4, 'ítem no disponible y tarjeta de totales', { fullPage: true });
        await expect.soft(sec.controlesCantidad(item), 'sin controles +/− en el ítem no disponible').toHaveCount(0);
        // Precio de {SKU_VALID_001} tal como lo muestra el carro (único disponible de la fila), leído en la
        // misma página: reabrir el carro y el locator de CarroOpciones.main agotaban el caso (2026-12-10).
        const nombreValido = await nombreCacheado(page, testData, 'SKU_VALID_001');
        if ((await sec.encabezadoDisponibles.getAttribute('aria-expanded')) !== 'true') {
          if (movil) await sec.mostrar(sec.seccionDisponibles).click(); else await sec.encabezadoDisponibles.click();
          await page.waitForTimeout(1200);
        }
        const leido = await page.evaluate((nombre) => {
          const hojas = Array.from(document.querySelectorAll('main *')).filter((e) => e.children.length === 0 && e.getClientRects().length > 0);
          const etiqueta = hojas.find((e) => e.textContent?.trim() === 'Subtotal');
          const sub = ((etiqueta?.parentElement as HTMLElement | null)?.innerText ?? '').match(/\$\s?([\d.]+)/);
          // El nombre viene partido («Colun |» en un span aparte): se toma el elemento más chico que tenga el
          // nombre, el precio c/u y las unidades.
          const filas = Array.from(document.querySelectorAll('main div')).filter((e) => {
            const t = (e as HTMLElement).innerText ?? '';
            return t.includes(nombre) && /\$[\d.]+ c\/u/.test(t) && /\d+ un\./.test(t) && !/Productos no disponibles/.test(t);
          }) as HTMLElement[];
          const txt = filas.sort((x, y) => x.innerText.length - y.innerText.length)[0]?.innerText ?? '';
          const n = (s: string | undefined) => (s ? Number(s.replace(/\./g, '')) : NaN);
          return { subtotal: n(sub?.[1]), unitario: n(txt.match(/\$([\d.]+) c\/u/)?.[1]), unidades: Number(txt.match(/(\d+) un\./)?.[1] ?? NaN) };
        }, nombreValido);
        const { subtotal, unitario, unidades } = leido;
        exigir(!Number.isNaN(subtotal) && !Number.isNaN(unitario), `no se pudo leer el Subtotal o el precio de {SKU_VALID_001} (${JSON.stringify(leido)})`);
        test.info().annotations.push({ type: 'subtotal', description: `subtotal ${subtotal}; {SKU_VALID_001} ${unidades} × ${unitario}` });
        expect(subtotal, 'el Subtotal corresponde solo a {SKU_VALID_001}').toBe(unitario * unidades);
        await carro.capturarEvidencia(cp);
      });

      test(`${id('017', '018')} · «Reemplazar» inicia el flujo de productos similares [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
        const cp = id('017', '018');
        const { carro, sec, nombreND } = await prepararNoDisponible(page, testData, ['SKU_VALID_001']);
        const item = sec.itemNoDisponible(nombreND);
        await item.scrollIntoViewIfNeeded();
        await carro.capturarEvidencia(cp, 2, 'ítem no disponible con «Reemplazar»', { elemento: sec.seccionNoDisponibles });
        await sec.reemplazar(item).click();
        const modal = new ModalSimilares(page);
        await expect(modal.root, 'se abre el flujo de productos similares (B2C-40)').toBeVisible({ timeout: 20000 });
        await expect.soft(modal.root, 'el flujo es para {SKU_NO_DISPONIBLE}').toContainText(nombreND);
        await modal.capturar(cp, 4, 'flujo de productos similares', page);
        await modal.botonCerrar.click().catch(() => {});
        await carro.capturarEvidencia(cp);
      });

      if (!movil) {
        // Elimina {SKU_NO_DISPONIBLE}: se corre al final, aparte (-g TC-B2C37-D-018), y deja la precondición
        // de los demás casos sin cumplir hasta volver a prepararla.
        test(`TC-B2C37-D-018 · El link «Eliminar» quita el ítem no disponible del carrito [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = 'TC-B2C37-D-018';
          const { carro, sec, nombreND } = await prepararNoDisponible(page, testData, ['SKU_VALID_001']);
          const nombreValido = await nombreCacheado(page, testData, 'SKU_VALID_001');
          await sec.itemNoDisponible(nombreND).scrollIntoViewIfNeeded();
          await carro.capturarEvidencia(cp, 2, 'carrito con el ítem no disponible', { fullPage: true });
          await sec.eliminar(nombreND).click();
          const confirmar = page.getByRole('alertdialog').getByRole('button', { name: /^s[íi], eliminar$/i });
          if (await confirmar.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) await confirmar.click();
          await expect(page.getByRole('button', { name: `Eliminar ${nombreND}`, exact: true }), '{SKU_NO_DISPONIBLE} ya no aparece').toHaveCount(0, { timeout: 20000 });
          await carro.capturarEvidencia(cp, 4, 'carrito tras eliminar', { fullPage: true });
          await expect(page.getByRole('button', { name: `Eliminar ${nombreValido}`, exact: true }).first(), '{SKU_VALID_001} se mantiene').toBeAttached();
          await carro.capturarEvidencia(cp);
        });
      }

      for (const n of ['032', '033']) {
        test(`${id(n)} · ${n === '032' ? 'El error al vaciar muestra el toast CRT-076 y conserva los ítems' : 'El toast de error CRT-076 permanece hasta cerrarlo con la X'} [Logueado] (${sufijo})`, { tag: '@otp' }, async ({ page, testData }) => {
          const cp = id(n);
          await iniciarSesion(page, testData);
          const carro = await dejarCarro(page, testData, [['SKU_VALID_001', 1], ['SKU_UNITARIO', 1]]);
          const op = new CarroOpciones(page);
          const antes = await carro.productos();
          // {VACIAR_CARRO_API_ENDPOINT} (patrón con el id de otro carro): «Vaciar carro» borra ítem por ítem con
          // DELETE .../shopper-baskets/v2/.../baskets/<id>/items/<itemId> (observado en la red) y se bloquean esas llamadas.
          await page.route((u) => /\/shopper-baskets\/v2\/.*\/baskets\/[^/]+\/items\/[^/]+$/.test(u.pathname), (r) => (r.request().method() === 'DELETE' ? r.abort() : r.continue()));
          await op.abrirVaciar(movil);
          await carro.capturarEvidencia(cp, 4, 'modal «Vaciar el carro»', { elemento: op.modalVaciar });
          await op.botonSiEliminar.click();
          const toast = page.getByText(/CRT-076/).first();
          await expect(toast, 'toast «No pudimos vaciar tu carro… [CRT-076]»').toBeVisible({ timeout: 30000 });
          await carro.capturarEvidencia(cp, 6, 'toast CRT-076');
          if (n === '032') {
            expect(await carro.productos(), 'el carro conserva sus ítems').toEqual(antes);
          } else {
            await page.waitForTimeout(11000);
            await expect(toast, 'el toast sigue visible a los 10 s').toBeVisible();
            await page.getByRole('status').filter({ hasText: /CRT-076/ }).getByRole('button').first().click();
            await expect(toast, 'solo se cierra con la X').toBeHidden({ timeout: 10000 });
          }
          await carro.capturarEvidencia(cp);
        });
      }
    });
  }
});
