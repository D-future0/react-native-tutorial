const appScheme = process.env.NEXT_PUBLIC_APP_SCHEME || 'shoppi';

export default async function PromotionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="page-shell detail-shell">
      <section className="message-card">
        <span className="message-icon" aria-hidden="true">✦</span>
        <p className="eyebrow">SHOPPI PROMOTIONS</p>
        <h1>Check promotion details in Shoppi.</h1>
        <p>
          Promotion availability must be confirmed by Shoppi. This web page
          does not display unverified promotion details.
        </p>
        <a
          className="button button-primary"
          href={`${appScheme}://promotions/${encodeURIComponent(id)}`}
        >
          Open Shoppi
        </a>
      </section>
    </div>
  );
}
