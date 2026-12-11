'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus, Trash2 } from 'lucide-react'
import { updateCreditCardSettings } from '@/app/admin/actions'
import { ErrorText, SuccessText } from '@/components/admin/ui'
import { formatPrice } from '@/lib/format'
import { PLAN_EJEMPLO, calcularCuota, normalizarPlan, planConfigurado, type PlanCuota } from '@/lib/cuotas'

const EJEMPLO = 10000
type Fila = { cuotas: string; interes: string }
const aFilas = (plan: PlanCuota[]): Fila[] => plan.map((p) => ({ cuotas: String(p.cuotas), interes: String(p.interes) }))
const aPlan = (filas: Fila[]) => normalizarPlan(filas.map((f) => ({ cuotas: Number(f.cuotas), interes: Number(f.interes || 0) })))

// Plan de cuotas de la tarjeta de crédito: el mismo que usa la caja de BG Gestión (es de la
// empresa). La tienda no cobra la tarjeta: muestra las cuotas y el pago se coordina por WhatsApp.
export function useCreditCard(initial: { enabled: boolean; plan: PlanCuota[] }) {
  const router = useRouter()
  const [on, setOn] = useState(initial.enabled)
  const [filas, setFilas] = useState<Fila[]>(aFilas(normalizarPlan(initial.plan)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const dirty = JSON.stringify(aPlan(filas)) !== JSON.stringify(normalizarPlan(initial.plan))

  async function save(enabled: boolean) {
    setError('')
    setSaved(false)
    const nums = filas.map((f) => f.cuotas)
    if (new Set(nums).size !== nums.length) {
      setError('Hay cuotas repetidas: dejá una sola fila por cantidad de cuotas.')
      return
    }
    if (enabled && !planConfigurado(aPlan(filas))) {
      setError('Agregá al menos una opción en cuotas antes de activarla.')
      return
    }
    const prev = on
    setOn(enabled)
    setBusy(true)
    try {
      await updateCreditCardSettings({ enabled, plan: aPlan(filas) })
      setFilas(aFilas(aPlan(filas)))
      setSaved(true)
      router.refresh()
    } catch (err) {
      setOn(prev)
      setError(err instanceof Error ? err.message : 'No se pudo guardar.')
    } finally {
      setBusy(false)
    }
  }

  return { on, filas, setFilas, busy, error, saved, setSaved, dirty, save }
}

export function CreditCardBody({
  state,
  whatsappNumber,
  showPrices,
}: {
  state: ReturnType<typeof useCreditCard>
  whatsappNumber: string | null
  showPrices: boolean
}) {
  const { filas, setFilas, busy, error, saved, setSaved, dirty, save, on } = state
  const cambiar = (i: number, campo: keyof Fila, v: string) => {
    setSaved(false)
    setFilas(filas.map((f, j) => (j === i ? { ...f, [campo]: v } : f)))
  }
  const agregar = () => {
    setSaved(false)
    const max = Math.max(1, ...filas.map((f) => Number(f.cuotas) || 0))
    const next = [3, 6, 9, 12, 18, 24].find((n) => n > max) ?? max + 1
    setFilas([...filas, { cuotas: String(next), interes: '' }])
  }

  return (
    <>
      <p className="text-[13px] leading-snug" style={{ color: 'var(--adm-muted)' }}>
        Tus clientes ven &ldquo;Hasta 6 cuotas de $X&rdquo; en cada producto y eligen las cuotas al comprar. La tienda no cobra la tarjeta:
        el pedido entra y el cliente te escribe por WhatsApp con el mensaje armado. Es el mismo plan de la caja de BG Gestión.
      </p>

      <div className="overflow-hidden rounded-[10px] border" style={{ borderColor: 'var(--adm-line)' }}>
        <div className="grid grid-cols-[1fr_1fr_32px] gap-2 px-3 py-2 text-[12px] font-medium sm:grid-cols-[1fr_1fr_1.5fr_32px]" style={{ backgroundColor: 'var(--adm-bg)', color: 'var(--adm-muted)' }}>
          <span>Cuotas</span>
          <span>Interés</span>
          <span className="hidden sm:block">Con un producto de {formatPrice(EJEMPLO)}</span>
          <span />
        </div>
        {filas.map((f, i) => {
          const cuotas = Number(f.cuotas) || 1
          const interes = Number(f.interes || 0)
          const c = calcularCuota(EJEMPLO, { cuotas, interes })
          const fijo = i === 0 && cuotas === 1
          return (
            <div key={i} className="grid grid-cols-[1fr_1fr_32px] items-center gap-2 border-t px-3 py-2 sm:grid-cols-[1fr_1fr_1.5fr_32px]" style={{ borderColor: 'var(--adm-line2)' }}>
              <span className="flex items-center gap-1.5 text-[13px]">
                <input value={f.cuotas} disabled={fijo} inputMode="numeric" onChange={(e) => cambiar(i, 'cuotas', e.target.value)} className="adm-input w-[60px] !px-2 !py-1.5" />
                {cuotas === 1 ? 'pago' : 'cuotas'}
              </span>
              <span className="flex items-center gap-1.5 text-[13px]">
                +
                <input value={f.interes} placeholder="0" inputMode="decimal" onChange={(e) => cambiar(i, 'interes', e.target.value)} className="adm-input w-[64px] !px-2 !py-1.5" />%
              </span>
              <span className="hidden text-[13px] sm:block">
                {cuotas === 1 ? formatPrice(c.total) : `${cuotas} × ${formatPrice(Math.ceil(c.cuota))}`}
                {interes === 0 && cuotas > 1 ? (
                  <span className="adm-badge adm-b-ok ml-2">Sin interés</span>
                ) : cuotas > 1 ? (
                  <span style={{ color: 'var(--adm-soft)' }}> · total {formatPrice(c.total)}</span>
                ) : null}
              </span>
              <button
                type="button"
                aria-label="Quitar"
                disabled={fijo}
                onClick={() => { setSaved(false); setFilas(filas.filter((_, j) => j !== i)) }}
                className="grid h-8 w-8 place-items-center rounded-lg disabled:invisible"
                style={{ color: 'var(--adm-soft)' }}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={agregar} className="adm-btn adm-btn-sm">
          <Plus className="h-4 w-4" /> Agregar cuotas
        </button>
        {filas.length <= 1 && (
          <button type="button" onClick={() => setFilas(aFilas(PLAN_EJEMPLO))} className="adm-btn adm-btn-sm adm-btn-ghost">
            Cargar un ejemplo
          </button>
        )}
      </div>

      {!whatsappNumber && (
        <p className="text-[12px]" style={{ color: 'var(--adm-warn)' }}>
          Para coordinar el pago hace falta tu WhatsApp:{' '}
          <Link href="/admin/personalizacion" className="underline">cargalo en Apariencia</Link>.
        </p>
      )}
      {!showPrices && (
        <p className="text-[12px]" style={{ color: 'var(--adm-warn)' }}>
          Las cuotas se muestran solo si activás &ldquo;Mostrar precios&rdquo; en{' '}
          <Link href="/admin/personalizacion" className="underline">Apariencia</Link>.
        </p>
      )}

      {(dirty || error || saved) && (
        <div className="flex flex-wrap items-center gap-3">
          {dirty && (
            <button type="button" onClick={() => save(on)} disabled={busy} className="adm-btn adm-btn-pri adm-btn-sm">
              {busy ? 'Guardando…' : 'Guardar cuotas'}
            </button>
          )}
          <ErrorText>{error}</ErrorText>
          {!dirty && !error && saved && <SuccessText>Guardado</SuccessText>}
        </div>
      )}
    </>
  )
}
