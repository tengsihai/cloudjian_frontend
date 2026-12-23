import { localize } from './i18n';

const copiedTimers = new WeakMap<HTMLButtonElement, number>();

/** 复制文本到剪贴板；优先 Clipboard API，失败时回退到 execCommand。 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 回退到 execCommand
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function resetButton(button: HTMLButtonElement) {
  button.textContent = localize('复制');
  button.dataset.state = 'idle';
}

function bindCopy(button: HTMLButtonElement, getText: () => string) {
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    void (async () => {
      const ok = await copyText(getText());
      const previous = copiedTimers.get(button);
      if (previous !== undefined) window.clearTimeout(previous);
      button.textContent = localize(ok ? '已复制' : '复制失败，请手动选择复制');
      button.dataset.state = ok ? 'copied' : 'error';
      const timer = window.setTimeout(
        () => {
          copiedTimers.delete(button);
          if (button.isConnected) resetButton(button);
        },
        ok ? 1500 : 2400,
      );
      copiedTimers.set(button, timer);
    })();
  });
}

/** 创建带复制交互的代码块按钮，供预览区与所见即所得共用。 */
export function createCodeCopyButton(getText: () => string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'md-code-copy';
  button.dataset.state = 'idle';
  button.textContent = localize('复制');
  button.setAttribute('aria-label', localize('复制代码'));
  button.title = localize('复制代码');
  // 阻止按钮抢走编辑器焦点 / 移动光标。
  button.addEventListener('mousedown', (event) => event.preventDefault());
  bindCopy(button, getText);
  return button;
}

/**
 * 给预览区（笔记预览 / 分屏预览 / 公开分享页）的代码块添加复制按钮。
 * 可重复调用：已包裹的代码块只更新按钮文案。
 */
export function hydrateCodeCopyButtons(container: HTMLElement): void {
  const pres = Array.from(container.querySelectorAll<HTMLPreElement>('pre'));
  for (const pre of pres) {
    const code = pre.querySelector<HTMLElement>(':scope > code');
    if (!code) continue;
    // 思维导图的源码 pre 在预览中隐藏，不需要复制按钮。
    if (pre.closest('.md-mindmap, .md-mindmap-svg')) continue;

    let wrapper = pre.parentElement;
    if (!wrapper || !wrapper.classList.contains('md-code-block')) {
      wrapper = document.createElement('div');
      wrapper.className = 'md-code-block';
      pre.replaceWith(wrapper);
      const toolbar = document.createElement('div');
      toolbar.className = 'md-code-toolbar';
      wrapper.append(toolbar, pre);
    }
    let toolbar = wrapper.querySelector<HTMLElement>(':scope > .md-code-toolbar');
    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.className = 'md-code-toolbar';
      wrapper.insertBefore(toolbar, pre);
    }
    let button = toolbar.querySelector<HTMLButtonElement>(':scope > .md-code-copy');
    if (!button) {
      button = createCodeCopyButton(() => pre.querySelector('code')?.textContent ?? '');
      toolbar.appendChild(button);
    } else {
      if (button.dataset.state === 'idle' || !button.dataset.state) {
        button.textContent = localize('复制');
      }
      button.setAttribute('aria-label', localize('复制代码'));
      button.title = localize('复制代码');
    }
  }
}
