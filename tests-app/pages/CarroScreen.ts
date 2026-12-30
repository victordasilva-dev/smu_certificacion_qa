import type { Locator } from 'mobilewright';
import { BaseScreen } from './BaseScreen';

/**
 * Página "Mi carro" (v1.0.7, Android 2026-10-09): título "Mi carro", ítems `cart-item-<sku>` con su
 * cantidad `cart-quantity-<sku>`, aviso de compra mínima ("¡Solo te faltan $X para ir a pagar!") y
 * el botón "Continuar con la entrega" (`cart-checkout`), deshabilitado bajo el mínimo.
 */
export class CarroScreen extends BaseScreen {
  get titulo(): Locator {
    return this.screen.getByText('Mi carro');
  }

  get readyLocator(): Locator {
    return this.titulo;
  }

  cantidad(sku: string): Locator {
    return this.screen.getByTestId(`cart-quantity-${sku}`);
  }

  get continuarConLaEntrega(): Locator {
    return this.screen.getByTestId('cart-checkout');
  }

  get avisoCompraMinima(): Locator {
    return this.screen.getByText(/para ir a pagar/i);
  }

  /** Ítem del carro (`cart-item-<sku>`). */
  item(sku: string): Locator {
    return this.screen.getByTestId(`cart-item-${sku}`);
  }

  /** Modal "Están de vuelta" (B2C-46): productos no disponibles que recuperaron stock. */
  get modalEstanDeVuelta(): Locator {
    return this.screen.getByText(/est[áa]n de vuelta/i);
  }

  /**
   * Mensaje de promo incompleta del carro (B2C-50): "Te faltan N para la promo". En v1.0.7 es
   * hermano del `cart-item-<sku>`, no hijo: con un solo producto de promo en el carro, es único.
   */
  get mensajePromo(): Locator {
    return this.screen.getByText(/^te faltan \d+ para la promo$/i);
  }

  /** El mensaje con CTA "›" (promo Combina): botón "Te faltan N para la promo. Ver productos combinables". */
  get ctaPromoCombina(): Locator {
    return this.screen.getByRole('button', { name: /ver productos combinables/i });
  }

  /** "Llevas la promo" (promo completa). */
  get llevasLaPromo(): Locator {
    return this.screen.getByText(/^llevas la promo/i);
  }

  /** Nodos con bounds dentro de la tarjeta `cart-item-<sku>`, en orden de lectura. */
  private async nodosDelItem(sku: string): Promise<{ x: number; y: number; w: number; h: number; t: string; tipo: string }[]> {
    const todos: { x: number; y: number; w: number; h: number; t: string; tipo: string; id: string }[] = [];
    const walk = (n: any) => {
      const b = n.bounds ?? n.rect;
      if (b) todos.push({ x: b.x, y: b.y, w: b.width, h: b.height, t: String(n.label ?? n.text ?? '').trim(), tipo: String(n.type ?? '').split('.').pop()!, id: String(n.identifier ?? n.resourceId ?? '') });
      for (const c of n.children ?? []) walk(c);
    };
    for (const n of await this.screen.viewTree()) walk(n);
    const c = todos.find((n) => n.id === `cart-item-${sku}`);
    if (!c) return [];
    return todos.filter((n) => n.id !== c.id && n.x >= c.x && n.x <= c.x + c.w && n.y >= c.y && n.y <= c.y + c.h).sort((a, b) => a.y - b.y || a.x - b.x);
  }

  /** Textos de la tarjeta del ítem (nombre, precios, cantidad). */
  async textosDelItem(sku: string): Promise<string[]> {
    return (await this.nodosDelItem(sku)).map((n) => n.t).filter(Boolean);
  }

  /**
   * Botón del stepper del ítem: «+» es el botón más a la derecha de la tarjeta y «−» (o la papelera
   * con 1 unidad) el más a la izquierda. Devuelve sus `bounds` para `disp.tocarNodo`.
   */
  async botonStepper(sku: string, lado: 'mas' | 'menos'): Promise<{ x: number; y: number; w: number; h: number } | null> {
    const bs = (await this.nodosDelItem(sku)).filter((n) => n.tipo === 'Button').sort((a, b) => a.x - b.x);
    return (lado === 'mas' ? bs[bs.length - 1] : bs[0]) ?? null;
  }

  async volver(): Promise<void> {
    await this.screen.getByText('Volver').tap();
  }
}
