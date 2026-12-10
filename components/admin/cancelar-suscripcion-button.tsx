'use client'

import { useState, useTransition } from 'react'
import { ConfirmDialog } from '@/components/admin/confirm-dialog'
import { cancelarSuscripcion } from '@/app/admin/suscripcion/actions'

export function CancelarSuscripcionButton({
  activaHasta,
  debito = true,
  producto = 'tienda',
}: {
  activaHasta: string | null
  debito?: boolean
  producto?: 'tienda' | 'cuenta'
}) {
  const sujeto = producto === 'tienda' ? 'Tu tienda' : 'Tu cuenta'
  const [abierto, setAbierto] = useState(false)
  const [error, setError] = useState('')
  const [pendiente, startTransition] = useTransition()

  function confirmar() {
    setAbierto(false)
    setError('')
    startTransition(async () => {
      const r = await cancelarSuscripcion()
      if (!r.ok) setError(r.error)
    })
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setAbierto(true)}
        disabled={pendiente}
        className="adm-btn adm-btn-ghost adm-btn-danger adm-btn-sm !px-0"
      >
        {pendiente ? 'Cancelando…' : 'Cancelar suscripción'}
      </button>
      {error && (
        <p className="mt-1 text-[13px]" style={{ color: 'var(--adm-bad)' }}>
          {error}
        </p>
      )}
      <ConfirmDialog
        open={abierto}
        title="¿Seguro que querés cancelar la suscripción?"
        message={
          (activaHasta
            ? `${sujeto} sigue funcionando hasta el ${activaHasta}, que es lo que ya pagaste, y después se suspende.`
            : `${sujeto} se suspende al terminar el período que ya pagaste.`) +
          (debito ? ' También se cancela el débito automático en Mercado Pago.' : '')
        }
        confirmText="Sí, cancelar"
        cancelText="Volver"
        danger
        onConfirm={confirmar}
        onCancel={() => setAbierto(false)}
      />
    </div>
  )
}
