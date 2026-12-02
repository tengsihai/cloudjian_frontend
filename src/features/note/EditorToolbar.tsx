import type { EditorView } from '@codemirror/view';
import { Tooltip } from 'antd';
import {
  BoldOutlined,
  CodeOutlined,
  CodeSandboxOutlined,
  ItalicOutlined,
  LinkOutlined,
  OrderedListOutlined,
  PartitionOutlined,
  PictureOutlined,
  StrikethroughOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { insertCodeBlock, insertLink, toggleHeading, toggleLinePrefix, wrapInline } from './editorCommands';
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
    { key: 'bold', title: t('粗体'), icon: <BoldOutlined />, action: run((view) => wrapInline(view, '**', '**', t('文本'))) },
    { key: 'italic', title: t('斜体'), icon: <ItalicOutlined />, action: run((view) => wrapInline(view, '_', '_', t('文本'))) },
    {
      key: 'strike',
      title: t('删除线'),
      icon: <StrikethroughOutlined />,
      action: run((view) => wrapInline(view, '~~', '~~', t('文本'))),
    },
    { key: 'sep1', separator: true },
    { key: 'h1', title: t('一级标题'), label: 'H1', action: run((view) => toggleHeading(view, 1)) },
    { key: 'h2', title: t('二级标题'), label: 'H2', action: run((view) => toggleHeading(view, 2)) },
    { key: 'quote', title: t('引用'), label: '❝', action: run((view) => toggleLinePrefix(view, '> ')) },
    { key: 'sep2', separator: true },
    {
      key: 'ul',
      title: t('无序列表'),
      icon: <UnorderedListOutlined />,
      action: run((view) => toggleLinePrefix(view, '- ')),
    },
    {
      key: 'ol',
      title: t('有序列表'),
      icon: <OrderedListOutlined />,
      action: run((view) => toggleLinePrefix(view, '1. ')),
    },
    { key: 'code', title: t('行内代码'), icon: <CodeOutlined />, action: run((view) => wrapInline(view, '`', '`', t('文本'))) },
    {
      key: 'codeblock',
      title: t('代码块'),
      icon: <CodeSandboxOutlined />,
      action: run((view) => insertCodeBlock(view)),
    },
    { key: 'sep3', separator: true },
    { key: 'link', title: t('链接'), icon: <LinkOutlined />, action: run((view) => insertLink(view, t('链接文字'))) },
    { key: 'image', title: t('插入图片'), icon: <PictureOutlined />, action: onImage },
    { key: 'mindmap', title: t('插入思维导图'), icon: <PartitionOutlined />, action: onMindmap },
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
              {'icon' in button && button.icon ? button.icon : button.label}
            </button>
          </Tooltip>
        ),
      )}
    </div>
  );
}
