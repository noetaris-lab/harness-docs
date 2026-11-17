import { createFakeGitHub } from './server.ts';

const port = Number(process.env.PORT ?? 4010);
const webhookUrl = process.env.WEBHOOK_URL ?? 'http://localhost:4020/webhook';

createFakeGitHub({ webhookUrl }).listen(port, () => {
  console.log(`fake GitHub on port ${port}, webhooks go to ${webhookUrl}`);
});
