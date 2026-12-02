/** 把用户选择的图片裁成 128×128 的 data URL（webp，失败回退 jpeg）。 */
export async function fileToAvatar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择图片文件');
  }
  // 尊重 EXIF 方向，竖拍照片不会横着进来
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器不支持图片处理');
  // 等比缩放整张图并居中留白：用 Math.max 是 cover，会裁掉非正方形图片的边；
  // 用户要的是整图可见，所以取 Math.min（contain）。
  const scale = Math.min(size / bitmap.width, size / bitmap.height);
  const width = bitmap.width * scale;
  const height = bitmap.height * scale;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(bitmap, (size - width) / 2, (size - height) / 2, width, height);
  bitmap.close?.();
  const webp = canvas.toDataURL('image/webp', 0.85);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85);
}
