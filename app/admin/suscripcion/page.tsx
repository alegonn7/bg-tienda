import { notFound } from 'next/navigation'
import { getAdminOrgWithStatus } from '@/lib/tenant'
import { getCuota, tieneDebito } from '@/lib/cuota'
import { SuscripcionResumen } from '@/components/admin/suscripcion-resumen'
import { SincronizarReactivacion } from '@/components/admin/reactivar-suscripcion'
import { SincronizarPago } from '@/components/admin/cuota-acciones'
import { Page, PageHeader } from '@/components/admin/ui'

export default async function SuscripcionPage({
  searchParams,
}: {
  // ?reactivar=1: vuelta de Mercado Pago después de reactivar (back_url de reactivar-suscripcion).
  // ?pago=1: vuelta de Mercado Pago después de pagar un mes o activar el débito (Edge Function cuota).
  searchParams: Promise<{ reactivar?: string; pago?: string }>
}) {
  const { reactivar, pago } = await searchParams
  // Sin filtro de estado: también la ve (desde el layout) una cuenta suspendida.
  const ctx = await getAdminOrgWithStatus()
  if (!ctx) notFound()
  const puedePagar = ctx.role === 'owner' || ctx.role === 'admin'
  const cuota = pago && puedePagar ? await getCuota(ctx.organizationId) : null

  return (
    <Page width={1080}>
      <PageHeader sub title="Mi suscripción" description="Tu plan, tu cuota y tus pagos." />
      {reactivar && ctx.role === 'owner' && <SincronizarReactivacion />}
      {pago && puedePagar && <SincronizarPago pagadoHasta={cuota?.pagado_hasta ?? null} debito={tieneDebito(cuota)} />}
      <SuscripcionResumen
        organizationId={ctx.organizationId}
        subscriptionStatus={ctx.subscriptionStatus}
        esDueno={ctx.role === 'owner'}
        esAdmin={ctx.role === 'admin'}
      />
    </Page>
  )
}
