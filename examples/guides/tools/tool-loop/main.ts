// #region main
import { pickModel } from './pick-model.ts';
import { ask } from './tool-loop.ts';

// The model comes from HARNESS_PROVIDER and HARNESS_MODEL.
await ask(await pickModel(), 'Is it raining in Hanoi or in Lisbon?');
// #endregion main
