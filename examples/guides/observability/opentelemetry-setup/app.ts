import type { Agent } from '@noetaris/harness';
import { startTelemetry } from './telemetry.ts';

export async function main(agent: Agent, input: Record<string, unknown>) {
  // Once, when the process starts.
  const telemetry = startTelemetry({ serviceName: 'weather-service' });

  // Every run that you want to see gets the observer.
  const outcome = await agent.run(input, { observer: telemetry.observer });

  // Before the process ends: send what is still waiting.
  await telemetry.shutdown();
  return outcome;
}
