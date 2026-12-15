import type { Metadata } from 'next';
import Link from 'next/link';
import { SignInForm } from '@/components/SignInForm';

export const metadata: Metadata = {
  title: 'Connexion',
  description: 'Retrouvez vos commandes, vos reçus et votre abonnement.',
};

export default function SignInPage() {
  return (
    <>
      <section className="page-head">
        <h1>Retrouvez vos commandes.</h1>
        <p>
          Un numéro suffit. Pas de mot de passe à retenir : un code à six chiffres arrive par SMS et
          reste valable dix minutes.
        </p>
      </section>

      <section className="mcp-section">
        <div className="form-shell">
          <SignInForm />
          <p className="form-note">
            En continuant, vous acceptez les <Link href="/legal">conditions de vente</Link> et la{' '}
            <Link href="/legal#donnees">politique de confidentialité</Link>.
          </p>
        </div>
      </section>
    </>
  );
}
