import { describe, expect, it, vi } from 'vitest';
import { copyTextToClipboard, type ClipboardRuntime } from './clipboard.ts';

function createMockDocument(
  execCommandResult: boolean | Error,
): NonNullable<ClipboardRuntime['document']> {
  const appended: HTMLTextAreaElement[] = [];
  return {
    body: {
      appendChild(node: HTMLTextAreaElement) {
        appended.push(node);
        return node;
      },
      removeChild(node: HTMLTextAreaElement) {
        const idx = appended.indexOf(node);
        if (idx !== -1) {
          appended.splice(idx, 1);
        }
        return node;
      },
    },
    createElement() {
      return {
        value: '',
        style: {},
        setAttribute: vi.fn(),
        select: vi.fn(),
      } as unknown as HTMLTextAreaElement;
    },
    execCommand() {
      if (execCommandResult instanceof Error) {
        throw execCommandResult;
      }
      return execCommandResult;
    },
  };
}

describe('copyTextToClipboard', () => {
  it('returns true when Clipboard API writeText resolves', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const result = await copyTextToClipboard('linear-gradient(red, blue)', {
      navigator: { clipboard: { writeText } },
    });
    expect(result).toBe(true);
    expect(writeText).toHaveBeenCalledWith('linear-gradient(red, blue)');
  });

  it('falls back to execCommand when Clipboard API rejects and returns true only if execCommand returns true', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('Permission denied'));
    const ok = await copyTextToClipboard('linear-gradient(red, blue)', {
      navigator: { clipboard: { writeText } },
      document: createMockDocument(true),
    });
    expect(ok).toBe(true);

    const failed = await copyTextToClipboard('linear-gradient(red, blue)', {
      navigator: { clipboard: { writeText } },
      document: createMockDocument(false),
    });
    expect(failed).toBe(false);
  });

  it('returns false when Clipboard API is unavailable and execCommand returns false or throws', async () => {
    const falseResult = await copyTextToClipboard('linear-gradient(red, blue)', {
      navigator: {},
      document: createMockDocument(false),
    });
    expect(falseResult).toBe(false);

    const thrownResult = await copyTextToClipboard('linear-gradient(red, blue)', {
      navigator: {},
      document: createMockDocument(new Error('execCommand unsupported')),
    });
    expect(thrownResult).toBe(false);
  });

  it('returns false when neither Clipboard API nor document is available, or text is empty', async () => {
    expect(await copyTextToClipboard('linear-gradient(red, blue)', {})).toBe(false);
    expect(
      await copyTextToClipboard('', {
        navigator: { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } },
      }),
    ).toBe(false);
  });
});
