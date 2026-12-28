import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChangeSet, EditorSelection, EditorState } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import {
  LIVE_PREVIEW_REBUILD_DELAY_MS,
  livePreview,
  mapLivePreviewDecorations,
  type LivePreviewHandlers,
} from '../livePreview';

function ranges(set: DecorationSet) {
  const result: Array<{ from: number; to: number; cls?: string; widget: boolean }> = [];
  const cursor = set.iter();
  while (cursor.value) {
    const spec = cursor.value.spec as { class?: string; widget?: unknown };
    result.push({
      from: cursor.from,
      to: cursor.to,
      cls: spec.class,
      widget: Boolean(spec.widget),
    });
    cursor.next();
  }
  result.sort((a, b) => a.from - b.from || a.to - b.to || (a.cls ?? '').localeCompare(b.cls ?? ''));
  return result;
}

function pluginFor(view: EditorView, extension: ReturnType<typeof livePreview>) {
  const plugin = view.plugin(extension as never) as unknown as { decorations: DecorationSet } | null;
  if (!plugin) throw new Error('live preview plugin not found');
  return plugin;
}

const handlers: LivePreviewHandlers = {
  getNoteId: () => 'note-1',
  onFullscreen: () => {},
  onDelete: () => {},
};

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('mapLivePreviewDecorations', () => {
  it('keeps unaffected decorations mapped and drops decorations intersecting an edit', () => {
    const doc = 'hello world';
    const set = Decoration.set(
      [
        Decoration.mark({ class: 'first' }).range(0, 5),
        Decoration.mark({ class: 'second' }).range(6, 11),
        Decoration.line({ class: 'line' }).range(0),
      ],
      true,
    );

    const editSecond = ChangeSet.of({ from: 8, insert: 'X' }, doc.length);
    const mapped = mapLivePreviewDecorations(set, editSecond);
    expect(ranges(mapped)).toEqual([
      { from: 0, to: 0, cls: 'line', widget: false },
      { from: 0, to: 5, cls: 'first', widget: false },
    ]);

    const editAtEdge = ChangeSet.of({ from: 5, insert: '!' }, doc.length);
    const edgeMapped = mapLivePreviewDecorations(set, editAtEdge);
    expect(ranges(edgeMapped)).toEqual([
      { from: 0, to: 0, cls: 'line', widget: false },
      { from: 0, to: 5, cls: 'first', widget: false },
      { from: 7, to: 12, cls: 'second', widget: false },
    ]);
  });

  it('drops decorations that become empty or sit at an edit point', () => {
    const doc = 'abc';
    const set = Decoration.set(
      [
        Decoration.mark({ class: 'mark' }).range(0, 2),
        Decoration.line({ class: 'line' }).range(0),
      ],
      true,
    );
    const deletion = ChangeSet.of({ from: 0, to: 2 }, doc.length);
    // 删除改动了第 0 行，行装饰与相交的 mark 一并丢弃，等待停顿后的全量重建。
    expect(ranges(mapLivePreviewDecorations(set, deletion))).toEqual([]);
  });
});

describe('livePreview debounced rebuild', () => {
  it('maps old decorations immediately and rebuilds full decorations after a pause', () => {
    vi.useFakeTimers();
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const extension = livePreview(handlers);
    const state = EditorState.create({
      doc: 'hello',
      selection: EditorSelection.cursor(5),
      extensions: [extension],
    });
    const view = new EditorView({ state, parent });
    try {
      const plugin = pluginFor(view, extension);
      const before = ranges(plugin.decorations).length;

      view.dispatch({
        changes: { from: 5, insert: ' **b**' },
        selection: EditorSelection.cursor(0),
      });
      // 输入期只走映射路径，不立即全量扫描；此时新语法尚未渲染。
      expect(ranges(plugin.decorations).length).toBe(before);

      vi.advanceTimersByTime(LIVE_PREVIEW_REBUILD_DELAY_MS - 1);
      expect(ranges(plugin.decorations).length).toBe(before);
      expect(view.dom.querySelector('.cm-lp-strong')).toBeNull();

      vi.advanceTimersByTime(1);
      expect(ranges(plugin.decorations).some((range) => range.cls === 'cm-lp-strong')).toBe(true);
      expect(view.dom.querySelector('.cm-lp-strong')).not.toBeNull();
    } finally {
      view.destroy();
    }
  });

  it('resets the debounce timer across rapid edits and selection changes', () => {
    vi.useFakeTimers();
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const extension = livePreview(handlers);
    const state = EditorState.create({
      doc: 'hello',
      selection: EditorSelection.cursor(5),
      extensions: [extension],
    });
    const view = new EditorView({ state, parent });
    try {
      const plugin = pluginFor(view, extension);
      view.dispatch({ changes: { from: 5, insert: ' **a**' }, selection: EditorSelection.cursor(0) });
      vi.advanceTimersByTime(LIVE_PREVIEW_REBUILD_DELAY_MS - 10);
      view.dispatch({ changes: { from: 11, insert: 'x' }, selection: EditorSelection.cursor(12) });
      vi.advanceTimersByTime(LIVE_PREVIEW_REBUILD_DELAY_MS - 10);
      expect(ranges(plugin.decorations).some((range) => range.cls === 'cm-lp-strong')).toBe(false);

      vi.advanceTimersByTime(10);
      expect(ranges(plugin.decorations).some((range) => range.cls === 'cm-lp-strong')).toBe(true);
    } finally {
      view.destroy();
    }
  });

  it('rebuilds selection-dependent decorations only after the debounce delay', () => {
    vi.useFakeTimers();
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const extension = livePreview(handlers);
    const state = EditorState.create({
      doc: '**b** tail',
      selection: EditorSelection.cursor(0),
      extensions: [extension],
    });
    const view = new EditorView({ state, parent });
    try {
      const plugin = pluginFor(view, extension);
      expect(ranges(plugin.decorations).some((range) => range.cls === 'cm-lp-strong')).toBe(false);

      view.dispatch({ selection: EditorSelection.cursor(10) });
      expect(ranges(plugin.decorations).some((range) => range.cls === 'cm-lp-strong')).toBe(false);

      vi.advanceTimersByTime(LIVE_PREVIEW_REBUILD_DELAY_MS);
      expect(ranges(plugin.decorations).some((range) => range.cls === 'cm-lp-strong')).toBe(true);
    } finally {
      view.destroy();
    }
  });
});

function initialRanges(doc: string) {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const extension = livePreview(handlers);
  const state = EditorState.create({
    doc: `${doc}\n`,
    selection: EditorSelection.cursor(doc.length + 1),
    extensions: [extension],
  });
  const view = new EditorView({ state, parent });
  try {
    return ranges(pluginFor(view, extension).decorations);
  } finally {
    view.destroy();
  }
}

describe('livePreview syntax without lookbehind regexes', () => {
  it('finds emphasis without treating snake_case underscores as markers', () => {
    const doc = '*a* _b_ snake_case **c**';
    const result = initialRanges(doc);
    const em = result
      .filter((range) => range.cls === 'cm-lp-em')
      .map((range) => [range.from, range.to]);
    expect(em).toEqual([
      [1, 2],
      [5, 6],
    ]);
    expect(result.filter((range) => range.cls === 'cm-lp-strong')).toHaveLength(1);
  });

  it('finds a later emphasis after skipping a lookbehind-rejected start', () => {
    const doc = '**a* b*';
    const em = initialRanges(doc)
      .filter((range) => range.cls === 'cm-lp-em')
      .map((range) => [range.from, range.to]);
    expect(em).toEqual([[4, 6]]);
  });

  it('recognizes unescaped footnotes, inline math and standalone emoji widgets', () => {
    const doc = '$x$ $ y$ $z $ \\$w$ [^1] \\[^2] :smile: x:smile: :smile::heart:';
    const widgets = initialRanges(doc)
      .filter((range) => range.widget)
      .map((range) => doc.slice(range.from, range.to));
    expect(widgets).toEqual(['$x$', '[^1]', ':smile:', ':smile:', ':heart:']);
  });
});

describe('livePreview edge cases', () => {
  it('toggles the live checkbox after an edit in the debounce window', () => {
    vi.useFakeTimers();
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const extension = livePreview(handlers);
    const state = EditorState.create({
      doc: '- [ ] task',
      selection: EditorSelection.cursor(10),
      extensions: [extension],
    });
    const view = new EditorView({ state, parent });
    try {
      const checkbox = view.dom.querySelector<HTMLInputElement>('.cm-lp-task input');
      expect(checkbox).not.toBeNull();
      view.dispatch({ changes: { from: 0, insert: ' ' } });
      const liveCheckbox = view.dom.querySelector<HTMLInputElement>('.cm-lp-task input');
      liveCheckbox!.checked = true;
      liveCheckbox!.dispatchEvent(new Event('change'));
      expect(view.state.doc.toString()).toBe(' - [x] task');
    } finally {
      view.destroy();
    }
  });

  it('does not close a four-backtick fence on an inner three-backtick line', () => {
    const doc = ['````md', '```', 'code', '```', '````'].join('\n');
    const result = initialRanges(doc);
    const fenceLines = result.filter((range) => range.cls === 'cm-lp-fence');
    const codeLines = result.filter((range) => range.cls?.includes('cm-lp-codeblock'));
    expect(fenceLines).toHaveLength(2);
    expect(codeLines).toHaveLength(3);
  });

  it('renders inline math when the closing dollar is followed by a digit', () => {
    const doc = '$x$1';
    const widgets = initialRanges(doc)
      .filter((range) => range.widget)
      .map((range) => doc.slice(range.from, range.to));
    expect(widgets).toEqual(['$x$']);
  });

  it('does not render wiki links longer than the backend 300-character limit', () => {
    const doc = `[[${'a'.repeat(301)}]]`;
    expect(initialRanges(doc).filter((range) => range.widget)).toHaveLength(0);
  });

  it('renders colored highlight with per-color marks and default yellow', () => {
    const marks = (doc: string) =>
      initialRanges(doc)
        .filter((range) => range.cls?.includes('cm-lp-mark'))
        .map((range) => [range.from, range.to, range.cls]);
    expect(marks('=={green}文字==')).toEqual([[9, 11, 'cm-lp-mark cm-lp-mark-green']]);
    expect(marks('=={orange}文字==')).toEqual([[10, 12, 'cm-lp-mark cm-lp-mark-orange']]);
    expect(marks('=={yellow}文字==')).toEqual([[10, 12, 'cm-lp-mark']]);
    expect(marks('=={silver}文字==')).toEqual([[2, 12, 'cm-lp-mark']]);
  });

  it('renders inline sup and sub HTML as widgets', () => {
    const doc = 'H<sub>2</sub>O x<sup>2</sup>';
    const widgets = initialRanges(doc)
      .filter((range) => range.widget)
      .map((range) => doc.slice(range.from, range.to));
    expect(widgets).toEqual(['<sub>2</sub>', '<sup>2</sup>']);
  });
});
