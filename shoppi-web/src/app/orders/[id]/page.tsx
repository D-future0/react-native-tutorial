const appScheme = process.env.NEXT_PUBLIC_APP_SCHEME || 'shoppi';

export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="page-shell detail-shell">
      <section className="message-card">
        <span className="message-icon" aria-hidden="true">🔒</span>
        <p className="eyebrow">YOUR ORDER</p>
        <h1>Order details are private.</h1>
        <p>
          Sign in to Shoppi to view this order. We don’t show account-specific
          order information on the public web.
        </p>
        <a
          className="button button-primary"
          href={`${appScheme}://orders/${encodeURIComponent(id)}`}
        >
          Open this order in Shoppi
        </a>
      </section>
    </div>
  );
}
