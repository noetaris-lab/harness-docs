import { expect, test } from 'vitest';
import { captureOutput, saveOutput } from '../../_shared/capture.ts';
import { main as conflicts } from './conflicts.ts';
import { main as trip, ran } from './trip.ts';

test('branches run at the same time, and only the paused branch runs again', async () => {
  const output = await captureOutput(trip);

  expect(output).toContain('first run: signal $interrupt, both branches took about 60 ms together');
  expect(output).toContain('open question: "How many stars?" at search/hotels/findHotel');
  expect(output).toContain('plan "flight to Lisbon + 4-star hotel in Lisbon"');
  expect(ran).toEqual({ flights: 1, hotels: 2 });
  saveOutput(import.meta.url, 'trip', output);
});

test('two branches that write one field need a reducer', async () => {
  const output = await captureOutput(conflicts);

  expect(output).toContain('without a reducer: MissingReducerError');
  expect(output).toContain('with a reducer, empty before the fork: ["from a","from b"]');
  // Current behaviour (harness#19): the value from before the fork is merged in once for the
  // join and once for each branch. When this expectation fails, the bug is fixed: update the
  // Fork / Join page and the tutorial chapter 9 note.
  expect(output).toContain(
    'one note before the fork: ["before the fork","before the fork","from a","before the fork","from b"]',
  );
  saveOutput(import.meta.url, 'conflicts', output);
});
