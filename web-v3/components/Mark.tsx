'use client';

import { useId } from 'react';

type MarkProps = { size?: number; className?: string };

const FOLDER_PATH =
  'M6.3 5h5.3c1.5 0 2.5.6 3.2 1.8l.5.8c.4.6 1 1 1.8 1h8.3C26.9 8.6 28 9.7 28 11.2v12.3C28 25.3 26.3 27 24.3 27H6.7C4.7 27 3 25.3 3 23.3V8.3C3 6.5 4.5 5 6.3 5Z';

export function Mark({ size = 28, className }: MarkProps) {
  const maskId = `moth-mark-${useId().replace(/:/g, '')}`;

  return (
    <svg
      className={className ?? 'moth-mark'}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
        <g className="moth-mark-folder">
          <path d={FOLDER_PATH} fill="#fff" />
        </g>
        <g className="moth-mark-plus" fill="#000">
          <rect x="10.9" y="16.3" width="10.2" height="3.4" rx="1.7" />
          <rect x="14.3" y="12.9" width="3.4" height="10.2" rx="1.7" />
        </g>
      </mask>
      <rect width="32" height="32" fill="currentColor" mask={`url(#${maskId})`} />
    </svg>
  );
}
