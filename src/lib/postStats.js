// The latest post's views, hearts and comments, on the Span progress widget (src/widget/SpanProgress.js). The widgets ask the
// site's servers for them when they refresh themselves (lib/widgetRefresh.js); until then, and from the app, the last ones stay.
import { fetchCommentCounts, fetchHearts } from "./liveData.js";

/**
 * @param {string} slug The post's.
 * @returns {Promise<{ slug: string, views: number, hearts: number, comments: number }>}
 * @throws When a server can't be reached or answers with an error.
 */
export async function statsFor(slug) {
  const [{ hearts, views }, comments] = await Promise.all([fetchHearts([slug]), fetchCommentCounts([slug])]);
  return { slug, views: views[slug], hearts: hearts[slug], comments: comments.get(slug) ?? 0 };
}

/** What the companions show (lib/glance.js) with these counts, if they're its post's. */
export const withStats = (glance, stats) => (stats && stats.slug === glance.post ? { ...glance, stats } : glance);
