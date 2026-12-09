import type Stripe from 'stripe'

/** Stripe set this off itself (no API request, and not the family finishing a checkout or starting a plan). */
export function stripeActedAlone(event: Pick<Stripe.Event, 'type' | 'request' | 'data'>) {
  if (event.request?.id) return false
  if (event.type === 'checkout.session.completed' || event.type === 'customer.subscription.created') return false
  if (event.type.startsWith('invoice.') && (event.data.object as Stripe.Invoice).billing_reason === 'subscription_create') return false
  return true
}

