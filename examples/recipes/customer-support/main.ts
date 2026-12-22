// #region run
import { pickModel } from '../../_shared/pick-model.ts';
import { ClaimingMemoryStore } from '../../guides/persistence/custom-store/claiming-store.ts';
import { createDesk } from './desk.ts';
import { createFakeShop } from './shop.ts';

const { shop, refunds } = createFakeShop();
const desk = createDesk(await pickModel(), shop, new ClaimingMemoryStore());

// The customer's chat: one message on one ticket.
const message = 'My teapot (order A-17) arrived broken. I want my money back.';
console.log(`customer  ${message}`);
console.log(`desk      ${JSON.stringify(await desk.customerSays('ticket-1', 'message-1', message))}`);

// The staff's screen: approve everything that waits.
for (const open of await desk.openApprovals()) {
  console.log(`staff     approve ${JSON.stringify(open.request)}`);
  console.log(`desk      ${JSON.stringify(await desk.staffDecides(open.ticketId, open.interruptId, true))}`);
}
console.log(`shop      refunded: ${refunds().join(', ') || 'nothing'}`);
// #endregion run
