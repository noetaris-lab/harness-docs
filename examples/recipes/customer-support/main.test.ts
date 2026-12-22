import { expect, test, vi } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { callTools, say, scripted } from '../../_shared/scripted.ts';

// The model's side: look the order up, ask for the refund, then tell the customer.
const model = scripted([
  callTools([{ name: 'find_order', input: { orderId: 'A-17' }, id: 'find-A-17' }]),
  callTools([{ name: 'refund_order', input: { orderId: 'A-17', reason: 'arrived broken' }, id: 'refund-A-17' }]),
  say('Your refund for the teapot is on its way.'),
]);

vi.mock('../../_shared/pick-model.ts', () => ({ pickModel: async () => model }));

test('the entry point runs one refund from the message to the answer', async () => {
  const output = await captureOutput(() => import('./main.ts'));

  expect(output.split('\n')).toEqual([
    'customer  My teapot (order A-17) arrived broken. I want my money back.',
    'desk      {"status":"waiting-for-staff"}',
    'staff     approve {"kind":"refund","orderId":"A-17","reason":"arrived broken"}',
    'desk      {"status":"answered","text":"Your refund for the teapot is on its way."}',
    'shop      refunded: A-17',
    '',
  ]);
  saveOutput(import.meta.url, 'main', output);
});
