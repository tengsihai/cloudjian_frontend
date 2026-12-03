import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PictureOutlined, UploadOutlined } from '@ant-design/icons';
import { api } from '../../lib/api';
import {
  MAX_IMAGE_BATCH,
  imageAccept,
  resolveAssetPreview,
  uploadImage,
} from '../../lib/assets';
import { formatBytes, formatDateTime } from '../../lib/format';
import type { AssetItem } from '../../lib/types';
import { useI18n } from '../../app/useI18n';
import { errorText, useToast } from '../../app/ToastContext';
import { Drawer } from '../../components/Overlays';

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

  const assetQuery = useQuery({
    queryKey: ['assets', noteId],
    queryFn: () => api.listAssets({ note_id: noteId, page: 1, page_size: 50 }),
    enabled: open,
  });

  useEffect(() => {
    if (!open || !assetQuery.data) return undefined;
    let active = true;
    void Promise.all(
      assetQuery.data.items.map(async (item) => {
        const url = await resolveAssetPreview(item.asset_id, noteId);
        return { id: item.asset_id, url };
      }),
    ).then((entries) => {
      if (!active) return;
      setUrls((current) => {
        const next = { ...current };
        for (const entry of entries) {
          if (entry.url) next[entry.id] = entry.url;
        }
        return next;
      });
    });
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
    setUploading(true);
    setProgress({ done: 0, total: files.length });
    const uploaded: string[] = [];
    const failures: string[] = [];
    for (const file of files) {
      try {
        const result = await uploadImage(file, { note_id: noteId, visibility: 'public' });
        uploaded.push(result.markdown);
        setUrls((current) => ({ ...current, [result.asset_id]: result.preview_url }));
      } catch (err) {
        failures.push(errorText(err));
      } finally {
        setProgress((current) => ({ ...current, done: current.done + 1 }));
      }
    }
    setUploading(false);
    if (uploaded.length) {
      onInsert(uploaded.join('\n\n'));
      await queryClient.invalidateQueries({ queryKey: ['assets', noteId] });
      toast(t('已上传并插入 {count} 张图片', { count: uploaded.length }));
    }
    if (failures.length) toast(failures[0], 'error');
  }

  async function removeAsset(item: AssetItem) {
    if (!isOwner || item.ref_count > 0) return;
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
    <Drawer
      open={open}
      size="wide"
      title={
        <span>
          <PictureOutlined /> {t('图片')}
        </span>
      }
      onClose={onClose}
    >
      <p className="caption" style={{ marginBottom: 10 }}>
        {t('图片一律公开，正文引用 CDN 地址 · 单张最大 10MB · 支持 PNG / JPG / GIF / WebP / SVG')}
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
          <UploadOutlined />
          <strong>{uploading ? t('上传中 {done}/{total}', { done: progress.done, total: progress.total }) : t('选择或拖拽图片到这里')}</strong>
          <span className="caption">{t('支持多选，上传后自动插入正文')}</span>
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
                  <PictureOutlined />
                )}
              </div>
              <div className="asset-info">
                <strong title={item.filename}>{item.filename}</strong>
                <span className="caption">
                  {formatBytes(item.size)} · {formatDateTime(item.created_at)} · {item.visibility === 'public' ? t('公开') : t('私有')} · {t('被 {refs} 篇引用，其中 {pub} 篇公开', { refs: item.ref_count, pub: item.public_ref_count })}
                </span>
              </div>
              <span className="sp" />
              <button
                type="button"
                className="btn sm text"
                disabled={!canEdit}
                onClick={() =>
                  onInsert(
                    `![${item.filename}](${item.url && /^https?:/i.test(item.url) ? item.url : `asset://${item.asset_id}`})`,
                  )
                }
              >
                {t('插入')}
              </button>
              {isOwner && (
                <button
                  type="button"
                  className="btn sm text"
                  disabled={item.ref_count > 0}
                  title={item.ref_count > 0 ? t('仍被引用的图片不能删除') : t('删除未引用图片')}
                  onClick={() => void removeAsset(item)}
                >
                  {t('删除')}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-state" style={{ marginTop: 20 }}>
          <PictureOutlined style={{ fontSize: 36, color: 'var(--accent)' }} />
          <strong>{t('当前笔记还没有图片')}</strong>
          <span className="caption">{t('选择或拖拽 PNG、JPG、GIF、WebP、SVG 上传')}</span>
        </div>
      )}
    </Drawer>
  );
}
