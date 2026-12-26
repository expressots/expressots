import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { promisify } from 'node:util';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RecordedExchange } from '../types';
import { toCurl, toFetch, toOpenApi } from './format-request';
import { buildSnapshot, snapshotToMarkdown } from './snapshot';

const exchange = (url: string) =>
  ({
    id: 'a',
    request: { method: 'GET', path: '/r', url, headers: { host: 'app.test' } },
    response: { statusCode: 200 },
  }) as unknown as RecordedExchange;

describe('toCurl', () => {
  it('keeps a blanked parameter visible, and curl from reading its brackets', () => {
    expect(toCurl(exchange('/r?token=[REDACTED]&page=2'))).toBe(
      "curl \\\n  --globoff \\\n  -X \\\n  GET \\\n  'http://app.test/r?token=[REDACTED]&page=2'",
    );
    expect(toCurl(exchange('/r?page=2'))).not.toContain('--globoff');
  });
});

// The copies are run against a server, and it compares what it parsed with
// what was recorded.
describe('a copied request', () => {
  const FORM = 'application/x-www-form-urlencoded';
  const JSON_TYPE = 'application/json';
  let seen: { type?: string; body?: unknown }[] = [];
  let last: express.Request | undefined;
  let origin = '';
  const app = express();
  app.use(
    express.json({ strict: false }),
    express.urlencoded({ extended: true }),
    express.text({ type: 'text/*' }),
    (request, response) => {
      last = request;
      seen.push({ type: request.headers['content-type'], body: request.body as unknown });
      response.end();
    },
  );
  const server = createServer(app);
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    origin = `localhost:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  const recorded = (type: string | undefined, body: unknown, method = 'POST') =>
    ({
      id: 'a',
      request: {
        method,
        path: '/r',
        url: '/r?ids[]=1',
        headers: { host: origin, ...(type && { 'content-type': type }) },
        body,
      },
      response: { statusCode: 200 },
    }) as unknown as RecordedExchange;

  const runFetch = (code: string) =>
    (new Function(`return (async () => { ${code}\n })()`) as () => Promise<void>)();
  const runCurl = (code: string) => promisify(execFile)('sh', ['-c', code]);
  // A copy is for a POSIX shell.
  const curl = process.platform === 'win32' ? it.skip : it;

  const bodies: [string, unknown][] = [
    [FORM, { a: ['1', '2'], user: { name: "O'Neil & co", tags: ['x'] }, password: '[REDACTED]' }],
    ['text/plain', 'a "text"\nof two lines'],
    [JSON_TYPE, { a: [1, { b: null }] }],
    [JSON_TYPE, 0],
    [JSON_TYPE, false],
    [JSON_TYPE, ''],
    [JSON_TYPE, null],
  ];

  it.each(bodies)('as fetch() is parsed as it was recorded: %s %j', async (type, body) => {
    seen = [];
    await runFetch(toFetch(recorded(type, body)));
    expect(seen).toEqual([{ type, body }]);
  });

  // JavaScript that is pasted into a page, or read by an engine before ES2019.
  const breaking = '</script><script>throw 1</script><!--\u2028\u2029\\u003C`${1}"\'';

  it('as fetch() has nothing that ends a script or a string, and is parsed as recorded', async () => {
    const request = recorded('text/plain', breaking);
    Object.assign(request.request, { url: `/r?q=${breaking}` });
    Object.assign(request.request.headers!, { 'x-note': '</script>' });
    const code = toFetch(request);
    expect(code).not.toMatch(/[<\u2028\u2029]/);
    seen = [];
    await runFetch(code);
    expect(seen).toEqual([{ type: 'text/plain', body: breaking }]);
    expect(last?.headers['x-note']).toBe('</script>');
    expect(last?.query).toEqual({ q: breaking });
  });

  it.each(['\n', '\r', '\u2028', '\u2029'])(
    'keeps the recorded type inside its comment: %j',
    (end) => {
      const upload = recorded(`multipart/x${end}stop()`, { a: '1' });
      expect(toFetch(upload).split(/[\n\r\u2028\u2029]/)[1]).toBe('// This call has no body.');
      expect(toCurl(upload).split(/[\n\r]/)[1]).toBe('# This command has no body.');
    },
  );

  curl.each(bodies)('as cURL is parsed as it was recorded: %s %j', async (type, body) => {
    seen = [];
    await runCurl(toCurl(recorded(type, body)));
    expect(seen).toEqual([{ type, body }]);
  });

  curl('as cURL has a body with GET, and no type that was not recorded', async () => {
    seen = [];
    await runCurl(toCurl(recorded(JSON_TYPE, { q: 1 }, 'GET')));
    await runCurl(toCurl(recorded(undefined, 'text')));
    expect(seen).toEqual([{ type: JSON_TYPE, body: { q: 1 } }, {}]);
  });

  it('as fetch() says when it leaves the body of a GET out', async () => {
    const code = toFetch(recorded(JSON_TYPE, { q: 1 }, 'GET'));
    expect(code).toMatch(/^\/\/ fetch\(\) cannot send the body recorded with this GET\./);
    seen = [];
    await runFetch(code);
    expect(seen).toHaveLength(1);
  });

  it('says why it has no files', () => {
    const upload = recorded('multipart/form-data; boundary=x', { a: '1' });
    for (const [code, comment] of [
      [toCurl(upload), '# '],
      [toFetch(upload), '// '],
    ]) {
      const lines = code.split('\n');
      expect(lines[0]).toContain(`${comment}The files of a multipart/form-data request`);
      expect(lines[1]).toMatch(/^(#|\/\/) This (command|call) has no body\.$/);
      expect(code).not.toMatch(/boundary|--data-raw|"body"/);
    }
  });

  it('is written by the same rules as a replay', () => {
    const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(source('./resend.ts')).toBe(
      source('../../../studio-agent/src/recording/resend.ts'),
    );
  });
});

describe('buildSnapshot', () => {
  it('leaves the query of the agent address out', () => {
    const snapshot = buildSnapshot({
      exchange: exchange('/r'),
      logs: [],
      resolvedBindings: [],
      agentUrl: 'ws://localhost:3334?token=abc',
    });
    expect(snapshot.agentUrl).toBe('ws://localhost:3334');
  });
});

describe('an exchange whose bodies were not recorded', () => {
  const recorded = exchange('/upload');
  Object.assign(recorded.request, {
    method: 'POST',
    headers: { host: 'app.test', 'content-type': 'image/png' },
    bodyLeftOut: 'type',
  });
  Object.assign(recorded.response, { bodyLeftOut: 'stream' });
  const reason = 'The body was not recorded: only JSON, text and URL-encoded forms are.';

  it('is copied with the reason', () => {
    expect(toCurl(recorded)).toContain(`# ${reason}`);
    expect(toFetch(recorded)).toContain(`// ${reason}`);
  });

  it('has the reason in its snapshot, where the body would be', () => {
    const text = snapshotToMarkdown(
      buildSnapshot({ exchange: recorded, logs: [], resolvedBindings: [], agentUrl: 'http://x' }),
    );
    expect(text).toContain(`content-type: image/png\n\n(${reason})\n`);
    expect(text).toContain(
      '## Response\nThe body was not recorded: it was sent as a stream.\n',
    );
  });
});

describe('toOpenApi', () => {
  const types = (request: Record<string, string>, response: Record<string, string>) => {
    const recorded = exchange('/r');
    Object.assign(recorded.request, { method: 'POST', headers: request, body: { a: '1' } });
    Object.assign(recorded.response, { headers: response, body: { title: 'No' } });
    const { post } = JSON.parse(toOpenApi(recorded)).paths['/r'];
    return [post.requestBody.content, post.responses['200'].content].map((content) =>
      Object.keys(content),
    );
  };

  it('names the recorded types of the request and the response', () => {
    expect(
      types(
        { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
        { 'content-type': 'application/problem+json' },
      ),
    ).toEqual([['application/x-www-form-urlencoded'], ['application/problem+json']]);
  });

  it('names JSON where no type was recorded', () => {
    expect(types({}, {})).toEqual([['application/json'], ['application/json']]);
  });
});
