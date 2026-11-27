export type ID = string;

export interface Product {
  id: ID;
  name: string;
  size: string; // e.g. "180 ml"
  category: string;
  unitsPerDus: number; // cups per carton
  pricePerDus: number; // whole rupiah, fixed per product
  minStockDus: number;
  /** Hidden from the active stock list and order pickers; history stays intact. */
  archived?: boolean;
}

export type MovementType = "initial" | "in" | "delivery" | "adjust";

export interface StockMovement {
  id: ID;
  productId: ID;
  type: MovementType;
  qtyDus: number; // signed: + adds stock, - removes stock
  orderId?: ID;
  note?: string;
  createdAt: string; // ISO datetime
}

export interface Store {
  id: ID;
  name: string;
  area: string;
  phone?: string;
  notes?: string;
  /** Hidden from pickers and the default list; history stays intact. */
  archived?: boolean;
}

export type OrderStatus = "confirmed" | "delivered" | "cancelled";

export interface OrderItem {
  productId: ID;
  qtyDus: number;
  pricePerDus: number; // copied from the product when the order is made
}

export interface Order {
  id: ID;
  storeId: ID;
  deliveryDate: string; // ISO date (YYYY-MM-DD)
  status: OrderStatus;
  items: OrderItem[];
  createdAt: string;
  deliveredAt?: string;
}

export type PaymentMethod = "cash" | "bon";

export interface PaymentEntry {
  id: ID;
  amount: number;
  paidAt: string;
}

export interface Payment {
  id: ID;
  orderId: ID;
  storeId: ID;
  method: PaymentMethod;
  amount: number; // order total
  entries: PaymentEntry[]; // every instalment, cash payments have one full entry
  createdAt: string;
}

export interface AppState {
  products: Product[];
  movements: StockMovement[];
  stores: Store[];
  orders: Order[];
  payments: Payment[];
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
