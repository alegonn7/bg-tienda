'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Bell } from 'lucide-react'
import { updateOrderNotificationEmail } from '@/app/admin/actions'
import { ErrorText, Field, SuccessText } from '@/components/admin/ui'

// Mail donde le llegan a la tienda los avisos de pedidos nuevos (los de Mercado Pago al
// aprobarse el pago, y los de WhatsApp, transferencia y tarjeta al crearse). Vacío = al mail con
// el que entran al panel los dueños/admins, como era antes.
export function OrderNotificationEmail({ current, loginEmail }: { current: string | null; loginEmail: string | null }) {
  const router = useRouter()
  const [email, setEmail] = useState(current ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const dirty = email.trim().toLowerCase() !== (current ?? '')

  async function save() {
    setError('')
    setSaved(false)
    const value = email.trim()
    if (value && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
      setError('Ese mail no parece válido. Revisalo.')
      return
    }
    setBusy(true)
    try {
      await updateOrderNotificationEmail(value)
      setSaved(true)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="adm-card px-4 py-4 md:px-5">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-[11px]" style={{ backgroundColor: '#fdecef', color: '#be123c' }}>
          <Bell className="h-[18px] w-[18px]" />
        </span>
        <h3 className="min-w-0 flex-1 text-[15px] font-semibold">Avisos de pedidos</h3>
      </div>
      <div className="mt-2.5 grid gap-3 md:mt-1 md:pl-[52px]">
        <p className="text-[13px] leading-snug" style={{ color: 'var(--adm-muted)' }}>
          Cada vez que entra un pedido te mandamos un mail con el detalle. Elegí a qué casilla querés que te llegue.
        </p>
        <Field label="Mail para recibir los avisos">
          <input
            type="email"
            value={email}
            onChange={(e) => {
              setSaved(false)
              setEmail(e.target.value)
            }}
            placeholder={loginEmail ?? 'tu-mail@ejemplo.com'}
            className="adm-input"
          />
        </Field>
        {!email.trim() && (
          <p className="text-[12px]" style={{ color: 'var(--adm-muted)' }}>
            {loginEmail
              ? <>Si lo dejás vacío, te llegan al mail con el que entrás al panel ({loginEmail}).</>
              : 'Si lo dejás vacío, te llegan al mail con el que entrás al panel.'}
          </p>
        )}
        {(dirty || error || saved) && (
          <div className="flex flex-wrap items-center gap-3">
            {dirty && (
              <button type="button" onClick={save} disabled={busy} className="adm-btn adm-btn-pri adm-btn-sm">
                {busy ? 'Guardando…' : 'Guardar'}
              </button>
            )}
            <ErrorText>{error}</ErrorText>
            {!dirty && !error && <SuccessText>Guardado</SuccessText>}
          </div>
        )}
      </div>
    </div>
  )
}
