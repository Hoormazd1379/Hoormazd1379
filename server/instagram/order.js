// The order of the gallery: new posts first, newest at the top, then the posts listed in data/photo-order.json.
// The list holds the short codes of posts (instagram.com/p/CODE/). A post that is not in it counts as new,
// so nobody has to edit the list for a new post.

const codeOf = (link) => String(link ?? '').match(/\/(?:p|reel|tv)\/([\w-]+)/)?.[1] ?? null;

// `posts` come newest first. Posts without a place keep that order and go to the front.
export function arrange(posts, codes) {
  const places = new Map(codes.map((code, place) => [code, place]));
  const placeOf = (post) => places.get(codeOf(post.permalink)) ?? -1;
  return posts.map((post) => [placeOf(post), post]).sort(([a], [b]) => a - b).map(([, post]) => post);
}
