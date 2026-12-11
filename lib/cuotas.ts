// Plan de cuotas con interés para tarjeta de crédito. Uno por empresa, igual para todos los
// productos. Se guarda en organizations.credit_installments (lo edita BG Gestión o esta tienda) y
// lo usa también la caja de BG Gestión, que tiene una copia de esta lógica en
// src/renderer/lib/cuotas.ts: si cambia la cuenta, cambiar las dos.

export interface PlanCuota {
  cuotas: number
  /** % de interés sobre el total. 0 = sin interés */
  interes: number
}

/** Ordena, saca repetidos y valores inválidos. Siempre incluye 1 cuota (si no está, sin interés). */
export function normalizarPlan(plan: unknown): PlanCuota[] {
  const lista = Array.isArray(plan) ? plan : []
  const porCuotas = new Map<number, number>()
  for (const p of lista) {
    const cuotas = Math.round(Number((p as any)?.cuotas))
    const interes = Number((p as any)?.interes)
    if (!Number.isFinite(cuotas) || cuotas < 1 || cuotas > 48) continue
    if (!Number.isFinite(interes) || interes < 0 || interes > 500) continue
    porCuotas.set(cuotas, Math.round(interes * 100) / 100)
  }
  if (!porCuotas.has(1)) porCuotas.set(1, 0)
  return [...porCuotas.entries()].sort((a, b) => a[0] - b[0]).map(([cuotas, interes]) => ({ cuotas, interes }))
}

/** El plan tiene algo más que "1 pago sin interés" */
export function planConfigurado(plan: unknown): boolean {
  return normalizarPlan(plan).some((p) => p.cuotas > 1 || p.interes > 0)
}

/** Recargo en pesos (redondeado a entero, como el resto de la caja) */
export function recargoDe(monto: number, interes: number): number {
  return Math.round((monto * interes) / 100)
}

/** Total con interés y valor de cada cuota */
export function calcularCuota(monto: number, opcion: PlanCuota) {
  const recargo = recargoDe(monto, opcion.interes)
  const total = monto + recargo
  return { recargo, total, cuota: total / opcion.cuotas }
}

export const PLAN_EJEMPLO: PlanCuota[] = [
  { cuotas: 1, interes: 0 },
  { cuotas: 3, interes: 10 },
  { cuotas: 6, interes: 20 },
  { cuotas: 12, interes: 35 },
]

/** La opción con más cuotas (para "Hasta 6 cuotas de $X") */
export function mayorCuota(plan: PlanCuota[]): PlanCuota | null {
  const conCuotas = plan.filter((p) => p.cuotas > 1)
  return conCuotas.length ? conCuotas[conCuotas.length - 1] : null
}

/** Mensaje de WhatsApp para coordinar el pago con tarjeta */
export function mensajeTarjeta(tienda: string, numeroPedido: number | string, total: string, cuotas: number, valorCuota: string): string {
  const forma = cuotas > 1 ? `en ${cuotas} cuotas de ${valorCuota}` : 'en 1 pago'
  return `Hola ${tienda}! Hice el pedido #${numeroPedido} por ${total} y quiero pagarlo con tarjeta de crédito ${forma}. ¿Cómo seguimos?`
}

/** La que conviene mostrar en la ficha y el catálogo: las más cuotas SIN interés si hay, si no la de más cuotas */
export function cuotaDestacada(plan: PlanCuota[]): PlanCuota | null {
  const sinInteres = plan.filter((p) => p.cuotas > 1 && p.interes === 0)
  return sinInteres.length ? sinInteres[sinInteres.length - 1] : mayorCuota(plan)
}
