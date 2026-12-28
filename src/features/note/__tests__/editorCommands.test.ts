import { afterEach, describe, expect, it } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { insertCallout } from '../editorCommands';

const views: EditorView[] = [];

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.innerHTML = '';
});

function makeView(doc: string, from: number, to = from) {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: EditorSelection.range(from, to),
    }),
    parent,
  });
  views.push(view);
  return view;
}

describe('insertCallout', () => {
  it('inserts a placeholder callout with blank-line padding and selects the placeholder', () => {
    const view = makeView('abc', 3);
    insertCallout(view, 'tip');
    expect(view.state.doc.toString()).toBe('abc\n\n> [!TIP]\n> 提示内容\n');
    const { from, to } = view.state.selection.main;
    expect(view.state.sliceDoc(from, to)).toBe('提示内容');
  });

  it('quotes selected lines and isolates the block from surrounding text', () => {
    const view = makeView('前文 一\n二 后文', 3, 6);
    insertCallout(view, 'warning');
    expect(view.state.doc.toString()).toBe('前文 \n\n> [!WARNING]\n> 一\n> 二\n\n 后文');
    expect(view.state.selection.main.empty).toBe(true);
  });

  it('keeps a single blank line when the selection ends at a line break', () => {
    const view = makeView('line1\nline2', 0, 5);
    insertCallout(view, 'note');
    expect(view.state.doc.toString()).toBe('> [!NOTE]\n> line1\n\nline2');
  });

  it('quotes blank lines inside the selection and trims trailing newlines', () => {
    const view = makeView('一\n\n二\n', 0, 5);
    insertCallout(view, 'caution');
    expect(view.state.doc.toString()).toBe('> [!CAUTION]\n> 一\n>\n> 二');
  });
});
