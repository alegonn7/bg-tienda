import { normalizeText, type Product } from '@/lib/products'

// "Sumá a tu pedido" del carrito: productos que tengan que ver con lo que ya hay en el carrito,
// no los más baratos de la tienda. Sin historial de compras (pocas ventas tienen más de un
// producto), lo que relaciona dos productos es el nombre y la categoría:
//  - Palabras del nombre en común, pesadas por lo raras que son en el catálogo: "PS5", "iPhone",
//    "JBL" o "Switch" relacionan mucho; "cable" o "auricular", que aparecen en decenas de
//    productos, poco. Así un juego de PS5 trae un joystick o un cable de carga de PS5, y un
//    iPhone trae el cargador o el cable Lightning.
//  - Misma categoría suma un poco.
//  - Si es "lo mismo" (misma categoría y misma primera palabra: otro pendrive, otro mate) vale
//    la mitad: es una alternativa, no algo para sumar.
// Si nada tiene que ver, no se sugiere nada: mejor ningún producto que uno al azar.

const STOPWORDS = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'con', 'sin', 'para', 'por', 'p', 'c', 'y', 'o', 'a', 'e',
  'en', 'un', 'una', 'x', 'mts', 'mt', 'm', 'cm', 'color', 'colores', 'varios', 'v', 'nuevo', 'usado',
  'generico', 'replica', 'original', 'fisico', 'digital', 'negro', 'blanco', 'gris', 'azul', 'rojo',
  'verde', 'rosa', 'n', 'b',
  // Adjetivos de modelo que se repiten entre marcas distintas ("iPhone 13 PRO" y "Redmi Note PRO").
  'pro', 'max', 'plus', 'lite', 'ultra', 'mini', 'power', 'air', 'new', 'kit', 'set', 'tester',
])

// Números y medidas sueltas ("32gb", "1tb", "20w", "5" de "BT 5.3") no dicen qué producto es:
// relacionarían un pendrive de 32 GB con una micro SD de 32 GB. Los modelos ("ps5", "go4", "g15")
// empiezan con letras y se quedan.
const MEDIDA = /^\d+(gb|tb|mb|mah|w|v|hz|k|mm|cm|m|mts|ml|cc|dpi|mbps|mp|pulgadas|hs|x\d+)?$/

export function palabras(texto: string): string[] {
  return [
    ...new Set(
      normalizeText(texto)
        .split(/[^a-z0-9ñ]+/)
        .filter((w) => w.length > 1 && !STOPWORDS.has(w) && !MEDIDA.test(w)),
    ),
  ]
}

const MAX = 2
const PUNTAJE_MINIMO = 1.5

export function sugerenciasParaCarrito(catalogo: Product[], enCarrito: string[], max = MAX): Product[] {
  const ids = new Set(enCarrito)
  const carrito = catalogo.filter((p) => ids.has(p.id))
  if (carrito.length === 0) return []

  // Cuántos productos tienen cada palabra (para pesar las raras más que las comunes).
  const tokens = new Map(catalogo.map((p) => [p.id, palabras(p.name)]))
  const df = new Map<string, number>()
  for (const ws of tokens.values()) for (const w of ws) df.set(w, (df.get(w) ?? 0) + 1)
  const n = catalogo.length
  const peso = (w: string) => Math.log((n + 1) / (df.get(w) ?? 1))

  const candidatos = catalogo.filter(
    (p) => !ids.has(p.id) && p.price != null && p.price > 0 && (p.stock == null || p.stock > 0),
  )

  const puntuados = candidatos.map((cand) => {
    const ct = tokens.get(cand.id) ?? []
    let mejor = 0
    let alternativa = false
    for (const item of carrito) {
      const itemTokens = tokens.get(item.id) ?? []
      const it = new Set(itemTokens)
      let s = 0
      for (const w of ct) if (it.has(w)) s += peso(w)
      const mismaCategoria = !!cand.category && cand.category === item.category
      if (mismaCategoria) s += 1
      if (s > mejor) {
        mejor = s
        alternativa = mismaCategoria && !!ct[0] && ct[0] === itemTokens[0]
      }
    }
    return { p: cand, s: mejor, alternativa, ct }
  })

  // Primero lo que complementa (un cable, una funda, un joystick); "otro de lo mismo" solo si no
  // alcanza. Y que las dos sugerencias no sean casi el mismo producto entre sí.
  const ordenados = puntuados
    .filter((x) => x.s >= PUNTAJE_MINIMO)
    .sort((a, b) => Number(a.alternativa) - Number(b.alternativa) || b.s - a.s || (a.p.price ?? 0) - (b.p.price ?? 0))
  const elegidos: typeof ordenados = []
  for (const x of ordenados) {
    if (elegidos.length >= max) break
    if (elegidos.some((e) => parecidos(e.ct, x.ct))) continue
    elegidos.push(x)
  }
  return elegidos.map((x) => x.p)
}

function parecidos(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false
  const sb = new Set(b)
  const comunes = a.filter((w) => sb.has(w)).length
  return comunes / Math.min(a.length, b.length) >= 0.6
}
