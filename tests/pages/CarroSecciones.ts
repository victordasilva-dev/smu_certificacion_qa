import { Locator, Page } from '@playwright/test';

/**
 * Los dos acordeones del carro (B2C-37 CA3–CA6): «Mis productos» (disponibles) y «Productos no
 * disponibles» (sin stock en la tienda activa), con el carrusel de miniaturas de la sección colapsada.
 *
 * Observado el 2026-12-10 (Desktop 1440x900 y Mobile 390x844), con el carro en retiro Unimarc Los Leones:
 * - Cada encabezado es un `button` con `aria-expanded`; «Mis productos N unidades» y
 *   «Productos no disponibles N producto(s)». El de no disponibles lleva además el texto accesible
 *   «Colapsar»/«Expandir» del chevron.
 * - En Mobile cada sección cierra con un botón «Mostrar más» / «Mostrar menos».
 * - Colapsada, la sección de disponibles muestra `img` de cada producto y un tile «+N» con
 *   aria-label «y N productos más».
 * - El ítem no disponible: badge «Pronto disponible», nombre, «Faltantes: N un», «Reemplazar» y
 *   «Eliminar <nombre>»; sobre la imagen (90x90) hay un div absoluto con fondo rgba(255,255,255,0.5).
 *
 * El contenedor de cada sección es el ancestro más lejano que contiene su encabezado y no el de la
 * otra sección: en Desktop el encabezado y la lista son hermanos, en Mobile hay un nivel más.
 */
export class CarroSecciones {
  constructor(private readonly page: Page) {}

  get encabezadoDisponibles(): Locator {
    return this.page.locator('main').getByRole('button').filter({ hasText: /^\s*Mis productos/ }).first();
  }

  get encabezadoNoDisponibles(): Locator {
    return this.page.locator('main').getByRole('button').filter({ hasText: /Productos no disponibles/ }).first();
  }

  get seccionDisponibles(): Locator {
    return this.encabezadoDisponibles.locator(
      "xpath=ancestor::div[.//*[normalize-space()='Mis productos']][not(.//*[normalize-space()='Productos no disponibles'])][last()]",
    );
  }

  get seccionNoDisponibles(): Locator {
    return this.encabezadoNoDisponibles.locator(
      "xpath=ancestor::div[.//*[normalize-space()='Productos no disponibles']][not(.//*[normalize-space()='Mis productos'])][last()]",
    );
  }

  /**
   * ¿Está expandida la sección? «Mis productos» lo dice con aria-expanded; el encabezado de no disponibles
   * no lo trae (vacío, 2026-12-10) y lo dice con el texto accesible del chevron: «Colapsar» = expandida,
   * «Expandir» = colapsada. Si no hay ninguno de los dos, decide si la lista de ítems está a la vista.
   */
  async expandida(encabezado: Locator, seccion: Locator): Promise<boolean> {
    const aria = await encabezado.getAttribute('aria-expanded').catch(() => null);
    if (aria === 'true' || aria === 'false') return aria === 'true';
    const texto = ((await encabezado.getAttribute('aria-label').catch(() => null)) ?? '') + ' ' + (await encabezado.innerText().catch(() => ''));
    const etiquetas = await encabezado.locator('[aria-label]').evaluateAll((es) => es.map((e) => e.getAttribute('aria-label') ?? '').join(' ')).catch(() => '');
    const todo = `${texto} ${etiquetas}`;
    if (/\bColapsar\b/i.test(todo)) return true;
    if (/\bExpandir\b/i.test(todo)) return false;
    return this.itemsDeLista(seccion).first().isVisible().catch(() => false);
  }

  /** Carrusel de miniaturas a la vista: miniaturas visibles y ninguna fila de la lista completa. */
  async carruselVisible(seccion: Locator): Promise<boolean> {
    const filas = await this.itemsDeLista(seccion).locator('visible=true').count();
    const imgs = await this.miniaturas(seccion).locator('visible=true').count();
    const tile = await this.tileMas(seccion).locator('visible=true').count();
    return filas === 0 && imgs + tile > 0;
  }

  /** «Mostrar más» / «Mostrar menos» de una sección (Mobile). */
  mostrar(seccion: Locator): Locator {
    return seccion.getByRole('button').filter({ hasText: /^\s*Mostrar (más|menos)\s*$/ }).first();
  }

  /** Lista completa: cada ítem expandido trae «Agregar instrucciones» (disponibles) o «Faltantes» (no disponibles). */
  itemsDeLista(seccion: Locator): Locator {
    return seccion.getByText(/^(Agregar instrucciones|Faltantes: \d+ un)$/);
  }

  /** Miniaturas del carrusel de la sección colapsada. */
  miniaturas(seccion: Locator): Locator {
    return seccion.locator('img');
  }

  /** Tile «+N» del carrusel. */
  tileMas(seccion: Locator): Locator {
    return seccion.getByLabel(/^y \d+ productos? más$/);
  }

  /** Ítem no disponible por nombre: el contenedor más interno con su «Eliminar <nombre>» y «Reemplazar». */
  itemNoDisponible(nombre: string): Locator {
    return this.seccionNoDisponibles
      .locator('div')
      .filter({ has: this.page.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }) })
      .filter({ has: this.page.getByRole('button', { name: 'Reemplazar', exact: true }) })
      .last();
  }

  badge(item: Locator): Locator {
    return item.getByText('Pronto disponible', { exact: true });
  }

  faltantes(item: Locator): Locator {
    return item.getByText(/^Faltantes: \d+ un$/);
  }

  reemplazar(item: Locator): Locator {
    return item.getByRole('button', { name: 'Reemplazar', exact: true });
  }

  eliminar(nombre: string): Locator {
    return this.seccionNoDisponibles.getByRole('button', { name: `Eliminar ${nombre}`, exact: true });
  }

  /** Controles de cantidad (+/−, Sumar/Restar/Eliminar con ícono) dentro del ítem. */
  controlesCantidad(item: Locator): Locator {
    return item.getByRole('button', { name: /^(sumar|restar) /i });
  }

  /** Fondo del overlay que cubre la imagen del ítem no disponible (null si no hay overlay). */
  async overlayImagen(item: Locator): Promise<string | null> {
    return item.evaluate((el) => {
      for (const d of Array.from(el.querySelectorAll('div'))) {
        const s = getComputedStyle(d);
        const r = d.getBoundingClientRect();
        if (s.position === 'absolute' && r.width >= 40 && r.height >= 40 && /rgba\(255, 255, 255, 0?\.\d+\)/.test(s.backgroundColor)) return s.backgroundColor;
      }
      return null;
    });
  }

  /** Cierra el drawer «Están de vuelta» si el carro lo abre al cargar (ítems que recuperaron stock). */
  async cerrarEstanDeVueltaSiEsta(): Promise<boolean> {
    // El drawer se re-renderiza mientras entra deslizándose: un clic normal espera «estable» hasta agotar
    // el timeout del caso (2026-12-10). Se deja terminar la animación y se fuerza el clic en su testid.
    const entendido = this.page.getByTestId('sf-restock-confirm');
    if (!(await entendido.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false))) return false;
    for (let i = 0; i < 3 && (await entendido.isVisible().catch(() => false)); i++) {
      await this.page.waitForTimeout(800);
      await entendido.click({ force: true, timeout: 5000 }).catch(() => {});
      await entendido.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    }
    return true;
  }
}
