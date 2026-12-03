import { expect, test } from '@playwright/test';

test.describe('Reka UI foundation & gradient state integration', () => {
  test('controls gradient kind, repeating, angle slider/number-field, and inspector dialog via pointer and keyboard', async ({
    page,
  }) => {
    await page.goto('/?harness=ui-foundation');

    const cssPreview = page.getByTestId('gradient-css');
    const commitCounter = page.getByTestId('commit-count');

    await expect(commitCounter).toHaveText('Commits: 0');
    await expect(cssPreview).toContainText(
      'linear-gradient(135deg, rgb(56 189 248) 0%, hsl(262 83% 58%) 100%)',
    );

    // Keyboard interaction on UiSlider (angle: 135 -> 136)
    const angleSlider = page.getByRole('slider', { name: 'グラデーション角度スライダー' });
    await angleSlider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(cssPreview).toContainText('linear-gradient(136deg,');
    await expect(commitCounter).toHaveText('Commits: 1');

    // UiNumberField increment button (136 -> 137)
    await page.getByRole('button', { name: 'グラデーション角度 を増やす' }).click();
    await expect(cssPreview).toContainText('linear-gradient(137deg,');
    await expect(commitCounter).toHaveText('Commits: 2');

    // UiSwitch toggles repeating
    const repeatingSwitch = page.getByRole('switch', { name: 'Repeating を有効にする' });
    await repeatingSwitch.click();
    await expect(repeatingSwitch).toHaveAttribute('data-state', 'checked');
    await expect(page.getByTestId('gradient-fn')).toContainText('repeating-linear-gradient()');
    await expect(cssPreview).toContainText('repeating-linear-gradient(137deg,');
    await expect(commitCounter).toHaveText('Commits: 3');

    // UiSelect keyboard switching to radial disables angle controls
    const kindSelect = page.getByRole('combobox', { name: 'Gradient 種別' });
    await kindSelect.focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('listbox')).toBeVisible();
    await expect(page.getByRole('option', { name: 'linear-gradient' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: 'radial-gradient' })).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('gradient-fn')).toContainText('repeating-radial-gradient()');
    await expect(angleSlider).toHaveAttribute('data-disabled', '');
    await expect(page.getByRole('spinbutton', { name: 'グラデーション角度' })).toBeDisabled();

    // Switch to conic re-enables angle controls
    await kindSelect.click();
    await page.getByRole('option', { name: 'conic-gradient' }).click();
    await expect(page.getByTestId('gradient-fn')).toContainText('repeating-conic-gradient()');
    await expect(page.getByRole('spinbutton', { name: 'グラデーション角度' })).toBeEnabled();

    // UiDialog opens, displays declaration/validation/commit count, and returns focus on Escape
    const dialogTrigger = page.getByRole('button', { name: 'CSS・診断を表示' });
    await dialogTrigger.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('dialog-declaration')).toContainText(
      'background-image: repeating-conic-gradient(',
    );
    await expect(page.getByTestId('dialog-validation-status')).toHaveText('Valid');
    await expect(page.getByTestId('dialog-issue-counts')).toHaveText('0 / 0');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(dialogTrigger).toBeFocused();
  });

  test('edits color via 2D HSV area, independent S/V ranges, alpha-only preservation, HEX no-op, space toggle, and HSL hue preservation', async ({
    page,
  }) => {
    await page.goto('/?harness=ui-foundation');

    const cssPreview = page.getByTestId('gradient-css');
    const commitCounter = page.getByTestId('commit-count');

    const startTrigger = page.getByRole('button', { name: /Start Stop の色を選択/ });
    await startTrigger.click();

    // Independent accessible Saturation & Brightness range inputs inside UiColorArea2d
    const satSlider = page.getByRole('slider', { name: 'Start Stop の彩度と明度 彩度' });
    const valSlider = page.getByRole('slider', { name: 'Start Stop の彩度と明度 明度' });
    await expect(satSlider).toBeVisible();
    await expect(valSlider).toBeVisible();

    // Set S=50%, V=50% via independent accessible range inputs (keeps srgb space & fractional RGB precision)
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

    // RGB channels must keep fractional precision (not rounded to integers)
    const cssAfterSv = (await cssPreview.textContent()) ?? '';
    expect(cssAfterSv).toMatch(/rgb\(\d+\.\d+\s+\d+\.\d+\s+\d+\.\d+\)/);
    const commitsAfterSv = await commitCounter.textContent();

    // Focusing HEX input and pressing Enter / blurring without changing text must NOT quantize or commit
    const hexInput = page.getByRole('textbox', { name: 'Start Stop HEX入力' });
    await hexInput.focus();
    await page.keyboard.press('Enter');
    await hexInput.blur();
    await expect(cssPreview).toHaveText(cssAfterSv);
    await expect(commitCounter).toHaveText(commitsAfterSv ?? '');

    // Alpha-only edit preserves exact fractional RGB channels without HSV conversion
    const alphaSlider = page.getByRole('slider', { name: 'Start Stop 不透明度' });
    await alphaSlider.focus();
    await page.keyboard.press('ArrowLeft');
    const rgbMatch = cssAfterSv.match(/rgb\(([^)]+)\)/);
    if (!rgbMatch) {
      throw new Error(`Expected rgb() in serialized CSS: ${cssAfterSv}`);
    }
    await expect(cssPreview).toContainText(`rgb(${rgbMatch[1]} / 0.99)`);

    // 2D thumb keyboard navigation & visible focus outline (keyboard Tab enters :focus-visible)
    const popover = page.locator('.ui-popover__content');
    const thumb = popover.getByTestId('color-area-thumb');
    await thumb.focus();
    await expect(thumb).toBeFocused();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(thumb).toHaveAttribute('aria-label', /彩度 60%/);
    await page.keyboard.press('Tab');
    await expect(satSlider).toBeFocused();
    const satFocusOutline = await satSlider.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(satFocusOutline).not.toBe('none');
    await page.keyboard.press('Shift+Tab');
    await expect(thumb).toBeFocused();
    const thumbFocusOutline = await thumb.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(thumbFocusOutline).not.toBe('none');

    // Explicit HEX edit updates srgb color while keeping alpha (0.99)
    await hexInput.fill('#ff6600');
    await page.keyboard.press('Enter');
    await expect(cssPreview).toContainText('rgb(255 102 0 / 0.99)');

    // Invalid HEX sets aria-invalid and restores previous value without mutating model
    await hexInput.fill('invalid-hex');
    await page.keyboard.press('Enter');
    await expect(hexInput).toHaveAttribute('aria-invalid', 'true');
    await expect(hexInput).toHaveValue('#ff6600');
    await expect(cssPreview).toContainText('rgb(255 102 0 / 0.99)');

    // Explicit sRGB -> HSL space switch converts Start Stop to hsl(...)
    await page.getByRole('button', { name: 'HSL', exact: true }).click();
    await expect(cssPreview).toContainText(/hsl\(\d+(\.\d+)? 100% 50% \/ 0\.99\)/);

    // Escape closes Popover and returns focus to trigger
    await page.keyboard.press('Escape');
    await expect(hexInput).toBeHidden();
    await expect(startTrigger).toBeFocused();

    // End Stop starts in hsl(262 83% 58%): dragging to white (s=0, v=100) preserves explicit Hue (262) in HSL
    const endTrigger = page.getByRole('button', { name: /End Stop の色を選択/ });
    await endTrigger.click();
    const endSatSlider = page.getByRole('slider', { name: 'End Stop の彩度と明度 彩度' });
    const endValSlider = page.getByRole('slider', { name: 'End Stop の彩度と明度 明度' });
    await endSatSlider.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.value = '0';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await endValSlider.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.value = '100';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(cssPreview).toContainText('hsl(262 0% 100%) 100%');
    await page.keyboard.press('Escape');
  });

  test('verifies UiColorArea2d disabled state, ARIA attributes, and focus exclusion', async ({
    page,
  }) => {
    await page.goto('/?harness=ui-foundation');

    const details = page.getByTestId('disabled-check-section');
    await details.locator('summary').click();

    const disabledGroup = details.getByRole('group', { name: '無効な2Dカラーエリア' });
    await expect(disabledGroup).toHaveAttribute('aria-disabled', 'true');
    await expect(disabledGroup).toHaveAttribute('data-disabled', '');

    const disabledThumb = disabledGroup.getByTestId('color-area-thumb');
    await expect(disabledThumb).toHaveAttribute('tabindex', '-1');
    await expect(disabledThumb).toHaveAttribute('aria-disabled', 'true');

    await expect(
      disabledGroup.getByRole('slider', { name: '無効な2Dカラーエリア 彩度' }),
    ).toBeDisabled();
    await expect(
      disabledGroup.getByRole('slider', { name: '無効な2Dカラーエリア 明度' }),
    ).toBeDisabled();
    await expect(details.getByRole('button', { name: /無効なColorPicker/ })).toBeDisabled();
  });

  test('handles pointercancel revert and lostpointercapture single-commit without state leakage', async ({
    page,
  }) => {
    await page.goto('/?harness=ui-foundation');

    const cssPreview = page.getByTestId('gradient-css');
    const commitCounter = page.getByTestId('commit-count');
    const initialCss = (await cssPreview.textContent()) ?? '';

    const startTrigger = page.getByRole('button', { name: /Start Stop の色を選択/ });
    await startTrigger.click();

    const popover = page.locator('.ui-popover__content');
    const pad = popover.getByTestId('color-area-pad');
    const box = await pad.boundingBox();
    if (!box) {
      throw new Error('Expected color-area-pad boundingBox');
    }

    // 1. pointerdown -> pointermove -> pointercancel must revert to initial color and NOT commit
    await pad.evaluate((el, rect) => {
      const pointerId = 7;
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
          button: 0,
          clientX: rect.x + rect.width * 0.2,
          clientY: rect.y + rect.height * 0.2,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
          clientX: rect.x + rect.width * 0.1,
          clientY: rect.y + rect.height * 0.9,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
        }),
      );
      // A trailing lostpointercapture after pointercancel must not commit either
      el.dispatchEvent(
        new PointerEvent('lostpointercapture', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
        }),
      );
    }, box);

    await expect(cssPreview).toHaveText(initialCss);
    await expect(commitCounter).toHaveText('Commits: 0');

    // 2. Subsequent drag ending in lostpointercapture (without pointerup) commits ONCE (no double commit on stray pointerup)
    await pad.evaluate((el, rect) => {
      const pointerId = 8;
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
          button: 0,
          clientX: rect.x + rect.width * 0.5,
          clientY: rect.y + rect.height * 0.5,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('lostpointercapture', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
        }),
      );
    }, box);

    await expect(cssPreview).not.toHaveText(initialCss);
    await expect(commitCounter).toHaveText('Commits: 1');

    // 3. HSV black session preserves saturation while dragging down to v=0 and back up
    await pad.evaluate((el, rect) => {
      const pointerId = 9;
      // Drag to bottom-right (S=100%, V=0% -> pure black)
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
          button: 0,
          clientX: rect.x + rect.width,
          clientY: rect.y + rect.height,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
        }),
      );
    }, box);
    await expect(cssPreview).toContainText('rgb(0 0 0)');
    await expect(popover.getByRole('slider', { name: 'Start Stop の彩度と明度 彩度' })).toHaveValue(
      '100',
    );
    await expect(commitCounter).toHaveText('Commits: 2');

    // 4. Closing Popover while a live drag is pending settles once without carrying over state
    await pad.evaluate((el, rect) => {
      const pointerId = 10;
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
          button: 0,
          clientX: rect.x + rect.width * 0.7,
          clientY: rect.y + rect.height * 0.2,
        }),
      );
    }, box);
    await expect(commitCounter).toHaveText('Commits: 2');
    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();
    await expect(commitCounter).toHaveText('Commits: 3');
  });

  test('recovers cleanly on UiSlider after pointercancel for keyboard, focus change, and re-drag without missing or duplicate commits', async ({
    page,
  }) => {
    await page.goto('/?harness=ui-foundation');

    const cssPreview = page.getByTestId('gradient-css');
    const commitCounter = page.getByTestId('commit-count');
    const angleThumb = page.getByRole('slider', { name: 'グラデーション角度スライダー' });
    const angleSliderRoot = angleThumb.locator('..');
    const angleTrack = angleSliderRoot.locator('.ui-slider__track');

    const trackBox = await angleTrack.boundingBox();
    if (!trackBox) {
      throw new Error('Expected angle slider track boundingBox');
    }

    // Record the real pointerId generated by Playwright's mouse down
    await angleSliderRoot.evaluate((el) => {
      el.addEventListener(
        'pointerdown',
        (event) => {
          (el as HTMLElement).dataset.lastPointerId = String((event as PointerEvent).pointerId);
        },
        { capture: true, once: true },
      );
    });

    // Real pointer drag on track (moves angle away from 135deg)
    const startX = trackBox.x + trackBox.width * 0.75;
    const centerY = trackBox.y + trackBox.height / 2;
    await page.mouse.move(startX, centerY);
    await page.mouse.down();
    await page.mouse.move(trackBox.x + trackBox.width * 0.85, centerY);
    await expect(cssPreview).not.toContainText('linear-gradient(135deg,');
    await expect(commitCounter).toHaveText('Commits: 0');

    // Trigger pointercancel on the captured target for the real active pointerId
    await angleSliderRoot.evaluate((el) => {
      const pointerId = Number((el as HTMLElement).dataset.lastPointerId ?? '1');
      const track = el.querySelector('.ui-slider__track') ?? el;
      track.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId,
          pointerType: 'mouse',
        }),
      );
    });
    // Release Playwright's virtual mouse button state after browser cancel
    await page.mouse.up();

    // Value reverts to 135deg with 0 commits
    await expect(cssPreview).toContainText('linear-gradient(135deg,');
    await expect(commitCounter).toHaveText('Commits: 0');

    // 1. Immediate keyboard ArrowRight MUST work on the very first press with exactly 1 commit
    await angleThumb.focus();
    await page.keyboard.press('ArrowRight');
    await expect(cssPreview).toContainText('linear-gradient(136deg,');
    await expect(commitCounter).toHaveText('Commits: 1');

    // 2. Focus move away and back followed by ArrowLeft works cleanly with 1 commit
    const repeatingSwitch = page.getByRole('switch', { name: 'Repeating を有効にする' });
    await repeatingSwitch.focus();
    await expect(repeatingSwitch).toBeFocused();
    await angleThumb.focus();
    await expect(angleThumb).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(cssPreview).toContainText('linear-gradient(135deg,');
    await expect(commitCounter).toHaveText('Commits: 2');

    // 3. Subsequent re-drag commits once without duplicate commits
    await page.mouse.move(trackBox.x + trackBox.width * 0.2, centerY);
    await page.mouse.down();
    await page.mouse.move(trackBox.x + trackBox.width * 0.15, centerY);
    await page.mouse.up();
    await expect(cssPreview).not.toContainText('linear-gradient(135deg,');
    await expect(commitCounter).toHaveText('Commits: 3');
  });

  test('protects active pointer from multi-touch overwrite and isolates intersecting operations from delayed cancels', async ({
    page,
  }) => {
    await page.goto('/?harness=ui-foundation');

    const cssPreview = page.getByTestId('gradient-css');
    const commitCounter = page.getByTestId('commit-count');

    const startTrigger = page.getByRole('button', { name: /Start Stop の色を選択/ });
    await startTrigger.click();

    const popover = page.locator('.ui-popover__content');
    const pad = popover.getByTestId('color-area-pad');
    const padBox = await pad.boundingBox();
    if (!padBox) {
      throw new Error('Expected color-area-pad boundingBox');
    }

    // 1. Multi-touch on UiColorArea2d: secondary pointerId 32 must NOT hijack, cancel, or commit pointerId 31
    await pad.evaluate((el, rect) => {
      // Primary finger 31 starts drag at (20%, 80%)
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 31,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.2,
          clientY: rect.y + rect.height * 0.2,
        }),
      );
      // Secondary finger 32 touches bottom-right, moves, cancels, and lifts — all must be ignored
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 32,
          pointerType: 'touch',
          clientX: rect.x + rect.width,
          clientY: rect.y + rect.height,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 32,
          pointerType: 'touch',
          clientX: rect.x + rect.width,
          clientY: rect.y + rect.height,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId: 32,
          pointerType: 'touch',
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 32,
          pointerType: 'touch',
        }),
      );
    }, padBox);

    // Must not have snapped to pure black from finger 32 and must still be uncommitted
    await expect(cssPreview).not.toContainText('rgb(0 0 0)');
    await expect(commitCounter).toHaveText('Commits: 0');

    // Primary finger 31 finishes cleanly and commits once
    await pad.evaluate((el, rect) => {
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 31,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.5,
          clientY: rect.y + rect.height * 0.5,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 31,
          pointerType: 'touch',
        }),
      );
    }, padBox);
    await expect(commitCounter).toHaveText('Commits: 1');

    // 2. Intersecting operations inside UiColorPicker:
    // Op A (2D area, pointerId 41) -> Op B (Hue slider) -> delayed A pointermove + pointercancel -> B commits -> next A drag works
    await pad.evaluate((el, rect) => {
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 41,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.8,
          clientY: rect.y + rect.height * 0.2,
        }),
      );
    }, padBox);
    await expect(commitCounter).toHaveText('Commits: 1');

    const hueThumb = popover.getByRole('slider', { name: 'Start Stop 色相' });
    const hueTrack = hueThumb.locator('..').locator('.ui-slider__track');
    const hueBox = await hueTrack.boundingBox();
    if (!hueBox) {
      throw new Error('Expected hue slider track boundingBox');
    }

    // Starting Hue drag flushes 2D area (Commits -> 2) and opens Hue live transaction
    await page.mouse.move(hueBox.x + hueBox.width * 0.1, hueBox.y + hueBox.height / 2);
    await page.mouse.down();
    await expect(commitCounter).toHaveText('Commits: 2');
    const cssDuringHueDrag = (await cssPreview.textContent()) ?? '';

    // Delayed live pointermove + pointercancel on 2D area (pointerId 41) arrive while Hue drag is active
    await pad.evaluate((el, rect) => {
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 41,
          pointerType: 'touch',
          clientX: rect.x + rect.width,
          clientY: rect.y + rect.height,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId: 41,
          pointerType: 'touch',
        }),
      );
    }, padBox);

    // Hue drag state must remain intact (neither overwritten with black nor reverted/flushed)
    await expect(cssPreview).toHaveText(cssDuringHueDrag);
    await expect(commitCounter).toHaveText('Commits: 2');

    // Completing Hue drag commits Hue cleanly (Commits -> 3)
    await page.mouse.up();
    await expect(cssPreview).toHaveText(cssDuringHueDrag);
    await expect(commitCounter).toHaveText('Commits: 3');

    // Next fresh drag on 2D area (pointerId 42) starts and commits normally (Commits -> 4)
    await pad.evaluate((el, rect) => {
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 42,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.3,
          clientY: rect.y + rect.height * 0.3,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 42,
          pointerType: 'touch',
        }),
      );
    }, padBox);
    await expect(cssPreview).not.toHaveText(cssDuringHueDrag);
    await expect(commitCounter).toHaveText('Commits: 4');

    // 3. Intersecting operations with delayed pointermove + delayed pointerup (commit):
    // Op A (2D area, pointerId 51) -> Op B (Alpha slider) -> delayed A pointermove + pointerup -> B commits -> next A drag works
    await pad.evaluate((el, rect) => {
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 51,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.7,
          clientY: rect.y + rect.height * 0.25,
        }),
      );
    }, padBox);
    await expect(commitCounter).toHaveText('Commits: 4');

    const alphaThumb = popover.getByRole('slider', { name: 'Start Stop 不透明度' });
    const alphaTrack = alphaThumb.locator('..').locator('.ui-slider__track');
    const alphaBox = await alphaTrack.boundingBox();
    if (!alphaBox) {
      throw new Error('Expected alpha slider track boundingBox');
    }

    // Starting Alpha drag flushes 2D area (Commits -> 5) and opens Alpha live transaction
    await page.mouse.move(alphaBox.x + alphaBox.width * 0.5, alphaBox.y + alphaBox.height / 2);
    await page.mouse.down();
    await expect(commitCounter).toHaveText('Commits: 5');
    const cssDuringAlphaDrag = (await cssPreview.textContent()) ?? '';
    expect(cssDuringAlphaDrag).toContain('/ 0.');

    // Delayed pointermove + pointerup from 2D area (pointerId 51) must not reopen, overwrite, or commit Alpha
    await pad.evaluate((el, rect) => {
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 51,
          pointerType: 'touch',
          clientX: rect.x + rect.width,
          clientY: rect.y + rect.height,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 51,
          pointerType: 'touch',
        }),
      );
    }, padBox);

    await expect(cssPreview).toHaveText(cssDuringAlphaDrag);
    await expect(commitCounter).toHaveText('Commits: 5');

    // Continue and finish Alpha drag cleanly (Commits -> 6)
    await page.mouse.move(alphaBox.x + alphaBox.width * 0.25, alphaBox.y + alphaBox.height / 2);
    await page.mouse.up();
    await expect(cssPreview).not.toHaveText(cssDuringAlphaDrag);
    await expect(commitCounter).toHaveText('Commits: 6');

    // Next fresh drag on 2D area (pointerId 52) starts and commits cleanly (Commits -> 7)
    const cssAfterAlphaCommit = (await cssPreview.textContent()) ?? '';
    await pad.evaluate((el, rect) => {
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 52,
          pointerType: 'touch',
          clientX: rect.x + rect.width,
          clientY: rect.y + rect.height,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 52,
          pointerType: 'touch',
        }),
      );
    }, padBox);
    await expect(cssPreview).not.toHaveText(cssAfterAlphaCommit);
    await expect(cssPreview).toContainText('rgb(0 0 0 /');
    await expect(commitCounter).toHaveText('Commits: 7');
  });

  test('propagates transactionId on live updates across separate top-level UiSliders during concurrent multi-touch', async ({
    page,
  }) => {
    await page.goto('/?harness=ui-foundation');

    const cssPreview = page.getByTestId('gradient-css');
    const commitCounter = page.getByTestId('commit-count');

    const angleThumb = page.getByRole('slider', { name: 'グラデーション角度スライダー' });
    const angleTrack = angleThumb.locator('..').locator('.ui-slider__track');
    const posThumb = page.getByRole('slider', { name: 'Start Stop の位置' });
    const posTrack = posThumb.locator('..').locator('.ui-slider__track');

    const angleBox = await angleTrack.boundingBox();
    const posBox = await posTrack.boundingBox();
    if (!angleBox || !posBox) {
      throw new Error('Expected angle and stop-position slider track boundingBoxes');
    }

    const cdp = await page.context().newCDPSession(page);
    const angleY = angleBox.y + angleBox.height / 2;
    const posY = posBox.y + posBox.height / 2;

    // 1. Operation A starts: finger 0 drags Angle UiSlider to ~80% (~287deg)
    const angleStartX = angleBox.x + angleBox.width * 0.7;
    const angleMoveX = angleBox.x + angleBox.width * 0.8;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: angleStartX, y: angleY, id: 0 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: angleMoveX, y: angleY, id: 0 }],
    });
    await expect(commitCounter).toHaveText('Commits: 0');
    const cssAfterAngleA = (await cssPreview.textContent()) ?? '';
    const angleAMatch = cssAfterAngleA.match(/linear-gradient\((\d+)deg,/);
    if (!angleAMatch) {
      throw new Error(`Expected updated angle in CSS: ${cssAfterAngleA}`);
    }
    const angleAValue = Number(angleAMatch[1]);
    expect(angleAValue).toBeGreaterThan(250);

    // 2. Operation B starts while finger 0 stays active: finger 1 touches Start Stop Position UiSlider at 40%
    const posStartX = posBox.x + posBox.width * 0.4;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: angleMoveX, y: angleY, id: 0 },
        { x: posStartX, y: posY, id: 1 },
      ],
    });
    // Starting B flushes A (Commits -> 1) and keeps B pending
    await expect(commitCounter).toHaveText('Commits: 1');
    const cssDuringPosB = (await cssPreview.textContent()) ?? '';
    expect(cssDuringPosB).toContain(`linear-gradient(${angleAValue}deg,`);

    // 3. Delayed live pointermove from A (finger 0 moves to ~10% = ~36deg) arrives while B is active
    const angleStaleX = angleBox.x + angleBox.width * 0.1;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: angleStaleX, y: angleY, id: 0 },
        { x: posStartX, y: posY, id: 1 },
      ],
    });

    // Stale live update from A MUST be rejected via transactionId (angle stays angleAValue, B stays pending)
    await expect(cssPreview).toHaveText(cssDuringPosB);
    await expect(commitCounter).toHaveText('Commits: 1');

    // Delayed pointerup (commit) from A (finger 0 lifts) MUST NOT commit or disturb B
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [{ x: angleStaleX, y: angleY, id: 0 }],
    });
    await expect(cssPreview).toHaveText(cssDuringPosB);
    await expect(commitCounter).toHaveText('Commits: 1');

    // 4. Operation B moves to 60% and commits cleanly (Commits -> 2)
    const posEndX = posBox.x + posBox.width * 0.6;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: posEndX, y: posY, id: 1 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [{ x: posEndX, y: posY, id: 1 }],
    });
    await expect(cssPreview).toContainText(`linear-gradient(${angleAValue}deg,`);
    await expect(cssPreview).not.toHaveText(cssDuringPosB);
    await expect(commitCounter).toHaveText('Commits: 2');

    // 5. Next fresh drag on Angle UiSlider A (dragging to ~10%, even matching the previously rejected target!) works and commits cleanly (Commits -> 3)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: angleStaleX, y: angleY, id: 2 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [{ x: angleStaleX, y: angleY, id: 2 }],
    });
    const cssAfterNextAngleA = (await cssPreview.textContent()) ?? '';
    const nextAngleMatch = cssAfterNextAngleA.match(/linear-gradient\((\d+)deg,/);
    if (!nextAngleMatch) {
      throw new Error(`Expected new angle in CSS: ${cssAfterNextAngleA}`);
    }
    expect(Number(nextAngleMatch[1])).toBeLessThan(80);
    await expect(commitCounter).toHaveText('Commits: 3');
  });
});

test.describe('Mobile viewport & touch-capable interaction', () => {
  test.use({
    viewport: { width: 375, height: 667 },
    hasTouch: true,
    isMobile: true,
  });

  test('fits 375px viewport without overflow and supports touch interactions & touch pointercancel', async ({
    page,
  }) => {
    await page.goto('/?harness=ui-foundation');

    // No horizontal overflow at 375px width
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);

    // Touch tap opens UiSwitch and updates gradient
    const repeatingSwitch = page.getByRole('switch', { name: 'Repeating を有効にする' });
    await repeatingSwitch.tap();
    await expect(repeatingSwitch).toHaveAttribute('data-state', 'checked');

    // Touch tap opens Start Stop ColorPicker Popover inside 375px viewport bounds
    const startTrigger = page.getByRole('button', { name: /Start Stop の色を選択/ });
    const triggerBox = await startTrigger.boundingBox();
    if (!triggerBox) {
      throw new Error('Expected startTrigger boundingBox');
    }
    expect(triggerBox.height).toBeGreaterThanOrEqual(44);

    await startTrigger.tap();
    const popoverContent = page.locator('.ui-popover__content');
    await expect(popoverContent).toBeVisible();

    const popoverBox = await popoverContent.boundingBox();
    if (!popoverBox) {
      throw new Error('Expected popoverContent boundingBox');
    }
    expect(popoverBox.x).toBeGreaterThanOrEqual(0);
    expect(popoverBox.x + popoverBox.width).toBeLessThanOrEqual(375);
    expect(popoverBox.y).toBeGreaterThanOrEqual(0);
    expect(popoverBox.y + popoverBox.height).toBeLessThanOrEqual(667);

    const cssPreview = page.getByTestId('gradient-css');
    const commitCounter = page.getByTestId('commit-count');
    const beforeTouchCss = (await cssPreview.textContent()) ?? '';
    const beforeTouchCommits = (await commitCounter.textContent()) ?? '';

    const pad = popoverContent.getByTestId('color-area-pad');
    const padBox = await pad.boundingBox();
    if (!padBox) {
      throw new Error('Expected pad boundingBox on mobile');
    }

    // Touch pointercancel aborts cleanly without committing
    await pad.evaluate((el, rect) => {
      const pointerId = 21;
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.25,
          clientY: rect.y + rect.height * 0.25,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.8,
          clientY: rect.y + rect.height * 0.8,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId,
          pointerType: 'touch',
        }),
      );
    }, padBox);

    await expect(cssPreview).toHaveText(beforeTouchCss);
    await expect(commitCounter).toHaveText(beforeTouchCommits);

    // Touch pointerdown -> pointermove -> pointerup commits cleanly once
    await pad.evaluate((el, rect) => {
      const pointerId = 22;
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.2,
          clientY: rect.y + rect.height * 0.3,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId,
          pointerType: 'touch',
          clientX: rect.x + rect.width * 0.75,
          clientY: rect.y + rect.height * 0.25,
        }),
      );
      el.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId,
          pointerType: 'touch',
        }),
      );
    }, padBox);

    await expect(cssPreview).not.toHaveText(beforeTouchCss);
    await expect(commitCounter).toHaveText('Commits: 2');

    // Close Popover via touch tap on close button
    await popoverContent.getByRole('button', { name: '閉じる' }).tap();
    await expect(popoverContent).toBeHidden();

    // Open and close Dialog on mobile width without overflow
    await page.getByRole('button', { name: 'CSS・診断を表示' }).tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const dialogBox = await dialog.boundingBox();
    if (!dialogBox) {
      throw new Error('Expected dialog boundingBox on mobile');
    }
    expect(dialogBox.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(375);

    await dialog.getByRole('button', { name: 'ダイアログを閉じる' }).tap();
    await expect(dialog).toBeHidden();
  });
});
