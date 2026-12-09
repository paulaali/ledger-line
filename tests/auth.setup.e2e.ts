import { test } from '@e2e-dev/web';
import { expect, credentials } from 'e2e';

test.setup('sign in as owner', { sessions: ['owner'] }, async ({ app, screen, session }) => {
  const owner = credentials.user('owner');
  await app.open('/login');
  await screen.getByLabel('Email').fill(owner.username);
  await screen.getByLabel('Password').fill(owner.password);
  await screen.getByRole('button', 'Sign in').tap();
  await expect(screen.getByRole('heading', 'Dashboard')).toBeVisible();
  await session.save('owner');
});
