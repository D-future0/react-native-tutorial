export interface Product {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  stockQuantity: number;
  imageUrl: string;
}

export function parseProduct(value: unknown): Product | null {
  if (typeof value !== 'object' || value === null) return null;
  if (
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !value.id.trim() ||
    !('name' in value) ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    !('description' in value) ||
    (value.description !== null && typeof value.description !== 'string') ||
    !('priceCents' in value) ||
    typeof value.priceCents !== 'number' ||
    !Number.isSafeInteger(value.priceCents) ||
    value.priceCents < 0 ||
    !('stockQuantity' in value) ||
    typeof value.stockQuantity !== 'number' ||
    !Number.isSafeInteger(value.stockQuantity) ||
    value.stockQuantity < 0 ||
    !('imageUrl' in value) ||
    typeof value.imageUrl !== 'string'
  ) {
    return null;
  }

  let image: URL;
  try {
    image = new URL(value.imageUrl);
  } catch {
    return null;
  }
  if (image.protocol !== 'https:') return null;

  return {
    id: value.id,
    name: value.name,
    description: value.description,
    priceCents: value.priceCents,
    stockQuantity: value.stockQuantity,
    imageUrl: image.toString(),
  };
}

export function formatProductPrice(priceCents: number): string {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'USD',
  }).format(priceCents / 100);
}
