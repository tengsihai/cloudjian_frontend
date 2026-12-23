import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { destroyMindMaps, mountMindMaps } from '../lib/mindmapView';
import { renderMarkdown } from '../lib/markdown';
import { hydrateMermaid } from '../lib/mermaid';
import { hydrateFileMedia } from '../lib/fileMedia';
import { hydrateCodeCopyButtons } from '../lib/codeCopy';
import { usePreferences } from '../app/PreferencesContext';
import { useI18n } from '../app/useI18n';
import { errorText, useToast } from '../app/ToastContext';
import { EmptyState } from '../components/EmptyState';

export function PublicNotePage() {
  const { token = '' } = useParams();
  const { uiLang, resolvedTheme } = usePreferences();
  const { t } = useI18n();
  const { toast } = useToast();
  const previewRef = useRef<HTMLDivElement>(null);
  const appName = uiLang === 'zh-CN' ? '云笺' : 'CloudJian';
  const query = useQuery({
    queryKey: ['public-note', token],
    queryFn: ({ signal }) => api.getPublicNote(token, { signal }),
    retry: false,
  });

  useEffect(() => {
    const previousTitle = document.title;
    if (query.data?.title) document.title = `${query.data.title} · ${appName}`;
    return () => {
      document.title = previousTitle;
    };
  }, [query.data?.title, appName]);

  useEffect(() => {
    const container = previewRef.current;
    if (!query.data?.content || !container) return undefined;
    const id = window.setTimeout(() => {
      if (previewRef.current) {
        const container = previewRef.current;
        void mountMindMaps(container);
        // 公开页不调用登录态换签接口；用户上传的音视频附件由服务端在响应正文时解析。
        void hydrateFileMedia(container, { skipFetch: true });
        hydrateCodeCopyButtons(container);
        void hydrateMermaid(container, resolvedTheme);
      }
    }, 0);
    return () => {
      window.clearTimeout(id);
      destroyMindMaps(container);
    };
  }, [query.data?.content, resolvedTheme, uiLang]);

  if (query.isLoading) {
    return (
      <div className="public-page">
        <div className="skeleton" style={{ width: 140, height: 24, marginTop: 8 }} />
        <div className="skeleton" style={{ width: '70%', height: 32, marginTop: 34 }} />
        <div className="skeleton" style={{ width: '100%', height: 240, marginTop: 20 }} />
      </div>
    );
  }

  if (query.isError || !query.data) {
    const status = (query.error as { status?: number } | null)?.status;
    return (
      <div className="error-page">
        <div className="public-page" style={{ maxWidth: 520 }}>
          <div className="public-top">
            <b>{uiLang === 'zh-CN' ? '云笺' : 'CloudJian'}</b>
          </div>
          <EmptyState
            title={status === 429 ? t('请求过于频繁，请稍后再试') : t('链接无效或已失效')}
            hint={status === 429 ? t('请等待片刻后重新打开链接。') : errorText(query.error)}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="public-page">
      <div className="public-top">
        <b>{uiLang === 'zh-CN' ? '云笺' : 'CloudJian'}</b>
      </div>
      <article>
        <h1 className="h1" style={{ marginTop: 36, marginBottom: 8 }}>{query.data.title}</h1>
        <p className="caption" style={{ marginBottom: 30 }}>
          {t('更新于 {time}', { time: formatDateTime(query.data.updated_at, uiLang) })}
          {' · '}
          {query.data.expires_at == null
            ? t('仅供预览')
            : t('仅供预览 · 链接有效至 {time}', { time: formatDateTime(query.data.expires_at, uiLang) })}
        </p>
        <div
          ref={previewRef}
          className="md-preview"
          style={{ padding: 0, fontSize: 16, lineHeight: 1.85 }}
          onClick={(event) => {
            const link = (event.target as HTMLElement).closest<HTMLElement>('[data-wiki-target]');
            if (!link) return;
            event.preventDefault();
            toast(t('双链笔记需要登录后查看'));
          }}
          dangerouslySetInnerHTML={{ __html: renderMarkdown(query.data.content) }}
        />
      </article>
      <footer className="public-foot">{t('内容由云笺用户分享')}</footer>
    </div>
  );
}
