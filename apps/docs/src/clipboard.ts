export interface ClipboardRuntime {
  readonly navigator?: {
    readonly clipboard?: {
      readonly writeText?: (text: string) => Promise<void>;
    };
  };
  readonly document?: {
    readonly body?: {
      readonly appendChild: (node: HTMLTextAreaElement) => unknown;
      readonly removeChild: (node: HTMLTextAreaElement) => unknown;
    } | null;
    readonly createElement?: (tag: 'textarea') => HTMLTextAreaElement;
    readonly execCommand?: (command: string) => boolean;
  };
}

/**
 * Copies text to the clipboard and returns true only when an underlying copy
 * mechanism explicitly succeeded (Clipboard API resolved or execCommand returned true).
 */
export async function copyTextToClipboard(
  text: string,
  runtime: ClipboardRuntime = globalThis as unknown as ClipboardRuntime,
): Promise<boolean> {
  if (!text) {
    return false;
  }

  const clipboard = runtime.navigator?.clipboard;
  const writeText = clipboard?.writeText;
  if (typeof writeText === 'function') {
    try {
      await writeText.call(clipboard, text);
      return true;
    } catch {
      // Fall through to legacy execCommand fallback when Clipboard API rejects
    }
  }

  const doc = runtime.document;
  if (
    doc &&
    typeof doc.createElement === 'function' &&
    typeof doc.execCommand === 'function' &&
    doc.body
  ) {
    let textarea: HTMLTextAreaElement | null = null;
    try {
      textarea = doc.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      doc.body.appendChild(textarea);
      textarea.select();
      return doc.execCommand('copy') === true;
    } catch {
      return false;
    } finally {
      if (textarea) {
        try {
          doc.body.removeChild(textarea);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  }

  return false;
}
