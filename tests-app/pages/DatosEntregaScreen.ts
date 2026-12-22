import type { Locator } from 'mobilewright';
import { BaseScreen } from './BaseScreen';

/** Un nodo plano del árbol de la app (label, testID, tipo, estado y posición). */
export interface NodoEntrega {
  tipo: string;
  id: string;
  label: string;
  enabled: boolean;
  selected: boolean;
  y: number;
}

/**
 * «Datos de entrega» (Mis Envíos) de la app nativa: tarjeta de dirección o tienda, «Fecha de
 * entrega/retiro», carrusel de días, horarios, subtotal e «Ir a pagar». Explorado en Android,
 * build v1.0.1, 2026-12-18 (B2C-148).
 *
 * - Días: RadioButton `day-YYYY-MM-DD`, label «Día seleccionado: Sáb 19 dic» / «Seleccionar día: …».
 * - Horarios: RadioButton `slot-<base64 de id|modo|inicioUTC|finUTC>`, label «Horario seleccionado:
 *   12:00 - 15:00 hrs» / «Seleccionar horario: …».
 * - Ventana confirmada: `confirmed-window-label` («Hoy, 18 de diciembre, de 12:00 - 15:00 hrs»).
 * - Los toasts no tienen testID: TextView con el texto y botón «Cerrar aviso». Duran ~4 s.
 */
export class DatosEntregaScreen extends BaseScreen {
  get readyLocator(): Locator {
    return this.screen.getByTestId('delivery-scroll');
  }
  get titulo(): Locator {
    return this.screen.getByText('Datos de entrega');
  }
  get ventanaConfirmada(): Locator {
    return this.screen.getByTestId('confirmed-window-label');
  }
  get tarjetaDestino(): Locator {
    return this.screen.getByTestId('delivery-address-card');
  }
  get irAPagar(): Locator {
    return this.screen.getByTestId('delivery-payment');
  }
  get selectorDeDias(): Locator {
    return this.screen.getByTestId('delivery-days');
  }
  dia(fecha: string): Locator {
    return this.screen.getByTestId(`day-${fecha}`);
  }
  horario(id: string): Locator {
    return this.screen.getByTestId(id);
  }
  toast(texto: RegExp): Locator {
    return this.screen.getByText(texto).first();
  }
  get cerrarAviso(): Locator {
    return this.screen.getByRole('button', { name: 'Cerrar aviso' }).first();
  }

  /** Árbol plano de la pantalla (una sola lectura). */
  async nodos(): Promise<NodoEntrega[]> {
    const out: NodoEntrega[] = [];
    const rec = (n: any) => {
      const id = n.identifier ?? n.resourceId ?? '';
      const label = n.label || n.text || '';
      if (!String(id).startsWith('com.android.systemui') && (label || id)) {
        out.push({ tipo: String(n.type ?? '').split('.').pop()!, id, label, enabled: n.isEnabled !== false, selected: !!n.isSelected, y: n.bounds?.y ?? 0 });
      }
      for (const c of n.children ?? []) rec(c);
    };
    for (const n of (await this.screen.viewTree()) as any[]) rec(n);
    return out;
  }

  /** Estado legible de la pantalla a partir de una lectura del árbol. */
  static estado(n: NodoEntrega[]) {
    const dias = n.filter((x) => /^day-\d{4}-\d{2}-\d{2}$/.test(x.id));
    const horarios = n.filter((x) => /^slot-/.test(x.id));
    const iSub = n.findIndex((x) => x.label === 'Subtotal');
    const subtotal = iSub >= 0 ? (n.slice(iSub + 1).find((x) => /^\$[\d.]+$/.test(x.label))?.label ?? '') : '';
    const pagar = n.find((x) => x.id === 'delivery-payment');
    return {
      confirmada: n.find((x) => x.id === 'confirmed-window-label')?.label ?? '',
      etiquetaFecha: n.find((x) => /^Fecha de (entrega|retiro):?$/.test(x.label))?.label ?? '',
      destino: n.find((x) => x.id === 'delivery-address-text')?.label ?? '',
      diaElegido: dias.find((x) => /^D[ií]a seleccionado/.test(x.label)),
      dias,
      horarios,
      horarioElegido: horarios.find((x) => /^Horario seleccionado/.test(x.label)),
      subtotal,
      irAPagarHabilitado: !!pagar && pagar.enabled,
      cargando: n.some((x) => /ProgressBar|ActivityIndicator/i.test(x.tipo) || /^busy$|cargando/i.test(x.label)),
      textos: n.map((x) => x.label).filter(Boolean),
    };
  }

  /** Fecha (YYYY-MM-DD, hora de Chile) de inicio de un horario, decodificada de su testID. */
  static fechaDelHorario(id: string): string {
    const partes = Buffer.from(id.replace(/^slot-/, ''), 'base64').toString('utf-8').split('|');
    const inicio = new Date(partes[2]);
    return new Date(inicio.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  }
}
