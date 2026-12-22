// #region setup
import { SessionInFlightError, type SessionStore } from '@noetaris/harness';
import type { LLM, Message } from '@noetaris/harness-types';
import { createSupportAgent, type ApprovalRequest } from './agent.ts';
import type { Shop } from './shop.ts';

export type Reply =
  | { status: 'answered'; text: string }
  | { status: 'waiting-for-staff' }
  | { status: 'try-again' }
  | { status: 'failed'; error: string };

export interface OpenApproval {
  ticketId: string;
  interruptId: string;
  request: ApprovalRequest;
}

/** The support desk: what the customer's chat and the staff's screen call. */
export function createDesk(model: LLM, shop: Shop, store: SessionStore, instanceId = 'desk-1', keepAliveMs?: number) {
  const agent = createSupportAgent(model, shop, store, instanceId, keepAliveMs);
  /** Tickets with a turn that did not end yet. Use a table of your own in production. */
  const openTickets = new Set<string>();

  type Outcome = Awaited<ReturnType<typeof agent.run>>;
  // #endregion setup

  // #region reply
  function toReply(ticketId: string, outcome: Outcome): Reply {
    const error = outcome.state.$error;
    if (outcome.signal === '$interrupt') return { status: 'waiting-for-staff' };
    if (outcome.signal === '$error') {
      // The ticket waits for staff, and the customer wrote again.
      if (error?.name === 'SessionPendingInterruptError') return { status: 'waiting-for-staff' };
      // Another instance works on this ticket right now.
      if (error?.name === 'SessionBusyError' || error?.name === 'LeaseExpiredError') return { status: 'try-again' };
      return { status: 'failed', error: error?.message ?? 'unknown error' };
    }
    openTickets.delete(ticketId);
    // The model still asked for tools when its budget of rounds was used up. There is no answer.
    if (outcome.signal === 'give_up') return { status: 'failed', error: 'the agent needed too many rounds' };
    const last = (outcome.state.messages).at(-1);
    return { status: 'answered', text: last?.role === 'assistant' && typeof last.content === 'string' ? last.content : '' };
  }
  // #endregion reply

  return {
    // #region customer
    /** The customer wrote a message. `messageId` comes from the chat client and makes repeats safe. */
    async customerSays(ticketId: string, messageId: string, text: string): Promise<Reply> {
      openTickets.add(ticketId);
      try {
        const outcome = await agent.run(
          { messages: [{ role: 'user', content: text }], rounds: 0 },
          // One session for each ticket. One request for each message.
          { sessionId: ticketId, requestId: messageId },
        );
        return toReply(ticketId, outcome);
      } catch (error) {
        // This process already runs the ticket: the message came twice at the same moment.
        if (error instanceof SessionInFlightError) return { status: 'try-again' };
        throw error;
      }
    },
    // #endregion customer

    // #region approvals
    /** Everything that waits for a member of staff, over all tickets. */
    async openApprovals(): Promise<OpenApproval[]> {
      const found: OpenApproval[] = [];
      for (const ticketId of openTickets) {
        const status = await agent.status(ticketId);
        if (status.phase !== 'paused') continue;
        for (const pending of status.pendingInterrupts) {
          found.push({ ticketId, interruptId: pending.interruptId, request: pending.prompt as ApprovalRequest });
        }
      }
      return found;
    },

    /** A member of staff decided. The paused turn goes on, and its reply is for the customer. */
    async staffDecides(ticketId: string, interruptId: string, approve: boolean): Promise<Reply> {
      const status = await agent.status(ticketId);
      const open = status.phase === 'paused' && status.pendingInterrupts.some((item) => item.interruptId === interruptId);
      // Someone else already decided, or the request is unknown.
      if (!open) return { status: 'failed', error: 'this request is not open' };
      try {
        return toReply(ticketId, await agent.resume(approve, ticketId, interruptId));
      } catch (error) {
        // This process already resumes the ticket: two decisions came at the same moment.
        if (error instanceof SessionInFlightError) return { status: 'try-again' };
        throw error;
      }
    },
    // #endregion approvals
  };
}
