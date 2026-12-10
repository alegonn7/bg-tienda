'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getAdminOrgWithStatus } from '@/lib/tenant'
import { invokeMercadoPagoFunction } from '@/lib/mercadopago'
import { SITE_URL } from '@/lib/site-config'

// Mercado Pago vuelve acá después de pagar; la página confirma el pago sin esperar el aviso.
const VOLVER = `${SITE_URL}/admin/suscripcion?pago=1`

// Cancela la suscripción a BG Tienda (Edge Function cancelar-suscripcion de bg-gestion, que
// vuelve a chequear que sea el dueño). Si ya pagó el mes, la tienda sigue activa hasta que vence.
export async function cancelarSuscripcion(): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getAdminOrgWithStatus()
  if (!ctx || ctx.role !== 'owner') return { ok: false, error: 'Solo el dueño de la cuenta puede cancelar la suscripción' }

  try {
    const supabase = await createClient()
    await invokeMercadoPagoFunction(supabase, 'cancelar-suscripcion', {})
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'No pudimos cancelar la suscripción' }
  }

  revalidatePath('/admin', 'layout')
  return { ok: true }
}

// Reactivar después de cancelar o de quedar suspendida (Edge Function reactivar-suscripcion, que
// vuelve a chequear que sea el dueño). Devuelve el link de Mercado Pago para autorizar el pago.
export async function reactivarSuscripcion(): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const ctx = await getAdminOrgWithStatus()
  if (!ctx || ctx.role !== 'owner') return { ok: false, error: 'Solo el dueño de la cuenta puede reactivar la suscripción' }

  try {
    const supabase = await createClient()
    const data = await invokeMercadoPagoFunction<{ init_point: string }>(supabase, 'reactivar-suscripcion', {})
    return { ok: true, url: data.init_point }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'No pudimos reactivar la suscripción' }
  }
}

// Al volver de Mercado Pago: relee el estado sin esperar el aviso del webhook.
export async function sincronizarReactivacion(): Promise<{ reactivada: boolean }> {
  const ctx = await getAdminOrgWithStatus()
  if (!ctx || ctx.role !== 'owner') return { reactivada: false }

  try {
    const supabase = await createClient()
    const data = await invokeMercadoPagoFunction<{ reactivada: boolean }>(supabase, 'reactivar-suscripcion', {
      accion: 'sincronizar',
    })
    if (data.reactivada) revalidatePath('/admin', 'layout')
    return { reactivada: !!data.reactivada }
  } catch {
    return { reactivada: false }
  }
}

// Link de Mercado Pago para pagar un mes de la cuota (Edge Function cuota de bg-gestion, que vuelve
// a chequear que sea el dueño o un administrador).
export async function pagarMes(): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const ctx = await getAdminOrgWithStatus()
  if (!ctx || !['owner', 'admin'].includes(ctx.role)) return { ok: false, error: 'Solo el dueño o un administrador puede pagar la cuota' }
  try {
    const supabase = await createClient()
    const data = await invokeMercadoPagoFunction<{ url: string }>(supabase, 'cuota', { accion: 'pagar_mes', volver: VOLVER })
    return { ok: true, url: data.url }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'No pudimos abrir Mercado Pago' }
  }
}

// Link para adherirse al débito automático. Si ya tiene tiempo pago, el primer débito cae cuando vence.
export async function activarDebito(): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const ctx = await getAdminOrgWithStatus()
  if (!ctx || ctx.role !== 'owner') return { ok: false, error: 'Solo el dueño de la cuenta puede activar el débito automático' }
  try {
    const supabase = await createClient()
    const data = await invokeMercadoPagoFunction<{ url: string }>(supabase, 'cuota', { accion: 'activar_debito', volver: VOLVER })
    return { ok: true, url: data.url }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'No pudimos abrir Mercado Pago' }
  }
}

// Al volver de Mercado Pago (o con "Ya pagué"): relee los pagos sin esperar el webhook.
export async function confirmarPago(): Promise<{ pagadoHasta: string | null; estado: string | null; debito: boolean } | null> {
  const ctx = await getAdminOrgWithStatus()
  if (!ctx || !['owner', 'admin'].includes(ctx.role)) return null
  try {
    const supabase = await createClient()
    const data = await invokeMercadoPagoFunction<{ pagadoHasta: string | null; estado: string | null; debito: boolean }>(supabase, 'cuota', {
      accion: 'confirmar',
    })
    revalidatePath('/admin', 'layout')
    return data
  } catch {
    return null
  }
}
