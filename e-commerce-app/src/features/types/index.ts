import type { OrderStatus } from '../orders/order-status';
export type { OrderStatus } from '../orders/order-status';

export interface Product {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  stockQuantity: number;
  imageUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface CartLine {
  productId: string;
  name: string;
  priceCents: number;
  imageUrl: string;
  quantity: number;
  available?: boolean;
  stockQuantity?: number;
}

export interface OrderItem {
  productId: string;
  name: string;
  priceCents: number;
  imageUrl: string;
  quantity: number;
}

export interface CreateOrderInput {
  items: Pick<CartLine, 'productId' | 'quantity'>[];
  expectedTotalCents: number;
  deliveryAddress: string;
}

export interface Order {
  id: string;
  items: OrderItem[];
  totalCents: number;
  status: OrderStatus;
  deliveryAddress: string | null;
}

export interface StaffOrder extends Order {
  createdAt: string;
  customerEmail: string | null;
}

export type UserRole = 'customer' | 'staff';

export interface User {
  id: string;
  email: string;
  role: UserRole;
  createdAt: string;
  avatarUrl?: string | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: User;
}