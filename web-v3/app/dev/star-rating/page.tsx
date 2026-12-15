import { notFound } from 'next/navigation';
import { StarRatingDemo } from '@/components/StarRatingDemo';

/** Development only, like the Astro shop's gallery: a production build answers 404. */
export default function StarRatingDevPage() {
  if (process.env.NODE_ENV === 'production') notFound();

  return (
    <section className="mcp-section">
      <StarRatingDemo />
    </section>
  );
}
