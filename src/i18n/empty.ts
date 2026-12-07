/*
 * What a section or a filter says when it has nothing to show, or could not load: one short plain line, in
 * English in every language (so it reads the same whichever language the app is in), with no icon and nothing
 * around it (components/ui, EmptyNote).
 */
export const EMPTY = {
  posts: 'No posts yet',
  reels: 'No reels yet',
  /** Searched words that match no post or reel. */
  results: 'No results',
  /** A status filter with nothing in it (no word searched), by kind and status. */
  status: {
    post: { active: 'No active posts', inactive: 'No inactive posts', scheduled: 'No scheduled posts' },
    reel: { active: 'No active reels', inactive: 'No inactive reels', scheduled: 'No scheduled reels' },
  },
  /** The live app: the page's posts could not be read from Facebook or Instagram. */
  postsFailed: 'Posts are unavailable',
  templates: 'No templates yet',
  stats: 'No statistics yet',
  statsFailed: 'Statistics are unavailable',
  purchases: 'No purchases yet',
  notifications: 'No notifications yet',
  /** The one way on from a list that could not load. */
  retry: 'Try again',
} as const
