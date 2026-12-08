import type { OrderService, OrderState, Quantities } from '../types'
import { getSupabaseClient } from './supabase'

const EVENT_SLUG = 'december-2026'
const DRAFT_KEY = 'fuse-cafe-draft-v1'
const EMPTY: OrderState = { draft: {}, ownOrder: {}, totals: {} }

function safeQuantities(value: unknown): Quantities {
  if (!value || typeof value !== 'object') return {}
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] =>
    typeof entry[1] === 'number' && Number.isSafeInteger(entry[1]) && entry[1] >= 0,
  ))
}

function readDraft(): Quantities | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    return raw === null ? null : safeQuantities(JSON.parse(raw))
  } catch {
    return null
  }
}

export function loadOfflineDraft(): Quantities {
  return readDraft() ?? {}
}

function readableError(error: { message: string; code?: string }) {
  if (error.message.includes('order_closed')) return 'Замовлення закрито. Побачимось на Фюзі!'
  if (/failed to fetch|fetch failed|networkerror|network request failed|load failed/i.test(error.message) || !navigator.onLine) {
    return 'Не вдалося зв’язатися із сервером. Чернетку збережено в цьому браузері — перевірте інтернет і спробуйте ще раз.'
  }
  return `Не вдалося зберегти порцію: ${error.message}`
}

function throwReadable(error: { message: string; code?: string }): never {
  throw new Error(readableError(error))
}

export const supabaseOrderService: OrderService = {
  async initialize() {
    const client = getSupabaseClient()
    const { data: sessionData, error: sessionError } = await client.auth.getSession()
    if (sessionError) throwReadable(sessionError)
    if (!sessionData.session) {
      const { error } = await client.auth.signInAnonymously()
      if (error) throwReadable(error)
    }

    const state = await this.refresh()
    const draft = readDraft()
    return { ...state, draft: draft ?? state.ownOrder }
  },

  async refresh() {
    const client = getSupabaseClient()
    const { data: event, error: eventError } = await client
      .from('events').select('id').eq('slug', EVENT_SLUG).single()
    if (eventError) throwReadable(eventError)

    const [{ data: totalRows, error: totalsError }, { data: order, error: orderError }] = await Promise.all([
      client.rpc('get_shared_totals', { p_event_slug: EVENT_SLUG }),
      client.from('orders').select('id').eq('event_id', event.id).maybeSingle(),
    ])
    if (totalsError) throwReadable(totalsError)
    if (orderError) throwReadable(orderError)

    let ownOrder: Quantities = {}
    if (order) {
      const { data: items, error: itemsError } = await client
        .from('order_items').select('menu_item_id, quantity').eq('order_id', order.id)
      if (itemsError) throwReadable(itemsError)
      ownOrder = Object.fromEntries((items ?? []).map((item) => [item.menu_item_id, item.quantity]))
    }

    const totals = Object.fromEntries((totalRows ?? []).map((row: { menu_item_id: string; quantity: number | string }) => [row.menu_item_id, Number(row.quantity)]))
    return { draft: ownOrder, ownOrder, totals }
  },

  setDraft(draft) {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(safeQuantities(draft)))
  },

  async saveOrder(quantities) {
    const client = getSupabaseClient()
    const { error } = await client.rpc('save_my_order', {
      p_event_slug: EVENT_SLUG,
      p_quantities: quantities,
      p_delete: false,
    })
    if (error) throwReadable(error)
    localStorage.removeItem(DRAFT_KEY)
    return this.refresh()
  },

  async deleteOrder() {
    const client = getSupabaseClient()
    const { error } = await client.rpc('save_my_order', {
      p_event_slug: EVENT_SLUG,
      p_quantities: {},
      p_delete: true,
    })
    if (error) throwReadable(error)
    localStorage.removeItem(DRAFT_KEY)
    return this.refresh()
  },

  subscribe(listener) {
    const client = getSupabaseClient()
    let channel: ReturnType<typeof client.channel> | undefined
    let closed = false

    void client.from('events').select('id').eq('slug', EVENT_SLUG).single().then(({ data, error }) => {
      if (closed || error || !data) return
      channel = client.channel(`shared-totals-${data.id}`)
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'shared_totals_revision', filter: `event_id=eq.${data.id}`,
        }, () => {
          void this.refresh().then(listener).catch(() => undefined)
        })
        .subscribe()
    })

    return () => {
      closed = true
      if (channel) void client.removeChannel(channel)
    }
  },
}

export { EMPTY as emptyOrderState }
