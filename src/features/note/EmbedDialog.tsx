import { useEffect, useState } from 'react';
import { Globe, Music, Video } from 'lucide-react';
import { Input } from 'vitrea-ui/form';
import { Modal } from '../../components/Overlays';
import { Button } from '../../ui';
import { useI18n } from '../../app/useI18n';
import {
  buildAudioEmbed,
  buildIframeEmbed,
  buildVideoEmbed,
  isHttpUrl,
  normalizeIframeUrl,
  normalizeMediaUrl,
  type EmbedKind,
} from '../../lib/embeds';

const KIND_META: Record<EmbedKind, { icon: typeof Globe; title: string; label: string; placeholder: string; hint: string }> = {
  iframe: {
    icon: Globe,
    title: '嵌入 IFrame',
    label: 'IFrame 地址',
    placeholder: 'https://www.youtube.com/embed/...',
    hint: '仅支持 https:// 且在允许列表内的 IFrame 地址；目标网站需允许被嵌入，预览和分享页中可直接交互。',
  },
  video: {
    icon: Video,
    title: '嵌入视频',
    label: '视频地址',
    placeholder: 'https://example.com/video.mp4',
    hint: '支持 http/https 视频地址；上传的附件可在「附件」抽屉里点「嵌入播放」。',
  },
  audio: {
    icon: Music,
    title: '嵌入音频',
    label: '音频地址',
    placeholder: 'https://example.com/audio.mp3',
    hint: '支持 http/https 音频地址；上传的附件可在「附件」抽屉里点「嵌入播放」。',
  },
};

export function EmbedDialog({
  open,
  kind,
  onInsert,
  onClose,
}: {
  open: boolean;
  kind: EmbedKind;
  onInsert: (markdown: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setUrl('');
    setError(null);
  }, [open, kind]);

  const meta = KIND_META[kind];
  const Icon = meta.icon;
  const title = t(meta.title);

  function submit() {
    if (kind === 'iframe') {
      const normalized = normalizeIframeUrl(url);
      if (!normalized) {
        setError(
          isHttpUrl(url)
            ? t('仅支持 https:// 且在允许列表内的 IFrame 地址')
            : t('请输入以 http:// 或 https:// 开头的 IFrame 地址'),
        );
        return;
      }
      onInsert(buildIframeEmbed(normalized));
      return;
    }
    const normalized = normalizeMediaUrl(url);
    if (!normalized) {
      setError(t('请输入以 http://、https:// 或 /files/ 开头的媒体地址'));
      return;
    }
    onInsert(kind === 'video' ? buildVideoEmbed(normalized) : buildAudioEmbed(normalized));
  }

  return (
    <Modal
      open={open}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Icon size={16} /> {title}
        </span>
      }
      width={480}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('取消')}
          </Button>
          <Button type="button" variant="primary" onClick={submit}>
            {t('插入')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 10 }}>
        <label className="label" htmlFor="embed-url">
          {t(meta.label)}
        </label>
        <Input
          id="embed-url"
          autoFocus
          value={url}
          placeholder={meta.placeholder}
          onChange={(event) => {
            setUrl(event.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
          }}
        />
        {error ? (
          <p className="caption" style={{ color: 'var(--danger)' }}>{error}</p>
        ) : (
          <p className="caption" style={{ lineHeight: 1.6 }}>{t(meta.hint)}</p>
        )}
      </div>
    </Modal>
  );
}
