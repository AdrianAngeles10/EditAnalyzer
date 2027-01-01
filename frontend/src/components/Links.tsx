import { Link as RouterLink, NavLink as RouterNavLink, type LinkProps, type NavLinkProps } from 'react-router';

/** The links of the router, but moving from page to page instead of jumping. */
export const Link = (props: LinkProps) => <RouterLink viewTransition {...props} />;
export const NavLink = (props: NavLinkProps) => <RouterNavLink viewTransition {...props} />;
