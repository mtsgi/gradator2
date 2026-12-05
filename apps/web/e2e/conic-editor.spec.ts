import { expect, test } from '@playwright/test';

interface RecordedTouchEvent {
  readonly type: string;
  readonly targetTestId: string | null;
  readonly scrollY: number;
}

test.describe('Gradator 2 conic-gradient interactive editor', () => {
  test('switches Linear <-> Radial <-> Conic preserving independent per-kind geometry, initial from 0deg at 50% 50%, shared stops/repeating/selection, and zero layout shift', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');

    const cssOutput = page.getByTestId('gradient-css');
    const previewBoxBefore = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!previewBoxBefore) {
      throw new Error('Expected initial preview box');
    }

    // Customize Linear angle (45deg), add 3rd stop at 50%, enable Repeating
    await page.getByTestId('angle-preset-45').click();
    await page.getByTestId('track-add-stop').click();
    await page.getByRole('switch', { name: 'Repeating を有効にする' }).click();
    await expect(cssOutput).toHaveText(
      'background-image: repeating-linear-gradient(45deg, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);',
    );
    await expect(page.getByTestId('stop-item-stop-3')).toHaveAttribute('data-selected', 'true');

    // Switch to Radial and customize Radial geometry
    await page.getByTestId('kind-btn-radial').click();
    await page.getByTestId('radial-shape-circle').click();
    await page.getByRole('combobox', { name: 'Radial サイズ方式' }).click();
    await page.getByRole('option', { name: /closest-side/ }).click();
    const radialCenterX = page.getByRole('spinbutton', { name: '中心 X 位置' });
    const radialCenterY = page.getByRole('spinbutton', { name: '中心 Y 位置' });
    await radialCenterX.fill('25');
    await radialCenterX.press('Enter');
    await radialCenterY.fill('75');
    await radialCenterY.press('Enter');
    await expect(cssOutput).toContainText(
      'repeating-radial-gradient(circle closest-side at 25% 75%',
    );

    // First switch to Conic MUST start at explicit `from 0deg at 50% 50%` (never inheriting Radial 25% 75%)
    await page.getByTestId('kind-btn-conic').click();
    await expect(page.getByTestId('kind-btn-conic')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('conic-canvas-guide')).toBeVisible();
    await expect(page.getByTestId('radial-canvas-guide')).toHaveCount(0);
    await expect(page.getByTestId('linear-canvas-guide')).toHaveCount(0);
    await expect(cssOutput).toHaveText(
      'background-image: repeating-conic-gradient(from 0deg at 50% 50%, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);',
    );
    await expect(page.getByTestId('gradient-preview')).toHaveCSS(
      'background-image',
      /repeating-conic-gradient\(/,
    );
    await expect(page.getByTestId('stop-track-fill')).toHaveCSS(
      'background-image',
      /repeating-linear-gradient\(90deg,/,
    );
    await expect(page.getByTestId('stop-item-stop-3')).toHaveAttribute('data-selected', 'true');

    // Zero layout shift of preview box when switching to Conic or toggling guide OFF
    const previewBoxConic = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!previewBoxConic) {
      throw new Error('Expected conic preview box');
    }
    expect(Math.abs(previewBoxConic.x - previewBoxBefore.x)).toBeLessThan(0.5);
    expect(Math.abs(previewBoxConic.y - previewBoxBefore.y)).toBeLessThan(0.5);
    expect(Math.abs(previewBoxConic.width - previewBoxBefore.width)).toBeLessThan(0.5);
    expect(Math.abs(previewBoxConic.height - previewBoxBefore.height)).toBeLessThan(0.5);

    await page.getByTestId('canvas-guide-toggle').click();
    await expect(page.getByTestId('conic-canvas-guide')).toHaveCount(0);
    const previewBoxGuideOff = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!previewBoxGuideOff) {
      throw new Error('Expected preview box with guide off');
    }
    expect(Math.abs(previewBoxGuideOff.width - previewBoxConic.width)).toBeLessThan(0.5);
    await page.getByTestId('canvas-guide-toggle').click();

    // Customize Conic geometry: from 0.25turn at 70% 30%
    await page.getByTestId('conic-angle-unit-turn').click();
    const startAngleInput = page.getByRole('spinbutton', { name: '開始角度' });
    await startAngleInput.fill('0.25');
    await startAngleInput.press('Enter');
    const conicCenterX = page.getByRole('spinbutton', { name: '中心 X 位置' });
    const conicCenterY = page.getByRole('spinbutton', { name: '中心 Y 位置' });
    await conicCenterX.fill('70');
    await conicCenterX.press('Enter');
    await conicCenterY.fill('30');
    await conicCenterY.press('Enter');
    await expect(cssOutput).toContainText('repeating-conic-gradient(from 0.25turn at 70% 30%');

    // Switch back to Radial -> restores Radial geometry independently
    await page.getByTestId('kind-btn-radial').click();
    await expect(cssOutput).toContainText(
      'repeating-radial-gradient(circle closest-side at 25% 75%',
    );

    // Switch back to Linear -> restores Linear geometry independently
    await page.getByTestId('kind-btn-linear').click();
    await expect(cssOutput).toContainText('repeating-linear-gradient(45deg,');

    // Switch back to Conic -> restores Conic geometry independently
    await page.getByTestId('kind-btn-conic').click();
    await expect(cssOutput).toContainText('repeating-conic-gradient(from 0.25turn at 70% 30%');
    await expect(page.getByTestId('stop-item-stop-3')).toHaveAttribute('data-selected', 'true');
  });

  test('requires explicit confirmation for incompatible angle stops on Conic -> Linear/Radial switch', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByTestId('kind-btn-conic').click();

    const cssOutput = page.getByTestId('gradient-css');

    // Convert stop-1 to deg (90deg) and stop-2 to turn (0.75turn)
    await page.getByTestId('stop-unit-select-stop-1').click();
    await page.getByRole('option', { name: 'deg', exact: true }).click();
    const stop1Input = page.getByRole('spinbutton', { name: 'ストップ 1 の位置' });
    await stop1Input.fill('90');
    await stop1Input.press('Enter');

    await page.getByTestId('stop-unit-select-stop-2').click();
    await page.getByRole('option', { name: 'turn', exact: true }).click();
    const stop2Input = page.getByRole('spinbutton', { name: 'ストップ 2 の位置' });
    await stop2Input.fill('0.75');
    await stop2Input.press('Enter');
    await page.getByRole('button', { name: 'ストップ 2 を選択' }).click();
    await expect(page.getByTestId('stop-item-stop-2')).toHaveAttribute('data-selected', 'true');

    const conicCssBefore =
      'background-image: conic-gradient(from 0deg at 50% 50%, rgb(56 189 248) 90deg, rgb(139 92 246) 0.75turn);';
    await expect(cssOutput).toHaveText(conicCssBefore);

    // Attempt switch to Linear -> confirmation dialog MUST list both affected stops
    await page.getByTestId('kind-btn-linear').click();
    await expect(page.getByTestId('kind-switch-confirm-dialog')).toBeVisible();
    await expect(page.getByTestId('kind-switch-impact-item-stop-1')).toContainText('90deg');
    await expect(page.getByTestId('kind-switch-impact-item-stop-1')).toContainText('25%');
    await expect(page.getByTestId('kind-switch-impact-item-stop-2')).toContainText('0.75turn');
    await expect(page.getByTestId('kind-switch-impact-item-stop-2')).toContainText('75%');

    // Cancel preserves exact model, selection, and Conic mode
    await page.getByTestId('kind-switch-cancel').click();
    await expect(page.getByTestId('kind-switch-confirm-dialog')).toHaveCount(0);
    await expect(page.getByTestId('kind-btn-conic')).toHaveAttribute('aria-pressed', 'true');
    await expect(cssOutput).toHaveText(conicCssBefore);
    await expect(page.getByTestId('stop-item-stop-2')).toHaveAttribute('data-selected', 'true');

    // Attempt switch to Radial and Confirm -> converts atomically to %
    await page.getByTestId('kind-btn-radial').click();
    await expect(page.getByTestId('kind-switch-confirm-dialog')).toBeVisible();
    await page.getByTestId('kind-switch-confirm').click();
    await expect(page.getByTestId('kind-switch-confirm-dialog')).toHaveCount(0);
    await expect(page.getByTestId('kind-btn-radial')).toHaveAttribute('aria-pressed', 'true');
    await expect(cssOutput).toHaveText(
      'background-image: radial-gradient(ellipse farthest-corner at 50% 50%, rgb(56 189 248) 25%, rgb(139 92 246) 75%);',
    );
    await expect(page.getByTestId('stop-item-stop-2')).toHaveAttribute('data-selected', 'true');
  });

  test('preserves 5 conic units, exact 2π rad precision without re-commit on focus/blur/Enter/Tab, and restricts out-of-range editing to StopList', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByTestId('kind-btn-conic').click();

    const cssOutput = page.getByTestId('gradient-css');
    const twoPiText = `${2 * Math.PI}rad`;

    // Convert stop-2 (100%) to rad -> exact 2π rad in CSS and strictly in-range
    await page.getByTestId('stop-unit-select-stop-2').click();
    await page.getByRole('option', { name: 'rad', exact: true }).click();
    await expect(cssOutput).toContainText(twoPiText);
    await expect(page.getByTestId('stop-out-of-range-badge-stop-2')).toHaveCount(0);
    await expect(page.getByTestId('canvas-stop-handle-stop-2')).toBeVisible();

    // Display shows rounded `6.2832`, but focusing/Enter/Tab/blur/invalid input MUST NOT re-commit 6.2832 over 2π!
    const stop2Input = page.getByRole('spinbutton', { name: 'ストップ 2 の位置' });
    await expect(stop2Input).toHaveValue('6.2832');

    await stop2Input.focus();
    await stop2Input.press('Enter');
    await expect(cssOutput).toContainText(twoPiText);
    await expect(page.getByTestId('stop-out-of-range-badge-stop-2')).toHaveCount(0);

    await stop2Input.focus();
    await stop2Input.press('Tab');
    await expect(cssOutput).toContainText(twoPiText);
    await expect(page.getByTestId('stop-out-of-range-badge-stop-2')).toHaveCount(0);

    await stop2Input.focus();
    await stop2Input.blur();
    await expect(cssOutput).toContainText(twoPiText);
    await expect(page.getByTestId('stop-out-of-range-badge-stop-2')).toHaveCount(0);
    await expect(page.getByTestId('canvas-stop-handle-stop-2')).toBeVisible();

    // Convert stop-1 to deg, then drag stop-1 on horizontal StopTrack -> preserves `deg` unit!
    await page.getByTestId('stop-unit-select-stop-1').click();
    await page.getByRole('option', { name: 'deg', exact: true }).click();
    const trackBar = await page.getByTestId('stop-track-bar').boundingBox();
    const trackHandle1 = await page.getByTestId('track-stop-handle-stop-1').boundingBox();
    if (!trackBar || !trackHandle1) {
      throw new Error('Expected stop track bar and handle 1');
    }
    await page.mouse.move(
      trackHandle1.x + trackHandle1.width / 2,
      trackHandle1.y + trackHandle1.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(trackBar.x + trackBar.width * 0.25, trackBar.y + trackBar.height / 2, {
      steps: 8,
    });
    await page.mouse.up();
    await expect(cssOutput).toContainText(/rgb\(56 189 248\) \d+(\.\d+)?deg,/);
    await expect(cssOutput).toContainText(twoPiText);

    // Verify grad and turn unit preservation as well
    await page.getByTestId('stop-unit-select-stop-1').click();
    await page.getByRole('option', { name: 'grad', exact: true }).click();
    await expect(cssOutput).toContainText(/grad,/);
    await page.getByTestId('stop-unit-select-stop-1').click();
    await page.getByRole('option', { name: 'turn', exact: true }).click();
    await expect(cssOutput).toContainText(/turn,/);

    // Out-of-range editing in StopList (-30deg and 420deg): Canvas & StopTrack exclude them from dragging
    await page.getByTestId('stop-unit-select-stop-1').click();
    await page.getByRole('option', { name: 'deg', exact: true }).click();
    const stop1Input = page.getByRole('spinbutton', { name: 'ストップ 1 の位置' });
    await stop1Input.fill('-30');
    await stop1Input.press('Enter');

    await page.getByTestId('stop-unit-select-stop-2').click();
    await page.getByRole('option', { name: 'deg', exact: true }).click();
    await stop2Input.fill('420');
    await stop2Input.press('Enter');

    await expect(cssOutput).toContainText('rgb(56 189 248) -30deg, rgb(139 92 246) 420deg');
    await expect(page.getByTestId('gradient-preview')).toHaveCSS(
      'background-image',
      /conic-gradient\(/,
    );
    await expect(page.getByTestId('stop-out-of-range-badge-stop-1')).toBeVisible();
    await expect(page.getByTestId('stop-out-of-range-badge-stop-2')).toBeVisible();

    // Canvas must NOT plot out-of-range handles and must show clear StopList guidance
    await expect(page.getByTestId('canvas-stop-handle-stop-1')).toHaveCount(0);
    await expect(page.getByTestId('canvas-stop-handle-stop-2')).toHaveCount(0);
    await expect(page.getByTestId('canvas-conic-status')).toContainText('範囲外');

    // StopTrack must NOT render draggable handles for out-of-range stops; clicking chip only selects
    await expect(page.getByTestId('track-stop-handle-stop-1')).toHaveCount(0);
    await expect(page.getByTestId('track-stop-handle-stop-2')).toHaveCount(0);
    await expect(page.getByTestId('stop-track-out-of-range')).toBeVisible();
    await page.getByTestId('track-out-of-range-stop-stop-2').click();
    await expect(page.getByTestId('stop-item-stop-2')).toHaveAttribute('data-selected', 'true');
    await expect(cssOutput).toContainText('rgb(56 189 248) -30deg, rgb(139 92 246) 420deg');
  });

  test('supports Canvas Center/Start Angle/Stop drags, 0%/100% radial separation, 0°/360° seam clamping, pointercancel rollback, ring tap-to-add, and post-clamp collision fallback', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByTestId('kind-btn-conic').click();

    const cssOutput = page.getByTestId('gradient-css');
    const centerHandle = page.getByTestId('canvas-conic-center-handle');
    const startAngleHandle = page.getByTestId('canvas-conic-start-angle-handle');
    const stop1Handle = page.getByTestId('canvas-stop-handle-stop-1');
    const stop2Handle = page.getByTestId('canvas-stop-handle-stop-2');

    // Verify all 4 handles are disjoint (>= 36px on desktop fine pointer) and draggable
    for (const handle of [centerHandle, startAngleHandle, stop1Handle, stop2Handle]) {
      await expect(handle).toBeVisible();
      await expect(handle).toHaveAttribute('data-collision', 'false');
      await expect(handle).toHaveAttribute('data-can-drag', 'true');
    }

    const boxes = await Promise.all([
      centerHandle.boundingBox(),
      startAngleHandle.boundingBox(),
      stop1Handle.boundingBox(),
      stop2Handle.boundingBox(),
    ]);
    if (boxes.some((b) => b === null)) {
      throw new Error('Expected all 4 conic handles to have bounding boxes');
    }
    const centers = boxes.map((b) => ({
      x: b!.x + b!.width / 2,
      y: b!.y + b!.height / 2,
    }));
    // 100% handle sits radially further out (smaller y at 0deg) than 0% handle
    expect(centers[3].y).toBeLessThan(centers[2].y - 30);
    for (let i = 0; i < centers.length; i += 1) {
      for (let j = i + 1; j < centers.length; j += 1) {
        expect(
          Math.hypot(centers[i].x - centers[j].x, centers[i].y - centers[j].y),
        ).toBeGreaterThanOrEqual(35.5);
      }
    }

    // 1. 0°/360° seam clamping: drag 0% handle CCW to the left -> MUST stay clamped at 0% (never jump to 100%!)
    const c = centers[0];
    const s1 = centers[2];
    await page.mouse.move(s1.x, s1.y);
    await page.mouse.down();
    await page.mouse.move(c.x - 40, c.y - 80, { steps: 6 });
    await expect(cssOutput).toContainText('rgb(56 189 248) 0%,');
    await page.mouse.move(c.x - 90, c.y - 20, { steps: 6 });
    await expect(cssOutput).toContainText('rgb(56 189 248) 0%,');
    // Unwind CW back across 0° to right (~90deg = 25%) -> moves smoothly
    await page.mouse.move(c.x, c.y - 90, { steps: 6 });
    await page.mouse.move(c.x + 90, c.y, { steps: 8 });
    await page.mouse.up();
    await expect(cssOutput).toContainText(/rgb\(56 189 248\) 2[3-7]%,/);

    // Drag 100% handle CW across 360° -> MUST stay clamped at 100% (never jump to 0%!)
    const s2Box = await stop2Handle.boundingBox();
    if (!s2Box) {
      throw new Error('Expected stop-2 handle box');
    }
    await page.mouse.move(s2Box.x + s2Box.width / 2, s2Box.y + s2Box.height / 2);
    await page.mouse.down();
    await page.mouse.move(c.x + 60, c.y - 100, { steps: 6 });
    await expect(cssOutput).toContainText('rgb(139 92 246) 100%)');
    await page.mouse.up();

    // 2. Start Angle drag rotates `from <angle>` without modifying stop positions, and supports pointercancel rollback
    const cssBeforeAngle = (await cssOutput.textContent()) ?? '';
    const angleBox = await startAngleHandle.boundingBox();
    if (!angleBox) {
      throw new Error('Expected start angle box');
    }
    await page.mouse.move(angleBox.x + angleBox.width / 2, angleBox.y + angleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(c.x + 60, c.y, { steps: 6 });
    await expect(cssOutput).not.toHaveText(cssBeforeAngle);
    // Cancel via pointercancel -> restores exact pre-drag CSS
    await page.getByTestId('conic-canvas-guide').evaluate((svg) => {
      svg.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'mouse',
        }),
      );
    });
    await page.mouse.up();
    await expect(cssOutput).toHaveText(cssBeforeAngle);

    // Commit a genuine Start Angle drag to ~90deg
    const angleBox2 = await startAngleHandle.boundingBox();
    if (!angleBox2) {
      throw new Error('Expected start angle box 2');
    }
    await page.mouse.move(angleBox2.x + angleBox2.width / 2, angleBox2.y + angleBox2.height / 2);
    await page.mouse.down();
    await page.keyboard.down('Shift');
    await page.mouse.move(c.x + 60, c.y, { steps: 8 });
    await page.keyboard.up('Shift');
    await page.mouse.up();
    await expect(cssOutput).toContainText('from 90deg at 50% 50%');

    // 3. Center drag + pointercancel rollback + Reset
    const cssBeforeCenter = (await cssOutput.textContent()) ?? '';
    const centerBox = await centerHandle.boundingBox();
    if (!centerBox) {
      throw new Error('Expected center box');
    }
    await page.mouse.move(centerBox.x + centerBox.width / 2, centerBox.y + centerBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      centerBox.x + centerBox.width / 2 + 40,
      centerBox.y + centerBox.height / 2 + 30,
      {
        steps: 6,
      },
    );
    await expect(cssOutput).not.toHaveText(cssBeforeCenter);
    await page.getByTestId('conic-canvas-guide').evaluate((svg) => {
      svg.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'mouse',
        }),
      );
    });
    await page.mouse.up();
    await expect(cssOutput).toHaveText(cssBeforeCenter);

    // 4. Empty ring click adds new `%` stop; crossing + pointercancel restores both position AND order!
    const ringCircle = await page.getByTestId('canvas-conic-stop-ring').boundingBox();
    if (!ringCircle) {
      throw new Error('Expected conic stop ring');
    }
    // Click left side of ring (270deg absolute; with from 90deg that's 180deg relative = 50%)
    await page.mouse.click(ringCircle.x + 1, ringCircle.y + ringCircle.height / 2);
    await expect(page.getByTestId('stop-item-stop-3')).toBeVisible();
    await expect(cssOutput).toContainText(/50%/);

    // Reset start angle to 0deg and push center near top edge (`at 50% 4%`) with 0% & 100% stops
    // to trigger post-clamp actual-coordinate collision detection -> StopList fallback!
    const startAngleInput = page.getByRole('spinbutton', { name: '開始角度' });
    await startAngleInput.fill('0');
    await startAngleInput.press('Enter');
    const stop1Input = page.getByRole('spinbutton', { name: 'ストップ 1 の位置' });
    await stop1Input.fill('0');
    await stop1Input.press('Enter');
    const centerYInput = page.getByRole('spinbutton', { name: '中心 Y 位置' });
    await centerYInput.fill('4');
    await centerYInput.press('Enter');

    await expect(page.getByTestId('canvas-conic-status')).toContainText('重複');
    await expect(page.getByTestId('canvas-conic-status')).toContainText('フォールバック');
    const stop2CollisionAttr = await stop2Handle.getAttribute('data-collision');
    const stop1CollisionAttr = await stop1Handle.getAttribute('data-collision');
    expect(stop2CollisionAttr === 'true' || stop1CollisionAttr === 'true').toBe(true);

    // Verify colliding handle disables Canvas drag (`data-can-drag="false"`) and fallback StopList edit works
    const collidingHandle = stop2CollisionAttr === 'true' ? stop2Handle : stop1Handle;
    await expect(collidingHandle).toHaveAttribute('data-can-drag', 'false');
    const cssBeforeBlockedDrag = (await cssOutput.textContent()) ?? '';
    const cb = await collidingHandle.boundingBox();
    if (!cb) {
      throw new Error('Expected colliding handle box');
    }
    await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
    await page.mouse.down();
    await page.mouse.move(cb.x + 80, cb.y + 80, { steps: 5 });
    await page.mouse.up();
    await expect(cssOutput).toHaveText(cssBeforeBlockedDrag);

    // StopList fallback edit works seamlessly!
    const stop3Input = page.getByRole('spinbutton', { name: 'ストップ 3 の位置' });
    await stop3Input.fill('75');
    await stop3Input.press('Enter');
    await expect(cssOutput).toContainText('75%');
  });

  test('renders Repeating Conic base period with strict 359.99° split-arc precision vs exact 360° full circle, degenerate, and out-of-range states without cloned handles', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByTestId('kind-btn-conic').click();

    const cssOutput = page.getByTestId('gradient-css');
    await page.getByRole('switch', { name: 'Repeating を有効にする' }).click();

    // Exact 0%..100% full turn -> full-circle indicator, ONLY 2 real stop handles (no clones)
    await expect(page.getByTestId('canvas-conic-repeating-full')).toBeVisible();
    await expect(page.getByTestId('canvas-conic-repeating-full')).toHaveAttribute(
      'data-repeating-state',
      'full',
    );
    await expect(page.locator('[data-testid^="canvas-stop-handle-"]')).toHaveCount(2);

    // Convert stop-1 & stop-2 to deg and set 0deg .. 359.99deg -> MUST be active split arc (2 segments), NOT full-circle!
    await page.getByTestId('stop-unit-select-stop-1').click();
    await page.getByRole('option', { name: 'deg', exact: true }).click();
    await page.getByTestId('stop-unit-select-stop-2').click();
    await page.getByRole('option', { name: 'deg', exact: true }).click();
    const stop2Input = page.getByRole('spinbutton', { name: 'ストップ 2 の位置' });
    await stop2Input.fill('359.99');
    await stop2Input.press('Enter');

    await expect(cssOutput).toContainText(
      'repeating-conic-gradient(from 0deg at 50% 50%, rgb(56 189 248) 0deg, rgb(139 92 246) 359.99deg)',
    );
    await expect(page.getByTestId('canvas-conic-repeating-full')).toHaveCount(0);
    await expect(page.getByTestId('canvas-conic-repeating-arc')).toBeVisible();
    await expect(page.getByTestId('canvas-conic-repeating-arc')).toHaveAttribute(
      'data-repeating-state',
      'active',
    );
    await expect(page.getByTestId('canvas-conic-repeating-arc')).toHaveAttribute(
      'data-arc-segments',
      '2',
    );

    // Set 0deg .. 90deg -> single-segment active arc (<= 180deg) + StopTrack bracket
    await stop2Input.fill('90');
    await stop2Input.press('Enter');
    await expect(page.getByTestId('canvas-conic-repeating-arc')).toHaveAttribute(
      'data-arc-segments',
      '1',
    );
    await expect(page.getByTestId('track-repeating-bracket')).toBeVisible();
    await expect(page.getByTestId('track-repeating-period-label')).toContainText('25%');
    await expect(page.locator('[data-testid^="canvas-stop-handle-"]')).toHaveCount(2);

    // Degenerate 90deg .. 90deg -> no arc, status reports 0% degenerate
    const stop1Input = page.getByRole('spinbutton', { name: 'ストップ 1 の位置' });
    await stop1Input.fill('90');
    await stop1Input.press('Enter');
    await expect(page.getByTestId('canvas-repeating-period')).toHaveCount(0);
    await expect(page.getByTestId('canvas-conic-status')).toContainText('0%');

    // Out-of-range -20deg .. 90deg -> no arc, status reports out-of-range
    await stop1Input.fill('-20');
    await stop1Input.press('Enter');
    await expect(page.getByTestId('canvas-repeating-period')).toHaveCount(0);
    await expect(page.getByTestId('canvas-conic-status')).toContainText('範囲外');
  });

  test('preserves full floating-point precision on explicit unit conversion for tiny, near-360deg, out-of-range, start-angle, and mixed-unit hard stops', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByTestId('kind-btn-conic').click();
    await page.getByRole('switch', { name: 'Repeating を有効にする' }).click();

    const cssOutput = page.getByTestId('gradient-css');
    const stop1Input = page.getByRole('spinbutton', { name: 'ストップ 1 の位置' });
    const stop2Input = page.getByRole('spinbutton', { name: 'ストップ 2 の位置' });

    // 1. 0.001% and 99.999% converted to `turn` MUST NOT round to 0turn / 1turn and MUST keep repeating split arc active
    await stop1Input.fill('0.001');
    await stop1Input.press('Enter');
    await stop2Input.fill('99.999');
    await stop2Input.press('Enter');

    await page.getByTestId('stop-unit-select-stop-1').click();
    await page.getByRole('option', { name: 'turn', exact: true }).click();
    await page.getByTestId('stop-unit-select-stop-2').click();
    await page.getByRole('option', { name: 'turn', exact: true }).click();

    await expect(cssOutput).toContainText('0.00001turn');
    await expect(cssOutput).toContainText(/0\.999989999999999\dturn|0\.99999turn/);
    await expect(page.getByTestId('stop-out-of-range-badge-stop-1')).toHaveCount(0);
    await expect(page.getByTestId('stop-out-of-range-badge-stop-2')).toHaveCount(0);
    await expect(page.getByTestId('canvas-conic-repeating-arc')).toHaveAttribute(
      'data-repeating-state',
      'active',
    );
    await expect(page.getByTestId('canvas-conic-repeating-arc')).toHaveAttribute(
      'data-arc-segments',
      '2',
    );

    // Untouched focus -> Enter -> blur on rounded "0" / "1" display MUST NOT overwrite model values
    await expect(stop1Input).toHaveValue('0');
    await stop1Input.focus();
    await stop1Input.press('Enter');
    await stop1Input.blur();
    await expect(cssOutput).toContainText('0.00001turn');

    await expect(stop2Input).toHaveValue('1');
    await stop2Input.focus();
    await stop2Input.press('Enter');
    await stop2Input.blur();
    await expect(cssOutput).toContainText(/0\.999989999999999\dturn|0\.99999turn/);

    // 2. Out-of-range -0.001% and 100.001% converted to `turn` MUST stay out-of-range (NEVER collapse into [0, 1])
    await page.getByTestId('stop-unit-select-stop-1').click();
    await page.getByRole('option', { name: '%', exact: true }).click();
    await stop1Input.fill('-0.001');
    await stop1Input.press('Enter');
    await page.getByTestId('stop-unit-select-stop-2').click();
    await page.getByRole('option', { name: '%', exact: true }).click();
    await stop2Input.fill('100.001');
    await stop2Input.press('Enter');

    await expect(page.getByTestId('stop-out-of-range-badge-stop-1')).toBeVisible();
    await expect(page.getByTestId('stop-out-of-range-badge-stop-2')).toBeVisible();

    await page.getByTestId('stop-unit-select-stop-1').click();
    await page.getByRole('option', { name: 'turn', exact: true }).click();
    await page.getByTestId('stop-unit-select-stop-2').click();
    await page.getByRole('option', { name: 'turn', exact: true }).click();

    await expect(cssOutput).toContainText('-0.00001turn');
    await expect(cssOutput).toContainText('1.00001turn');
    await expect(page.getByTestId('stop-out-of-range-badge-stop-1')).toBeVisible();
    await expect(page.getByTestId('stop-out-of-range-badge-stop-2')).toBeVisible();

    // Untouched focus/blur on "-0" / "1" MUST NOT pull out-of-range stops back into range
    await stop1Input.focus();
    await stop1Input.press('Enter');
    await stop1Input.blur();
    await expect(cssOutput).toContainText('-0.00001turn');
    await expect(page.getByTestId('stop-out-of-range-badge-stop-1')).toBeVisible();

    // 3. Start angle 359.999deg -> turn MUST preserve precision without collapsing to 0turn
    const startAngleInput = page.getByRole('spinbutton', { name: '開始角度' });
    await startAngleInput.fill('359.999');
    await startAngleInput.press('Enter');
    await page.getByTestId('conic-angle-unit-turn').click();
    await expect(cssOutput).toContainText(/from 0\.999997222222222\dturn/);

    // 4. Mixed-unit hard stop (`10deg` duplicated and converted to `turn`): remains reorderable!
    await page.getByTestId('stop-unit-select-stop-1').click();
    await page.getByRole('option', { name: 'deg', exact: true }).click();
    await stop1Input.fill('10');
    await stop1Input.press('Enter');
    await page.getByTestId('stop-duplicate-stop-1').click();
    await page.getByTestId('stop-unit-select-stop-3').click();
    await page.getByRole('option', { name: 'turn', exact: true }).click();

    await expect(cssOutput).toContainText(/10deg, rgb\(56 189 248\) 0\.02777777777777777\dturn/);
    await expect(page.getByTestId('stop-move-next-stop-1')).toBeEnabled();
    await page.getByTestId('stop-move-next-stop-1').click();
    await expect(page.locator('[data-testid^="stop-item-"]').first()).toHaveAttribute(
      'data-testid',
      'stop-item-stop-3',
    );
  });
});

test.describe('Mobile Conic real CDP touch drag, seam clamping, cancel, multi-touch, 44px hit targets, and scrolling', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test('verifies >=44px touch targets, zero default handle collision on mobile 316px stage, and sustains real CDP touch drags without scroll takeover or pointercancel', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('kind-btn-conic').click();
    await expect(page.getByTestId('conic-canvas-guide')).toBeVisible();

    const cssOutput = page.getByTestId('gradient-css');

    // Default mobile Conic stage (316px height) must keep all 4 handles disjoint (>= 44px hit diameter)
    for (const id of [
      'canvas-conic-center-handle',
      'canvas-conic-start-angle-handle',
      'canvas-stop-handle-stop-1',
      'canvas-stop-handle-stop-2',
    ]) {
      const locator = page.getByTestId(id);
      await expect(locator).toBeVisible();
      await expect(locator).toHaveAttribute('data-collision', 'false');
      await expect(locator).toHaveAttribute('data-can-drag', 'true');
      const box = await locator.boundingBox();
      if (!box) {
        throw new Error(`Expected boundingBox for ${id}`);
      }
      expect(box.width).toBeGreaterThanOrEqual(43.5);
      expect(box.height).toBeGreaterThanOrEqual(43.5);
    }

    // Make page taller so browser scroll gesture would definitely trigger if touch-action/preventDefault failed
    await page.evaluate(() => {
      const spacer = document.createElement('div');
      spacer.id = 'conic-touch-scroll-spacer';
      spacer.style.height = '1200px';
      document.body.appendChild(spacer);

      const log: RecordedTouchEvent[] = [];
      (window as unknown as { __conicTouchDiag: RecordedTouchEvent[] }).__conicTouchDiag = log;
      const record = (ev: Event) => {
        const target = ev.target instanceof Element ? ev.target.closest('[data-testid]') : null;
        log.push({
          type: ev.type,
          targetTestId: target?.getAttribute('data-testid') ?? null,
          scrollY: window.scrollY,
        });
      };
      for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        window.addEventListener(name, record, { capture: true, passive: true });
      }
    });

    const cdp = await page.context().newCDPSession(page);

    // 1. Long (~1.1s) real CDP touch drag on Center handle moving upward + lateral drift
    const centerBox = await page.getByTestId('canvas-conic-center-handle').boundingBox();
    if (!centerBox) {
      throw new Error('Expected center handle box');
    }
    const cx = centerBox.x + centerBox.width / 2;
    const cy = centerBox.y + centerBox.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: cx, y: cy, id: 61, radiusX: 10, radiusY: 10 }],
    });
    for (let i = 1; i <= 20; i += 1) {
      const t = i / 20;
      await page.waitForTimeout(55);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: cx - 28 * t, y: cy - 30 * t, id: 61, radiusX: 10, radiusY: 10 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    const centerDiag = await page.evaluate(() => {
      const w = window as unknown as { __conicTouchDiag: RecordedTouchEvent[] };
      const copy = [...w.__conicTouchDiag];
      w.__conicTouchDiag.length = 0;
      return copy;
    });
    expect(centerDiag.filter((e) => e.type === 'pointercancel')).toHaveLength(0);
    expect(centerDiag.filter((e) => e.type === 'pointermove').length).toBeGreaterThanOrEqual(15);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(cssOutput).not.toContainText('at 50% 50%');

    // Reset center back to 50% 50% for Start Angle and Stop drags
    await page.getByTestId('conic-center-reset').click();
    await expect(cssOutput).toContainText('at 50% 50%');
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          window.scrollTo(0, 0);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              (
                window as unknown as { __conicTouchDiag: RecordedTouchEvent[] }
              ).__conicTouchDiag.length = 0;
              resolve();
            });
          });
        }),
    );

    // 2. Real CDP touch drag on Start Angle handle (~1.0s)
    const angleBox = await page.getByTestId('canvas-conic-start-angle-handle').boundingBox();
    const resetCenterBox = await page.getByTestId('canvas-conic-center-handle').boundingBox();
    if (!angleBox || !resetCenterBox) {
      throw new Error('Expected start angle and center boxes');
    }
    const rcx = resetCenterBox.x + resetCenterBox.width / 2;
    const rcy = resetCenterBox.y + resetCenterBox.height / 2;
    const ax = angleBox.x + angleBox.width / 2;
    const ay = angleBox.y + angleBox.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: ax, y: ay, id: 62, radiusX: 10, radiusY: 10 }],
    });
    for (let i = 1; i <= 18; i += 1) {
      const rad = ((i / 18) * 90 * Math.PI) / 180;
      await page.waitForTimeout(55);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            x: rcx + Math.sin(rad) * 50,
            y: rcy - Math.cos(rad) * 50,
            id: 62,
            radiusX: 10,
            radiusY: 10,
          },
        ],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    const angleDiag = await page.evaluate(() => {
      const w = window as unknown as { __conicTouchDiag: RecordedTouchEvent[] };
      const copy = [...w.__conicTouchDiag];
      w.__conicTouchDiag.length = 0;
      return copy;
    });
    expect(angleDiag.filter((e) => e.type === 'pointercancel')).toHaveLength(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(cssOutput).not.toContainText('from 0deg');

    // 3. Real CDP touchCancel rollback on Start Angle drag
    const cssBeforeCancel = (await cssOutput.textContent()) ?? '';
    const angleBoxCancel = await page.getByTestId('canvas-conic-start-angle-handle').boundingBox();
    if (!angleBoxCancel) {
      throw new Error('Expected angle handle for touchCancel');
    }
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        {
          x: angleBoxCancel.x + angleBoxCancel.width / 2,
          y: angleBoxCancel.y + angleBoxCancel.height / 2,
          id: 63,
        },
      ],
    });
    await page.waitForTimeout(40);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: rcx, y: rcy + 55, id: 63 }],
    });
    await page.waitForTimeout(40);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await expect(cssOutput).toHaveText(cssBeforeCancel);

    // 4. Real CDP multi-touch isolation: secondary finger on Start Angle does NOT hijack Center drag
    const mtCenter = await page.getByTestId('canvas-conic-center-handle').boundingBox();
    const mtAngle = await page.getByTestId('canvas-conic-start-angle-handle').boundingBox();
    if (!mtCenter || !mtAngle) {
      throw new Error('Expected center and angle handles for multi-touch');
    }
    const mtCx = mtCenter.x + mtCenter.width / 2;
    const mtCy = mtCenter.y + mtCenter.height / 2;
    const mtAx = mtAngle.x + mtAngle.width / 2;
    const mtAy = mtAngle.y + mtAngle.height / 2;
    const angleMatchBefore = ((await cssOutput.textContent()) ?? '').match(/from ([^ ]+)/)?.[1];
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: mtCx, y: mtCy, id: 71 }],
    });
    await page.waitForTimeout(30);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: mtCx + 14, y: mtCy, id: 71 }],
    });
    // Secondary finger touches Start Angle handle and moves far
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: mtCx + 14, y: mtCy, id: 71 },
        { x: mtAx, y: mtAy, id: 72 },
      ],
    });
    await page.waitForTimeout(30);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: mtCx + 22, y: mtCy, id: 71 },
        { x: rcx - 60, y: rcy + 60, id: 72 },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [{ x: mtCx + 22, y: mtCy, id: 71 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    // Start angle MUST remain unchanged by 2nd finger
    await expect(cssOutput).toContainText(`from ${angleMatchBefore}`);

    // 5. Real CDP touch drag on Stop handle (stop-1 crosses 0% -> ~50% + seam clamp test)
    await page.getByTestId('conic-center-reset').click();
    await page.getByTestId('track-add-stop').click(); // adds stop-3 at 50%
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          window.scrollTo(0, 0);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              (
                window as unknown as { __conicTouchDiag: RecordedTouchEvent[] }
              ).__conicTouchDiag.length = 0;
              resolve();
            });
          });
        }),
    );
    const stop1Box = await page.getByTestId('canvas-stop-handle-stop-1').boundingBox();
    const stop3Box = await page.getByTestId('canvas-stop-handle-stop-3').boundingBox();
    if (!stop1Box || !stop3Box) {
      throw new Error('Expected stop-1 and stop-3 handles');
    }
    const s1x = stop1Box.x + stop1Box.width / 2;
    const s1y = stop1Box.y + stop1Box.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: s1x, y: s1y, id: 64, radiusX: 10, radiusY: 10 }],
    });
    // Sweep CW past 180deg (stop-3) to ~240deg relative
    const startAngleDeg = Number(angleMatchBefore?.replace('deg', '') ?? '0');
    for (let i = 1; i <= 18; i += 1) {
      const deg = startAngleDeg + (i / 18) * 230;
      const rad = (deg * Math.PI) / 180;
      await page.waitForTimeout(45);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            x: rcx + Math.sin(rad) * 95,
            y: rcy - Math.cos(rad) * 95,
            id: 64,
            radiusX: 10,
            radiusY: 10,
          },
        ],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const stopDiag = await page.evaluate(
      () => (window as unknown as { __conicTouchDiag: RecordedTouchEvent[] }).__conicTouchDiag,
    );
    expect(stopDiag.filter((e) => e.type === 'pointercancel')).toHaveLength(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // stop-1 crossed stop-3 (50%), so stop-3 is now first in the list!
    await expect(page.locator('[data-testid^="stop-item-"]').first()).toHaveAttribute(
      'data-testid',
      'stop-item-stop-3',
    );

    // 6. Normal scrolling works outside controls and when guide is hidden
    const stageBox = await page.getByTestId('canvas-stage').boundingBox();
    if (!stageBox) {
      throw new Error('Expected stage box');
    }
    const cornerX = stageBox.x + 12;
    const cornerY = stageBox.y + stageBox.height - 12;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: cornerX, y: cornerY, id: 65 }],
    });
    for (let i = 1; i <= 8; i += 1) {
      await page.waitForTimeout(16);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: cornerX, y: cornerY - i * 10, id: 65 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId('canvas-guide-toggle').click();
    const midX = stageBox.x + stageBox.width / 2;
    const midY = stageBox.y + stageBox.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: midX, y: midY, id: 66 }],
    });
    for (let i = 1; i <= 8; i += 1) {
      await page.waitForTimeout(16);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: midX, y: midY - i * 10, id: 66 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });

  test('renders Conic Inspector, 4 full-width mobile tabs, and all aspect ratios with zero horizontal overflow', async ({
    page,
  }) => {
    for (const width of [375, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/');
      await page.getByTestId('kind-btn-conic').click();

      // Verify >= 44px touch targets on Conic Inspector controls
      for (const id of ['conic-angle-unit-deg', 'conic-angle-unit-rad', 'conic-center-reset']) {
        const box = await page.getByTestId(id).boundingBox();
        if (!box) {
          throw new Error(`Expected bounding box for ${id}`);
        }
        expect(box.height).toBeGreaterThanOrEqual(43.5);
      }

      // Check all 4 aspect ratios & all 4 mobile tabs for zero horizontal overflow
      for (const ratio of ['1:1', '4:3', '16:9', '9:16'] as const) {
        await page.getByTestId(`canvas-ratio-${ratio}`).click();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(1);
      }

      for (const tab of ['gradient', 'stops', 'color', 'css'] as const) {
        await page.getByTestId(`mobile-tab-${tab}`).click();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(1);
      }
    }
  });
});

test.describe('Conic responsive foldable & desktop aspect ratios', () => {
  test('renders cleanly across 680px and 1280px viewports and all aspect ratios with zero overflow', async ({
    page,
  }) => {
    for (const vp of [
      { width: 680, height: 840 },
      { width: 1280, height: 860 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await page.getByTestId('kind-btn-conic').click();
      await expect(page.getByTestId('conic-canvas-guide')).toBeVisible();

      for (const ratio of ['1:1', '4:3', '16:9', '9:16'] as const) {
        await page.getByTestId(`canvas-ratio-${ratio}`).click();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(1);
      }
    }
  });
});
