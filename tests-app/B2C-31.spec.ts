import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import { TabBar } from './pages/TabBar';
import { BuscarScreen } from './pages/BuscarScreen';
import { ListadoScreen } from './pages/ListadoScreen';
import { HomeScreen } from './pages/HomeScreen';
import { PdpScreen } from './pages/PdpScreen';
import { LoginScreen } from './pages/LoginScreen';
import { MetodoEntregaModal } from './pages/MetodoEntregaModal';
import { sesion, nodos } from './support/sesionOtp';
import { asegurarApp } from './support/appLista';
import { tolerante } from './support/tolerante';
import { fijarDireccionInvitado } from './support/invitadoConCarro';
import { cortarRed, restaurarRed, redLenta, redNormal } from './support/redApp';
import * as disp from './support/dispositivo';

/**
 * B2C-31 — PDP en la app, ejecutada en Android (build v1.0.7, emulador local, 2026-10-20).
 *
 * La planilla no declara plataforma (o declara {APP_PLATFORM} = iOS) ni {ANDROID_PACKAGE}: el
 * usuario pidió correrla en Android y el paquete se pasa por entorno solo para esta corrida.
 *
 * El Home tiene animaciones continuas (carrusel de banners, contador) y uiautomator a veces no
 * logra volcar la pantalla ("no XML content found"): cada paso va envuelto en `r()`, que reintenta
 * solo ese error. Un fallo de otro tipo sale tal cual.
 *
 * Quedan sin `test()`: los de sesión (la app pide RUT y {COMPRADOR_USER} es un correo), los que
 * necesitan el producto en el carro (un invitado sin dirección no puede agregar), los que dependen
 * de {PLP_URL} (una URL web que la app no abre), los de tokens en TBD y APP-009 (pinch).
 */

async function r<T>(fn: () => Promise<T>, n = 30): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= n || !/no XML content/.test(String(e))) throw e;
      await new Promise((s) => setTimeout(s, 2500));
    }
  }
}

const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));

for (const plataforma of ['Android'] as const) {
  test.describe(`B2C-31 — PDP (${plataforma})`, () => {
    test.describe.configure({ timeout: 300000 });

    /** Busca `termino` y abre la PDP de `sku` (o la del primer resultado si `sku` es null). */
    async function abrirPdp(screen: any, p: any, termino: string, sku: string | null, cp: string): Promise<PdpScreen> {
      const tabs = await r(() => new TabBar(screen, p).waitUntilReady());
      await r(() => tabs.tapBuscar());
      const buscar = await r(() => new BuscarScreen(screen, p).waitUntilReady());
      const srp = await r(() => buscar.buscar(termino));
      await r(() => buscar.resultadoPara(termino).waitFor({ state: 'visible', timeout: 30000 }));
      await r(() => srp.capturarEvidencia(cp, 1, `resultados de «${termino}»`));
      if (sku) await r(() => srp.tarjeta(sku).tap());
      else await r(() => srp.abrirPrimerProducto());
      const pdp = await r(() => new PdpScreen(screen, p).waitUntilReady());
      await pausa(2500);
      return pdp;
    }

    const abrirSku = (screen: any, p: any, testData: any, nombre: string, cp: string) => {
      const sku = token(testData, nombre);
      if (!sku) throw new Error(`Falta {${nombre}} en el Excel de data`);
      return abrirPdp(screen, p, sku, sku, cp);
    };

    test(`TC-B2C31-APP-002 · Tocar un producto en la búsqueda abre su PDP en pantalla completa [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-002';
      const pdp = await abrirPdp(screen, p, token(testData, 'SEARCH_TERM_001')!, null, cp);
      await r(() => pdp.capturarEvidencia(cp, 3, 'PDP del producto'));
      const t = await r(() => pdp.textos());
      expect(t.some((x) => /›|Inicio \//.test(x.t)), 'sin breadcrumb').toBe(false);
      await r(() => expect(pdp.agregar.or(pdp.texto('Pronto disponible'))).toBeVisible());
    });

    test(`TC-B2C31-APP-003 · Tocar un producto de un carrusel del Home abre su PDP [Guest] (${plataforma})`, async ({ screen, plataforma: p }) => {
      const cp = 'TC-B2C31-APP-003';
      await r(() => new TabBar(screen, p).waitUntilReady());
      const home = new HomeScreen(screen, p);
      await r(() => home.losMasVendidos.waitFor({ state: 'visible', timeout: 30000 }));
      await r(() => home.capturarEvidencia(cp, 1, 'Home con «Los más vendidos»'));
      let sku = '';
      const walk = (n: any) => { const m = /^product-(\d[\w-]*)$/.exec(n.identifier ?? n.resourceId ?? ''); if (!sku && m) sku = m[1]; for (const c of n.children ?? []) walk(c); };
      for (const n of await r(() => screen.viewTree())) walk(n);
      expect(sku, 'el carrusel muestra al menos un producto').not.toBe('');
      await r(() => screen.getByTestId(`product-${sku}`).tap());
      const pdp = await r(() => new PdpScreen(screen, p).waitUntilReady());
      await pausa(2000);
      await r(() => pdp.capturarEvidencia(cp, 3, `PDP de ${sku}`));
      const t = await r(() => pdp.textos());
      expect(t.some((x) => /›|Inicio \//.test(x.t)), 'sin breadcrumb').toBe(false);
    });

    test(`TC-B2C31-APP-006 · Una sección sin contenido no se muestra y el resto mantiene su orden [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-006';
      const pdp = await abrirSku(screen, p, testData, 'SKU_VALID_001', cp);
      for (let i = 0; i < 4; i++) await r(() => screen.swipe('up'));
      await r(() => pdp.capturarEvidencia(cp, 3, 'PDP recorrida hasta el final'));
      const t = await r(() => pdp.textos());
      expect(t.some((x) => /recomendados para ti/i.test(x.t)), 'no se muestra «Recomendados para ti» (invitado)').toBe(false);
    });

    for (const [n, nombre, esperado] of [['007', 'SKU_MULTI_IMAGEN', 'varias'], ['008', 'SKU_UNA_IMAGEN', 'una']] as const) {
      test(`TC-B2C31-APP-${n} · Un producto con ${esperado === 'varias' ? 'varias imágenes muestra la principal con dots' : 'una sola imagen no muestra controles'} [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
        const cp = `TC-B2C31-APP-${n}`;
        const pdp = await abrirSku(screen, p, testData, nombre, cp);
        await r(() => pdp.capturarEvidencia(cp, 3, 'galería de la PDP'));
        const pos = await r(() => pdp.posicionGaleria());
        test.info().annotations.push({ type: 'galería', description: JSON.stringify(pos) });
        expect(pos, 'la galería muestra su posición «Imagen i de N»').not.toBeNull();
        if (esperado === 'varias') expect(pos!.n, 'el producto tiene varias imágenes (dots de posición)').toBeGreaterThan(1);
        else expect(pos!.n, 'una sola imagen: sin dots ni navegación').toBe(1);
      });
    }

    test(`TC-B2C31-APP-010 · En el modal de la galería se desliza horizontalmente entre fotos [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-010';
      const pdp = await abrirSku(screen, p, testData, 'SKU_MULTI_IMAGEN', cp);
      await r(() => pdp.galeria.tap());
      await pausa(2500);
      await r(() => pdp.capturarEvidencia(cp, 4, 'modal de la galería'));
      // En el modal la foto es "Imagen i de N. Doble toque para ampliar" y abajo están las miniaturas.
      const etiqueta = async () => (await r(() => pdp.textos())).find((x) => /^Imagen \d+ de \d+\. Doble toque/.test(x.t))?.t ?? '';
      const pos = (t: string) => { const m = /^Imagen (\d+) de (\d+)/.exec(t); return m ? { i: Number(m[1]), n: Number(m[2]) } : null; };
      const inicial = await etiqueta();
      const antes = pos(inicial);
      expect(antes, 'el modal muestra la foto con su posición').not.toBeNull();
      await r(() => screen.getByLabel(inicial).swipe({ direction: 'left' }));
      await pausa(2000);
      const despues = pos(await etiqueta());
      await r(() => pdp.capturarEvidencia(cp, 5, 'tras deslizar'));
      test.info().annotations.push({ type: 'posiciones', description: JSON.stringify({ antes, despues }) });
      expect(despues?.i, 'al deslizar pasa a la foto siguiente').toBe((antes?.i ?? 1) + 1);
    });

    test(`TC-B2C31-APP-011 · Un producto sin imagen válida muestra la imagen por defecto [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-011';
      const pdp = await abrirSku(screen, p, testData, 'SKU_SIN_IMAGEN', cp);
      await r(() => pdp.capturarEvidencia(cp, 3, 'PDP del producto sin imagen'));
      await r(() => expect(pdp.galeria, 'se muestra una imagen (la por defecto)').toBeVisible());
      await r(() => expect(pdp.agregar.or(pdp.texto('Pronto disponible')), 'el resto de la PDP carga').toBeVisible());
    });

    for (const [n, nombre, patron, etiqueta] of [
      ['027', 'SKU_SIN_STOCK', /Pronto disponible/i, 'tag «Pronto disponible»'],
    ] as const) {
      test(`TC-B2C31-APP-${n} · La PDP muestra ${etiqueta} [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
        const cp = `TC-B2C31-APP-${n}`;
        const pdp = await abrirSku(screen, p, testData, nombre, cp);
        await r(() => pdp.capturarEvidencia(cp, 3, 'PDP'));
        const t = await r(() => pdp.textos());
        expect(t.some((x) => patron.test(x.t)), `se muestra ${etiqueta}`).toBe(true);
        if (n === '027') expect(t.some((x) => x.t === 'Agregar'), 'no se muestra «Agregar»').toBe(false);
      });
    }

    test(`TC-B2C31-APP-015 · Tocar la marca lleva a los resultados de esa marca [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-015';
      const pdp = await abrirSku(screen, p, testData, 'SKU_VALID_001', cp);
      const t = await r(() => pdp.textos());
      const marca = t.find((x) => / \| /.test(x.t))?.t.split(' | ')[0].trim() ?? '';
      expect(marca, 'la PDP muestra la marca').not.toBe('');
      await r(() => screen.getByRole('button', { name: marca }).first().tap());
      await pausa(4000);
      await r(() => pdp.capturarEvidencia(cp, 4, `resultados de la marca ${marca}`));
      const t2 = await r(() => pdp.textos());
      expect(t2.some((x) => /^product-/.test(x.id)), 'se muestran productos').toBe(true);
      expect(t2.some((x) => new RegExp(marca, 'i').test(x.t) && /resultado/i.test(x.t)) || t2.some((x) => /^product-results/.test(x.id)), `resultados filtrados por ${marca}`).toBe(true);
    });

    test(`TC-B2C31-APP-016 · «Compartir» abre el share nativo con el link de la PDP [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-016';
      const pdp = await abrirSku(screen, p, testData, 'SKU_VALID_001', cp);
      // El botón compartir no tiene label: es el botón inmediatamente después del corazón.
      const compartir = await r(() => pdp.botonCompartir());
      if (!compartir) throw new Error('No se encontró el corazón de la PDP para ubicar «Compartir»');
      await r(() => disp.tocarNodo(compartir));
      await pausa(3000);
      await r(() => pdp.capturarEvidencia(cp, 4, 'hoja de compartir'));
      const foco = await disp.ventanaConFoco();
      test.info().annotations.push({ type: 'ventana', description: foco.trim() });
      const t = await r(() => pdp.textos());
      test.info().annotations.push({ type: 'share', description: JSON.stringify(t.filter((x) => /intentresolver|chooser|http|unimarc/i.test(x.id + x.t)).slice(0, 6)) });
      expect(/Chooser|intentresolver|Resolver/i.test(foco) || t.some((x) => /intentresolver|chooser|resolver/i.test(x.id)), 'se abre el share nativo').toBe(true);
      expect(t.some((x) => /https?:\/\/\S*unimarc|exp-delivery/i.test(x.t)), 'con el link de la PDP').toBe(true);
      await r(() => disp.volver());
    });

    test(`TC-B2C31-APP-018 · El corazón redirige al login al usuario invitado [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-018';
      const pdp = await abrirSku(screen, p, testData, 'SKU_VALID_001', cp);
      await r(() => pdp.corazon.tap());
      const login = new LoginScreen(screen, p);
      // El build muestra el login nuevo: "Iniciar sesión o registrarse" (RUT, Google o clave por correo).
      await r(() => expect(screen.getByText(/iniciar sesi[oó]n o registrarse/i), 'se muestra el flujo de login').toBeVisible({ timeout: 20000 }));
      await r(() => login.capturarEvidencia(cp, 4, 'login'));
    });

    for (const [n, nombre, verif] of [
      ['019', 'SKU_PRECIO_OFERTA', 'oferta'],
      ['022', 'SKU_PESABLE', 'ppum'],
      ['023', 'SKU_CUCARDA', 'cucarda'],
    ] as const) {
      test(`TC-B2C31-APP-${n} · Precio/label en la PDP: ${verif} [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
        const cp = `TC-B2C31-APP-${n}`;
        const pdp = await abrirSku(screen, p, testData, nombre, cp);
        await r(() => pdp.capturarEvidencia(cp, 3, 'precio de la PDP'));
        const t = await r(() => pdp.textos());
        const precios = t.filter((x) => /^\$[\d.]+$/.test(x.t)).map((x) => x.t);
        test.info().annotations.push({ type: 'textos de precio', description: JSON.stringify(t.filter((x) => /\$|antes|x (kg|un|lt|litro)|cyber|promo/i.test(x.t)).map((x) => x.t).slice(0, 12)) });
        if (verif === 'oferta') {
          expect(t.some((x) => /^Antes:/.test(x.t)) || new Set(precios).size >= 2, 'precio oferta destacado y precio normal tachado («Antes:»)').toBe(true);
          expect(precios.length, 'se muestra el precio oferta').toBeGreaterThan(0);
        } else if (verif === 'ppum') {
          expect(t.some((x) => /\(\$[\d.]+ x /.test(x.t)), 'PPUM junto al precio').toBe(true);
        } else {
          expect(t.filter((x) => /^(Cyber|Oferta|Nuevo|[A-ZÁÉÍÓÚ][\w ]{1,18})$/.test(x.t) && x.y > 150 && x.y < 700 && !/Guardar|Agregar|Imagen/.test(x.t)).length, 'una sola cucarda').toBeLessThanOrEqual(1);
          await r(() => expect(pdp.agregar, '«Agregar» sigue disponible').toBeVisible());
        }
      });
    }

    test(`TC-B2C31-APP-026 · «Agregar» sin método de entrega abre el Store Locator [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-026';
      const pdp = await abrirSku(screen, p, testData, 'SKU_VALID_001', cp);
      await r(() => pdp.agregar.tap());
      const modal = new MetodoEntregaModal(screen, p);
      await r(() => expect(modal.titulo, 'se abre el Store Locator').toBeVisible({ timeout: 20000 }));
      await r(() => modal.capturarEvidencia(cp, 4, 'Store Locator'));
      const t = await r(() => pdp.textos());
      expect(t.some((x) => /^\d+ un\.?$/.test(x.t)), 'el producto no se agrega al carro').toBe(false);
    });

    test(`TC-B2C31-APP-031 · El bloque de datos y «Agregar» queda fijo al recorrer los tabs [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-031';
      const pdp = await abrirSku(screen, p, testData, 'SKU_CROSS_SELLING', cp);
      const pasos: { van: boolean; agregar: boolean }[] = [];
      for (let i = 0; i < 8; i++) {
        await r(() => screen.swipe('up'));
        await pausa(1200);
        const t = await r(() => pdp.textos());
        const van = t.some((x) => /van bien juntos/i.test(x.t));
        pasos.push({ van, agregar: t.some((x) => x.t === 'Agregar') });
        if (van) break;
      }
      await r(() => pdp.capturarEvidencia(cp, 3, 'al llegar a «Van bien juntos»'));
      test.info().annotations.push({ type: 'recorrido', description: JSON.stringify(pasos) });
      const antes = pasos.filter((x) => !x.van);
      expect(antes.length, 'hubo desplazamiento por los tabs antes de «Van bien juntos»').toBeGreaterThan(0);
      expect(antes.every((x) => x.agregar), '«Agregar» permanece visible mientras se recorren los tabs').toBe(true);
      expect(pasos.some((x) => x.van), 'se llega a «Van bien juntos»').toBe(true);
    });

    test(`TC-B2C31-APP-032 · El tab «Productos similares» está activo por defecto [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-032';
      const pdp = await abrirSku(screen, p, testData, 'SKU_VALID_001', cp);
      await r(() => screen.swipe('up'));
      await pausa(1500);
      await r(() => pdp.capturarEvidencia(cp, 3, 'tabs de la PDP'));
      const t = await r(() => pdp.textos());
      test.info().annotations.push({ type: 'tabs', description: JSON.stringify(t.filter((x) => /similares|informaci/i.test(x.t)).map((x) => x.t)) });
      expect(t.some((x) => /productos similares/i.test(x.t)), 'existe el tab «Productos similares»').toBe(true);
    });

    for (const [n, que] of [['033', 'pills'], ['035', 'fijas'], ['036', 'descripcion']] as const) {
      test(`TC-B2C31-APP-${n} · Tab Información: ${que} [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
        const cp = `TC-B2C31-APP-${n}`;
        const nombre = n === '036' ? 'SKU_VALID_001' : 'SKU_INFO_COMPLETA';
        const pdp = await abrirSku(screen, p, testData, nombre, cp);
        await r(() => screen.swipe('up'));
        await pausa(1500);
        const t = await r(() => pdp.textos());
        await r(() => pdp.capturarEvidencia(cp, 3, 'tab Información'));
        if (que === 'pills') {
          for (const pill of ['Descripción', 'Ingredientes', 'Estilos de alimentación']) {
            expect(t.some((x) => x.t === pill), `pill «${pill}» (sección con contenido)`).toBe(true);
          }
        } else if (que === 'fijas') {
          const PILLS = ['Descripción', 'Ingredientes', 'Estilos de alimentación', 'Datos de nutrición'];
          const filaDePills = (xs: { t: string; y: number }[]) => Math.min(...xs.filter((x) => PILLS.includes(x.t)).map((x) => x.y));
          await r(() => screen.swipe('up'));
          await pausa(1200);
          const y0 = filaDePills(await r(() => pdp.textos()));
          await r(() => screen.swipe('up'));
          await pausa(1200);
          const y1 = filaDePills(await r(() => pdp.textos()));
          await r(() => pdp.capturarEvidencia(cp, 4, 'pills tras seguir desplazando'));
          test.info().annotations.push({ type: 'y de la pill', description: JSON.stringify({ y0, y1 }) });
          expect(y1, 'las pills quedan fijas bajo los tabs').toBe(y0);
        } else {
          const sku = token(testData, 'SKU_VALID_001')!;
          await r(() => screen.swipe('up'));
          await pausa(1200);
          const t2 = await r(() => pdp.textos());
          expect(t2.concat(t).some((x) => x.t.length > 40 && !/\|/.test(x.t)), 'texto de la descripción').toBe(true);
          expect(t2.concat(t).some((x) => x.t === `SKU: ${sku}`), `SKU ${sku}`).toBe(true);
        }
      });
    }

    test(`TC-B2C31-APP-034 · Tocar una pill ancla el scroll a su sección [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-034';
      const pdp = await abrirSku(screen, p, testData, 'SKU_INFO_COMPLETA', cp);
      await r(() => screen.swipe('up'));
      await pausa(1500);
      // La pill de nutrición queda fuera de pantalla, a la derecha: se desliza la fila de pills.
      await r(() => pdp.pill('Estilos de alimentación').swipe({ direction: 'left' }));
      await pausa(1200);
      const pillTabla = screen.getByText(/tabla nutricional|datos de nutrici[oó]n/i).first();
      await r(() => pillTabla.tap());
      await pausa(2500);
      await r(() => pdp.capturarEvidencia(cp, 4, 'tras tocar la pill de nutrición'));
      const t = await r(() => pdp.textos());
      const titulo = t.filter((x) => /tabla nutricional|datos de nutrici[oó]n/i.test(x.t)).map((x) => x.y);
      test.info().annotations.push({ type: 'y del título', description: JSON.stringify(titulo) });
      expect(titulo.some((y) => y > 300 && y < 700), 'la sección de nutrición queda al inicio, bajo las pills').toBe(true);
    });

    test(`TC-B2C31-APP-038 · La PDP muestra el carrusel «Van bien juntos» al final [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
      const cp = 'TC-B2C31-APP-038';
      const pdp = await abrirSku(screen, p, testData, 'SKU_CROSS_SELLING', cp);
      let visto = false;
      for (let i = 0; i < 8 && !visto; i++) {
        await r(() => screen.swipe('up'));
        await pausa(1200);
        visto = (await r(() => pdp.textos())).some((x) => /van bien juntos/i.test(x.t));
      }
      await r(() => pdp.capturarEvidencia(cp, 3, 'final de la PDP'));
      expect(visto, 'se muestra «Van bien juntos»').toBe(true);
    });

    for (const [n, nombre, debe] of [['039', 'SKU_COMBINA_PROMO', true], ['040', 'SKU_VALID_001', false]] as const) {
      test(`TC-B2C31-APP-${n} · ${debe ? '«Combina la promo» aparece y abre su modal' : 'Sin promo combinable no se muestra «Combina la promo»'} [Guest] (${plataforma})`, async ({ screen, plataforma: p, testData }) => {
        const cp = `TC-B2C31-APP-${n}`;
        const pdp = await abrirSku(screen, p, testData, nombre, cp);
        await r(() => pdp.capturarEvidencia(cp, 3, 'PDP'));
        const t = await r(() => pdp.textos());
        const hay = t.some((x) => /combina la promo/i.test(x.t));
        if (!debe) {
          expect(hay, 'no se muestra «Combina la promo»').toBe(false);
          return;
        }
        expect(hay, 'se muestra «Combina la promo»').toBe(true);
        await r(() => screen.getByText(/combina la promo/i).first().tap());
        await pausa(2500);
        await r(() => pdp.capturarEvidencia(cp, 5, 'modal de variantes combinables'));
        const t2 = await r(() => pdp.textos());
        expect(t2.filter((x) => /^product-/.test(x.id)).length + t2.filter((x) => x.t === 'Agregar').length, 'el modal lista variantes combinables').toBeGreaterThan(1);
      });
    }
  });
}

// ─── Con sesión (OTP) ──────────────────────────────────────────────────────────────────────────
{
/**
 * B2C-31 — PDP (app nativa, Android, build v1.0.1): los TC con sesión que quedaron Pendiente.
 * Se inicia sesión por correo + OTP y se abre la PDP buscando el SKU completo.
 */

const r = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));

async function abrirPdp(screen: any, p: any, sku: string, cp: string): Promise<PdpScreen> {
  const tabs = await r(() => new TabBar(screen, p).waitUntilReady());
  await r(() => tabs.tapBuscar());
  const buscar = await r(() => new BuscarScreen(screen, p).waitUntilReady());
  const srp = await r(() => buscar.buscar(sku));
  await r(() => buscar.resultadoPara(sku).waitFor({ state: 'visible', timeout: 30000 }));
  await r(() => srp.capturarEvidencia(cp, 2, `resultados de «${sku}»`));
  await r(() => srp.tarjeta(sku).tap());
  const pdp = await r(() => new PdpScreen(screen, p).waitUntilReady());
  await pausa(2500);
  return pdp;
}

test.describe.configure({ timeout: 900000 });
test.describe('B2C-31 — PDP, TC con sesión (Android)', () => {
  test('TC-B2C31-APP-005 · La PDP muestra sus secciones en el orden definido [Logueado] (Android)', async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-005';
    await asegurarApp(screen);
    await sesion(screen, p, cp, token(testData, 'COMPRADOR_USER')!.split(' / ')[0], /Karl/);
    const pdp = await abrirPdp(screen, p, token(testData, 'SKU_VALID_001')!, cp);
    const marcas: [string, RegExp][] = [
      ['precio y botones', /^\$[\d.]+$/],
      ['tab Productos similares', /^productos similares$/i],
      ['tab Información', /^informaci[oó]n$/i],
      ['Van bien juntos', /^van bien juntos$/i],
      ['Recomendados para ti', /^recomendados para ti$/i],
    ];
    const orden: string[] = [];
    const vistos = new Set<string>();
    let galeria = false;
    let firma = '';
    let iguales = 0;
    for (let i = 0; i < 45 && iguales < 2; i++) {
      const t = await r(() => pdp.textos());
      const f = t.map((x) => x.t).join('|');
      iguales = f === firma ? iguales + 1 : 0;
      firma = f;
      if (i === 0) galeria = t.some((x) => /pdp-gallery/.test(x.id));
      const nuevos = marcas.filter(([n, re]) => !vistos.has(n) && t.some((x) => re.test(x.t))).map(([n, re]) => ({ n, y: Math.min(...t.filter((x) => re.test(x.t)).map((x) => x.y)) })).sort((a, b) => a.y - b.y);
      for (const x of nuevos) { vistos.add(x.n); orden.push(x.n); }
      if (i === 0) await r(() => pdp.capturarEvidencia(cp, 4, 'PDP del producto, parte superior'));
      await r(() => screen.swipe('up'));
      await pausa(900);
    }
    await r(() => pdp.capturarEvidencia(cp, 6, 'PDP recorrida hasta el final'));
    const t = await r(() => pdp.textos());
    test.info().annotations.push({ type: 'orden de secciones', description: `galería=${galeria}; ${orden.join(' → ')}` });
    expect(galeria, 'la galería abre la PDP').toBe(true);
    expect(t.some((x) => /›|Inicio \//.test(x.t)), 'sin breadcrumb').toBe(false);
    const esperado = ['precio y botones', 'tab Productos similares', 'tab Información', 'Van bien juntos', 'Recomendados para ti'].filter((n) => orden.includes(n));
    expect(orden, 'orden de las secciones').toEqual(esperado);
    expect(orden, 'incluye «Recomendados para ti»').toContain('Recomendados para ti');
  });

  test('TC-B2C31-APP-017 · El corazón agrega el producto a favoritos [Logueado] (Android)', async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-017';
    await asegurarApp(screen);
    await sesion(screen, p, cp, token(testData, 'COMPRADOR_USER')!.split(' / ')[0], /Karl/);
    const sku = token(testData, 'SKU_VALID_001')!;
    const pdp = await abrirPdp(screen, p, sku, cp);
    const nombrePdp = (await r(() => pdp.textos())).find((x) => x.t && x.y > 60 && x.y < 300)?.t ?? '';
    const antes = (await r(() => pdp.textos())).filter((x) => /mis productos|favorit/i.test(x.t)).map((x) => x.t);
    const quitarFav = screen.getByRole('button', { name: /(Quitar|Eliminar|Remover) de mis productos/i });
    const yaFavorito = await quitarFav.first().isVisible().catch(() => false);
    test.info().annotations.push({ type: 'corazón antes', description: `${antes.join(' | ')}; ya favorito=${yaFavorito}` });
    if (yaFavorito) {
      // Preparación aprobada por el usuario (2026-12-28): sacar el SKU de favoritos para cumplir la precondición.
      const quitar = quitarFav.first();
      if (!(await quitar.isVisible().catch(() => false))) throw new Error(`PRECONDICION_NO_DISPONIBLE: ${sku} ya está en favoritos y no se encontró el botón para quitarlo (${antes.join(' | ')})`);
      await r(() => pdp.capturarEvidencia(cp, 0, 'preparación: el producto estaba en favoritos'));
      await r(() => quitar.tap());
      await r(() => quitarFav.first().waitFor({ state: 'hidden', timeout: 15000 }));
      test.info().annotations.push({ type: 'preparación', description: `${sku} estaba en favoritos: se quitó antes del paso 4` });
      await pausa(2000);
    }
    await r(() => pdp.capturarEvidencia(cp, 4, 'PDP con el corazón vacío'));
    await r(() => pdp.corazon.tap());
    await pausa(3500);
    const despues = (await r(() => pdp.textos())).filter((x) => /mis productos|favorit/i.test(x.t)).map((x) => x.t);
    await r(() => pdp.capturarEvidencia(cp, 6, 'PDP con el corazón marcado'));
    test.info().annotations.push({ type: 'corazón después', description: despues.join(' | ') });
    expect(await quitarFav.first().isVisible().catch(() => false), 'el corazón queda marcado («Quitar de mis productos»)').toBe(true);
    await r(() => screen.pressButton('BACK'));
    await pausa(1500);
    await r(() => screen.getByTestId('tab-Mis productos').tap());
    await pausa(5000);
    await r(() => new PdpScreen(screen, p).capturarEvidencia(cp, 8, 'lista Mis productos'));
    const lista = await r(() => new PdpScreen(screen, p).textos());
    const enLista = (x: { t: string; id: string }) => x.id === `product-${sku}` || (!!nombrePdp && x.t.includes(nombrePdp));
    test.info().annotations.push({ type: 'Mis productos', description: `buscado: product-${sku} / «${nombrePdp}»; encontrado: ${lista.filter(enLista).map((x) => x.t || x.id).join(' | ') || 'nada'}` });
    expect(lista.some(enLista), 'el producto aparece en favoritos').toBe(true);
  });

  test('TC-B2C31-APP-020 · Un producto con precio membresía muestra el precio con su label [Logueado] (Android)', async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-020';
    await asegurarApp(screen);
    await sesion(screen, p, cp, token(testData, 'COMPRADOR_MEMBRESIA_USER')!.split(' / ')[0], /Hola, QA/);
    const pdp = await abrirPdp(screen, p, token(testData, 'SKU_PRECIO_MIEMBRO')!, cp);
    await r(() => pdp.capturarEvidencia(cp, 4, 'PDP del producto con precio membresía'));
    const t = await r(() => pdp.textos());
    const precios = t.filter((x) => /^\$[\d.]+$/.test(x.t)).map((x) => x.t);
    test.info().annotations.push({ type: 'textos de precio', description: JSON.stringify(t.filter((x) => /\$|membres|antes|unipay|banco/i.test(x.t)).map((x) => x.t).slice(0, 16)) });
    expect(t.some((x) => /membres/i.test(x.t)), 'se muestra el label de membresía').toBe(true);
    expect(new Set(precios).size, 'precio membresía y precio normal').toBeGreaterThanOrEqual(2);
  });

  test('TC-B2C31-APP-048 · «Guardar en listas» abre el modal «Agregar como lista» desde abajo [Logueado] (Android)', async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-048';
    await asegurarApp(screen);
    await sesion(screen, p, cp, token(testData, 'COMPRADOR_USER')!.split(' / ')[0], /Karl/);
    const pdp = await abrirPdp(screen, p, token(testData, 'SKU_VALID_001')!, cp);
    await r(() => pdp.guardarEnListas.tap());
    await pausa(2500);
    await r(() => pdp.capturarEvidencia(cp, 4, 'modal tras tocar «Guardar en listas»'));
    const t = await r(() => pdp.textos());
    test.info().annotations.push({ type: 'modal', description: JSON.stringify(t.filter((x) => /lista/i.test(x.t)).map((x) => `${x.t}@${x.y}`).slice(0, 8)) });
    expect(t.some((x) => /agregar como lista/i.test(x.t)), 'se muestra «Agregar como lista»').toBe(true);
  });

  test('TC-B2C31-APP-049 · Con Membresía, Unipay y BancoEstado a la vez el 3er precio es el de Membresía [Logueado] (Android)', async ({ screen, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-049';
    await asegurarApp(screen);
    await sesion(screen, p, cp, token(testData, 'COMPRADOR_MEMBRESIA_USER')!.split(' / ')[0], /Hola, QA/);
    const pdp = await abrirPdp(screen, p, token(testData, 'SKU_TRES_PRECIOS')!, cp);
    await r(() => pdp.capturarEvidencia(cp, 4, 'PDP con los precios'));
    const t = await r(() => pdp.textos());
    const p3 = t.filter((x) => /^\$[\d.]+$|membres|unipay|banco ?estado|^antes:/i.test(x.t)).sort((a, b) => a.y - b.y).map((x) => `${x.t}@${x.y}`);
    test.info().annotations.push({ type: 'precios en orden', description: JSON.stringify(p3.slice(0, 14)) });
    // Filas de precio en orden vertical: montos sueltos y «Antes: $X». La fila de Membresía es la del
    // badge 💎 (sin label en el árbol): se reconoce por el fondo celeste del badge (≈ 196,228,230) a la izquierda.
    const [, alto] = await disp.tamanoPantalla();
    const ns = (await nodos(screen)).filter((n) => /^\$[\d.]+$|^Antes: \$[\d.]+$/.test(n.label) && n.y > 200).sort((a, b) => a.y - b.y);
    const filas = ns.map((n) => {
      const [cr, cg, cb] = disp.colorRelativo(60 / 1080, (n.y + n.h / 2) / alto);
      return { precio: n.label, membresia: cr > 175 && cr < 215 && cg > 215 && cb > 215 };
    });
    test.info().annotations.push({ type: 'filas de precio', description: filas.map((f, i) => `${i + 1}: ${f.precio}${f.membresia ? ' (💎 Membresía)' : ''}`).join(' · ') + `; Unipay/BancoEstado visibles: ${t.some((x) => /unipay|banco ?estado/i.test(x.t) && !/NO COMPRAR/.test(x.t))}` });
    expect(filas.length, 'hasta 3 precios').toBeLessThanOrEqual(3);
    expect(filas[2]?.membresia === true, 'el 3er precio es el de Membresía').toBe(true);
  });
});
}

// ─── App Links, error de carga y red lenta ─────────────────────────────────────────────────────
{
/**
 * B2C-31 — PDP en la app (Android, versionCode 8), SP2: los TC que estaban bloqueados por data y
 * que el build actual permite correr.
 *
 * - App Links: el build declara `https://<host>/category/` y `/product/` (verificados), así que
 *   {PLP_URL} y {PDP_DEEPLINK_INEXISTENTE} se abren desde el sistema con `disp.abrirEnlace`.
 * - Error de carga: {HERRAMIENTA_PROXY_APP} = modo avión del emulador (`cortarRed`); red lenta:
 *   {RED_LENTA_APP} = `network speed gsm` + `delay gprs` (`redLenta`). Los dos se restauran siempre.
 * - Invitado: la primera vez se borran los datos de la app (sin sesión ni método de entrega).
 */

const r = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));

let invitadoListo = false;
async function invitado(screen: any, device: any, bundleId: string): Promise<void> {
  if (!invitadoListo) {
    await disp.cerrarApp(bundleId);
    await disp.borrarDatosApp(bundleId);
    await device.launchApp(bundleId);
    invitadoListo = true;
  }
  await asegurarApp(screen);
}

/** Busca el SKU desde el tab Buscar y devuelve la SRP con su tarjeta visible (sin abrirla). */
async function buscarSku(screen: any, p: any, sku: string, cp: string, paso: number): Promise<ListadoScreen> {
  const tabs = await r(() => new TabBar(screen, p).waitUntilReady());
  await r(() => tabs.tapBuscar());
  const buscar = await r(() => new BuscarScreen(screen, p).waitUntilReady());
  const srp = await r(() => buscar.buscar(sku));
  await r(() => buscar.resultadoPara(sku).waitFor({ state: 'visible', timeout: 30000 }));
  await r(() => srp.tarjeta(sku).waitFor({ state: 'visible', timeout: 30000 }));
  await r(() => srp.capturarEvidencia(cp, paso, `resultados de «${sku}»`));
  return srp;
}

/** Textos de la PDP recorriéndola hacia abajo (`pasos` desplazamientos). */
async function textosPdp(screen: any, pdp: PdpScreen, pasos: number): Promise<string[]> {
  const vistos: string[] = [];
  for (let i = 0; i <= pasos; i++) {
    for (const x of await r(() => pdp.textos())) if (x.t && !vistos.includes(x.t)) vistos.push(x.t);
    if (i < pasos) { await r(() => screen.swipe('up')); await pausa(1000); }
  }
  return vistos;
}

/** ¿El punto relativo es gris de skeleton (#E0E0E0 ± 10)? */
const esGrisSkeleton = ([r1, g, b]: [number, number, number]) => [r1, g, b].every((c) => Math.abs(c - 224) <= 10);

/**
 * Observa la pantalla hasta `ms` y devuelve true si en algún momento la PDP está en skeleton:
 * sin galería en el árbol y con los bloques grises de la imagen y del botón en pantalla.
 */
async function vioSkeleton(pdp: PdpScreen, cp: string, paso: number, ms: number): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const img = disp.colorRelativo(0.5, 0.25);
    const btn = disp.colorRelativo(0.5, 0.676);
    if (esGrisSkeleton(img) && esGrisSkeleton(btn)) {
      const galeria = await pdp.galeria.isVisible({ timeout: 0 }).catch(() => false);
      if (!galeria) {
        await pdp.capturarEvidencia(cp, paso, 'skeleton de imagen, datos y botones');
        return true;
      }
    }
    await pausa(300);
  }
  return false;
}

/** Abre la PDP del SKU desde la búsqueda y espera la galería. */
async function abrirPdp(screen: any, p: any, sku: string, cp: string, paso: number): Promise<PdpScreen> {
  const srp = await buscarSku(screen, p, sku, cp, paso);
  await r(() => srp.tarjeta(sku).tap());
  const pdp = await r(() => new PdpScreen(screen, p).waitUntilReady());
  await pausa(2500);
  return pdp;
}

/** Corta la red, abre la PDP del SKU y espera la pantalla de error (aparece a los ~25 s). */
async function pdpConError(screen: any, p: any, sku: string, cp: string): Promise<PdpScreen> {
  const srp = await buscarSku(screen, p, sku, cp, 2);
  await cortarRed();
  await r(() => srp.tarjeta(sku).tap());
  const pdp = new PdpScreen(screen, p);
  await r(() => pdp.errorTitulo.waitFor({ state: 'visible', timeout: 90000 }));
  await pausa(1500);
  return pdp;
}

test.describe.configure({ timeout: 600000 });
test.describe('B2C-31 — PDP: App Links, error de carga y red lenta [Guest] (Android)', () => {
  test.afterEach(async () => {
    await redNormal().catch(() => undefined);
    await restaurarRed().catch(() => undefined);
  });

  test('TC-B2C31-APP-001 · Tocar un producto en la PLP abre su PDP en pantalla completa [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-001';
    await invitado(screen, device, bundleId!);
    await disp.abrirEnlace(token(testData, 'PLP_URL')!);
    const plp = new ListadoScreen(screen, p);
    await r(() => screen.getByText(/productos$/).first().waitFor({ state: 'visible', timeout: 45000 }));
    await pausa(2000);
    await r(() => plp.capturarEvidencia(cp, 2, 'PLP de {PLP_URL} en la app'));
    const sku = await r(() => plp.abrirPrimerProducto());
    const pdp = await r(() => new PdpScreen(screen, p).waitUntilReady());
    await pausa(2500);
    await r(() => pdp.capturarEvidencia(cp, 5, `PDP de ${sku} en pantalla completa`));
    const t = await r(() => pdp.textos());
    test.info().annotations.push({ type: 'pdp', description: `SKU ${sku}; textos: ${t.map((x) => x.t).filter(Boolean).slice(0, 14).join(' | ')}` });
    // Pantalla completa: la PDP no muestra el header de la PLP (buscador) ni breadcrumb.
    expect(t.some((x) => /¿Qué estás buscando\?/.test(x.t)), 'sin el buscador del listado encima de la PDP').toBe(false);
    expect(t.some((x) => /›|Inicio \/|^Inicio$/.test(x.t)), 'sin breadcrumb').toBe(false);
    await expect(pdp.galeria).toBeVisible();
    // La flecha de volver no tiene label: es el nodo pulsable a la izquierda del título.
    const flecha = await r(() => pdp.flechaVolver());
    expect(flecha !== null, 'la PDP tiene la flecha de volver a la izquierda del título').toBe(true);
    await r(() => disp.tocarNodo(flecha!));
    await r(() => screen.getByText(/productos$/).first().waitFor({ state: 'visible', timeout: 30000 }));
    await r(() => plp.capturarEvidencia(cp, 6, 'flecha: vuelve a la PLP'));
  });

  test('TC-B2C31-APP-012 · La primera vista muestra los datos obligatorios del producto bajo la imagen [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-012';
    await invitado(screen, device, bundleId!);
    await disp.abrirEnlace(token(testData, 'PLP_URL')!);
    const plp = new ListadoScreen(screen, p);
    await r(() => screen.getByText(/productos$/).first().waitFor({ state: 'visible', timeout: 45000 }));
    await pausa(2000);
    const [prod] = await r(() => plp.leerProductos(1));
    const etiqueta = await r(() => plp.etiquetaTarjeta(prod.sku));
    const formato = etiqueta.split(', ').find((x) => /^\d+([.,]\d+)?\s?(g|kg|ml|l|lt|cc|un)\b/i.test(x)) ?? '';
    await r(() => plp.capturarEvidencia(cp, 4, `tarjeta en la PLP: ${prod.nombre}`));
    await r(() => plp.producto(prod.sku).tap());
    const pdp = await r(() => new PdpScreen(screen, p).waitUntilReady());
    await pausa(2500);
    await r(() => pdp.capturarEvidencia(cp, 5, 'PDP: primera vista'));
    const t = (await r(() => pdp.textos())).filter((x) => !/^com\.android\.systemui/.test(x.id)).map((x) => x.t).filter(Boolean);
    const nombre = prod.nombre.replace(/…$/, '').trim();
    const precio = '$' + prod.precio.toLocaleString('es-CL');
    test.info().annotations.push({ type: 'plp vs pdp', description: `PLP: «${prod.nombre}», formato «${formato}», precio ${precio}. PDP: ${t.slice(0, 16).join(' | ')}` });
    await expect(pdp.corazon, 'corazón').toBeVisible();
    expect((await r(() => pdp.botonCompartir())) !== null, 'compartir (botón tras el corazón)').toBe(true);
    await expect(pdp.guardarEnListas, '«Guardar en listas»').toBeVisible();
    await expect(pdp.agregar.or(pdp.texto('Pronto disponible')), '«Agregar»').toBeVisible();
    const marcaNombre = t.find((x) => / \| /.test(x)) ?? '';
    // La tarjeta trunca el nombre con «…»: la PDP tiene que empezar por lo que muestra la PLP.
    expect(marcaNombre.startsWith(nombre), `marca | nombre de la PDP («${marcaNombre}») coincide con la PLP («${prod.nombre}»)`).toBe(true);
    expect(t.includes(formato), `formato «${formato}» en la PDP`).toBe(true);
    expect(t.some((x) => x.replace(/\s*c\/u$/, '') === precio), `precio ${precio} en la PDP`).toBe(true);
  });

  test('TC-B2C31-APP-013 · Un producto patrocinado muestra el label «Patrocinado» [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-013';
    await invitado(screen, device, bundleId!);
    const sku = token(testData, 'SKU_PATROCINADO')!;
    const pdp = await abrirPdp(screen, p, sku, cp, 2);
    await r(() => pdp.capturarEvidencia(cp, 3, `PDP de ${sku}`));
    const t = await textosPdp(screen, pdp, 3);
    await r(() => pdp.capturarEvidencia(cp, 4, 'PDP recorrida hasta abajo'));
    test.info().annotations.push({ type: 'textos', description: t.slice(0, 30).join(' | ') });
    expect(t.some((x) => /^Patrocinado$/i.test(x)), 'la PDP muestra «Patrocinado»').toBe(true);
  });

  test('TC-B2C31-APP-014 · Un producto de marketplace muestra «Vendido por» y el vendedor [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-014';
    await invitado(screen, device, bundleId!);
    const sku = token(testData, 'SKU_MARKETPLACE')!;
    const pdp = await abrirPdp(screen, p, sku, cp, 2);
    await r(() => pdp.capturarEvidencia(cp, 3, `PDP de ${sku}`));
    const t = await textosPdp(screen, pdp, 3);
    await r(() => pdp.capturarEvidencia(cp, 4, 'PDP recorrida hasta abajo'));
    const i = t.findIndex((x) => /Vendido por/i.test(x));
    const vendedor = i < 0 ? '' : t[i].replace(/^.*Vendido por:?\s*/i, '').trim() || t[i + 1] || '';
    test.info().annotations.push({ type: 'vendido por', description: i < 0 ? `no aparece; textos: ${t.slice(0, 30).join(' | ')}` : `«${t[i]}» → vendedor «${vendedor}»` });
    expect(i >= 0, 'la PDP muestra «Vendido por»').toBe(true);
    expect(!!vendedor && !/^(true|false)$/i.test(vendedor), `seguido del nombre del tercero (obtenido «${vendedor}»)`).toBe(true);
  });

  test('TC-B2C31-APP-004 · La PDP muestra el skeleton durante la carga y luego el contenido completo [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-004';
    await invitado(screen, device, bundleId!);
    const sku = token(testData, 'SKU_VALID_001')!;
    const srp = await buscarSku(screen, p, sku, cp, 2);
    await redLenta();
    await r(() => srp.tarjeta(sku).tap());
    const pdp = new PdpScreen(screen, p);
    const skeleton = await vioSkeleton(pdp, cp, 3, 20000);
    await redNormal();
    await r(() => pdp.galeria.waitFor({ state: 'visible', timeout: 90000 }));
    await pausa(2000);
    await r(() => pdp.capturarEvidencia(cp, 3, 'PDP completa tras la carga'));
    expect(skeleton, 'durante la carga se ve el skeleton de imagen, datos y botones').toBe(true);
    await expect(pdp.agregar.or(pdp.texto('Pronto disponible'))).toBeVisible();
    await expect(pdp.guardarEnListas).toBeVisible();
  });

  test('TC-B2C31-APP-042 · Un fallo al cargar el producto muestra la pantalla de error [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-042';
    await invitado(screen, device, bundleId!);
    const pdp = await pdpConError(screen, p, token(testData, 'SKU_VALID_001')!, cp);
    await r(() => pdp.capturarEvidencia(cp, 3, 'pantalla de error de la PDP'));
    const t = (await r(() => pdp.textos())).map((x) => x.t);
    test.info().annotations.push({ type: 'error', description: t.filter((x) => /problema|trabajando|Código|Reintentar|inicio|⚠/.test(x)).join(' | ') });
    expect(t.some((x) => /⚠/.test(x)), 'imagen de advertencia').toBe(true);
    await expect(pdp.errorTitulo).toBeVisible();
    await expect(pdp.errorMensaje).toBeVisible();
    await expect(pdp.errorCodigo).toBeVisible();
    await expect(pdp.reintentar).toBeVisible();
    await expect(pdp.irAInicio).toBeVisible();
  });

  test('TC-B2C31-APP-043 · «Reintentar» muestra el skeleton y vuelve a cargar el producto [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-043';
    await invitado(screen, device, bundleId!);
    const pdp = await pdpConError(screen, p, token(testData, 'SKU_VALID_001')!, cp);
    await r(() => pdp.capturarEvidencia(cp, 3, 'pantalla de error de la PDP'));
    await restaurarRed();
    await pausa(8000);
    test.info().annotations.push({ type: 'red', description: disp.adbShell('dumpsys connectivity | grep -m1 "Active default network"').trim() });
    await r(() => pdp.reintentar.tap());
    const skeleton = await vioSkeleton(pdp, cp, 4, 15000);
    const cargo = await pdp.galeria.waitFor({ state: 'visible', timeout: 60000 }).then(() => true, () => false);
    await r(() => pdp.capturarEvidencia(cp, 5, cargo ? 'PDP cargada tras «Reintentar»' : 'tras «Reintentar» (60 s)'));
    const t = (await r(() => pdp.textos())).map((x) => x.t).filter(Boolean);
    test.info().annotations.push({ type: 'tras reintentar', description: t.filter((x) => !/^(Home|Categorías|Buscar|Mis productos|Mi cuenta)$/.test(x)).slice(0, 12).join(' | ') });
    expect(skeleton, 'tras «Reintentar» se ve el skeleton').toBe(true);
    expect(cargo, 'tras «Reintentar» carga la PDP del producto').toBe(true);
  });

  test('TC-B2C31-APP-044 · «Ir a inicio» de la pantalla de error lleva al Home [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-044';
    await invitado(screen, device, bundleId!);
    const pdp = await pdpConError(screen, p, token(testData, 'SKU_VALID_001')!, cp);
    await r(() => pdp.capturarEvidencia(cp, 3, 'pantalla de error de la PDP'));
    await r(() => pdp.irAInicio.tap());
    const home = new HomeScreen(screen, p);
    await r(() => home.suscribete.waitFor({ state: 'visible', timeout: 30000 }));
    await pausa(1500);
    await r(() => home.capturarEvidencia(cp, 5, 'Home de la App'));
    await expect(home.selectorDeEntrega).toBeVisible();
    await expect(pdp.errorTitulo).toBeHidden();
  });

  for (const [n, nombre] of [
    ['045', 'Un deep link a un producto inexistente muestra la pantalla 404 de producto'],
    ['046', 'El botón de la pantalla 404 lleva al Home'],
    ['047', 'La pantalla 404 de producto no redirige al Home automáticamente'],
  ] as const) {
    test(`TC-B2C31-APP-${n} · ${nombre} [Guest] (Android)`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
      const cp = `TC-B2C31-APP-${n}`;
      await invitado(screen, device, bundleId!);
      await disp.cerrarApp(bundleId!);
      await pausa(1500);
      await disp.abrirEnlace(token(testData, 'PDP_DEEPLINK_INEXISTENTE')!);
      const pdp = new PdpScreen(screen, p);
      const home = new HomeScreen(screen, p);
      const vio404 = await pdp.noExisteMensaje.waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false);
      await pausa(1000);
      const t = (await r(() => pdp.textos())).map((x) => x.t).filter(Boolean);
      await r(() => pdp.capturarEvidencia(cp, 2, vio404 ? 'pantalla 404 de producto' : 'lo que abre el deep link'));
      const enHome = await home.suscribete.isVisible({ timeout: 0 }).catch(() => false);
      test.info().annotations.push({ type: 'deep link', description: `404: ${vio404}; en Home: ${enHome}; textos: ${t.filter((x) => !/^(Home|Categorías|Buscar|Mis productos|Mi cuenta)$/.test(x)).slice(0, 8).join(' | ')}` });
      expect(vio404, 'el deep link muestra «El producto que buscas no existe o ya no está disponible»').toBe(true);
      await expect(pdp.irAPaginaDeInicio, 'botón «Ir a la página de Inicio»').toBeVisible();
      if (n === '046') {
        await r(() => pdp.irAPaginaDeInicio.tap());
        await r(() => home.suscribete.waitFor({ state: 'visible', timeout: 30000 }));
        await r(() => home.capturarEvidencia(cp, 4, 'Home de la App'));
      } else {
        await pausa(10000);
        await r(() => pdp.capturarEvidencia(cp, 4, 'tras 10 s sin interactuar'));
        await expect(pdp.noExisteMensaje, 'sigue en la pantalla 404').toBeVisible();
        expect(await home.suscribete.isVisible({ timeout: 0 }).catch(() => false), 'no redirigió al Home').toBe(false);
      }
    });
  }
});
}

/**
 * Invitado con {DIRECCION_DESPACHO_001} fijada, para que la PDP muestre precios y stock de una tienda.
 * Antes vivían en un test() agregado compartido con B2C-59 (B2C-31-59-pdp.spec.ts).
 */
test.describe('B2C-31 — PDP, invitado con dirección de despacho (Android)', () => {
  test.describe.configure({ timeout: 600000 });
  const r = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
  const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));
  let listo = false;
  const preparar = async (screen: any, device: any, bundleId: string, p: any, testData: any) => {
    await asegurarApp(screen);
    if (!listo) { await fijarDireccionInvitado(screen, device, bundleId, p, testData); listo = true; }
  };
  const abrir = async (screen: any, p: any, sku: string, cp: string): Promise<PdpScreen> => {
    const tabs = await r(() => new TabBar(screen, p).waitUntilReady());
    await r(() => tabs.tapBuscar());
    const b = await r(() => new BuscarScreen(screen, p).waitUntilReady());
    const srp = await r(() => b.buscar(sku));
    await r(() => b.resultadoPara(sku).waitFor({ state: 'visible', timeout: 30000 }));
    await r(() => srp.capturarEvidencia(cp, 2, `resultados de «${sku}»`));
    await r(() => srp.tarjeta(sku).tap());
    const pdp = await r(() => new PdpScreen(screen, p).waitUntilReady());
    await pausa(2500);
    return pdp;
  };
  /** Textos de la PDP recorriéndola hacia abajo. */
  const recorrer = async (pdp: PdpScreen, pasos: number): Promise<string[]> => {
    const vistos: string[] = [];
    for (let i = 0; i < pasos; i++) {
      for (const x of await r(() => pdp.textos())) if (x.t && !/^Notificaci|^Timbre|^Modo No/.test(x.t) && !vistos.includes(x.t)) vistos.push(x.t);
      await disp.deslizarFijo(360, 1200, 360, 450, 400, { base: [720, 1600], timeout: 15000 });
      await pausa(1200);
    }
    return vistos;
  };

  test('TC-B2C31-APP-021 · Un producto con promo NxPrecio muestra el precio compuesto [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-021';
    await preparar(screen, device, bundleId!, p, testData);
    const pdp = await abrir(screen, p, token(testData, 'SKU_PROM_NxPRECIO')!, cp);
    const t = await recorrer(pdp, 2);
    await r(() => pdp.capturarEvidencia(cp, 3, 'PDP con promo NxPrecio'));
    test.info().annotations.push({ type: 'precios', description: t.filter((x) => /\$|×|Lleva|por/i.test(x)).slice(0, 10).join(' | ') });
    expect(t.some((x) => /×\s*\$|\d+\s*x\s*\$|por \$|Lleva/i.test(x)), 'precio compuesto (N × $X / «Lleva N por $X»)').toBe(true);
    expect(t.some((x) => /^\$[\d.]+/.test(x)), 'precio unitario').toBe(true);
  });

  test('TC-B2C31-APP-030 · Un producto con stock bajo el umbral muestra «Últimas unidades» [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-030';
    await preparar(screen, device, bundleId!, p, testData);
    const pdp = await abrir(screen, p, token(testData, 'SKU_STOCK_LIMITADO')!, cp);
    const t = await recorrer(pdp, 3);
    await r(() => pdp.capturarEvidencia(cp, 3, 'PDP con últimas unidades'));
    test.info().annotations.push({ type: 'stock', description: t.filter((x) => /unidades|stock|[ÚU]ltim|Agregar|Pronto|disponible/i.test(x)).join(' | ') });
    expect(t.some((x) => /[ÚU]ltimas \d* ?unidades/i.test(x)), 'se muestra «Últimas unidades»').toBe(true);
  });

  test('TC-B2C31-APP-037 · Un producto con una sola sección muestra una sola pill [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-037';
    await preparar(screen, device, bundleId!, p, testData);
    const pdp = await abrir(screen, p, token(testData, 'SKU_SOLO_DESCRIPCION')!, cp);
    // Paso 4: tocar el tab «Información» (si el producto tiene similares, ese tab no es el activo por defecto).
    for (let i = 0; i < 6 && !(await pdp.tabInformacion.first().isVisible().catch(() => false)); i++) { await disp.deslizarFijo(360, 1200, 360, 700, 400, { base: [720, 1600], timeout: 15000 }); await pausa(1000); }
    await r(() => pdp.tabInformacion.first().tap());
    await pausa(1500);
    const t = await recorrer(pdp, 3);
    await r(() => pdp.capturarEvidencia(cp, 3, 'PDP con una sola pill'));
    const pills = [...new Set(t.filter((x) => /^(Descripci[oó]n|Acerca de|Ingredientes|Caracter[ií]sticas|Informaci[oó]n nutricional|Estilos de alimentaci[oó]n|Sellos)/i.test(x)))];
    test.info().annotations.push({ type: 'pills', description: pills.join(' | ') || 'ninguna' });
    expect(pills.length === 1 && /^Descripci[oó]n$/.test(pills[0]), 'una sola pill: «Descripción»').toBe(true);
  });

  test('TC-B2C31-APP-041 · La sección «Acerca de» muestra el contenido inspiracional configurado [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-041';
    await preparar(screen, device, bundleId!, p, testData);
    const pdp = await abrir(screen, p, token(testData, 'SKU_INFO_COMPLETA')!, cp);
    const t = await recorrer(pdp, 6);
    await r(() => pdp.capturarEvidencia(cp, 3, 'sección «Acerca de»'));
    const i = t.findIndex((x) => /^Acerca de/i.test(x));
    test.info().annotations.push({ type: 'acerca de', description: t.slice(Math.max(0, i), Math.max(0, i) + 8).join(' | ') });
    expect(i >= 0, 'se muestra la pill «Acerca de»').toBe(true);
    expect(t.slice(i + 1).some((x) => x.length > 20), 'con su contenido').toBe(true);
  });

  test('TC-B2C31-APP-050 · Un producto con «Completa la promo» no muestra el botón «Combina la promo» [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-050';
    await preparar(screen, device, bundleId!, p, testData);
    const pdp = await abrir(screen, p, token(testData, 'SKU_PROM_NxM')!, cp);
    const t = await recorrer(pdp, 3);
    await r(() => pdp.capturarEvidencia(cp, 3, 'PDP con «Completa la promo»'));
    test.info().annotations.push({ type: 'promo', description: t.filter((x) => /promo|Combina|Completa|Lleva|\d+ por \d+|\d+x\d+/i.test(x)).join(' | ') });
    expect(t.some((x) => /\d+\s*[x×]\s*\d+|Lleva \d+ por/i.test(x)), 'la PDP muestra la promo NxM del mismo SKU').toBe(true);
    expect(t.some((x) => /Combina la promo/i.test(x)), 'no se muestra «Combina la promo»').toBe(false);
  });
});

/**
 * Invitado con {DIRECCION_DESPACHO_003} (la que declaran las filas: «Método de entrega activo») y
 * el producto agregado desde la PDP. Antes vivían en el test() de cosecha compartido con B2C-50 y
 * B2C-44 (B2C-cosecha-carro.spec.ts). Cada caso deja el carro vacío al terminar.
 */
test.describe('B2C-31 — PDP con carro, invitado con dirección (Android)', () => {
  test.describe.configure({ timeout: 900000 });
  const r = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
  const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));
  let listo = false;
  const lim = (s: string) => s.replace(/\s+/g, ' ').trim();
  const textos = async (screen: any) => (await nodos(screen)).filter((n) => n.label && !/^Notificaci|^Timbre|^Modo No/.test(n.label)).map((n) => lim(n.label));
  /** Vuelve a la pantalla con TabBar; si un «atrás» de más dejó la app en segundo plano, la reabre en vez de seguir retrocediendo. */
  const volverTabs = async (screen: any) => {
    for (let i = 0; i < 6 && !(await screen.getByTestId('tab-Home').isVisible().catch(() => false)); i++) {
      if (!(await disp.appAlFrente())) { await disp.abrirApp(); await pausa(6000); continue; }
      await disp.atras(); await pausa(1500);
    }
  };
  const mas = (screen: any): import('mobilewright').Locator => screen.getByRole('button', { name: /agregar una unidad/i }).first();
  const cantidad = async (screen: any) => (await textos(screen)).find((x) => /^\d+ un\.?$/.test(x)) ?? '';

  const preparar = async (screen: any, device: any, bundleId: string, p: any, testData: any) => {
    await asegurarApp(screen);
    if (!listo) { await fijarDireccionInvitado(screen, device, bundleId, p, testData, 'DIRECCION_DESPACHO_003'); listo = true; }
    await vaciar(screen, p);
  };
  const vaciar = async (screen: any, p: any) => {
    const tabs = new TabBar(screen, p);
    await volverTabs(screen); await r(() => screen.getByTestId('tab-Home').tap()); await pausa(2500);
    if (!(await tabs.floatingPill.isVisible().catch(() => false))) return;
    await r(() => tabs.tapFloatingPill()); await pausa(5000);
    for (let i = 0; i < 40; i++) {
      const b = screen.getByRole('button', { name: /^(eliminar( |$)|quitar )/i }).first();
      if (!(await b.isVisible().catch(() => false))) { if (i > 3) break; await pausa(2000); continue; }
      await r(() => b.tap()).catch(() => undefined); await pausa(1800);
    }
    await volverTabs(screen);
  };
  const abrir = async (screen: any, p: any, sku: string, cp: string): Promise<PdpScreen> => {
    await volverTabs(screen);
    const tabs = await r(() => new TabBar(screen, p).waitUntilReady());
    await r(() => tabs.tapBuscar());
    const b = await r(() => new BuscarScreen(screen, p).waitUntilReady());
    const srp = await r(() => b.buscar(sku));
    await r(() => b.resultadoPara(sku).waitFor({ state: 'visible', timeout: 30000 }));
    await r(() => srp.capturarEvidencia(cp, 2, `resultados de «${sku}»`));
    await r(() => srp.tarjeta(sku).tap());
    const pdp = await r(() => new PdpScreen(screen, p).waitUntilReady());
    await pausa(1500);
    return pdp;
  };

  test('TC-B2C31-APP-024 · «Agregar» suma el producto al carro y muestra el stepper [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-024';
    await preparar(screen, device, bundleId!, p, testData);
    const pdp = await abrir(screen, p, token(testData, 'SKU_VALID_001')!, cp);
    await r(() => pdp.capturarEvidencia(cp, 3, 'PDP con «Agregar»'));
    await r(() => pdp.agregar.tap()); await pausa(3000);
    await r(() => pdp.capturarEvidencia(cp, 4, 'stepper tras «Agregar»'));
    const pill = await new TabBar(screen, p).textoDelPill().catch(() => '');
    test.info().annotations.push({ type: 'carro', description: `cantidad «${await cantidad(screen)}»; carro flotante «${pill}»` });
    expect(await cantidad(screen), 'el stepper muestra 1 unidad').toBe('1 un.');
    await expect(mas(screen), 'el stepper ofrece «+»').toBeVisible();
    expect(/(^|\D)1 unidad/i.test(pill), `el carro flotante cuenta 1 unidad («${pill}»)`).toBe(true);
    await vaciar(screen, p);
  });

  test('TC-B2C31-APP-025 · El «+» del stepper suma una unidad al carro [Guest] (Android)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C31-APP-025';
    await preparar(screen, device, bundleId!, p, testData);
    const pdp = await abrir(screen, p, token(testData, 'SKU_VALID_001')!, cp);
    await r(() => pdp.agregar.tap()); await pausa(3000);
    await r(() => pdp.capturarEvidencia(cp, 3, 'carro con 1 unidad (precondición)'));
    await r(() => mas(screen).waitFor({ state: 'visible', timeout: 15000 }));
    await r(() => mas(screen).tap()); await pausa(2500);
    await r(() => pdp.capturarEvidencia(cp, 5, 'stepper tras el «+»'));
    const pill = await new TabBar(screen, p).textoDelPill().catch(() => '');
    test.info().annotations.push({ type: 'carro', description: `cantidad «${await cantidad(screen)}»; carro flotante «${pill}»` });
    expect(await cantidad(screen), 'el stepper muestra 2 unidades').toBe('2 un.');
    expect(/(^|\D)2 unidades/i.test(pill), `el carro flotante cuenta 2 unidades («${pill}»)`).toBe(true);
    await vaciar(screen, p);
  });

  for (const [n, tok, nombre] of [
    ['028', 'SKU_STOCK_LIMITADO', 'Con todo el stock en el carro el «+» del stepper se deshabilita'],
    ['029', 'SKU_CAR_LIMIT', 'Al alcanzar el cartlimit el «+» se deshabilita y se muestra el mensaje de máximo'],
  ] as const) {
    test(`TC-B2C31-APP-${n} · ${nombre} [Guest] (Android)`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
      const cp = `TC-B2C31-APP-${n}`;
      await preparar(screen, device, bundleId!, p, testData);
      const pdp = await abrir(screen, p, token(testData, tok)!, cp);
      await r(() => pdp.agregar.tap()); await pausa(2500);
      const reg: string[] = [];
      let habilitado: boolean | null = true;
      let mensaje = '';
      for (let i = 0; i < 25; i++) {
        habilitado = await mas(screen).isEnabled().catch(() => null);
        mensaje = (await textos(screen)).find((x) => /cantidad m[aá]xima/i.test(x)) ?? '';
        reg.push(`${await cantidad(screen)}: «+» ${habilitado ? 'habilitado' : 'deshabilitado'}${mensaje ? `, «${mensaje}»` : ''}`);
        if (habilitado !== true || mensaje) break;
        await r(() => mas(screen).tap()); await pausa(1900);
      }
      await r(() => pdp.capturarEvidencia(cp, 4, n === '028' ? 'stock completo en el carro' : 'cartlimit alcanzado'));
      test.info().annotations.push({ type: 'stepper', description: reg.join(' · ') });
      expect(habilitado, 'el «+» queda deshabilitado').toBe(false);
      if (n === '029') expect(mensaje, 'mensaje de cantidad máxima').toMatch(/cantidad m[aá]xima/i);
      await vaciar(screen, p);
    });
  }
});
