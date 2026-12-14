import { NavBar, FooterBand } from "@/components/chrome";
import { HeroStatement } from "@/components/chrome";
import { AIcon } from "@/components/icons";
import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <NavBar />
      <main style={{ flex: 1 }}>
        <section className="section">
          <div className="container" style={{ display: "grid", gap: "var(--sp-lg)", maxWidth: 640, placeItems: "start" }}>
            <HeroStatement>
              Page <span className="accent">introuvable.</span>
            </HeroStatement>
            <p className="body-lg muted" style={{ margin: 0 }}>
              Cette adresse n'existe pas sur Staoky. Le catalogue et vos commandes restent accessibles :
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Link href="/" className="btn btn-primary" style={{ textDecoration: "none" }}>
                Accueil
              </Link>
              <Link href="/games" className="btn btn-secondary" style={{ textDecoration: "none" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  Catalogue <AIcon name="arrow-right" size={15} trigger="hover" />
                </span>
              </Link>
              <Link href="/account/orders" className="btn btn-ghost" style={{ textDecoration: "none" }}>
                Mes commandes
              </Link>
            </div>
          </div>
        </section>
      </main>
      <FooterBand />
    </>
  );
}
