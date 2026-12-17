import type { Metadata } from 'next';
import { SignInForm } from '@/components/SignInForm';
import { AuthShowcase } from '@/components/AuthShowcase';
import { initialAuthErrorMessage } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Connexion',
  description: 'Connectez-vous ou créez votre compte Staoky par e-mail ou avec Google.',
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawError = Array.isArray(params.error) ? params.error[0] : params.error;

  return (
    <div className="auth-split">
      <div className="auth-panel">
        <SignInForm initialError={initialAuthErrorMessage(rawError)} />
      </div>
      <AuthShowcase />
    </div>
  );
}
