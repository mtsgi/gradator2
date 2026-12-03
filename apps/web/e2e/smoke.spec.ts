import { expect, test } from '@playwright/test';

test('renders Gradator 2 linear-gradient editor smoke screen', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Gradator 2' })).toBeVisible();
  await expect(page.getByTestId('kind-btn-linear')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('kind-btn-radial')).toBeDisabled();
  await expect(page.getByTestId('kind-btn-conic')).toBeDisabled();

  const cssOutput = page.getByTestId('gradient-css');
  await expect(cssOutput).toHaveText(
    'background-image: linear-gradient(135deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%);',
  );

  // Clicking 90deg direction preset updates both CSS output and real CSS Canvas preview
  await page.getByTestId('angle-preset-90').click();
  await expect(cssOutput).toHaveText(
    'background-image: linear-gradient(90deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%);',
  );
  await expect(page.getByTestId('gradient-preview')).toHaveCSS(
    'background-image',
    /linear-gradient\(90deg,/,
  );
});
