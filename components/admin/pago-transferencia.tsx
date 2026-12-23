'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Copy, FileUp, Landmark, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

// Pagar la cuota por transferencia: alias/CBU de Binary Goats y subir el comprobante (Edge Function
// cuota de bg-gestion, acciones transferencia_datos y transferencia). De buena fe el mes cuenta
// como pagado en el momento; Binary Goats lo confirma después desde el panel superadmin. Va directo
// del navegador a la función (una foto pesa más de lo que acepta una server action). Si Binary
// Goats no cargó alias ni CBU, no se muestra.

type Datos = { alias: string | null; cbu: string | null; titular: string | null; banco: string | null; cuit: string | null }
type Info = { datos: Datos | null; monto: number; pendiente: { id: string; debit_date: string | null } | null }

const MAX_BYTES = 6 * 1024 * 1024
const LADO_MAX = 2000

const formatArs = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n)
const fecha = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'long' }) : '-'

async function llamar<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await createClient().functions.invoke('cuota', { body })
  if (error) {
    const context = (error as { context?: Response }).context
    const parsed = context ? await context.json().catch(() => null) : null
    throw new Error(parsed?.error || 'No pudimos conectar con el servidor. Probá de nuevo en unos minutos.')
  }
  return data as T
}

function leerComoDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader()
    lector.onload = () => resolve(String(lector.result))
    lector.onerror = () => reject(new Error('No pudimos leer el archivo. Probá con otro.'))
    lector.readAsDataURL(blob)
  })
}

// Las fotos se achican (lado mayor 2000 px, JPEG) para que suban rápido desde el celular. Los PDF
// y lo que el navegador no puede abrir (HEIC fuera de Safari) van tal cual, hasta 6 MB.
async function enBase64(archivo: File): Promise<string> {
  let blob: Blob = archivo
  if (archivo.type.startsWith('image/') && !/hei[cf]/i.test(archivo.type)) {
    try {
      const imagen = await createImageBitmap(archivo)
      const escala = Math.min(1, LADO_MAX / Math.max(imagen.width, imagen.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(imagen.width * escala)
      canvas.height = Math.round(imagen.height * escala)
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(imagen, 0, 0, canvas.width, canvas.height)
        const jpeg = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85))
        if (jpeg && jpeg.size < archivo.size) blob = jpeg
      }
      imagen.close()
    } catch {
      // se manda el original
    }
  }
  if (blob.size > MAX_BYTES) throw new Error('El archivo es muy grande (máximo 6 MB). Mandá una captura o una foto.')
  const dataUrl = await leerComoDataUrl(blob)
  return dataUrl.slice(dataUrl.indexOf(',') + 1)
}

export function PagoTransferencia() {
  const router = useRouter()
  const [info, setInfo] = useState<Info | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [nota, setNota] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const [listo, setListo] = useState('')
  const [copiado, setCopiado] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let vigente = true
    llamar<Info>({ accion: 'transferencia_datos' })
      .then((r) => vigente && setInfo(r))
      .catch(() => vigente && setInfo(null))
    return () => {
      vigente = false
    }
  }, [])

  if (!info?.datos) return null
  const datos = info.datos

  function cerrar() {
    if (enviando) return
    setAbierto(false)
    setArchivo(null)
    setNota('')
    setError('')
  }

  async function copiar(valor: string, clave: string) {
    try {
      await navigator.clipboard.writeText(valor)
      setCopiado(clave)
      setTimeout(() => setCopiado((c) => (c === clave ? null : c)), 1500)
    } catch {
      // sin portapapeles: el dato igual se ve y se puede seleccionar
    }
  }

  async function enviar() {
    if (!archivo) return setError('Elegí la foto o el PDF del comprobante.')
    setError('')
    setEnviando(true)
    try {
      const archivoBase64 = await enBase64(archivo)
      const r = await llamar<{ pagadoHasta: string | null }>({ accion: 'transferencia', archivo: archivoBase64, nota: nota.trim() || undefined })
      setAbierto(false)
      setArchivo(null)
      setNota('')
      setInfo({ ...info!, pendiente: { id: 'nuevo', debit_date: new Date().toISOString() } })
      setListo(
        r.pagadoHasta
          ? `¡Listo! Recibimos el comprobante y tu cuota quedó paga hasta el ${fecha(r.pagadoHasta)}. Vamos a revisar la transferencia.`
          : '¡Listo! Recibimos el comprobante. Vamos a revisar la transferencia.',
      )
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos enviar el comprobante')
    } finally {
      setEnviando(false)
    }
  }

  const filas = (
    [
      ['alias', 'Alias', datos.alias],
      ['cbu', 'CBU / CVU', datos.cbu],
      ['titular', 'Titular', datos.titular],
      ['banco', 'Banco', datos.banco],
      ['cuit', 'CUIT', datos.cuit],
    ] as [string, string, string | null][]
  ).filter(([, , v]) => v?.trim()) as [string, string, string][]

  return (
    <>
      <section className="adm-card flex flex-col p-4 md:p-5">
        <h3 className="adm-h3 flex items-center gap-2">
          <Landmark className="h-4 w-4" /> Transferencia
        </h3>
        {listo ? (
          <p className="mt-0.5 flex-1 text-[13px]" style={{ color: 'var(--adm-ok)' }}>{listo}</p>
        ) : info.pendiente ? (
          <p className="adm-hint mt-0.5 flex-1 text-[13px]">
            Recibimos tu comprobante del {fecha(info.pendiente.debit_date)} y ya te tomamos el mes como pagado. Lo estamos revisando;
            cuando lo confirmemos vas a poder subir otro.
          </p>
        ) : (
          <>
            <p className="adm-hint mt-0.5 flex-1 text-[13px]">
              Transferí {formatArs(info.monto)} a nuestra cuenta y subí el comprobante. El mes se acredita en el momento.
            </p>
            <button type="button" onClick={() => setAbierto(true)} className="adm-btn mt-3">
              Pagar por transferencia
            </button>
          </>
        )}
      </section>

      {abierto && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center md:items-center md:px-6"
          style={{ backgroundColor: 'rgba(17,17,17,0.4)' }}
          onClick={cerrar}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="max-h-[92vh] w-full max-w-[440px] overflow-y-auto rounded-t-2xl bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-xl md:rounded-2xl md:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-semibold" style={{ color: '#16161a' }}>Pagar por transferencia</h2>
              <button type="button" onClick={cerrar} className="adm-btn adm-btn-ghost adm-btn-sm" aria-label="Cerrar">
                <X />
              </button>
            </div>

            <p className="mt-3 text-[13px]" style={{ color: 'var(--adm-muted)' }}>1. Transferí</p>
            <p className="text-[26px] font-semibold tracking-[-0.02em]">{formatArs(info.monto)}</p>
            <dl className="mt-2 rounded-[10px]" style={{ border: '1px solid var(--adm-line)' }}>
              {filas.map(([clave, etiqueta, valor], i) => (
                <div key={clave} className="flex items-center gap-3 px-3 py-2" style={i > 0 ? { borderTop: '1px solid var(--adm-line2)' } : undefined}>
                  <dt className="w-20 flex-shrink-0 text-[12px]" style={{ color: 'var(--adm-muted)' }}>{etiqueta}</dt>
                  <dd className="min-w-0 flex-1 select-all break-all text-[14px] font-medium">{valor}</dd>
                  {(clave === 'alias' || clave === 'cbu') && (
                    <button type="button" onClick={() => copiar(valor, clave)} className="adm-btn adm-btn-ghost adm-btn-sm">
                      {copiado === clave ? <Check /> : <Copy />}
                      {copiado === clave ? 'Copiado' : 'Copiar'}
                    </button>
                  )}
                </div>
              ))}
            </dl>

            <p className="mt-4 text-[13px]" style={{ color: 'var(--adm-muted)' }}>2. Subí el comprobante</p>
            <input
              ref={inputRef}
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => {
                setArchivo(e.target.files?.[0] ?? null)
                setError('')
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={enviando}
              className="mt-1 flex w-full items-center gap-3 rounded-[10px] px-3 py-3 text-left"
              style={{ border: '2px dashed var(--adm-line)' }}
            >
              <FileUp className="h-5 w-5 flex-shrink-0" style={{ color: 'var(--adm-soft)' }} />
              <span className="min-w-0 text-[14px]">
                {archivo ? (
                  <>
                    <span className="block truncate font-medium">{archivo.name}</span>
                    <span className="text-[12px]" style={{ color: 'var(--adm-muted)' }}>Cambiar archivo</span>
                  </>
                ) : (
                  <>
                    <span className="block font-medium">Elegir foto, captura o PDF</span>
                    <span className="text-[12px]" style={{ color: 'var(--adm-muted)' }}>Hasta 6 MB</span>
                  </>
                )}
              </span>
            </button>
            <input
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              maxLength={300}
              placeholder="Nota (opcional), por ejemplo desde qué cuenta transferiste"
              className="adm-input mt-2 w-full"
            />
            {error && (
              <p className="mt-2 text-[13px]" style={{ color: 'var(--adm-bad)' }}>
                {error}
              </p>
            )}

            <div className="mt-6 flex flex-col-reverse gap-2 md:flex-row md:justify-end">
              <button type="button" onClick={cerrar} disabled={enviando} className="adm-btn">
                Cancelar
              </button>
              <button type="button" onClick={enviar} disabled={enviando || !archivo} className="adm-btn adm-btn-pri">
                {enviando ? 'Enviando…' : 'Enviar comprobante'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
