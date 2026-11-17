import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { callTools, say, scripted } from '../../../_shared/scripted.ts';
import { createToolAgent, weatherTools } from '../../tools/tool-loop/tool-loop.ts';
import { main } from './app.ts';

// A local stand-in for the OTLP endpoint: it notes which paths got a request.
const received: string[] = [];
const endpoint = createServer((request, response) => {
  received.push(`${request.method} ${request.url}`);
  request.resume();
  request.on('end', () => response.writeHead(200, { 'content-type': 'application/json' }).end('{}'));
});

beforeAll(async () => {
  await new Promise<void>((resolve) => endpoint.listen(0, '127.0.0.1', resolve));
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT = `http://127.0.0.1:${(endpoint.address() as AddressInfo).port}`;
});

afterAll(async () => {
  delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  await new Promise((resolve) => endpoint.close(resolve));
});

test('the app sends its spans and metrics to the endpoint before it ends', async () => {
  const model = scripted([callTools([{ name: 'get_weather', input: { city: 'Hanoi' } }]), say('Yes, it is raining.')]);
  const agent = createToolAgent(model, weatherTools);

  const outcome = await main(agent, { messages: [{ role: 'user' as const, content: 'Is it raining in Hanoi?' }] });

  expect(outcome.signal).toBe('answer');
  expect(received).toContain('POST /v1/traces');
  expect(received).toContain('POST /v1/metrics');
});
