import { createFakeGitHub } from './server.ts';

const port = Number(process.env.PORT ?? 4010);
const webhookUrls = (process.env.WEBHOOK_URLS ?? 'http://localhost:4020/webhook').split(',');

createFakeGitHub({ webhookUrls }).listen(port, () => {
  console.log(`fake GitHub on port ${port}, webhooks go to ${webhookUrls.join(', ')}`);
});
