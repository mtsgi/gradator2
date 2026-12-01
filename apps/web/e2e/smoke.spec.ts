import { expect, test } from '@playwright/test';

test('renders Gradator 2 web application smoke screen', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Gradator 2' })).toBeVisible();
  await expect(page.getByTestId('gradient-fn')).toContainText('linear-gradient()');
  await expect(page.getByTestId('gradient-css')).toContainText('linear-gradient(135deg,');

  await page.getByRole('combobox', { name: 'Gradient 種別' }).click();
  await page.getByRole('option', { name: 'radial-gradient' }).click();

  await expect(page.getByTestId('gradient-fn')).toContainText('radial-gradient()');
  await expect(page.getByTestId('gradient-css')).toContainText('radial-gradient(');
});
