import { useEffect, useState } from 'react';
import { Link, isRouteErrorResponse, useLocation, useRouteError } from 'react-router-dom';
import { useI18n } from '../app/useI18n';
import { reportError } from '../lib/errorReporting';
import { Button } from '../ui';

export function NotFoundPage() {
  return <ErrorPage code="404" title="页面或内容不存在" hint="这个地址不存在，或者内容已被彻底删除。" />;
}

export function ForbiddenPage() {
  const location = useLocation();
  const state = location.state as { reason?: unknown } | null;
  const params = new URLSearchParams(location.search);
  const rawReason = typeof state?.reason === 'string' ? state.reason : params.get('reason') ?? '';
  const reason = rawReason.trim();
  return <ErrorPage code="403" title="没有访问权限" hint={reason || '你的角色或资源权限不足。'} />;
}

function errorSummary(error: unknown): string {
  if (isRouteErrorResponse(error)) {
    const data = typeof error.data === 'string' ? error.data.trim() : '';
    return `${error.status} ${error.statusText}${data ? ` · ${data}` : ''}`.trim();
  }
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error ?? '');
}

function errorDiagnostics(error: unknown): string {
  const lines = [
    `url: ${typeof window !== 'undefined' ? window.location.href : ''}`,
    `time: ${new Date().toISOString()}`,
  ];
  if (isRouteErrorResponse(error)) {
    lines.push(`route-error: ${error.status} ${error.statusText}`);
    try {
      lines.push(`data: ${JSON.stringify(error.data)}`);
    } catch {
      lines.push(`data: ${String(error.data)}`);
    }
  } else if (error instanceof Error) {
    lines.push(`error: ${error.name}: ${error.message}`);
    if (error.stack) lines.push(`stack:\n${error.stack}`);
  } else {
    lines.push(`error: ${String(error)}`);
  }
  return lines.join('\n');
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    if (!document.execCommand('copy')) throw new Error('copy failed');
  } finally {
    area.remove();
  }
}

/** 根路由错误边界：页面渲染异常时展示可恢复的错误页，不白屏。 */
export function RouteErrorPage() {
  const error = useRouteError();
  const { t } = useI18n();
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    reportError(error, 'route-error');
  }, [error]);
  const summary = errorSummary(error);

  async function handleCopy() {
    try {
      await copyText(errorDiagnostics(error));
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <div className="error-page">
      <div>
        <div className="caption" style={{ letterSpacing: '0.12em' }}>CLOUDJIAN</div>
        <h1 className="h1" style={{ margin: '18px 0 8px' }}>{t('页面出错了')}</h1>
        <p style={{ color: 'var(--ink-2)' }}>{t('页面渲染时发生异常，可以重试，或复制诊断信息反馈给管理员。')}</p>
        {summary && <pre className="error-detail">{summary}</pre>}
        <div className="error-actions">
          <Button type="button" variant="primary" onClick={() => window.location.reload()}>
            {t('重试')}
          </Button>
          <Button type="button" variant="secondary" onClick={() => void handleCopy()}>
            {t('复制诊断信息')}
          </Button>
          <Link to="/notes" className="lq-btn lq-btn--primary">{t('返回笔记')}</Link>
        </div>
        {copyState === 'copied' && <p className="caption" style={{ marginTop: 12 }}>{t('已复制诊断信息')}</p>}
        {copyState === 'failed' && (
          <p className="caption" style={{ marginTop: 12, color: 'var(--danger)' }}>
            {t('复制失败，请手动选择上方错误信息')}
          </p>
        )}
      </div>
    </div>
  );
}

function ErrorPage({ code, title, hint }: { code: string; title: string; hint: string }) {
  const { t } = useI18n();
  return (
    <div className="error-page">
      <div>
        <div className="caption" style={{ letterSpacing: '0.12em' }}>CLOUDJIAN</div>
        <h1 className="h1" style={{ margin: '18px 0 8px' }}>{code}</h1>
        <p style={{ color: 'var(--ink-2)' }}>{t(title)}</p>
        <p className="caption" style={{ margin: '4px 0 24px' }}>{t(hint)}</p>
        <Link to="/notes" className="lq-btn lq-btn--primary">{t('返回笔记')}</Link>
      </div>
    </div>
  );
}
