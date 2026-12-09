import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';
import { chatgpt } from 'e2e/oauth/chatgpt';

export default {
  workers: 1,
  agents: {
    default: {
      model: chatgpt('gpt-6-luna'),
      system: 'You are a thorough QA agent. Verify every outcome.',
    },
  },
  credentials: {
    owner: { username: 'owner@ledgerline.app', password: process.env.OWNER_PASSWORD ?? '' },
  },
  targets: [{
    engine: web(),
    app: {
      url: 'http://127.0.0.1:4175',
      command: { executable: 'node', args: ['server.mjs'] },
    },
  }],
} satisfies E2EConfig;
