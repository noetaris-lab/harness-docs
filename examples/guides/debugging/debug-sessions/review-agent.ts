import { createAgent, createHarness, field, type SessionStore } from '@noetaris/harness';

/** Scores an application, and asks a person when the score is low. */
export function createReviewAgent(store: SessionStore) {
  const harness = createHarness()({
    income: field<number>({ default: () => 0 }),
    score: field<number>({ default: () => 0 }),
    decision: field<string>({ default: () => '' }),
  })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .step('score', { run: (state) => ({ score: Math.min(1, state.income / 50_000) }) })
        .step('review', {
          run: async (state, ctx) => {
            if (state.score >= 0.5) return { decision: 'approved' };
            const answer = await ctx.interrupt(`Score ${state.score}. Approve anyway?`, 'manual');
            return { decision: answer === true ? 'approved by a person' : 'rejected' };
          },
        })
        .step('notify', { run: (state) => ({ decision: `${state.decision}, applicant notified` }), route: () => 'done' })
        .on('done')
        .end(),
    );
  return createAgent('review', harness, {});
}
