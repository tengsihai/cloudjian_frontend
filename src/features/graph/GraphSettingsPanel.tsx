import { Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useI18n } from '../../app/useI18n';
import { GRAPH_COLOR_PALETTE, type GraphColorGroup, type GraphSettings } from '../../lib/graph';
import { Button, IconButton } from '../../ui';

function RangeRow({
  label,
  value,
  display,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  display?: string;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="graph-range-row">
      <span className="graph-setting-label">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="graph-range-value">{display ?? value}</span>
    </label>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="graph-toggle-row">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function GraphSettingsPanel({
  open,
  settings,
  localMode,
  onChange,
  onReset,
  onPlayAnimation,
  onClose,
}: {
  open: boolean;
  settings: GraphSettings;
  localMode: boolean;
  onChange: (patch: Partial<GraphSettings>) => void;
  onReset: () => void;
  onPlayAnimation: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  if (!open) return null;

  function addGroup() {
    const group: GraphColorGroup = {
      id: `group-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      query: '',
      color: GRAPH_COLOR_PALETTE[settings.colorGroups.length % GRAPH_COLOR_PALETTE.length],
    };
    onChange({ colorGroups: [...settings.colorGroups, group] });
  }

  function updateGroup(id: string, patch: Partial<GraphColorGroup>) {
    onChange({
      colorGroups: settings.colorGroups.map((group) =>
        group.id === id ? { ...group, ...patch } : group,
      ),
    });
  }

  function removeGroup(id: string) {
    onChange({ colorGroups: settings.colorGroups.filter((group) => group.id !== id) });
  }

  return (
    <aside className="graph-settings-panel" aria-label={t('图谱设置')}>
      <div className="graph-settings-head">
        <b>{t('图谱设置')}</b>
        <span className="sp" />
        <Button type="button" variant="ghost" size="xs" onClick={onReset}>
          <RotateCcw size={13} /> {t('重置设置')}
        </Button>
        <IconButton label={t('关闭')} onClick={onClose}>
          <X size={15} />
        </IconButton>
      </div>

      <section className="graph-settings-section">
        <h3>{t('筛选')}</h3>
        {localMode && (
          <RangeRow
            label={t('深度')}
            value={settings.localDepth}
            display={String(settings.localDepth)}
            min={1}
            max={6}
            onChange={(value) => onChange({ localDepth: value })}
          />
        )}
        <input
          className="lq-field graph-search-input"
          type="search"
          value={settings.search}
          placeholder={t('搜索笔记…')}
          aria-label={t('搜索笔记…')}
          onChange={(event) => onChange({ search: event.target.value })}
        />
        <ToggleRow
          label={t('标签')}
          checked={settings.showTags}
          onChange={(checked) => onChange({ showTags: checked })}
        />
        <ToggleRow
          label={t('附件')}
          checked={settings.showAttachments}
          onChange={(checked) => onChange({ showAttachments: checked })}
        />
        <ToggleRow
          label={t('孤立文件')}
          checked={settings.showOrphans}
          onChange={(checked) => onChange({ showOrphans: checked })}
        />
      </section>

      <section className="graph-settings-section">
        <h3>{t('颜色组')}</h3>
        {settings.colorGroups.map((group) => (
          <div className="graph-color-group" key={group.id}>
            <input
              className="lq-field"
              value={group.query}
              placeholder={t('颜色组搜索词')}
              aria-label={t('颜色组搜索词')}
              onChange={(event) => updateGroup(group.id, { query: event.target.value })}
            />
            <input
              type="color"
              value={group.color}
              aria-label={t('选择颜色')}
              onChange={(event) => updateGroup(group.id, { color: event.target.value })}
            />
            <IconButton label={t('删除颜色组')} onClick={() => removeGroup(group.id)}>
              <Trash2 size={14} />
            </IconButton>
          </div>
        ))}
        <Button type="button" variant="secondary" size="sm" onClick={addGroup}>
          <Plus size={14} /> {t('新建颜色组')}
        </Button>
      </section>

      <section className="graph-settings-section">
        <h3>{t('外观')}</h3>
        <ToggleRow
          label={t('箭头')}
          checked={settings.arrows}
          onChange={(checked) => onChange({ arrows: checked })}
        />
        <RangeRow
          label={t('文本透明度')}
          value={settings.textOpacity}
          display={`${settings.textOpacity}%`}
          min={0}
          max={100}
          onChange={(value) => onChange({ textOpacity: value })}
        />
        <RangeRow
          label={t('节点大小')}
          value={settings.nodeSize}
          display={`${settings.nodeSize}%`}
          min={40}
          max={250}
          onChange={(value) => onChange({ nodeSize: value })}
        />
        <RangeRow
          label={t('连线粗细')}
          value={settings.linkThickness}
          display={`${settings.linkThickness}%`}
          min={30}
          max={300}
          onChange={(value) => onChange({ linkThickness: value })}
        />
        <Button type="button" variant="secondary" size="sm" onClick={onPlayAnimation}>
          {t('播放动画')}
        </Button>
      </section>

      <section className="graph-settings-section">
        <h3>{t('力度')}</h3>
        <RangeRow
          label={t('图谱向心力')}
          value={settings.centerForce}
          display={`${settings.centerForce}%`}
          min={0}
          max={200}
          onChange={(value) => onChange({ centerForce: value })}
        />
        <RangeRow
          label={t('节点间排斥力')}
          value={settings.repelForce}
          display={`${settings.repelForce}%`}
          min={0}
          max={300}
          onChange={(value) => onChange({ repelForce: value })}
        />
        <RangeRow
          label={t('相连节点间吸引力')}
          value={settings.linkForce}
          display={`${settings.linkForce}%`}
          min={0}
          max={300}
          onChange={(value) => onChange({ linkForce: value })}
        />
        <RangeRow
          label={t('连线长度')}
          value={settings.linkDistance}
          display={`${settings.linkDistance}px`}
          min={30}
          max={300}
          onChange={(value) => onChange({ linkDistance: value })}
        />
      </section>
    </aside>
  );
}
