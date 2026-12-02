import { Locator, Page } from '@playwright/test';
import { HomePage } from './HomePage';
import { CarruselBanners } from './CarruselBanners';

/** Un banner del Carrusel Banner tal como lo publica Page Designer. */
export interface BannerPD {
  id: string;
  ctaUrl: string;
  altText: string;
  tieneImagen: boolean;
  tieneImagenMobile: boolean;
  /** Nombre del archivo de la imagen Desktop, para compararlo con lo que pinta el storefront. */
  archivoImagen: string;
  /** Título del item (T7 lo muestra debajo de la imagen). */
  titulo: string;
}

/** Un Carrusel Banner (`smu.carouselBanner`) con la configuración que trae `#mobify-data`. */
export interface CarruselPD {
  id: string;
  variante: string;
  autoplay: boolean;
  autoplaySpeed: number | null;
  showDots: boolean;
  showArrows: boolean;
  titulo: string;
  /** URL del enlace "Mostrar todo" (vacía si no se configuró). */
  showAllUrl: string;
  banners: BannerPD[];
}

/**
 * Una página de contenido de Page Designer (`/pages/<id>`), como la página de prueba donde QA
 * arma los estados del Carrusel Banner que el Home no tiene.
 *
 * Reutiliza el Home porque comparte header, cookies y la forma de leer `#mobify-data`. Lo que
 * agrega es **identificar cada carrusel por su configuración publicada**: en una página de
 * prueba los ids de los componentes cambian cada vez que se rearma, mientras que lo que el caso
 * pide —"T2 con indicadores", "menos de 2 banners"— es justamente la configuración.
 */
export class PaginaPageDesigner extends HomePage {
  constructor(page: Page) {
    super(page);
  }

  /** Abre la URL declarada en la fila del TC (absoluta, viene del Excel de data). */
  async gotoUrl(url: string): Promise<this> {
    await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await this.cookies.aceptarSiAparece();
    await this.waitUntilReady();
    return this;
  }

  /** Los Carrusel Banner publicados en la página, con su configuración y sus banners. */
  async carruseles(): Promise<CarruselPD[]> {
    return this.page.evaluate(() => {
      const s = document.getElementById('mobify-data')?.textContent ?? '';
      const raiz = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
      const out: any[] = [];
      const archivo = (img: any) =>
        String(img?.url ?? '').split('/').pop()?.split('?')[0] ?? '';
      const recorrer = (o: any) => {
        if (!o || typeof o !== 'object') return;
        if (o.typeId === 'smu.carouselBanner' && !out.some((c) => c.id === o.id)) {
          const d = o.data ?? {};
          const items = (o.regions ?? []).flatMap((r: any) => r.components ?? []);
          out.push({
            id: o.id,
            variante: String(d.variant ?? ''),
            autoplay: Boolean(d.autoplay),
            autoplaySpeed: typeof d.autoplaySpeed === 'number' ? d.autoplaySpeed : null,
            showDots: Boolean(d.showDots),
            showArrows: Boolean(d.showArrows),
            titulo: String(d.title ?? ''),
            showAllUrl: String(d.showAllUrl ?? ''),
            banners: items.map((x: any) => ({
              id: x.id,
              ctaUrl: String(x.data?.ctaUrl ?? ''),
              altText: String(x.data?.altText ?? ''),
              tieneImagen: Boolean(x.data?.image),
              tieneImagenMobile: Boolean(x.data?.imageMobile),
              archivoImagen: archivo(x.data?.image),
              titulo: String(x.data?.title ?? ''),
            })),
          });
        }
        for (const k of Object.keys(o)) recorrer(o[k]);
      };
      recorrer(raiz);
      return out;
    });
  }

  /** El bloque de Page Designer del componente (el `div.component` con su id). */
  componente(id: string): Locator {
    return this.page.locator(`main div.component[id="${id}"]`);
  }

  /** El carrusel de ese componente, con todos los métodos de medición de `CarruselBanners`. */
  carrusel(id: string): CarruselBanners {
    return new CarruselBanners(this.page, 0, id);
  }
}

/** Un banner "sin URL" en la config publicada: Page Designer lo entrega como `#` o vacío. */
export function sinUrl(b: BannerPD): boolean {
  return !b.ctaUrl || b.ctaUrl === '#';
}
