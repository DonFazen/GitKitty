import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './tour.mjs';

const repository = { private: false, visibility: 'public', owner: { login: 'alice' }, name: 'example' };
const sha = 'a'.repeat(40);
const url = 'https://kitty-server.vercel.app/tour/alice/example';
const page = `<a href="https://github.com/alice/example/blob/${sha}/README.md">Readme</a>`;
const stream = (meta = {}) => 'event: progress\r\ndata: {}\r\n\r\nevent: result\r\ndata: ' +
  JSON.stringify({ meta: { sha, ...meta }, tour: { steps: [{}] } }) + '\r\n\r\n';

test('requests only owner and name, then checks the published source revision', async () => {
  const calls = [];
  const result = await run(repository, 'true', async (endpoint, options) => {
    calls.push(endpoint);
    if (options.method === 'POST') {
      assert.deepEqual(JSON.parse(options.body), { owner: 'alice', repo: 'example' });
      assert.deepEqual(options.headers, { 'Content-Type': 'application/json' });
      return new Response(stream({ sha: 'b'.repeat(40), basedOn: sha, cached: true }));
    }
    return new Response(page);
  });
  assert.deepEqual(calls, ['https://kitty-server.vercel.app/tour', url]);
  assert.equal(result.url, url);
  assert.equal(result.sha, sha);
  assert.ok(result.badge.endsWith(`](${url})`));
});

test('refuses private, internal, missing or malformed repository data before sending anything', async () => {
  for (const input of [undefined, { private: false }, { ...repository, private: true },
    { ...repository, visibility: 'internal' }, { ...repository, name: 'repo\nextra=value' }]) {
    await assert.rejects(run(input, 'true', () => assert.fail('unexpected request')), /repository/);
  }
  await assert.rejects(run(repository, 'yes', () => assert.fail()), /generate-tour/);
});

test('never advertises an incomplete tour or a stale public page', async () => {
  for (const [body, pattern] of [
    ['event: error\ndata: {"code":"busy"}', /could not generate/],
    ['event: ping\ndata: {}', /closed/],
    ['event: result\ndata: {', /Invalid/],
    [stream({ modelFailed: true }), /incomplete/],
    [stream({ described: 0 }), /incomplete/],
    [stream({ sha: 'b'.repeat(40) }), /expected tour/],
  ]) {
    await assert.rejects(run(repository, 'true', async (_, opts) =>
      new Response(opts.method ? body : page)), pattern);
  }
  for (const [status, pattern] of [[404, /No published/], [429, /rate limit/], [503, /503/]]) {
    await assert.rejects(run(repository, 'false', async () => new Response('', { status })), pattern);
  }
});

test('lookup rejects branch links, other repositories and mixed revisions', async () => {
  for (const html of [page.replace(sha, 'main'), page.replace('alice', 'bob'),
    page + page.replace(sha, 'b'.repeat(40))]) {
    await assert.rejects(run(repository, 'false', async () => new Response(html)), /expected tour/);
  }
});

/** Runs the real entry point. `mock` is the source of the fetch replacement. */
function runAction({ mock, generate = 'true', event = { repository } }) {
  const dir = mkdtempSync(join(tmpdir(), 'gitkitty-'));
  try {
    const files = Object.fromEntries(['event', 'output', 'summary'].map(name => [name, join(dir, name)]));
    writeFileSync(files.event, typeof event === 'string' ? event : JSON.stringify(event));
    writeFileSync(files.output, '');
    writeFileSync(files.summary, '');
    const child = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(`globalThis.fetch = ${mock};`),
      fileURLToPath(new URL('./index.mjs', import.meta.url))], {
      encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_PATH: files.event, GITHUB_OUTPUT: files.output,
        GITHUB_STEP_SUMMARY: files.summary, 'INPUT_GENERATE-TOUR': generate },
    });
    return { status: child.status, stderr: child.stderr,
      output: readFileSync(files.output, 'utf8'), summary: readFileSync(files.summary, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('runner entry point writes the published revision and a copyable summary in lookup mode', () => {
  const { status, stderr, output, summary } = runAction({ generate: 'false', mock: `async (url, options) => {
    if (url !== '${url}' || options.method) throw Error('unexpected request');
    return new Response('${page}');
  }` });
  assert.equal(status, 0, stderr);
  const lines = output.trim().split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'tour-url=' + url);
  assert.ok(lines[1].startsWith('badge=[!['));
  assert.equal(lines[2], 'tour-sha=' + sha);
  assert.ok(summary.includes(lines[1].slice(6)));
  assert.ok(summary.includes('https://github.com/alice/example/tree/' + sha));
  assert.doesNotMatch(summary, /Next step/);
});

const secret = 'ghp_secret';
const reply = (body, status = 200) => `async () => new Response(${JSON.stringify(body)}, { status: ${status} })`;
const errorEvent = code => reply(`event: progress\ndata: {}\n\nevent: error\ndata: ${JSON.stringify({ code, message: secret })}\n\n`);
/** The tour is generated, then its public page answers with `status`. */
const generated = (status, body = secret) => `async (url, options) => options.method
  ? new Response(${JSON.stringify(stream())}) : new Response(${JSON.stringify(body)}, { status: ${status} })`;
const unexpected = `async () => { throw Error('unexpected request'); }`;

for (const [name, input, reason, nextStep] of [
  ['a rate limit', { mock: reply(secret, 429) }, 'GitKitty rate limit reached.', 'Wait a few minutes'],
  ['a rate limit while generating', { mock: errorEvent('rate_limited') }, 'GitKitty rate limit reached.', 'Wait a few minutes'],
  ['a GitHub rate limit', { mock: errorEvent('github_rate_limited') }, 'GitKitty reached the GitHub API rate limit.', 'Wait an hour'],
  ['a request timeout', { mock: `async () => { throw new DOMException('${secret}', 'TimeoutError'); }` }, 'GitKitty timed out.', 'Re-run the job.'],
  ['a gateway timeout', { mock: reply(secret, 504) }, 'GitKitty timed out.', 'Re-run the job.'],
  ['a timeout while generating', { mock: errorEvent('timeout') }, 'GitKitty timed out.', 'Re-run the job.'],
  ['a missing page', { generate: 'false', mock: reply(secret, 404) }, 'No published tour found.', "Set `generate-tour` to `'true'`"],
  ['a missing page after generating', { mock: generated(404) }, 'No published tour found.', 'Re-run the job in a few minutes.'],
  ['a failing page', { mock: generated(503) }, 'GitKitty returned HTTP 503.', 'Re-run the job in a few minutes.'],
  ['a page without the tour', { mock: generated(200) }, 'The public page does not contain the expected tour.', 'Re-run the job in a few minutes.'],
  ['a private repository', { mock: unexpected, event: { repository: { ...repository, private: true, visibility: 'private', name: secret } } },
    'GitKitty requires a public repository in the workflow event.', 'Check that the repository is public.'],
  ['an internal repository', { mock: unexpected, event: { repository: { ...repository, visibility: 'internal', name: secret } } },
    'GitKitty requires a public repository in the workflow event.', 'Check that the repository is public.'],
  ['a repository GitHub hides', { mock: errorEvent('github_not_found') }, 'GitKitty could not find the repository on GitHub.', 'Check that the repository is public.'],
  ['another server error', { mock: errorEvent('upstream_error') }, 'GitKitty could not generate the tour.', 'Re-run the job later.'],
  ['an unreadable error event', { mock: reply(`event: error\ndata: ${secret}\n\n`) }, 'GitKitty could not generate the tour.', 'Re-run the job later.'],
  ['a wrong input', { mock: unexpected, generate: secret }, 'generate-tour must be true or false.', 'Set `generate-tour`'],
  ['an unknown error', { mock: `async () => { throw new TypeError('${secret}'); }` }, 'The Action stopped before the tour was ready.', 'Check the log'],
  ['an unreadable event file', { mock: unexpected, event: secret }, 'The Action stopped before the tour was ready.', 'Check the log'],
]) {
  test(`runner summary explains ${name} without a badge or response text`, () => {
    const { status, stderr, output, summary } = runAction(input);
    assert.equal(status, 1, stderr);
    assert.equal(output, '');
    assert.ok(summary.startsWith(`### GitKitty could not provide a tour\n\n${reason}\n\n**Next step:** ${nextStep}`), summary);
    assert.equal(summary.split('**Next step:**').length, 2);
    assert.doesNotMatch(summary, /ghp_secret|alice|img\.shields\.io/);
  });
}
