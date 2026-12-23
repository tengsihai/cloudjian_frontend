import { useEffect, useState } from 'react';
import {
  AArrowDown,
  AArrowUp,
  Bold,
  Brackets,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Eraser,
  GitBranch,
  Italic,
  Link2,
  Maximize2,
  Plus,
  Redo2,
  Search,
  Shapes,
  Smile,
  Tag,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type MindMap from 'simple-mind-map';
import type { NodeIconGroup } from 'simple-mind-map/src/svg/icons.js';
import { Button, Dropdown, SelectField, Tooltip, type MenuItem } from '../../ui';
import { Modal } from '../../components/Overlays';
import { Input } from 'vitrea-ui/form';
import { MINDMAP_LAYOUTS, MINDMAP_THEMES } from '../../lib/mindmap';
import { useI18n } from '../../app/useI18n';

const SHAPES = [
  { value: 'rectangle', label: '直角矩形' },
  { value: 'roundedRectangle', label: '圆角矩形' },
  { value: 'ellipse', label: '椭圆' },
  { value: 'diamond', label: '菱形' },
  { value: 'parallelogram', label: '平行四边形' },
] as const;

interface Selection {
  isRoot: boolean;
  shape: string;
  color: string;
  fillColor: string;
  fontWeight: string;
  fontStyle: string;
  fontSize: number;
  icons: string[];
  tag: string[];
  hyperlink: string;
  hyperlinkTitle: string;
}

function readSelection(map: MindMap): Selection | null {
  const node = map.renderer.activeNodeList[0];
  if (!node) return null;
  const icon = node.getData('icon');
  const tag = node.getData('tag');
  return {
    isRoot: node.isRoot,
    shape: String(node.getStyle('shape') ?? ''),
    color: String(node.getStyle('color') ?? ''),
    fillColor: String(node.getStyle('fillColor') ?? ''),
    fontWeight: String(node.getStyle('fontWeight') ?? ''),
    fontStyle: String(node.getStyle('fontStyle') ?? ''),
    fontSize: Number(node.getStyle('fontSize') ?? 14),
    icons: Array.isArray(icon) ? icon.map(String) : [],
    tag: Array.isArray(tag) ? tag.map((item: unknown) => (typeof item === 'string' ? item : String((item as { text?: string })?.text ?? ''))).filter(Boolean) : [],
    hyperlink: String(node.getData('hyperlink') ?? ''),
    hyperlinkTitle: String(node.getData('hyperlinkTitle') ?? ''),
  };
}

function hexOf(color: string, fallback: string) {
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function normalizeUrl(value: string) {
  const text = value.trim();
  if (!text) return '';
  return /^https?:\/\//i.test(text) ? text : `https://${text}`;
}

export function MindMapToolbar({
  map,
  theme,
  layout,
  onThemeChange,
  onLayoutChange,
}: {
  map: MindMap | null;
  theme: string;
  layout: string;
  onThemeChange: (value: string) => void;
  onLayoutChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [query, setQuery] = useState('');
  const [matchCount, setMatchCount] = useState(0);
  const [tagOpen, setTagOpen] = useState(false);
  const [tagValue, setTagValue] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [nodeIconList, setNodeIconList] = useState<NodeIconGroup[]>([]);

  useEffect(() => {
    let alive = true;
    // 图标表单独动态加载，打开导图弹窗时不必连带打包 / 解析图标 SVG。
    void import('simple-mind-map/src/svg/icons.js').then(({ nodeIconList: icons }) => {
      if (alive) setNodeIconList(icons);
    }).catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!map) {
      setSelection(null);
      return undefined;
    }
    const refresh = () => setSelection(readSelection(map));
    const onHistory = (index: number, length: number) => {
      setCanUndo(index > 0);
      setCanRedo(index < length - 1);
    };
    const onScale = (scale: number) => setZoom(scale);
    const onSearch = (list: unknown[]) => setMatchCount(list.length);
    refresh();
    setZoom(map.view.scale || 1);
    onHistory(map.command.activeHistoryIndex, map.command.history.length);
    map.on('node_active', refresh);
    map.on('back_forward', onHistory);
    map.on('scale', onScale);
    map.on('search_match_node_list_change', onSearch);
    return () => {
      map.off('node_active', refresh);
      map.off('back_forward', onHistory);
      map.off('scale', onScale);
      map.off('search_match_node_list_change', onSearch);
      map.search?.endSearch();
    };
  }, [map]);

  function activeNode() {
    return map ? map.renderer.activeNodeList[0] ?? map.renderer.root : null;
  }

  function refresh() {
    if (map) setSelection(readSelection(map));
  }

  function run(command: string, ...args: unknown[]) {
    map?.execCommand(command, ...args);
    window.requestAnimationFrame(refresh);
  }

  function setStyle(prop: string, value: unknown) {
    const node = activeNode();
    if (map && node) run('SET_NODE_STYLE', node, prop, value);
  }

  function addChild() {
    const node = activeNode();
    if (map && node) run('INSERT_CHILD_NODE', true, [node]);
  }

  function addSibling() {
    const node = activeNode();
    if (!map || !node) return;
    if (node.isRoot) {
      run('INSERT_CHILD_NODE', true, [node]);
      return;
    }
    run('INSERT_NODE', true, [node]);
  }

  function removeNode() {
    const node = activeNode();
    if (!node || node.isRoot) return;
    run('REMOVE_NODE', [node]);
  }

  function changeShape(shape: string) {
    const node = activeNode();
    if (map && node) run('SET_NODE_SHAPE', node, shape);
  }

  function toggleIcon(id: string) {
    const node = activeNode();
    if (!map || !node) return;
    const current: string[] = Array.isArray(node.getData('icon')) ? node.getData('icon') : [];
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    run('SET_NODE_ICON', node, next);
  }

  function addSummary() {
    const node = activeNode();
    if (!map || !node || node.isRoot) return;
    run('ADD_GENERALIZATION', { text: t('概要') }, true);
  }

  function openTag() {
    setTagValue((selection?.tag ?? []).join('，'));
    setTagOpen(true);
  }

  function saveTag() {
    const node = activeNode();
    if (map && node) {
      const tags = tagValue
        .split(/[,，]/)
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 5);
      run('SET_NODE_TAG', node, tags);
    }
    setTagOpen(false);
  }

  function openLink() {
    setLinkUrl(selection?.hyperlink ?? '');
    setLinkTitle(selection?.hyperlinkTitle ?? '');
    setLinkOpen(true);
  }

  function saveLink() {
    const node = activeNode();
    if (map && node) run('SET_NODE_HYPERLINK', node, normalizeUrl(linkUrl), linkTitle.trim());
    setLinkOpen(false);
  }

  function search(value: string) {
    setQuery(value);
    if (!map?.search) return;
    if (value.trim()) map.search.search(value);
    else {
      map.search.search(undefined);
      setMatchCount(0);
    }
  }

  const bold = selection?.fontWeight === 'bold' || selection?.fontWeight === 'bolder';
  const italic = selection?.fontStyle === 'italic';

  const shapeMenu: MenuItem = {
    type: 'group',
    label: t('节点形状'),
    children: SHAPES.map((item) => ({ key: item.value, label: t(item.label) })),
  };
  const iconMenu: MenuItem[] = nodeIconList.map((group) => ({
    type: 'group',
    label: t(group.name),
    children: group.list.slice(0, 6).map((item) => {
      const id = `${group.type}_${item.name}`;
      return {
        key: id,
        label: item.name,
        icon: (
          <span
            className={`mindmap-icon-glyph${selection?.icons.includes(id) ? ' on' : ''}`}
            dangerouslySetInnerHTML={{ __html: item.icon }}
          />
        ),
      };
    }),
  }));

  return (
    <>
      <div className="mindmap-toolbar" role="toolbar" aria-label={t('编辑导图')}>
        <Tooltip title={t('撤销')}>
          <button type="button" className="mindmap-tool" aria-label={t('撤销')} disabled={!canUndo} onClick={() => run('BACK')}>
            <Undo2 size={15} />
          </button>
        </Tooltip>
        <Tooltip title={t('重做')}>
          <button type="button" className="mindmap-tool" aria-label={t('重做')} disabled={!canRedo} onClick={() => run('FORWARD')}>
            <Redo2 size={15} />
          </button>
        </Tooltip>
        <span className="mindmap-toolbar-sep" />
        <Tooltip title={t('新增子节点')}>
          <button type="button" className="mindmap-tool" aria-label={t('新增子节点')} onClick={addChild}>
            <Plus size={15} />
          </button>
        </Tooltip>
        <Tooltip title={t('新增同级分支')}>
          <button type="button" className="mindmap-tool" aria-label={t('新增同级分支')} onClick={addSibling}>
            <GitBranch size={15} />
          </button>
        </Tooltip>
        <Tooltip title={t('删除节点')}>
          <button type="button" className="mindmap-tool" aria-label={t('删除节点')} disabled={!selection || selection.isRoot} onClick={removeNode}>
            <Trash2 size={15} />
          </button>
        </Tooltip>
        <span className="mindmap-toolbar-sep" />
        <Tooltip title={t('节点形状')}>
          <span>
            <Dropdown menu={{ items: [shapeMenu], onClick: ({ key }) => changeShape(key) }} placement="bottomLeft">
              <button type="button" className="mindmap-tool" aria-label={t('节点形状')}>
                <Shapes size={15} />
              </button>
            </Dropdown>
          </span>
        </Tooltip>
        <Tooltip title={t('文字颜色')}>
          <input
            type="color"
            className="mindmap-color"
            aria-label={t('文字颜色')}
            value={hexOf(selection?.color ?? '', '#1d1d1f')}
            disabled={!selection}
            onChange={(event) => setStyle('color', event.target.value)}
          />
        </Tooltip>
        <Tooltip title={t('填充颜色')}>
          <input
            type="color"
            className="mindmap-color"
            aria-label={t('填充颜色')}
            value={hexOf(selection?.fillColor ?? '', '#ffffff')}
            disabled={!selection}
            onChange={(event) => setStyle('fillColor', event.target.value)}
          />
        </Tooltip>
        <Tooltip title={t('无填充')}>
          <button type="button" className="mindmap-tool" aria-label={t('无填充')} disabled={!selection} onClick={() => setStyle('fillColor', 'transparent')}>
            <Eraser size={15} />
          </button>
        </Tooltip>
        <Tooltip title={t('加粗')}>
          <button type="button" className={`mindmap-tool${bold ? ' on' : ''}`} aria-label={t('加粗')} aria-pressed={bold} disabled={!selection} onClick={() => setStyle('fontWeight', bold ? 'normal' : 'bold')}>
            <Bold size={15} />
          </button>
        </Tooltip>
        <Tooltip title={t('斜体')}>
          <button type="button" className={`mindmap-tool${italic ? ' on' : ''}`} aria-label={t('斜体')} aria-pressed={italic} disabled={!selection} onClick={() => setStyle('fontStyle', italic ? 'normal' : 'italic')}>
            <Italic size={15} />
          </button>
        </Tooltip>
        <Tooltip title={t('减小字号')}>
          <button type="button" className="mindmap-tool" aria-label={t('减小字号')} disabled={!selection} onClick={() => setStyle('fontSize', Math.max(10, (selection?.fontSize ?? 14) - 1))}>
            <AArrowDown size={15} />
          </button>
        </Tooltip>
        <span className="mindmap-font-size">{Math.round(selection?.fontSize ?? 14)}</span>
        <Tooltip title={t('增大字号')}>
          <button type="button" className="mindmap-tool" aria-label={t('增大字号')} disabled={!selection} onClick={() => setStyle('fontSize', Math.min(60, (selection?.fontSize ?? 14) + 1))}>
            <AArrowUp size={15} />
          </button>
        </Tooltip>
        <span className="mindmap-toolbar-sep" />
        <Tooltip title={t('图标')}>
          <span>
            <Dropdown menu={{ items: iconMenu, onClick: ({ key }) => toggleIcon(key), scrollable: true }} placement="bottomLeft">
              <button type="button" className="mindmap-tool" aria-label={t('图标')} disabled={!selection}>
                <Smile size={15} />
              </button>
            </Dropdown>
          </span>
        </Tooltip>
        <Tooltip title={t('标签')}>
          <button type="button" className="mindmap-tool" aria-label={t('标签')} disabled={!selection} onClick={openTag}>
            <Tag size={15} />
          </button>
        </Tooltip>
        <Tooltip title={t('超链接')}>
          <button type="button" className="mindmap-tool" aria-label={t('超链接')} disabled={!selection} onClick={openLink}>
            <Link2 size={15} />
          </button>
        </Tooltip>
        <Tooltip title={t('添加概要')}>
          <button type="button" className="mindmap-tool" aria-label={t('添加概要')} disabled={!selection || selection.isRoot} onClick={addSummary}>
            <Brackets size={15} />
          </button>
        </Tooltip>
        <span className="mindmap-toolbar-sep" />
        <Tooltip title={t('展开全部')}>
          <button type="button" className="mindmap-tool" aria-label={t('展开全部')} onClick={() => run('EXPAND_ALL')}>
            <ChevronsUpDown size={15} />
          </button>
        </Tooltip>
        <Tooltip title={t('折叠全部')}>
          <button type="button" className="mindmap-tool" aria-label={t('折叠全部')} onClick={() => run('UNEXPAND_ALL')}>
            <ChevronsDownUp size={15} />
          </button>
        </Tooltip>
        <div className="mindmap-search">
          <Search size={14} aria-hidden />
          <input
            value={query}
            placeholder={t('搜索节点')}
            aria-label={t('搜索节点')}
            onChange={(event) => search(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && query.trim()) map?.search?.search(query);
            }}
          />
          {matchCount > 0 ? (
            <span className="mindmap-search-count">
              {Math.max(1, (map?.search?.currentIndex ?? 0) + 1)}/{matchCount}
            </span>
          ) : null}
          <button type="button" className="mindmap-tool" aria-label={t('下一个')} disabled={!query.trim()} onClick={() => map?.search?.search(query)}>
            <ChevronDown size={14} />
          </button>
        </div>
        <span className="mindmap-toolbar-sep" />
        <SelectField
          className="mindmap-select"
          value={layout}
          aria-label={t('布局方向')}
          title={t('布局方向')}
          onChange={(event) => onLayoutChange(event.target.value)}
        >
          {MINDMAP_LAYOUTS.map((item) => (
            <option key={item.value} value={item.value}>{t(item.label)}</option>
          ))}
        </SelectField>
        <SelectField
          className="mindmap-select"
          value={theme}
          aria-label={t('主题')}
          title={t('主题')}
          onChange={(event) => onThemeChange(event.target.value)}
        >
          {MINDMAP_THEMES.map((item) => (
            <option key={item.value} value={item.value}>{t(item.label)}</option>
          ))}
        </SelectField>
        <span className="mindmap-toolbar-sep" />
        <Tooltip title={t('缩小')}>
          <button type="button" className="mindmap-tool" aria-label={t('缩小')} onClick={() => map?.view.narrow()}>
            <ZoomOut size={15} />
          </button>
        </Tooltip>
        <span className="mindmap-font-size">{Math.round(zoom * 100)}%</span>
        <Tooltip title={t('放大')}>
          <button type="button" className="mindmap-tool" aria-label={t('放大')} onClick={() => map?.view.enlarge()}>
            <ZoomIn size={15} />
          </button>
        </Tooltip>
        <Tooltip title={t('适应画布')}>
          <button type="button" className="mindmap-tool" aria-label={t('适应画布')} onClick={() => map?.view.fit()}>
            <Maximize2 size={15} />
          </button>
        </Tooltip>
      </div>

      <Modal
        open={tagOpen}
        title={t('节点标签')}
        width={420}
        layer={80}
        onClose={() => setTagOpen(false)}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setTagOpen(false)}>{t('取消')}</Button>
            <Button type="button" variant="primary" onClick={saveTag}>{t('保存')}</Button>
          </>
        }
      >
        <Input
          className="w-full"
          value={tagValue}
          placeholder={t('用逗号分隔，最多 5 个')}
          onChange={(event) => setTagValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') saveTag();
          }}
        />
      </Modal>

      <Modal
        open={linkOpen}
        title={t('节点超链接')}
        width={420}
        layer={80}
        onClose={() => setLinkOpen(false)}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setLinkOpen(false)}>{t('取消')}</Button>
            <Button type="button" variant="primary" onClick={saveLink}>{t('保存')}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Input
            className="w-full"
            value={linkUrl}
            placeholder={t('链接地址')}
            onChange={(event) => setLinkUrl(event.target.value)}
          />
          <Input
            className="w-full"
            value={linkTitle}
            placeholder={t('链接说明（选填）')}
            onChange={(event) => setLinkTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') saveLink();
            }}
          />
        </div>
      </Modal>
    </>
  );
}
