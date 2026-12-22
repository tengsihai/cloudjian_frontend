import { ArrowUpRight, FileText, Focus, Network } from 'lucide-react';
import { useI18n } from '../../app/useI18n';
import { Drawer } from '../../components/Overlays';
import { Button } from '../../ui';
import type { GraphNote } from '../../lib/types';
import { backlinks, outgoingLinks } from '../../lib/wikiLinks';

export function BacklinksDrawer({
  open,
  note,
  notes,
  loading,
  onOpenNote,
  onOpenGraph,
  onOpenLocalGraph,
  onClose,
}: {
  open: boolean;
  note: GraphNote | undefined;
  notes: GraphNote[];
  loading: boolean;
  onOpenNote: (noteId: string) => void;
  onOpenGraph: () => void;
  onOpenLocalGraph: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const outgoing = outgoingLinks(note, notes);
  const incoming = backlinks(note, notes);

  return (
    <Drawer
      open={open}
      title={t('双链')}
      onClose={onClose}
      footer={
        <div className="link-actions">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!note}
            onClick={onOpenLocalGraph}
          >
            <Focus size={14} /> {t('局部图谱')}
          </Button>
          <Button type="button" variant="secondary" size="sm" disabled={!note} onClick={onOpenGraph}>
            <Network size={14} /> {t('本笔记本图谱')}
          </Button>
        </div>
      }
    >
      <section className="link-section">
        <h3 className="link-section-title">
          {t('出链')} <span className="caption">{outgoing.length}</span>
        </h3>
        {loading ? (
          <p className="caption">{t('加载中…')}</p>
        ) : outgoing.length === 0 ? (
          <p className="caption">{t('暂无出链')}</p>
        ) : (
          <div className="link-list">
            {outgoing.map((link, index) => (
              <button
                key={`${link.target}-${index}`}
                type="button"
                className={`link-row${link.note ? '' : ' missing'}`}
                disabled={!link.note}
                onClick={() => link.note && onOpenNote(link.note.note_id)}
              >
                <FileText size={14} />
                <span className="link-title">{link.label}</span>
                <span className="link-path">
                  {link.note
                    ? link.note.category_path || t('未分类')
                    : t('未找到')}
                </span>
                {link.note && <ArrowUpRight size={13} />}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="link-section">
        <h3 className="link-section-title">
          {t('反向链接')} <span className="caption">{incoming.length}</span>
        </h3>
        {loading ? (
          <p className="caption">{t('加载中…')}</p>
        ) : incoming.length === 0 ? (
          <p className="caption">{t('还没有笔记链接到这里')}</p>
        ) : (
          <div className="link-list">
            {incoming.map((item) => (
              <button
                key={item.note_id}
                type="button"
                className="link-row"
                onClick={() => onOpenNote(item.note_id)}
              >
                <FileText size={14} />
                <span className="link-title">{item.title}</span>
                <span className="link-path">{item.category_path || t('未分类')}</span>
                <ArrowUpRight size={13} />
              </button>
            ))}
          </div>
        )}
      </section>
    </Drawer>
  );
}
