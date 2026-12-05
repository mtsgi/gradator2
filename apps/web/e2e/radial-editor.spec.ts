import { expect, test } from '@playwright/test';

interface RecordedTouchEvent {
  readonly type: string;
  readonly targetTestId: string | null;
  readonly scrollY: number;
}

test.describe('Gradator 2 radial-gradient interactive editor', () => {
  test('switches Linear <-> Radial preserving shared stops/repeating/selection, per-kind geometry, and zero layout shift', async ({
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

    // Switch to Radial -> explicit ellipse farthest-corner at 50% 50%, stops/repeating/selection preserved
    await page.getByTestId('kind-btn-radial').click();
    await expect(page.getByTestId('kind-btn-radial')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('radial-canvas-guide')).toBeVisible();
    await expect(page.getByTestId('linear-canvas-guide')).toHaveCount(0);
    await expect(cssOutput).toHaveText(
      'background-image: repeating-radial-gradient(ellipse farthest-corner at 50% 50%, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);',
    );
    await expect(page.getByTestId('gradient-preview')).toHaveCSS(
      'background-image',
      /repeating-radial-gradient\(/,
    );
    await expect(page.getByTestId('stop-track-fill')).toHaveCSS(
      'background-image',
      /repeating-linear-gradient\(90deg,/,
    );
    await expect(page.getByTestId('stop-item-stop-3')).toHaveAttribute('data-selected', 'true');

    // Zero layout shift of preview box when switching Linear -> Radial or toggling guide OFF
    const previewBoxRadial = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!previewBoxRadial) {
      throw new Error('Expected radial preview box');
    }
    expect(Math.abs(previewBoxRadial.x - previewBoxBefore.x)).toBeLessThan(0.5);
    expect(Math.abs(previewBoxRadial.y - previewBoxBefore.y)).toBeLessThan(0.5);
    expect(Math.abs(previewBoxRadial.width - previewBoxBefore.width)).toBeLessThan(0.5);
    expect(Math.abs(previewBoxRadial.height - previewBoxBefore.height)).toBeLessThan(0.5);

    await page.getByTestId('canvas-guide-toggle').click();
    await expect(page.getByTestId('radial-canvas-guide')).toHaveCount(0);
    const previewBoxGuideOff = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!previewBoxGuideOff) {
      throw new Error('Expected preview box with guide off');
    }
    expect(Math.abs(previewBoxGuideOff.width - previewBoxRadial.width)).toBeLessThan(0.5);
    await page.getByTestId('canvas-guide-toggle').click();

    // Edit Radial geometry: Circle + closest-side + center 25% 75%
    await page.getByTestId('radial-shape-circle').click();
    await page.getByRole('combobox', { name: 'Radial サイズ方式' }).click();
    await page.getByRole('option', { name: /closest-side/ }).click();
    const centerXInput = page.getByRole('spinbutton', { name: '中心 X 位置' });
    const centerYInput = page.getByRole('spinbutton', { name: '中心 Y 位置' });
    await centerXInput.fill('25');
    await centerXInput.press('Enter');
    await centerYInput.fill('75');
    await centerYInput.press('Enter');
    await expect(cssOutput).toContainText('circle closest-side at 25% 75%');

    // Switch back to Linear -> restores 45deg with shared stops & repeating
    await page.getByTestId('kind-btn-linear').click();
    await expect(cssOutput).toHaveText(
      'background-image: repeating-linear-gradient(45deg, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);',
    );

    // Edit stop-3 in Linear (50% -> 30%) then switch back to Radial -> restores saved Radial geometry + updated stops
    const stop2PosInput = page.getByRole('spinbutton', { name: 'ストップ 2 の位置' });
    await stop2PosInput.fill('30');
    await stop2PosInput.press('Enter');
    await page.getByTestId('kind-btn-radial').click();
    await expect(cssOutput).toHaveText(
      'background-image: repeating-radial-gradient(circle closest-side at 25% 75%, rgb(56 189 248) 0%, rgb(56 189 248) 30%, rgb(139 92 246) 100%);',
    );
  });

  test('supports Inspector 4 Extents, Custom Circle/Ellipse units, Circle <-> Ellipse conversion, numeric precision, and center out-of-bounds/reset', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByTestId('kind-btn-radial').click();

    const cssOutput = page.getByTestId('gradient-css');
    const sizeSelect = page.getByRole('combobox', { name: 'Radial サイズ方式' });

    // Cycle all 4 extents
    for (const extent of [
      'closest-corner',
      'farthest-side',
      'closest-side',
      'farthest-corner',
    ] as const) {
      await sizeSelect.click();
      await page.getByRole('option', { name: new RegExp(extent) }).click();
      await expect(cssOutput).toContainText(`ellipse ${extent} at 50% 50%`);
    }

    // Switch to Custom on 1:1 farthest-corner -> 70.71% 70.71%
    await sizeSelect.click();
    await page.getByRole('option', { name: /Custom/ }).click();
    await expect(page.getByTestId('radial-custom-ellipse')).toBeVisible();
    await expect(cssOutput).toContainText('ellipse 70.71% 70.71% at 50% 50%');

    // Fractional precision on X radius + per-axis % -> px conversion leaves Y in %
    const radiusXInput = page.getByRole('spinbutton', { name: 'X 半径' });
    await radiusXInput.fill('42.25');
    await radiusXInput.press('Enter');
    await expect(cssOutput).toContainText('ellipse 42.25% 70.71% at 50% 50%');

    await page.getByTestId('radial-radius-x-unit-px').click();
    await expect(cssOutput).toContainText(/ellipse \d+(\.\d+)?px 70\.71% at 50% 50%/);

    // Switch Ellipse Custom (50% 50% on 16:9) -> Circle Custom (arithmetic mean px) -> Ellipse Custom (duplicate px)
    await page.getByTestId('canvas-ratio-16:9').click();
    await page.getByTestId('radial-radius-x-unit-percent').click();
    await radiusXInput.fill('50');
    await radiusXInput.press('Enter');
    const radiusYInput = page.getByRole('spinbutton', { name: 'Y 半径' });
    await radiusYInput.fill('50');
    await radiusYInput.press('Enter');
    await expect(cssOutput).toContainText('ellipse 50% 50% at 50% 50%');

    const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!previewBox) {
      throw new Error('Expected 16:9 preview box');
    }
    const expectedMeanPx = Math.round((previewBox.width * 0.5 + previewBox.height * 0.5) / 2);

    await page.getByTestId('radial-shape-circle').click();
    await expect(page.getByTestId('radial-custom-circle')).toBeVisible();
    const cssAfterCircle = (await cssOutput.textContent()) ?? '';
    const circleMatch = cssAfterCircle.match(/circle (\d+)px at 50% 50%/);
    expect(circleMatch).not.toBeNull();
    expect(Math.abs(Number(circleMatch![1]) - expectedMeanPx)).toBeLessThanOrEqual(1);

    // Circle -> Ellipse duplicates exact px to both axes
    await page.getByTestId('radial-shape-ellipse').click();
    await expect(cssOutput).toContainText(`ellipse ${circleMatch![1]}px ${circleMatch![1]}px`);

    // Out-of-bounds center numeric input (-25%, 125%) is preserved validly; Reset restores 50% 50%
    const centerXInput = page.getByRole('spinbutton', { name: '中心 X 位置' });
    const centerYInput = page.getByRole('spinbutton', { name: '中心 Y 位置' });
    await centerXInput.fill('-25');
    await centerXInput.press('Enter');
    await centerYInput.fill('125');
    await centerYInput.press('Enter');
    await expect(cssOutput).toContainText('at -25% 125%');

    await page.getByTestId('radial-center-reset').click();
    await expect(cssOutput).toContainText('at 50% 50%');
    await expect(page.getByTestId('radial-center-reset')).toBeDisabled();
  });

  test('supports Interactive Canvas Center drag, Extent -> Custom transition/cancel, 0% Stop disjointness, pin flip, zero-radius recovery, clamped pull-in, resize termination, and Repeating ring', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.getByTestId('kind-btn-radial').click();

    const cssOutput = page.getByTestId('gradient-css');
    const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
    const centerBox = await page.getByTestId('canvas-radial-center-handle').boundingBox();
    const stop1Box = await page.getByTestId('canvas-stop-handle-stop-1').boundingBox();
    const radiusXBox = await page.getByTestId('canvas-radial-radius-x-handle').boundingBox();
    const radiusYBox = await page.getByTestId('canvas-radial-radius-y-handle').boundingBox();
    if (!previewBox || !centerBox || !stop1Box || !radiusXBox || !radiusYBox) {
      throw new Error('Expected all initial radial Canvas handle boxes');
    }

    // 1. Center handle & 0% Stop handle are strictly disjoint (>= 36px separation)
    const centerPt = {
      x: centerBox.x + centerBox.width / 2,
      y: centerBox.y + centerBox.height / 2,
    };
    const stop1Pt = { x: stop1Box.x + stop1Box.width / 2, y: stop1Box.y + stop1Box.height / 2 };
    expect(Math.hypot(centerPt.x - stop1Pt.x, centerPt.y - stop1Pt.y)).toBeGreaterThanOrEqual(36);

    // 2. Bare pointerdown + pointerup on Radius X handle MUST NOT convert Extent -> Custom
    const rxPt = {
      x: radiusXBox.x + radiusXBox.width / 2,
      y: radiusXBox.y + radiusXBox.height / 2,
    };
    await page.mouse.move(rxPt.x, rxPt.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(cssOutput).toContainText('ellipse farthest-corner at 50% 50%');

    // 3. Dragging Radius X from Extent converts smoothly to Custom & pointercancel restores Extent!
    const radiusXHandle = page.getByTestId('canvas-radial-radius-x-handle');
    await radiusXHandle.evaluate(
      (el, coords) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 301,
            pointerType: 'mouse',
            button: 0,
            clientX: coords.x,
            clientY: coords.y,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId: 301,
            pointerType: 'mouse',
            shiftKey: true,
            clientX: coords.x + 50,
            clientY: coords.y,
          }),
        );
      },
      { x: rxPt.x, y: rxPt.y },
    );
    // X snapped to 5% multiple while untouched Y stays at 70.71%
    await expect(cssOutput).toContainText(/ellipse \d*?[05]% 70\.71% at 50% 50%/);

    await radiusXHandle.evaluate((el) => {
      el.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId: 301,
          pointerType: 'mouse',
        }),
      );
    });
    await expect(cssOutput).toContainText('ellipse farthest-corner at 50% 50%');

    // 4. Center 2-axis drag with Shift snap & pointercancel rollback, then keyboard + Home reset
    const centerHandle = page.getByTestId('canvas-radial-center-handle');
    await centerHandle.evaluate(
      (el, coords) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 302,
            pointerType: 'mouse',
            button: 0,
            clientX: coords.x,
            clientY: coords.y,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId: 302,
            pointerType: 'mouse',
            shiftKey: true,
            clientX: coords.x + coords.dx,
            clientY: coords.y - coords.dy,
          }),
        );
      },
      {
        x: centerPt.x,
        y: centerPt.y,
        dx: previewBox.width * 0.2,
        dy: previewBox.height * 0.15,
      },
    );
    await expect(cssOutput).toContainText('at 70% 35%');

    await centerHandle.evaluate((el) => {
      el.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId: 302,
          pointerType: 'mouse',
        }),
      );
    });
    await expect(cssOutput).toContainText('at 50% 50%');

    await centerHandle.focus();
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('ArrowDown');
    await expect(cssOutput).toContainText('at 55% 51%');
    await page.keyboard.press('Home');
    await expect(cssOutput).toContainText('at 50% 50%');

    // 5. Commit Radius X and Radius Y drags independently
    await page.mouse.move(rxPt.x, rxPt.y);
    await page.mouse.down();
    await page.mouse.move(rxPt.x + 40, rxPt.y, { steps: 5 });
    await page.mouse.up();
    await expect(cssOutput).toContainText(/ellipse \d+% 70\.71% at 50% 50%/);

    const ryBox2 = await page.getByTestId('canvas-radial-radius-y-handle').boundingBox();
    if (!ryBox2) {
      throw new Error('Expected Y radius handle box');
    }
    const ryPt = { x: ryBox2.x + ryBox2.width / 2, y: ryBox2.y + ryBox2.height / 2 };
    await page.mouse.move(ryPt.x, ryPt.y);
    await page.mouse.down();
    await page.mouse.move(ryPt.x, ryPt.y + 40, { steps: 5 });
    await page.mouse.up();
    await expect(cssOutput).not.toContainText('70.71%');

    // 6. Zero-radius Circle restricts Canvas Stop editing, keeps CSS preview, and recovers via radius handle drag!
    await page.getByTestId('radial-shape-circle').click();
    const circleRadiusInput = page.getByRole('spinbutton', { name: '円の半径' });
    await circleRadiusInput.fill('0');
    await circleRadiusInput.press('Enter');
    await expect(cssOutput).toContainText('circle 0px at 50% 50%');
    await expect(page.getByTestId('canvas-radial-status')).toContainText('半径が 0');
    await expect(page.getByTestId('canvas-stop-handle-stop-1')).toHaveCount(0);

    // Drag X radius handle leftward by 60px from 0px (rendered on min-stem) -> recovers cleanly to ~60px with zero jump!
    const zeroRxBox = await page.getByTestId('canvas-radial-radius-x-handle').boundingBox();
    if (!zeroRxBox) {
      throw new Error('Expected zero-radius X handle box');
    }
    await expect(page.getByTestId('canvas-radial-radius-x-handle')).toHaveAttribute(
      'data-min-stem',
      'true',
    );
    const zrx = zeroRxBox.x + zeroRxBox.width / 2;
    const zry = zeroRxBox.y + zeroRxBox.height / 2;
    await page.mouse.move(zrx, zry);
    await page.mouse.down();
    await page.mouse.move(zrx - 60, zry, { steps: 6 });
    await page.mouse.up();
    await expect(cssOutput).toContainText(/circle (5[89]|6[012])px at 50% 50%/);
    await expect(page.getByTestId('canvas-stop-handle-stop-1')).toBeVisible();

    // 7. Clamped huge radius pulls inward smoothly via relative delta without jump
    await circleRadiusInput.fill('600');
    await circleRadiusInput.press('Enter');
    await expect(page.getByTestId('canvas-radial-radius-x-handle')).toHaveAttribute(
      'data-clamped',
      'true',
    );
    const clampedRxBox = await page.getByTestId('canvas-radial-radius-x-handle').boundingBox();
    if (!clampedRxBox) {
      throw new Error('Expected clamped X handle box');
    }
    const crx = clampedRxBox.x + clampedRxBox.width / 2;
    const cry = clampedRxBox.y + clampedRxBox.height / 2;
    await page.mouse.move(crx, cry);
    await page.mouse.down();
    await page.mouse.move(crx + 50, cry, { steps: 5 });
    await page.mouse.up();
    await expect(cssOutput).toContainText(/circle 5(4[89]|5[012])px at 50% 50%/);

    // 8. Bottom stage clamping triggers automatic Stop pin upward flip, and off-stage center shows status notice
    await circleRadiusInput.fill('80');
    await circleRadiusInput.press('Enter');
    const stageBoxForPin = await page.getByTestId('canvas-stage').boundingBox();
    const previewBoxForPin = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!stageBoxForPin || !previewBoxForPin) {
      throw new Error('Expected stage and preview boxes for pin-flip test');
    }
    const nearBottomLocalY = stageBoxForPin.y + stageBoxForPin.height - 20 - previewBoxForPin.y;
    const nearBottomCenterYPct = Math.round((nearBottomLocalY / previewBoxForPin.height) * 100);
    const centerYInput = page.getByRole('spinbutton', { name: '中心 Y 位置' });
    await centerYInput.fill(String(nearBottomCenterYPct));
    await centerYInput.press('Enter');
    await expect(page.getByTestId('canvas-stop-handle-stop-1')).toHaveAttribute(
      'data-pin-direction',
      'up',
    );

    // Pushing center completely outside stage restricts Canvas handles and shows status notice
    await centerYInput.fill('165');
    await centerYInput.press('Enter');
    await expect(page.getByTestId('canvas-radial-status')).toContainText('表示範囲外');
    await expect(page.getByTestId('canvas-stop-handle-stop-1')).toHaveCount(0);

    // Reset back to center for Stop ray tap-to-add & Repeating ring verification
    await page.getByTestId('radial-center-reset').click();
    await circleRadiusInput.fill('100');
    await circleRadiusInput.press('Enter');

    const hitLine = page.getByTestId('canvas-radial-stop-hit-line');
    const hitBox = await hitLine.boundingBox();
    if (!hitBox) {
      throw new Error('Expected radial stop ray hit-line box');
    }
    // Click middle of ray -> adds stop-3 around ~55-65%
    await page.mouse.click(hitBox.x + hitBox.width * 0.5, hitBox.y + hitBox.height / 2);
    await expect(page.locator('[data-testid^="stop-item-"]')).toHaveCount(3);

    // Enable Repeating and pull last stop (100%) to 75% -> repeating period & concentric ring render
    await page.getByRole('switch', { name: 'Repeating を有効にする' }).click();
    const lastStopInput = page.getByRole('spinbutton', { name: 'ストップ 3 の位置' });
    await lastStopInput.click();
    await lastStopInput.selectText();
    await page.keyboard.type('75');
    await page.keyboard.press('Enter');
    await expect(cssOutput).toContainText('75%);');
    await expect(page.getByTestId('canvas-repeating-period')).toBeVisible();
    await expect(page.getByTestId('canvas-radial-repeating-ring')).toBeVisible();
    await expect(cssOutput).toContainText('repeating-radial-gradient(');

    // 9. Mid-drag viewport resize safely terminates active gesture without leaving stuck state
    const centerBox3 = await page.getByTestId('canvas-radial-center-handle').boundingBox();
    if (!centerBox3) {
      throw new Error('Expected center box before resize');
    }
    await page.mouse.move(
      centerBox3.x + centerBox3.width / 2,
      centerBox3.y + centerBox3.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      centerBox3.x + centerBox3.width / 2 + 25,
      centerBox3.y + centerBox3.height / 2,
      {
        steps: 3,
      },
    );
    await page.setViewportSize({ width: 1024, height: 860 });
    await page.waitForTimeout(100);
    await page.mouse.up();
    // Subsequent drag after resize works normally
    const centerBox4 = await page.getByTestId('canvas-radial-center-handle').boundingBox();
    if (!centerBox4) {
      throw new Error('Expected center box after resize');
    }
    const cssAfterResize = (await cssOutput.textContent()) ?? '';
    await page.mouse.move(
      centerBox4.x + centerBox4.width / 2,
      centerBox4.y + centerBox4.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      centerBox4.x + centerBox4.width / 2 - 20,
      centerBox4.y + centerBox4.height / 2,
      {
        steps: 4,
      },
    );
    await page.mouse.up();
    await expect(cssOutput).not.toHaveText(cssAfterResize);
  });
});

test.describe('Mobile Radial real CDP touch drag, crossing, cancel, multi-touch, 44px hit targets, and scrolling', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test('verifies >=44px touch targets and sustains multi-second CDP touch drags on Center, Radius (Extent->Custom), and Stop crossing without scroll takeover or pointercancel', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('kind-btn-radial').tap();
    // Open Color tab so document is vertically scrollable while Canvas + StopTrack remain visible
    await page.getByTestId('mobile-tab-color').tap();
    const isScrollable = await page.evaluate(
      () => document.documentElement.scrollHeight > window.innerHeight + 180,
    );
    expect(isScrollable).toBe(true);

    // Coarse pointer Canvas handles must meet >= 44px diameter touch target
    for (const handleId of [
      'canvas-radial-center-handle',
      'canvas-radial-radius-x-handle',
      'canvas-radial-radius-y-handle',
      'canvas-stop-handle-stop-1',
    ]) {
      const box = await page.getByTestId(handleId).boundingBox();
      if (!box) {
        throw new Error(`Expected mobile handle box for ${handleId}`);
      }
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }

    await page.evaluate(() => {
      window.scrollTo(0, 0);
      const log: RecordedTouchEvent[] = [];
      (window as unknown as { __radialTouchDiag: RecordedTouchEvent[] }).__radialTouchDiag = log;
      for (const type of [
        'gotpointercapture',
        'lostpointercapture',
        'pointercancel',
        'pointerup',
        'scroll',
      ]) {
        window.addEventListener(
          type,
          (event) => {
            const target = event.target instanceof Element ? event.target : null;
            log.push({
              type,
              targetTestId: target?.getAttribute('data-testid') ?? null,
              scrollY: Math.round(window.scrollY),
            });
          },
          { capture: true, passive: true },
        );
      }
    });

    const cdp = await page.context().newCDPSession(page);

    // 1. Long (~1.2s) real CDP touch drag on Center handle moving upward (scrollable direction) + lateral drift
    const centerBox = await page.getByTestId('canvas-radial-center-handle').boundingBox();
    if (!centerBox) {
      throw new Error('Expected mobile center handle box');
    }
    const cx = centerBox.x + centerBox.width / 2;
    const cy = centerBox.y + centerBox.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: cx, y: cy, id: 41, radiusX: 10, radiusY: 10 }],
    });
    for (let i = 1; i <= 24; i += 1) {
      const t = i / 24;
      await page.waitForTimeout(50);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: cx - 30 * t, y: cy - 35 * t, id: 41, radiusX: 10, radiusY: 10 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);

    const centerLog = await page.evaluate(() => {
      const w = window as unknown as { __radialTouchDiag: RecordedTouchEvent[] };
      const copy = [...w.__radialTouchDiag];
      w.__radialTouchDiag.length = 0;
      return copy;
    });
    expect(centerLog.filter((item) => item.type === 'pointercancel')).toEqual([]);
    expect(centerLog.filter((item) => item.type === 'scroll')).toEqual([]);
    expect(
      centerLog.some(
        (item) => item.type === 'gotpointercapture' && item.targetTestId === 'radial-canvas-guide',
      ),
    ).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await page.getByTestId('mobile-tab-css').tap();
    const cssOutput = page.getByTestId('gradient-css');
    await expect(cssOutput).not.toContainText('at 50% 50%');
    await expect(cssOutput).toContainText('ellipse farthest-corner at ');

    // 2. Real CDP touch drag on Radius X handle (Extent -> Custom) + vertical drift
    await page.getByTestId('mobile-tab-color').tap();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      (window as unknown as { __radialTouchDiag: RecordedTouchEvent[] }).__radialTouchDiag.length =
        0;
    });
    const rxBox = await page.getByTestId('canvas-radial-radius-x-handle').boundingBox();
    if (!rxBox) {
      throw new Error('Expected mobile radius X handle box');
    }
    const rxx = rxBox.x + rxBox.width / 2;
    const rxy = rxBox.y + rxBox.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: rxx, y: rxy, id: 42, radiusX: 10, radiusY: 10 }],
    });
    for (let i = 1; i <= 20; i += 1) {
      const t = i / 20;
      await page.waitForTimeout(50);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: rxx + 35 * t, y: rxy - 30 * t, id: 42, radiusX: 10, radiusY: 10 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);

    const radiusLog = await page.evaluate(() => {
      const w = window as unknown as { __radialTouchDiag: RecordedTouchEvent[] };
      const copy = [...w.__radialTouchDiag];
      w.__radialTouchDiag.length = 0;
      return copy;
    });
    expect(radiusLog.filter((item) => item.type === 'pointercancel')).toEqual([]);
    expect(radiusLog.filter((item) => item.type === 'scroll')).toEqual([]);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await page.getByTestId('mobile-tab-css').tap();
    await expect(cssOutput).not.toContainText('farthest-corner');
    await expect(cssOutput).toContainText(/radial-gradient\(ellipse \d+% \d+(\.\d+)?% at /);

    // 3. Real CDP touchCancel rollback during Extent -> Custom radius drag + multi-touch + outside scrolling
    await page.getByTestId('mobile-tab-gradient').tap();
    await page.getByTestId('radial-center-reset').tap();
    await page.getByRole('combobox', { name: 'Radial サイズ方式' }).tap();
    await page.getByRole('option', { name: /farthest-corner/ }).tap();
    await page.getByTestId('mobile-tab-color').tap();
    await page.evaluate(() => window.scrollTo(0, 0));

    const rxBoxCancel = await page.getByTestId('canvas-radial-radius-x-handle').boundingBox();
    if (!rxBoxCancel) {
      throw new Error('Expected radius X handle before touchCancel');
    }
    const rcx = rxBoxCancel.x + rxBoxCancel.width / 2;
    const rcy = rxBoxCancel.y + rxBoxCancel.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: rcx, y: rcy, id: 43 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: rcx + 30, y: rcy, id: 43 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchCancel',
      touchPoints: [],
    });
    await page.waitForTimeout(60);
    await expect(cssOutput).toContainText('ellipse farthest-corner at 50% 50%');

    // 3b. Real CDP multi-touch isolation: secondary finger on Y radius does NOT hijack Center drag or convert Extent
    const cBoxMt = await page.getByTestId('canvas-radial-center-handle').boundingBox();
    const ryBoxMt = await page.getByTestId('canvas-radial-radius-y-handle').boundingBox();
    if (!cBoxMt || !ryBoxMt) {
      throw new Error('Expected center and Y radius boxes for multi-touch');
    }
    const mtCx = cBoxMt.x + cBoxMt.width / 2;
    const mtCy = cBoxMt.y + cBoxMt.height / 2;
    const mtRyx = ryBoxMt.x + ryBoxMt.width / 2;
    const mtRyy = ryBoxMt.y + ryBoxMt.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: mtCx, y: mtCy, id: 51 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: mtCx + 10, y: mtCy, id: 51 }],
    });
    // Secondary finger presses & drags Y radius while primary finger keeps dragging Center
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: mtCx + 10, y: mtCy, id: 51 },
        { x: mtRyx, y: mtRyy, id: 52 },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: mtCx + 20, y: mtCy, id: 51 },
        { x: mtRyx, y: mtRyy + 30, id: 52 },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [{ x: mtCx + 20, y: mtCy, id: 51 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(60);
    // Extent must remain farthest-corner (2nd finger ignored) while Center moved
    await expect(cssOutput).toContainText('ellipse farthest-corner at ');
    await expect(cssOutput).not.toContainText('at 50% 50%');

    // Reset center back to 50% 50% before Stop crossing
    await page.getByTestId('mobile-tab-gradient').tap();
    await page.getByTestId('radial-center-reset').tap();
    await page.getByTestId('mobile-tab-color').tap();

    // 4. Real CDP touch Stop crossing on Radial Canvas (stop-1 0% crosses stop-3 50% to ~80%)
    await page.getByTestId('track-add-stop').tap();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          window.scrollTo(0, 0);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              (
                window as unknown as { __radialTouchDiag: RecordedTouchEvent[] }
              ).__radialTouchDiag.length = 0;
              resolve();
            });
          });
        }),
    );
    const s1Box = await page.getByTestId('canvas-stop-handle-stop-1').boundingBox();
    const s2Box = await page.getByTestId('canvas-stop-handle-stop-2').boundingBox();
    if (!s1Box || !s2Box) {
      throw new Error('Expected stop-1 and stop-2 boxes');
    }
    const s1x = s1Box.x + s1Box.width / 2;
    const s1y = s1Box.y + s1Box.height / 2;
    const s2x = s2Box.x + s2Box.width / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: s1x, y: s1y, id: 44, radiusX: 10, radiusY: 10 }],
    });
    for (let i = 1; i <= 20; i += 1) {
      const t = i / 20;
      await page.waitForTimeout(40);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            x: s1x + (s2x - s1x) * 0.8 * t,
            y: s1y - 25 * t,
            id: 44,
            radiusX: 10,
            radiusY: 10,
          },
        ],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);

    const stopCrossLog = await page.evaluate(
      () => (window as unknown as { __radialTouchDiag: RecordedTouchEvent[] }).__radialTouchDiag,
    );
    expect(stopCrossLog.filter((item) => item.type === 'pointercancel')).toEqual([]);
    expect(stopCrossLog.filter((item) => item.type === 'scroll')).toEqual([]);
    await page.getByTestId('mobile-tab-css').tap();
    await expect(cssOutput).toContainText(
      /50%, rgb\(56 189 248\) (7\d|8\d)%, rgb\(139 92 246\) 100%/,
    );

    // 5. Outside-control empty area swipe and Guide-hidden center swipe scroll the page normally
    await page.getByTestId('mobile-tab-color').tap();
    const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!previewBox) {
      throw new Error('Expected mobile preview box');
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    const emptyX = previewBox.x + 16;
    const emptyY = previewBox.y + 16;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: emptyX, y: emptyY, id: 45 }],
    });
    for (let i = 1; i <= 15; i += 1) {
      await page.waitForTimeout(20);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: emptyX, y: emptyY - i * 8, id: 45 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(60);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(40);

    // With Guide hidden, swiping directly over center scrolls normally
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId('canvas-guide-toggle').tap();
    await expect(page.getByTestId('radial-canvas-guide')).toHaveCount(0);
    const midX = previewBox.x + previewBox.width / 2;
    const midY = previewBox.y + previewBox.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: midX, y: midY, id: 46 }],
    });
    for (let i = 1; i <= 15; i += 1) {
      await page.waitForTimeout(20);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: midX, y: midY - i * 8, id: 46 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(60);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(40);
  });
});

test.describe('Radial responsive layouts (375px / 390px / 680px / 1280px) & all 4 aspect ratios', () => {
  for (const width of [375, 390] as const) {
    test.describe(`Mobile Radial ${width}px`, () => {
      test.use({
        viewport: { width, height: width === 375 ? 667 : 844 },
        hasTouch: true,
        isMobile: true,
      });

      test('renders Radial Inspector & 4 full-width tabs with zero overflow and >=44px touch targets', async ({
        page,
      }) => {
        await page.goto('/');
        await page.getByTestId('kind-btn-radial').tap();

        // Switch to Custom Ellipse to verify all inputs & unit toggles fit cleanly at 375px/390px
        await page.getByRole('combobox', { name: 'Radial サイズ方式' }).tap();
        await page.getByRole('option', { name: /Custom/ }).tap();
        await expect(page.getByTestId('radial-custom-ellipse')).toBeVisible();

        for (const ratio of ['1:1', '4:3', '16:9', '9:16'] as const) {
          await page.getByTestId(`canvas-ratio-${ratio}`).tap();
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth,
          );
          expect(overflow).toBe(false);
        }

        // Verify touch targets >= 44px on Radial controls
        for (const testId of [
          'kind-btn-radial',
          'radial-shape-ellipse',
          'radial-shape-circle',
          'radial-center-reset',
          'radial-radius-x-unit-percent',
          'radial-radius-x-unit-px',
        ]) {
          const box = await page.getByTestId(testId).boundingBox();
          if (!box) {
            throw new Error(`Expected boundingBox for ${testId}`);
          }
          expect(box.height).toBeGreaterThanOrEqual(44);
        }

        // Full-width 4 mobile tabs check
        const tabsBox = await page.getByTestId('mobile-tabs').boundingBox();
        if (!tabsBox) {
          throw new Error('Expected mobile-tabs box');
        }
        for (const tabId of ['gradient', 'stops', 'color', 'css'] as const) {
          await page.getByTestId(`mobile-tab-${tabId}`).tap();
          const panelWidth = await page.evaluate((id) => {
            const panel = document.getElementById(`mobile-panel-${id}`);
            return panel ? panel.getBoundingClientRect().width : 0;
          }, tabId);
          expect(Math.abs(panelWidth - tabsBox.width)).toBeLessThanOrEqual(1);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
          ).toBe(false);
        }
      });
    });
  }

  test('renders cleanly at foldable intermediate (680px) and desktop (1280px)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 680, height: 900 });
    await page.goto('/');
    await page.getByTestId('kind-btn-radial').click();
    await page.getByRole('combobox', { name: 'Radial サイズ方式' }).click();
    await page.getByRole('option', { name: /Custom/ }).click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);

    await page.setViewportSize({ width: 1280, height: 860 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
  });
});
