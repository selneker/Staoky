const cards = [
  { src: '/games/free-fire.webp', name: 'Free Fire', tag: 'Diamants' },
  { src: '/games/mobile-legends.webp', name: 'Mobile Legends', tag: 'Diamants' },
  { src: '/games/pubg-mobile.webp', name: 'PUBG Mobile', tag: 'UC' },
  { src: '/games/genshin-impact.webp', name: 'Genshin Impact', tag: 'Cristaux' },
  { src: '/games/roblox.webp', name: 'Roblox', tag: 'Robux' },
  { src: '/games/call-of-duty.webp', name: 'Call of Duty', tag: 'CP' },
  { src: '/games/clash-of-clans.webp', name: 'Clash of Clans', tag: 'Gemmes' },
  { src: '/games/efootball.webp', name: 'eFootball', tag: 'Pièces' },
];

const columns = [cards.slice(0, 4), cards.slice(4, 8)];

function MarqueeGroup({ items }: { items: typeof cards }) {
  return (
    <div className="auth-marquee-group">
      {items.map((card) => (
        <figure className="auth-card" key={`${card.name}-${card.src}`}>
          <img src={card.src} alt="" width={400} height={280} loading="lazy" draggable={false} />
          <figcaption>
            <span>{card.name}</span>
            <small>{card.tag}</small>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

/** Decorative half of the split screen: game artwork, never read by assistive tech. */
export function AuthShowcase() {
  return (
    <aside className="auth-showcase" aria-hidden="true">
      <div className="auth-stage">
        {columns.map((items, index) => (
          <div className="auth-marquee-col" key={index}>
            <div className="auth-marquee-track">
              <MarqueeGroup items={items} />
              <MarqueeGroup items={items} />
            </div>
          </div>
        ))}
      </div>

      <span className="auth-showcase-badge">
        <i />
        Recharges de jeux · Madagascar
      </span>

      <div className="auth-showcase-caption">
        <p>Diamants, UC et gemmes livrés en quelques secondes.</p>
        <div className="auth-showcase-pays">
          <span>Orange Money</span>
          <span>MVola</span>
          <span>Airtel Money</span>
        </div>
      </div>
    </aside>
  );
}
