import type { Screen } from 'mobilewright';
import { test, expect } from './support/fixtures';
import { token } from '../tests/support/testData';
import type { Plataforma } from '../tests/support/rutasEvidencia';
import { TabBar } from './pages/TabBar';
import { BuscarScreen } from './pages/BuscarScreen';
import { CarroScreen } from './pages/CarroScreen';
import { CombinaLaPromoModal } from './pages/CombinaLaPromoModal';
import { fijarDireccionInvitado } from './support/invitadoConCarro';
import { tolerante } from './support/tolerante';
import * as disp from './support/dispositivo';

/**
 * B2C-50 — Mensaje "Te faltan N para la promo" en el carro (app nativa).
 *
 * Las filas dicen "Viewport: App iOS/Android" sin "Plataforma:"; esta corrida (2026-10-16) certifica
 * **solo Android** con el build v1.0.7 ({APP_BUILD}) en el emulador local. iOS queda Pendiente.
 * Desde el build versionCode 8 el invitado necesita método de entrega para agregar: se fija {DIRECCION_DESPACHO_001}.
 *
 * 001, 008 y 010 exigen que la promo de {SKU_COMBINA_PROMO} se complete con {CANTIDAD_PROMO_COMBINA}
 * unidades; si no, terminan en PRECONDICION_NO_DISPONIBLE (Bloqueado Data: hoy la promo pide 2 y el
 * token vale 3). 004–007, 009 y 012 usan {SKU_COMPLETA_PROMO_3X2} (QA-B2C31-COMPLETA, promo 3x2 del
 * mismo SKU). 002 (logueado) vive en B2C-63-50-pendientes.spec.ts.
 */

const PLATAFORMA = 'Android' as const;

/** Precondición: invitado con datos borrados, {DIRECCION_DESPACHO_001} fijada y el carro solo con `sku` × 1, agregado desde la búsqueda. Abre el carro. */
async function carroConUnaUnidad(screen: Screen, device: any, bundleId: string, p: Plataforma, sku: string, cp: string, testData: any): Promise<CarroScreen> {
  // El build actual pide método de entrega para agregar: datos borrados + {DIRECCION_DESPACHO_001} (declarada en las filas).
  await fijarDireccionInvitado(screen, device, bundleId, p, testData);
  const tabs = new TabBar(screen, p);
  await tolerante(() => tabs.waitUntilReady());
  await tolerante(() => tabs.tapBuscar());
  const buscar = await tolerante(() => new BuscarScreen(screen, p).waitUntilReady());
  const srp = await tolerante(() => buscar.buscar(sku));
  await tolerante(() => expect(srp.botonAgregar(sku), 'el SKU tiene "Agregar"').toBeVisible({ timeout: 30000 }));
  await tolerante(() => srp.botonAgregar(sku).tap());
  await tolerante(() => expect(tabs.floatingPill, 'precondición: el carro tiene el SKU').toContainText('1 unidad', { timeout: 20000 }));
  await srp.capturarEvidencia(cp, 0, 'producto de la promo agregado al carro');
  // Paso 1–2: toca el carro y el sistema lo carga.
  await tolerante(() => tabs.tapFloatingPill());
  const carro = await tolerante(() => new CarroScreen(screen, p).waitUntilReady());
  await tolerante(() => expect(carro.cantidad(sku)).toBeVisible({ timeout: 30000 }));
  await tolerante(() => expect(carro.mensajePromo, 'mensaje "Te faltan N para la promo"').toBeVisible({ timeout: 30000 }));
  await carro.capturarEvidencia(cp, 2, 'carro con el mensaje de promo');
  return carro;
}

/** Toca el CTA "›" del mensaje y espera la hoja "Combina la promo" (el árbol puede volver vacío durante la animación). */
async function abrirCombina(screen: Screen, p: Plataforma, carro: CarroScreen): Promise<CombinaLaPromoModal> {
  await tolerante(() => carro.ctaPromoCombina.tap());
  const modal = new CombinaLaPromoModal(screen, p);
  await tolerante(() => expect(modal.titulo, 'se abre "Combina la promo"').toBeVisible({ timeout: 30000 }));
  return modal;
}

test.describe(`B2C-50 — Te faltan N para la promo en el carro (${PLATAFORMA})`, () => {
  test.describe.configure({ timeout: 900000 });

  test(`TC-B2C50-APP-003 · El CTA de la promo Combina abre el modal Combina la promo [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-003';
    const carro = await carroConUnaUnidad(screen, device, bundleId!, p, token(testData, 'SKU_COMBINA_PROMO')!, cp, testData);
    const modal = await abrirCombina(screen, p, carro);
    await tolerante(() => expect(modal.contador, 'progreso "1 / M productos"').toHaveText(/^1 \/ \d+ productos$/, { timeout: 15000 }));
    await tolerante(() => expect(modal.enCarro, 'el producto del carro figura "En carro"').toBeVisible());
    // Las tarjetas se pintan después del contador: se espera la primera antes de contar.
    await tolerante(() => expect(modal.botonesAgregar.first(), 'otro producto combinable con "Agregar"').toBeVisible({ timeout: 20000 }));
    expect(await tolerante(() => modal.botonesAgregar.count()), 'otros productos combinables con "Agregar"').toBeGreaterThan(0);
    await modal.capturarEvidencia(cp, 3, 'modal Combina la promo con los combinables');
    await modal.capturarEvidencia(cp);
  });

  test(`TC-B2C50-APP-011 · Agregar desde el modal Combina la promo actualiza el mensaje del carro [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-011';
    const carro = await carroConUnaUnidad(screen, device, bundleId!, p, token(testData, 'SKU_COMBINA_PROMO')!, cp, testData);
    const antes = (await tolerante(() => carro.mensajePromo.getText())).trim();
    const n = Number(/(\d+)/.exec(antes)![1]);
    const modal = await abrirCombina(screen, p, carro);
    await modal.capturarEvidencia(cp, 4, 'modal Combina la promo');
    await tolerante(() => modal.botonesAgregar.first().tap());
    await tolerante(() => expect(modal.contador, 'el modal suma el combinable').toHaveText(/^2 \/ \d+ productos$/, { timeout: 20000 }));
    await modal.capturarEvidencia(cp, 5, 'otro combinable agregado en el modal');
    await tolerante(() => modal.cerrar());
    await tolerante(() => expect(modal.titulo, 'el modal se cierra').toBeHidden({ timeout: 20000 }));
    if (n - 1 === 0) {
      await tolerante(() => expect(carro.llevasLaPromo.first(), '"Llevas la promo" sin recargar').toBeVisible({ timeout: 30000 }));
      await tolerante(() => expect(carro.mensajePromo, 'ya no dice "Te faltan"').toBeHidden());
    } else {
      await tolerante(() => expect(carro.mensajePromo, `"Te faltan ${n - 1}" sin recargar`).toHaveText(new RegExp(`^te faltan ${n - 1} para la promo$`, 'i'), { timeout: 30000 }));
    }
    await carro.capturarEvidencia(cp, 6, 'carro con el mensaje actualizado');
    await carro.capturarEvidencia(cp);
  });

  // ─── Casos que vivían en el test() de cosecha compartido con B2C-31 y B2C-44 (B2C-cosecha-carro.spec.ts) ───

  /** Toca el «+» o el «−» del ítem y espera a que la cantidad cambie a `esperada` (o que el ítem desaparezca). */
  async function stepper(carro: CarroScreen, sku: string, lado: 'mas' | 'menos', esperada: string | null): Promise<void> {
    const b = await tolerante(() => carro.botonStepper(sku, lado));
    if (!b) throw new Error(`el ítem ${sku} no tiene botón ${lado === 'mas' ? '«+»' : '«−»'} en el carro`);
    await tolerante(() => disp.tocarNodo(b));
    if (esperada === null) await tolerante(() => expect(carro.item(sku)).toBeHidden({ timeout: 20000 }));
    else await tolerante(() => expect(carro.cantidad(sku)).toHaveText(new RegExp(`^${esperada}`), { timeout: 20000 }));
  }

  const faltan = (n: number) => new RegExp(`^te faltan ${n} para la promo$`, 'i');
  const monto = (s: string) => Number((/\$([\d.]+)/.exec(s)?.[1] ?? '0').replace(/\./g, ''));

  /**
   * Precondición de 001/008/010: la promo Combina de {SKU_COMBINA_PROMO} se completa con
   * {CANTIDAD_PROMO_COMBINA} unidades. Con 1 unidad en el carro, «Te faltan N» ⇒ la promo pide N + 1.
   */
  async function promoCombinaDeclarada(carro: CarroScreen, testData: any): Promise<number> {
    const cantidad = Number(token(testData, 'CANTIDAD_PROMO_COMBINA'));
    const n = Number(/(\d+)/.exec((await tolerante(() => carro.mensajePromo.getText())).trim())?.[1] ?? NaN);
    if (n + 1 !== cantidad) throw new Error(`PRECONDICION_NO_DISPONIBLE: la promo de {SKU_COMBINA_PROMO} se completa con ${n + 1} unidades y {CANTIDAD_PROMO_COMBINA} = ${cantidad}`);
    return cantidad;
  }

  test(`TC-B2C50-APP-001 · Un producto con promo Combina incompleta muestra Te faltan N con CTA [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-001';
    const carro = await carroConUnaUnidad(screen, device, bundleId!, p, token(testData, 'SKU_COMBINA_PROMO')!, cp, testData);
    const cantidad = await promoCombinaDeclarada(carro, testData);
    await tolerante(() => expect(carro.mensajePromo).toHaveText(faltan(cantidad - 1)));
    await tolerante(() => expect(carro.ctaPromoCombina, 'CTA «›» (Ver productos combinables)').toBeVisible());
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C50-APP-008 · Al completar la promo Combina desaparece el CTA de Combina [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-008';
    const sku = token(testData, 'SKU_COMBINA_PROMO')!;
    const carro = await carroConUnaUnidad(screen, device, bundleId!, p, sku, cp, testData);
    const cantidad = await promoCombinaDeclarada(carro, testData);
    for (let q = 2; q <= cantidad; q++) await stepper(carro, sku, 'mas', String(q));
    await carro.capturarEvidencia(cp, 4, `carro con ${cantidad} unidades`);
    await tolerante(() => expect(carro.llevasLaPromo.first(), '«Llevas la promo ✓»').toBeVisible({ timeout: 20000 }));
    await tolerante(() => expect(carro.mensajePromo, 'sin «Te faltan N»').toBeHidden());
    await tolerante(() => expect(carro.ctaPromoCombina, 'sin CTA «›»').toBeHidden());
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C50-APP-010 · Al superar el umbral de la promo Combina el contador se reinicia [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-010';
    const sku = token(testData, 'SKU_COMBINA_PROMO')!;
    const carro = await carroConUnaUnidad(screen, device, bundleId!, p, sku, cp, testData);
    const cantidad = await promoCombinaDeclarada(carro, testData);
    for (let q = 2; q <= cantidad + 1; q++) await stepper(carro, sku, 'mas', String(q));
    await carro.capturarEvidencia(cp, 4, `carro con ${cantidad + 1} unidades`);
    await tolerante(() => expect(carro.mensajePromo).toHaveText(faltan(2 * cantidad - (cantidad + 1)), { timeout: 20000 }));
    await tolerante(() => expect(carro.ctaPromoCombina, 'CTA «›»').toBeVisible());
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C50-APP-004 · Una promo «Completa la promo» incompleta muestra Te faltan 2 sin CTA [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-004';
    const carro = await carroConUnaUnidad(screen, device, bundleId!, p, token(testData, 'SKU_COMPLETA_PROMO_3X2')!, cp, testData);
    await tolerante(() => expect(carro.mensajePromo).toHaveText(faltan(2)));
    await tolerante(() => expect(carro.ctaPromoCombina, 'sin CTA «›»: es solo un mensaje').toBeHidden());
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C50-APP-005 · Al sumar una unidad el contador Te faltan N baja en 1 sin recargar [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-005';
    const sku = token(testData, 'SKU_COMPLETA_PROMO_3X2')!;
    const carro = await carroConUnaUnidad(screen, device, bundleId!, p, sku, cp, testData);
    await stepper(carro, sku, 'mas', '2');
    await tolerante(() => expect(carro.mensajePromo).toHaveText(faltan(1), { timeout: 20000 }));
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C50-APP-006 · Al completar la promo el mensaje cambia a Llevas la promo [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-006';
    const sku = token(testData, 'SKU_COMPLETA_PROMO_3X2')!;
    const carro = await carroConUnaUnidad(screen, device, bundleId!, p, sku, cp, testData);
    await stepper(carro, sku, 'mas', '2');
    await stepper(carro, sku, 'mas', '3');
    await tolerante(() => expect(carro.llevasLaPromo.first(), '«Llevas la promo ✓»').toBeVisible({ timeout: 20000 }));
    await tolerante(() => expect(carro.mensajePromo, 'sin «Te faltan N»').toBeHidden());
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C50-APP-007 · Al completar la promo el precio unitario se recalcula con el descuento [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-007';
    const sku = token(testData, 'SKU_COMPLETA_PROMO_3X2')!;
    const carro = await carroConUnaUnidad(screen, device, bundleId!, p, sku, cp, testData);
    const antes = await tolerante(() => carro.textosDelItem(sku));
    const unitario = monto(antes.find((x) => /\$[\d.]+/.test(x) && !/^Antes/i.test(x)) ?? '');
    await stepper(carro, sku, 'mas', '2');
    await stepper(carro, sku, 'mas', '3');
    await carro.capturarEvidencia(cp, 4, 'carro con la promo 3x2 completa');
    const despues = await tolerante(() => carro.textosDelItem(sku));
    const esperado = Math.round((unitario * 2) / 3);
    test.info().annotations.push({ type: 'precios', description: `1 unidad: ${antes.join(' | ')} → 3 unidades: ${despues.join(' | ')}; unitario esperado ≈ $${esperado}` });
    expect(unitario, 'precio unitario con 1 unidad').toBeGreaterThan(0);
    expect(despues.some((x) => Math.abs(monto(x) - esperado) <= 1 && /c\/u|un\.?/i.test(x)), `precio unitario recalculado a ≈ $${esperado} (3x2)`).toBe(true);
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C50-APP-009 · Al superar el umbral de «Completa la promo» el contador se reinicia [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-009';
    const sku = token(testData, 'SKU_COMPLETA_PROMO_3X2')!;
    const carro = await carroConUnaUnidad(screen, device, bundleId!, p, sku, cp, testData);
    for (const q of ['2', '3', '4']) await stepper(carro, sku, 'mas', q);
    await tolerante(() => expect(carro.mensajePromo, 'con 4 unidades: siguiente umbral 6').toHaveText(faltan(2), { timeout: 20000 }));
    await carro.capturarEvidencia(cp);
  });

  test(`TC-B2C50-APP-012 · Al eliminar los productos de la promo el mensaje desaparece [Guest] (${PLATAFORMA})`, async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const cp = 'TC-B2C50-APP-012';
    const s3 = token(testData, 'SKU_COMPLETA_PROMO_3X2')!;
    const sv = token(testData, 'SKU_VALID_001')!;
    let carro = await carroConUnaUnidad(screen, device, bundleId!, p, s3, cp, testData);
    // Precondición: también {SKU_VALID_001} en el carro (sin promo).
    await tolerante(() => carro.volver());
    const tabs = new TabBar(screen, p);
    await tolerante(() => tabs.tapBuscar());
    const buscar = await tolerante(() => new BuscarScreen(screen, p).waitUntilReady());
    const srp = await tolerante(() => buscar.buscar(sv));
    await tolerante(() => srp.botonAgregar(sv).tap());
    await tolerante(() => expect(tabs.floatingPill).toContainText('2 unidades', { timeout: 20000 }));
    await tolerante(() => tabs.tapFloatingPill());
    carro = await tolerante(() => new CarroScreen(screen, p).waitUntilReady());
    await tolerante(() => expect(carro.mensajePromo, 'precondición: mensaje de la promo').toBeVisible({ timeout: 30000 }));
    await carro.capturarEvidencia(cp, 1, 'carro con el producto de la promo y otro sin promo');
    await stepper(carro, s3, 'menos', null);
    await carro.capturarEvidencia(cp, 3, 'tras eliminar el producto de la promo');
    await tolerante(() => expect(carro.mensajePromo, 'el mensaje desaparece con el producto').toBeHidden({ timeout: 20000 }));
    await tolerante(() => expect(carro.item(sv), `${sv} sigue en el carro`).toBeVisible());
    expect((await tolerante(() => carro.textosDelItem(sv))).some((x) => /te faltan|llevas la promo/i.test(x)), `${sv} no muestra mensaje de promo`).toBe(false);
    await carro.capturarEvidencia(cp);
  });
});
