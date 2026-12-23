import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image, Upload } from 'lucide-react';
import { api } from '../../lib/api';
import {
  MAX_IMAGE_BATCH,
  escapeMarkdownAlt,
  imageAccept,
  resolveAssetPreview,
  uploadImage,
} from '../../lib/assets';
import { formatBytes, formatDateTime } from '../../lib/format';
import { storageRead, storageSet } from '../../lib/storage';
import type { AssetItem } from '../../lib/types';
import { useI18n } from '../../app/useI18n';
import { errorText, useToast } from '../../app/ToastContext';
import { ConfirmDialog, Drawer } from '../../components/Overlays';
import { Button, Tooltip } from '../../ui';

export function ImageDrawer({
  open,
  noteId,
  canEdit,
  isOwner,
  onInsert,
  onClose,
}: {
  open: boolean;
  noteId: string;
  canEdit: boolean;
  isOwner: boolean;
  onInsert: (markdown: string) => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [dragging, setDragging] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<AssetItem | null>(null);
  const uploadFilesRef = useRef<(files: FileList | File[]) => Promise<void>>(async () => undefined);

  const assetQuery = useQuery({
    queryKey: ['assets', noteId],
    queryFn: ({ signal }) => api.listAssets({ note_id: noteId, page: 1, page_size: 50 }, { signal }),
    enabled: open,
  });

  useEffect(() => {
    if (!open || !assetQuery.data) return undefined;
    let active = true;
    const items = assetQuery.data.items;
    void (async () => {
      // 控制并发数，避免一次打开抽屉就打出几十个签名请求。
      const concurrency = 4;
      for (let start = 0; start < items.length; start += concurrency) {
        const batch = items.slice(start, start + concurrency);
        const entries = await Promise.all(
          batch.map(async (item) => ({
            id: item.asset_id,
            url: await resolveAssetPreview(item.asset_id, noteId),
          })),
        );
        if (!active) return;
        setUrls((current) => {
          const next = { ...current };
          for (const entry of entries) {
            if (entry.url) next[entry.id] = entry.url;
          }
          return next;
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [open, noteId, assetQuery.data]);

  async function uploadFiles(fileList: FileList | File[]) {
    if (!canEdit || uploading) return;
    const files = Array.from(fileList);
    if (!files.length) return;
    if (files.length > MAX_IMAGE_BATCH) {
      toast(t('一次最多上传 {count} 张图片', { count: MAX_IMAGE_BATCH }), 'error');
      return;
    }
    if (canEdit && !isOwner) {
      const hintKey = 'cloudjian.image.ownerStorageHint';
      const stored = storageRead(hintKey, 'session');
      if (stored.ok && !stored.value && storageSet(hintKey, '1', 'session')) {
        toast(t('图片存储计入笔记所有者'));
      }
    }
    setUploading(true);
    setProgress({ done: 0, total: files.length });
    const blocks: string[] = [];
    let uploadedCount = 0;
    let svgCount = 0;
    const failures: string[] = [];
    for (const file of files) {
      try {
        const result = await uploadImage(file, { note_id: noteId });
        blocks.push(result.markdown);
        if (result.uploaded && result.asset_id && result.preview_url) {
          uploadedCount += 1;
          setUrls((current) => ({ ...current, [result.asset_id!]: result.preview_url! }));
        } else {
          svgCount += 1;
        }
      } catch (err) {
        failures.push(errorText(err));
      } finally {
        setProgress((current) => ({ ...current, done: current.done + 1 }));
      }
    }
    setUploading(false);
    if (blocks.length) {
      onInsert(blocks.join('\n\n'));
      if (uploadedCount) {
        await queryClient.invalidateQueries({ queryKey: ['assets', noteId] });
      }
      if (uploadedCount && svgCount) {
        toast(t('已插入 {count} 张图片', { count: blocks.length }));
      } else if (svgCount) {
        toast(t('已嵌入 SVG 并插入正文'));
      } else {
        toast(t('已上传并插入 {count} 张图片', { count: uploadedCount }));
      }
    }
    if (failures.length) {
      toast(
        failures.length === 1
          ? failures[0]
          : t('上传失败 {count} 项：{msg}', { count: failures.length, msg: failures[0] }),
        'error',
      );
    }
  }
  uploadFilesRef.current = uploadFiles;

  useEffect(() => {
    if (!open || !canEdit) return undefined;
    const onPaste = (event: ClipboardEvent) => {
      const clipboard = event.clipboardData;
      if (!clipboard) return;
      const files: File[] = Array.from(clipboard.files ?? []);
      if (!files.length && clipboard.items) {
        for (let i = 0; i < clipboard.items.length; i += 1) {
          const entry = clipboard.items[i];
          if (entry.kind === 'file') {
            const file = entry.getAsFile();
            if (file) files.push(file);
          }
        }
      }
      const images = files.filter(
        (file) => file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(file.name),
      );
      if (!images.length) return;
      event.preventDefault();
      event.stopPropagation();
      void uploadFilesRef.current(images);
    };
    window.addEventListener('paste', onPaste, true);
    return () => window.removeEventListener('paste', onPaste, true);
  }, [open, canEdit]);

  async function removeAsset(item: AssetItem) {
    if (!isOwner || item.ref_count > 0) return;
    setDeleteTarget(null);
    try {
      await api.deleteAsset(item.asset_id);
      await queryClient.invalidateQueries({ queryKey: ['assets', noteId] });
      toast(t('图片已删除'));
    } catch (err) {
      toast(t('删除失败：{msg}', { msg: errorText(err) }), 'error');
    }
  }

  const items = assetQuery.data?.items ?? [];

  return (
    <>
    <Drawer
      open={open}
      size="wide"
      title={
        <span>
          <Image size={15} /> {t('图片')}
        </span>
      }
      onClose={onClose}
    >
      <p className="caption" style={{ marginBottom: 10 }}>
        {t('图片一律公开，正文引用 CDN 地址 · 单张最大 10MB · PNG / JPG / GIF / WebP 上传；SVG 读取源码嵌入正文')}
      </p>

      {canEdit ? (
        <div
          className={`asset-drop${dragging ? ' dragging' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void uploadFiles(event.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click();
          }}
        >
          <Upload size={15} />
          <strong>{uploading ? t('上传中 {done}/{total}', { done: progress.done, total: progress.total }) : t('选择、拖拽或粘贴图片到这里')}</strong>
          <span className="caption">{t('支持多选与粘贴；SVG 读取源码嵌入正文，不经过上传')}</span>
          <input
            ref={inputRef}
            type="file"
            multiple
            hidden
            accept={imageAccept()}
            onChange={(event) => {
              const files = event.target.files;
              if (files) void uploadFiles(files);
              event.target.value = '';
            }}
          />
        </div>
      ) : (
        <div className="banner" style={{ marginBottom: 12 }}>
          {t('只读共享不能上传图片，可以查看当前笔记引用的图片。')}
        </div>
      )}

      <div className="editor-meta" style={{ marginTop: 14 }}>
        <span>{t('当前笔记图片 {count} 张', { count: items.length })}</span>
        <span className="sp" />
        <span className="caption">{t('引用数按笔记去重')}</span>
      </div>

      {assetQuery.isLoading ? (
        <div className="skeleton" style={{ height: 100, marginTop: 12 }} />
      ) : items.length ? (
        <div className="asset-list">
          {items.map((item) => (
            <div className="asset-row" key={item.asset_id}>
              <div className="asset-thumb">
                {urls[item.asset_id] ? (
                  <img src={urls[item.asset_id]} alt={item.filename} />
                ) : (
                  <Image size={15} />
                )}
              </div>
              <div className="asset-info">
                <strong>{item.filename}</strong>
                <span className="caption">
                  {formatBytes(item.size)} · {formatDateTime(item.created_at)} · {t('被 {refs} 篇引用', { refs: item.ref_count })}
                </span>
              </div>
              <span className="sp" />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!canEdit || !item.url}
                onClick={() => {
                  if (item.url) onInsert(`![${escapeMarkdownAlt(item.filename)}](${item.url})`);
                }}
              >
                {t('插入')}
              </Button>
              {isOwner && (
                <Tooltip title={item.ref_count > 0 ? t('仍被引用的图片不能删除') : undefined}>
                  <span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={item.ref_count > 0}
                      onClick={() => setDeleteTarget(item)}
                    >
                      {t('删除')}
                    </Button>
                  </span>
                </Tooltip>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-state" style={{ marginTop: 20 }}>
          <Image size={36} style={{ color: 'var(--accent)' }} />
          <strong>{t('当前笔记还没有图片')}</strong>
          <span className="caption">{t('选择、拖拽或粘贴 PNG、JPG、GIF、WebP 上传，SVG 直接嵌入正文')}</span>
        </div>
      )}
    </Drawer>
    <ConfirmDialog
      open={!!deleteTarget}
      title={t('删除图片')}
      body={t('「{name}」会被永久删除，正文中的引用将失效。', { name: deleteTarget?.filename ?? '' })}
      confirmText={t('删除')}
      danger
      onClose={() => setDeleteTarget(null)}
      onConfirm={() => deleteTarget && void removeAsset(deleteTarget)}
    />
    </>
  );
}
