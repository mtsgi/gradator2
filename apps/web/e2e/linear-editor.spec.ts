import { expect, test } from '@playwright/test';

test.describe('Gradator 2 linear-gradient editor MVP', () => {
  test('renders initial workspace, toggles aspect ratios and guide without mutating CSS or preview geometry', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto('/');

    const cssOutput = page.getByTestId('gradient-css');
    const initialCss =
      'background-image: linear-gradient(135deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%);';
    await expect(cssOutput).toHaveText(initialCss);

    // Header GitHub link exists and Radial/Conic are disabled
    const githubLink = page.getByRole('link', { name: /GitHub/ });
    await expect(githubLink).toHaveAttribute('href', 'https://github.com/mtsgi/gradator2');
    await expect(page.getByTestId('kind-btn-linear')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('kind-btn-radial')).toBeDisabled();
    await expect(page.getByTestId('kind-btn-conic')).toBeDisabled();

    // Default aspect ratio is 1:1 (square preview) and guide is initially visible
    await expect(page.getByTestId('canvas-ratio-1:1')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('canvas-guide-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('linear-canvas-guide')).toBeVisible();

    const squareBox = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!squareBox) {
      throw new Error('Expected gradient-preview-box boundingBox');
    }
    expect(Math.abs(squareBox.width - squareBox.height)).toBeLessThan(2);

    // Toggling Guide OFF removes SVG overlay WITHOUT moving or resizing preview box or mutating CSS
    await page.getByTestId('canvas-guide-toggle').click();
    await expect(page.getByTestId('canvas-guide-toggle')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('linear-canvas-guide')).toHaveCount(0);
    await expect(cssOutput).toHaveText(initialCss);

    const boxAfterGuideOff = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!boxAfterGuideOff) {
      throw new Error('Expected preview box after guide toggle');
    }
    expect(Math.abs(boxAfterGuideOff.x - squareBox.x)).toBeLessThan(0.5);
    expect(Math.abs(boxAfterGuideOff.y - squareBox.y)).toBeLessThan(0.5);
    expect(Math.abs(boxAfterGuideOff.width - squareBox.width)).toBeLessThan(0.5);
    expect(Math.abs(boxAfterGuideOff.height - squareBox.height)).toBeLessThan(0.5);

    // Re-enable guide and switch aspect ratios (16:9 / 9:16 / 4:3) -> CSS never changes
    await page.getByTestId('canvas-guide-toggle').click();
    await page.getByTestId('canvas-ratio-16:9').click();
    await expect(cssOutput).toHaveText(initialCss);
    const wideBox = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!wideBox) {
      throw new Error('Expected 16:9 preview box');
    }
    expect(wideBox.width / wideBox.height).toBeCloseTo(16 / 9, 1);

    // At 30deg on 16:9, dashed exterior extension lines appear and angle handle stays inside stage
    const angleInput = page.getByRole('spinbutton', { name: 'グラデーション角度' });
    await angleInput.fill('30');
    await angleInput.press('Enter');
    await expect(page.getByTestId('canvas-ext-start')).toBeVisible();
    await expect(page.getByTestId('canvas-ext-end')).toBeVisible();

    const stageBox = await page.getByTestId('canvas-stage').boundingBox();
    const angleHandleBox = await page.getByTestId('canvas-angle-handle').boundingBox();
    if (!stageBox || !angleHandleBox) {
      throw new Error('Expected stage and angle handle boxes');
    }
    expect(angleHandleBox.x + angleHandleBox.width / 2).toBeGreaterThanOrEqual(stageBox.x);
    expect(angleHandleBox.x + angleHandleBox.width / 2).toBeLessThanOrEqual(
      stageBox.x + stageBox.width,
    );
    expect(angleHandleBox.y + angleHandleBox.height / 2).toBeGreaterThanOrEqual(stageBox.y);
    expect(angleHandleBox.y + angleHandleBox.height / 2).toBeLessThanOrEqual(
      stageBox.y + stageBox.height,
    );
  });

  test('supports Interactive Canvas angle drag, Shift snap, pointercancel revert, direction-line add, and stop crossing', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto('/');

    const cssOutput = page.getByTestId('gradient-css');
    const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!previewBox) {
      throw new Error('Expected preview box');
    }
    const cx = previewBox.x + previewBox.width / 2;
    const cy = previewBox.y + previewBox.height / 2;

    // 1. Angle handle drag with pointercancel reverts cleanly to 135deg
    const angleHandle = page.getByTestId('canvas-angle-handle');
    await angleHandle.evaluate(
      (el, coords) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 101,
            pointerType: 'mouse',
            button: 0,
            clientX: coords.cx + 80,
            clientY: coords.cy + 80,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId: 101,
            pointerType: 'mouse',
            clientX: coords.cx,
            clientY: coords.cy - 100,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointercancel', {
            bubbles: true,
            pointerId: 101,
            pointerType: 'mouse',
          }),
        );
      },
      { cx, cy },
    );
    await expect(cssOutput).toContainText('linear-gradient(135deg,');

    // 2. Angle handle drag with Shift snaps to 15deg increments (pointing straight right -> 90deg)
    await angleHandle.evaluate(
      (el, coords) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 102,
            pointerType: 'mouse',
            button: 0,
            clientX: coords.cx + 80,
            clientY: coords.cy + 80,
          }),
        );
        // Slightly off horizontal (~94deg) + Shift -> snaps cleanly to 90deg
        el.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId: 102,
            pointerType: 'mouse',
            shiftKey: true,
            clientX: coords.cx + 120,
            clientY: coords.cy + 8,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            pointerId: 102,
            pointerType: 'mouse',
          }),
        );
      },
      { cx, cy },
    );
    await expect(cssOutput).toHaveText(
      'background-image: linear-gradient(90deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%);',
    );

    // 3. Click empty center of direction line (at 90deg, center = 50%) adds stop-3 at 50% copying stop-1 color
    const hitLine = page.getByTestId('canvas-direction-hit-line');
    await hitLine.evaluate(
      (el, coords) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 103,
            pointerType: 'mouse',
            button: 0,
            clientX: coords.cx,
            clientY: coords.cy,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            pointerId: 103,
            pointerType: 'mouse',
            clientX: coords.cx,
            clientY: coords.cy,
          }),
        );
      },
      { cx, cy },
    );
    await expect(cssOutput).toHaveText(
      'background-image: linear-gradient(90deg, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);',
    );
    await expect(page.getByTestId('canvas-stop-handle-stop-3')).toHaveAttribute(
      'data-selected',
      'true',
    );

    // 4. Drag stop-1 across stop-3 (to ~75%) -> reorders array; pointercancel reverts BOTH position & order
    const stop1Handle = page.getByTestId('canvas-stop-handle-stop-1');
    const target75X = previewBox.x + previewBox.width * 0.75;
    await stop1Handle.evaluate(
      (el, coords) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 104,
            pointerType: 'mouse',
            button: 0,
            clientX: coords.startX,
            clientY: coords.cy,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId: 104,
            pointerType: 'mouse',
            shiftKey: true,
            clientX: coords.targetX,
            clientY: coords.cy,
          }),
        );
      },
      { startX: previewBox.x, targetX: target75X, cy },
    );
    await expect(cssOutput).toHaveText(
      'background-image: linear-gradient(90deg, rgb(56 189 248) 50%, rgb(56 189 248) 75%, rgb(139 92 246) 100%);',
    );

    await stop1Handle.evaluate((el) => {
      el.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId: 104,
          pointerType: 'mouse',
        }),
      );
    });
    await expect(cssOutput).toHaveText(
      'background-image: linear-gradient(90deg, rgb(56 189 248) 0%, rgb(56 189 248) 50%, rgb(139 92 246) 100%);',
    );

    // Commit stop-1 drag across stop-3 to 75% via Shift snap
    await stop1Handle.evaluate(
      (el, coords) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 105,
            pointerType: 'mouse',
            button: 0,
            clientX: coords.startX,
            clientY: coords.cy,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId: 105,
            pointerType: 'mouse',
            shiftKey: true,
            clientX: coords.targetX,
            clientY: coords.cy,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            pointerId: 105,
            pointerType: 'mouse',
          }),
        );
      },
      { startX: previewBox.x, targetX: target75X, cy },
    );
    await expect(cssOutput).toHaveText(
      'background-image: linear-gradient(90deg, rgb(56 189 248) 50%, rgb(56 189 248) 75%, rgb(139 92 246) 100%);',
    );
  });

  test('manages StopTrack, StopList, hard-stop duplicate/reorder, keyboard controls, Repeating, and degenerate warnings', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto('/');

    const cssOutput = page.getByTestId('gradient-css');

    // Delete disabled when only 2 stops exist
    await expect(page.getByTestId('stop-remove-stop-1')).toBeDisabled();
    await expect(page.getByTestId('stop-remove-stop-2')).toBeDisabled();

    // Add stop via Track + 追加 button (selected stop-1@0% -> midpoint 50%)
    await page.getByTestId('track-add-stop').click();
    await expect(cssOutput).toContainText('rgb(56 189 248) 50%');

    // Keyboard adjustment on track handle: ArrowRight (+1%) and Shift+ArrowRight (+5%)
    const trackStop3 = page.getByTestId('track-stop-handle-stop-3');
    await trackStop3.focus();
    await page.keyboard.press('ArrowRight');
    await expect(cssOutput).toContainText('51%');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(cssOutput).toContainText('56%');

    // Duplicate stop-3 creates hard stop (stop-4@56%), edit stop-4 HEX to #ff0000 so order is visible
    await page.getByTestId('stop-duplicate-stop-3').click();
    const hexInput = page.getByRole('textbox', { name: /HEX入力/ });
    await hexInput.fill('#ff0000');
    await hexInput.press('Enter');
    await expect(cssOutput).toContainText('rgb(56 189 248) 56%, rgb(255 0 0) 56%');

    // Same-position reorder ↑ button swaps stop-4 before stop-3
    await page.getByTestId('stop-move-prev-stop-4').click();
    await expect(cssOutput).toContainText('rgb(255 0 0) 56%, rgb(56 189 248) 56%');

    // Overlapping stops at 56% can be individually selected from StopList and stay synced on Canvas & Track
    await page.getByTestId('stop-item-stop-3').click();
    await expect(page.getByTestId('canvas-stop-handle-stop-3')).toHaveAttribute(
      'data-selected',
      'true',
    );
    await expect(page.getByTestId('track-stop-handle-stop-3')).toHaveAttribute(
      'data-selected',
      'true',
    );
    await page.getByTestId('stop-item-stop-4').click();
    await expect(page.getByTestId('canvas-stop-handle-stop-4')).toHaveAttribute(
      'data-selected',
      'true',
    );

    // Pressing Delete inside a numeric/text input must NOT delete the stop
    await hexInput.focus();
    await page.keyboard.press('Delete');
    await expect(page.locator('[data-testid^="stop-item-"]')).toHaveCount(4);

    // Pressing Delete while focused on a track stop handle removes that stop
    await page.getByTestId('track-stop-handle-stop-4').focus();
    await page.keyboard.press('Delete');
    await expect(page.locator('[data-testid^="stop-item-"]')).toHaveCount(3);

    // Remove stop-3 via StopList button -> back to 2 stops, delete disabled again
    await page.getByTestId('stop-remove-stop-3').click();
    await expect(page.locator('[data-testid^="stop-item-"]')).toHaveCount(2);
    await expect(page.getByTestId('stop-remove-stop-1')).toBeDisabled();

    // Decimal position input preserved in CSS (35.5%) + Repeating ON
    const stop2Pos = page.getByRole('spinbutton', { name: 'ストップ 2 の位置' });
    await stop2Pos.fill('35.5');
    await stop2Pos.press('Enter');
    await expect(cssOutput).toContainText('35.5%');

    await page.getByRole('switch', { name: 'Repeating を有効にする' }).click();
    await expect(cssOutput).toHaveText(
      'background-image: repeating-linear-gradient(135deg, rgb(56 189 248) 0%, rgb(139 92 246) 35.5%);',
    );
    await expect(page.getByTestId('track-repeating-period-label')).toContainText('35.5%');
    await expect(page.getByTestId('track-repeating-bracket')).toBeVisible();
    await expect(page.getByTestId('canvas-repeating-period')).toBeVisible();
    await expect(page.getByTestId('stop-track-fill')).toHaveCSS(
      'background-image',
      /repeating-linear-gradient\(90deg,/,
    );

    // Move stop-2 to 0% -> triggers DEGENERATE_REPEATING_INTERVAL warning while copy stays enabled
    await stop2Pos.fill('0');
    await stop2Pos.press('Enter');
    await expect(page.getByTestId('css-warnings')).toContainText('DEGENERATE_REPEATING_INTERVAL');
    await expect(page.getByTestId('panel-copy-css')).toBeEnabled();
  });

  test('preserves permanent color editor guarantees (precision, alpha-only, HEX no-op, HSL hue, HSV black, angle wrap) and Copy CSS modes/fallback', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto('/');

    const cssOutput = page.getByTestId('gradient-css');
    const colorPanel = page.getByTestId('selected-color-panel');

    // 1. Angle dial keyboard + periodic angle wrapping via NumberField (360 -> 0, -15 -> 345, decimal 12.5 preserved)
    const angleDial = page.getByTestId('angle-dial');
    await angleDial.focus();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(cssOutput).toContainText('linear-gradient(150deg,');

    const angleInput = page.getByRole('spinbutton', { name: 'グラデーション角度' });
    await angleInput.fill('360');
    await angleInput.press('Enter');
    await expect(cssOutput).toContainText('linear-gradient(0deg,');

    await angleInput.fill('-15');
    await angleInput.press('Enter');
    await expect(cssOutput).toContainText('linear-gradient(345deg,');

    await angleInput.fill('12.5');
    await angleInput.press('Enter');
    await expect(cssOutput).toContainText('linear-gradient(12.5deg,');

    // 2. Permanent color editor panel: fractional sRGB precision + untouched HEX no-op + alpha-only preservation
    const satSlider = colorPanel.getByRole('slider', { name: /の彩度と明度 彩度$/ });
    const valSlider = colorPanel.getByRole('slider', { name: /の彩度と明度 明度$/ });
    await satSlider.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.value = '50';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await valSlider.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.value = '50';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const cssAfterSv = (await cssOutput.textContent()) ?? '';
    expect(cssAfterSv).toMatch(/rgb\(\d+\.\d+\s+\d+\.\d+\s+\d+\.\d+\)/);

    const hexInput = colorPanel.getByRole('textbox', { name: /HEX入力/ });
    await hexInput.focus();
    await page.keyboard.press('Enter');
    await hexInput.blur();
    await expect(cssOutput).toHaveText(cssAfterSv);

    const alphaSlider = colorPanel.getByRole('slider', { name: /不透明度$/ });
    await alphaSlider.focus();
    await page.keyboard.press('ArrowLeft');
    const rgbMatch = cssAfterSv.match(/rgb\(([^)]+)\)/);
    if (!rgbMatch) {
      throw new Error(`Expected rgb() in CSS: ${cssAfterSv}`);
    }
    await expect(cssOutput).toContainText(`rgb(${rgbMatch[1]} / 0.99)`);

    // Explicit sRGB -> HSL switch + achromatic white preserves explicit hue
    await colorPanel.getByRole('button', { name: 'HSL', exact: true }).click();
    const cssAfterHsl = (await cssOutput.textContent()) ?? '';
    const hslHueMatch = cssAfterHsl.match(/hsl\((\d+(?:\.\d+)?)\s+/);
    if (!hslHueMatch) {
      throw new Error(`Expected hsl() in CSS: ${cssAfterHsl}`);
    }
    await satSlider.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.value = '0';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await valSlider.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.value = '100';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(cssOutput).toContainText(`hsl(${hslHueMatch[1]} 0% 100% / 0.99)`);

    // Switching selected stop syncs HEX & color space cleanly
    await page.getByTestId('stop-item-stop-2').click();
    await expect(page.getByTestId('selected-stop-meta')).toContainText('ストップ 2');
    await expect(hexInput).toHaveValue('#8b5cf6');

    // 3. CSS Output mode toggle (CSS宣言 <-> 関数のみ) & Copy CSS (success + fallback)
    await page.getByTestId('css-mode-function').click();
    const functionCss = (await cssOutput.textContent()) ?? '';
    expect(functionCss.startsWith('linear-gradient(')).toBe(true);
    expect(functionCss.endsWith(';')).toBe(false);

    // Mock Clipboard API success
    await page.evaluate(() => {
      let lastCopied = '';
      Object.defineProperty(window, '__lastCopiedCss', {
        get: () => lastCopied,
        configurable: true,
      });
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text: string) => {
            lastCopied = text;
          },
        },
        configurable: true,
      });
    });

    await page.getByTestId('panel-copy-css').click();
    await expect(page.getByTestId('copy-feedback')).toContainText('コピーしました');
    const copied = await page.evaluate(
      () => (window as unknown as { __lastCopiedCss: string }).__lastCopiedCss,
    );
    expect(copied).toBe(functionCss);

    // Mock Clipboard API failure -> fallback notification & auto-selected CSS text
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async () => {
            throw new Error('Permission denied');
          },
        },
        configurable: true,
      });
    });
    await page.getByTestId('css-mode-declaration').click();
    const declarationCss = (await cssOutput.textContent()) ?? '';
    await page.getByTestId('toolbar-copy-css').click();
    await expect(page.getByTestId('copy-feedback')).toContainText('手動でコピー');
    const selectedText = await page.evaluate(() => window.getSelection()?.toString() ?? '');
    expect(selectedText).toBe(declarationCss);
  });
});

test.describe('Responsive layouts & mobile 4-tab touch experience', () => {
  test('renders tablet intermediate width (820px) without horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 820, height: 1024 });
    await page.goto('/');

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasOverflow).toBe(false);
    await expect(page.getByTestId('mobile-tabs')).toHaveCount(0);
    await expect(page.getByTestId('selected-color-panel')).toBeVisible();
    await expect(page.getByTestId('gradient-css')).toBeVisible();
  });

  test.describe('Mobile 375px viewport with touch', () => {
    test.use({
      viewport: { width: 375, height: 667 },
      hasTouch: true,
      isMobile: true,
    });

    test('switches 4 tabs, jumps from Stops swatch to Color tab, keeps Canvas visible, and handles touch pointercancel', async ({
      page,
    }) => {
      await page.goto('/');

      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(hasOverflow).toBe(false);

      // 4-tab bar is visible and meets 44px touch target height
      const tabs = page.getByTestId('mobile-tabs');
      await expect(tabs).toBeVisible();
      const gradTabBox = await page.getByTestId('mobile-tab-gradient').boundingBox();
      if (!gradTabBox) {
        throw new Error('Expected gradient tab boundingBox');
      }
      expect(gradTabBox.height).toBeGreaterThanOrEqual(44);

      // Switch to Stops tab and tap stop-2 color swatch -> jumps directly to Color tab while Canvas stays visible
      await page.getByTestId('mobile-tab-stops').tap();
      await expect(page.getByTestId('stop-item-stop-2')).toBeVisible();
      await page.getByTestId('stop-swatch-stop-2').tap();

      await expect(page.getByTestId('mobile-tab-color')).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByTestId('selected-color-panel')).toBeVisible();
      await expect(page.getByTestId('selected-stop-meta')).toContainText('ストップ 2');
      await expect(page.getByTestId('gradient-preview')).toBeVisible();

      // Switch to CSS tab to check CSS before touch
      await page.getByTestId('mobile-tab-css').tap();
      const cssOutput = page.getByTestId('gradient-css');
      const cssBefore = (await cssOutput.textContent()) ?? '';

      // Back to Color tab: touch pointercancel on 2D color pad reverts without modifying CSS
      await page.getByTestId('mobile-tab-color').tap();
      const pad = page.getByTestId('color-area-pad');
      const padBox = await pad.boundingBox();
      if (!padBox) {
        throw new Error('Expected color-area-pad box on mobile');
      }

      await pad.evaluate((el, rect) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 301,
            pointerType: 'touch',
            clientX: rect.x + rect.width * 0.2,
            clientY: rect.y + rect.height * 0.2,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId: 301,
            pointerType: 'touch',
            clientX: rect.x + rect.width * 0.9,
            clientY: rect.y + rect.height * 0.9,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointercancel', {
            bubbles: true,
            pointerId: 301,
            pointerType: 'touch',
          }),
        );
      }, padBox);

      await page.getByTestId('mobile-tab-css').tap();
      await expect(cssOutput).toHaveText(cssBefore);

      // Touch drag + pointerup on Canvas angle handle updates CSS cleanly
      const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
      if (!previewBox) {
        throw new Error('Expected mobile preview box');
      }
      const cx = previewBox.x + previewBox.width / 2;
      const cy = previewBox.y + previewBox.height / 2;
      await page.getByTestId('canvas-angle-handle').evaluate(
        (el, coords) => {
          el.dispatchEvent(
            new PointerEvent('pointerdown', {
              bubbles: true,
              pointerId: 302,
              pointerType: 'touch',
              clientX: coords.cx + 60,
              clientY: coords.cy + 60,
            }),
          );
          el.dispatchEvent(
            new PointerEvent('pointermove', {
              bubbles: true,
              pointerId: 302,
              pointerType: 'touch',
              clientX: coords.cx,
              clientY: coords.cy - 80,
            }),
          );
          el.dispatchEvent(
            new PointerEvent('pointerup', {
              bubbles: true,
              pointerId: 302,
              pointerType: 'touch',
            }),
          );
        },
        { cx, cy },
      );

      await expect(cssOutput).toContainText('linear-gradient(0deg,');

      // Still zero horizontal overflow after interactions
      const hasOverflowAfter = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(hasOverflowAfter).toBe(false);
    });
  });
});
