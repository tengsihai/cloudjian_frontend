import { useEffect, useState } from 'react';
import { Modal } from '../../components/Overlays';
import { DEFAULT_MINDMAP, renderMindmapSvg } from '../../lib/mindmap';
import { useI18n } from '../../app/useI18n';

/**
 * 思维导图插入器：左侧用缩进大纲编辑，右侧实时预览，插入后存成 ```mindmap 代码块。
 */
export function MindMapModal({
  open,
  onClose,
  onInsert,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (outline: string) => void;
}) {
  const { t } = useI18n();
  const [outline, setOutline] = useState(DEFAULT_MINDMAP);

  useEffect(() => {
    if (open) setOutline(DEFAULT_MINDMAP);
  }, [open]);

  const svg = renderMindmapSvg(outline);

  return (
    <Modal
      open={open}
      title={t('插入思维导图')}
      width={760}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>{t('取消')}</button>
          <button
            type="button"
            className="btn primary"
            disabled={!svg}
            onClick={() => {
              onInsert(outline);
              onClose();
            }}
          >
            {t('插入')}
          </button>
        </>
      }
    >
      <p className="caption" style={{ marginBottom: 12 }}>
        {t('每行一个节点，用两个空格缩进表示层级。插入后可在源码里继续修改。')}
      </p>
      <div className="mindmap-editor">
        <textarea
          className="field mindmap-source"
          aria-label={t('思维导图大纲')}
          spellCheck={false}
          value={outline}
          onChange={(event) => setOutline(event.target.value)}
        />
        <div className="mindmap-preview" aria-label={t('预览')}>
          {svg ? (
            <div dangerouslySetInnerHTML={{ __html: svg }} />
          ) : (
            <span className="caption">{t('输入大纲后可预览导图')}</span>
          )}
        </div>
      </div>
    </Modal>
  );
}
