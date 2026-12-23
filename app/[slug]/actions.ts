'use server'

import { after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import type { CartItem } from '@/components/cart-context'
import { invokeMercadoPagoFunction } from '@/lib/mercadopago'
import { invokeShippingFunction } from '@/lib/shipping'
import { normalizarPlan, recargoDe } from '@/lib/cuotas'
import { getProducts } from '@/lib/products-server'
import { sugerenciasParaCarrito } from '@/lib/sugerencias'
import type { Product } from '@/lib/products'

// Crea el pedido "pendiente" antes de abrir WhatsApp — corre con el cliente anon (visitante sin
// sesión). Las policies públicas de INSERT de la Fase 01 (store_orders_public_insert /
// store_order_items_public_insert) son las que autorizan esto, no hace falta service-role acá.
// `pending` no descuenta ni reserva stock — eso recién pasa cuando el staff confirma desde
// /admin/pedidos (Fase 06, confirm_store_order).
//
// El id se genera acá (no se deja default gen_random_uuid() de la tabla) a propósito: pedirle a
// Postgres el id de vuelta con .select() implica un RETURNING, que en RLS exige permiso de
// SELECT sobre esa fila -- store_orders nunca tuvo un SELECT público (a propósito, tiene
// nombre/teléfono/dirección del cliente), así que .insert().select() rechaza el insert entero
// con "new row violates row-level security policy" para cualquier visitante anónimo real. Solo
// "funcionaba" en pruebas hechas con una sesión de staff ya logueada en /admin (esa sí tiene
// SELECT vía store_orders_org) -- por eso el bug pasó desapercibido hasta un cliente real.
export async function createPendingOrder(
  organizationId: string,
  branchId: string,
  items: CartItem[],
): Promise<string | null> {
  if (items.length === 0) return null

  const supabase = await createClient()
  const orderId = crypto.randomUUID()

  const { error } = await supabase
    .from('store_orders')
    .insert({ id: orderId, organization_id: organizationId, branch_id: branchId, status: 'pending' })

  if (error) {
    console.error('createPendingOrder: no se pudo crear store_orders', error.message)
    return null
  }

  const { error: itemsError } = await supabase.from('store_order_items').insert(
    items.map((item) => ({
      store_order_id: orderId,
      product_id: item.product.id,
      product_name: item.product.name,
      size: item.size || null,
      quantity: item.quantity,
    })),
  )

  if (itemsError) {
    console.error('createPendingOrder: no se pudo crear store_order_items', itemsError.message)
    return null
  }

  notifyOwnerOfNewOrder(supabase, orderId)
  return orderId
}

// Mail "Tenés un pedido nuevo" al dueño para pedidos por WhatsApp o transferencia (los de Mercado
// Pago avisan solos desde mercadopago-webhook al aprobarse el pago). Va en after() para no demorar
// que se abra WhatsApp o la pantalla de transferencia, y un fallo solo se loguea: el pedido ya
// quedó creado.
function notifyOwnerOfNewOrder(supabase: Awaited<ReturnType<typeof createClient>>, orderId: string) {
  after(async () => {
    const { error } = await supabase.functions.invoke('aviso-pedido-nuevo', { body: { storeOrderId: orderId } })
    if (error) console.error('notifyOwnerOfNewOrder: aviso-pedido-nuevo falló', orderId, error.message)
  })
}

// Pedido con pago online. A diferencia de createPendingOrder, acá sí importa el precio: el
// comprador va a pagar ese monto de verdad. Por eso recibe solo productId/size/quantity (nunca
// un precio) y lo resuelve server-side contra store_catalog — el mismo dato que ya usa el
// storefront para mostrarlo, nunca lo que mandó el navegador. Tampoco falla en silencio: no hay
// canal de respaldo tipo WhatsApp si esto no funciona.
type DeliveryAddress = {
  street: string
  number: string
  floorApartment?: string
  city: string
  province: string
  postalCode: string
}

type Delivery = {
  method: 'pickup' | 'shipping'
  // Opcionales: cuando una tienda no activó envíos, el botón de pago sigue funcionando
  // exactamente igual que antes de este feature (sin pedir nombre/teléfono) — ver
  // cart-drawer.tsx, que llama esto directo con solo { method: 'pickup', customerEmail } en ese caso.
  customerName?: string
  customerPhone?: string
  customerEmail?: string
  customerNote?: string
  address?: DeliveryAddress
}

// Preview de costo de envío antes de pagar -- puramente informativo, no persiste nada. El
// costo real que se cobra se recotiza server-to-server dentro de createMercadoPagoCheckout,
// nunca se confía en este resultado (mismo principio que unit_price: nunca un monto que vino
// del cliente).
export async function quoteShipping(
  organizationId: string,
  destinationPostalCode: string,
  destinationProvince: string,
  items: { productId: string; quantity: number }[],
): Promise<{ cost: number; originalCost: number; isFree: boolean; estimatedDays: number | null; usedDefaultDimensions: boolean }> {
  const supabase = await createClient()
  return invokeShippingFunction(supabase, 'shipping-quote', {
    organizationId,
    destinationPostalCode,
    destinationProvince,
    items,
  })
}

// Arma y persiste un pedido "pending" con precio real (Mercado Pago y transferencia comparten
// esto -- el único punto donde diverge es qué pasa DESPUÉS de crear el pedido: uno pide un
// checkoutUrl de Mercado Pago, el otro no llama a ningún lado, solo muestra CBU/alias). Nunca
// falla en silencio: no hay canal de respaldo tipo WhatsApp si esto no funciona.
async function buildOnlineOrder(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  branchId: string,
  items: { productId: string; size?: string; quantity: number }[],
  delivery: Delivery,
  paymentMethod: 'mercadopago' | 'transfer' | 'credit_card',
  installments?: number,
): Promise<{ orderId: string; subtotal: number }> {
  const productIds = [...new Set(items.map((i) => i.productId))]
  const { data: catalogRows, error: catalogError } = await supabase
    .from('store_catalog')
    .select('product_id, name, price_sale')
    .eq('branch_id', branchId)
    .in('product_id', productIds)

  if (catalogError) throw new Error(catalogError.message)

  const priceByProduct = new Map((catalogRows ?? []).map((row) => [row.product_id, row]))

  const orderItems = items.map((item) => {
    const row = priceByProduct.get(item.productId)
    if (!row || row.price_sale == null) {
      throw new Error(`"${row?.name ?? 'Un producto'}" ya no está disponible para pagar online.`)
    }
    return {
      product_id: item.productId,
      product_name: row.name as string,
      size: item.size || null,
      quantity: item.quantity,
      unit_price: row.price_sale as number,
      subtotal: (row.price_sale as number) * item.quantity,
    }
  })

  const subtotal = orderItems.reduce((sum, i) => sum + i.subtotal, 0)

  // Recotización autoritativa server-to-server: nunca se confía en el costo que ya se mostró
  // en el navegador durante el preview (quoteShipping).
  let shippingCost = 0
  let shippingOriginalCost: number | null = null
  let shippingCarrier: string | null = null
  let shippingQuoteReference: string | null = null
  if (delivery.method === 'shipping' && delivery.address) {
    const { data: settings } = await supabase
      .from('store_settings')
      .select('shipping_carrier')
      .eq('organization_id', organizationId)
      .single()
    shippingCarrier = settings?.shipping_carrier ?? null

    const result = await invokeShippingFunction<{ cost: number; originalCost: number; quoteReference: string | null }>(supabase, 'shipping-quote', {
      organizationId,
      destinationPostalCode: delivery.address.postalCode,
      destinationProvince: delivery.address.province,
      items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    })
    shippingCost = result.cost
    // Con qué correo y servicio salió la cotización (ej. "Oca Puerta a Puerta"): así el dueño
    // sabe a qué correo llevar el paquete.
    shippingQuoteReference = result.quoteReference ?? null
    // Solo se guarda cuando hay descuento real -- así el resto del código (pantalla de
    // pedido, admin, emails) puede usar "shipping_original_cost != null" como el único chequeo
    // de "¿este envío se lo bonificamos?", sin tener que comparar números en cada lugar.
    shippingOriginalCost = result.originalCost > result.cost ? result.originalCost : null
  }

  // Mismo motivo en los dos métodos: generar el id acá evita el .select() con RETURNING que un
  // cliente anónimo real no tiene permiso de hacer (sin SELECT público en store_orders) -- esa
  // fue la causa real del bug reportado en mobile.
  const orderId = crypto.randomUUID()
  // La comisión de plataforma (1%) solo aplica a Mercado Pago -- transferencia no tiene forma
  // de cobrarla (la plata va directo banco a banco, no pasamos por ningún lado).
  let total = paymentMethod === 'mercadopago' ? subtotal : subtotal + shippingCost

  // Tarjeta de crédito: el interés sale del plan de la empresa (nunca del navegador) y va sobre
  // productos + envío, que es lo que se paga con la tarjeta.
  let card: { card_installments: number; card_surcharge_pct: number; card_surcharge_amount: number } | null = null
  if (paymentMethod === 'credit_card') {
    const { data: dir } = await supabase
      .from('store_directory')
      .select('credit_card_enabled, credit_installments')
      .eq('organization_id', organizationId)
      .maybeSingle()
    if (!dir?.credit_card_enabled) throw new Error('Esta tienda ya no acepta tarjeta de crédito. Elegí otro medio de pago.')
    const opcion = normalizarPlan(dir.credit_installments).find((p) => p.cuotas === installments)
    if (!opcion) throw new Error('Esa cantidad de cuotas ya no está disponible. Elegí otra.')
    const surcharge = recargoDe(total, opcion.interes)
    card = { card_installments: opcion.cuotas, card_surcharge_pct: opcion.interes, card_surcharge_amount: surcharge }
    total += surcharge
  }
  const { error: orderError } = await supabase
    .from('store_orders')
    .insert({
      id: orderId,
      organization_id: organizationId,
      branch_id: branchId,
      status: 'pending',
      payment_method: paymentMethod,
      subtotal,
      total, // mercadopago-checkout recalcula esto para MP (+ comisión + envío)
      customer_name: delivery.customerName || null,
      customer_phone: delivery.customerPhone || null,
      customer_email: delivery.customerEmail || null,
      customer_note: delivery.customerNote || null,
      delivery_method: delivery.method,
      shipping_carrier: shippingCarrier,
      shipping_quote_reference: shippingQuoteReference,
      // A diferencia de "|| null": 0 es un costo de envío legítimo (envío gratis por monto
      // mínimo), no debe perderse como null -- null acá significa "no es un pedido con envío".
      shipping_cost: delivery.method === 'shipping' ? shippingCost : null,
      shipping_original_cost: shippingOriginalCost,
      shipping_street: delivery.address?.street || null,
      shipping_number: delivery.address?.number || null,
      shipping_floor_apartment: delivery.address?.floorApartment || null,
      shipping_city: delivery.address?.city || null,
      shipping_province: delivery.address?.province || null,
      shipping_postal_code: delivery.address?.postalCode || null,
      ...(card ?? {}),
    })

  if (orderError) {
    console.error('buildOnlineOrder: insert store_orders falló', orderError.code, orderError.message, orderError.details, orderError.hint)
    throw new Error('No se pudo crear el pedido. Intentá de nuevo.')
  }

  const { error: itemsError } = await supabase
    .from('store_order_items')
    .insert(orderItems.map((item) => ({ ...item, store_order_id: orderId })))

  if (itemsError) {
    console.error('buildOnlineOrder: insert store_order_items falló', itemsError.code, itemsError.message, itemsError.details, itemsError.hint)
    throw new Error('No se pudo crear el pedido. Intentá de nuevo.')
  }

  return { orderId, subtotal }
}

export async function createMercadoPagoCheckout(
  organizationId: string,
  branchId: string,
  slug: string,
  items: { productId: string; size?: string; quantity: number }[],
  delivery: Delivery,
): Promise<{ checkoutUrl: string }> {
  if (items.length === 0) throw new Error('El carrito está vacío.')
  if (delivery.method === 'shipping' && !delivery.address?.postalCode) {
    throw new Error('Falta la dirección de envío.')
  }

  // A diferencia de las validaciones de arriba, una falla acá no siempre es un Error prolijo
  // (ver createPendingOrder para el mismo patrón). Sin este try/catch, una excepción rara se
  // propaga muda hasta el mensaje genérico de Next.js sin dejar rastro en los logs de Vercel.
  try {
    const supabase = await createClient()
    const { orderId } = await buildOnlineOrder(supabase, organizationId, branchId, items, delivery, 'mercadopago')

    return await invokeMercadoPagoFunction<{ checkoutUrl: string }>(supabase, 'mercadopago-checkout', {
      storeOrderId: orderId,
      slug,
    })
  } catch (err) {
    console.error('createMercadoPagoCheckout:', err instanceof Error ? err.message : err)
    throw err
  }
}

// Pedido a pagar por transferencia: se crea igual que el de Mercado Pago (mismo precio real
// server-side, misma recotización de envío) pero sin ningún checkout externo -- el pedido queda
// "pending" y el frontend redirige a /[slug]/pedido/[orderId], que muestra CBU/alias e
// instrucciones mientras espera que el dueño confirme el pago a mano.
export async function createTransferOrder(
  organizationId: string,
  branchId: string,
  items: { productId: string; size?: string; quantity: number }[],
  delivery: Delivery,
): Promise<{ orderId: string }> {
  if (items.length === 0) throw new Error('El carrito está vacío.')
  if (delivery.method === 'shipping' && !delivery.address?.postalCode) {
    throw new Error('Falta la dirección de envío.')
  }

  try {
    const supabase = await createClient()
    const { orderId } = await buildOnlineOrder(supabase, organizationId, branchId, items, delivery, 'transfer')
    notifyOwnerOfNewOrder(supabase, orderId)
    return { orderId }
  } catch (err) {
    console.error('createTransferOrder:', err instanceof Error ? err.message : err)
    throw err
  }
}

// Pedido a pagar con tarjeta de crédito en cuotas. La tienda no cobra la tarjeta: el pedido queda
// "pending" con las cuotas elegidas y el recargo, al dueño y al cliente les llega un mail, y la
// pantalla del pedido abre WhatsApp con el mensaje armado para coordinar el pago.
export async function createCreditCardOrder(
  organizationId: string,
  branchId: string,
  items: { productId: string; size?: string; quantity: number }[],
  delivery: Delivery,
  installments: number,
): Promise<{ orderId: string }> {
  if (items.length === 0) throw new Error('El carrito está vacío.')
  if (delivery.method === 'shipping' && !delivery.address?.postalCode) {
    throw new Error('Falta la dirección de envío.')
  }

  try {
    const supabase = await createClient()
    const { orderId } = await buildOnlineOrder(supabase, organizationId, branchId, items, delivery, 'credit_card', installments)
    notifyOwnerOfNewOrder(supabase, orderId)
    return { orderId }
  } catch (err) {
    console.error('createCreditCardOrder:', err instanceof Error ? err.message : err)
    throw err
  }
}

// "Sumá a tu pedido" del carrito: productos relacionados con lo que hay en el carrito (ver
// lib/sugerencias.ts). Se pide cada vez que cambia el carrito con el panel abierto.
export async function getCartSuggestions(organizationId: string, productIds: string[]): Promise<Product[]> {
  if (productIds.length === 0) return []
  try {
    const catalogo = await getProducts(organizationId)
    return sugerenciasParaCarrito(catalogo, productIds.slice(0, 50))
  } catch {
    return []
  }
}
