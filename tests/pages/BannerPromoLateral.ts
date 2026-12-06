import { Locator, Page } from '@playwright/test';
import { PaginaPageDesigner } from './PaginaPageDesigner';

/** Un banner del slider del BPL tal como lo publica Page Designer. */
export interface ItemBPL {
  id: string;
  typeId: string;
  link: string;
  alt: string;
  /** URL de la imagen Desktop (selector o URL externa), vacía si no se configuró. */
  imagen: string;
  /** URL de la imagen Mobile (selector o URL externa), vacía si no se configuró. */
  imagenMobile: string;
}

/** La configuración publicada del "Banner Promo Lateral + Slider (BPL)" (`#mobify-data`). */
export interface ConfigBPL {
  id: string;
  titulo: string;
  texto: string;
  showAllUrl: string;
  mainLink: string;
  mainAlt: string;
  mainImagen: string;
  mainImagenMobile: string;
  /** Todos los componentes de la región "Banners del slider", sean o no Banner Item. */
  componentesRegion: { id: string; typeId: string }[];
  /** Solo los Banner Item del BPL (los que el componente cuenta como "banners del slider"). */
  banners: ItemBPL[];
}

/** Lo que el POM mide de un banner del slider en pantalla. */
export interface SlideBPL {
  href: string | null;
  alt: string | null;
  src: string;
  ancho: number;
  alto: number;
  imagenCargada: boolean;
  /** ¿Muestra el estado "imagen no disponible"? */
  noDisponible: boolean;
  entero: boolean;
  asoma: boolean;
}

/** Un typeId de Banner Item del BPL: cualquier `smu.*` de la región que no sea otro carrusel. */
const ES_BANNER_ITEM = /^smu\.(?!carouselBanner)/i;

/**
 * Banner Promo Lateral + Slider de banners (`smu.bannerPromoLateral`), objeto de la HU B2C-80.
 *
 * Componente, no página: vive dentro de una página de Page Designer (aquí la landing de prueba
 * `{PAGINA_BANNER_PROMO_LATERAL}`), por eso no extiende `BasePage`. El ancla es el `div.component`
 * con el id del BPL que trae `#mobify-data`: las clases del storefront son hashes de Emotion.
 */
export class BannerPromoLateral {
  readonly pagina: PaginaPageDesigner;
  private id = '';

  constructor(private readonly page: Page) {
    this.pagina = new PaginaPageDesigner(page);
  }

  /** Abre la landing declarada saltando la CDN (`?qa=`) y devuelve la config publicada del BPL. */
  async abrir(url: string): Promise<ConfigBPL> {
    const u = new URL(url);
    u.searchParams.set('qa', String(Date.now()));
    await this.pagina.gotoUrl(u.toString());
    const config = await this.config();
    this.id = config.id;
    return config;
  }

  async config(): Promise<ConfigBPL> {
    return this.page.evaluate((patron) => {
      const s = document.getElementById('mobify-data')?.textContent ?? '';
      const raiz = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
      let bpl: any = null;
      const rec = (o: any) => {
        if (!o || typeof o !== 'object' || bpl) return;
        if (/bannerPromoLateral/i.test(String(o.typeId ?? ''))) {
          bpl = o;
          return;
        }
        for (const k of Object.keys(o)) rec(o[k]);
      };
      rec(raiz);
      if (!bpl) throw new Error('PRECONDICION_NO_DISPONIBLE: la página no publica ningún Banner Promo Lateral');
      const url = (img: any) => String(img?.url ?? img ?? '');
      const d = bpl.data ?? {};
      const comps = (bpl.regions ?? []).flatMap((r: any) => r.components ?? []);
      const re = new RegExp(patron, 'i');
      return {
        id: bpl.id,
        titulo: String(d.title ?? ''),
        texto: String(d.subtitle ?? ''),
        showAllUrl: String(d.showAllUrl ?? ''),
        mainLink: String(d.mainLink ?? ''),
        mainAlt: String(d.mainAltText ?? ''),
        mainImagen: url(d.mainImage) || String(d.mainImageUrl ?? d.mainExternalUrl ?? ''),
        mainImagenMobile: url(d.mainImageMobile) || String(d.mainImageUrlMobile ?? d.mainImageMobileUrl ?? d.mainExternalUrlMobile ?? ''),
        componentesRegion: comps.map((c: any) => ({ id: c.id, typeId: String(c.typeId ?? '') })),
        banners: comps
          .filter((c: any) => re.test(String(c.typeId ?? '')))
          .map((c: any) => {
            const x = c.data ?? {};
            return {
              id: c.id,
              typeId: String(c.typeId),
              link: String(x.link ?? x.ctaUrl ?? ''),
              alt: String(x.altText ?? x.alt ?? ''),
              imagen: url(x.image) || String(x.imageUrl ?? x.externalUrl ?? ''),
              imagenMobile: url(x.imageMobile) || String(x.imageUrlMobile ?? x.imageMobileUrl ?? x.externalUrlMobile ?? ''),
            };
          }),
      };
    }, ES_BANNER_ITEM.source);
  }

  /** El bloque del componente (el `div.component` con el id del BPL). */
  get root(): Locator {
    return this.page.locator(`main div.component[id="${this.id}"]`);
  }

  get bannerPrincipal(): Locator {
    return this.root.locator('a').filter({ has: this.page.locator('img') }).first();
  }

  get titulo(): Locator {
    return this.root.getByRole('heading').first();
  }

  get mostrarTodo(): Locator {
    return this.root.getByRole('link', { name: /mostrar todo/i });
  }

  get slider(): Locator {
    return this.root.locator('.swiper').first();
  }

  get slides(): Locator {
    return this.slider.locator('.swiper-slide');
  }

  get siguiente(): Locator {
    return this.root.getByRole('button', { name: /siguiente|next/i }).first();
  }

  /** El estado "imagen no disponible" dentro de un elemento. */
  noDisponible(dentro: Locator): Locator {
    return dentro.getByText(/imagen no disponible/i).first();
  }

  async enfocar(): Promise<void> {
    await this.root.scrollIntoViewIfNeeded();
    await this.detenerAutoplay();
  }

  /** Detiene el autoplay del Swiper para poder medir sin transición. */
  async detenerAutoplay(): Promise<void> {
    await this.slider
      .evaluate((s: any) => {
        s.swiper?.autoplay?.stop?.();
        s.swiper?.slideTo?.(0, 0);
      })
      .catch(() => {});
  }

  /** Índice del primer slide del Swiper (para saber si se desplazó). */
  async desplazamiento(): Promise<number> {
    return this.slider.evaluate((s: any) => {
      const t = getComputedStyle(s.querySelector('.swiper-wrapper')).transform;
      const m = t && t !== 'none' ? new DOMMatrix(t).m41 : 0;
      return Math.round(m);
    });
  }

  /** Mide los slides reales (sin los duplicados del loop). */
  async medirSlides(): Promise<SlideBPL[]> {
    return this.slider.evaluate((s) => {
      const caja = s.getBoundingClientRect();
      return [...s.querySelectorAll('.swiper-slide:not(.swiper-slide-duplicate)')].map((sl) => {
        const r = sl.getBoundingClientRect();
        const a = sl.querySelector('a');
        const img = sl.querySelector('img') as HTMLImageElement | null;
        const texto = (sl.textContent ?? '').trim();
        return {
          href: a?.getAttribute('href') ?? null,
          alt: img ? img.getAttribute('alt') : null,
          src: img ? img.currentSrc || img.src : '',
          ancho: Math.round(r.width),
          alto: Math.round(r.height),
          imagenCargada: Boolean(img && img.complete && img.naturalWidth > 0),
          noDisponible: /imagen no disponible/i.test(texto),
          entero: r.left >= caja.left - 1 && r.right <= caja.right + 1,
          asoma: r.right > caja.left + 1 && r.left < caja.right - 1,
        };
      });
    });
  }

  /** El enlace del n-ésimo banner real del slider (1 = primero). */
  enlaceDelBanner(n: number): Locator {
    return this.slider.locator('.swiper-slide:not(.swiper-slide-duplicate)').nth(n - 1).locator('a').first();
  }

  /** Lleva el n-ésimo banner a la vista con los controles del slider (Desktop) o con swipe (Mobile). */
  async llevarAlBanner(n: number): Promise<void> {
    await this.slider.evaluate((s: any, i) => s.swiper?.slideTo?.(i - 1, 0), n).catch(() => {});
  }

  /** Desliza con el dedo de derecha a izquierda sobre el slider (Mobile). */
  async deslizar(): Promise<void> {
    const b = await this.slider.boundingBox();
    if (!b) throw new Error('el slider no tiene caja');
    const y = b.y + b.height / 2;
    const x1 = b.x + b.width * 0.85;
    const x2 = b.x + b.width * 0.15;
    await this.page.mouse.move(x1, y);
    await this.page.mouse.down();
    for (let i = 1; i <= 8; i++) await this.page.mouse.move(x1 + ((x2 - x1) * i) / 8, y);
    await this.page.mouse.up();
  }
}

/** Ruta de una URL de storefront o del link builder de BM, para comparar destinos. */
export function rutaDestino(url: string): string {
  const u = new URL(url, 'https://x');
  const cgid = u.searchParams.get('cgid');
  return cgid ? `/category/${cgid}` : u.pathname.replace(/\/$/, '');
}
