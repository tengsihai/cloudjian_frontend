import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Music, Paperclip, Trash2, Upload, Video } from 'lucide-react';
import { api } from '../../lib/api';
import { mediaKindForFile } from '../../lib/embeds';
import { forgetFileUrl } from '../../lib/fileMedia';
import { MAX_FILE_SIZE, uploadFile } from '../../lib/files';
import { downloadUrl, formatBytes, formatDateTime } from '../../lib/format';
import type { FileItem } from '../../lib/types';
import { useI18n } from '../../app/useI18n';
import { errorText, useToast } from '../../app/ToastContext';
import { ConfirmDialog, Drawer } from '../../components/Overlays';
import { Button, IconButton, Tooltip } from '../../ui';

export function FileDrawer({
  open,
  canEdit,
  onInsert,
  onEmbed,
  onClose,
}: {
  open: boolean;
  canEdit: boolean;
  onInsert: (file: FileItem) => void;
  onEmbed: (file: FileItem) => void;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<FileItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filesQuery = useQuery({
    queryKey: ['files'],
    queryFn: ({ signal }) => api.listFiles({ signal }),
    enabled: open,
  });

  async function pickFiles(fileList: FileList | null) {
    if (!fileList || !canEdit || uploading) return;
    const files = Array.from(fileList);
    if (!files.length) return;
    if (files.some((file) => file.size > MAX_FILE_SIZE)) {
      toast(t('单个文件不能超过 50MB'), 'error');
      return;
    }
    setUploading(true);
    let done = 0;
    try {
      for (const file of files) {
        await uploadFile(file);
        done += 1;
      }
      await queryClient.invalidateQueries({ queryKey: ['files'] });
      toast(t('已上传 {count} 个附件', { count: done }));
    } catch (err) {
      if (done > 0) {
        // 已成功的附件仍在服务端，刷新列表并说明部分成功，避免用户重复上传。
        await queryClient.invalidateQueries({ queryKey: ['files'] });
        toast(
          t('已上传 {done} 个附件，其余上传失败：{msg}', { done, msg: errorText(err) }),
          'error',
        );
      } else {
        toast(t('上传失败：{msg}', { msg: errorText(err) }), 'error');
      }
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function download(file: FileItem) {
    try {
      const result = await api.getFileUrl(file.file_id);
      if (!result.url) throw new Error(t('文件不存在'));
      downloadUrl(result.url, file.filename);
    } catch (err) {
      toast(t('下载失败：{msg}', { msg: errorText(err) }), 'error');
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await api.deleteFile(pendingDelete.file_id);
      forgetFileUrl(pendingDelete.file_id);
      await queryClient.invalidateQueries({ queryKey: ['files'] });
      toast(t('附件已删除'));
      setPendingDelete(null);
    } catch (err) {
      toast(t('删除失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setDeleting(false);
    }
  }

  const items = filesQuery.data?.items ?? [];

  return (
    <>
      <Drawer
        open={open}
        title={t('附件')}
        onClose={onClose}
        footer={
          canEdit ? (
            <>
              <input
                ref={inputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(event) => void pickFiles(event.target.files)}
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
              >
                <Upload size={14} /> {uploading ? t('上传中…') : t('上传附件')}
              </Button>
            </>
          ) : undefined
        }
      >
        <p className="caption" style={{ marginBottom: 12 }}>
          {t('附件列表仅本人可见；任意登录用户凭下载链接可下载，音频/视频附件可在文档中嵌入播放。单个文件最大 50MB。')}
        </p>
        {items.length === 0 ? (
          <div className="empty-state" style={{ padding: '36px 0' }}>
            <Paperclip size={22} />
            <p>{filesQuery.isLoading ? t('加载中…') : t('还没有附件')}</p>
            {canEdit && <p className="caption">{t('上传后可以插入下载链接，音视频附件还可以嵌入文档播放。')}</p>}
          </div>
        ) : (
          <div className="file-list">
            {items.map((file) => {
              const mediaKind = mediaKindForFile(file);
              const FileIcon = mediaKind === 'video' ? Video : mediaKind === 'audio' ? Music : FileText;
              return (
              <div className="file-row" key={file.file_id}>
                <FileIcon size={16} />
                <div className="file-meta">
                  <b title={file.filename}>{file.filename}</b>
                  <span>
                    {formatBytes(file.size)} · {formatDateTime(file.created_at, lang)}
                  </span>
                </div>
                <div className="file-actions">
                  {canEdit && mediaKind && (
                    <Button type="button" variant="ghost" size="xs" onClick={() => onEmbed(file)}>
                      {t('嵌入播放')}
                    </Button>
                  )}
                  {canEdit && (
                    <Button type="button" variant="ghost" size="xs" onClick={() => onInsert(file)}>
                      {t('插入链接')}
                    </Button>
                  )}
                  <Tooltip title={t('下载')} side="bottom">
                    <IconButton label={t('下载')} onClick={() => void download(file)}>
                      <Download size={15} />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={t('删除')} side="bottom">
                    <IconButton label={t('删除')} onClick={() => setPendingDelete(file)}>
                      <Trash2 size={15} />
                    </IconButton>
                  </Tooltip>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </Drawer>
      <ConfirmDialog
        open={!!pendingDelete}
        title={t('删除附件')}
        body={t('「{name}」会被永久删除，笔记里已插入的链接和媒体嵌入将失效。', { name: pendingDelete?.filename ?? '' })}
        confirmText={t('删除')}
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onClose={() => setPendingDelete(null)}
      />
    </>
  );
}
