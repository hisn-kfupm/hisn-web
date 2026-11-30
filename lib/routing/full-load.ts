/**
 * A full page load, not an in-app navigation. With Cache Components, Next keeps recent pages alive in
 * the tab, with their state and their HTML (hidden), and its router caches what it fetched; a full load
 * clears all of it. Signing out uses this so nothing of one person stays in the tab for the next (P-1;
 * Next docs: Preserving UI state, "State and authentication"). Its own module so tests can stand in
 * for it: jsdom can't load pages.
 */
export function fullLoad(href: string): void {
  window.location.assign(href)
}
