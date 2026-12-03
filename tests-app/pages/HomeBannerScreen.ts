import sharp from 'sharp';
import type { Locator } from 'mobilewright';
import { BaseScreen } from './BaseScreen';
import * as disp from '../support/dispositivo';

/**
 * Carrusel de banners del inicio del Home (`Home_Banner`, smu.carouselBanner). Verificado en Android,
 * build v1.0.1, emulador Pixel 4 API 33 (2026-12-02).
 *
 * - Cada slide es un `viewgroup` cuyo nombre accesible es el `altText` del slide («Ramazzotti
 *   Aperitivo», «Asaíto», «Lácteos», «Leches blancas»), pero **el nombre del árbol va desfasado del
 *   slide que se ve** (autoplay cada 5 s): no sirve para saber cuál está a la vista.
 * - Lo que sí dice cuál se ve es la fila de puntos bajo el carrusel: el activo es una píldora roja
 *   cuyo borde izquierdo está en x≈466 + 33·(n−1).
 * - Un toque durante la transición del autoplay cae en el slide siguiente: antes de tocar se fija el
 *   slide deslizando hacia la derecha (el carrusel no da la vuelta) y se comprueba el punto activo.
 */
const SLIDES = /^(Ramazzotti Aperitivo|As[aá][ií]to|L[áa]cteos|Leches blancas)$/i;
const Y_BANNER = 578;
const Y_PUNTOS = 833;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HomeBannerScreen extends BaseScreen {
  /** El Home ya montado (el carrusel está justo debajo del selector de entrega). */
  get readyLocator(): Locator {
    return this.screen.getByTestId('delivery-open');
  }

  /** Título de la pantalla a la que llevó el banner (listado de una categoría). */
  destino(titulo: RegExp): Locator {
    return this.screen.getByText(titulo).first();
  }

  /** Número (1..n) del slide a la vista, según el punto activo. `null` si no se ve la fila de puntos. */
  async activo(): Promise<number | null> {
    disp.soloAndroid('lectura del punto activo del carrusel por píxeles', 'medido en el emulador Android');
    const png = await disp.captura();
    for (const y of [Y_PUNTOS - 2, Y_PUNTOS, Y_PUNTOS + 2]) {
      const { data, info } = await sharp(png).extract({ left: 400, top: y, width: 300, height: 1 }).raw().toBuffer({ resolveWithObject: true });
      for (let x = 0; x < 300; x++) {
        const i = x * info.channels;
        if (data[i] > 180 && data[i + 1] < 80 && data[i + 2] < 80) return Math.round((400 + x - 466) / 33) + 1;
      }
    }
    return null;
  }

  /**
   * Espera a que el autoplay (5 s por slide) deje a la vista el primer slide, leyendo el punto activo.
   * No desliza: un deslizamiento corto sobre el carrusel puede leerse como toque y abrir otra pantalla.
   */
  async alPrimero(maxMs = 40000): Promise<void> {
    return this.alSlide(1, maxMs);
  }

  /** Espera a que el autoplay deje a la vista el slide `n` (1..n). */
  async alSlide(n: number, maxMs = 40000): Promise<void> {
    // Se espera la ENTRADA del slide (la lectura anterior era otro): así quedan casi los 5 s del
    // autoplay para tocarlo. Si ya estaba a la vista, se espera a la próxima vuelta.
    const fin = Date.now() + maxMs;
    let previo = await this.activo();
    while (Date.now() < fin) {
      const ahora = await this.activo();
      if (ahora === n && previo !== n && previo !== null) return;
      previo = ahora;
      await dormir(150);
    }
    throw new Error(`PRECONDICION_NO_DISPONIBLE: el carrusel de banners no mostró su slide ${n} en ${Math.round(maxMs / 1000)} s`);
  }

  /** Caja del carrusel sacada del árbol de esta corrida. */
  async caja(): Promise<{ x: number; y: number; w: number; h: number }> {
    let caja: { x: number; y: number; w: number; h: number } | undefined;
    const rec = (n: any) => {
      const r = n.rect ?? n.bounds;
      if (!caja && r && SLIDES.test(String(n.label ?? n.text ?? ''))) caja = { x: r.x, y: r.y, w: r.width, h: r.height };
      for (const c of n.children ?? []) rec(c);
    };
    for (const n of await this.screen.viewTree()) rec(n);
    if (!caja) throw new Error('PRECONDICION_NO_DISPONIBLE: el Home no muestra el carrusel de banners');
    return caja;
  }

  /**
   * Fija el primer slide y lo toca **sin volver a leer el árbol** (leerlo tarda ~3 s y en ese
   * tiempo el autoplay puede pasar al slide siguiente): la caja se toma antes, del árbol.
   */
  async tocarPrimero(): Promise<void> {
    return this.tocarSlide(1);
  }

  /** Fija el slide `n` (esperando el autoplay) y lo toca sin volver a leer el árbol. */
  async tocarSlide(n: number): Promise<void> {
    const c = await this.caja();
    await this.alSlide(n);
    await disp.tocarNodo(c);
  }
}
