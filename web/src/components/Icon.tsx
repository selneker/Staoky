import type { ComponentType } from 'react';
import { AlertTriangleIcon } from './icons/alert-triangle-icon';
import { ArrowRightIcon } from './icons/arrow-right-icon';
import { CheckIcon } from './icons/check-icon';
import { ChevronDownIcon } from './icons/chevron-down-icon';
import { CircleCheckIcon } from './icons/circle-check-icon';
import { ClockIcon } from './icons/clock-icon';
import { CloseIcon } from './icons/close-icon';
import { CopyIcon } from './icons/copy-icon';
import { ExternalLinkIcon } from './icons/external-link-icon';
import { InfoIcon } from './icons/info-icon';
import { LogInIcon } from './icons/log-in-icon';
import { LogOutIcon } from './icons/log-out-icon';
import { MenuIcon } from './icons/menu-icon';
import { SearchIcon } from './icons/search-icon';
import { UserIcon } from './icons/user-icon';
import type { AnimatedIconProps } from './icons/types';

/*
 * Snapicon, border icons only: `filled` is never set. One size and one stroke for every
 * icon, the colour of its text. A trigger is passed only where the motion explains a
 * change; `manual` renders a still icon.
 */
const ICONS = {
  alert: AlertTriangleIcon,
  arrowRight: ArrowRightIcon,
  check: CheckIcon,
  chevronDown: ChevronDownIcon,
  circleCheck: CircleCheckIcon,
  clock: ClockIcon,
  close: CloseIcon,
  copy: CopyIcon,
  external: ExternalLinkIcon,
  info: InfoIcon,
  logIn: LogInIcon,
  logOut: LogOutIcon,
  menu: MenuIcon,
  search: SearchIcon,
  user: UserIcon,
} satisfies Record<string, ComponentType<AnimatedIconProps>>;

export type IconName = keyof typeof ICONS;

const ICON_SIZE = 18;
const ICON_STROKE = 1.5;

export function Icon({ name, ...rest }: Omit<AnimatedIconProps, 'size' | 'color' | 'strokeWidth' | 'filled'> & { name: IconName }) {
  const Component = ICONS[name];
  return <Component {...rest} size={ICON_SIZE} color="currentColor" strokeWidth={ICON_STROKE} />;
}
