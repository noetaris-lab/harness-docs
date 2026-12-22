import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test, vi } from 'vitest';
import { captureOutput } from '../../../_shared/capture.ts';
import { say, scripted } from '../../../_shared/scripted.ts';

const model = scripted([say('We open at nine.')]);
vi.mock('./pick-model.ts', () => ({ pickModel: async () => model }));

// The program saves sessions in ./sessions. For the test, the same store class writes to a temporary folder.
const dir = vi.hoisted(() => ({ path: '' }));
vi.mock('@noetaris/harness-store', async (original) => {
  const real = await original<typeof import('@noetaris/harness-store')>();
  return {
    ...real,
    LocalFileSessionStore: class extends real.LocalFileSessionStore {
      constructor() {
        super({ dir: dir.path });
      }
    },
  };
});

afterAll(() => rmSync(dir.path, { recursive: true, force: true }));

test('the program starts the service with the picked model, and it answers a request', async () => {
  dir.path = mkdtempSync(join(tmpdir(), 'serving-over-http-'));
  // Port 0: the system picks a free port.
  vi.stubEnv('PORT', '0');
  const before = process.listeners('SIGTERM');

  let server: typeof import('./main.ts').server | undefined;
  const output = await captureOutput(async () => {
    ({ server } = await import('./main.ts'));
  });
  try {
    expect(output).toBe('listening on http://localhost:0\n');
    if (!server!.listening) await new Promise<void>((done) => server!.once('listening', done));
    const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;

    const answer = await fetch(`${base}/sessions/s1/messages`, { method: 'POST', body: JSON.stringify({ text: 'When do you open?' }) });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ status: 'answered', answer: 'We open at nine.' });

    const status = await fetch(`${base}/sessions/s1`);
    expect(await status.json()).toEqual({ phase: 'completed', signal: 'answered' });
  } finally {
    for (const listener of process.listeners('SIGTERM')) if (!before.includes(listener)) process.removeListener('SIGTERM', listener);
    server!.closeAllConnections();
    await new Promise<void>((done) => server!.close(() => done()));
    vi.unstubAllEnvs();
  }
  expect(server!.listening).toBe(false);
});
