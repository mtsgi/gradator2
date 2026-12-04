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
    await expect(page.getByTestId('kind-btn-radial')).toBeEnabled();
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

    test('separates angle handle and 100% endpoint stop via real hit-testing at initial 135deg on 375px mobile', async ({
      page,
    }) => {
      await page.goto('/');

      const stageBox = await page.getByTestId('canvas-stage').boundingBox();
      const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
      const angleBox = await page.getByTestId('canvas-angle-handle').boundingBox();
      const endStopBox = await page.getByTestId('canvas-stop-handle-stop-2').boundingBox();
      if (!stageBox || !previewBox || !angleBox || !endStopBox) {
        throw new Error('Expected mobile Canvas boxes');
      }

      // Full hit boxes stay inside Canvas stage on 375px mobile at 135deg
      expect(angleBox.x).toBeGreaterThanOrEqual(stageBox.x - 1);
      expect(angleBox.x + angleBox.width).toBeLessThanOrEqual(stageBox.x + stageBox.width + 1);
      expect(angleBox.y).toBeGreaterThanOrEqual(stageBox.y - 1);
      expect(angleBox.y + angleBox.height).toBeLessThanOrEqual(stageBox.y + stageBox.height + 1);

      const cx = previewBox.x + previewBox.width / 2;
      const cy = previewBox.y + previewBox.height / 2;

      // 1. Real pointer drag starting at exact center of angle handle rotates angle without moving stop-2 (100%)
      const angleCx = angleBox.x + angleBox.width / 2;
      const angleCy = angleBox.y + angleBox.height / 2;
      await page.mouse.move(angleCx, angleCy);
      await page.mouse.down();
      await page.mouse.move(cx + 80, cy, { steps: 6 });
      await page.mouse.up();

      await page.getByTestId('mobile-tab-css').tap();
      const cssOutput = page.getByTestId('gradient-css');
      await expect(cssOutput).toContainText('linear-gradient(90deg,');
      await expect(cssOutput).toContainText('rgb(139 92 246) 100%');

      // 2. Reset back to 135deg and drag exact center of 100% endpoint stop inward -> angle stays 135deg, stop-2 moves
      await page.getByTestId('mobile-tab-gradient').tap();
      await page.getByTestId('angle-preset-135').tap();
      await page.getByTestId('canvas-stage').scrollIntoViewIfNeeded();

      const previewBox135 = await page.getByTestId('gradient-preview-box').boundingBox();
      const endBox135 = await page.getByTestId('canvas-stop-handle-stop-2').boundingBox();
      if (!previewBox135 || !endBox135) {
        throw new Error('Expected preview and end stop boundingBoxes at 135deg on mobile');
      }
      const cx135 = previewBox135.x + previewBox135.width / 2;
      const cy135 = previewBox135.y + previewBox135.height / 2;
      await page.mouse.move(endBox135.x + endBox135.width / 2, endBox135.y + endBox135.height / 2);
      await page.mouse.down();
      await page.mouse.move(cx135, cy135, { steps: 6 });
      await page.mouse.up();

      await page.getByTestId('mobile-tab-css').tap();
      await expect(cssOutput).toContainText('linear-gradient(135deg,');
      await expect(cssOutput).not.toContainText('rgb(139 92 246) 100%');
    });
  });
});

test.describe('Real mouse hit-testing, pointer capture, outside pointerup, and cross-UI gesture isolation', () => {
  test('distinguishes angle handle from 100% endpoint stop via real mouse hit-testing at 135deg across aspect ratios and supports real-mouse stop crossing', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');

    const cssOutput = page.getByTestId('gradient-css');
    const ratios = ['1:1', '4:3', '16:9', '9:16'] as const;

    for (const ratio of ratios) {
      await page.getByTestId(`canvas-ratio-${ratio}`).click();
      await page.getByTestId('angle-preset-135').click();

      const stageBox = await page.getByTestId('canvas-stage').boundingBox();
      const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
      const angleBox = await page.getByTestId('canvas-angle-handle').boundingBox();
      const endStopBox = await page.getByTestId('canvas-stop-handle-stop-2').boundingBox();
      if (!stageBox || !previewBox || !angleBox || !endStopBox) {
        throw new Error(`Expected boxes for ratio ${ratio}`);
      }

      // Full hit boxes stay inside Canvas stage at 135deg
      expect(angleBox.x).toBeGreaterThanOrEqual(stageBox.x - 1);
      expect(angleBox.x + angleBox.width).toBeLessThanOrEqual(stageBox.x + stageBox.width + 1);
      expect(angleBox.y).toBeGreaterThanOrEqual(stageBox.y - 1);
      expect(angleBox.y + angleBox.height).toBeLessThanOrEqual(stageBox.y + stageBox.height + 1);

      const cx = previewBox.x + previewBox.width / 2;
      const cy = previewBox.y + previewBox.height / 2;

      // 1. Real mouse drag at exact center of angle handle -> changes angle to 90deg, keeps stop-2 at 100%
      await page.mouse.move(angleBox.x + angleBox.width / 2, angleBox.y + angleBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(cx + 120, cy, { steps: 6 });
      await page.mouse.up();
      await expect(cssOutput).toHaveText(
        'background-image: linear-gradient(90deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%);',
      );

      // 2. Return to 135deg, then real mouse drag at exact center of 100% endpoint stop -> angle stays 135deg, stop-2 moves inward
      await page.getByTestId('angle-preset-135').click();
      const endBoxAt135 = await page.getByTestId('canvas-stop-handle-stop-2').boundingBox();
      if (!endBoxAt135) {
        throw new Error(`Expected stop-2 box at 135deg for ${ratio}`);
      }
      await page.mouse.move(
        endBoxAt135.x + endBoxAt135.width / 2,
        endBoxAt135.y + endBoxAt135.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(cx, cy, { steps: 6 });
      await page.mouse.up();

      const cssAfterEndDrag = (await cssOutput.textContent()) ?? '';
      expect(cssAfterEndDrag).toContain('linear-gradient(135deg,');
      expect(cssAfterEndDrag).not.toContain('rgb(139 92 246) 100%');

      // Restore stop-2 back to 100% for next ratio
      const stop2Input = page.getByRole('spinbutton', { name: 'ストップ 2 の位置' });
      await stop2Input.fill('100');
      await stop2Input.press('Enter');
    }

    // 3. Real mouse drag of 0% endpoint stop (stop-1) across stop-2 (at 40%) reorders stops
    await page.getByTestId('canvas-ratio-1:1').click();
    await page.getByTestId('angle-preset-90').click();
    const stop2Input = page.getByRole('spinbutton', { name: 'ストップ 2 の位置' });
    await stop2Input.fill('40');
    await stop2Input.press('Enter');

    const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
    const stop1Box = await page.getByTestId('canvas-stop-handle-stop-1').boundingBox();
    if (!previewBox || !stop1Box) {
      throw new Error('Expected stop-1 and preview boxes for crossing');
    }

    await page.mouse.move(stop1Box.x + stop1Box.width / 2, stop1Box.y + stop1Box.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      previewBox.x + previewBox.width * 0.8,
      previewBox.y + previewBox.height / 2,
      { steps: 8 },
    );
    await page.mouse.up();

    // Violet (40%) is now first, Cyan (~80%) crossed after it
    await expect(cssOutput).toContainText(
      /linear-gradient\(90deg, rgb\(139 92 246\) 40%, rgb\(56 189 248\) (79|80|81)%\)/,
    );
  });

  test('releases direction-line and StopTrack empty-click gestures cleanly on outside pointerup without adding stops or getting stuck', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');

    const cssOutput = page.getByTestId('gradient-css');
    await page.getByTestId('angle-preset-90').click();

    const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
    const trackBarBox = await page.getByTestId('stop-track-bar').boundingBox();
    if (!previewBox || !trackBarBox) {
      throw new Error('Expected previewBox and trackBarBox');
    }
    const cx = previewBox.x + previewBox.width / 2;
    const cy = previewBox.y + previewBox.height / 2;

    // 1. Direction line pointerdown -> drag outside Canvas -> pointerup outside: must NOT add stop and must NOT lock state
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(10, 10, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator('[data-testid^="stop-item-"]')).toHaveCount(2);

    // Verify Canvas is NOT stuck: real click on empty direction line center adds stop-3 at ~50%
    await page.mouse.click(cx, cy);
    await expect(page.locator('[data-testid^="stop-item-"]')).toHaveCount(3);
    await expect(cssOutput).toContainText(/rgb\(56 189 248\) (49|50|51)%/);

    // 2. StopTrack empty bar pointerdown -> drag outside StopTrack -> pointerup outside: must NOT add stop and must NOT lock state
    const trackEmptyX = trackBarBox.x + trackBarBox.width * 0.25;
    const trackCenterY = trackBarBox.y + trackBarBox.height / 2;
    await page.mouse.move(trackEmptyX, trackCenterY);
    await page.mouse.down();
    await page.mouse.move(trackEmptyX, Math.max(10, trackBarBox.y - 140), { steps: 6 });
    await page.mouse.up();
    await expect(page.locator('[data-testid^="stop-item-"]')).toHaveCount(3);

    // Verify StopTrack is NOT stuck: real click on empty bar adds stop-4 at ~25%
    await page.mouse.click(trackEmptyX, trackCenterY);
    await expect(page.locator('[data-testid^="stop-item-"]')).toHaveCount(4);
    await expect(cssOutput).toContainText(/rgb\(56 189 248\) (24|25|26)%/);

    // 3. Angle handle pointer capture tracks even when dragged far outside Canvas stage
    const angleBox = await page.getByTestId('canvas-angle-handle').boundingBox();
    if (!angleBox) {
      throw new Error('Expected angleBox');
    }
    await page.mouse.move(angleBox.x + angleBox.width / 2, angleBox.y + angleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(cx, 10, { steps: 6 });
    await page.mouse.up();
    await expect(cssOutput).toContainText('linear-gradient(0deg,');
  });

  test('commits prior gesture and isolates cancel rollback during concurrent cross-UI edits on the same operationKey', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');

    const cssOutput = page.getByTestId('gradient-css');
    const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
    const angleBox = await page.getByTestId('canvas-angle-handle').boundingBox();
    const dialBox = await page.getByTestId('angle-dial').boundingBox();
    if (!previewBox || !angleBox || !dialBox) {
      throw new Error('Expected preview, angle handle, and dial boxes');
    }
    const cx = previewBox.x + previewBox.width / 2;
    const cy = previewBox.y + previewBox.height / 2;

    // --- Part A: Canvas Angle Handle ('set-angle') vs AngleDial ('set-angle') ---
    // 1. Real mouse starts dragging Canvas Angle Handle from 135deg -> 90deg (keep mouse pressed!)
    await page.mouse.move(angleBox.x + angleBox.width / 2, angleBox.y + angleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(cx + 120, cy, { steps: 6 });
    await expect(cssOutput).toContainText('linear-gradient(90deg,');

    // 2. While Canvas Angle drag is still active, AngleDial starts a second gesture (touch pointerId 77 -> 180deg)
    const angleDial = page.getByTestId('angle-dial');
    await angleDial.evaluate((el, rect) => {
      const dialCx = rect.x + rect.width / 2;
      const dialCy = rect.y + rect.height / 2;
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 77,
          pointerType: 'touch',
          clientX: dialCx,
          clientY: dialCy + 24,
        }),
      );
    }, dialBox);
    await expect(cssOutput).toContainText('linear-gradient(180deg,');

    // 3. AngleDial gesture cancels -> must roll back ONLY to Canvas gesture's committed 90deg (NOT initial 135deg!)
    await angleDial.evaluate((el) => {
      el.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId: 77,
          pointerType: 'touch',
        }),
      );
    });
    await expect(cssOutput).toContainText('linear-gradient(90deg,');

    // 4. Held mouse on Canvas Angle Handle moves & releases -> superseded gesture must NOT overwrite committed 90deg
    await page.mouse.move(cx - 120, cy, { steps: 4 });
    await page.mouse.up();
    await expect(cssOutput).toContainText('linear-gradient(90deg,');

    // --- Part B: Canvas Stop 1 ('stop-position:stop-1') vs StopTrack Stop 1 ('stop-position:stop-1') ---
    const stop1CanvasBox = await page.getByTestId('canvas-stop-handle-stop-1').boundingBox();
    const trackBarBox = await page.getByTestId('stop-track-bar').boundingBox();
    if (!stop1CanvasBox || !trackBarBox) {
      throw new Error('Expected stop-1 canvas handle and track bar boxes');
    }

    // 1. Real mouse drags Canvas stop-1 from 0% -> ~30% (keep mouse pressed!)
    await page.mouse.move(
      stop1CanvasBox.x + stop1CanvasBox.width / 2,
      stop1CanvasBox.y + stop1CanvasBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(previewBox.x + previewBox.width * 0.3, cy, { steps: 6 });
    const cssAfterCanvasStop = (await cssOutput.textContent()) ?? '';
    expect(cssAfterCanvasStop).toMatch(/rgb\(56 189 248\) (29|30|31)%/);

    // 2. While Canvas stop-1 drag is still active, StopTrack stop-1 starts a second gesture (touch pointerId 88 -> ~70%)
    const trackStop1 = page.getByTestId('track-stop-handle-stop-1');
    await trackStop1.evaluate((el, rect) => {
      const y = rect.y + rect.height / 2;
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 88,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.3,
          clientY: y,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 88,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.7,
          clientY: y,
        }),
      );
    }, trackBarBox);
    await expect(cssOutput).toContainText(/rgb\(56 189 248\) (69|70|71)%/);

    // 3. StopTrack stop-1 cancels -> must revert ONLY to Canvas gesture's committed ~30% (NOT 0%!)
    await trackStop1.evaluate((el) => {
      el.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId: 88,
          pointerType: 'touch',
        }),
      );
    });
    await expect(cssOutput).toHaveText(cssAfterCanvasStop);

    // 4. Held mouse on Canvas stop-1 moves & releases -> superseded gesture must NOT disturb committed ~30%
    await page.mouse.move(previewBox.x + previewBox.width * 0.85, cy, { steps: 4 });
    await page.mouse.up();
    await expect(cssOutput).toHaveText(cssAfterCanvasStop);

    // 5. Next fresh real mouse drag on Canvas stop-1 works normally
    const stop1FreshBox = await page.getByTestId('canvas-stop-handle-stop-1').boundingBox();
    if (!stop1FreshBox) {
      throw new Error('Expected fresh stop-1 box');
    }
    await page.mouse.move(
      stop1FreshBox.x + stop1FreshBox.width / 2,
      stop1FreshBox.y + stop1FreshBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(previewBox.x + previewBox.width * 0.5, cy, { steps: 6 });
    await page.mouse.up();
    await expect(cssOutput).toContainText(/rgb\(56 189 248\) (49|50|51)%/);
  });
});

interface RecordedTouchEvent {
  readonly type: string;
  readonly targetTestId: string | null;
  readonly scrollY: number;
}

test.describe('Mobile real CDP touch drag, crossing, cancel, multi-touch, and outside scrolling', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test('sustains multi-second CDP touch drags on Canvas stop (unselected) and angle handle without scroll takeover or pointercancel', async ({
    page,
  }) => {
    await page.goto('/');

    // Open Color tab so document is vertically scrollable while Canvas + StopTrack remain visible
    await page.getByTestId('mobile-tab-color').tap();
    const isScrollable = await page.evaluate(
      () => document.documentElement.scrollHeight > window.innerHeight + 200,
    );
    expect(isScrollable).toBe(true);

    await page.evaluate(() => {
      window.scrollTo(0, 0);
      const log: RecordedTouchEvent[] = [];
      (window as unknown as { __touchDiag: RecordedTouchEvent[] }).__touchDiag = log;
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
    const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
    const stop2Box = await page.getByTestId('canvas-stop-handle-stop-2').boundingBox();
    if (!previewBox || !stop2Box) {
      throw new Error('Expected mobile previewBox and stop-2 box');
    }

    // 1. Long (~1.6s) real CDP touch drag on UNSELECTED Canvas stop-2 moving upward (scrollable direction)
    //    and drifting laterally off the diagonal handle to prove static SVG pointer capture holds
    const startX = stop2Box.x + stop2Box.width / 2;
    const startY = stop2Box.y + stop2Box.height / 2;
    const centerX = previewBox.x + previewBox.width / 2;
    const centerY = previewBox.y + previewBox.height / 2;

    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: startX, y: startY, id: 1, radiusX: 10, radiusY: 10 }],
    });
    const steps = 32;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      await page.waitForTimeout(50);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            // Move upward/inward toward center while adding a 28px perpendicular drift
            x: startX + (centerX - startX) * t + 28 * Math.sin(t * Math.PI),
            y: startY + (centerY - startY) * t - 28 * Math.sin(t * Math.PI),
            id: 1,
            radiusX: 10,
            radiusY: 10,
          },
        ],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);

    const stopDragLog = await page.evaluate(() => {
      const w = window as unknown as { __touchDiag: RecordedTouchEvent[] };
      const copy = [...w.__touchDiag];
      w.__touchDiag.length = 0;
      return copy;
    });
    expect(stopDragLog.filter((item) => item.type === 'pointercancel')).toEqual([]);
    expect(stopDragLog.filter((item) => item.type === 'scroll')).toEqual([]);
    expect(
      stopDragLog.some(
        (item) => item.type === 'gotpointercapture' && item.targetTestId === 'linear-canvas-guide',
      ),
    ).toBe(true);
    // Capture must not be lost before pointerup
    const upIdx = stopDragLog.findIndex((item) => item.type === 'pointerup');
    const lostIdx = stopDragLog.findIndex((item) => item.type === 'lostpointercapture');
    expect(upIdx).toBeGreaterThan(-1);
    expect(lostIdx).toBeGreaterThanOrEqual(upIdx);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await page.getByTestId('mobile-tab-css').tap();
    const cssOutput = page.getByTestId('gradient-css');
    await expect(cssOutput).toContainText(/rgb\(139 92 246\) (4[89]|5[012])%/);
    await expect(page.getByTestId('gradient-preview')).toHaveCSS(
      'background-image',
      /linear-gradient\(135deg,.*(4[89]|5[012])%/,
    );

    // 2. Long (~1.2s) real CDP touch drag on Canvas angle handle moving upward (scrollable direction)
    await page.getByTestId('mobile-tab-color').tap();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      (window as unknown as { __touchDiag: RecordedTouchEvent[] }).__touchDiag.length = 0;
    });

    const angleBox = await page.getByTestId('canvas-angle-handle').boundingBox();
    if (!angleBox) {
      throw new Error('Expected mobile angle handle box');
    }
    const ax = angleBox.x + angleBox.width / 2;
    const ay = angleBox.y + angleBox.height / 2;

    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: ax, y: ay, id: 2, radiusX: 10, radiusY: 10 }],
    });
    for (let i = 1; i <= 24; i += 1) {
      const t = i / 24;
      await page.waitForTimeout(50);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: ax, y: ay - 110 * t, id: 2, radiusX: 10, radiusY: 10 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);

    const angleLog = await page.evaluate(
      () => (window as unknown as { __touchDiag: RecordedTouchEvent[] }).__touchDiag,
    );
    expect(angleLog.filter((item) => item.type === 'pointercancel')).toEqual([]);
    expect(angleLog.filter((item) => item.type === 'scroll')).toEqual([]);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await page.getByTestId('mobile-tab-css').tap();
    const cssAfterAngle = (await cssOutput.textContent()) ?? '';
    expect(cssAfterAngle).not.toContain('linear-gradient(135deg,');
    expect(cssAfterAngle).toMatch(/linear-gradient\(\d+deg,/);
  });

  test('sustains Stop crossing over real CDP touch on both Canvas and StopTrack (including backward crossing with vertical drift)', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('mobile-tab-color').tap();
    // Create 4 stops: stop-1@0%, stop-3@50%, stop-4@75%, stop-2@100%
    await page.getByTestId('track-add-stop').tap();
    await page.getByTestId('track-add-stop').tap();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      const log: RecordedTouchEvent[] = [];
      (window as unknown as { __touchDiag: RecordedTouchEvent[] }).__touchDiag = log;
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

    // 1. StopTrack backward crossing: drag stop-4 (75%) across stop-3 (50%) down to ~15%
    //    with vertical drift over ~1.5s — verifies DOM reorder does NOT drop capture mid-drag
    const barBox = await page.getByTestId('stop-track-bar').boundingBox();
    const trackStop4Box = await page.getByTestId('track-stop-handle-stop-4').boundingBox();
    if (!barBox || !trackStop4Box) {
      throw new Error('Expected StopTrack bar and stop-4 handle boxes');
    }
    const txStart = trackStop4Box.x + trackStop4Box.width / 2;
    const tyStart = trackStop4Box.y + trackStop4Box.height / 2;
    const txTarget = barBox.x + barBox.width * 0.15;

    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: txStart, y: tyStart, id: 10, radiusX: 10, radiusY: 10 }],
    });
    for (let i = 1; i <= 30; i += 1) {
      const t = i / 30;
      await page.waitForTimeout(50);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            x: txStart + (txTarget - txStart) * t,
            y: tyStart - 60 * t,
            id: 10,
            radiusX: 10,
            radiusY: 10,
          },
        ],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);

    const trackLog = await page.evaluate(() => {
      const w = window as unknown as { __touchDiag: RecordedTouchEvent[] };
      const copy = [...w.__touchDiag];
      w.__touchDiag.length = 0;
      return copy;
    });
    expect(trackLog.filter((item) => item.type === 'pointercancel')).toEqual([]);
    expect(trackLog.filter((item) => item.type === 'scroll')).toEqual([]);
    expect(
      trackLog.some(
        (item) => item.type === 'gotpointercapture' && item.targetTestId === 'stop-track-bar',
      ),
    ).toBe(true);
    const trackUpIdx = trackLog.findIndex((item) => item.type === 'pointerup');
    const trackLostIdx = trackLog.findIndex((item) => item.type === 'lostpointercapture');
    expect(trackUpIdx).toBeGreaterThan(-1);
    expect(trackLostIdx).toBeGreaterThanOrEqual(trackUpIdx);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await page.getByTestId('mobile-tab-css').tap();
    const cssOutput = page.getByTestId('gradient-css');
    // stop-4 crossed stop-3 (50%) cleanly to ~15% (never aborted at 49%)
    await expect(cssOutput).toContainText(
      /0%, rgb\(56 189 248\) (1[34567])%, rgb\(56 189 248\) 50%, rgb\(139 92 246\) 100%/,
    );
    await expect(page.getByTestId('stop-track-fill')).toHaveCSS(
      'background-image',
      /linear-gradient\(90deg,.*(1[34567])%.*50%/,
    );

    // 2. Canvas forward crossing: drag unselected stop-1 (0%) across stop-4 (~15%) & stop-3 (50%) to ~80%
    await page.getByTestId('mobile-tab-color').tap();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      (window as unknown as { __touchDiag: RecordedTouchEvent[] }).__touchDiag.length = 0;
    });
    const canvasStop1Box = await page.getByTestId('canvas-stop-handle-stop-1').boundingBox();
    const canvasStop2Box = await page.getByTestId('canvas-stop-handle-stop-2').boundingBox();
    if (!canvasStop1Box || !canvasStop2Box) {
      throw new Error('Expected Canvas stop-1 and stop-2 boxes');
    }
    const cs1x = canvasStop1Box.x + canvasStop1Box.width / 2;
    const cs1y = canvasStop1Box.y + canvasStop1Box.height / 2;
    const cs2x = canvasStop2Box.x + canvasStop2Box.width / 2;
    const cs2y = canvasStop2Box.y + canvasStop2Box.height / 2;

    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: cs1x, y: cs1y, id: 11, radiusX: 10, radiusY: 10 }],
    });
    for (let i = 1; i <= 25; i += 1) {
      const t = i / 25;
      await page.waitForTimeout(50);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            x: cs1x + (cs2x - cs1x) * 0.8 * t,
            y: cs1y + (cs2y - cs1y) * 0.8 * t,
            id: 11,
            radiusX: 10,
            radiusY: 10,
          },
        ],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);

    const canvasLog = await page.evaluate(
      () => (window as unknown as { __touchDiag: RecordedTouchEvent[] }).__touchDiag,
    );
    expect(canvasLog.filter((item) => item.type === 'pointercancel')).toEqual([]);
    expect(canvasLog.filter((item) => item.type === 'scroll')).toEqual([]);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await page.getByTestId('mobile-tab-css').tap();
    await expect(cssOutput).toContainText(
      /(1[34567])%, rgb\(56 189 248\) 50%, rgb\(56 189 248\) (7[89]|8[012])%, rgb\(139 92 246\) 100%/,
    );
  });

  test('preserves real CDP touchCancel rollback, multi-touch isolation, and normal page scrolling outside Stop controls', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('mobile-tab-color').tap();

    const cdp = await page.context().newCDPSession(page);
    const cssOutput = page.getByTestId('gradient-css');
    const initialCss =
      'background-image: linear-gradient(135deg, rgb(56 189 248) 0%, rgb(139 92 246) 100%);';
    await expect(cssOutput).toHaveText(initialCss);

    // 1. Real CDP touchCancel during Canvas stop drag reverts cleanly
    const s1Box = await page.getByTestId('canvas-stop-handle-stop-1').boundingBox();
    const s2Box = await page.getByTestId('canvas-stop-handle-stop-2').boundingBox();
    if (!s1Box || !s2Box) {
      throw new Error('Expected Canvas stop boxes');
    }
    const sx = s1Box.x + s1Box.width / 2;
    const sy = s1Box.y + s1Box.height / 2;
    const mx = (sx + s2Box.x + s2Box.width / 2) / 2;
    const my = (sy + s2Box.y + s2Box.height / 2) / 2;

    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: sx, y: sy, id: 20 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: mx, y: my, id: 20 }],
    });
    await expect(cssOutput).not.toHaveText(initialCss);

    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchCancel',
      touchPoints: [],
    });
    await expect(cssOutput).toHaveText(initialCss);

    // 2. Multi-touch isolation on StopTrack: secondary finger touching stop-2 does not hijack primary stop-1 drag
    const barBox = await page.getByTestId('stop-track-bar').boundingBox();
    const track1Box = await page.getByTestId('track-stop-handle-stop-1').boundingBox();
    const track2Box = await page.getByTestId('track-stop-handle-stop-2').boundingBox();
    if (!barBox || !track1Box || !track2Box) {
      throw new Error('Expected StopTrack boxes');
    }
    const t1x = track1Box.x + track1Box.width / 2;
    const t1y = track1Box.y + track1Box.height / 2;
    const t2x = track2Box.x + track2Box.width / 2;
    const t2y = track2Box.y + track2Box.height / 2;
    const target30X = barBox.x + barBox.width * 0.3;

    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: t1x, y: t1y, id: 21 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: barBox.x + barBox.width * 0.15, y: t1y, id: 21 }],
    });
    // Second finger presses & moves on stop-2 then lifts
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: barBox.x + barBox.width * 0.15, y: t1y, id: 21 },
        { x: t2x, y: t2y, id: 22 },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: target30X, y: t1y, id: 21 },
        { x: barBox.x + barBox.width * 0.6, y: t2y, id: 22 },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [{ x: target30X, y: t1y, id: 21 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });

    await expect(cssOutput).toContainText(/rgb\(56 189 248\) (29|30|31)%, rgb\(139 92 246\) 100%/);

    // 3. Outside Stop/Angle areas MUST scroll the page normally via touch
    // 3a. Swipe upward starting on empty preview area (bottom-left of preview, away from 135deg diagonal)
    const previewBox = await page.getByTestId('gradient-preview-box').boundingBox();
    if (!previewBox) {
      throw new Error('Expected preview box');
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    const scrollStartX = previewBox.x + 18;
    const scrollStartY = previewBox.y + previewBox.height - 18;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: scrollStartX, y: scrollStartY, id: 23 }],
    });
    for (let i = 1; i <= 15; i += 1) {
      await page.waitForTimeout(20);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: scrollStartX, y: scrollStartY - i * 8, id: 23 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(60);
    const scrollAfterPreview = await page.evaluate(() => window.scrollY);
    expect(scrollAfterPreview).toBeGreaterThan(40);

    // 3b. With Guide hidden, swiping across the exact center of the preview scrolls normally
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId('canvas-guide-toggle').tap();
    await expect(page.getByTestId('linear-canvas-guide')).toHaveCount(0);
    const centerX = previewBox.x + previewBox.width / 2;
    const centerY = previewBox.y + previewBox.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: centerX, y: centerY, id: 24 }],
    });
    for (let i = 1; i <= 15; i += 1) {
      await page.waitForTimeout(20);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: centerX, y: centerY - i * 8, id: 24 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(60);
    const scrollWithGuideHidden = await page.evaluate(() => window.scrollY);
    expect(scrollWithGuideHidden).toBeGreaterThan(40);
  });
});

test.describe('Mobile full-width 4-tab layout, responsive breakpoints, and Lucide icon integration', () => {
  for (const width of [375, 390] as const) {
    test.describe(`Mobile ${width}px viewport`, () => {
      test.use({
        viewport: { width, height: width === 375 ? 667 : 844 },
        hasTouch: true,
        isMobile: true,
      });

      test('renders all 4 tab panels at full available width with consistent spacing, zero overflow, and non-overlapping inputs', async ({
        page,
      }) => {
        await page.goto('/');

        const tabsBox = await page.getByTestId('mobile-tabs').boundingBox();
        const canvasBox = await page.locator('.workspace-canvas').boundingBox();
        if (!tabsBox || !canvasBox) {
          throw new Error('Expected mobile tabs and canvas boxes');
        }
        expect(Math.abs(tabsBox.width - canvasBox.width)).toBeLessThanOrEqual(1);

        const panelGaps: number[] = [];
        for (const tabId of ['gradient', 'stops', 'color', 'css'] as const) {
          await page.getByTestId(`mobile-tab-${tabId}`).tap();

          const panelMetrics = await page.evaluate((id) => {
            const panel = document.getElementById(`mobile-panel-${id}`);
            const tabs = document.querySelector('[data-testid="mobile-tabs"]');
            if (!panel || !tabs) {
              return null;
            }
            const panelRect = panel.getBoundingClientRect();
            const tabsRect = tabs.getBoundingClientRect();
            return {
              left: panelRect.left,
              width: panelRect.width,
              gapFromTabs: panelRect.top - tabsRect.bottom,
              overflow: document.documentElement.scrollWidth > window.innerWidth,
            };
          }, tabId);

          if (!panelMetrics) {
            throw new Error(`Expected panel metrics for tab ${tabId}`);
          }
          expect(panelMetrics.overflow).toBe(false);
          expect(Math.abs(panelMetrics.width - tabsBox.width)).toBeLessThanOrEqual(1);
          expect(Math.abs(panelMetrics.left - tabsBox.x)).toBeLessThanOrEqual(1);
          panelGaps.push(panelMetrics.gapFromTabs);
        }

        // No extra ghost gap on Color or CSS tabs from hidden wrappers / empty grid rows
        for (const gap of panelGaps) {
          expect(gap).toBeGreaterThanOrEqual(6);
          expect(gap).toBeLessThanOrEqual(10);
        }

        // Verify Stops tab with long decimal position (35.55%) has zero overflow & non-overlapping `%` suffix
        await page.getByTestId('mobile-tab-stops').tap();
        const stop2Input = page.getByRole('spinbutton', { name: 'ストップ 2 の位置' });
        await stop2Input.fill('35.55');
        await stop2Input.press('Enter');

        const stopInputCheck = await page.evaluate(() => {
          const item = document.querySelector('[data-testid="stop-item-stop-2"]');
          const suffix = item?.querySelector('.ui-number-field__suffix');
          const incBtn = item?.querySelector('button[aria-label$="を増やす"]');
          if (!suffix || !incBtn) {
            return null;
          }
          const suffixRect = suffix.getBoundingClientRect();
          const incRect = incBtn.getBoundingClientRect();
          return {
            suffixRight: suffixRect.right,
            incLeft: incRect.left,
            overflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        });
        if (!stopInputCheck) {
          throw new Error('Expected stop-2 number field suffix and increment button');
        }
        expect(stopInputCheck.overflow).toBe(false);
        expect(stopInputCheck.suffixRight).toBeLessThanOrEqual(stopInputCheck.incLeft + 1);

        // Verify mobile touch targets meet 44px minimum and Lucide icons render inside tabs & toolbar
        for (const testId of [
          'mobile-tab-gradient',
          'mobile-tab-stops',
          'mobile-tab-color',
          'mobile-tab-css',
          'kind-btn-linear',
          'toolbar-copy-css',
          'canvas-guide-toggle',
          'stop-move-prev-stop-1',
          'stop-duplicate-stop-1',
        ]) {
          const el = page.getByTestId(testId);
          const box = await el.boundingBox();
          if (!box) {
            throw new Error(`Expected boundingBox for ${testId}`);
          }
          expect(box.height).toBeGreaterThanOrEqual(44);
          await expect(el.locator('svg.lucide')).toHaveCount(1);
          await expect(el.locator('svg.lucide')).toHaveAttribute('aria-hidden', 'true');
        }

        // Verify Copy CSS success icon swap and zero horizontal overflow even with longer "コピーしました" label
        await page.evaluate(() => {
          Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async () => {} },
            configurable: true,
          });
        });
        await page.getByTestId('toolbar-copy-css').tap();
        await expect(page.getByTestId('toolbar-copy-css')).toContainText('コピーしました');
        const hasOverflowCopied = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(hasOverflowCopied).toBe(false);
      });
    });
  }

  test('preserves foldable intermediate (680px) and desktop (1280px) layouts with accessible Lucide icons', async ({
    page,
  }) => {
    // Foldable intermediate width (680px): 2-column inspector, no mobile tab bar, zero overflow
    await page.setViewportSize({ width: 680, height: 900 });
    await page.goto('/');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
    await expect(page.getByTestId('mobile-tabs')).toHaveCount(0);
    await expect(page.getByTestId('selected-color-panel')).toBeVisible();

    // Desktop width (1280px): verify Lucide icons across editor controls & disabled state preservation
    await page.setViewportSize({ width: 1280, height: 860 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);

    const iconControlIds = [
      'kind-btn-linear',
      'kind-btn-radial',
      'kind-btn-conic',
      'toolbar-copy-css',
      'canvas-guide-toggle',
      'track-add-stop',
      'stop-list-add',
      'stop-move-prev-stop-1',
      'stop-move-next-stop-1',
      'stop-duplicate-stop-1',
      'stop-remove-stop-1',
      'angle-preset-0',
      'angle-preset-135',
      'panel-copy-css',
    ] as const;

    for (const testId of iconControlIds) {
      const control = page.getByTestId(testId);
      await expect(control.locator('svg.lucide')).toHaveCount(1);
      await expect(control.locator('svg.lucide')).toHaveAttribute('aria-hidden', 'true');
    }

    // Radial is enabled while Conic remains disabled and non-interactive
    await expect(page.getByTestId('kind-btn-radial')).toBeEnabled();
    await expect(page.getByTestId('kind-btn-conic')).toBeDisabled();

    // Guide toggle swaps icon cleanly while keeping accessible label and state
    const guideToggle = page.getByTestId('canvas-guide-toggle');
    await expect(guideToggle).toContainText('ガイド: 表示');
    await guideToggle.click();
    await expect(guideToggle).toContainText('ガイド: 非表示');
    await expect(guideToggle.locator('svg.lucide')).toHaveCount(1);
  });
});
