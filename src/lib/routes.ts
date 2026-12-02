import type { BoardViewKind } from "@/domain";

export const routes = {
  root: () => "/",
  /** `next` brings someone back where they were once they are signed in. */
  login: (next?: string) => `/login${next ? `?next=${encodeURIComponent(next)}` : ""}`,
  /** The onboarding page an invited person opens; needs no session. */
  join: (token: string) => `/join/${encodeURIComponent(token)}`,
  /** The workspace's join link, handed round the team: each person adds themselves. Needs no session. */
  selfJoin: (key: string) => `/invite/${encodeURIComponent(key)}`,
  /** A board someone shared by link. Read-only, needs no session, just the token. */
  share: (token: string) => `/share/${encodeURIComponent(token)}`,
  /** One task someone shared by link. */
  itemShare: (token: string) => `/share/item/${encodeURIComponent(token)}`,
  /** The public booking form stakeholders open; needs no session, just the workspace's key. */
  publicBooking: (slug: string, key: string) => `/book/${encodeURIComponent(slug)}/${encodeURIComponent(key)}`,
  /** The same booking page for somebody signed in: no key, the session answers for them. */
  bookForm: (slug: string) => `/book/${encodeURIComponent(slug)}`,
  /**
   * A department's own portal: its requests, and the form to add another.
   *
   * The token is the whole of the authorisation, so it is the whole of the
   * address too. `task` deep-links one request; `book` opens the form. Both are
   * ordinary routes, so Back and refresh behave.
   */
  portal: (token: string, options: { task?: string | null } = {}) => {
    const query = options.task ? `?task=${encodeURIComponent(options.task)}` : "";
    return `/portal/${encodeURIComponent(token)}${query}`;
  },
  portalBooking: (token: string) => `/portal/${encodeURIComponent(token)}/book`,
  /**
   * The workspace's portal at its short address: just the workspace, no key.
   * The old token addresses (`portal`, `portalBooking`) redirect here.
   */
  workspacePortal: (slug: string, options: { task?: string | null } = {}) => {
    const query = options.task ? `?task=${encodeURIComponent(options.task)}` : "";
    return `/${encodeURIComponent(slug)}/portal${query}`;
  },
  /** The one booking form people outside the app use, at its short address. */
  workspaceBooking: (slug: string, options: { for?: string | null } = {}) => {
    const query = options.for ? `?for=${encodeURIComponent(options.for)}` : "";
    return `/${encodeURIComponent(slug)}/booking${query}`;
  },
  workspace: (slug: string) => `/workspace/${slug}`,
  myWork: (slug: string) => `/workspace/${slug}/my-work`,
  /**
   * Two screens the phone's bottom bar needs and the sidebar does not: the
   * workspace's directory, and everything reached rarely. Ordinary routes, so
   * they deep-link, refresh and go Back like the rest.
   */
  browse: (slug: string) => `/workspace/${slug}/browse`,
  more: (slug: string) => `/workspace/${slug}/more`,
  inbox: (slug: string) => `/workspace/${slug}/inbox`,
  /** The workspace dashboard: what every team delivers, live. */
  dashboard: (slug: string) => `/workspace/${slug}/dashboard`,
  /** The workspace Calendar: dated tasks, leave, holidays and key dates. */
  calendar: (slug: string) => `/workspace/${slug}/calendar`,
  /** Every rule on every board the reader can see, and what they have been doing. */
  automations: (slug: string) => `/workspace/${slug}/automations`,
  /** The portal's All work view: every task on every team board, for admins and allocators. */
  portalAllWork: (slug: string) => `/${encodeURIComponent(slug)}/portal?scope=all`,
  /** The dashboard someone shared by link. Read-only, needs no session, just the token. */
  dashboardShare: (token: string) => `/dashboard/${encodeURIComponent(token)}`,
  /** Booking from inside the app, for members. */
  book: (slug: string) => `/workspace/${slug}/book`,
  /** The booking form's editor, opened from the Booking form card on the page above. */
  bookFormEditor: (slug: string) => `/workspace/${slug}/book/form`,
  members: (slug: string) => `/workspace/${slug}/members`,
  person: (slug: string, userId: string) => `/workspace/${slug}/people/${userId}`,
  messages: (slug: string, withUserId?: string | null) => `/workspace/${slug}/messages${withUserId ? `?to=${withUserId}` : ""}`,
  settings: (slug: string, section?: string) => `/workspace/${slug}/settings${section ? `?section=${section}` : ""}`,
  team: (slug: string, teamId: string) => `/workspace/${slug}/teams/${teamId}`,
  trackers: (slug: string) => `/workspace/${slug}/spreadsheets`,
  docs: (slug: string) => `/workspace/${slug}/docs`,
  doc: (slug: string, docId: string) => `/workspace/${slug}/docs/${docId}`,
  tracker: (slug: string, trackerId: string, sheetId?: string | null) => `/workspace/${slug}/spreadsheets/${trackerId}${sheetId ? `?sheet=${sheetId}` : ""}`,
  /**
   * A board's archive: everything taken off it, a page at a time.
   *
   * Its own route rather than a view of the board, because it is not one - it
   * reads a page at a time, has no groups and nothing to edit, and it should
   * survive a refresh and go Back like any other screen.
   */
  boardArchive: (slug: string, boardSlug: string, options?: { itemId?: string | null }) => {
    const query = options?.itemId ? `?item=${encodeURIComponent(options.itemId)}` : "";
    return `/workspace/${slug}/boards/${boardSlug}/archive${query}`;
  },
  /**
   * A board, or one of its tasks. `tab` opens the task on one of its tabs
   * (assets, updates, activity) and `field` on one of its columns, brought
   * into view; both are read once and taken off the address.
   */
  board: (slug: string, boardSlug: string, options?: { view?: BoardViewKind; itemId?: string | null; tab?: "assets" | "updates" | "activity" | null; field?: string | null }) => {
    const params = new URLSearchParams();
    if (options?.view && options.view !== "table") params.set("view", options.view);
    if (options?.itemId) params.set("item", options.itemId);
    if (options?.itemId && options.tab) params.set("tab", options.tab);
    if (options?.itemId && options.field) params.set("field", options.field);
    const query = params.toString();
    return `/workspace/${slug}/boards/${boardSlug}${query ? `?${query}` : ""}`;
  },
};
