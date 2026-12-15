import type { ReactNode } from 'react';

type Props = {
  tag: string;
  title: ReactNode;
  description?: string;
  wide?: boolean;
};

export function SectionHeading({ tag, title, description, wide }: Props) {
  return (
    <div className={wide ? 'mcp-centered-heading mcp-centered-heading--wide' : 'mcp-centered-heading'}>
      <span className="mcp-section-tag">{tag}</span>
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
    </div>
  );
}
