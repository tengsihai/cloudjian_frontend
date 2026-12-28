import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { EditorToolbar } from '../EditorToolbar';

vi.mock('../../../app/useI18n', () => ({
  useI18n: () => ({ t: (text: string) => text, lang: 'zh-CN' }),
}));

const views: EditorView[] = [];

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  cleanup();
  document.body.innerHTML = '';
});

function setup(doc = '') {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: doc ? EditorSelection.range(0, doc.length) : EditorSelection.cursor(0),
    }),
    parent,
  });
  views.push(view);
  render(
    <EditorToolbar
      getView={() => view}
      onImage={() => {}}
      onMindmap={() => {}}
      onFile={() => {}}
      onEmbed={() => {}}
    />,
  );
  return view;
}

function pickMarkColor(color: string) {
  fireEvent.click(screen.getByRole('button', { name: '文字高亮' }));
  fireEvent.click(screen.getByRole('menuitem', { name: color }));
}

describe('EditorToolbar highlight colors and sup/sub', () => {
  it('wraps the selection with the picked highlight color', () => {
    const view = setup('文字');
    pickMarkColor('绿色');
    expect(view.state.doc.toString()).toBe('=={green}文字==');
  });

  it('uses plain == for yellow and inserts a selected placeholder when empty', () => {
    const view = setup('');
    pickMarkColor('黄色');
    expect(view.state.doc.toString()).toBe('==文本==');
    const { from, to } = view.state.selection.main;
    expect(view.state.sliceDoc(from, to)).toBe('文本');

    cleanup();
    const redView = setup('');
    pickMarkColor('红色');
    expect(redView.state.doc.toString()).toBe('=={red}文本==');
    const redSelection = redView.state.selection.main;
    expect(redView.state.sliceDoc(redSelection.from, redSelection.to)).toBe('文本');
  });

  it('offers the additional highlight colors in the menu', () => {
    const view = setup('文字');
    fireEvent.click(screen.getByRole('button', { name: '文字高亮' }));
    expect(screen.getAllByRole('menuitem')).toHaveLength(13);
    fireEvent.click(screen.getByRole('menuitem', { name: '橙色' }));
    expect(view.state.doc.toString()).toBe('=={orange}文字==');

    cleanup();
    const pinkView = setup('文字');
    pickMarkColor('粉色');
    expect(pinkView.state.doc.toString()).toBe('=={pink}文字==');
  });

  it('wraps with sup and sub tags and selects the placeholder', () => {
    const supView = setup('');
    fireEvent.click(screen.getByRole('button', { name: '上标' }));
    expect(supView.state.doc.toString()).toBe('<sup>文本</sup>');
    const supSelection = supView.state.selection.main;
    expect(supView.state.sliceDoc(supSelection.from, supSelection.to)).toBe('文本');

    cleanup();
    const subView = setup('');
    fireEvent.click(screen.getByRole('button', { name: '下标' }));
    expect(subView.state.doc.toString()).toBe('<sub>文本</sub>');
    const subSelection = subView.state.selection.main;
    expect(subView.state.sliceDoc(subSelection.from, subSelection.to)).toBe('文本');
  });
});

describe('EditorToolbar callout menu', () => {
  it('offers five callout types and inserts a selected placeholder', () => {
    const view = setup('');
    fireEvent.click(screen.getByRole('button', { name: '提示块' }));
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(5);
    expect(items.map((item) => item.textContent)).toEqual(['说明', '提示', '重要', '警告', '注意']);
    fireEvent.click(screen.getByRole('menuitem', { name: '警告' }));
    expect(view.state.doc.toString()).toBe('> [!WARNING]\n> 提示内容\n');
    const { from, to } = view.state.selection.main;
    expect(view.state.sliceDoc(from, to)).toBe('提示内容');
  });

  it('wraps selected lines as the callout body', () => {
    const view = setup('第一行\n第二行');
    fireEvent.click(screen.getByRole('button', { name: '提示块' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '提示' }));
    expect(view.state.doc.toString()).toBe('> [!TIP]\n> 第一行\n> 第二行');
  });
});
