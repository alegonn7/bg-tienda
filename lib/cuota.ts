import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'

// Cuota de la empresa a Binary Goats (platform_subscriptions de bg-gestion). La leen el dueño y
// los administradores (RLS). Sin fila, o con gestion_externa, la cuota se arregla por fuera y el
// panel no muestra nada de esto.

export const DIAS_GRACIA = 5
export const DIAS_AVISO = 5

export interface Cuota {
  id: string
  product: string
  plan: string
  full_amount: number
  current_amount: number
  pagado_hasta: string | null
  gestion_externa: boolean
  // El cliente canceló la suscripción: sigue hasta pagado_hasta y después se suspende.
  baja_solicitada_at: string | null
  mp_preapproval_id: string | null
  mp_plan_id: string | null
  mp_status: string | null
  cancelled_at: string | null
  next_payment_date: string | null
}

export const getCuota = cache(async (organizationId: string): Promise<Cuota | null> => {
  const supabase = await createClient()
  const { data } = await supabase
    .from('platform_subscriptions')
    .select(
      'id, product, plan, full_amount, current_amount, pagado_hasta, gestion_externa, baja_solicitada_at, mp_preapproval_id, mp_plan_id, mp_status, cancelled_at, next_payment_date',
    )
    .eq('organization_id', organizationId)
    .maybeSingle()
  return (data as Cuota | null) ?? null
})

// Débito automático vigente: Mercado Pago cobra solo y no se ofrece pagar a mano.
export function tieneDebito(c: Cuota | null): boolean {
  return !!c?.mp_preapproval_id && !c.cancelled_at && c.mp_status === 'authorized'
}

export function cobroPorSistema(c: Cuota | null): c is Cuota {
  return !!c && !c.gestion_externa
}

// Días hasta el vencimiento, en días calendario de Argentina (negativo: vencida).
export function diasParaVencer(iso: string | null): number | null {
  if (!iso) return null
  const dia = (ms: number) =>
    Date.parse(`${new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })}T00:00:00Z`) / 86400000
  return dia(Date.parse(iso)) - dia(Date.now())
}

export function fechaSuspension(pagadoHasta: string | null): string | null {
  if (!pagadoHasta) return null
  return new Date(Date.parse(pagadoHasta) + DIAS_GRACIA * 86400000).toISOString()
}

export function fechaLarga(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'long' })
}
