import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import type { MindMapDoc } from '../../../lib/mindmap';
import { MindMapModal } from '../MindMapModal';

interface MockMindMapData {
  layout: string;
  theme: { template: string };
  root: { data: { text?: string }; children?: unknown[] };
}

const mockState = vi.hoisted(() => ({
  docs: [] as MindMapDoc[],
  currentData: null as MockMindMapData | null,
}));

vi.mock('../../../lib/mindmapView', () => ({
  createMindMap: async (_el: HTMLElement, doc: MindMapDoc) => {
    mockState.docs.push(doc);
    return {
      renderer: { root: { active: vi.fn() } },
      getData: () => mockState.currentData ?? { root: doc.root, layout: doc.layout, theme: { template: doc.theme } },
      getSvgData: () => ({ svgHTML: '<svg></svg>' }),
      destroy: vi.fn(),
      resize: vi.fn(),
      setLayout: vi.fn(),
      setTheme: vi.fn(),
      view: { fit: vi.fn() },
    };
  },
}));

const { t } = vi.hoisted(() => ({ t: (text: string) => text }));
vi.mock('../../../app/useI18n', () => ({
  useI18n: () => ({ t, lang: 'zh-CN' }),
}));

vi.mock('../MindMapToolbar', () => ({
  MindMapToolbar: () => null,
}));

vi.mock('../../../components/Overlays', () => ({
  Modal: ({
    open,
    children,
    footer,
  }: {
    open: boolean;
    children: React.ReactNode;
    footer?: React.ReactNode;
  }) =>
    open ? (
      <section>
        <div>{children}</div>
        <footer>{footer}</footer>
      </section>
    ) : null,
}));

class ResizeObserverStub {
  observe() {}
  disconnect() {}
}

beforeEach(() => {
  mockState.docs = [];
  mockState.currentData = null;
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    callback(0);
    return 1;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MindMapModal draft lifecycle', () => {
  it('reopens a canceled new mindmap with a fresh default document', async () => {
    const { rerender } = render(
      <MindMapModal open={false} onClose={vi.fn()} onInsert={vi.fn()} />,
    );

    rerender(<MindMapModal open onClose={vi.fn()} onInsert={vi.fn()} />);
    await waitFor(() => expect(mockState.docs).toHaveLength(1));
    expect(mockState.docs[0].root.data.text).toBe('中心主题');

    // 模拟用户在画布中修改后直接取消关闭。
    mockState.currentData = {
      layout: 'logicalStructure',
      theme: { template: 'default' },
      root: { data: { text: '已取消的中心主题' } },
    };
    rerender(<MindMapModal open={false} onClose={vi.fn()} onInsert={vi.fn()} />);

    rerender(<MindMapModal open onClose={vi.fn()} onInsert={vi.fn()} />);
    await waitFor(() => expect(mockState.docs).toHaveLength(2));
    expect(mockState.docs[1].root.data.text).toBe('中心主题');
  });

  it('reopens an edited mindmap from its initial document instead of canceled edits', async () => {
    const initialDoc: MindMapDoc = {
      version: 1,
      layout: 'mindMap',
      theme: 'paper',
      root: { data: { text: '原始导图' } },
    };
    const { rerender } = render(
      <MindMapModal open initialDoc={initialDoc} onClose={vi.fn()} onInsert={vi.fn()} />,
    );
    await waitFor(() => expect(mockState.docs).toHaveLength(1));
    expect(mockState.docs[0].root.data.text).toBe('原始导图');

    mockState.currentData = {
      layout: 'mindMap',
      theme: { template: 'paper' },
      root: { data: { text: '取消前修改' } },
    };
    rerender(<MindMapModal open={false} onClose={vi.fn()} onInsert={vi.fn()} />);
    rerender(<MindMapModal open initialDoc={initialDoc} onClose={vi.fn()} onInsert={vi.fn()} />);

    await waitFor(() => expect(mockState.docs).toHaveLength(2));
    expect(mockState.docs[1].root.data.text).toBe('原始导图');
  });
});
