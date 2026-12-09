import type { EditorView } from '@codemirror/view';
import { Tooltip } from 'antd';
import {
  Code,
  CodeBlock,
  Image,
  LinkSimple,
  ListBullets,
  ListNumbers,
  Quotes,
  Table,
  TextB,
  TextHOne,
  TextHTwo,
  TextItalic,
  TextStrikethrough,
  TreeStructure,
} from '@phosphor-icons/react';
import { insertCodeBlock, insertLink, insertTable, toggleHeading, toggleLinePrefix, wrapInline } from './editorCommands';
import { useI18n } from '../../app/useI18n';

/** 源码视图格式工具栏：所有操作作用于 CodeMirror 当前选区。 */
export function EditorToolbar({
  getView,
  onImage,
  onMindmap,
}: {
  getView: () => EditorView | null;
  onImage: () => void;
  onMindmap: () => void;
}) {
  const { t } = useI18n();
  function run(action: (view: EditorView) => void) {
    return () => {
      const view = getView();
      if (view) action(view);
    };
  }

  const buttons = [
    { key: 'bold', title: t('粗体'), icon: <TextB size={15} weight="bold" />, action: run((view) => wrapInline(view, '**', '**', t('文本'))) },
    { key: 'italic', title: t('斜体'), icon: <TextItalic size={15} />, action: run((view) => wrapInline(view, '_', '_', t('文本'))) },
    {
      key: 'strike',
      title: t('删除线'),
      icon: <TextStrikethrough size={15} />,
      action: run((view) => wrapInline(view, '~~', '~~', t('文本'))),
    },
    { key: 'sep1', separator: true },
    { key: 'h1', title: t('一级标题'), icon: <TextHOne size={15} />, action: run((view) => toggleHeading(view, 1)) },
    { key: 'h2', title: t('二级标题'), icon: <TextHTwo size={15} />, action: run((view) => toggleHeading(view, 2)) },
    { key: 'quote', title: t('引用'), icon: <Quotes size={15} />, action: run((view) => toggleLinePrefix(view, '> ')) },
    { key: 'sep2', separator: true },
    {
      key: 'ul',
      title: t('无序列表'),
      icon: <ListBullets size={15} />,
      action: run((view) => toggleLinePrefix(view, '- ')),
    },
    {
      key: 'ol',
      title: t('有序列表'),
      icon: <ListNumbers size={15} />,
      action: run((view) => toggleLinePrefix(view, '1. ')),
    },
    { key: 'code', title: t('行内代码'), icon: <Code size={15} />, action: run((view) => wrapInline(view, '`', '`', t('文本'))) },
    {
      key: 'codeblock',
      title: t('代码块'),
      icon: <CodeBlock size={15} />,
      action: run((view) => insertCodeBlock(view)),
    },
    { key: 'sep3', separator: true },
    { key: 'link', title: t('链接'), icon: <LinkSimple size={15} />, action: run((view) => insertLink(view, t('链接文字'))) },
    { key: 'table', title: t('插入表格'), icon: <Table size={15} />, action: run((view) => insertTable(view)) },
    { key: 'image', title: t('插入图片'), icon: <Image size={15} />, action: onImage },
    { key: 'mindmap', title: t('插入思维导图'), icon: <TreeStructure size={15} />, action: onMindmap },
  ];

  return (
    <div className="format-toolbar" role="toolbar" aria-label={t('格式工具栏')}>
      {buttons.map((button) =>
        'separator' in button && button.separator ? (
          <span key={button.key} className="fmt-sep" aria-hidden="true" />
        ) : (
          <Tooltip key={button.key} title={button.title} mouseEnterDelay={0.4}>
            <button
              type="button"
              className="fmt-btn"
              aria-label={button.title}
              onMouseDown={(event) => event.preventDefault()}
              onClick={button.action}
            >
              {'icon' in button ? button.icon : null}
            </button>
          </Tooltip>
        ),
      )}
    </div>
  );
}
