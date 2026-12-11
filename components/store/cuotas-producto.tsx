import { CreditCard, ChevronDown } from 'lucide-react'
import { formatPrice } from '@/lib/format'
import { calcularCuota, cuotaDestacada, mayorCuota, type PlanCuota } from '@/lib/cuotas'

// "Hasta 6 cuotas de $X con tarjeta de crédito" + la lista completa al tocar "Ver cuotas".
// Es un <details>: funciona sin JavaScript y no hace falta que sea componente de cliente.
export function CuotasProducto({ price, plan }: { price: number; plan: PlanCuota[] }) {
  const top = cuotaDestacada(plan)
  const max = mayorCuota(plan)
  if (!top || !max) return null
  const c = calcularCuota(price, top)

  return (
    <details className="group mt-3 rounded-xl border" style={{ borderColor: 'var(--st-line)' }}>
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-3.5 py-2.5 text-[14px] [&::-webkit-details-marker]:hidden">
        <CreditCard className="h-[18px] w-[18px] flex-shrink-0" style={{ color: 'var(--st-ink2)' }} strokeWidth={1.8} />
        <span className="min-w-0 flex-1">
          {top.interes === 0 ? (
            <>
              <b>{top.cuotas} cuotas sin interés</b> de <b>{formatPrice(Math.ceil(c.cuota))}</b>
              <span style={{ color: 'var(--st-mut)' }}>{max.cuotas > top.cuotas ? ` · hasta ${max.cuotas} cuotas` : ' con tarjeta de crédito'}</span>
            </>
          ) : (
            <>
              Hasta <b>{top.cuotas} cuotas de {formatPrice(Math.ceil(c.cuota))}</b>
              <span style={{ color: 'var(--st-mut)' }}> con tarjeta de crédito</span>
            </>
          )}
        </span>
        <span className="flex items-center gap-1 text-[13px] font-semibold underline-offset-2 group-open:hidden" style={{ color: 'var(--st-ink)' }}>
          Ver cuotas <ChevronDown className="h-4 w-4" />
        </span>
      </summary>
      <div className="border-t px-3.5 pb-3 pt-1" style={{ borderColor: 'var(--st-line2)' }}>
        <table className="w-full text-[14px]">
          <tbody>
            {plan.map((op) => {
              const x = calcularCuota(price, op)
              return (
                <tr key={op.cuotas} className="border-b last:border-0" style={{ borderColor: 'var(--st-line2)' }}>
                  <td className="py-2 font-semibold">{op.cuotas === 1 ? '1 pago' : `${op.cuotas} cuotas`}</td>
                  <td className="py-2">{op.cuotas > 1 ? `de ${formatPrice(Math.ceil(x.cuota))}` : ''}</td>
                  <td className="py-2 text-right" style={{ color: op.interes === 0 ? 'var(--st-ok)' : 'var(--st-mut)' }}>
                    {op.interes === 0 ? 'Sin interés' : `Total ${formatPrice(x.total)}`}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="mt-2 text-[12.5px]" style={{ color: 'var(--st-mut)' }}>
          El pago con tarjeta se coordina por WhatsApp después de hacer el pedido.
        </p>
      </div>
    </details>
  )
}
