import { formatDateTime, formatDocSize } from '../../lib/format';
import type { NoteDetail } from '../../lib/types';
import { useAuth } from '../../app/AuthContext';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';

/** 文档信息：字数、创建时间、创建者、最后编辑者、贡献者；数据来自笔记详情与内容。 */
export function DocStats({ note, content }: { note: NoteDetail; content: string }) {
  const { session } = useAuth();
  const { uiLang } = usePreferences();
  const { t } = useI18n();
  const words = content.replace(/\s+/g, '').length;
  const creator = note.owner_name ?? session?.user.username ?? '—';
  const lastEditor = note.updated_by_name ?? creator;
  const names = (note.contributors ?? [])
    .map((item) => item.username)
    .filter((name): name is string => Boolean(name));
  const contributors = names.length ? names : Array.from(new Set([creator, lastEditor]));

  return (
    <div className="doc-stats">
      <span className="item">
        <span className="caption">{t('字数')}</span>
        <b>{words}</b>
      </span>
      <span className="item">
        <span className="caption">{t('文档大小')}</span>
        <b>{formatDocSize(content)}</b>
      </span>
      <span className="item">
        <span className="caption">{t('创建时间')}</span>
        <b>{formatDateTime(note.created_at, uiLang)}</b>
      </span>
      <span className="item">
        <span className="caption">{t('创建者')}</span>
        <b>{creator}</b>
      </span>
      <span className="item">
        <span className="caption">{t('最后编辑者')}</span>
        <b>{lastEditor}</b>
      </span>
      <span className="item">
        <span className="caption">{t('贡献者')}</span>
        <span className="contributors">
          {contributors.map((name) => (
            <span key={name} className="chip">
              {name}
            </span>
          ))}
        </span>
      </span>
    </div>
  );
}
