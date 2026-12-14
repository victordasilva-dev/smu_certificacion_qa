import { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';
import { CookieConsentBanner } from './CookieConsentBanner';
import { HeaderFull } from './HeaderFull';
import { clasificarPrecios, PrecioClasificado } from './clasificarPrecios';

/**
 * Página de detalle de producto (PDP) — el objeto de la HU B2C-31.
 *
 * La PDP no expone encabezados: el nombre del producto es un `<p>` dentro de
 * `unimarc-product-core` y los títulos de carrusel no existen en este ambiente, así que nada aquí
 * se localiza por `h1`/`h2`. Lo que sí es estable son los `data-testid` del bloque principal, la
 * galería y el breadcrumb, y por ahí van los locators.
 *
 * El `path` se deja vacío porque a la PDP se llega navegando desde la PLP o desde un carrusel —
 * que es lo que los TC piden— y no por su URL: `irA(sku)` existe solo para el caso de la URL
 * inválida, donde el producto no se puede alcanzar de ninguna otra forma.
 */
export class PDPPage extends BasePage {
  protected readonly path = '';

  readonly header = new HeaderFull(this.page);
  readonly cookies = new CookieConsentBanner(this.page);

  get root(): Locator {
    return this.page.locator('[data-testid="unimarc-pdp"]');
  }

  /** Bloque principal: breadcrumb + galería + info/precios/botones + tabs. */
  get core(): Locator {
    return this.page.locator('[data-testid="unimarc-product-core"]');
  }

  get readyLocator(): Locator {
    return this.core;
  }

  // ---------------------------------------------------------------- breadcrumb

  /**
   * Los niveles de categoría del breadcrumb.
   *
   * El botón "Inicio" y el nombre del producto son **hermanos** del `nav`, no items suyos: por eso
   * el recuento de niveles sale de los `sf-crumb-item` y no del texto completo de la barra.
   */
  get nivelesDeBreadcrumb(): Locator {
    return this.page.locator('[data-testid="sf-crumb-item"]');
  }

  get breadcrumb(): Locator {
    return this.page.locator('nav[aria-label="breadcrumb"]');
  }

  /**
   * El "Inicio" con el que abre el breadcrumb.
   *
   * Es un icono sin texto, así que no aparece en el `innerText` de la ruta ni entre los
   * `sf-crumb-item`: leer el breadcrumb como cadena hace concluir que la estructura arranca en la
   * categoría N1 y que falta el primer nivel que pide CA1. Su ancla es el `aria-label`.
   */
  get inicioDelBreadcrumb(): Locator {
    return this.page.locator('[aria-label="Inicio"]').first();
  }

  async rutaDeBreadcrumb(): Promise<string[]> {
    return (await this.nivelesDeBreadcrumb.allInnerTexts()).map((t) => t.trim());
  }

  /**
   * La ruta del breadcrumb una vez que dejó de crecer.
   *
   * El breadcrumb se pinta por niveles: leído en cuanto el bloque principal existe, devuelve una
   * ruta a medias. Eso no rompe el caso de forma visible —devuelve una lista más corta, no un
   * error— y por eso es peligroso: en TC-B2C31-D-001 hacía que dos lecturas del mismo producto
   * salieran distintas y que un reintento diera por bueno lo que la primera pasada había
   * detectado. Se espera a que dos lecturas seguidas coincidan antes de devolver nada.
   */
  async rutaDeBreadcrumbEstable(): Promise<string[]> {
    await this.breadcrumb.waitFor({ state: 'visible', timeout: 30000 });
    let anterior = await this.rutaDeBreadcrumb();
    for (let intento = 0; intento < 20; intento += 1) {
      await this.page.waitForTimeout(300);
      const actual = await this.rutaDeBreadcrumb();
      if (actual.length > 0 && actual.join('>') === anterior.join('>')) return actual;
      anterior = actual;
    }
    return anterior;
  }

  // ---------------------------------------------------------------- galería

  get miniaturas(): Locator {
    return this.page.locator('[data-testid="product-gallery-thumb"]');
  }

  get imagenPrincipal(): Locator {
    return this.page.locator('[data-testid="product-gallery-main"]');
  }

  get zoomAcercar(): Locator {
    return this.page.locator('[data-testid="product-gallery-zoom-in"]');
  }

  // ---------------------------------------------------------------- info y acciones

  /** Nombre del producto, tal como lo muestra el breadcrumb al final de la ruta. */
  get nombreDelProducto(): Locator {
    return this.core.locator('p').filter({ hasNotText: /^\$/ }).first();
  }

  /** Enlace de la marca. En este storefront apunta a una búsqueda, no a un filtro de marca. */
  get marca(): Locator {
    return this.core.locator('a[href^="/search"]');
  }

  get favoritos(): Locator {
    return this.core.getByRole('button', { name: /guardar en favoritos/i }).first();
  }

  get compartir(): Locator {
    return this.core.getByRole('button', { name: /compartir/i }).first();
  }

  get guardarEnListas(): Locator {
    return this.core.getByRole('button', { name: /guardar en listas/i }).first();
  }

  get agregar(): Locator {
    return this.core.getByRole('button', { name: 'Agregar', exact: true }).first();
  }

  /**
   * Precio, PPUM y cucardas **del producto**, sin lo que aportan los carruseles.
   *
   * `unimarc-product-core` no envuelve solo la ficha: cuelgan de él también los tabs y el
   * carrusel de productos similares, con un precio por tarjeta. Contando sobre el contenedor
   * entero, un producto con un solo precio aparenta tener siete, y el máximo de 3 que pide la HU
   * falla por elementos que no son de este producto. Por eso se excluyen los subárboles de los
   * tabs antes de mirar nada.
   */
  async datosDelProducto(): Promise<{ precios: string[]; ppum: string[]; cucardas: string[] }> {
    return this.core.evaluate((core) => {
      const fuera = new Set<Element>();
      core.querySelectorAll('[role="tablist"], [role="tabpanel"]').forEach((el) => {
        fuera.add(el);
        el.querySelectorAll('*').forEach((hijo) => fuera.add(hijo));
      });
      const hojas = [...core.querySelectorAll('p, span, div')]
        .filter((el) => !fuera.has(el) && el.children.length === 0)
        .map((el) => (el.textContent ?? '').trim())
        .filter(Boolean);

      const precios = hojas.filter((t) => /^\$\s?[\d.]+/.test(t));
      const ppum = hojas.filter((t) => /^\(\$[\d.]+ x /.test(t));
      const cucardas = [
        ...new Set(hojas.filter((t) => /^(nuevo|oferta|club unimarc|patrocinado|destacado|exclusivo)$/i.test(t))),
      ];
      return { precios, ppum, cucardas };
    });
  }

  /** Los precios visibles del producto, para las aserciones que necesitan un locator. */
  get precios(): Locator {
    return this.core.locator('p').filter({ hasText: /^\$\s?[\d.]+/ });
  }

  // ---------------------------------------------------------------- tabs

  get tabs(): Locator {
    return this.page.getByRole('tab');
  }

  tab(nombre: RegExp): Locator {
    return this.page.getByRole('tab', { name: nombre });
  }

  async tabActivo(): Promise<string | null> {
    const activo = this.page.locator('[role="tab"][aria-selected="true"]');
    return (await activo.count()) ? (await activo.first().innerText()).trim() : null;
  }

  // ---------------------------------------------------------------- carruseles de recomendación (B2C-6)

  /** Título del carrusel "Recomendados para ti". Solo se espera con sesión iniciada. */
  get recomendadosParaTi(): Locator {
    return this.page.getByText(/recomendados para ti/i);
  }

  get footer(): Locator {
    return this.page.locator('footer').first();
  }

  /**
   * Lleva la PDP hasta el final, como el usuario que hace scroll.
   *
   * Se baja en dos tiempos porque los carruseles se montan tarde: el primer scroll dispara la
   * carga diferida y la página crece, así que con uno solo no se llega al final real.
   */
  async scrollAlFinal(): Promise<void> {
    for (let i = 0; i < 3; i += 1) {
      await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    }
  }

  /** Deja en pantalla el final del contenido de la PDP junto con el comienzo del footer. */
  async encuadrarFinDelContenido(): Promise<void> {
    await this.page.evaluate(() => {
      const footer = document.querySelector('footer');
      if (footer) window.scrollTo(0, footer.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.85);
    });
  }

  /**
   * Distancia en px entre el último contenido visible de la PDP y el footer.
   *
   * Un carrusel que no se renderiza puede dejar su contenedor con alto reservado: eso es el
   * "espacio vacío" que el TC pide descartar. Se mide contra los hijos de la raíz de la PDP con
   * alto > 0, que es donde cuelgan los slots de los carruseles.
   */
  async huecoAntesDelFooter(): Promise<number> {
    return this.page.evaluate(() => {
      const pdp = document.querySelector('[data-testid="unimarc-pdp"]');
      const footer = document.querySelector('footer');
      if (!pdp || !footer) return Number.NaN;
      const fondos = [...pdp.querySelectorAll('*')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.height > 0 && r.width > 0)
        .map((r) => r.bottom);
      return Math.round(footer.getBoundingClientRect().top - Math.max(...fondos));
    });
  }

  // ---------------------------------------------------------------- estados

  /** Pantalla de producto inexistente. */
  get pantalla404(): Locator {
    return this.page.getByText(/el producto que buscas no existe o ya no est/i);
  }

  get irAInicio(): Locator {
    return this.page.getByRole('button', { name: /ir a la p[áa]gina de inicio/i });
  }

  /** Pantalla de fallo técnico de carga que declara la HU (CA21). */
  get pantallaDeError(): Locator {
    return this.page.getByText(/tuvimos un problema al cargar tu producto/i);
  }

  get reintentar(): Locator {
    return this.page.getByRole('button', { name: /reintentar/i });
  }

  /** Navega a la PDP por SKU. Solo para el caso de la URL inválida. */
  async irA(sku: string): Promise<this> {
    await this.page.goto(`/product/${sku}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    return this;
  }

  /**
   * La categoría por defecto del producto: el destino del último nivel del breadcrumb. Sirve para
   * llegar a la PLP de un SKU declarado cuando la fila no declara la PLP (B2C-62).
   */
  async categoriaPorDefecto(): Promise<string | null> {
    if ((await this.nivelesDeBreadcrumb.count()) === 0) return null;
    return this.nivelesDeBreadcrumb.last().locator('a').first().getAttribute('href');
  }

  /** Abre la PDP por SKU (`/product/<SKU>`, que redirige a la URL canónica `.html`) y espera la ficha. */
  async abrir(sku: string): Promise<this> {
    await this.irA(sku);
    await this.cookies.aceptarSiAparece();
    await this.waitUntilReady();
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    return this;
  }

  // ---------------------------------------------------------------- Mobile (B2C-31 M)

  /** El "Inicio" con que abre el breadcrumb: un botón con ese nombre accesible, hermano del `nav`. */
  get inicio(): Locator {
    return this.page.locator('main').getByRole('button', { name: 'Inicio', exact: true }).first();
  }

  /** Galería en Mobile: imagen a ancho completo. */
  get galeriaMobile(): Locator {
    return this.page.locator('[data-testid="product-gallery-main-mobile"]').locator('visible=true').first();
  }

  get listaDeTabs(): Locator {
    return this.page.getByRole('tablist').first();
  }

  get panelActivo(): Locator {
    return this.page.locator('[role="tabpanel"]:not([hidden])').first();
  }

  get vanBienJuntos(): Locator {
    return this.page.getByText(/van bien juntos/i);
  }

  /** El corazón ya marcado: el botón cambia su `aria-label` a "Quitar de favoritos". */
  get favoritoMarcado(): Locator {
    return this.core.getByRole('button', { name: /quitar de favoritos/i }).first();
  }

  /** Color de relleno del corazón de la ficha. */
  async colorDelCorazon(): Promise<string> {
    return this.core
      .locator('button[aria-label*="favorito" i]')
      .first()
      .evaluate((b) => getComputedStyle(b.querySelector('svg path') ?? b).fill);
  }

  /** Modal "Agregar como lista" que abre "Guardar en listas". */
  get modalListas(): Locator {
    return this.page.locator('[role="dialog"]').filter({ hasText: /agregar como lista/i }).locator('visible=true').first();
  }

  /** Botón "Guardar en listas" que se ve (en Mobile hay uno por variante de layout). */
  get guardarEnListasVisible(): Locator {
    return this.page.locator('button:has-text("Guardar en listas")').locator('visible=true').first();
  }

  /** Corazón visible de la ficha. */
  get favoritosVisible(): Locator {
    return this.core.locator('button[aria-label*="favorito" i]').locator('visible=true').first();
  }

  get compartirVisible(): Locator {
    return this.core.getByRole('button', { name: /compartir/i }).locator('visible=true').first();
  }

  get agregarVisible(): Locator {
    return this.core.getByRole('button', { name: 'Agregar', exact: true }).locator('visible=true').first();
  }

  // ---------------------------------------------------------------- galería (B2C-31 D-003, M-007 a M-010)

  /** Contenedor de los dots de la galería en Mobile (vertical, a la izquierda de la imagen). */
  get dotsGaleria(): Locator {
    return this.page.locator('[data-testid="product-gallery-dots"]').locator('visible=true').first();
  }

  /** Cada dot: un botón "Ampliar imagen N". */
  get dots(): Locator {
    return this.dotsGaleria.locator('button');
  }

  /** Estado de la galería cuando el producto no tiene imagen ("Imagen no disponible"). */
  get galeriaVacia(): Locator {
    return this.page.locator('[data-testid="product-gallery-empty"]').locator('visible=true').first();
  }

  /** Modal de la galería de Mobile: imagen principal centrada + miniaturas debajo. */
  get modalGaleria(): Locator {
    return this.page.locator('[role="dialog"]').filter({ has: this.page.locator('[data-testid="product-gallery-modal-main"]') }).locator('visible=true').first();
  }

  get imagenDelModal(): Locator {
    return this.modalGaleria.locator('[data-testid="product-gallery-modal-main"]');
  }

  get miniaturasDelModal(): Locator {
    return this.modalGaleria.locator('[data-testid="product-gallery-thumb"]');
  }

  /** Controles de zoom dentro del modal de la galería (Mobile no debe tener ninguno). */
  get zoomEnModal(): Locator {
    return this.modalGaleria.locator('[data-testid*="zoom"], [aria-label*="zoom" i], [aria-label*="acercar" i]');
  }

  get zoomAlejar(): Locator {
    return this.page.locator('[data-testid="product-gallery-zoom-out"]');
  }

  /** "-02.jpg" de la URL de una imagen de la galería: identifica cuál de las fotos del producto es. */
  static fotoDe(src: string | null): string {
    return (src ?? '').match(/-0\d+\.(jpg|png|webp)/i)?.[0] ?? (src ?? '');
  }

  /** Escala aplicada a la imagen principal de Desktop (1 sin zoom, 1.5 con zoom +). */
  async escalaImagenPrincipal(): Promise<number> {
    return this.imagenPrincipal.evaluate((img) => {
      const t = getComputedStyle(img).transform;
      const m = t.match(/matrix\(([^,]+)/);
      return m ? Number(m[1]) : 1;
    });
  }

  /** Imagen principal de Mobile: ancho renderizado, ancho del viewport y resolución de origen. */
  async medidasGaleriaMobile(): Promise<{ ancho: number; viewport: number; naturalWidth: number; src: string }> {
    return this.galeriaMobile.evaluate((img) => ({
      ancho: Math.round(img.getBoundingClientRect().width),
      viewport: window.innerWidth,
      naturalWidth: (img as HTMLImageElement).naturalWidth,
      src: img.getAttribute('src') ?? '',
    }));
  }

  // ---------------------------------------------------------------- compartir en Desktop (D-006)

  /** Modal "Compartir productos" que el CA7 pide para Desktop. */
  get modalCompartir(): Locator {
    return this.page.locator('[role="dialog"]').filter({ hasText: /compartir productos/i }).locator('visible=true').first();
  }

  // ---------------------------------------------------------------- 404 (M-044 a M-046)

  /** `true` si la pantalla 404 de producto muestra una imagen de apoyo visible. */
  async imagenDe404(): Promise<boolean> {
    return this.pantalla404.first().evaluate((el) => {
      let c: Element | null = el;
      for (let i = 0; i < 6 && c; i++, c = c.parentElement) {
        const img = [...c.querySelectorAll('img, svg')].find((i2) => {
          const r = i2.getBoundingClientRect();
          return r.width >= 40 && r.height >= 40;
        });
        if (img) return true;
      }
      return false;
    });
  }

  // ---------------------------------------------------------------- precios de oferta (M-018)

  /**
   * Los precios de la ficha con su color y decoración, y el color del nombre del producto como
   * referencia del texto estándar. "Color de acento" se verifica contra esa referencia.
   */
  async estilosDePrecios(): Promise<{ precios: { texto: string; color: string; tachado: boolean; fontSize: number }[]; colorTexto: string }> {
    return this.core.evaluate((core) => {
      const fuera = new Set<Element>();
      core.querySelectorAll('[role="tablist"], [role="tabpanel"]').forEach((el) => {
        fuera.add(el);
        el.querySelectorAll('*').forEach((h) => fuera.add(h));
      });
      const hojas = [...core.querySelectorAll('*')].filter(
        (el) => !fuera.has(el) && el.children.length === 0 && (el as HTMLElement).offsetParent !== null,
      ) as HTMLElement[];
      const precios = hojas
        .filter((el) => /^(antes:\s*)?\$[\d.]+$/i.test((el.textContent ?? '').trim()))
        .map((el) => {
          const cs = getComputedStyle(el);
          const pd = getComputedStyle(el.parentElement!).textDecorationLine;
          return {
            texto: (el.textContent ?? '').trim(),
            color: cs.color,
            tachado: cs.textDecorationLine.includes('line-through') || pd.includes('line-through'),
            fontSize: parseFloat(cs.fontSize),
          };
        });
      const h1 = document.querySelector('h1') as HTMLElement | null;
      return { precios, colorTexto: h1 ? getComputedStyle(h1).color : '' };
    });
  }

  // ---------------------------------------------------------------- sticky y Van bien juntos (D-009, M-030, M-037)

  /** Título h2 "Van bien juntos". */
  get tituloVanBienJuntos(): Locator {
    return this.page.getByRole('heading', { level: 2, name: /van bien juntos/i });
  }

  /** Recorre la página hasta el final para que los carruseles diferidos se monten. */
  async recorrerHastaElFinal(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await this.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await this.page.waitForTimeout(2500);
    }
  }

  /**
   * Barra fija (position: fixed) con el bloque de datos y "Agregar" de Mobile, si está a la vista.
   * Devuelve su texto y caja, o `null` si no hay ninguna barra fija con "Agregar".
   */
  async barraFijaDeCompra(): Promise<{ top: number; alto: number; texto: string } | null> {
    return this.page.evaluate(() => {
      const fijos = [...document.querySelectorAll('body *')].filter((e) => {
        if (getComputedStyle(e).position !== 'fixed') return false;
        const r = e.getBoundingClientRect();
        return r.height > 40 && r.top < window.innerHeight && r.bottom > 0;
      });
      const barra = fijos.find((e) => [...e.querySelectorAll('button')].some((b) => /^agregar$/i.test((b as HTMLElement).innerText.trim())));
      if (!barra) return null;
      const r = barra.getBoundingClientRect();
      return { top: Math.round(r.top), alto: Math.round(r.height), texto: (barra as HTMLElement).innerText.replace(/\s+/g, ' ').trim() };
    });
  }

  /** Columna derecha de Desktop (info, precios, Agregar): su `position` y su top en pantalla. */
  async columnaDeInfoDesktop(): Promise<{ position: string; top: number }> {
    return this.agregar.evaluate((b) => {
      let p: HTMLElement | null = b as HTMLElement;
      while (p && p !== document.body && getComputedStyle(p).position !== 'sticky') p = p.parentElement;
      const el = p && p !== document.body ? p : (b as HTMLElement);
      return { position: getComputedStyle(el).position, top: Math.round(el.getBoundingClientRect().top) };
    });
  }

  /** Productos y desplazamiento horizontal del carrusel "Van bien juntos". */
  async carruselVanBienJuntos(): Promise<{ productos: number; scrollWidth: number; clientWidth: number } | null> {
    return this.tituloVanBienJuntos.evaluate((h) => {
      let c: Element | null = h.parentElement;
      for (let i = 0; i < 5 && c; i++, c = c.parentElement) {
        const desplazable = [...c.querySelectorAll('*')].find((e) => {
          const s = getComputedStyle(e);
          return (s.overflowX === 'auto' || s.overflowX === 'scroll') && e.scrollWidth > e.clientWidth + 10;
        }) as HTMLElement | undefined;
        if (desplazable) {
          const productos = desplazable.querySelectorAll('a[href*=".html"], img').length;
          return { productos, scrollWidth: desplazable.scrollWidth, clientWidth: desplazable.clientWidth };
        }
      }
      return null;
    });
  }

  // ---------------------------------------------------------------- Combina la promo (B2C-51)

  /** El botón "😎 Combina la promo" de la ficha (no los de las tarjetas del carrusel). */
  get combinaLaPromo(): Locator {
    return this.core.getByRole('button', { name: /combina la promo/i }).locator('visible=true').first();
  }

  /** El drawer "Combina la promo" ("0 / N productos" + una tarjeta por variante). */
  get drawerCombinaLaPromo(): Locator {
    return this.page.locator('[role="dialog"]').filter({ hasText: /combina la promo/i }).locator('visible=true').first();
  }

  // ---------------------------------------------------------------- oferta (B2C-51)

  /**
   * Los textos de la ficha que se pintan tachados (precio lista de una oferta), con su color, y
   * el badge de descuento ("23%") con su fondo. Fuera de tabs y carruseles, como `textosDeLaFicha`.
   */
  async marcasDeOferta(): Promise<{
    tachados: { texto: string; color: string; y: number }[];
    badge: { texto: string; fondo: string } | null;
    antes: boolean;
  }> {
    return this.core.evaluate((core) => {
      const fuera = new Set<Element>();
      core.querySelectorAll('[role="tablist"], [role="tabpanel"]').forEach((el) => {
        fuera.add(el);
        el.querySelectorAll('*').forEach((h) => fuera.add(h));
      });
      const hojas = [...core.querySelectorAll('*')].filter(
        (el) => !fuera.has(el) && el.children.length === 0 && (el as HTMLElement).offsetParent !== null,
      ) as HTMLElement[];
      const tachados = hojas
        .filter((el) => getComputedStyle(el).textDecorationLine.includes('line-through'))
        .map((el) => ({
          texto: (el.textContent ?? '').trim(),
          color: getComputedStyle(el).color,
          y: Math.round(el.getBoundingClientRect().top + window.scrollY),
        }));
      const b = hojas.find((el) => /^\d+\s?%$/.test((el.textContent ?? '').trim()));
      const badge = b ? { texto: (b.textContent ?? '').trim(), fondo: getComputedStyle(b).backgroundColor } : null;
      const antes = hojas.some((el) => /^antes:?/i.test((el.textContent ?? '').trim()));
      return { tachados, badge, antes };
    });
  }

  // ---------------------------------------------------------------- stepper (B2C-31 M-023..028)

  /**
   * El stepper que reemplaza a "Agregar" cuando el producto está en el carro: "En carro" + "N un."
   * y los botones "Quitar del carro" y "Aumentar cantidad" (sus nombres accesibles).
   */
  get aumentarCantidad(): Locator {
    return this.core.getByRole('button', { name: 'Aumentar cantidad' }).locator('visible=true').first();
  }

  get quitarDelCarro(): Locator {
    return this.core.getByRole('button', { name: 'Quitar del carro' }).locator('visible=true').first();
  }

  /** "N un." / "N kg", el texto que sigue a "En carro". */
  get cantidadEnCarro(): Locator {
    return this.core.getByText(/^en carro$/i).first().locator('xpath=following-sibling::*[1]');
  }

  async unidadesEnCarro(): Promise<number> {
    const texto = (await this.cantidadEnCarro.innerText()).trim();
    return Number(texto.match(/[\d.,]+/)?.[0]?.replace(',', '.') ?? NaN);
  }

  /** Tag "Pronto disponible" de la ficha: el producto sin stock para el método de entrega activo. */
  get prontoDisponible(): Locator {
    return this.core.getByText(/^pronto disponible$/i).locator('visible=true').first();
  }

  /** Label FOMO "Últimas unidades" de la ficha (stock visible bajo el umbral). */
  get ultimasUnidades(): Locator {
    return this.core.getByText(/^[úu]ltimas unidades$/i).locator('visible=true').first();
  }

  /** Aviso del cartlimit ("Usted ha agregado la cantidad máxima de productos"). */
  get mensajeCantidadMaxima(): Locator {
    return this.page.getByText(/usted ha agregado la cantidad m[aá]xima de productos/i).first();
  }

  get marcaVisible(): Locator {
    return this.core.locator('a[href^="/search"]').locator('visible=true').first();
  }

  /**
   * Los textos de la ficha (fuera de tabs y carruseles), en orden de pantalla.
   *
   * Generaliza `datosDelProducto`: ahí viven los precios, el 💎 del precio de socio, los textos
   * "Lleva N por $X", "Pronto disponible" y el botón "Combina la promo" del producto, sin los de
   * las tarjetas del carrusel de similares, que cuelgan del mismo contenedor.
   */
  async textosDeLaFicha(): Promise<string[]> {
    return this.core.evaluate((core) => {
      const fuera = new Set<Element>();
      core.querySelectorAll('[role="tablist"], [role="tabpanel"]').forEach((el) => {
        fuera.add(el);
        el.querySelectorAll('*').forEach((h) => fuera.add(h));
      });
      return [...core.querySelectorAll('*')]
        .filter((el) => !fuera.has(el) && el.children.length === 0 && (el as HTMLElement).offsetParent !== null)
        .map((el) => (el.textContent ?? '').trim())
        .filter(Boolean);
    });
  }

  /**
   * El bloque de precios de la ficha, en orden vertical, con el peso visual de cada texto (B2C-51).
   *
   * Cada entrada es un precio ("$7.690", "$2.450 c/u", "Lleva 2 por $12.490", "3 por 2 a $4.900")
   * o un PPUM ("($15.380 x kg)"), con su tamaño de fuente y peso: "destacado" se mide por eso.
   * `socio` marca el precio que sigue al 💎 (precio de membresía).
   */
  async bloqueDePrecios(): Promise<
    { texto: string; tipo: 'precio' | 'compuesto' | 'ppum'; fontSize: number; fontWeight: number; y: number; socio: boolean }[]
  > {
    return this.core.evaluate((core) => {
      const fuera = new Set<Element>();
      core.querySelectorAll('[role="tablist"], [role="tabpanel"]').forEach((el) => {
        fuera.add(el);
        el.querySelectorAll('*').forEach((h) => fuera.add(h));
      });
      const hojas = [...core.querySelectorAll('*')].filter(
        (el) => !fuera.has(el) && el.children.length === 0 && (el as HTMLElement).offsetParent !== null,
      ) as HTMLElement[];
      type Entrada = { texto: string; tipo: 'precio' | 'compuesto' | 'ppum'; fontSize: number; fontWeight: number; y: number; socio: boolean };
      const out: Entrada[] = [];
      let socio = false;
      for (const el of hojas) {
        const t = (el.textContent ?? '').trim();
        if (t === '💎') {
          socio = true;
          continue;
        }
        let tipo: Entrada['tipo'] | null = null;
        if (/^\(\$[\d.]+ x /.test(t)) tipo = 'ppum';
        else if (/^(lleva\s+\d+\s+por\s+\$[\d.]+|\d+\s+por\s+\d+\s+a\s+\$[\d.]+)$/i.test(t)) tipo = 'compuesto';
        else if (/^\$[\d.]+(\s*c\/u)?$/.test(t)) tipo = 'precio';
        if (!tipo) continue;
        const cs = getComputedStyle(el);
        out.push({
          texto: t,
          tipo,
          fontSize: parseFloat(cs.fontSize),
          fontWeight: Number(cs.fontWeight),
          y: Math.round(el.getBoundingClientRect().top + window.scrollY),
          socio: tipo !== 'ppum' && socio,
        });
        if (tipo !== 'ppum') socio = false;
      }
      return out;
    });
  }

  /**
   * Las secciones de la PDP en el orden vertical en que se ven, de las que estén presentes.
   *
   * Breadcrumb, galería, bloque de info (ancla: Agregar), tabs, "Van bien juntos" y "Recomendados
   * para ti". Lo que no se renderiza no aparece en la lista.
   */
  async ordenDeSecciones(): Promise<{ nombre: string; y: number }[]> {
    const secciones: [string, Locator][] = [
      ['breadcrumb', this.breadcrumb.locator('visible=true').first()],
      ['galeria', this.galeriaMobile],
      // El bloque de información se ancla en la marca: el "Agregar" visible puede ser el de la
      // barra fija inferior, cuya posición depende del scroll y no del orden de la página.
      ['informacion', this.marcaVisible],
      ['tabs', this.listaDeTabs],
      ['van bien juntos', this.vanBienJuntos.locator('visible=true').first()],
      ['recomendados para ti', this.recomendadosParaTi.locator('visible=true').first()],
    ];
    const vistas: { nombre: string; y: number }[] = [];
    for (const [nombre, loc] of secciones) {
      if ((await loc.count()) === 0) continue;
      const y = await loc.evaluate((el) => el.getBoundingClientRect().top + window.scrollY).catch(() => null);
      if (y !== null) vistas.push({ nombre, y: Math.round(y) });
    }
    return vistas.sort((a, b) => a.y - b.y);
  }

  /** Lleva a la vista la lista de tabs. */
  async irATabs(): Promise<void> {
    await this.listaDeTabs.scrollIntoViewIfNeeded();
    await this.page.waitForTimeout(1500);
  }

  // ---------------------------------------------------------------- carga lenta y skeleton

  /**
   * Retrasa cada petición de la página, a la manera de un "Slow 3G": webkit no tiene el throttling
   * de red de DevTools, así que se frena por ruta. Se llama antes de navegar.
   */
  async ralentizarRed(ms = 600): Promise<void> {
    await this.page.route('**/*', async (route) => {
      await new Promise((r) => setTimeout(r, ms));
      await route.continue().catch(() => {});
    });
  }

  /**
   * Registra, desde antes del primer byte, si la página pasó por un estado de skeleton y si la
   * ficha (`unimarc-product-core`) ya estaba montada en ese momento. Un muestreo desde fuera se
   * pierde estados que duran milisegundos.
   */
  async registrarSkeletons(): Promise<void> {
    await this.page.addInitScript(() => {
      const w = window as unknown as { __skeleton: { max: number; conFicha: boolean; muestras: number } };
      w.__skeleton = { max: 0, conFicha: false, muestras: 0 };
      const medir = () => {
        const n = document.querySelectorAll('.chakra-skeleton, [class*="skeleton" i], [data-testid*="skeleton" i]').length;
        w.__skeleton.muestras += 1;
        if (n > w.__skeleton.max) w.__skeleton.max = n;
        if (n > 0 && document.querySelector('[data-testid="unimarc-product-core"]')) w.__skeleton.conFicha = true;
      };
      new MutationObserver(medir).observe(document, { childList: true, subtree: true, attributes: true });
      setInterval(medir, 50);
    });
  }

  async skeletonsRegistrados(): Promise<{ max: number; conFicha: boolean; muestras: number }> {
    return this.page.evaluate(() => (window as unknown as { __skeleton: { max: number; conFicha: boolean; muestras: number } }).__skeleton);
  }

  // ---------------------------------------------------------------- compartir

  /**
   * Instala una Web Share API que registra lo que la página comparte. Un navegador de teléfono
   * real la trae y abre con ella el share nativo; el webkit de Playwright no, y sin ella la PDP
   * cae a su diálogo propio ("Copiar enlace"), que no es el camino que certifica el TC.
   */
  async simularWebShare(): Promise<void> {
    await this.page.addInitScript(() => {
      const w = window as unknown as { __compartidos: unknown[] };
      w.__compartidos = [];
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (datos: unknown) => {
          w.__compartidos.push(datos);
        },
      });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    });
  }

  async compartidos(): Promise<{ title?: string; url?: string; text?: string }[]> {
    return this.page.evaluate(() => (window as unknown as { __compartidos: { title?: string; url?: string }[] }).__compartidos ?? []);
  }

  /** ¿Queda el bloque principal completo dentro del viewport, sin necesidad de scroll? */
  async cabeEnLaPrimeraVista(elemento: Locator): Promise<boolean> {
    const caja = await elemento.boundingBox();
    const viewport = this.page.viewportSize();
    if (!caja || !viewport) return false;
    return caja.y >= 0 && caja.y + caja.height <= viewport.height;
  }

  // ---------------------------------------------------------------- ficha del producto (B2C-168)

  /**
   * El bloque de compra del producto, sin los carruseles: el contenedor más interno que tiene el
   * enlace de la marca (`/search?q=…`) y un "Agregar" o el stepper. `core` también envuelve
   * "Productos similares", cuyas tarjetas traen su propio "Agregar" y su propio "En carro": con un
   * producto similar en el carro, `cantidadEnCarro` leía la cantidad de ese otro producto. No se
   * ancla en "Compartir": en Mobile está junto a la imagen, fuera del bloque de compra (B2C-168).
   */
  get ficha(): Locator {
    return this.core
      .locator('div')
      .filter({ has: this.page.locator('a[href^="/search"]') })
      .filter({ has: this.page.getByRole('button', { name: /^(agregar|aumentar cantidad)$/i }) })
      .filter({ hasNot: this.page.getByRole('tablist') })
      .last();
  }

  /**
   * La ficha de un producto sin marca: no hay enlace `/search?q=…` donde anclar (p. ej. "Agua
   * saborizada Más manzana", B2C-37 M-047). Es el primer bloque, en orden del documento, con precio
   * y "Agregar" que no contiene los tabs: las tarjetas de "Productos similares" vienen después.
   */
  get fichaSinMarca(): Locator {
    return this.core
      .locator('div')
      .filter({ has: this.page.locator('p').filter({ hasText: /^\$[\d.]+/ }) })
      .filter({ has: this.page.getByRole('button', { name: /^(agregar|aumentar cantidad)$/i }) })
      .filter({ hasNot: this.page.getByRole('tablist') })
      .first();
  }

  /** "N un." de una ficha. */
  private cantidadEn(ficha: Locator): Locator {
    return ficha.getByText(/^en carro$/i).first().locator('xpath=following-sibling::*[1]');
  }

  /** "N un." de la ficha. */
  get cantidadEnFicha(): Locator {
    return this.cantidadEn(this.ficha);
  }

  /** Deja exactamente `n` unidades del producto en el carro, desde el stepper de la ficha. */
  async fijarCantidad(n: number): Promise<void> {
    await this.core.getByRole('button', { name: /^(agregar|aumentar cantidad)$/i }).locator('visible=true').first().waitFor({ state: 'visible', timeout: 20000 });
    const ficha = (await this.ficha.count()) > 0 ? this.ficha : this.fichaSinMarca;
    const cantidad = this.cantidadEn(ficha);
    const enCarro = async () =>
      (await cantidad.isVisible().catch(() => false))
        ? Number(((await cantidad.innerText()).match(/\d+/) ?? ['0'])[0])
        : 0;
    if ((await enCarro()) === 0 && n > 0) {
      await ficha.getByRole('button', { name: 'Agregar', exact: true }).locator('visible=true').first().click({ timeout: 20000 });
      await cantidad.waitFor({ state: 'visible', timeout: 15000 });
    }
    for (let i = 0; i < Math.max(20, n + 5); i++) {
      const v = await enCarro();
      if (v === n) return;
      const boton = v < n ? /^aumentar cantidad$/i : /^(disminuir cantidad|quitar del carro)$/i;
      await ficha.getByRole('button', { name: boton }).locator('visible=true').first().click({ timeout: 20000 });
      await this.page.waitForTimeout(2000);
    }
    throw new Error(`No se pudo dejar ${n} unidades en el carro (quedaron ${await enCarro()})`);
  }

  /**
   * Pesable: sube el stepper de la ficha hasta que «En carro» muestre el peso pedido (p. ej. /^1\s*kg/).
   * `fijarCantidad` lee solo dígitos y en un pesable confunde «500 g» con 500 unidades.
   */
  async fijarPeso(objetivo: RegExp): Promise<string> {
    await this.core.getByRole('button', { name: /^(agregar|aumentar cantidad)$/i }).locator('visible=true').first().waitFor({ state: 'visible', timeout: 20000 });
    const ficha = (await this.ficha.count()) > 0 ? this.ficha : this.fichaSinMarca;
    const cantidad = this.cantidadEn(ficha);
    if (!(await cantidad.isVisible().catch(() => false))) {
      await ficha.getByRole('button', { name: 'Agregar', exact: true }).locator('visible=true').first().click({ timeout: 20000 });
      await cantidad.waitFor({ state: 'visible', timeout: 15000 });
    }
    for (let i = 0; i < 10; i++) {
      const texto = (await cantidad.innerText()).trim();
      if (objetivo.test(texto)) return texto;
      await ficha.getByRole('button', { name: /^aumentar cantidad$/i }).locator('visible=true').first().click({ timeout: 20000 });
      await this.page.waitForTimeout(2000);
    }
    throw new Error(`No se llegó a ${objetivo} en el carro (quedó «${(await cantidad.innerText()).trim()}»)`);
  }

  // ---------------------------------------------------------------- pills de Información y cucarda (B2C-31 M-022/032/033/034/040)

  /** Cucardas de la ficha: texto corto con posición absoluta sobre la imagen (fuera de tabs y carruseles). */
  async cucardasDeLaFicha(): Promise<string[]> {
    return this.core.evaluate((core) => {
      const fuera = core.querySelectorAll('[role="tabpanel"], [role="tablist"]');
      return [...core.querySelectorAll('*')]
        .filter((e) => e.children.length === 0 && getComputedStyle(e.parentElement ?? e).position === 'absolute')
        .filter((e) => ![...fuera].some((f) => f.contains(e)))
        .map((e) => (e.textContent ?? '').trim())
        .filter((t) => t && t.length < 25 && !/guardar en listas/i.test(t));
    });
  }

  /** Pill de sección del tab Información, por nombre. */
  pill(nombre: RegExp): Locator {
    return this.panelActivo.getByRole('button', { name: nombre }).first();
  }

  /** Textos de las pills y cuál está activa (`aria-current`), leídos de la barra bajo los tabs. */
  async pillsDeInformacion(): Promise<{ texto: string; activa: boolean }[]> {
    return this.page.evaluate(() => {
      const panel = document.querySelector('[role="tabpanel"]:not([hidden])')!;
      const sec = panel.querySelector('[data-spy-id]')!;
      const barra = sec.parentElement!.previousElementSibling!.querySelectorAll('button');
      return [...barra].map((b) => ({ texto: (b.textContent ?? '').trim(), activa: b.getAttribute('aria-current') === 'true' }));
    });
  }

  /** Los `data-spy-id` de las secciones del tab Información, en el mismo orden que sus pills. */
  async seccionesDeInformacion(): Promise<string[]> {
    return this.page.evaluate(() =>
      [...document.querySelectorAll('[role="tabpanel"]:not([hidden]) [data-spy-id]')].map((s) => s.getAttribute('data-spy-id') ?? ''),
    );
  }

  /** Posición vertical, en el viewport, del borde inferior de la barra de pills y del inicio de una sección. */
  async posicionPillsYSeccion(spyId: string): Promise<{ pillsTop: number; pillsBottom: number; secTop: number; y: number }> {
    return this.page.evaluate((id) => {
      const panel = document.querySelector('[role="tabpanel"]:not([hidden])')!;
      const barra = panel.querySelector('[data-spy-id]')!.parentElement!.previousElementSibling as HTMLElement;
      const b = barra.getBoundingClientRect();
      const s = panel.querySelector(`[data-spy-id="${id}"]`)!.getBoundingClientRect();
      return { pillsTop: Math.round(b.top), pillsBottom: Math.round(b.bottom), secTop: Math.round(s.top), y: Math.round(scrollY) };
    }, spyId);
  }

  /** Nombre del producto tal como lo nombra el carro ("Eliminar <nombre>"): el título de la página. */
  async nombreParaElCarro(): Promise<string> {
    return (await this.page.title()).trim();
  }

  // ---------------------------------------------------------------- precios especiales (B2C-51)

  /** Los precios de la ficha con su clase (unipay, bancoestado, membresia, oferta, lista…), en orden. */
  async preciosClasificados(): Promise<PrecioClasificado[]> {
    return this.core.evaluate(clasificarPrecios);
  }

  /**
   * Los atributos de precio especial del producto (`c_unipayPrice`, `c_bancoEstadoPrice`,
   * `c_diamantePrice`) tal como los serializa la PWA: es como se comprueba la precondición "el SKU
   * tiene precio Unipay/Banco Estado activo" sin depender de lo que la ficha decida pintar.
   */
  async atributosDePrecio(sku: string): Promise<Record<string, number>> {
    return this.page.evaluate((id) => {
      const estado = (window as unknown as { __PRELOADED_STATE__?: unknown }).__PRELOADED_STATE__;
      const out: Record<string, number> = {};
      const recorrer = (o: unknown, prof: number) => {
        if (!o || typeof o !== 'object' || prof > 12) return;
        const r = o as Record<string, unknown>;
        if (r.id === id) for (const k of ['c_unipayPrice', 'c_bancoEstadoPrice', 'c_diamantePrice']) if (typeof r[k] === 'number') out[k] = r[k] as number;
        for (const v of Object.values(r)) recorrer(v, prof + 1);
      };
      recorrer(estado, 0);
      return out;
    }, sku);
  }

  // ---------------------------------------------------------------- toasts de "Completa la promo" (B2C-51)

  /**
   * Empieza a registrar los toasts de la mecánica "Completa la promo" ("🥺Agrega N y ahorra más",
   * "🎉¡Completaste la promo!"). Duran ~3 s y viven fuera de la ficha, así que se registran con un
   * observador sobre el body desde antes de tocar el stepper.
   */
  async registrarToasts(): Promise<void> {
    await this.page.evaluate(() => {
      const w = window as unknown as { __qaToasts?: string[] };
      if (w.__qaToasts) return;
      w.__qaToasts = [];
      // El toast puede montarse de nuevo o solo cambiar su texto ("Agrega 2…" → "Agrega 1…") si
      // sigue en pantalla: se mira el nodo agregado y, para un cambio de texto, sus ancestros.
      const anotar = (n: Node | null) => {
        for (let e: Node | null = n, k = 0; e && k < 4; e = e.parentNode, k++) {
          const t = ((e as HTMLElement).innerText ?? e.textContent ?? '').replace(/\s+/g, ' ').trim();
          if (t.length > 120) return;
          if (/ahorra m[aá]s|completaste la promo/i.test(t)) {
            if (w.__qaToasts!.at(-1) !== t) w.__qaToasts!.push(t);
            return;
          }
        }
      };
      new MutationObserver((ms) => {
        for (const m of ms) {
          if (m.type === 'characterData') anotar(m.target);
          else {
            m.addedNodes.forEach((n) => anotar(n));
            if (m.addedNodes.length) anotar(m.target);
          }
        }
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
  }

  /** Los toasts registrados desde `registrarToasts()`, en orden de aparición. */
  async toastsDePromo(): Promise<string[]> {
    return this.page.evaluate(() => (window as unknown as { __qaToasts?: string[] }).__qaToasts ?? []);
  }

  /** Espera hasta `ms` a que aparezca un toast que cumpla `patron` después de los `desde` ya vistos. */
  async esperarToast(patron: RegExp, desde: number, ms = 8000): Promise<string | null> {
    const fin = Date.now() + ms;
    while (Date.now() < fin) {
      const nuevo = (await this.toastsDePromo()).slice(desde).find((t) => patron.test(t));
      if (nuevo) return nuevo;
      await this.page.waitForTimeout(200);
    }
    return null;
  }
}
