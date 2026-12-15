import Link from 'next/link';
import { ArrowRight } from '@/components/icons';

export default function NotFound() {
  return (
    <section className="page-head">
      <h1>Cette page n’existe pas.</h1>
      <p>
        Le lien est peut-être ancien, ou la commande a expiré. Le catalogue et le suivi restent
        accessibles.
      </p>
      <div className="collection-hero-actions">
        <Link className="primary-pill" href="/games">
          Voir les jeux <ArrowRight size={16} />
        </Link>
        <Link className="collection-mcp-guide" href="/account">
          Mon compte
        </Link>
      </div>
    </section>
  );
}
