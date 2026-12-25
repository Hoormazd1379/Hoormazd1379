// The only file that knows Meta's API.
import { FeedError } from './errors.js';
import { get } from './http.js';

const API = 'https://graph.facebook.com';
const VERSION = 'v27.0';
const CORE = 'id,media_type,media_url,thumbnail_url';
const FULL = { fields: `${CORE},permalink,timestamp,alt_text,caption,children{${CORE},alt_text}`, limit: '50' };
const SIMPLE = { fields: `${CORE},permalink,timestamp,children{${CORE}}`, limit: '25' }; // used if Meta refuses the full question
const MAX_PAGES = 60;
const MAX_ANSWER_BYTES = 5 * 1024 * 1024;

export function createApi({ token, pageId, base = API }) {
  let account;

  async function call(path, params, signal) {
    const url = new URL(`${base}/${VERSION}/${path}`);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    // The token travels in a header, so it is never part of an address.
    const answer = await get(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, maxBytes: MAX_ANSWER_BYTES, signal });
    let data = null;
    try {
      data = JSON.parse(answer.body.toString('utf8'));
    } catch {
      // Not JSON means not usable: handled below.
    }
    if (answer.status !== 200 || !data || data.error) throw readError(answer, data?.error);
    return data;
  }

  async function findAccount(signal) {
    if (account) return account;
    const linked = { fields: 'instagram_business_account' };
    let ids;
    if (pageId) {
      ids = [(await call(pageId, linked, signal)).instagram_business_account?.id];
    } else {
      ids = await listIds('me/assigned_instagram_accounts', { fields: 'id' }, (item) => item?.id, signal);
      // This list can be empty although the token works: then look through the Facebook Pages.
      if (!ids.length) ids = await listIds('me/accounts', linked, (page) => page?.instagram_business_account?.id, signal);
    }
    ids = [...new Set(ids.map(String))].filter((id) => /^\d+$/.test(id));
    if (!ids.length) throw new FeedError('no-account');
    if (ids.length > 1) throw new FeedError('several-accounts');
    [account] = ids;
    return account;
  }

  // A kind of token that does not know this list counts as an empty list.
  async function listIds(path, params, read, signal) {
    try {
      const { data } = await call(path, params, signal);
      return Array.isArray(data) ? data.map(read).filter(Boolean) : [];
    } catch (error) {
      if (['permission', 'account-unreachable'].includes(error.code) || error.apiCode === 100) return [];
      throw error;
    }
  }

  // Newest first. Either returns a complete list, up to `max` posts, or throws.
  async function listPosts(max, signal) {
    try {
      return await readAllPages(FULL, max, signal);
    } catch (error) {
      // 100: a field is not accepted. 1: "ask for less at once".
      if (error.code !== 'api-error' || ![1, 100].includes(error.apiCode)) throw error;
      return readAllPages(SIMPLE, max, signal);
    }
  }

  async function readAllPages(query, max, signal) {
    const id = await findAccount(signal);
    const posts = new Map();
    const seen = new Set();
    let position = {};
    for (let page = 0; page < MAX_PAGES; page++) {
      const answer = await call(`${id}/media`, { ...query, ...position }, signal);
      if (!Array.isArray(answer.data)) throw new FeedError('incomplete', 'no list');
      for (const post of answer.data) if (/^\d+$/.test(String(post?.id))) posts.set(String(post.id), post);
      // A page may be short or even empty. Only a missing "next" means the end.
      const next = answer.paging?.next;
      if (!next || posts.size >= max) return [...posts.values()].slice(0, max);
      // "next" is an address that holds the token, so only the position is taken from it.
      const from = URL.parse(String(next))?.searchParams;
      position = Object.fromEntries(['after', 'until', '__paging_token'].map((name) => [name, from?.get(name)]).filter(([, value]) => value));
      if (!Object.keys(position).length && answer.paging.cursors?.after) position = { after: answer.paging.cursors.after };
      const key = JSON.stringify(position);
      if (key === '{}' || seen.has(key)) throw new FeedError('incomplete', 'paging stopped');
      seen.add(key);
    }
    throw new FeedError('incomplete', 'too many pages');
  }

  const getPost = (id, signal) => call(id, { fields: SIMPLE.fields }, signal);

  return { listPosts, getPost };
}

function readError({ status, headers }, error) {
  const code = Number(error?.code) || 0;
  const subcode = Number(error?.error_subcode) || 0;
  const detail = `HTTP ${status}, code ${code}${subcode ? `/${subcode}` : ''}`;
  if (status === 429 || [4, 17, 32, 613, 80002].includes(code)) return new FeedError('rate-limit', detail, { waitMinutes: readWait(headers) });
  if (code === 190 || code === 102) return new FeedError('token-invalid', detail);
  if (code === 10 || (code >= 200 && code <= 299)) return new FeedError('permission', detail);
  if (code === 100 && subcode === 33) return new FeedError('account-unreachable', detail);
  return new FeedError('api-error', detail, { apiCode: code });
}

// Meta may say how many minutes to wait.
function readWait(headers) {
  try {
    const usage = JSON.parse(headers.get('x-business-use-case-usage') ?? '{}');
    return Math.max(0, ...Object.values(usage).flat().map((entry) => Number(entry?.estimated_time_to_regain_access) || 0));
  } catch {
    return 0;
  }
}
