import { ArrowUpRight, FileText, Network } from 'lucide-react';
import { useI18n } from '../../app/useI18n';
import type { GraphNote } from '../../lib/types';

/** 笔记末尾的入链区：列出引用了当前笔记的其他笔记，点击即可跳转。 */
export function NoteBacklinksFooter({
  notes,
  onOpenNote,
}: {
  notes: GraphNote[];
  onOpenNote: (noteId: string) => void;
}) {
  const { t } = useI18n();
  if (!notes.length) return null;
  const sorted = [...notes].sort((a, b) => b.updated_at - a.updated_at);
  return (
    <section className="note-backlinks" aria-label={t('引用本笔记的笔记')}>
      <div className="note-backlinks-title" role="heading" aria-level={3}>
        <Network size={14} />
        <span>{t('引用本笔记的笔记')}</span>
        <span className="caption">{sorted.length}</span>
      </div>
      <div className="note-backlinks-list">
        {sorted.map((note) => (
          <button
            key={note.note_id}
            type="button"
            className="note-backlink-row"
            title={note.title || t('无标题文档')}
            onClick={() => onOpenNote(note.note_id)}
          >
            <FileText size={14} />
            <span className="note-backlink-title">{note.title || t('无标题文档')}</span>
            <span className="note-backlink-path">{note.category_path || t('未分类')}</span>
            <ArrowUpRight size={13} />
          </button>
        ))}
      </div>
    </section>
  );
}
