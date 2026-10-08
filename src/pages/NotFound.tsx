import { Link } from 'react-router';
import { SITE_TITLE } from '../site';

export default function NotFound() {
  return (
    <>
      <title>{`Page not found | ${SITE_TITLE}`}</title>
      <meta name="robots" content="noindex" />
      <section className="max-w-4xl mx-auto px-6 py-20">
        <h1 className="text-3xl font-bold text-text-primary mb-2">Page not found</h1>
        <p className="text-text-muted mb-8">The page you're looking for doesn't exist.</p>
        <Link to="/" className="text-sm text-accent hover:text-text-primary transition-colors duration-150">
          Back to home
        </Link>
      </section>
    </>
  );
}
