import { afterEach, describe, expect, it, vi } from 'vitest';
import { withAgentPort } from '../../src/page';
// The first load reads zustand and React from the disk, which took a slow
// Windows machine longer than a test may take. Here it is in no test's time,
// and each page below runs only the settings' own module again.
import '../stores/settings-store';
import { agentUrlFor, servedAgentPort } from './agent-url';

/** A page whose tag for the port has this content. */
const pageWith = (content: string | null) =>
  ({
    querySelector: (selector: string) =>
      selector === 'meta[name="expressots-agent-port"]' && content !== null
        ? { getAttribute: () => content }
        : null,
  }) as unknown as Document;

describe('the port in the page', () => {
  it('is read as the server writes it', () => {
    const html = withAgentPort('<head></head>', 4455);
    const [, name, content] =
      /<meta name="([\w-]+)" content="([^"]*)" \/>\s*<\/head>/.exec(html)!;
    expect(name).toBe('expressots-agent-port');
    expect(servedAgentPort(pageWith(content))).toBe(4455);
  });

  it.each([null, '', '0', '65536', '4455x', '-1', '1e3', '4455@evil.example'])(
    'is 3334 when the page says %j',
    (content) => {
      expect(servedAgentPort(pageWith(content))).toBe(3334);
    },
  );
});

describe('agentUrlFor', () => {
  it.each([
    ['ws://localhost:3334', 'ws://localhost:4455'],
    ['ws://localhost:3334?token=a:1', 'ws://localhost:4455?token=a:1'],
    ['http://127.0.0.1:3334/?token=x', 'http://127.0.0.1:4455/?token=x'],
    ['ws://[::1]:3334', 'ws://[::1]:4455'],
    ['localhost:3334', 'localhost:4455'],
    ['ws://LOCALHOST', 'ws://LOCALHOST:4455'],
    // Not this machine, or not the agent itself.
    ['ws://studio.example:3334', 'ws://studio.example:3334'],
    ['ws://localhost.example:3334', 'ws://localhost.example:3334'],
    ['ws://127.0.0.1.example:3334', 'ws://127.0.0.1.example:3334'],
    ['wss://localhost:8443', 'wss://localhost:8443'],
  ])('takes %s to %s when the port has changed', (stored, expected) => {
    expect(agentUrlFor(stored, 3334, 4455)).toBe(expected);
  });

  it('leaves a URL alone while the port is the same', () => {
    const stored = 'ws://localhost:5000?token=x';
    expect(agentUrlFor(stored, 4455, 4455)).toBe(stored);
  });
});

describe('the settings', () => {
  const KEY = 'expressots.studio.settings.v1';
  const stored = new Map<string, string>();

  /** The settings of a page that is served with this port. */
  const open = async (port: number) => {
    vi.resetModules();
    const localStorage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    };
    vi.stubGlobal('window', { localStorage });
    vi.stubGlobal('document', pageWith(String(port)));
    return (await import('../stores/settings-store')).useSettings;
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    stored.clear();
  });

  it('follow the port of each start, also after a setting was stored', async () => {
    const first = await open(4455);
    expect(first.getState().agentUrl).toBe('ws://localhost:4455');
    first.getState().update({ maxExchanges: 50 });

    const second = await open(3334);
    expect(second.getState()).toMatchObject({
      agentUrl: 'ws://localhost:3334',
      maxExchanges: 50,
    });
    expect(second.getState()).not.toHaveProperty('servedAgentPort');
  });

  it('keep a token, and a URL that was typed in for the same port', async () => {
    // As an earlier version stored them.
    const agentUrl = 'ws://localhost:3335?token=s3cret';
    stored.set(KEY, JSON.stringify({ agentUrl }));

    expect((await open(3334)).getState().agentUrl).toBe(agentUrl);
    expect((await open(4455)).getState().agentUrl).toBe(
      'ws://localhost:4455?token=s3cret',
    );
  });

  it('go back to the port of the page when they are reset', async () => {
    const settings = await open(4455);
    settings.getState().update({ agentUrl: 'ws://studio.example' });
    settings.getState().reset();
    expect(settings.getState().agentUrl).toBe('ws://localhost:4455');
  });
});
