import type { ReactNode } from 'react';
import { fill, fr } from '../lib/i18n/fr';
import type { Plan } from '../lib/api/types';
import { Button } from './Button';
import { Icon } from './Icon';
import { Money } from './Money';
import s from './PlanCard.module.css';

interface Props {
  plan: Plan;
  /** The card framed in ink; at most one per row. */
  featured?: boolean;
  /** Where "Choisir" leads: phase 1 has no membership checkout yet. */
  href: string;
  children?: ReactNode;
}

/** `price-card`: name, the price from the API, what it unlocks, one way in. */
export function PlanCard({ plan, featured, href, children }: Props) {
  const scope = plan.gameLimit === null ? fr.home.allGames : fill(fr.home.classic, { limit: plan.gameLimit });
  return (
    <article className={[s.card, featured && s.featured].filter(Boolean).join(' ')}>
      <div className={s.head}>
        <h3 className="ts-heading-sm">{plan.name}</h3>
        <p className={s.priceLine}>
          <Money amount={plan.priceMga} />
          <span className={[s.per, 'ts-body-sm'].join(' ')}>/ mois</span>
        </p>
      </div>
      <ul className={[s.list, 'ts-body-sm'].join(' ')}>
        <li>
          <Icon name="check" trigger="manual" />
          <span>{scope}</span>
        </li>
        {plan.trialDays > 0 ? (
          <li className={s.trial}>
            <Icon name="clock" trigger="manual" />
            <span>{fill(fr.home.trial, { days: plan.trialDays })}</span>
          </li>
        ) : null}
      </ul>
      {children}
      <Button href={href} variant={featured ? 'primary' : 'secondary'} block>
        {fill(fr.home.choose, { name: plan.name })} →
      </Button>
    </article>
  );
}
