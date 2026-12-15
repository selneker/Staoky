'use client';

import { useState } from 'react';
import { Plus } from './icons';

type Item = { q: string; a: string };

export function Faq({ items, contact = true }: { items: Item[]; contact?: boolean }) {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section className="mcp-section mcp-faq" id="faq">
      <div className="mcp-centered-heading">
        <span className="mcp-section-tag">Questions</span>
        <h2>Questions fréquentes.</h2>
      </div>

      <div className="mcp-faq-list">
        {items.map((item, index) => {
          const isOpen = open === index;
          return (
            <article className="mcp-faq-item" key={item.q} data-open={isOpen}>
              <h3>
                <button
                  className="mcp-faq-question"
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`faq-panel-${index}`}
                  onClick={() => setOpen(isOpen ? null : index)}
                >
                  {item.q}
                  <span className="mcp-faq-toggle" aria-hidden="true">
                    <Plus size={24} />
                  </span>
                </button>
              </h3>
              <div className="mcp-faq-answer" id={`faq-panel-${index}`} role="region" aria-label={item.q}>
                <div>
                  <p>{item.a}</p>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {contact ? (
        <p className="mcp-faq-contact">
          <a href="/legal#contact">Nous écrire</a> — réponse en moins d’une heure, 7 jours sur 7.
        </p>
      ) : null}
    </section>
  );
}
