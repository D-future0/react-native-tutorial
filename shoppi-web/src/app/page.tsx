const appScheme = process.env.NEXT_PUBLIC_APP_SCHEME || 'shoppi';
const appStoreUrl = process.env.NEXT_PUBLIC_IOS_APP_STORE_URL;
const playStoreUrl = process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL;

export default function HomePage() {
  return (
    <div className="page-shell">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">WELCOME TO SHOPPI</p>
          <h1>Good finds.<br />A better way to shop.</h1>
          <p className="hero-description">
            Explore the collection, keep your orders close, and enjoy a simpler
            shopping experience with Shoppi.
          </p>
          <div className="action-row" id="get-the-app">
            <a className="button button-primary" href={`${appScheme}://`}>
              Open Shoppi
            </a>
            {appStoreUrl ? (
              <a className="button button-secondary" href={appStoreUrl}>
                Download for iPhone
              </a>
            ) : null}
            {playStoreUrl ? (
              <a className="button button-secondary" href={playStoreUrl}>
                Get it on Android
              </a>
            ) : null}
          </div>
          {!appStoreUrl && !playStoreUrl ? (
            <p className="small-note">
              Install links will appear here when the app store URLs are
              configured.
            </p>
          ) : null}
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="sun-shape" />
          <div className="bag-shape">
            <span className="bag-handle" />
            <span className="bag-label">good things<br />inside</span>
          </div>
          <span className="sparkle sparkle-one">✳</span>
          <span className="sparkle sparkle-two">✦</span>
          <span className="art-caption">THE SHOPPI EDIT</span>
        </div>
      </section>
      <section className="link-section">
        <div>
          <p className="eyebrow">PICK UP WHERE YOU LEFT OFF</p>
          <h2>Need a little more detail?</h2>
          <p>
            Product pages are available here. For your private order details
            and promotions, open the Shoppi app.
          </p>
        </div>
        <a className="text-link" href={`${appScheme}://`}>
          Continue in Shoppi <span aria-hidden="true">→</span>
        </a>
      </section>
    </div>
  );
}
