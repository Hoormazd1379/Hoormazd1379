// Every expected failure has a short code. The text never holds an address, a token or a message from Meta:
// Meta's own messages can quote the token.
export class FeedError extends Error {
  constructor(code, detail = '', extra = {}) {
    super(detail ? `${code} (${detail})` : code);
    this.name = 'FeedError';
    this.code = code;
    Object.assign(this, extra);
  }
}

export const HELP = {
  'no-token': 'INSTAGRAM_ACCESS_TOKEN is not set, or it has characters that do not belong in a token.',
  'token-invalid': 'Meta no longer accepts the token. Create a new one.',
  permission: 'The token may not read this account. Check the permissions of the system user and that the Facebook Page is linked to the Instagram account.',
  'no-account': 'The token works but sees no Instagram account. Set INSTAGRAM_PAGE_ID to the number of the linked Facebook Page.',
  'several-accounts': 'The token sees more than one Instagram account. Set INSTAGRAM_PAGE_ID to the number of the right Facebook Page.',
  'account-unreachable': 'Meta says the account does not exist or the token may not see it. Check INSTAGRAM_PAGE_ID.',
  'rate-limit': 'Meta asked for a pause.',
  'empty-list': 'Instagram returned no usable posts, so nothing was changed.',
  'many-gone': 'More than half of the posts vanished at once. This needs a second check before they are removed.',
  'few-photos': 'Too few photos could be loaded to replace the ones on show.',
};

// These do not go away by trying again soon.
export const NEEDS_OWNER = new Set(['token-invalid', 'permission', 'no-account', 'several-accounts', 'account-unreachable']);
