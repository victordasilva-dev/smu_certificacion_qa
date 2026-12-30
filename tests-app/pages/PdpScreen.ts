import type { Locator } from 'mobilewright';
import { BaseScreen } from './BaseScreen';

/**
 * PDP de la app (B2C-31), observada en Android con el build v1.0.7 (2026-10-20): título con el
 * nombre, galería (`pdp-gallery-page`, label "Imagen i de N" dentro de "Ampliar imagen i de N"),
 * corazón ("Agregar a mis productos"), compartir, "Guardar en listas", precio y PPUM, marca (botón
 * con el nombre de la marca), formato, "Agregar", el tab "Información" con sus pills (Descripción,
 * Ingredientes, Estilos de alimentación…) fijas al hacer scroll, y el bloque de precio + "Agregar"
 * fijo al pie cuando el original sale de pantalla.
 */
export class PdpScreen extends BaseScreen {
  get galeria(): Locator {
    return this.screen.getByTestId('pdp-gallery-page');
  }

  get readyLocator(): Locator {
    return this.galeria;
  }

  get agregar(): Locator {
    return this.screen.getByRole('button', { name: 'Agregar' });
  }

  get corazon(): Locator {
    return this.screen.getByRole('button', { name: 'Agregar a mis productos' });
  }

  get guardarEnListas(): Locator {
    return this.screen.getByRole('button', { name: 'Guardar en listas' });
  }

  get tabInformacion(): Locator {
    return this.screen.getByText('Información');
  }

  /** Pantalla de error al cargar el producto (visto con la red cortada, 2026-12-28, versionCode 8). */
  get errorTitulo(): Locator {
    return this.screen.getByText('Tuvimos un problema al cargar tu producto');
  }

  get errorMensaje(): Locator {
    return this.screen.getByText('Estamos trabajando para solucionarlo. Intenta nuevamente en unos segundos.');
  }

  get errorCodigo(): Locator {
    return this.screen.getByText(/^Código de error: /);
  }

  get reintentar(): Locator {
    return this.screen.getByRole('button', { name: 'Reintentar' });
  }

  get irAInicio(): Locator {
    return this.screen.getByRole('button', { name: 'Ir a inicio' });
  }

  /** Pantalla 404 de producto (deep link a un SKU inexistente), según la HU. */
  get noExisteMensaje(): Locator {
    return this.screen.getByText(/El producto que buscas no existe o ya no est[aá] disponible/);
  }

  get irAPaginaDeInicio(): Locator {
    return this.screen.getByText(/Ir a la p[aá]gina de Inicio/);
  }

  /**
   * La flecha de volver no tiene label ni testID: es el nodo pulsable a la izquierda del título
   * (primer texto bajo la barra de estado). Devuelve sus `bounds` para `disp.tocarNodo`, o null.
   */
  async flechaVolver(): Promise<{ x: number; y: number; w: number; h: number } | null> {
    const todos: { x: number; y: number; w: number; h: number; t: string; id: string }[] = [];
    const walk = (n: any) => {
      const b = n.bounds ?? n.rect;
      const id = String(n.identifier ?? n.resourceId ?? '');
      if (b && !id.startsWith('com.android.systemui')) todos.push({ x: b.x, y: b.y, w: b.width, h: b.height, t: String(n.label ?? n.text ?? ''), id });
      for (const c of n.children ?? []) walk(c);
    };
    for (const n of await this.screen.viewTree()) walk(n);
    const titulo = todos.find((n) => n.t && n.y > 60 && n.y < 300 && n.x > 80);
    if (!titulo) return null;
    const cy = titulo.y + titulo.h / 2;
    const cands = todos.filter((n) => n.x + n.w <= titulo.x + 10 && n.y <= cy && n.y + n.h >= cy && n.w > 20 && n.w < 260 && n.h < 260);
    return cands.sort((a, b) => a.w * a.h - b.w * b.h)[0] ?? null;
  }

  /**
   * «Compartir» no tiene label, testID ni rol de botón: es el ícono justo debajo del corazón de la
   * PDP (el primero de la pantalla; los demás corazones son de tarjetas de carruseles). Devuelve sus
   * `bounds` para `disp.tocarNodo`, o null. Si el árbol no expone el nodo, el centro de la zona
   * bajo el corazón (mismo ancho) sale igual de los bounds del corazón.
   */
  async botonCompartir(): Promise<{ x: number; y: number; w: number; h: number } | null> {
    const todos: { x: number; y: number; w: number; h: number; t: string }[] = [];
    const walk = (n: any) => {
      const b = n.bounds ?? n.rect;
      if (b) todos.push({ x: b.x, y: b.y, w: b.width, h: b.height, t: String(n.label ?? n.text ?? '') });
      for (const c of n.children ?? []) walk(c);
    };
    for (const n of await this.screen.viewTree()) walk(n);
    const corazon = todos.filter((n) => n.t === 'Agregar a mis productos' || n.t === 'Quitar de mis productos').sort((a, b) => a.y - b.y)[0];
    if (!corazon) return null;
    const cx = corazon.x + corazon.w / 2;
    const debajo = todos.filter((n) => !n.t && n.x <= cx && n.x + n.w >= cx && n.y >= corazon.y + corazon.h - 5 && n.y < corazon.y + corazon.h + 60 && n.w < corazon.w * 2 && n.h < corazon.h * 2);
    return debajo.sort((a, b) => a.w * a.h - b.w * b.h)[0] ?? { x: corazon.x, y: corazon.y + corazon.h + Math.round(corazon.h * 0.25), w: corazon.w, h: corazon.h };
  }

  pill(nombre: string): Locator {
    return this.screen.getByText(nombre).first();
  }

  texto(t: string | RegExp): Locator {
    return this.screen.getByText(t);
  }

  /** Todos los textos y labels de la pantalla, en orden de árbol. */
  async textos(): Promise<{ t: string; y: number; id: string }[]> {
    const out: { t: string; y: number; id: string }[] = [];
    const walk = (n: any) => {
      const t = (n.label ?? n.text ?? n.value ?? '').toString().trim();
      const id = (n.identifier ?? n.resourceId ?? '').toString();
      if (t || id) out.push({ t, y: n.bounds?.y ?? n.rect?.y ?? -1, id });
      for (const c of n.children ?? []) walk(c);
    };
    for (const n of await this.screen.viewTree()) walk(n);
    return out;
  }

  /** "Imagen i de N" de la galería. */
  async posicionGaleria(): Promise<{ i: number; n: number } | null> {
    const t = (await this.textos()).find((x) => /^Imagen \d+ de \d+$/.test(x.t));
    const m = t ? /^Imagen (\d+) de (\d+)$/.exec(t.t) : null;
    return m ? { i: Number(m[1]), n: Number(m[2]) } : null;
  }
}
