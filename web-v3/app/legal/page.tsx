import type { Metadata } from 'next';
import Link from 'next/link';
import { Faq } from '@/components/Faq';
import { faqs } from '@/data/catalog';

export const metadata: Metadata = {
  title: 'Conditions, confidentialité et contact',
  description: 'Conditions de vente, données personnelles, marques et éditeurs, contact support.',
};

export default function LegalPage() {
  return (
    <>
      <section className="page-head">
        <h1>Conditions, données et contact.</h1>
        <p>
          Les règles de la boutique, ce que nous faisons de vos informations, et la façon de nous
          joindre.
        </p>
      </section>

      <section className="mcp-section">
        <div className="prose">
          <h2>Conditions de vente</h2>
          <p>
            Staoky vend des packs de contenu pour jeux vidéo et les livre sur l’identifiant que vous
            indiquez. Le prix affiché sur la fiche du jeu et sur la page de commande est le prix
            final, en ariary, sans frais ajoutés après la confirmation.
          </p>
          <p>
            Une commande devient définitive une fois le pack crédité. Avant le crédit, une erreur
            d’identifiant ou de serveur peut être corrigée sans frais en écrivant au support avec la
            référence de commande.
          </p>
          <p>
            Le paiement est validé par l’opérateur mobile money. Aucun code secret, aucun mot de
            passe et aucune information bancaire ne sont demandés ni conservés par Staoky.
          </p>

          <h2 id="paiement">Moyens de paiement</h2>
          <ul>
            <li>Orange Money — validation par code USSD sur votre téléphone.</li>
            <li>MVola — validation depuis l’application ou par USSD.</li>
            <li>Airtel Money — validation par code USSD.</li>
          </ul>
          <p>
            Les frais éventuels de l’opérateur sont ceux de votre forfait, pas une commission
            Staoky. Le montant débité correspond au total affiché sur la commande.
          </p>

          <h2 id="donnees">Données personnelles</h2>
          <p>
            Nous conservons le numéro de téléphone utilisé pour la commande, l’identifiant de jeu
            fourni et l’historique des commandes, uniquement pour livrer, prouver la livraison et
            répondre au support. Ces données ne sont ni revendues ni utilisées pour de la publicité.
          </p>
          <p>
            Vous pouvez demander la suppression de votre historique à tout moment depuis la page de
            contact. Les commandes en cours sont conservées jusqu’à leur livraison.
          </p>

          <h2 id="marques">Marques et éditeurs</h2>
          <p>
            Staoky est un revendeur indépendant, sans lien officiel avec les éditeurs cités. Free
            Fire, PUBG Mobile, Call of Duty: Mobile, Mobile Legends, eFootball, Clash of Clans,
            Genshin Impact et Roblox appartiennent à leurs éditeurs respectifs. Les noms servent
            seulement à identifier le contenu vendu.
          </p>

          <h2 id="contact">Contact</h2>
          <p>
            Support ouvert 7 jours sur 7, de 7 h à 21 h (heure de Madagascar). Réponse habituelle en
            moins d’une heure.
          </p>
          <ul>
            <li>WhatsApp : <a href="https://wa.me/261340000000" rel="noreferrer">+261 34 00 00 00</a></li>
            <li>E-mail : <a href="mailto:bonjour@staoky.mg">bonjour@staoky.mg</a></li>
            <li>Suivi d’une commande : depuis <Link href="/account">votre compte</Link></li>
          </ul>
        </div>
      </section>

      <Faq items={faqs.slice(0, 4)} contact={false} />
    </>
  );
}
