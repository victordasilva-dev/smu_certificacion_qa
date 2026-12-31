import * as fs from 'fs';
import type { Screen } from 'mobilewright';
import { test } from './support/fixtures';
import { token } from '../tests/support/testData';
import { TabBar } from './pages/TabBar';
import { tolerante } from './support/tolerante';
import { agregarDesdePdp, fijarDireccionInvitado, abrirCarro } from './support/invitadoConCarro';
import { nodos, sesion } from './support/sesionOtp';
import { asegurarApp } from './support/appLista';
import * as disp from './support/dispositivo';
import { AMBAS } from './support/plataformaApp';
import { cortarRed, restaurarRed } from './support/redApp';

/**
 * B2C-45 — Instrucciones (comentarios) por producto en el carro (app nativa, Android, build v1.0.1).
 * Una sesión y un carro; un veredicto por CP-ID en .qa/run/res45.json.
 */
const PLATAFORMA = 'Android' as const;
const tol = <T>(fn: () => Promise<T>) => tolerante(fn, 30);
const pausa = (ms: number) => new Promise((s) => setTimeout(s, ms));
const textos = async (screen: Screen) => (await nodos(screen)).map((n) => n.label).filter(Boolean);
/** Veredictos de la corrida, uno por plataforma: correr iOS no pisa los de Android. */
const RES = () => `.qa/run/res45${disp.esIos() ? '-ios' : ''}.json`;
const guardar = (cp: string, status: string, obs: string) => {
  const r = fs.existsSync(RES()) ? JSON.parse(fs.readFileSync(RES(), 'utf-8')) : {};
  r[cp] = { status, obs };
  fs.writeFileSync(RES(), JSON.stringify(r, null, 1));
};
let nCap = 0;
const cap = async (cp: string, slug: string) => {
  fs.mkdirSync('test-results/evidence', { recursive: true });
  const f = `test-results/evidence/${cp}-${disp.plataforma()}-p${String(++nCap).padStart(2, '0')}-${slug}.png`;
  fs.writeFileSync(f, (await disp.captura()));
};
const verif = async (cp: string, fn: () => Promise<[boolean, string]>) => {
  nCap = 0;
  try { const [ok, obs] = await fn(); guardar(cp, ok ? 'Aprobado' : 'Rechazado', obs); }
  catch (e) { guardar(cp, 'ERROR', String(e).slice(0, 300)); }
};
/**
 * Antes tocaba (564, 1557), medido en un 720x1600: en el Pixel 4 abría «Choose input method», y ESC
 * a veces cierra el modal entero. En el Pixel 4 los botones del modal (Agregar, Confirmar, Eliminar
 * comentario) quedan sobre el teclado, así que solo se oculta si ninguno está en pantalla (2026-12-31).
 */
const ocultarTeclado = async (screen?: Screen) => {
  if (!(await disp.tecladoVisible())) return;
  if (screen) {
    const t = await textos(screen);
    if (t.some((x) => /^(Agregar|Confirmar|Eliminar comentario|S[ií], eliminar)$/.test(x))) return;
  }
  await disp.tecla('escape');
  await pausa(1200);
};
const resumen = (t: string[]) => t.filter((x) => !/^Notificaci|Timbre|Modo|^$/.test(x)).slice(0, 25).join(' | ');

test.describe.configure({ timeout: 1500000 });
for (const PLATAFORMA of AMBAS) test.describe(`B2C-45 — Instrucciones por producto (${PLATAFORMA})`, () => {
  /** Sesión de {USER_AUTH_001}, carro vaciado y con {SKU_VALID_001}, y «Mi carro» abierto. */
  async function carroLogueado(screen: Screen, p: any, testData: any, cp: string) {
    const correo = token(testData, 'USER_AUTH_001')!.split('/')[0].trim();
    await asegurarApp(screen);
    await sesion(screen, p, cp, correo, /Karl|Comprador/i);
    // Tras el login puede quedar una pantalla intermedia (passkey, aviso): se espera el TabBar y, si no llega, se vuelve atrás.
    for (let i = 0; i < 3 && !(await screen.getByTestId('tab-Home').waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)); i++) {
      await disp.volver(); await pausa(2000);
    }
    await tol(() => screen.getByTestId('tab-Home').tap());
    await pausa(3000);
    const tabs = new TabBar(screen, p);
    if (await tabs.floatingPill.isVisible().catch(() => false)) {
      await tol(() => tabs.tapFloatingPill());
      await pausa(5000);
      for (let i = 0; i < 40; i++) {
        const b = screen.getByRole('button', { name: /^(eliminar( |$)|quitar una unidad)/i }).first();
        if (!(await b.isVisible().catch(() => false))) { if ((await textos(screen)).some((x) => /carro est[aá] vac[ií]o/i.test(x)) || i > 6) break; await pausa(2500); continue; }
        await tol(() => b.tap()).catch(() => {});
        await pausa(2500);
      }
      await tol(() => disp.volver());
      await pausa(2000);
    }
    // La primera búsqueda tras el login puede tardar más de 30 s en pintar la SRP: un reintento.
    const agregar = () => agregarDesdePdp(screen, p, token(testData, 'SKU_VALID_001')!).catch((e) => { if (!/no matching element/.test(String(e))) throw e; });
    await agregar().catch(async (e) => { if (!/timed out/.test(String(e))) throw e; await disp.volver(); await pausa(2000); await agregar(); });
    for (let i = 0; i < 5 && !(await screen.getByTestId('tab-Home').isVisible().catch(() => false)); i++) { await tol(() => disp.volver()); await pausa(1500); }
    await tol(() => screen.getByTestId('tab-Home').tap());
    await pausa(3000);
    await tol(() => tabs.tapFloatingPill());
    await pausa(6000);
    // cierra el aviso de monto mínimo si tapa la fila
    await screen.getByRole('button', { name: /cerrar/i }).first().tap().catch(() => {});
  }

  test('LOG · TC-B2C45-APP-001/002/003/004/005/007/008/009/010/011 (cuenta logueada)', async ({ screen, plataforma: p, testData }) => {
    const T1 = token(testData, 'TEXTO_INSTRUCCION_001')!;
    const T2 = token(testData, 'TEXTO_INSTRUCCION_002')!;
    const TL = token(testData, 'TEXTO_INSTRUCCION_LARGO')!;
    const T151 = token(testData, 'TEXTO_151_CARACTERES')!;
    await carroLogueado(screen, p, testData, 'TC-B2C45-APP-001');

    const campo = () => disp.campoDeTexto(screen).first();
    const escribir = async (txt: string) => { await tol(() => campo().tap()); await pausa(800); await tol(() => campo().fill(txt)); await pausa(1500); };
    const sinModal = async () => !(await textos(screen)).some((x) => /algo en especial/i.test(x));

    await verif('TC-B2C45-APP-001', async () => {
      await tol(() => screen.getByText(/^Agregar instrucciones$/).first().tap()); await pausa(3000);
      await cap('TC-B2C45-APP-001', 'modal-de-nuevo-comentario');
      const t = await textos(screen);
      const ok = t.some((x) => /algo en especial/i.test(x)) && t.some((x) => /^0\/150( caracteres)?$/.test(x));
      const agregar = await screen.getByRole('button', { name: 'Agregar' }).first().isEnabled().catch(() => null);
      fs.writeFileSync('.qa/probe45-modal.txt', t.join('\n'));
      return [ok && agregar === false, `Textos del modal: ${resumen(t)}. «Agregar» habilitado: ${agregar}.`];
    });
    await verif('TC-B2C45-APP-002', async () => {
      await escribir(T1); await cap('TC-B2C45-APP-002', 'texto-escrito-y-contador');
      const t = await textos(screen);
      const agregar = await screen.getByRole('button', { name: 'Agregar' }).first().isEnabled().catch(() => null);
      return [t.some((x) => x.startsWith(`${T1.length}/150`)) && agregar === true, `Contador esperado ${T1.length}/150; contadores vistos: ${t.filter((x) => /^\d+\/150/.test(x)).join(', ') || 'ninguno'}; «Agregar» habilitado: ${agregar}.`];
    });
    await verif('TC-B2C45-APP-003', async () => {
      await escribir(T151); await cap('TC-B2C45-APP-003', 'texto-de-151-caracteres');
      const t = await textos(screen);
      return [t.some((x) => x.startsWith('150/150')), `Texto de ${T151.length} caracteres; contadores vistos: ${t.filter((x) => /^\d+\/150/.test(x)).join(', ') || 'ninguno'}.`];
    });
    await verif('TC-B2C45-APP-004', async () => {
      await escribir(T1); await ocultarTeclado(screen);
      await tol(() => screen.getByRole('button', { name: 'Agregar' }).first().tap());
      await pausa(1500); await cap('TC-B2C45-APP-004', 'guardando');
      await pausa(2500); await cap('TC-B2C45-APP-004', 'shelf-con-la-nota');
      const t = await textos(screen);
      const nota = t.find((x) => /^Nota:/.test(x));
      const toast = t.find((x) => /instrucci[oó]n fue agregada/i.test(x));
      // {TEXTO_INSTRUCCION_001} tiene ≤ 30 caracteres: la nota se ve completa, sin truncar.
      const notaOk = (nota ?? '').replace(/\s+/g, ' ').trim() === `Nota: ${T1}`;
      return [await sinModal() && notaOk && t.some((x) => /Editar instrucciones/.test(x)) && /^Tu instrucci[oó]n fue agregada con [ée]xito\.?$/.test(toast ?? ''), `Modal cerrado: ${await sinModal()}; nota en el shelf: «${nota}» (esperada «Nota: ${T1}»); «Editar instrucciones»: ${t.some((x) => /Editar instrucciones/.test(x))}; toast: «${toast ?? 'no visible'}».`];
    });
    await pausa(5000);
    await verif('TC-B2C45-APP-007', async () => {
      await tol(() => screen.getByText(/Editar instrucciones/).first().tap()); await pausa(3000);
      await cap('TC-B2C45-APP-007', 'modal-de-edicion');
      const t = await textos(screen);
      const campoTxt = await campo().getText().catch(() => '');
      return [campoTxt === T1 && t.some((x) => /Confirmar/.test(x)) && t.some((x) => /Eliminar comentario/.test(x)), `Campo precargado: «${campoTxt}»; contador: ${t.filter((x) => /^\d+\/150/.test(x)).join(', ')}; botones: ${t.filter((x) => /Confirmar|Eliminar comentario/.test(x)).join(', ')}.`];
    });
    await verif('TC-B2C45-APP-008', async () => {
      await escribir(T2); await ocultarTeclado(screen);
      await tol(() => screen.getByRole('button', { name: 'Confirmar' }).first().tap());
      await pausa(1500); await cap('TC-B2C45-APP-008', 'actualizando');
      await pausa(2500); await cap('TC-B2C45-APP-008', 'shelf-con-la-nota-nueva');
      const t = await textos(screen); const nota = t.find((x) => /^Nota:/.test(x));
      return [await sinModal() && !!nota && !/Primera/.test(nota) && t.some((x) => /instrucci[oó]n fue agregada/i.test(x)), `Nota en el shelf: «${nota}»; toast visible: ${t.some((x) => /instrucci[oó]n fue agregada/i.test(x))}.`];
    });
    await pausa(5000);
    await tol(() => screen.getByText(/Editar instrucciones/).first().tap()); await pausa(3000);
    await verif('TC-B2C45-APP-009', async () => {
      await tol(() => screen.getByText(/Eliminar comentario/).first().tap()); await pausa(3000);
      await cap('TC-B2C45-APP-009', 'modal-eliminar-comentario');
      const t = await textos(screen);
      return [t.some((x) => /Eliminar comentario/.test(x)) && t.some((x) => /Desea eliminar|Desea eliminar tu instrucci/i.test(x)) && t.some((x) => /S[ií], eliminar/.test(x)) && t.some((x) => /No, gracias/.test(x)), `Textos: ${resumen(t)}.`];
    });
    await verif('TC-B2C45-APP-011', async () => {
      await tol(() => screen.getByText(/No, gracias/).first().tap()); await pausa(3000);
      await cap('TC-B2C45-APP-011', 'vuelta-al-modal-de-edicion');
      const campoTxt = await campo().getText().catch(() => '');
      return [campoTxt === T2, `Campo tras «No, gracias»: «${campoTxt}».`];
    });
    await verif('TC-B2C45-APP-010', async () => {
      await ocultarTeclado(screen);
      await tol(() => screen.getByText(/Eliminar comentario/).first().tap()); await pausa(3000);
      await tol(() => screen.getByText(/S[ií], eliminar/).first().tap());
      await pausa(1500); await cap('TC-B2C45-APP-010', 'eliminando');
      await pausa(2500); await cap('TC-B2C45-APP-010', 'shelf-sin-nota');
      const t = await textos(screen);
      return [await sinModal() && !t.some((x) => /^Nota:/.test(x)) && t.some((x) => /^Agregar instrucciones$/.test(x)) && t.some((x) => /comentario se ha eliminado/i.test(x)), `Nota presente: ${t.some((x) => /^Nota:/.test(x))}; «Agregar instrucciones»: ${t.some((x) => /^Agregar instrucciones$/.test(x))}; toast: ${t.some((x) => /comentario se ha eliminado/i.test(x))}.`];
    });
    await pausa(5000);
    await verif('TC-B2C45-APP-005', async () => {
      await tol(() => screen.getByText(/^Agregar instrucciones$/).first().tap()); await pausa(3000);
      await escribir(TL); await ocultarTeclado(screen);
      await tol(() => screen.getByRole('button', { name: 'Agregar' }).first().tap());
      await pausa(4000); await cap('TC-B2C45-APP-005', 'shelf-con-nota-truncada');
      const nota = (await textos(screen)).find((x) => /^Nota:/.test(x)) ?? '';
      const esp = `Nota: ${TL.slice(0, 30)}…`;
      return [nota.replace(/\s+/g, ' ') === esp, `Nota en el shelf: «${nota}»; esperada «${esp}».`];
    });
  });

  // --- Errores al guardar, editar y eliminar ({HERRAMIENTA_PROXY_APP} = modo avión del emulador por adb,
  // justo antes de la acción que llama a {COMENTARIO_API_ENDPOINT}; la red se restaura siempre). 2026-12-31.
  test('ERR · TC-B2C45-APP-012/013/014 (cuenta logueada, error de red)', async ({ screen, plataforma: p, testData }) => {
    const T1 = token(testData, 'TEXTO_INSTRUCCION_001')!;
    const T2 = token(testData, 'TEXTO_INSTRUCCION_002')!;
    await carroLogueado(screen, p, testData, 'TC-B2C45-APP-012');
    const campo = () => disp.campoDeTexto(screen).first();
    const escribir = async (txt: string) => { await tol(() => campo().tap()); await pausa(800); await tol(() => campo().fill(txt)); await pausa(1500); };
    const sinModal = async () => !(await textos(screen)).some((x) => /algo en especial/i.test(x));
    const nota = async () => ((await textos(screen)).find((x) => /^Nota:/.test(x)) ?? '').replace(/\s+/g, ' ').trim();
    /** Corta la red, ejecuta la acción y espera el toast de error (30 s); lo observa 10 s y lo cierra con la X. */
    const conError = async (cp: string, re: RegExp, accion: () => Promise<void>) => {
      await cortarRed();
      try {
        await accion();
        let t: string[] = [];
        for (let i = 0; i < 20 && !t.some((x) => re.test(x)); i++) { await pausa(1500); t = await textos(screen); }
        await cap(cp, 'toast-de-error');
        const toast = t.find((x) => re.test(x)) ?? '';
        const modalCerrado = await sinModal();
        const notaAhora = await nota();
        const agregarVisible = t.some((x) => /^Agregar instrucciones$/.test(x));
        await pausa(10000);
        const sigue = (await textos(screen)).some((x) => re.test(x));
        await cap(cp, 'toast-a-los-10-s');
        let cerrado = false;
        if (sigue && await screen.getByRole('button', { name: 'Cerrar aviso' }).last().tap().then(() => true, () => false)) {
          await pausa(2000); cerrado = !(await textos(screen)).some((x) => re.test(x)); await cap(cp, 'tras-la-x');
        }
        return { toast, modalCerrado, notaAhora, agregarVisible, sigue, cerrado };
      } finally {
        await restaurarRed(); await pausa(3000);
      }
    };

    // Precondición: el ítem sin instrucciones (el carro se vació y se volvió a agregar el SKU).
    await verif('TC-B2C45-APP-012', async () => {
      await tol(() => screen.getByText(/^Agregar instrucciones$/).first().tap()); await pausa(3000);
      await escribir(T1); await ocultarTeclado(screen);
      await cap('TC-B2C45-APP-012', 'modal-con-la-instruccion');
      const r = await conError('TC-B2C45-APP-012', /No pudimos agregar tu comentario/i, () => tol(() => screen.getByRole('button', { name: 'Agregar' }).first().tap()));
      const ok = /^No pudimos agregar tu comentario\. Vuelve a intentarlo\.?\s*[\[(]?CRT-026[\])]?$/i.test(r.toast) && r.modalCerrado && r.agregarVisible && !r.notaAhora && r.sigue && r.cerrado;
      return [ok, `Toast: «${r.toast || 'no apareció'}»; modal cerrado: ${r.modalCerrado}; shelf con «Agregar instrucciones»: ${r.agregarVisible}; nota: «${r.notaAhora || 'ninguna'}»; sigue a los 10 s: ${r.sigue}; la X lo cierra: ${r.cerrado}.`];
    });

    // Precondición de 013/014: el ítem con {TEXTO_INSTRUCCION_001} guardada (con red).
    for (let i = 0; i < 3 && !(await sinModal()); i++) { await disp.volver(); await pausa(1500); }
    if (!(await nota())) {
      await tol(() => screen.getByText(/^Agregar instrucciones$/).first().tap()); await pausa(3000);
      await escribir(T1); await ocultarTeclado(screen);
      await tol(() => screen.getByRole('button', { name: 'Agregar' }).first().tap()); await pausa(6000);
    }
    const notaBase = await nota();
    await cap('TC-B2C45-APP-014', 'shelf-con-la-instruccion-guardada');
    if (notaBase !== `Nota: ${T1}`) {
      for (const cp of ['TC-B2C45-APP-014', 'TC-B2C45-APP-013']) guardar(cp, 'PRECONDICION', `No se pudo dejar guardada la instrucción: nota en el shelf «${notaBase || 'ninguna'}».`);
      return;
    }

    await verif('TC-B2C45-APP-014', async () => {
      await tol(() => screen.getByText(/Editar instrucciones/).first().tap()); await pausa(3000);
      await escribir(T2); await ocultarTeclado(screen);
      await cap('TC-B2C45-APP-014', 'modal-de-edicion-con-el-texto-nuevo');
      const r = await conError('TC-B2C45-APP-014', /No pudimos editar tu comentario/i, () => tol(() => screen.getByRole('button', { name: 'Confirmar' }).first().tap()));
      const ok = /^No pudimos editar tu comentario\. Int[ée]ntalo nuevamente\.?\s*[\[(]?CRT-075[\])]?$/i.test(r.toast) && r.modalCerrado && r.notaAhora === `Nota: ${T1}` && r.sigue && r.cerrado;
      return [ok, `Toast: «${r.toast || 'no apareció'}»; modal cerrado: ${r.modalCerrado}; nota en el shelf: «${r.notaAhora || 'ninguna'}» (esperada «Nota: ${T1}»); sigue a los 10 s: ${r.sigue}; la X lo cierra: ${r.cerrado}.`];
    });
    for (let i = 0; i < 3 && !(await sinModal()); i++) { await disp.volver(); await pausa(1500); }

    await verif('TC-B2C45-APP-013', async () => {
      await tol(() => screen.getByText(/Editar instrucciones/).first().tap()); await pausa(3000);
      await ocultarTeclado(screen);
      await tol(() => screen.getByText(/Eliminar comentario/).first().tap()); await pausa(3000);
      await cap('TC-B2C45-APP-013', 'confirmacion-eliminar-comentario');
      const r = await conError('TC-B2C45-APP-013', /No pudimos eliminar tu comentario/i, () => tol(() => screen.getByText(/S[ií], eliminar/).first().tap()));
      const ok = /^No pudimos eliminar tu comentario\. Int[ée]ntalo nuevamente\.?\s*[\[(]?CRT-027[\])]?$/i.test(r.toast) && r.modalCerrado && r.notaAhora === `Nota: ${T1}` && r.sigue && r.cerrado;
      return [ok, `Toast: «${r.toast || 'no apareció'}»; modal cerrado: ${r.modalCerrado}; nota en el shelf: «${r.notaAhora || 'ninguna'}» (debe permanecer «Nota: ${T1}»); sigue a los 10 s: ${r.sigue}; la X lo cierra: ${r.cerrado}.`];
    });
  });

  test('GUEST · TC-B2C45-APP-006 (invitado)', async ({ screen, device, bundleId, plataforma: p, testData }) => {
    const T1 = token(testData, 'TEXTO_INSTRUCCION_001')!;
    await asegurarApp(screen);
    await fijarDireccionInvitado(screen, device, bundleId!, p, testData);
    await agregarDesdePdp(screen, p, token(testData, 'SKU_VALID_001')!);
    await abrirCarro(screen, p);
    await pausa(3000);
    await verif('TC-B2C45-APP-006', async () => {
      await tol(() => screen.getByText(/^Agregar instrucciones$/).first().tap()); await pausa(3000);
      await cap('TC-B2C45-APP-006', 'modal-de-nuevo-comentario-invitado');
      const campo = disp.campoDeTexto(screen).first();
      await tol(() => campo.tap()); await pausa(800); await tol(() => campo.fill(T1)); await pausa(1500);
      await ocultarTeclado(screen);
      await tol(() => screen.getByRole('button', { name: 'Agregar' }).first().tap());
      await pausa(1500); await cap('TC-B2C45-APP-006', 'guardando');
      const t = await textos(screen); const nota = t.find((x) => /^Nota:/.test(x));
      const toast = t.some((x) => /instrucci[oó]n fue agregada/i.test(x));
      await pausa(2500); await cap('TC-B2C45-APP-006', 'shelf-con-la-nota');
      return [!!nota && t.some((x) => /Editar instrucciones/.test(x)) && toast, `Invitado: nota en el shelf «${nota}»; «Editar instrucciones» visible; toast de confirmación: ${toast}.`];
    });
  });
});
