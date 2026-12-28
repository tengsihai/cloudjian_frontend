import { useState, type ReactNode } from 'react';
import type { EditorView } from '@codemirror/view';
import { insertEmptyMarkdownTable } from 'codemirror-markdown-tables';
import { Button, Dropdown, Tooltip } from '../../ui';
import { ArrowLeftRight, Blocks, Bold, Cable, ChartColumn, ChartNoAxesColumn, ChartPie, Code, FileChartColumn, FlaskConical, GanttChart, GitBranch, GitFork, Globe, Heading, Heading1, Heading2, Heading3, Heading4, Heading5, Heading6, Highlighter, Image, Italic, Link, List, ListOrdered, ListTodo, MessageSquareText, MonitorPlay, Music, Network, Package, Paperclip, Presentation, Quote, Shapes, Sigma, SquareCode, Strikethrough, Subscript, Superscript, Table, Underline, Video, WandSparkles, Waypoints, Workflow } from 'lucide-react';
import { formatMarkdownDocument, insertCallout, insertChemistryFormula, insertCodeBlock, insertDiagram, insertLink, insertMathFormula, toggleHeading, toggleLinePrefix, toggleTaskList, wrapInline } from './editorCommands';
import { CALLOUT_TYPES, calloutIconPath, type CalloutType } from '../../lib/callouts';
import { MERMAID_TEMPLATES } from '../../lib/mermaidTemplates';
import { MARK_COLORS, type MarkColor } from '../../lib/markdown';
import type { EmbedKind } from '../../lib/embeds';
import { useI18n } from '../../app/useI18n';

const TABLE_GRID_MAX = 8;

const MARK_COLOR_LABELS: Record<MarkColor, string> = {
  yellow: '黄色',
  green: '绿色',
  blue: '蓝色',
  purple: '紫色',
  red: '红色',
  orange: '橙色',
  pink: '粉色',
  cyan: '青色',
  teal: '青绿色',
  lime: '黄绿色',
  indigo: '靛蓝色',
  brown: '棕色',
  gray: '灰色',
};

const HEADING_OPTIONS = [
  { level: 1, label: '一级标题', icon: <Heading1 size={14} /> },
  { level: 2, label: '二级标题', icon: <Heading2 size={14} /> },
  { level: 3, label: '三级标题', icon: <Heading3 size={14} /> },
  { level: 4, label: '四级标题', icon: <Heading4 size={14} /> },
  { level: 5, label: '五级标题', icon: <Heading5 size={14} /> },
  { level: 6, label: '六级标题', icon: <Heading6 size={14} /> },
];

const CALLOUT_LABELS: Record<CalloutType, string> = {
  note: '说明',
  tip: '提示',
  important: '重要',
  warning: '警告',
  caution: '注意',
};

function CalloutMenuIcon({ type }: { type: CalloutType }) {
  return (
    <svg
      className={`callout-menu-icon callout-menu-icon-${type}`}
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d={calloutIconPath(type)} />
    </svg>
  );
}

const DIAGRAM_ICONS: Record<string, ReactNode> = {
  flowchart: <Workflow size={14} />,
  sequence: <ArrowLeftRight size={14} />,
  class: <Shapes size={14} />,
  state: <Waypoints size={14} />,
  er: <Network size={14} />,
  gantt: <GanttChart size={14} />,
  pie: <ChartPie size={14} />,
  git: <GitBranch size={14} />,
  timeline: <Presentation size={14} />,
  quadrant: <ChartNoAxesColumn size={14} />,
  xychart: <ChartColumn size={14} />,
  sankey: <Cable size={14} />,
  architecture: <Blocks size={14} />,
  kanban: <Package size={14} />,
  block: <Blocks size={14} />,
  packet: <FileChartColumn size={14} />,
};

/** 插入表格前的行列选择器：鼠标滑过格子即预览大小，点击插入。 */
function TableSizePicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const { t } = useI18n();
  const [hover, setHover] = useState({ rows: 0, cols: 0 });
  return (
    <div className="table-size-picker" onMouseLeave={() => setHover({ rows: 0, cols: 0 })}>
      <div className="table-size-grid" role="grid" aria-label={t('选择表格大小')}>
        {Array.from({ length: TABLE_GRID_MAX }, (_, row) =>
          Array.from({ length: TABLE_GRID_MAX }, (_, col) => {
            const active = row < hover.rows && col < hover.cols;
            return (
              <button
                key={`${row}-${col}`}
                type="button"
                role="gridcell"
                className={active ? 'on' : ''}
                aria-label={`${row + 1} × ${col + 1}`}
                onMouseEnter={() => setHover({ rows: row + 1, cols: col + 1 })}
                onFocus={() => setHover({ rows: row + 1, cols: col + 1 })}
                onClick={() => onPick(row + 1, col + 1)}
              />
            );
          }),
        )}
      </div>
      <div className="table-size-label">
        {hover.rows ? `${hover.rows} × ${hover.cols}` : t('选择表格大小')}
      </div>
    </div>
  );
}

/** 源码视图格式工具栏：所有操作作用于 CodeMirror 当前选区。 */
export function EditorToolbar({
  getView,
  onImage,
  onMindmap,
  onFile,
  onEmbed,
}: {
  getView: () => EditorView | null;
  onImage: () => void;
  onMindmap: () => void;
  onFile: () => void;
  onEmbed: (kind: EmbedKind) => void;
}) {
  const { t } = useI18n();
  const [markOpen, setMarkOpen] = useState(false);
  const [headingOpen, setHeadingOpen] = useState(false);
  const [calloutOpen, setCalloutOpen] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [embedOpen, setEmbedOpen] = useState(false);
  function run(action: (view: EditorView) => void) {
    return () => {
      const view = getView();
      if (view) action(view);
    };
  }

  const buttons = [
    { key: 'bold', title: t('粗体'), icon: <Bold size={15} />, action: run((view) => wrapInline(view, '**', '**', t('文本'))) },
    { key: 'italic', title: t('斜体'), icon: <Italic size={15} />, action: run((view) => wrapInline(view, '_', '_', t('文本'))) },
    {
      key: 'underline',
      title: t('下划线'),
      icon: <Underline size={15} />,
      action: run((view) => wrapInline(view, '<u>', '</u>', t('文本'))),
    },
    {
      key: 'strike',
      title: t('删除线'),
      icon: <Strikethrough size={15} />,
      action: run((view) => wrapInline(view, '~~', '~~', t('文本'))),
    },
    // 文字高亮使用颜色下拉菜单，action 仅用于保持按钮数组形状一致。
    { key: 'mark', title: t('文字高亮'), icon: <Highlighter size={15} />, action: () => {} },
    {
      key: 'sup',
      title: t('上标'),
      icon: <Superscript size={15} />,
      action: run((view) => wrapInline(view, '<sup>', '</sup>', t('文本'))),
    },
    {
      key: 'sub',
      title: t('下标'),
      icon: <Subscript size={15} />,
      action: run((view) => wrapInline(view, '<sub>', '</sub>', t('文本'))),
    },
    { key: 'sep1', separator: true },
    // 标题按钮使用 H1–H6 下拉菜单，action 仅用于保持按钮数组形状一致。
    { key: 'heading', title: t('标题级别'), icon: <Heading size={15} />, action: () => {} },
    { key: 'quote', title: t('引用'), icon: <Quote size={15} />, action: run((view) => toggleLinePrefix(view, '> ')) },
    // 提示块按钮使用类型下拉菜单，action 仅用于保持按钮数组形状一致。
    { key: 'callout', title: t('提示块'), icon: <MessageSquareText size={15} />, action: () => {} },
    { key: 'sep2', separator: true },
    {
      key: 'ul',
      title: t('无序列表'),
      icon: <List size={15} />,
      action: run((view) => toggleLinePrefix(view, '- ')),
    },
    {
      key: 'ol',
      title: t('有序列表'),
      icon: <ListOrdered size={15} />,
      action: run((view) => toggleLinePrefix(view, '1. ')),
    },
    {
      key: 'task',
      title: t('任务列表'),
      icon: <ListTodo size={15} />,
      action: run((view) => toggleTaskList(view)),
    },
    { key: 'code', title: t('行内代码'), icon: <Code size={15} />, action: run((view) => wrapInline(view, '`', '`', t('文本'))) },
    {
      key: 'codeblock',
      title: t('代码块'),
      icon: <SquareCode size={15} />,
      action: run((view) => insertCodeBlock(view)),
    },
    {
      key: 'math',
      title: t('插入数学公式'),
      icon: <Sigma size={15} />,
      action: run((view) => insertMathFormula(view)),
    },
    {
      key: 'chem',
      title: t('插入化学公式'),
      icon: <FlaskConical size={15} />,
      action: run((view) => insertChemistryFormula(view)),
    },
    { key: 'sep3', separator: true },
    { key: 'link', title: t('链接'), icon: <Link size={15} />, action: run((view) => insertLink(view, t('链接文字'))) },
    // 表格按钮使用行列选择器，action 仅用于保持按钮数组形状一致。
    { key: 'table', title: t('插入表格'), icon: <Table size={15} />, action: () => {} },
    { key: 'image', title: t('插入图片'), icon: <Image size={15} />, action: onImage },
    { key: 'file', title: t('附件'), icon: <Paperclip size={15} />, action: onFile },
    // 嵌入按钮使用类型下拉菜单，action 仅用于保持按钮数组形状一致。
    { key: 'embed', title: t('嵌入媒体'), icon: <MonitorPlay size={15} />, action: () => {} },
    { key: 'mindmap', title: t('插入思维导图'), icon: <GitFork size={15} />, action: onMindmap },
    // 图表按钮使用类型下拉菜单，action 仅用于保持按钮数组形状一致。
    { key: 'diagram', title: t('插入图表'), icon: <Workflow size={15} />, action: () => {} },
    { key: 'sep4', separator: true },
    {
      key: 'format',
      title: t('格式化文档'),
      icon: <WandSparkles size={15} />,
      action: run((view) => formatMarkdownDocument(view)),
    },
  ];

  return (
    <div className="format-toolbar" role="toolbar" aria-label={t('格式工具栏')}>
      {buttons.map((button) => {
        if ('separator' in button && button.separator) {
          return <span key={button.key} className="fmt-sep" aria-hidden="true" />;
        }
        if (button.key === 'mark') {
          return (
            <Tooltip
              key="mark"
              title={button.title}
              mouseEnterDelay={0.4}
              side="bottom"
              open={markOpen ? false : undefined}
            >
              <span>
                <Dropdown
                  open={markOpen}
                  onOpenChange={setMarkOpen}
                  placement="bottomLeft"
                  menu={{
                    scrollable: true,
                    items: MARK_COLORS.map((color) => ({
                      key: color,
                      label: t(MARK_COLOR_LABELS[color]),
                      icon: <span className={`mark-swatch mark-swatch-${color}`} aria-hidden="true" />,
                    })),
                    onClick: ({ key }) => {
                      const view = getView();
                      setMarkOpen(false);
                      if (!view) return;
                      const placeholder = t('文本');
                      if (key === 'yellow') wrapInline(view, '==', '==', placeholder);
                      else wrapInline(view, `=={${key}}`, '==', placeholder);
                    },
                  }}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="!h-6 !w-6 !p-0"
                    aria-label={button.title}
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    <Highlighter size={15} />
                  </Button>
                </Dropdown>
              </span>
            </Tooltip>
          );
        }
        if (button.key === 'heading') {
          return (
            <Tooltip
              key="heading"
              title={button.title}
              mouseEnterDelay={0.4}
              side="bottom"
              open={headingOpen ? false : undefined}
            >
              <span>
                <Dropdown
                  open={headingOpen}
                  onOpenChange={setHeadingOpen}
                  placement="bottomLeft"
                  menu={{
                    items: HEADING_OPTIONS.map((option) => ({
                      key: String(option.level),
                      label: t(option.label),
                      icon: option.icon,
                    })),
                    onClick: ({ key }) => {
                      const view = getView();
                      setHeadingOpen(false);
                      if (!view) return;
                      toggleHeading(view, Number(key));
                      view.focus();
                    },
                  }}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="!h-6 !w-6 !p-0"
                    aria-label={button.title}
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    <Heading size={15} />
                  </Button>
                </Dropdown>
              </span>
            </Tooltip>
          );
        }
        if (button.key === 'callout') {
          return (
            <Tooltip
              key="callout"
              title={button.title}
              mouseEnterDelay={0.4}
              side="bottom"
              open={calloutOpen ? false : undefined}
            >
              <span>
                <Dropdown
                  open={calloutOpen}
                  onOpenChange={setCalloutOpen}
                  placement="bottomLeft"
                  menu={{
                    items: CALLOUT_TYPES.map((type) => ({
                      key: type,
                      label: t(CALLOUT_LABELS[type]),
                      icon: <CalloutMenuIcon type={type} />,
                    })),
                    onClick: ({ key }) => {
                      const view = getView();
                      setCalloutOpen(false);
                      if (!view) return;
                      insertCallout(view, key as CalloutType, t('提示内容'));
                    },
                  }}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="!h-6 !w-6 !p-0"
                    aria-label={button.title}
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    <MessageSquareText size={15} />
                  </Button>
                </Dropdown>
              </span>
            </Tooltip>
          );
        }
        if (button.key === 'table') {
          return (
            <Tooltip
              key="table"
              title={button.title}
              mouseEnterDelay={0.4}
              side="bottom"
              open={tableOpen ? false : undefined}
            >
              <span>
                <Dropdown
                  open={tableOpen}
                  onOpenChange={setTableOpen}
                  placement="bottomLeft"
                  menu={{
                    content: (
                      <TableSizePicker
                        onPick={(rows, cols) => {
                          const view = getView();
                          setTableOpen(false);
                          if (!view) return;
                          insertEmptyMarkdownTable({ size: { rows, cols } })(view);
                          view.focus();
                        }}
                      />
                    ),
                  }}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="!h-6 !w-6 !p-0"
                    aria-label={button.title}
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    <Table size={15} />
                  </Button>
                </Dropdown>
              </span>
            </Tooltip>
          );
        }
        if (button.key === 'embed') {
          return (
            <Tooltip
              key="embed"
              title={button.title}
              mouseEnterDelay={0.4}
              side="bottom"
              open={embedOpen ? false : undefined}
            >
              <span>
                <Dropdown
                  open={embedOpen}
                  onOpenChange={setEmbedOpen}
                  placement="bottomLeft"
                  menu={{
                    items: [
                      { key: 'iframe', label: t('嵌入 IFrame'), icon: <Globe size={14} /> },
                      { key: 'video', label: t('嵌入视频'), icon: <Video size={14} /> },
                      { key: 'audio', label: t('嵌入音频'), icon: <Music size={14} /> },
                    ],
                    onClick: ({ key }) => {
                      setEmbedOpen(false);
                      onEmbed(key as EmbedKind);
                    },
                  }}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="!h-6 !w-6 !p-0"
                    aria-label={button.title}
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    <MonitorPlay size={15} />
                  </Button>
                </Dropdown>
              </span>
            </Tooltip>
          );
        }
        if (button.key === 'diagram') {
          return (
            <Tooltip
              key="diagram"
              title={button.title}
              mouseEnterDelay={0.4}
              side="bottom"
              open={diagramOpen ? false : undefined}
            >
              <span>
                <Dropdown
                  open={diagramOpen}
                  onOpenChange={setDiagramOpen}
                  placement="bottomLeft"
                  menu={{
                    scrollable: true,
                    items: MERMAID_TEMPLATES.map((template) => ({
                      key: template.key,
                      label: t(template.label),
                      icon: DIAGRAM_ICONS[template.key],
                    })),
                    onClick: ({ key }) => {
                      const view = getView();
                      if (!view) return;
                      insertDiagram(view, key);
                      view.focus();
                    },
                  }}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="!h-6 !w-6 !p-0"
                    aria-label={button.title}
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    <Workflow size={15} />
                  </Button>
                </Dropdown>
              </span>
            </Tooltip>
          );
        }
        return (
          <Tooltip key={button.key} title={button.title} mouseEnterDelay={0.4} side="bottom">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="!h-6 !w-6 !p-0"
              aria-label={button.title}
              onMouseDown={(event) => event.preventDefault()}
              onClick={button.action}
            >
              {'icon' in button ? button.icon : null}
            </Button>
          </Tooltip>
        );
      })}
    </div>
  );
}
