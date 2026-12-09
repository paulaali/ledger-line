import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { z } from 'zod';
import { reset, signIn } from './helpers';

// AI steps: each plain-English goal is followed by an exact check, so the
// model's work is always verified by code. These use tokens the first time
// and replay free afterwards (act steps only).
describe('ai steps', { tags: ['ai'] }, () => {
  beforeEach(async ({ app, screen }) => {
    await reset(app);
    await signIn(app, screen);
  });

  test('act + exact check: send a reminder for the overdue invoice', async ({ app, agent, screen }) => {
    await app.open('/invoices');
    await agent.act('open the overdue invoice and send the client a reminder');
    await expect(screen.getByTestId('event-row').first()).toContainText('Reminder sent');
  });

  test('assert: the AI reads the screen and judges it', async ({ app, agent }) => {
    await app.open('/invoices/2');
    await agent.assert('the invoice is overdue and the balance due is $2,465.00');
  });

  test('extract: the AI reads numbers off the screen and code checks them', async ({ app, agent }) => {
    await app.open('/');
    const dash = await agent.extract('the Outstanding amount on the dashboard, in dollars', {
      schema: z.object({ outstanding: z.number() }),
    });
    expect(dash.outstanding).toBeCloseTo(3191, 2);
  });
});
