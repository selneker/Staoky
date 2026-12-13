import type { ReactNode } from 'react';
import s from './HeroStatement.module.css';

interface Props {
  /** The bold sans phrase that opens the sentence. */
  lead: string;
  /** The serif continuation, at the same size. */
  rest: ReactNode;
  className?: string;
}

/** The signature of the system: a sans-bold lead running straight into a serif sentence. */
export function HeroStatement({ lead, rest, className }: Props) {
  return (
    <p className={[s.statement, 'ts-statement-serif', className].filter(Boolean).join(' ')}>
      <strong className="ts-statement-sans">{lead}</strong>
      {rest}
    </p>
  );
}
