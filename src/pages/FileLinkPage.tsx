import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { errorText } from '../app/ToastContext';
import { useI18n } from '../app/useI18n';

/** /files/{file_id}：登录后换取短期下载地址并跳转；公开笔记里的文件链接也会落到这里。 */
export function FileLinkPage() {
  const { t } = useI18n();
  const { fileId = '' } = useParams();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api
      .getFileUrl(fileId)
      .then((result) => {
        if (!active) return;
        if (!result.url) throw new Error(t('文件不存在'));
        window.location.replace(result.url);
      })
      .catch((err) => {
        if (active) setError(errorText(err));
      });
    return () => {
      active = false;
    };
  }, [fileId, t]);

  return (
    <div className="error-page">
      <div>
        <div className="caption" style={{ letterSpacing: '0.12em' }}>
          CLOUDJIAN
        </div>
        {error ? (
          <>
            <h1 className="h1" style={{ margin: '18px 0 8px' }}>
              {t('文件不存在')}
            </h1>
            <p style={{ color: 'var(--ink-2)' }}>{error}</p>
          </>
        ) : (
          <p style={{ margin: '24px 0', color: 'var(--ink-2)' }}>{t('正在打开文件…')}</p>
        )}
        <Link to="/notes" className="lq-btn lq-btn--primary">
          {t('返回笔记')}
        </Link>
      </div>
    </div>
  );
}
