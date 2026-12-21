'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, RefreshCw, Repeat } from 'lucide-react'
import { activarDebito, confirmarPago, pagarMes } from '@/app/admin/suscripcion/actions'
import { PagoTransferencia } from '@/components/admin/pago-transferencia'

// Pagar un mes con Mercado Pago, por transferencia (comprobante) o adherirse al débito automático
// (cuota en el cobro por el sistema, sin débito vigente). Los dos llevan a Mercado Pago y vuelven a /admin/suscripcion?pago=1.
export function PagarCuota({
  monto,
  esDueno,
  primerDebito,
}: {
  monto: string
  esDueno: boolean
  // Fecha del primer débito si ya tiene tiempo pago ("el 15 de enero"), para que no pague dos veces.
  primerDebito: string | null
}) {
  const [error, setError] = useState('')
  const [accion, setAccion] = useState<'pagar' | 'debito' | null>(null)
  const [pendiente, startTransition] = useTransition()

  function ir(tipo: 'pagar' | 'debito') {
    setError('')
    setAccion(tipo)
    startTransition(async () => {
      const r = tipo === 'pagar' ? await pagarMes() : await activarDebito()
      if (r.ok) window.location.href = r.url
      else setError(r.error)
    })
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="adm-card flex flex-col p-4 md:p-5" style={{ borderColor: 'var(--adm-ink)' }}>
        <h3 className="adm-h3 flex items-center gap-2">
          <CalendarClock className="h-4 w-4" /> Pagar un mes
        </h3>
        <p className="adm-hint mt-0.5 flex-1 text-[13px]">
          Con Mercado Pago: tarjeta, dinero en cuenta o efectivo en Rapipago o Pago Fácil. Se acredita solo y corre el vencimiento un mes.
        </p>
        <button type="button" onClick={() => ir('pagar')} disabled={pendiente} className="adm-btn adm-btn-pri mt-3">
          {pendiente && accion === 'pagar' ? 'Abriendo Mercado Pago…' : `Pagar ${monto}`}
        </button>
      </section>
      <PagoTransferencia />
      <section className="adm-card flex flex-col p-4 md:col-span-2 md:p-5">
        <h3 className="adm-h3 flex items-center gap-2">
          <Repeat className="h-4 w-4" /> Débito automático
        </h3>
        <p className="adm-hint mt-0.5 flex-1 text-[13px]">
          Te adherís a la suscripción de Mercado Pago y la cuota se cobra sola cada mes.
          {primerDebito && ` El primer débito es el ${primerDebito}, así no pagás dos veces.`}
        </p>
        {esDueno ? (
          <button type="button" onClick={() => ir('debito')} disabled={pendiente} className="adm-btn mt-3">
            {pendiente && accion === 'debito' ? 'Abriendo Mercado Pago…' : 'Activar débito automático'}
          </button>
        ) : (
          <p className="adm-hint mt-3 text-[12px]">Lo activa el dueño de la cuenta.</p>
        )}
      </section>
      {error && (
        <p className="text-[13px] md:col-span-2" style={{ color: 'var(--adm-bad)' }}>
          {error}
        </p>
      )}
    </div>
  )
}

// Mercado Pago vuelve a /admin/suscripcion?pago=1. Se relee unas veces (el pago puede tardar unos
// segundos en acreditarse) y después se limpia la URL. También sirve como botón "Ya pagué".
const INTENTOS = 8
const CADA_MS = 4000

function pagoAcreditado(antes: string | null, r: { pagadoHasta: string | null; debito: boolean } | null, debitoAntes: boolean) {
  if (!r) return false
  if (r.debito && !debitoAntes) return true
  return !!r.pagadoHasta && (!antes || Date.parse(r.pagadoHasta) > Date.parse(antes))
}

export function SincronizarPago({ pagadoHasta, debito }: { pagadoHasta: string | null; debito: boolean }) {
  const router = useRouter()
  const [estado, setEstado] = useState<'esperando' | 'listo' | 'sin-confirmar'>('esperando')

  useEffect(() => {
    let activo = true
    let intento = 0
    async function consultar() {
      const r = await confirmarPago()
      if (!activo) return
      if (pagoAcreditado(pagadoHasta, r, debito)) {
        setEstado('listo')
        router.replace('/admin/suscripcion')
        router.refresh()
        return
      }
      intento += 1
      if (intento >= INTENTOS) {
        setEstado('sin-confirmar')
        return
      }
      setTimeout(consultar, CADA_MS)
    }
    consultar()
    return () => {
      activo = false
    }
    // Solo al llegar de Mercado Pago
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const texto = {
    esperando: 'Estamos confirmando tu pago con Mercado Pago…',
    listo: '¡Listo! Tu pago quedó acreditado.',
    'sin-confirmar':
      'Mercado Pago todavía no confirmó el pago. Con tarjeta o dinero en cuenta tarda unos minutos; en efectivo, hasta 2 días hábiles. Se acredita solo.',
  }[estado]

  return (
    <div
      className="adm-alert mb-4"
      style={{
        backgroundColor: estado === 'listo' ? 'var(--adm-ok-soft)' : '#efefec',
        color: estado === 'listo' ? 'var(--adm-ok)' : 'var(--adm-ink)',
      }}
    >
      {texto}
    </div>
  )
}

export function YaPague({ pagadoHasta, debito }: { pagadoHasta: string | null; debito: boolean }) {
  const router = useRouter()
  const [mensaje, setMensaje] = useState('')
  const [pendiente, startTransition] = useTransition()

  function revisar() {
    setMensaje('')
    startTransition(async () => {
      const r = await confirmarPago()
      if (pagoAcreditado(pagadoHasta, r, debito)) {
        setMensaje('¡Listo! Tu pago quedó acreditado.')
        router.refresh()
      } else {
        setMensaje('Todavía no vemos el pago. Con tarjeta tarda unos minutos; en efectivo, hasta 2 días hábiles.')
      }
    })
  }

  return (
    <div>
      <button type="button" onClick={revisar} disabled={pendiente} className="adm-btn adm-btn-ghost adm-btn-sm !px-0">
        <RefreshCw />
        {pendiente ? 'Revisando…' : 'Ya pagué, revisar'}
      </button>
      {mensaje && <p className="adm-hint mt-1 text-[13px]">{mensaje}</p>}
    </div>
  )
}
