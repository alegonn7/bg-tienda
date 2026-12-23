'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, ChevronDown, Lock, ShoppingBag } from 'lucide-react'
import { useCart } from '@/components/cart-context'
import { productImage } from '@/lib/products'
import { formatPrice } from '@/lib/format'
import type { Store } from '@/lib/tenant'
import { freeShippingFrom, pickupText } from '@/lib/store-info'
import { createCreditCardOrder, createMercadoPagoCheckout, createTransferOrder, quoteShipping } from '@/app/[slug]/actions'
import { calcularCuota, recargoDe } from '@/lib/cuotas'
import { WhatsAppIcon } from '@/components/store/icons'
import { ARGENTINA_PROVINCES } from '@/lib/argentina-provinces'

// Comisión fija de la plataforma, la paga el cliente (ver mercadopago-checkout en bg-gestion,
// que es quien la cobra de verdad vía marketplace_fee -- esto acá es solo para mostrarla antes
// de llegar a Mercado Pago). Si algún día cambia el % de MP_PLATFORM_FEE_PERCENTAGE, actualizar
// también acá.
const PLATFORM_FEE_PERCENTAGE = 1

type DeliveryMethod = 'pickup' | 'shipping'
type PaymentMethod = 'mercadopago' | 'transfer' | 'credit_card'
type Quote = { cost: number; originalCost: number; isFree: boolean; estimatedDays: number | null; postalCode: string }

// Cada paso del checkout es una pantalla aparte (el cliente no tiene que bajar para
// completar lo mismo), con un título y, si hace falta, una aclaración al costado.
function StepTitle({ title, aside }: { title: string; aside?: string }) {
  return (
    <div className="mb-[18px] flex items-baseline gap-3">
      <h2 className="text-[20px] font-bold tracking-[-0.01em] md:text-[24px]">{title}</h2>
      {aside && (
        <small className="ml-auto text-[13px]" style={{ color: 'var(--st-mut)' }}>
          {aside}
        </small>
      )}
    </div>
  )
}

const STEPS = ['Tus datos', 'Entrega', 'Pago', 'Confirmar'] as const

function Stepper({ step, onGo }: { step: number; onGo: (n: number) => void }) {
  return (
    <>
      {/* Celular: barra de progreso con "Paso 2 de 4" */}
      <div className="mb-5 md:hidden">
        <div className="mb-2 flex justify-between text-[13px]" style={{ color: 'var(--st-mut)' }}>
          <span>
            Paso {step + 1} de {STEPS.length}
          </span>
          {step < STEPS.length - 1 && <span>Sigue: {STEPS[step + 1]}</span>}
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {STEPS.map((_, i) => (
            <span key={i} className="h-1 rounded-full" style={{ backgroundColor: i <= step ? 'var(--st-ink)' : 'var(--st-line)' }} />
          ))}
        </div>
      </div>
      {/* Compu: los cuatro pasos con nombre; los ya hechos se pueden tocar para volver */}
      <ol className="mb-8 hidden items-center gap-2 md:flex">
        {STEPS.map((label, i) => {
          const done = i < step
          const current = i === step
          return (
            <li key={label} className="flex items-center gap-2">
              {i > 0 && <span className="h-px w-6 lg:w-10" style={{ backgroundColor: 'var(--st-line)' }} />}
              <button
                type="button"
                disabled={!done}
                onClick={() => onGo(i)}
                className="flex items-center gap-2 text-[14px] disabled:cursor-default"
                style={{ color: current || done ? 'var(--st-ink)' : 'var(--st-soft)', fontWeight: current ? 700 : 500 }}
              >
                <span
                  className="grid h-6 w-6 place-items-center rounded-full text-[12px] font-bold"
                  style={current || done ? { backgroundColor: 'var(--st-ink)', color: '#fff' } : { border: '1.5px solid var(--st-line)' }}
                >
                  {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span className={done ? 'underline-offset-4 hover:underline' : ''}>{label}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </>
  )
}

// Resumen de un paso ya completado, en la pantalla de confirmación.
function Recap({ title, onEdit, children }: { title: string; onEdit: () => void; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-[14px] border px-4 py-3.5" style={{ borderColor: 'var(--st-line)' }}>
      <div className="min-w-0 flex-1">
        <span className="block text-[12px] font-semibold uppercase tracking-[0.04em]" style={{ color: 'var(--st-mut)' }}>
          {title}
        </span>
        <div className="mt-0.5 text-[14.5px] leading-[1.45] [overflow-wrap:anywhere]">{children}</div>
      </div>
      <button type="button" onClick={onEdit} className="text-[13px] font-semibold underline underline-offset-4">
        Cambiar
      </button>
    </div>
  )
}

function Option({
  checked,
  onSelect,
  title,
  text,
  right,
  children,
}: {
  checked: boolean
  onSelect: () => void
  title: React.ReactNode
  text: string
  right?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <div className="rounded-[14px] border-[1.5px]" style={{ borderColor: checked ? 'var(--st-ink)' : 'var(--st-line)', backgroundColor: checked ? '#fcfcfb' : '#fff' }}>
      <button type="button" role="radio" aria-checked={checked} onClick={onSelect} className="flex w-full items-start gap-3.5 px-3.5 py-3.5 text-left md:px-[18px] md:py-4">
        <span className="mt-px h-5 w-5 flex-shrink-0 rounded-full" style={{ border: checked ? '6px solid var(--st-ink)' : '1.5px solid var(--st-line)' }} />
        <span className="min-w-0 flex-1">
          <b className="block text-[15px]">{title}</b>
          <small className="mt-0.5 block text-[13px]" style={{ color: 'var(--st-mut)' }}>
            {text}
          </small>
        </span>
        {right}
      </button>
      {checked && children && <div className="px-3.5 pb-4 md:pl-[52px] md:pr-[18px]">{children}</div>}
    </div>
  )
}

export function CheckoutForm({ store }: { store: Store }) {
  const router = useRouter()
  const { items } = useCart()

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    store.mercadopagoAvailable ? 'mercadopago' : store.transferEnabled ? 'transfer' : store.creditCardEnabled ? 'credit_card' : 'transfer',
  )
  // Tarjeta de crédito: arranca en la primera opción en cuotas del plan
  const plan = store.creditInstallments
  const [installments, setInstallments] = useState<number>(plan.find((p) => p.cuotas > 1)?.cuotas ?? 1)
  const [method, setMethod] = useState<DeliveryMethod>('pickup')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerNote, setCustomerNote] = useState('')

  const [street, setStreet] = useState('')
  const [number, setNumber] = useState('')
  const [floorApartment, setFloorApartment] = useState('')
  const [city, setCity] = useState('')
  const [province, setProvince] = useState('')
  const [postalCode, setPostalCode] = useState('')

  const [quoting, setQuoting] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteError, setQuoteError] = useState('')
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState('')
  const [step, setStep] = useState(0)
  const last = STEPS.length - 1

  const subtotal = items.reduce((sum, item) => sum + (item.product.price ?? 0) * item.quantity, 0)
  const freeFrom = freeShippingFrom(store)
  // La comisión de plataforma solo existe para Mercado Pago -- transferencia no tiene forma de
  // cobrarla, la plata va directo banco a banco.
  const feeAmount = paymentMethod === 'mercadopago' ? Math.round(subtotal * PLATFORM_FEE_PERCENTAGE) / 100 : 0
  const shippingCost = method === 'shipping' ? (quote?.cost ?? 0) : 0
  const cardOption = plan.find((p) => p.cuotas === installments) ?? plan[0]
  // El interés va sobre productos + envío (lo que se paga con la tarjeta)
  const cardSurcharge = paymentMethod === 'credit_card' ? recargoDe(subtotal + shippingCost, cardOption.interes) : 0
  // Mientras elige, el total no cambia según el medio de pago: el servicio de Mercado Pago y el
  // recargo de las cuotas recién se suman en la pantalla de confirmación, donde se detallan.
  const baseTotal = subtotal + shippingCost
  const total = baseTotal + feeAmount + cardSurcharge
  const shownTotal = step === last ? total : baseTotal
  const count = items.reduce((n, i) => n + i.quantity, 0)
  const itemsKey = items.map((i) => `${i.product.id}:${i.quantity}`).join(',')

  // El envío se cotiza solo apenas hay código postal y provincia (se recotiza si cambia el carrito).
  useEffect(() => {
    if (method !== 'shipping' || postalCode.trim().length < 4 || !province) return
    let cancelled = false
    const t = setTimeout(async () => {
      setQuoting(true)
      setQuoteError('')
      try {
        const result = await quoteShipping(
          store.organizationId,
          postalCode.trim(),
          province,
          items.map((item) => ({ productId: item.product.id, quantity: item.quantity })),
        )
        if (!cancelled) setQuote({
            cost: result.cost,
            originalCost: result.originalCost,
            isFree: result.isFree,
            estimatedDays: result.estimatedDays,
            postalCode: postalCode.trim(),
          })
      } catch (err) {
        if (!cancelled) setQuoteError(err instanceof Error ? err.message : 'No se pudo calcular el envío')
      } finally {
        if (!cancelled) setQuoting(false)
      }
    }, 500)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, postalCode, province, itemsKey, store.organizationId])

  // Cada paso es una entrada del historial: el botón "atrás" del celular vuelve al paso
  // anterior en vez de sacar al cliente del checkout (y perder lo que cargó).
  useEffect(() => {
    window.history.replaceState({ ...window.history.state, checkoutStep: 0 }, '')
    const onPop = (e: PopStateEvent) => {
      const n = typeof e.state?.checkoutStep === 'number' ? e.state.checkoutStep : 0
      setStep(n)
      setError('')
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  function goForward() {
    const n = step + 1
    window.history.pushState({ ...window.history.state, checkoutStep: n }, '')
    setStep(n)
    setError('')
    window.scrollTo({ top: 0 })
  }

  // Volver a un paso anterior (los botones "Volver" y "Cambiar" usan el historial).
  function goBackTo(n: number) {
    if (n >= step) return
    window.history.go(n - step)
  }

  function delivery() {
    return {
      method,
      customerName,
      customerPhone,
      customerEmail,
      customerNote: customerNote || undefined,
      address: method === 'shipping' ? { street, number, floorApartment: floorApartment || undefined, city, province, postalCode } : undefined,
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (step >= 1 && method === 'shipping' && !quote) {
      setError(quoting ? 'Esperá un segundo, estamos calculando el envío.' : 'Completá la provincia y el código postal para calcular el envío.')
      return
    }
    // Los pasos 1 a 3 solo validan lo que muestran (los campos required de esa pantalla) y avanzan.
    if (step < last) {
      goForward()
      return
    }
    setPaying(true)
    const cart = items.map((item) => ({ productId: item.product.id, size: item.size, quantity: item.quantity }))
    try {
      if (paymentMethod === 'credit_card') {
        // La tienda no cobra la tarjeta: se crea el pedido y se coordina el pago por WhatsApp.
        const { orderId } = await createCreditCardOrder(store.organizationId, store.branchId, cart, delivery(), cardOption.cuotas)
        router.push(`/${store.slug}/pedido/${orderId}`)
      } else if (paymentMethod === 'transfer') {
        // Sin checkout externo: el pedido queda pendiente hasta que el dueño confirme el pago.
        const { orderId } = await createTransferOrder(store.organizationId, store.branchId, cart, delivery())
        router.push(`/${store.slug}/pedido/${orderId}`)
      } else {
        const { checkoutUrl } = await createMercadoPagoCheckout(store.organizationId, store.branchId, store.slug, cart, delivery())
        window.location.href = checkoutUrl
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el pedido')
      setPaying(false)
    }
  }

  if (items.length === 0) {
    return (
      <div className="st-wrap flex flex-col items-center py-24 text-center">
        <span className="grid h-14 w-14 place-items-center rounded-full" style={{ backgroundColor: 'var(--st-sf)' }}>
          <ShoppingBag className="h-6 w-6" />
        </span>
        <p className="mt-3 font-semibold">Tu carrito está vacío</p>
        <Link href={`/${store.slug}/productos`} className="st-btn st-btn-sm mt-4">
          Ver productos
        </Link>
      </div>
    )
  }

  const payLabel = paying
    ? paymentMethod === 'mercadopago'
      ? 'Te llevamos a Mercado Pago…'
      : 'Confirmando…'
    : paymentMethod === 'mercadopago'
      ? 'Pagar con Mercado Pago'
      : 'Confirmar pedido'

  const shippingValue =
    method === 'pickup' ? (
      <span style={{ color: 'var(--st-ok)' }}>Gratis</span>
    ) : quote ? (
      quote.isFree ? (
        <span style={{ color: 'var(--st-ok)' }}>Gratis</span>
      ) : (
        formatPrice(quote.cost)
      )
    ) : (
      <span style={{ color: 'var(--st-mut)' }}>{quoting ? 'Calculando…' : 'Falta tu código postal'}</span>
    )

  // Detalle de los importes. Los cargos que dependen del medio de pago (servicio de Mercado Pago,
  // recargo de las cuotas) solo aparecen en la pantalla de confirmación.
  const totals = (
    <>
      <div className="flex justify-between py-1 text-[14px]" style={{ color: 'var(--st-mut)' }}>
        <span>Subtotal</span>
        <span style={{ color: 'var(--st-ink)' }}>{formatPrice(subtotal)}</span>
      </div>
      <div className="flex justify-between py-1 text-[14px]" style={{ color: 'var(--st-mut)' }}>
        <span>Envío</span>
        <span style={{ color: 'var(--st-ink)' }}>{shippingValue}</span>
      </div>
      {step === last && cardSurcharge > 0 && (
        <div className="flex justify-between py-1 text-[14px]" style={{ color: 'var(--st-mut)' }}>
          <span>Recargo {cardOption.cuotas} cuotas (+{cardOption.interes}%)</span>
          <span style={{ color: 'var(--st-ink)' }}>{formatPrice(cardSurcharge)}</span>
        </div>
      )}
      {step === last && feeAmount > 0 && (
        <div className="flex justify-between py-1 text-[14px]" style={{ color: 'var(--st-mut)' }}>
          <span>Servicio Mercado Pago ({PLATFORM_FEE_PERCENTAGE}%)</span>
          <span style={{ color: 'var(--st-ink)' }}>{formatPrice(feeAmount)}</span>
        </div>
      )}
    </>
  )

  const totalRow = (
    <div className="mt-2.5 flex justify-between border-t pt-4 text-[18px] font-bold" style={{ borderColor: '#e3dfd9' }}>
      <span>{step === last ? 'Total a pagar' : 'Total'}</span>
      <span>{formatPrice(shownTotal)}</span>
    </div>
  )

  // Hasta 3 productos a la vista y el resto con "Ver N más", para que el resumen no estire la página.
  const itemList = <ItemList items={items} max={3} />

  const continueLabel = ['Continuar a la entrega', 'Continuar al pago', 'Revisar pedido'][step] ?? payLabel

  const paymentRecap =
    paymentMethod === 'mercadopago'
      ? 'Mercado Pago'
      : paymentMethod === 'transfer'
        ? 'Transferencia bancaria'
        : cardOption.cuotas === 1
          ? 'Tarjeta de crédito en 1 pago'
          : `Tarjeta de crédito en ${cardOption.cuotas} cuotas de ${formatPrice(Math.ceil(calcularCuota(subtotal + shippingCost, cardOption).cuota))}`

  const stepContent = [
    // 1. Tus datos
    <div key="datos">
      <StepTitle title="Tus datos" />
      <div className="grid gap-3.5">
        <div className="grid gap-3.5 md:grid-cols-2">
          <label>
            <span className="st-label">Nombre y apellido</span>
            <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} required autoComplete="name" className="st-input" />
          </label>
          <label>
            <span className="st-label">Teléfono (WhatsApp)</span>
            <input type="tel" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} required autoComplete="tel" className="st-input" />
          </label>
        </div>
        <label>
          <span className="st-label">Email</span>
          <input type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} required autoComplete="email" className="st-input" />
          <span className="mt-1.5 block text-[12px]" style={{ color: 'var(--st-mut)' }}>
            Te mandamos ahí el detalle de tu compra.
          </span>
        </label>
      </div>
    </div>,

    // 2. Entrega
    <div key="entrega">
      <StepTitle title="Entrega" />
      <div className="grid gap-2.5" role="radiogroup" aria-label="Entrega">
        {/* Retiro en el local primero y elegido por defecto (pedido del dueño de la plataforma). */}
        <Option
          checked={method === 'pickup'}
          onSelect={() => setMethod('pickup')}
          title="Retiro en el local"
          text={pickupText(store) ?? 'Te avisamos cuando tu pedido esté listo para retirar'}
          right={<span className="text-[15px] font-bold" style={{ color: 'var(--st-ok)' }}>Gratis</span>}
        />
        {store.shippingEnabled && (
          <Option
            checked={method === 'shipping'}
            onSelect={() => setMethod('shipping')}
            title="Envío a domicilio"
            text={quote?.estimatedDays ? `Llega en ${quote.estimatedDays} días hábiles aprox.` : 'A todo el país'}
            right={method === 'shipping' && quote ? <span className="text-[15px] font-bold">{quote.isFree ? <span style={{ color: 'var(--st-ok)' }}>Gratis</span> : formatPrice(quote.cost)}</span> : undefined}
          >
            <div className="grid gap-3.5">
              <div className="grid grid-cols-2 gap-3.5">
                <label>
                  <span className="st-label">Provincia</span>
                  <select value={province} onChange={(e) => { setProvince(e.target.value); setQuote(null) }} required className="st-input">
                    <option value="">Elegí</option>
                    {ARGENTINA_PROVINCES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="st-label">Código postal</span>
                  <input value={postalCode} onChange={(e) => { setPostalCode(e.target.value); setQuote(null) }} required inputMode="numeric" autoComplete="postal-code" className="st-input" />
                </label>
              </div>
              {quote && (
                <p className="flex items-center gap-2 rounded-[10px] px-3.5 py-2.5 text-[14px]" style={{ backgroundColor: 'var(--st-ok-soft)', color: 'var(--st-ok)' }}>
                  <Check className="h-4 w-4 flex-shrink-0" />
                  {quote.isFree ? (
                    <span>
                      ¡Tu envío es gratis! <s style={{ color: 'var(--st-mut)' }}>{formatPrice(quote.originalCost)}</s>
                    </span>
                  ) : (
                    <span>
                      {/* La localidad y no la provincia: "Envío a Buenos Aires" confundía a quien vive en La Plata.
                          La localidad se completa más abajo; mientras tanto, el código postal. */}
                      {city.trim() ? `Envío a ${city.trim()}` : `Envío al CP ${quote.postalCode}`}: {formatPrice(quote.cost)}
                      {freeFrom != null && freeFrom > subtotal && ` · te faltan ${formatPrice(freeFrom - subtotal)} para que sea gratis`}
                    </span>
                  )}
                </p>
              )}
              {quoting && <p className="text-[13px]" style={{ color: 'var(--st-mut)' }}>Calculando el envío…</p>}
              {quoteError && <p className="text-[13px]" style={{ color: 'var(--st-bad)' }}>{quoteError}</p>}
              <div className="grid grid-cols-[1fr_96px] gap-3.5 md:grid-cols-[1fr_120px]">
                <label>
                  <span className="st-label">Calle</span>
                  <input value={street} onChange={(e) => setStreet(e.target.value)} required autoComplete="address-line1" className="st-input" />
                </label>
                <label>
                  <span className="st-label">Número</span>
                  <input value={number} onChange={(e) => setNumber(e.target.value)} required className="st-input" />
                </label>
              </div>
              <div className="grid gap-3.5 md:grid-cols-2">
                <label>
                  <span className="st-label">Piso / depto (opcional)</span>
                  <input value={floorApartment} onChange={(e) => setFloorApartment(e.target.value)} autoComplete="address-line2" className="st-input" />
                </label>
                <label>
                  <span className="st-label">Localidad</span>
                  <input value={city} onChange={(e) => setCity(e.target.value)} required autoComplete="address-level2" className="st-input" />
                </label>
              </div>
            </div>
          </Option>
        )}
      </div>
    </div>,

    // 3. Pago (sin "+1% servicio": el cargo se muestra recién en la confirmación)
    <div key="pago">
      <StepTitle title="Pago" />
      <div className="grid gap-2.5" role="radiogroup" aria-label="Pago">
        {store.mercadopagoAvailable && (
          <Option
            checked={paymentMethod === 'mercadopago'}
            onSelect={() => setPaymentMethod('mercadopago')}
            title="Mercado Pago"
            text="Tarjeta de crédito, débito o dinero en cuenta. Se confirma al instante."
          />
        )}
        {store.transferEnabled && (
          <Option
            checked={paymentMethod === 'transfer'}
            onSelect={() => setPaymentMethod('transfer')}
            title="Transferencia bancaria"
            text="Te mostramos el alias al confirmar. Mandás el comprobante y listo."
          />
        )}
        {store.creditCardEnabled && (
          <Option
            checked={paymentMethod === 'credit_card'}
            onSelect={() => setPaymentMethod('credit_card')}
            title="Tarjeta de crédito en cuotas"
            text="Elegís las cuotas acá y coordinás el pago con la tienda por WhatsApp."
          >
            <div className="grid gap-2" role="radiogroup" aria-label="Cuotas">
              {plan.map((op) => {
                const c = calcularCuota(subtotal + shippingCost, op)
                const on = op.cuotas === cardOption.cuotas
                return (
                  <button
                    key={op.cuotas}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setInstallments(op.cuotas)}
                    className="flex items-center gap-3 rounded-[12px] border-[1.5px] px-3.5 py-2.5 text-left"
                    style={{ borderColor: on ? 'var(--st-ink)' : 'var(--st-line)', backgroundColor: '#fff' }}
                  >
                    <span className="h-4 w-4 flex-shrink-0 rounded-full" style={{ border: on ? '5px solid var(--st-ink)' : '1.5px solid var(--st-line)' }} />
                    <span className="min-w-0 flex-1 text-[14px]">
                      <b>{op.cuotas === 1 ? '1 pago' : `${op.cuotas} cuotas de ${formatPrice(Math.ceil(c.cuota))}`}</b>
                      <span className="block text-[12.5px]" style={{ color: 'var(--st-mut)' }}>Total {formatPrice(c.total)}</span>
                    </span>
                    <span
                      className="whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold"
                      style={op.interes === 0 ? { backgroundColor: 'var(--st-ok-soft)', color: 'var(--st-ok)' } : { backgroundColor: 'var(--st-sf)', color: 'var(--st-ink2)' }}
                    >
                      {op.interes === 0 ? 'Sin interés' : `+${op.interes}%`}
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="mt-3 flex items-start gap-2 rounded-[10px] px-3 py-2.5 text-[13px]" style={{ backgroundColor: 'var(--st-sf)', color: 'var(--st-ink2)' }}>
              <WhatsAppIcon size={16} />
              <span>La tienda no cobra la tarjeta online. Al confirmar te armamos el mensaje para mandar por WhatsApp y te llega el pedido por mail.</span>
            </p>
          </Option>
        )}
      </div>
    </div>,

    // 4. Confirmar: repaso de todo, nota opcional y el total final con los cargos del medio de pago
    <div key="confirmar">
      <StepTitle title="Revisá y confirmá" />
      {/* Celular: el detalle con el total final arriba de todo, a la vista sin bajar (en compu
          está en el resumen del costado) */}
      <div className="mb-4 rounded-[14px] p-4 md:hidden" style={{ backgroundColor: 'var(--st-sf)' }}>
        <h3 className="mb-1 text-[15px] font-bold">Resumen de la compra</h3>
        {totals}
        {totalRow}
      </div>
      <div className="grid gap-2.5">
        <Recap title="Tus datos" onEdit={() => goBackTo(0)}>
          {customerName} · {customerPhone}
          <span className="block" style={{ color: 'var(--st-mut)' }}>{customerEmail}</span>
        </Recap>
        <Recap title="Entrega" onEdit={() => goBackTo(1)}>
          {method === 'shipping' ? (
            <>
              Envío a domicilio
              <span className="block" style={{ color: 'var(--st-mut)' }}>
                {street} {number}
                {floorApartment ? `, ${floorApartment}` : ''} · {city}, {province} ({postalCode})
              </span>
            </>
          ) : (
            <>
              Retiro en el local
              {pickupText(store) && <span className="block" style={{ color: 'var(--st-mut)' }}>{pickupText(store)}</span>}
            </>
          )}
        </Recap>
        <Recap title="Pago" onEdit={() => goBackTo(2)}>
          {paymentRecap}
        </Recap>
      </div>
      <label className="mt-5 block">
        <span className="st-label">
          Nota para la tienda <span style={{ color: 'var(--st-mut)', fontWeight: 400 }}>(opcional)</span>
        </span>
        <textarea value={customerNote} onChange={(e) => setCustomerNote(e.target.value)} rows={2} placeholder="Ej: si no estoy, dejalo en portería." className="st-input" />
      </label>
    </div>,
  ][step]

  const footNote =
    paymentMethod === 'credit_card'
      ? 'Al confirmar coordinás el pago por WhatsApp'
      : paymentMethod === 'transfer'
        ? 'Al confirmar te mostramos los datos para transferir'
        : 'Te llevamos a Mercado Pago para pagar seguro'

  return (
    <form onSubmit={submit} className="st-wrap pb-[130px] md:grid md:grid-cols-[1fr_380px] md:gap-10 md:pb-16 md:pt-9 lg:grid-cols-[1fr_420px] lg:gap-14">
      <div className="min-w-0">
        {/* Celular: resumen plegable */}
        <div className="-mx-4 mb-[22px] border-b md:hidden" style={{ backgroundColor: 'var(--st-sf)', borderColor: 'var(--st-line2)' }}>
          <button type="button" onClick={() => setSummaryOpen((o) => !o)} className="flex w-full items-center gap-2.5 px-4 py-3.5 text-[14px]">
            <ShoppingBag className="h-4 w-4" />
            {summaryOpen ? 'Ocultar resumen' : `Ver resumen (${count} ${count === 1 ? 'producto' : 'productos'})`}
            <ChevronDown className={`h-4 w-4 transition-transform ${summaryOpen ? 'rotate-180' : ''}`} />
            <b className="ml-auto text-[16px]">{formatPrice(shownTotal)}</b>
          </button>
          {summaryOpen && (
            <div className="px-4 pb-4">
              {itemList}
              <div className="mt-2 border-t pt-2" style={{ borderColor: '#e3dfd9' }}>
                {totals}
              </div>
            </div>
          )}
        </div>

        <Stepper step={step} onGo={goBackTo} />

        {stepContent}

        {error && (
          <p className="mt-4 rounded-[10px] px-3.5 py-2.5 text-[14px]" style={{ backgroundColor: '#fdecec', color: 'var(--st-bad)' }}>
            {error}
          </p>
        )}

        {/* Compu: volver / continuar debajo del paso */}
        <div className="mt-7 hidden items-center gap-3 md:flex">
          {step > 0 ? (
            <button type="button" onClick={() => goBackTo(step - 1)} className="st-btn st-btn-lg">
              <ArrowLeft className="h-4 w-4" />
              Volver
            </button>
          ) : (
            <Link href={`/${store.slug}`} className="st-btn st-btn-lg">
              <ArrowLeft className="h-4 w-4" />
              Seguir comprando
            </Link>
          )}
          <button type="submit" disabled={paying} className="st-btn st-btn-pri st-btn-lg ml-auto min-w-[240px]">
            {continueLabel}
          </button>
        </div>
        {step === last && (
          <p className="mt-3 hidden items-center justify-end gap-1.5 text-[12px] md:flex" style={{ color: 'var(--st-mut)' }}>
            <Lock className="h-3.5 w-3.5" />
            {footNote}
          </p>
        )}
      </div>

      {/* Compu: resumen fijo al costado */}
      <aside className="sticky top-6 hidden self-start rounded-[20px] p-6 md:block" style={{ backgroundColor: 'var(--st-sf)' }}>
        <h3 className="mb-1.5 text-[17px] font-bold">{step === last ? 'Resumen de la compra' : 'Tu pedido'}</h3>
        {itemList}
        <div className="mt-3.5 border-t pt-2.5" style={{ borderColor: '#e3dfd9' }}>
          {totals}
          {totalRow}
        </div>
      </aside>

      {/* Celular: total y botones fijos abajo */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-white px-4 pb-3.5 pt-2.5 md:hidden" style={{ borderColor: 'var(--st-line)' }}>
        <div className="mb-2 flex justify-between text-[13px]" style={{ color: 'var(--st-mut)' }}>
          <span>{step === last ? 'Total a pagar' : method === 'shipping' && quote ? 'Total con envío' : 'Total'}</span>
          <b className="text-[16px]" style={{ color: 'var(--st-ink)' }}>
            {formatPrice(shownTotal)}
          </b>
        </div>
        <div className="flex gap-2">
          {step > 0 && (
            <button type="button" onClick={() => goBackTo(step - 1)} aria-label="Volver" className="st-btn st-btn-lg flex-shrink-0 px-4">
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <button type="submit" disabled={paying} className="st-btn st-btn-pri st-btn-lg min-w-0 flex-1">
            {continueLabel}
          </button>
        </div>
      </div>
    </form>
  )
}

type CartItems = ReturnType<typeof useCart>['items']

function ItemList({ items, max }: { items: CartItems; max: number }) {
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, max)
  const rest = items.length - shown.length
  return (
    <>
      <ul>
        {shown.map((item) => (
          <li key={item.key} className="grid grid-cols-[52px_1fr_auto] gap-3.5 border-b py-3 last:border-b-0" style={{ borderColor: '#e9e6e1' }}>
            <span className="relative h-[62px] w-[52px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={productImage(item.product)} alt="" className="h-full w-full rounded-[10px] object-cover" />
              <em className="absolute -right-[7px] -top-[7px] grid h-[22px] min-w-[22px] place-items-center rounded-full px-1 text-[12px] font-bold not-italic text-white" style={{ backgroundColor: 'var(--st-ink)' }}>
                {item.quantity}
              </em>
            </span>
            <span className="min-w-0">
              <span className="block text-[14.5px] font-medium leading-[1.3] [overflow-wrap:anywhere]">{item.product.name}</span>
              {item.size && (
                <span className="mt-0.5 block text-[13px]" style={{ color: 'var(--st-mut)' }}>
                  Talle {item.size}
                </span>
              )}
            </span>
            <b className="text-[15px]">{formatPrice((item.product.price ?? 0) * item.quantity)}</b>
          </li>
        ))}
      </ul>
      {(rest > 0 || all) && items.length > max && (
        <button type="button" onClick={() => setAll((a) => !a)} className="mt-1 text-[13px] font-semibold underline underline-offset-4">
          {all ? 'Ver menos' : `Ver ${rest} ${rest === 1 ? 'producto más' : 'productos más'}`}
        </button>
      )}
    </>
  )
}
