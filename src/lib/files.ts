import { api } from './api';
import { mimeForFilename } from './embeds';
import { ApiError } from './errors';
import { fetchWithTimeout, UPLOAD_TIMEOUT_MS } from './http';
import type { ApiOptions, FileItem } from './types';

/** 与后端 const.MAX_FILE_BYTES 保持一致。 */
export const MAX_FILE_SIZE = 50 * 1024 * 1024;

/**
 * 上传文件：预签名 → 直传 S3 → 登记。
 * mock 模式下没有真实 S3，直接把浏览器对象 URL 交给 mock 登记。
 */
export async function uploadFile(file: File, options?: ApiOptions): Promise<FileItem> {
  if (!file.size) throw new ApiError(400, '不能上传空文件', 'FILE_PARAM_INVALID');
  if (file.size > MAX_FILE_SIZE) throw new ApiError(413, '文件超过 50MB', 'FILE_TOO_LARGE');
  const content_type = file.type || mimeForFilename(file.name) || 'application/octet-stream';
  const presign = await api.presignFile(
    {
      filename: file.name,
      size: file.size,
      content_type,
    },
    options,
  );
  if (presign.upload_url.startsWith('mock://')) {
    return api.registerFile(
      {
        file_id: presign.file_id,
        key: presign.key,
        filename: file.name,
        size: file.size,
        content_type,
        local_url: URL.createObjectURL(file),
      },
      options,
    );
  }
  const form = new FormData();
  Object.entries(presign.fields).forEach(([key, value]) => form.append(key, value));
  form.append('file', file);
  const upload = await fetchWithTimeout(
    presign.upload_url,
    {
      method: presign.method,
      body: form,
      signal: options?.signal,
    },
    UPLOAD_TIMEOUT_MS,
    '上传超时，请稍后重试',
  );
  if (!upload.ok) throw new ApiError(upload.status, '文件上传失败', 'FILE_UPLOAD_FAILED');
  return api.registerFile(
    {
      file_id: presign.file_id,
      key: presign.key,
      filename: file.name,
      size: file.size,
      content_type,
    },
    options,
  );
}
