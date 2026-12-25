import { expect, test } from '@playwright/test';

const STORAGE_KEY = 'gradator2.presets';
const BACKUP_KEY = 'gradator2.presets.backup';

test.describe('Preset management, JSON import/export, persistence, and CSS import UI (#13)', () => {
  test('renders all 7 built-in presets covering all 6 gradient kinds as read-only and supports Save As', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');

    // Initial catalog tab is Built-in with 7 presets
    await expect(page.getByTestId('preset-catalog-tab-builtin')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('preset-builtin-list').locator('> li')).toHaveCount(7);

    // Load all 6 gradient types from built-ins and verify real CSS + preview
    const expectedTypes = [
      { id: 'builtin:linear-sky-violet', fn: /^background-image: linear-gradient\(/ },
      {
        id: 'builtin:repeating-linear-stripes',
        fn: /^background-image: repeating-linear-gradient\(/,
      },
      { id: 'builtin:radial-studio-glow', fn: /^background-image: radial-gradient\(/ },
      {
        id: 'builtin:repeating-radial-ripples',
        fn: /^background-image: repeating-radial-gradient\(/,
      },
      { id: 'builtin:conic-prism-wheel', fn: /^background-image: conic-gradient\(/ },
      {
        id: 'builtin:repeating-conic-sunburst',
        fn: /^background-image: repeating-conic-gradient\(/,
      },
    ];

    for (const item of expectedTypes) {
      await page.getByTestId(`preset-load-${item.id}`).click();
      await expect(page.getByTestId('gradient-css')).toHaveText(item.fn);
      // Built-in cards never expose delete/rename/export buttons
      await expect(page.getByTestId(`preset-delete-${item.id}`)).toHaveCount(0);
      await expect(page.getByTestId(`preset-rename-${item.id}`)).toHaveCount(0);
    }

    // Built-in loaded -> Overwrite button is not shown, Save As is available
    await expect(page.getByTestId('preset-overwrite-btn')).toHaveCount(0);
    await expect(page.getByTestId('preset-save-as-btn')).toBeVisible();

    // Edit built-in and Save As -> switches to My Presets automatically
    await page.getByTestId('preset-save-as-btn').click();
    await page.getByTestId('preset-name-input').fill('Custom Sunburst');
    await page.getByTestId('preset-name-submit').click();

    await expect(page.getByTestId('preset-catalog-tab-user')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('preset-user-list')).toContainText('Custom Sunburst');
    await expect(page.getByTestId('preset-dirty-badge')).toHaveCount(0);
  });

  test('supports full user preset lifecycle, XSS-safe names, search, kind/favorite filters, sort, and active delete protection', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');

    // 1. Save a new Linear preset with HTML-like characters (must render as literal text)
    await page.getByTestId('angle-preset-90').click();
    await expect(page.getByTestId('preset-dirty-badge')).toBeVisible();
    await page.getByTestId('preset-save-new-btn').click();
    const htmlName = '<img src=x onerror=alert(1)> Alpha';
    await page.getByTestId('preset-name-input').fill(htmlName);
    await page.getByTestId('preset-name-submit').click();

    await expect(page.getByTestId('preset-dirty-badge')).toHaveCount(0);
    await expect(page.getByTestId('preset-user-list')).toContainText(htmlName);
    expect(await page.locator('[data-testid="preset-user-list"] img').count()).toBe(0);

    // 2. Overwrite save after editing
    await page.getByTestId('angle-preset-180').click();
    await expect(page.getByTestId('preset-dirty-badge')).toBeVisible();
    await page.getByTestId('preset-overwrite-btn').click();
    await expect(page.getByTestId('preset-dirty-badge')).toHaveCount(0);

    // 3. Save a second Radial preset
    await page.getByTestId('kind-btn-radial').click();
    await page.getByTestId('preset-save-as-btn').click();
    await page.getByTestId('preset-name-input').fill('Beta Radial');
    await page.getByTestId('preset-name-submit').click();
    await expect(page.getByTestId('preset-user-list').locator('> li')).toHaveCount(2);

    // 4. Duplicate & Rename
    const betaCard = page.locator('[data-testid^="preset-card-preset-"]', {
      hasText: 'Beta Radial',
    });
    const betaId = (await betaCard.getAttribute('data-testid'))!.replace('preset-card-', '');
    await page.getByTestId(`preset-duplicate-${betaId}`).click();
    await expect(page.getByTestId('preset-user-list').locator('> li')).toHaveCount(3);

    await page.getByTestId(`preset-rename-${betaId}`).click();
    await page.getByTestId('preset-name-input').fill('Beta Radial Renamed');
    await page.getByTestId('preset-name-submit').click();
    await expect(page.getByTestId(`preset-name-${betaId}`)).toHaveText('Beta Radial Renamed');

    // 5. Favorite toggle & Favorites-only filter
    await page.getByTestId(`preset-favorite-${betaId}`).click();
    await expect(page.getByTestId(`preset-favorite-${betaId}`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('preset-favorites-filter').click();
    await expect(page.getByTestId('preset-user-list').locator('> li')).toHaveCount(1);
    await expect(page.getByTestId('preset-user-list')).toContainText('Beta Radial Renamed');
    await page.getByTestId('preset-favorites-filter').click();

    // 6. Kind filter & Name search & Sort toggle
    await page.getByTestId('preset-kind-filter-linear').click();
    await expect(page.getByTestId('preset-user-list').locator('> li')).toHaveCount(1);
    await page.getByTestId('preset-kind-filter-all').click();

    await page.getByTestId('preset-search-input').fill('Renamed');
    await expect(page.getByTestId('preset-user-list').locator('> li')).toHaveCount(1);
    await page.getByTestId('preset-search-clear').click();
    await expect(page.getByTestId('preset-user-list').locator('> li')).toHaveCount(3);

    await page.getByTestId('preset-sort-toggle').click();
    await expect(page.getByTestId('preset-sort-toggle')).toContainText('古い順');

    // 7. Delete active preset: confirmation shows name + thumbnail; canvas preserved; re-overwrite prevented
    const cssBeforeDelete = await page.getByTestId('gradient-css').textContent();
    await page.getByTestId(`preset-delete-${betaId}`).click();
    await expect(page.getByTestId('preset-delete-dialog')).toBeVisible();
    await expect(page.getByTestId('preset-delete-target-name')).toHaveText('Beta Radial Renamed');
    await expect(page.getByTestId('preset-delete-active-note')).toBeVisible();
    await page.getByTestId('preset-delete-confirm').click();

    await expect(page.getByTestId('gradient-css')).toHaveText(cssBeforeDelete!);
    await expect(page.getByTestId('preset-overwrite-btn')).toHaveCount(0);
    await expect(page.getByTestId('preset-source-deleted-notice')).toBeVisible();

    // 8. Reload persistence check
    await page.reload();
    await page.getByTestId('preset-catalog-tab-user').click();
    await expect(page.getByTestId('preset-user-list').locator('> li')).toHaveCount(2);
    await expect(page.getByTestId('preset-user-list')).toContainText(htmlName);
  });

  test('enforces Q5 unsaved changes 3 paths and aborts load when save fails', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');

    // Make dirty
    await page.getByTestId('angle-preset-45').click();
    await expect(page.getByTestId('preset-dirty-badge')).toBeVisible();

    // Path 1: Cancel preserves current gradient
    await page.getByTestId('preset-load-builtin:conic-prism-wheel').click();
    await expect(page.getByTestId('unsaved-changes-dialog')).toBeVisible();
    await page.getByTestId('unsaved-cancel').click();
    await expect(page.getByTestId('gradient-css')).toContainText('linear-gradient(45deg,');

    // Path 2: Save failure aborts load and preserves current gradient
    await page.evaluate(() => {
      const desc = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem');
      (
        window as unknown as { __origSetItemDesc: PropertyDescriptor | undefined }
      ).__origSetItemDesc = desc;
      Object.defineProperty(Storage.prototype, 'setItem', {
        configurable: true,
        writable: true,
        value() {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        },
      });
    });

    await page.getByTestId('preset-load-builtin:conic-prism-wheel').click();
    await page.getByTestId('unsaved-save-and-load').click();
    await page.getByTestId('preset-name-input').fill('Quota Fail Save');
    await page.getByTestId('preset-name-submit').click();
    await expect(page.getByTestId('preset-name-error')).toContainText('上限');
    await page.getByTestId('preset-name-cancel').click();
    await page.getByTestId('unsaved-cancel').click();
    await expect(page.getByTestId('gradient-css')).toContainText('linear-gradient(45deg,');

    // Restore Storage.setItem -> Path 3: Save & Load succeeds
    await page.evaluate(() => {
      const desc = (window as unknown as { __origSetItemDesc: PropertyDescriptor | undefined })
        .__origSetItemDesc;
      if (desc) {
        Object.defineProperty(Storage.prototype, 'setItem', desc);
      }
    });
    await page.getByTestId('preset-load-builtin:conic-prism-wheel').click();
    await page.getByTestId('unsaved-save-and-load').click();
    await page.getByTestId('preset-name-input').fill('Saved Before Conic');
    await page.getByTestId('preset-name-submit').click();
    await expect(page.getByTestId('gradient-css')).toContainText('conic-gradient(');
    await expect(page.getByTestId('preset-user-list')).toContainText('Saved Before Conic');

    // Path 4: Discard & Load
    await page.getByTestId('preset-catalog-tab-builtin').click();
    await page.getByTestId('kind-btn-radial').click();
    await page.getByTestId('kind-switch-confirm').click();
    await expect(page.getByTestId('preset-dirty-badge')).toBeVisible();
    await page.getByTestId('preset-load-builtin:linear-sky-violet').click();
    await page.getByTestId('unsaved-discard-and-load').click();
    await expect(page.getByTestId('gradient-css')).toContainText('linear-gradient(135deg,');
  });

  test('handles JSON Export/Import including exact round-trip, identical skip, conflict 3 choices, and invalid rejection', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');

    // Seed an existing preset via CSS import -> save -> reload
    await page.getByTestId('preset-open-css-import').click();
    await page
      .getByTestId('css-import-textarea')
      .fill(
        'repeating-linear-gradient(45deg, rgb(56 189 248) 0px, 12px, hsl(262 83% 58% / 0.5) 24px)',
      );
    await page.getByTestId('css-import-preset-name').fill('Complex Hint Preset');
    await page.getByTestId('css-import-save-preset').click();
    await expect(page.getByTestId('css-import-success')).toBeVisible();
    await page.getByTestId('css-import-close').click();
    await expect(page.getByTestId('css-import-dialog')).toHaveCount(0);

    // Capture export JSON via real download event
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('preset-export-all-btn').click(),
    ]);
    const downloadPath = await download.path();
    expect(downloadPath).not.toBeNull();

    // Re-import the exact exported file -> classified as identical (skip), canvas untouched
    const canvasBefore = await page.getByTestId('gradient-css').textContent();
    await page.getByTestId('preset-open-json-import').click();
    await page.getByTestId('json-import-file-input').setInputFiles(downloadPath!);
    await expect(page.getByTestId('json-import-summary')).toContainText('完全一致スキップ 1');
    await page.getByTestId('json-import-confirm').click();
    await expect(page.getByTestId('json-import-dialog')).toHaveCount(0);
    await expect(page.getByTestId('gradient-css')).toHaveText(canvasBefore!);

    // Read existing preset ID from localStorage to construct a multi-case import JSON
    const existingStored = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? '{}'),
      STORAGE_KEY,
    );
    const existingPreset = existingStored.presets[0];

    // 1. Reject invalid file (duplicate IDs)
    await page.getByTestId('preset-open-json-import').click();
    await page.getByTestId('json-import-textarea').fill(
      JSON.stringify({
        format: 'gradator-presets',
        version: 1,
        exportedAt: '2026-12-25T12:00:00.000Z',
        presets: [existingPreset, existingPreset],
      }),
    );
    await expect(page.getByTestId('json-import-errors')).toContainText('DUPLICATE_PRESET_ID');
    await expect(page.getByTestId('json-import-confirm')).toBeDisabled();

    // 2. Reject unknown future version
    await page.getByTestId('json-import-textarea').fill(
      JSON.stringify({
        format: 'gradator-presets',
        version: 2,
        exportedAt: '2026-12-25T12:00:00.000Z',
        presets: [existingPreset],
      }),
    );
    await expect(page.getByTestId('json-import-errors')).toContainText('v2');
    await expect(page.getByTestId('json-import-confirm')).toBeDisabled();

    // 3. Valid file with 1 conflict (same ID, renamed) + 1 new (duplicate name allowed)
    const conflictItem = {
      ...existingPreset,
      name: 'Complex Hint Overwritten',
      updatedAt: '2026-12-25T12:30:00.000Z',
    };
    const newSameNameItem = {
      ...existingPreset,
      id: 'preset-new-same-name',
      name: existingPreset.name,
    };
    await page.getByTestId('json-import-textarea').fill(
      JSON.stringify({
        format: 'gradator-presets',
        version: 1,
        exportedAt: '2026-12-25T12:30:00.000Z',
        presets: [conflictItem, newSameNameItem],
      }),
    );
    await expect(page.getByTestId('json-import-summary')).toContainText('ID 競合 1');
    await expect(page.getByTestId('json-import-summary')).toContainText('新規 1');
    // Confirm disabled until conflict is explicitly resolved
    await expect(page.getByTestId('json-import-confirm')).toBeDisabled();

    await page.getByTestId(`json-import-conflict-add-new-${existingPreset.id}`).click();
    await expect(page.getByTestId('json-import-confirm')).toBeEnabled();
    await page.getByTestId('json-import-confirm').click();
    await expect(page.getByTestId('json-import-dialog')).toHaveCount(0);

    await expect(page.getByTestId('preset-user-list').locator('> li')).toHaveCount(3);
    await expect(page.getByTestId('preset-user-list')).toContainText('Complex Hint Overwritten');

    // Load the complex preset and verify mixed units + hint + repeating survived full round-trip
    await page.getByTestId(`preset-load-${existingPreset.id}`).click();
    await expect(page.getByTestId('gradient-css')).toContainText(
      'repeating-linear-gradient(45deg, rgb(56 189 248) 0px, 12px, hsl(262 83% 58% / 0.5) 24px)',
    );
  });

  test('recovers corrupted primary from 1-generation backup, detects primary-missing backup, protects future versions, and handles cross-tab conflicts', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page1 = await context.newPage();
    await page1.setViewportSize({ width: 1280, height: 860 });
    await page1.goto('/');

    // Save twice so backup is populated with revision 1
    await page1.getByTestId('preset-save-new-btn').click();
    await page1.getByTestId('preset-name-input').fill('Backup Seed 1');
    await page1.getByTestId('preset-name-submit').click();
    await expect(page1.getByTestId('preset-name-dialog')).toHaveCount(0);
    await expect(page1.getByTestId('preset-user-list')).toContainText('Backup Seed 1');

    await page1.getByTestId('angle-preset-90').click();
    await expect(page1.getByTestId('preset-dirty-badge')).toBeVisible();
    await page1.getByTestId('preset-overwrite-btn').click();
    await expect(page1.getByTestId('preset-dirty-badge')).toHaveCount(0);
    await expect(page1.getByTestId('preset-status-toast')).toContainText('上書き保存しました');

    // 1. Corrupt primary -> reload -> verify corrupted banner & non-destructive recovery
    await page1.evaluate((key) => {
      localStorage.setItem(key, '{not-valid-json');
    }, STORAGE_KEY);
    await page1.reload();
    await expect(page1.getByTestId('storage-corrupted-banner')).toBeVisible();
    // Primary was NOT auto-overwritten on load
    expect(await page1.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe(
      '{not-valid-json',
    );

    // Restore from backup via confirmation dialog
    await page1.getByTestId('storage-restore-backup-btn').click();
    await expect(page1.getByTestId('storage-recovery-dialog')).toBeVisible();
    await page1.getByTestId('storage-recovery-confirm').click();
    await expect(page1.getByTestId('storage-corrupted-banner')).toHaveCount(0);
    await page1.getByTestId('preset-catalog-tab-user').click();
    await expect(page1.getByTestId('preset-user-list')).toContainText('Backup Seed 1');

    // 2. Primary missing WITH backup -> must NOT treat as empty
    await page1.evaluate((key) => {
      localStorage.removeItem(key);
    }, STORAGE_KEY);
    await page1.reload();
    await expect(page1.getByTestId('storage-primary-missing-banner')).toBeVisible();
    await page1.getByTestId('storage-restore-backup-btn').click();
    await page1.getByTestId('storage-recovery-confirm').click();
    await expect(page1.getByTestId('storage-primary-missing-banner')).toHaveCount(0);

    // 3. Future version protection
    await page1.evaluate((key) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          format: 'gradator-preset-storage',
          version: 9,
          revision: 1,
          updatedAt: '2026-12-25T12:00:00.000Z',
          presets: [],
        }),
      );
    }, STORAGE_KEY);
    await page1.reload();
    await expect(page1.getByTestId('storage-future-version-banner')).toContainText('v9');
    await expect(page1.getByTestId('preset-save-new-btn')).toBeDisabled();

    // Reset back to clean state for cross-tab test
    await page1.evaluate(
      ([k1, k2]) => {
        localStorage.removeItem(k1);
        localStorage.removeItem(k2);
      },
      [STORAGE_KEY, BACKUP_KEY],
    );
    await page1.reload();

    // 4. Cross-tab sync & overwrite conflict detection (same-timestamp favorite toggle in Tab 2!)
    await page1.getByTestId('preset-save-new-btn').click();
    await page1.getByTestId('preset-name-input').fill('Shared Preset');
    await page1.getByTestId('preset-name-submit').click();
    await expect(page1.getByTestId('preset-name-dialog')).toHaveCount(0);
    await expect(page1.getByTestId('preset-user-list')).toContainText('Shared Preset');
    const sharedId = await page1.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).presets[0].id as string,
      STORAGE_KEY,
    );

    const page2 = await context.newPage();
    await page2.setViewportSize({ width: 1280, height: 860 });
    await page2.goto('/');
    await page2.getByTestId('preset-catalog-tab-user').click();

    // Tab 1 edits gradient locally
    await page1.getByTestId('angle-preset-45').click();

    // Tab 2 toggles favorite on the same preset (updatedAt unchanged!)
    await page2.getByTestId(`preset-favorite-${sharedId}`).click();

    // Tab 1 receives sync notice without replacing its canvas (still 45deg)
    await expect(page1.getByTestId('storage-external-sync-banner')).toBeVisible();
    await expect(page1.getByTestId('gradient-css')).toContainText('linear-gradient(45deg,');
    await expect(page1.getByTestId('preset-source-external-modified-notice')).toBeVisible();

    // Tab 1 attempts overwrite -> conflict dialog opens!
    await page1.getByTestId('preset-overwrite-btn').click();
    await expect(page1.getByTestId('overwrite-conflict-dialog')).toBeVisible();
    await page1.getByTestId('overwrite-conflict-confirm').click();
    await expect(page1.getByTestId('overwrite-conflict-dialog')).toHaveCount(0);
    await expect(page1.getByTestId('preset-dirty-badge')).toHaveCount(0);

    await context.close();
  });

  test('guards delete confirmation against cross-tab edits and unlinks externally deleted active preset even after same-ID re-import', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page1 = await context.newPage();
    await page1.setViewportSize({ width: 1280, height: 860 });
    await page1.goto('/');

    // Create a clean saved preset on Tab 1
    await page1.getByTestId('angle-preset-90').click();
    await page1.getByTestId('preset-save-new-btn').click();
    await page1.getByTestId('preset-name-input').fill('CrossTab Guard Target');
    await page1.getByTestId('preset-name-submit').click();
    await expect(page1.getByTestId('preset-name-dialog')).toHaveCount(0);
    await expect(page1.getByTestId('preset-dirty-badge')).toHaveCount(0);
    await expect(page1.getByTestId('preset-overwrite-btn')).toBeVisible();

    const savedRecord = await page1.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).presets[0],
      STORAGE_KEY,
    );
    const presetId = savedRecord.id as string;

    // Open Tab 2 on My Presets
    const page2 = await context.newPage();
    await page2.setViewportSize({ width: 1280, height: 860 });
    await page2.goto('/');
    await page2.getByTestId('preset-catalog-tab-user').click();
    await expect(page2.getByTestId(`preset-name-${presetId}`)).toHaveText('CrossTab Guard Target');

    // Part A: Delete dialog snapshot conflict detection
    await page1.getByTestId(`preset-delete-${presetId}`).click();
    await expect(page1.getByTestId('preset-delete-dialog')).toBeVisible();
    await expect(page1.getByTestId('preset-delete-target-name')).toHaveText(
      'CrossTab Guard Target',
    );

    // Tab 2 renames the preset while Tab 1's delete dialog is open
    await page2.getByTestId(`preset-rename-${presetId}`).click();
    await page2.getByTestId('preset-name-input').fill('CrossTab Guard Renamed');
    await page2.getByTestId('preset-name-submit').click();
    await expect(page2.getByTestId('preset-name-dialog')).toHaveCount(0);
    await expect(page2.getByTestId(`preset-name-${presetId}`)).toHaveText('CrossTab Guard Renamed');

    // Tab 1 confirms delete -> must NOT delete; must stay open with stale notice & updated name
    await page1.getByTestId('preset-delete-confirm').click();
    await expect(page1.getByTestId('preset-delete-dialog')).toBeVisible();
    await expect(page1.getByTestId('preset-delete-stale-notice')).toBeVisible();
    await expect(page1.getByTestId('preset-delete-target-name')).toHaveText(
      'CrossTab Guard Renamed',
    );
    expect(
      await page1.evaluate(
        (key) => JSON.parse(localStorage.getItem(key)!).presets.length,
        STORAGE_KEY,
      ),
    ).toBe(1);

    // Cancel delete dialog on Tab 1 so preset remains active
    await page1.getByTestId('preset-delete-cancel').click();
    await expect(page1.getByTestId('preset-delete-dialog')).toHaveCount(0);

    // Part B: External deletion unlinks active preset, marks unsaved, and prevents same-ID re-link
    const canvasCssBeforeExternalDelete = await page1.getByTestId('gradient-css').textContent();
    await page2.getByTestId(`preset-delete-${presetId}`).click();
    await expect(page2.getByTestId('preset-delete-dialog')).toBeVisible();
    await page2.getByTestId('preset-delete-confirm').click();
    await expect(page2.getByTestId('preset-delete-dialog')).toHaveCount(0);
    await expect(page2.getByTestId(`preset-card-${presetId}`)).toHaveCount(0);

    // Tab 1 keeps canvas intact, marks unsaved, shows deleted notice, and removes overwrite button
    await expect(page1.getByTestId('gradient-css')).toHaveText(canvasCssBeforeExternalDelete!);
    await expect(page1.getByTestId('preset-dirty-badge')).toBeVisible();
    await expect(page1.getByTestId('preset-source-deleted-notice')).toBeVisible();
    await expect(page1.getByTestId('preset-overwrite-btn')).toHaveCount(0);

    // Re-importing JSON with the exact same preset ID must NOT re-link Tab 1
    await page1.getByTestId('preset-open-json-import').click();
    await page1.getByTestId('json-import-textarea').fill(
      JSON.stringify({
        format: 'gradator-presets',
        version: 1,
        exportedAt: '2026-12-25T13:00:00.000Z',
        presets: [savedRecord],
      }),
    );
    await expect(page1.getByTestId('json-import-confirm')).toBeEnabled();
    await page1.getByTestId('json-import-confirm').click();
    await expect(page1.getByTestId('json-import-dialog')).toHaveCount(0);

    await expect(page1.getByTestId(`preset-card-${presetId}`)).toBeVisible();
    await expect(page1.getByTestId('preset-overwrite-btn')).toHaveCount(0);
    await expect(page1.getByTestId('preset-dirty-badge')).toBeVisible();
    await expect(page1.getByTestId('preset-source-deleted-notice')).toBeVisible();

    // Switching to another preset requires Q5 unsaved confirmation
    await page1.getByTestId('preset-catalog-tab-builtin').click();
    await page1.getByTestId('preset-load-builtin:conic-prism-wheel').click();
    await expect(page1.getByTestId('unsaved-changes-dialog')).toBeVisible();
    await page1.getByTestId('unsaved-cancel').click();

    await context.close();
  });

  test('provides CSS Import UI with preview, declaration metadata notice, warnings, span errors, stale invalidation, save, and open-in-editor', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');

    // Open from CssOutputPanel button
    await page.getByTestId('panel-open-css-import').click();
    await expect(page.getByTestId('css-import-dialog')).toBeVisible();

    // Declaration with property + !important + warnings
    await page
      .getByTestId('css-import-textarea')
      .fill('background: linear-gradient(450deg, rgb(300 0 0) 80%, blue 20%) !important;');
    await expect(page.getByTestId('css-import-preview')).toBeVisible();
    await expect(page.getByTestId('css-import-meta-property')).toContainText('background');
    await expect(page.getByTestId('css-import-meta-important')).toContainText('!important');
    await expect(page.getByTestId('css-import-meta-discard-note')).toBeVisible();
    await expect(page.getByTestId('css-import-warnings')).toContainText('UNORDERED_STOPS');
    await expect(page.getByTestId('css-import-save-preset')).toBeEnabled();
    await expect(page.getByTestId('css-import-open-editor')).toBeEnabled();

    // Edit input to unsupported syntax -> stale parse immediately invalidated, buttons disabled!
    await page.getByTestId('css-import-textarea').fill('linear-gradient(var(--a), blue)');
    await expect(page.getByTestId('css-import-errors')).toContainText('UNSUPPORTED_SYNTAX');
    await expect(page.getByTestId('css-import-save-preset')).toBeDisabled();
    await expect(page.getByTestId('css-import-open-editor')).toBeDisabled();

    // Valid function -> Save to presets does NOT alter editor canvas
    const originalCanvasCss = await page.getByTestId('gradient-css').textContent();
    await page
      .getByTestId('css-import-textarea')
      .fill('radial-gradient(circle at 25% 25%, #38bdf8 0%, #0f172a 100%)');
    await page.getByTestId('css-import-preset-name').fill('CSS Saved Radial');
    await page.getByTestId('css-import-save-preset').click();
    await expect(page.getByTestId('css-import-success')).toBeVisible();
    await expect(page.getByTestId('gradient-css')).toHaveText(originalCanvasCss!);

    // Open in editor -> loads directly (clean state) and marks dirty as unsaved edit
    await page.getByTestId('css-import-open-editor').click();
    await expect(page.getByTestId('css-import-dialog')).toHaveCount(0);
    await expect(page.getByTestId('gradient-css')).toContainText(
      'radial-gradient(circle at 25% 25%,',
    );
    await expect(page.getByTestId('preset-dirty-badge')).toBeVisible();

    // Opening another CSS gradient while dirty MUST go through Q5 unsaved changes confirmation
    await page.getByTestId('preset-open-css-import').click();
    await page
      .getByTestId('css-import-textarea')
      .fill('conic-gradient(from 90deg, #ff0000 0%, #0000ff 100%)');
    await page.getByTestId('css-import-open-editor').click();
    await expect(page.getByTestId('unsaved-changes-dialog')).toBeVisible();
    await page.getByTestId('unsaved-discard-and-load').click();
    await expect(page.getByTestId('gradient-css')).toContainText('conic-gradient(from 90deg,');
  });

  test('renders responsive Desktop (1280px), intermediate (680px), and Mobile 5-tab (375px / 390px) layouts with zero horizontal overflow', async ({
    page,
  }) => {
    // Desktop 1280px: permanent PresetPanel visible
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await expect(page.getByTestId('preset-panel')).toBeVisible();
    await expect(page.getByTestId('mobile-tabs')).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);

    // Intermediate 680px: PresetPanel visible, no mobile-tabs, zero overflow
    await page.setViewportSize({ width: 680, height: 900 });
    await expect(page.getByTestId('preset-panel')).toBeVisible();
    await expect(page.getByTestId('mobile-tabs')).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);

    // Mobile 375px and 390px: 5 tabs including Presets, full width, 44px+ height, zero overflow
    for (const width of [375, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByTestId('mobile-tabs')).toBeVisible();
      await expect(page.getByTestId('mobile-tab-presets')).toBeVisible();

      const tabsBox = await page.getByTestId('mobile-tabs').boundingBox();
      if (!tabsBox) {
        throw new Error('Expected mobile-tabs boundingBox');
      }

      for (const tabId of ['gradient', 'stops', 'color', 'css', 'presets'] as const) {
        const tabBtn = page.getByTestId(`mobile-tab-${tabId}`);
        const btnBox = await tabBtn.boundingBox();
        expect(btnBox!.height).toBeGreaterThanOrEqual(44);
        await expect(tabBtn.locator('svg.lucide')).toHaveCount(1);

        await tabBtn.click();
        const metrics = await page.evaluate((id) => {
          const panel = document.getElementById(`mobile-panel-${id}`);
          const tabs = document.querySelector('[data-testid="mobile-tabs"]');
          if (!panel || !tabs) return null;
          const p = panel.getBoundingClientRect();
          const t = tabs.getBoundingClientRect();
          return {
            width: p.width,
            gap: p.top - t.bottom,
            overflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        }, tabId);
        expect(metrics).not.toBeNull();
        expect(metrics!.overflow).toBe(false);
        expect(Math.abs(metrics!.width - tabsBox.width)).toBeLessThanOrEqual(1);
        expect(metrics!.gap).toBeGreaterThanOrEqual(6);
        expect(metrics!.gap).toBeLessThanOrEqual(10);
      }
    }
  });
});
