import { StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';

export interface FindMatch {
  from: number;
  to: number;
  current: boolean;
}

/** 正文查找浮窗把匹配范围推给编辑器，用于高亮全部匹配与当前项。 */
export const setFindMatches = StateEffect.define<FindMatch[]>();

const findMatchesField = StateField.define<FindMatch[]>({
  create: () => [],
  update(matches, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setFindMatches)) return effect.value;
    }
    // 文档变化后旧位置可能失效，先清空；浮窗会按新正文重新计算并推送。
    return tr.docChanged ? [] : matches;
  },
});

const matchMark = Decoration.mark({ class: 'find-match' });
const currentMark = Decoration.mark({ class: 'find-match find-match-current' });

function buildDecorations(view: EditorView): DecorationSet {
  const matches = view.state.field(findMatchesField);
  if (!matches.length) return Decoration.none;
  const ranges = matches
    .filter((match) => match.from < match.to)
    .sort((a, b) => a.from - b.from)
    .map((match) => (match.current ? currentMark : matchMark).range(match.from, match.to));
  return Decoration.set(ranges, true);
}

const highlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }

    update(update: ViewUpdate) {
      const touched = update.transactions.some((tr) =>
        tr.effects.some((effect) => effect.is(setFindMatches)),
      );
      if (touched || update.docChanged) this.decorations = buildDecorations(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export function findHighlight(): Extension {
  return [findMatchesField, highlighter];
}
