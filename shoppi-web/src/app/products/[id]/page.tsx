import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';

interface Product {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  stockQuantity: number;
  imageUrl: string;
}

type ProductLookup =
  | { status: 'found'; product: Product }
  | { status: 'missing' }
  | { status: 'unavailable' };

async function getProduct(id: string): Promise<ProductLookup> {
  const apiUrl = process.env.SHOPPI_API_URL?.replace(/\/+$/, '');
  if (!apiUrl) return { status: 'unavailable' };

  try {
    const response = await fetch(
      `${apiUrl}/products/${encodeURIComponent(id)}`,
      { next: { revalidate: 60 } },
    );
    if (response.status === 404) return { status: 'missing' };
    if (!response.ok) {
      throw new Error(`Product API returned HTTP ${response.status}.`);
    }
    return {
      status: 'found',
      product: (await response.json()) as Product,
    };
  } catch (error) {
    console.error('Could not load the public product page.', error);
    return { status: 'unavailable' };
  }
}

function formatPrice(priceCents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(priceCents / 100);
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getProduct(id);
  if (result.status === 'missing') notFound();
  if (result.status === 'unavailable') {
    return (
      <div className="page-shell detail-shell">
        <Link className="back-link" href="/">← Back to Shoppi</Link>
        <section className="message-card">
          <p className="eyebrow">SHOPPI COLLECTION</p>
          <h1>Product details aren’t available right now.</h1>
          <p>
            Please try again later or open Shoppi to browse the current
            collection.
          </p>
          <a
            className="button button-primary"
            href={`${process.env.NEXT_PUBLIC_APP_SCHEME || 'shoppi'}://products/${encodeURIComponent(id)}`}
          >
            Open Shoppi
          </a>
        </section>
      </div>
    );
  }
  const { product } = result;

  return (
    <div className="page-shell detail-shell">
      <Link className="back-link" href="/">← Back to Shoppi</Link>
      <article className="product-card">
        <div className="product-image-wrap">
          {product.imageUrl ? (
            <Image
              src={product.imageUrl}
              alt={product.name}
              fill
              sizes="(max-width: 700px) 100vw, 50vw"
              unoptimized
            />
          ) : (
            <div className="image-placeholder">SHOPPI</div>
          )}
        </div>
        <div className="product-copy">
          <p className="eyebrow">SHOPPI COLLECTION</p>
          <h1>{product.name}</h1>
          <p className="product-price">{formatPrice(product.priceCents)}</p>
          <p className="product-description">
            {product.description || 'A thoughtful find from the Shoppi collection.'}
          </p>
          <p className="stock-note">
            {product.stockQuantity > 0
              ? 'Available to order in the Shoppi app.'
              : 'Currently unavailable.'}
          </p>
          <a
            className="button button-primary"
            href={`${process.env.NEXT_PUBLIC_APP_SCHEME || 'shoppi'}://products/${encodeURIComponent(product.id)}`}
          >
            View in the app
          </a>
        </div>
      </article>
    </div>
  );
}
