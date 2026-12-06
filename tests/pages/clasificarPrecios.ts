/**
 * Clasificador del bloque de precios (B2C-51): lo comparten la PDP y la shelf.
 *
 * Se pasa tal cual a `locator.evaluate(...)`, así que corre en el navegador y no puede usar nada
 * de fuera de su cuerpo. Recorre las hojas de texto visibles del contenedor en orden de pantalla
 * (fuera de tabs y carruseles) y devuelve cada precio con su clase:
 *
 * - `unipay` / `bancoestado`: "Unipay $1.190", "Banco Estado $4.990" (badge y precio en una hoja,
 *   o el badge en una hoja y el precio en la siguiente).
 * - `membresia`: el precio que sigue al 💎.
 * - `oferta`: el precio que sigue al badge de descuento "23%".
 * - `lista`: el precio tachado ("Antes: $1.550").
 * - `compuesto`: "Lleva 2 por $12.490", "3 por 2 a $4.900" sin badge.
 * - `precio`: cualquier otro importe ("$1.290", "$2.000 c/u").
 *
 * Los PPUM ("($3 x ml)") no se cuentan como precio.
 */
export type ClaseDePrecio = 'unipay' | 'bancoestado' | 'membresia' | 'oferta' | 'lista' | 'compuesto' | 'precio';

export interface PrecioClasificado {
  clase: ClaseDePrecio;
  texto: string;
  compuesto: boolean;
  fontSize: number;
  y: number;
}

export function clasificarPrecios(root: Element): PrecioClasificado[] {
  const fuera = new Set<Element>();
  root.querySelectorAll('[role="tablist"], [role="tabpanel"], .swiper').forEach((el) => {
    fuera.add(el);
    el.querySelectorAll('*').forEach((h) => fuera.add(h));
  });
  const hojas = [...root.querySelectorAll('*')].filter(
    (el) => !fuera.has(el) && el.children.length === 0 && (el as HTMLElement).offsetParent !== null,
  ) as HTMLElement[];
  const out: PrecioClasificado[] = [];
  let pendiente: ClaseDePrecio | null = null;
  const esCompuesto = (t: string) => /^(lleva\s+\d+\s+por\s+\$[\d.]+|\d+\s+por\s+\d+\s+a\s+\$[\d.]+)$/i.test(t);
  const esImporte = (t: string) => /^\$[\d.]+(\s*c\/u)?$/i.test(t);
  for (const el of hojas) {
    const t = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
    if (/^productos similares$/i.test(t)) break;
    if (t === '💎') {
      pendiente = 'membresia';
      continue;
    }
    if (/^-?\d{1,2}\s?%$/.test(t)) {
      pendiente = 'oferta';
      continue;
    }
    if (/^unipay$/i.test(t)) {
      pendiente = 'unipay';
      continue;
    }
    if (/^banco\s?estado$/i.test(t)) {
      pendiente = 'bancoestado';
      continue;
    }
    const cs = getComputedStyle(el);
    const y = Math.round(el.getBoundingClientRect().top + window.scrollY);
    const conBadge = t.match(/^(unipay|banco\s?estado)\s+(.+)$/i);
    if (conBadge && (esImporte(conBadge[2]) || esCompuesto(conBadge[2]))) {
      out.push({ clase: /unipay/i.test(conBadge[1]) ? 'unipay' : 'bancoestado', texto: t, compuesto: esCompuesto(conBadge[2]), fontSize: parseFloat(cs.fontSize), y });
      pendiente = null;
      continue;
    }
    const comp = esCompuesto(t);
    if (!comp && !esImporte(t)) continue;
    const clase: ClaseDePrecio = cs.textDecorationLine.includes('line-through') ? 'lista' : pendiente ?? (comp ? 'compuesto' : 'precio');
    out.push({ clase, texto: t, compuesto: comp, fontSize: parseFloat(cs.fontSize), y });
    pendiente = null;
  }
  return out.sort((a, b) => a.y - b.y);
}
