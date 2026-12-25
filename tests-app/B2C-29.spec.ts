import { test, expect } from './support/fixtures';
import { NavBar } from './pages/NavBar';
import { HomeScreen } from './pages/HomeScreen';
import { LoginScreen } from './pages/LoginScreen';
import { arrancarInvitado, visibleEn } from './support/entregaApp';
import { fondosDeExtremoAExtremo } from './support/pixeles';
import { tolerante } from './support/tolerante';
import type { Screen } from 'mobilewright';
import { token } from '../tests/support/testData';
import type { Plataforma } from '../tests/support/rutasEvidencia';
import { HomeBannerScreen } from './pages/HomeBannerScreen';
import { MyUsualsCarruselScreen } from './pages/MyUsualsCarruselScreen';
import { MiCuentaScreen } from './pages/MiCuentaScreen';
import { sesion, nodos } from './support/sesionOtp';
import { asegurarApp } from './support/appLista';
import { esperarSenalBm, esperarHasta } from './support/senalBm';
import * as disp from './support/dispositivo';
import sharp from 'sharp';

/**
 * B2C-29 — Home configurable desde Page Designer (app nativa).
 *
 * Las filas dicen "Viewport: App iOS/Android" sin "Plataforma:"; esta corrida (2026-10-16) certifica
 * **solo Android** con el build v1.0.7 ({APP_BUILD}) en el emulador local. iOS queda Pendiente.
 *
 * Quedan sin `test()`: los [Logueado] y 019 (todas las cuentas declaradas son correos y la v1.0.7
 * solo inicia sesión con RUT) → Bloqueado Data; 003, 004 y 005 (exigen configurar o ver Page
 * Designer) → Fuera de alcance; 006 y 007 (la vigencia de {COMPONENTE_PROGRAMADO} empieza el
 * 2026-09-01 y termina el 2026-12-12: ningún borde se puede observar en la corrida) → Bloqueado.
 */

const PLATAFORMA = 'Android' as const;
/** El último bloque del Home: el texto legal del pie. */
const FIN_DEL_HOME = /^T[ÉE]RMINOS Y CONDICIONES/i;
/** Cómo podría titularse el carrusel My Usuals (smu.myUsualsCarousel; en la web, "Mis productos frecuentes"). */
const MY_USUALS = /frecuentes|my ?usuals|lo que (m[áa]s|siempre) compras|tus productos/i;

test.describe(`B2C-29 — Home configurable desde Page Designer (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 360000 });

  test(`TC-B2C29-APP-001 · La Home carga sin iniciar sesión y muestra los componentes de Page Designer [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p }) => {
    const cp = 'TC-B2C29-APP-001';
    await arrancarInvitado(screen, device, bundleId!, p);
    const home = await tolerante(() => new HomeScreen(screen, p).waitUntilReady());
    await tolerante(() => expect(home.losMasVendidos, 'carrusel "Los más vendidos"').toBeVisible({ timeout: 30000 }));
    expect(await visibleEn(new LoginScreen(screen, p).readyLocator, 2000), 'no pide iniciar sesión').toBe(false);
    await home.capturarEvidencia(cp, 2, 'Home sin sesión');

    const { textos } = await tolerante(() => home.recorrer(FIN_DEL_HOME));
    const t = textos.map((x) => x.t);
    for (const bloque of ['Los más vendidos', 'Categorías destacadas', 'Nuestras marcas']) expect(t, `componente "${bloque}"`).toContain(bloque);
    expect(t.some((x) => /^d[íi]as$/.test(x)), 'módulo con cuenta regresiva').toBe(true);
    expect(t.some((x) => FIN_DEL_HOME.test(x)), 'llega al final de la Home').toBe(true);
    await home.capturarEvidencia(cp, 3, 'final de la Home');
    await home.capturarEvidencia(cp);
  });

  test(`TC-B2C29-APP-002 · Los componentes tienen padding lateral y los fondos ocupan todo el ancho [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p }) => {
    const cp = 'TC-B2C29-APP-002';
    await arrancarInvitado(screen, device, bundleId!, p);
    const home = await tolerante(() => new HomeScreen(screen, p).waitUntilReady());
    await tolerante(() => expect(home.losMasVendidos).toBeVisible({ timeout: 30000 }));
    await home.capturarEvidencia(cp, 2, 'inicio de la Home');

    const { textos, pantallas } = await tolerante(() => home.recorrer(FIN_DEL_HOME));
    const pegados = textos.filter((x) => x.x < 16);
    expect(pegados.map((x) => `${x.t} (x=${x.x})`), 'textos pegados al borde izquierdo (sin padding)').toEqual([]);
    // Desde y=300: arriba el NavBar translúcido deja ver el contenido que pasa por detrás.
    let bloques = 0;
    let cortados = 0;
    for (const png of pantallas) {
      const f = await fondosDeExtremoAExtremo(png, 300, 2150);
      bloques += f.bloques;
      cortados += f.cortados;
    }
    await home.capturarEvidencia(cp, 3, 'componentes con fondo de color');
    expect(bloques, 'hay componentes con color de fondo que medir').toBeGreaterThan(0);
    expect(cortados, `fondos de color que no llegan al borde derecho (de ${bloques})`).toBe(0);
    await home.capturarEvidencia(cp);
  });

  test(`TC-B2C29-APP-014 · Un usuario invitado no ve el carrusel My Usuals [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p }) => {
    const cp = 'TC-B2C29-APP-014';
    await arrancarInvitado(screen, device, bundleId!, p);
    const home = await tolerante(() => new HomeScreen(screen, p).waitUntilReady());
    await tolerante(() => expect(new NavBar(screen, p).textoSinMetodo, 'invitado sin sesión').toBeVisible({ timeout: 30000 }));
    await home.capturarEvidencia(cp, 2, 'Home como invitado');
    const { textos } = await tolerante(() => home.recorrer(FIN_DEL_HOME));
    expect(textos.some((x) => FIN_DEL_HOME.test(x.t)), 'se recorrió la Home completa').toBe(true);
    expect(textos.filter((x) => MY_USUALS.test(x.t)).map((x) => x.t), 'sin carrusel My Usuals').toEqual([]);
    await home.capturarEvidencia(cp, 3, 'final de la Home sin My Usuals');
    await home.capturarEvidencia(cp);
  });
});

/* ─────────────────────────────────────────────────────────────────────────────────────────────
 * Corrida 2026-12-02 (SP2, pendientes y bloqueados de Android): emulador Pixel 4 API 33, app
 * v1.0.1 ya instalada (APP_YA_INSTALADA=1), login por correo + OTP.
 *
 * Los pasos que el TC hace en Business Manager (020: publicar un cambio en el primer banner;
 * 006/007: componente programado; 008/009/019: vigencia y segmento de Bienvenida_Diamante; 017:
 * link inexistente) los hace el agente en BM con el ok del usuario; el spec los espera con
 * `esperarSenalBm` y la app se relanza después, porque lee el Home al abrirse (B2C-1500).
 *
 * Sin `test()`: 016 ({COMPONENTE_SIN_LINK} = Featured Block, que sí tiene link a /membresia) →
 * Bloqueado Data.
 * ───────────────────────────────────────────────────────────────────────────────────────────── */
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const correoDe = (td: any, t: string) => (token(td, t) ?? '').split(' / ')[0].trim();
const KARL = /Karl|Comprador/i; // {USER_AUTH_001} / {COMPRADOR_FRECUENTES_USER} = +comprador
const QA_TESTER = /Hola, QA\b/i; // +noaddress ({COMPRADOR_SEGMENTO_USER})
const SEGUNDO = /Girolamo|Segundo/i; // +segundo ({COMPRADOR_FUERA_SEGMENTO_USER})
const DIAMANTE = /Bienvenido miembro\s*Diamante/i;

/** Pasos 1-2 con sesión: app abierta, sesión de la cuenta y el Home arriba del todo. */
async function homeConSesion(screen: Screen, p: Plataforma, cp: string, correo: string, saludo: RegExp) {
  await asegurarApp(screen);
  const tabs = await sesion(screen, p, cp, correo, saludo);
  await tol(() => tabs.tapHome());
  await dormir(4000);
  const home = new HomeScreen(screen, p);
  await new MyUsualsCarruselScreen(screen, p).alInicioDelHome();
  return { tabs, home };
}

/** Cierra y vuelve a abrir la app (la sesión se conserva) y espera el Home. */
async function relanzar(screen: Screen, p: Plataforma): Promise<HomeScreen> {
  await disp.cerrarApp();
  await disp.abrirApp();
  const home = await tol(() => new HomeScreen(screen, p).waitUntilReady());
  await dormir(6000);
  return home;
}

/** Textos de la Home de arriba abajo. */
async function textosDelHome(home: HomeScreen) {
  return (await tol(() => home.recorrer(FIN_DEL_HOME))).textos.map((x) => x.t);
}

/** Guarda como evidencia del paso una captura ya tomada (PNG). */
async function guardarCaptura(png: Buffer, cp: string, p: Plataforma, paso: number, etiqueta: string) {
  const { capturarEvidenciaApp } = await import('./support/evidencia');
  await capturarEvidenciaApp({ screenshot: async () => png } as any, cp, p, paso, etiqueta);
}

/** Deja la app sin sesión (los TC [Guest]): si "Mi cuenta" saluda a alguien, cierra la sesión. */
async function comoInvitado(screen: Screen, p: Plataforma): Promise<void> {
  const { TabBar } = await import('./pages/TabBar');
  const tabs = await tol(() => new TabBar(screen, p).waitUntilReady());
  await tol(() => tabs.tapCuenta());
  await dormir(3000);
  if ((await nodos(screen)).some((x) => /^Hola, /.test(x.label))) {
    await tol(() => new MiCuentaScreen(screen, p).cerrarSesion());
    await dormir(3000);
  }
}

test.describe(`B2C-29 — Home configurable, pendientes SP2 (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 5400000 });

  // ── My Usuals ({COMPRADOR_CON_FRECUENTES_USER} = +comprador, registrado en la corrida) ──────
  test(`TC-B2C29-APP-010 · My Usuals muestra los productos frecuentes de la cuenta [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-010';
    const { home } = await homeConSesion(screen, p, cp, correoDe(testData, 'COMPRADOR_CON_FRECUENTES_USER'), KARL);
    await home.capturarEvidencia(cp, 2, 'Home con la sesión iniciada');
    const carrusel = new MyUsualsCarruselScreen(screen, p);
    expect(await carrusel.llevarAVista(), 'el Home muestra el carrusel My Usuals').toBe(true);
    expect((await carrusel.tarjetas()).length, 'el carrusel trae productos frecuentes').toBeGreaterThan(0);
    await expect(carrusel.verTodos, 'CTA "Ver todos" del carrusel').toBeVisible();
    await carrusel.capturarEvidencia(cp, 4, 'carrusel My Usuals con productos y Ver todos');
    await carrusel.capturarEvidencia(cp);
  });

  test(`TC-B2C29-APP-011 · "Ver todo" de My Usuals abre la colección completa [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-011';
    await homeConSesion(screen, p, cp, correoDe(testData, 'COMPRADOR_CON_FRECUENTES_USER'), KARL);
    const carrusel = new MyUsualsCarruselScreen(screen, p);
    expect(await carrusel.llevarAVista(), 'el Home muestra el carrusel My Usuals').toBe(true);
    const enCarrusel = (await carrusel.tarjetas()).length;
    await carrusel.capturarEvidencia(cp, 4, 'carrusel My Usuals');
    await tol(() => carrusel.verTodos.tap());
    const total = carrusel.totalDeLaColeccion;
    await tol(() => total.waitFor({ state: 'visible', timeout: 30000 }));
    await dormir(2000);
    const n = Number(((await total.getText()) ?? '').replace(/\D/g, ''));
    test.info().annotations.push({ type: 'coleccion', description: `${n} productos en la colección; ${enCarrusel} tarjetas en el carrusel` });
    await carrusel.capturarEvidencia(cp, 6, 'colección completa de productos frecuentes');
    expect(n, 'la colección completa trae productos de la cuenta').toBeGreaterThan(0);
    await carrusel.capturarEvidencia(cp);
  });

  test(`TC-B2C29-APP-012 · "Agregar" en My Usuals suma el producto al carro [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-012';
    const { tabs, home } = await homeConSesion(screen, p, cp, correoDe(testData, 'COMPRADOR_CON_FRECUENTES_USER'), KARL);
    const carrusel = new MyUsualsCarruselScreen(screen, p);
    expect(await carrusel.llevarAVista(), 'el Home muestra el carrusel My Usuals').toBe(true);
    // Un producto del carrusel que todavía ofrezca "Agregar" (sin unidades en el carro).
    let sku: string | undefined;
    let boton: Awaited<ReturnType<MyUsualsCarruselScreen['agregarDeLaTarjeta']>> = null;
    for (let i = 0; i < 6 && !sku; i++) {
      for (const t of await carrusel.skusVisibles()) {
        const b = await carrusel.agregarDeLaTarjeta(t);
        if (b && b.y + b.h < 2000) { sku = t; boton = b; break; }
      }
      if (!sku) await carrusel.avanzar();
    }
    if (!sku) throw new Error('PRECONDICION_NO_DISPONIBLE: ningún producto del carrusel My Usuals ofrece "Agregar" (todos ya están en el carro o sin stock)');
    const antes = (await tabs.unidadesEnElPill().catch(() => null)) ?? 0; // sin pill = carro vacío
    await carrusel.capturarEvidencia(cp, 5, `antes de Agregar (${antes} unidades en el carro)`);
    test.info().annotations.push({ type: 'agregar', description: `SKU ${sku}: botón Agregar de la tarjeta habilitado según el árbol = ${boton!.enabled}` });
    await disp.tocarNodo(boton!);
    await dormir(4000);
    const despues = (await tabs.unidadesEnElPill().catch(() => null)) ?? 0;
    test.info().annotations.push({ type: 'carro', description: `SKU ${sku}: ${antes} → ${despues} unidades` });
    await carrusel.capturarEvidencia(cp, 6, `stepper en el producto, ${despues} unidades en el carro`);
    expect(await carrusel.agregarDeLaTarjeta(sku), 'el producto del carrusel cambia "Agregar" por el stepper').toBeNull();
    expect(despues, 'el contador del carro aumenta en 1').toBe(antes + 1);
    // Deja el carro como estaba.
    await home.botonQuitar(sku!).tap().catch(() => undefined);
    await carrusel.capturarEvidencia(cp);
  });

  // ── Banners con link ───────────────────────────────────────────────────────────────────────
  test(`TC-B2C29-APP-015 · El banner con link redirige a su destino [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-015';
    const { home } = await homeConSesion(screen, p, cp, correoDe(testData, 'USER_AUTH_001'), KARL);
    const banner = new HomeBannerScreen(screen, p);
    await banner.alPrimero();
    await home.capturarEvidencia(cp, 3, 'Home_Banner, primer slide (Ramazzotti, link a /category/bebidas-y-licores)');
    await banner.tocarPrimero();
    await expect(banner.destino(/^Bebidas y Licores$/i), 'navega a /category/bebidas-y-licores').toBeVisible({ timeout: 30000 });
    await dormir(3000);
    expect((await nodos(screen)).some((x) => /error|no encontr|algo sali[oó] mal/i.test(x.label)), 'la página de destino carga sin errores').toBe(false);
    await banner.capturarEvidencia(cp, 4, 'listado Bebidas y Licores');
    await disp.volver();
    await banner.capturarEvidencia(cp);
  });

  // {COMPONENTE_SIN_LINK} = slide de Home_Banner sin «Link destino» (CA8: se muestra pero no es
  // clickable), agregado en Page Designer como 5º slide para la corrida del 2026-12-24.
  test(`TC-B2C29-APP-016 · Un componente sin link no redirige ni genera error [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-016';
    const comp = token(testData, 'COMPONENTE_SIN_LINK')!;
    const { home } = await homeConSesion(screen, p, cp, correoDe(testData, 'USER_AUTH_001'), KARL);
    const banner = new HomeBannerScreen(screen, p);
    const nombres = (await nodos(screen)).map((x) => x.label);
    test.info().annotations.push({ type: 'slides en el árbol', description: nombres.filter((x) => /QA B2C-29|Ramazzotti|As[aá][ií]to|L[áa]cteos|Leches/i.test(x)).join(' | ') });
    // El nombre accesible de los slides no siempre está en el árbol (va desfasado del autoplay): que
    // el 5º slide exista lo prueba el 5º punto del carrusel, que solo aparece con el slide agregado.
    // Sin nombres en el árbol no hay caja del carrusel: se toca su centro (Pixel 4 1080x2280, banner
    // y≈358–798) apenas entra el 5º slide, y se comprueba con la captura que siga siendo el 5º.
    await banner.alSlide(5, 90000);
    await disp.tocar(540, 578);
    const tocado = await banner.activo().catch(() => null);
    test.info().annotations.push({ type: 'slide al tocar', description: String(tocado) });
    await home.capturarEvidencia(cp, 2, `Home_Banner con ${comp} (5º slide) al tocarlo`);
    await dormir(4000);
    await home.capturarEvidencia(cp, 3, `tras tocar ${comp}`);
    const n = await nodos(screen);
    // Sigue en la Home: el selector de entrega del header (solo en la Home) y el carrusel de banners.
    const enHome = (await screen.getByTestId('delivery-open').isVisible().catch(() => false)) && n.some((x) => /^(Ramazzotti Aperitivo|As[aá][ií]to|L[áa]cteos|Leches blancas|QA B2C-29 sin link)$/i.test(x.label));
    const error = n.some((x) => /error|no encontr|algo sali[oó] mal|404/i.test(x.label));
    test.info().annotations.push({ type: 'tras el toque', description: `sigue en la Home: ${enHome}; error: ${error}; textos: ${n.map((x) => x.label).filter(Boolean).slice(0, 25).join(' | ')}` });
    expect(enHome, 'el usuario permanece en la Home (sin navegación)').toBe(true);
    expect(error, 'no se abre una página en blanco ni de error').toBe(false);
    const { textos } = await tol(() => home.recorrer(FIN_DEL_HOME));
    for (const bloque of ['Nuestras marcas', 'Especial Bebidas']) expect(textos.map((x) => x.t), `el resto de la Home sigue visible ("${bloque}")`).toContain(bloque);
    await home.capturarEvidencia(cp);
  });

  test(`TC-B2C29-APP-017 · Un componente con link inexistente lleva a "no encontrado" [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-017';
    await homeConSesion(screen, p, cp, correoDe(testData, 'USER_AUTH_001'), KARL);
    await esperarSenalBm('b2c29-017', `Home_Banner: primer slide con link a ${token(testData, 'COMPONENTE_LINK_INVALIDO')}`);
    let home = await relanzar(screen, p);
    const banner = new HomeBannerScreen(screen, p);
    await banner.alPrimero();
    await home.capturarEvidencia(cp, 2, 'Home con el banner de link inexistente (primer slide)');
    await banner.tocarPrimero();
    await dormir(8000);
    const n = await nodos(screen);
    const textos = n.map((x) => x.label).filter(Boolean);
    test.info().annotations.push({ type: 'destino', description: textos.slice(0, 25).join(' | ') });
    await banner.capturarEvidencia(cp, 4, 'pantalla tras tocar el link inexistente');
    const noEncontrado = textos.some((t) => /no (se )?encontr|no existe|p[aá]gina no|404|sin resultados|no hay productos/i.test(t));
    const conNavegacion = n.some((x) => x.label === 'Volver' || /^tab-/.test(x.id));
    expect(noEncontrado, 'se muestra la página de "no encontrado"').toBe(true);
    expect(conNavegacion, 'con header/navegación disponibles').toBe(true);
    await disp.volver();
    home = await tol(() => new HomeScreen(screen, p).waitUntilReady());
    await expect(home.selectorDeEntrega, 'al volver, la Home carga').toBeVisible({ timeout: 30000 });
    await home.capturarEvidencia(cp, 5, 'de vuelta en la Home');
    await home.capturarEvidencia(cp);
  });

  // ── Skeleton con red lenta ({HERRAMIENTA_PROXY_APP} = throttling del emulador) ─────────────
  test(`TC-B2C29-APP-018 · Skeleton mientras carga la Home [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-018';
    await homeConSesion(screen, p, cp, correoDe(testData, 'USER_AUTH_001'), KARL);
    disp.adbEmu('network delay 800:800');
    disp.adbEmu('network speed edge');
    const cuadros: { png: Buffer; t: number }[] = [];
    try {
      await disp.cerrarApp();
      await disp.abrirApp();
      const t0 = Date.now();
      while (Date.now() - t0 < 150000) {
        cuadros.push({ png: await disp.captura(), t: Date.now() - t0 });
        await dormir(800);
      }
    } finally {
      disp.adbEmu('network delay none');
      disp.adbEmu('network speed full');
    }
    // Por cuadro (medido con la sesión, 2026-12-02): el Home montado tiene la franja del header clara
    // con texto oscuro (la dirección); mientras cargan, los carruseles muestran tarjetas grises
    // (skeleton) que después se reemplazan por los productos. Antes de montar el Home se ve el splash
    // y un loader de pantalla completa (logo), que no cuentan como Home.
    const medir = async (png: Buffer) => {
      const { data, info } = await sharp(png).extract({ left: 0, top: 330, width: 1080, height: 1620 }).raw().toBuffer({ resolveWithObject: true });
      let gris = 0; let color = 0;
      for (let i = 0; i < data.length; i += info.channels) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        if (r > 245 && g > 245 && b > 245) continue;
        if (Math.abs(r - g) < 8 && Math.abs(g - b) < 8 && r > 200) gris++; else color++;
      }
      const tot = info.width * info.height;
      const h = await sharp(png).extract({ left: 0, top: 70, width: 1080, height: 230 }).raw().toBuffer({ resolveWithObject: true });
      let claro = 0; let oscuro = 0;
      for (let i = 0; i < h.data.length; i += h.info.channels) {
        const v = (h.data[i] + h.data[i + 1] + h.data[i + 2]) / 3;
        if (v > 225) claro++; else if (v < 90) oscuro++;
      }
      const ht = h.info.width * h.info.height;
      return { gris: gris / tot, color: color / tot, header: claro / ht > 0.6 && oscuro > 400 };
    };
    const m: { t: number; gris: number; color: number; header: boolean }[] = [];
    for (const c of cuadros) m.push({ t: c.t, ...(await medir(c.png)) });
    const home = m.map((x, i) => ({ ...x, i })).filter((x) => x.header);
    const enBlanco = home.filter((x) => x.gris < 0.01 && x.color < 0.05);
    const maxGris = Math.max(0, ...home.map((x) => x.gris));
    const iSk = home.find((x) => x.gris === maxGris && x.gris >= 0.08)?.i ?? -1;
    const iFin = iSk >= 0 ? (m.findIndex((x, i) => i > iSk && x.header && x.gris < maxGris / 2)) : -1;
    test.info().annotations.push({ type: 'cuadros', description: m.map((x) => `${(x.t / 1000).toFixed(1)}s h=${x.header ? 1 : 0} gris=${(x.gris * 100).toFixed(1)}% color=${(x.color * 100).toFixed(1)}%`).join(' | ') });
    const iPrimero = home[0]?.i ?? -1;
    if (iPrimero >= 0) await guardarCaptura(cuadros[iPrimero].png, cp, p, 2, `primer cuadro con la Home montada (${(m[iPrimero].t / 1000).toFixed(1)} s)`);
    if (iSk >= 0 && iSk !== iPrimero) await guardarCaptura(cuadros[iSk].png, cp, p, 2, `Home cargando con skeleton (${(m[iSk].t / 1000).toFixed(1)} s)`);
    if (iFin >= 0) await guardarCaptura(cuadros[iFin].png, cp, p, 3, `skeleton reemplazado por los componentes (${(m[iFin].t / 1000).toFixed(1)} s)`);
    const errores = (await nodos(screen)).filter((x) => /error|algo sali[oó] mal|intenta (de )?nuevo/i.test(x.label)).map((x) => x.label);
    expect(home.length, 'la Home se monta con la red lenta').toBeGreaterThan(0);
    expect(enBlanco.map((x) => `${(x.t / 1000).toFixed(1)}s`), 'sin pantallas en blanco mientras carga').toEqual([]);
    expect(iSk, 'mientras carga se muestran placeholders tipo skeleton').toBeGreaterThanOrEqual(0);
    expect(iFin, 'cada skeleton se reemplaza por su componente real').toBeGreaterThanOrEqual(0);
    expect(errores, 'sin mensajes de error').toEqual([]);
    await new HomeScreen(screen, p).capturarEvidencia(cp);
  });

  // ── Pull to refresh tras publicar un cambio en el primer banner ───────────────────────────
  test(`TC-B2C29-APP-020 · Pull to refresh recarga la Home con lo publicado [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-020';
    const { home } = await homeConSesion(screen, p, cp, correoDe(testData, 'USER_AUTH_001'), KARL);
    const banner = new HomeBannerScreen(screen, p);
    await banner.alPrimero();
    await home.capturarEvidencia(cp, 3, 'primer banner antes del cambio (Ramazzotti, lleva a Bebidas y Licores)');
    // Paso 4: Negocio publica el cambio (el slide de Carnes pasa a ser el primero).
    await esperarSenalBm('b2c29-020', 'Home_Banner: mover el slide "Asaíto" (link /category/carnes) al primer lugar');
    // Paso 5: pull to refresh desde el inicio de la Home, sin cerrar la app.
    await new MyUsualsCarruselScreen(screen, p).alInicioDelHome();
    const cuadros: Buffer[] = [];
    const gesto = disp.deslizarFijo(540, 900, 540, 1900, 1500, { base: [1080, 2280] });
    for (let i = 0; i < 4; i++) { await dormir(400); cuadros.push(await disp.captura()); }
    await gesto;
    await guardarCaptura(cuadros[2], cp, p, 5, 'durante el gesto de pull to refresh');
    const arbol = JSON.stringify(await screen.viewTree());
    const hayRefresh = /SwipeRefresh|RefreshControl|ProgressBar/i.test(arbol);
    await dormir(6000);
    // Paso 6: el primer banner tiene que ser el publicado: tocarlo lleva a Carnes.
    await banner.alPrimero();
    await home.capturarEvidencia(cp, 6, 'primer banner tras el pull to refresh');
    await banner.tocarPrimero();
    await dormir(6000);
    const destino = (await nodos(screen)).map((x) => x.label).find((t) => /^(Carnes|Bebidas y Licores)$/i.test(t)) ?? '(otro)';
    test.info().annotations.push({ type: 'pull-to-refresh', description: `indicador en el árbol: ${hayRefresh}; el primer banner lleva a: ${destino}` });
    await banner.capturarEvidencia(cp, 7, `destino del primer banner: ${destino}`);
    await disp.volver();
    expect(destino, 'tras el pull to refresh el primer banner muestra el contenido publicado (slide de Carnes)').toMatch(/^Carnes$/i);
    expect(hayRefresh, 'se muestra el indicador de recarga').toBe(true);
    await home.capturarEvidencia(cp);
  });

  // ── Bienvenida_Diamante ("Bienvenido miembro Diamante"), con la vigencia extendida ─────────
  test(`TC-B2C29-APP-019 · Componente solo para logueados [Guest] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-019';
    await esperarSenalBm('b2c29-019', 'Bienvenida_Diamante: Display To extendido y solo Customer Group Registered');
    await asegurarApp(screen);
    // Paso 1-3: como invitado (si quedó una sesión abierta, se cierra).
    let tabs = await sesion(screen, p, cp, correoDe(testData, 'USER_AUTH_001'), KARL);
    await tol(() => tabs.tapCuenta());
    await dormir(2000);
    await tol(() => new MiCuentaScreen(screen, p).cerrarSesion());
    let home = await relanzar(screen, p);
    const invitado = await textosDelHome(home);
    await home.capturarEvidencia(cp, 3, 'Home como invitado (recorrida hasta el final)');
    // Paso 4-5: con sesión.
    tabs = await sesion(screen, p, cp, correoDe(testData, 'USER_AUTH_001'), KARL);
    home = await relanzar(screen, p);
    const logueado = await textosDelHome(home);
    await home.capturarEvidencia(cp, 5, 'Home con sesión (recorrida hasta el final)');
    // Paso 6: al cerrar sesión.
    tabs = await sesion(screen, p, cp, correoDe(testData, 'USER_AUTH_001'), KARL);
    await tol(() => tabs.tapCuenta());
    await dormir(2000);
    await tol(() => new MiCuentaScreen(screen, p).cerrarSesion());
    home = await relanzar(screen, p);
    const otraVez = await textosDelHome(home);
    await home.capturarEvidencia(cp, 6, 'Home tras cerrar sesión (recorrida hasta el final)');
    test.info().annotations.push({ type: 'diamante', description: `invitado=${invitado.some((t) => DIAMANTE.test(t))} logueado=${logueado.some((t) => DIAMANTE.test(t))} tras cerrar=${otraVez.some((t) => DIAMANTE.test(t))}` });
    expect(invitado.some((t) => DIAMANTE.test(t)), 'como invitado no se muestra').toBe(false);
    expect(logueado.some((t) => DIAMANTE.test(t)), 'con sesión iniciada sí se muestra').toBe(true);
    expect(otraVez.some((t) => DIAMANTE.test(t)), 'al cerrar sesión vuelve a ocultarse').toBe(false);
    await home.capturarEvidencia(cp);
  });

  test(`TC-B2C29-APP-008 · Usuario del segmento ve el componente segmentado [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-008';
    await esperarSenalBm('b2c29-008', 'Bienvenida_Diamante: solo Customer Group membresia_diamante (con +noaddress en el grupo)');
    await homeConSesion(screen, p, cp, correoDe(testData, 'COMPRADOR_SEGMENTO_USER'), QA_TESTER);
    const home = await relanzar(screen, p);
    await home.capturarEvidencia(cp, 4, 'Home con la cuenta del segmento');
    const t = await textosDelHome(home);
    await home.capturarEvidencia(cp, 5, 'Home recorrida hasta el final');
    expect(t.some((x) => DIAMANTE.test(x)), 'la Home muestra Bienvenida_Diamante ("Bienvenido miembro Diamante")').toBe(true);
    await home.capturarEvidencia(cp);
  });

  test(`TC-B2C29-APP-009 · Usuario fuera del segmento no ve el componente [Logueado] (${PLATAFORMA})`, { tag: '@otp' }, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-009';
    await homeConSesion(screen, p, cp, correoDe(testData, 'COMPRADOR_FUERA_SEGMENTO_USER'), SEGUNDO);
    const home = await relanzar(screen, p);
    await home.capturarEvidencia(cp, 4, 'Home con la cuenta fuera del segmento');
    const t = await textosDelHome(home);
    await home.capturarEvidencia(cp, 5, 'Home recorrida hasta el final');
    expect(t.some((x) => DIAMANTE.test(x)), 'la Home no muestra Bienvenida_Diamante').toBe(false);
    // Sin espacio vacío: "Contrata la membresía" (antes) y el acordeón de términos (después) siguen.
    const iMem = t.findIndex((x) => /^Contrata la membres[ií]a$/i.test(x));
    const iFin = t.findIndex((x) => FIN_DEL_HOME.test(x));
    expect(iMem >= 0 && iFin > iMem, 'el componente siguiente aparece a continuación del anterior').toBe(true);
    await home.capturarEvidencia(cp);
  });

  // ── Componente programado (de prueba, creado en BM con inicio y fin cercanos) ───────────────
  test(`TC-B2C29-APP-006 · Componente programado aparece en su inicio de vigencia [Guest] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-006';
    const comp = new RegExp(token(testData, 'COMPONENTE_PROGRAMADO')!, 'i');
    const inicio = token(testData, 'FECHA_INICIO_VIGENCIA')!; // hora local de Chile, "YYYY-MM-DD HH:MM:SS"
    const tInicio = new Date(`${inicio.replace(' ', 'T')}-03:00`).getTime();
    await asegurarApp(screen);
    await comoInvitado(screen, p);
    if (Date.now() >= tInicio) throw new Error(`PRECONDICION_NO_DISPONIBLE: la corrida empieza después de ${inicio}`);
    let home = await relanzar(screen, p);
    const antes = await textosDelHome(home);
    await home.capturarEvidencia(cp, 2, `Home antes de ${inicio}`);
    await esperarHasta(new Date(tInicio + 30000).toISOString());
    home = await relanzar(screen, p);
    const despues = await textosDelHome(home);
    await home.capturarEvidencia(cp, 4, `Home después de ${inicio}`);
    test.info().annotations.push({ type: 'vigencia', description: `antes=${antes.some((t) => comp.test(t))} después=${despues.some((t) => comp.test(t))}` });
    expect(antes.some((t) => comp.test(t)), `{COMPONENTE_PROGRAMADO} no se muestra antes de ${inicio}`).toBe(false);
    expect(despues.some((t) => comp.test(t)), `{COMPONENTE_PROGRAMADO} se muestra desde ${inicio}`).toBe(true);
    await home.capturarEvidencia(cp);
  });

  test(`TC-B2C29-APP-007 · Componente programado deja de mostrarse en su fin de vigencia [Guest] (${PLATAFORMA})`, async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C29-APP-007';
    const comp = new RegExp(token(testData, 'COMPONENTE_PROGRAMADO')!, 'i');
    const fin = token(testData, 'FECHA_FIN_VIGENCIA')!;
    const tFin = new Date(`${fin.replace(' ', 'T')}-03:00`).getTime();
    await asegurarApp(screen);
    await comoInvitado(screen, p);
    if (Date.now() >= tFin) throw new Error(`PRECONDICION_NO_DISPONIBLE: la corrida empieza después de ${fin}`);
    // El componente está entre «Contrata la membresía» y el acordeón de términos (el final del Home):
    // se mide el hueco entre el último contenido anterior y el título del acordeón, con y sin él.
    const hueco = async () => {
      const n = (await nodos(screen)).filter((x) => x.y > 260 && x.y < 2150 && !x.id.startsWith('tab-'));
      const f = n.find((x) => FIN_DEL_HOME.test(x.label));
      if (!f) return null;
      const arriba = n.filter((x) => x.y + x.h <= f.y && !comp.test(x.label) && x.h < 1500);
      return f.y - Math.max(...arriba.map((x) => x.y + x.h));
    };
    let home = await relanzar(screen, p);
    const antes = await textosDelHome(home);
    const huecoAntes = await hueco();
    await home.capturarEvidencia(cp, 2, `Home antes de ${fin} (con el componente, final del Home)`);
    await esperarHasta(new Date(tFin + 30000).toISOString());
    home = await relanzar(screen, p);
    const despues = await textosDelHome(home);
    const huecoDespues = await hueco();
    await home.capturarEvidencia(cp, 4, `Home después de ${fin} (final del Home)`);
    test.info().annotations.push({ type: 'hueco', description: `antes=${antes.some((t) => comp.test(t))} después=${despues.some((t) => comp.test(t))}; espacio sobre el acordeón: con el componente ${huecoAntes}px, sin él ${huecoDespues}px` });
    expect(antes.some((t) => comp.test(t)), `{COMPONENTE_PROGRAMADO} se muestra hasta ${fin}`).toBe(true);
    expect(despues.some((t) => comp.test(t)), `{COMPONENTE_PROGRAMADO} deja de mostrarse después de ${fin}`).toBe(false);
    // Sin espacio vacío: el espacio sobre el acordeón sin el componente es el mismo separador que
    // había con él (el componente no deja su alto reservado). 2026-12-25: 121 px y 121 px.
    expect(huecoDespues !== null && huecoAntes !== null && Math.abs(huecoDespues - huecoAntes) <= 20, 'no queda espacio vacío donde estaba').toBe(true);
    await home.capturarEvidencia(cp);
  });
});
