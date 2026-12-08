export type Filling = {
  id: string
  name: string
  image: string
}

export type Quantities = Record<string, number>

export type OrderState = {
  draft: Quantities
  ownOrder: Quantities
  totals: Quantities
}

export interface OrderService {
  initialize(): Promise<OrderState>
  refresh(): Promise<OrderState>
  setDraft(draft: Quantities): void
  saveOrder(quantities: Quantities): Promise<OrderState>
  deleteOrder(): Promise<OrderState>
  subscribe(listener: (state: OrderState) => void): () => void
}
