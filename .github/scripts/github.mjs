// What both pictures need: a question to GitHub, and a safe way to replace the old pictures.
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const LOGIN = 'Hoormazd1379';

export async function ask(query) {
  if (!process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is missing');
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'content-type': 'application/json', 'user-agent': LOGIN },
    body: JSON.stringify({ query, variables: { login: LOGIN } }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const { data, errors } = await response.json();
  if (errors?.length) throw new Error(`GitHub answered: ${errors.map(error => error.message).join('; ')}`);
  return data?.user;
}

// Both themes are complete before either of them replaces an older picture.
export async function save(folder, name, draw) {
  const pictures = ['light', 'dark'].map(theme => [join(folder, `${name}-${theme}.svg`), draw(theme)]);
  await mkdir(folder, { recursive: true });
  for (const [file, svg] of pictures) await writeFile(`${file}.new`, svg);
  for (const [file] of pictures) await rename(`${file}.new`, file);
}
