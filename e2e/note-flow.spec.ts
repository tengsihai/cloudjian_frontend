import { expect, test } from '@playwright/test';

test('登录 → 新建笔记 → 编辑保存 → 刷新仍存在', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '登录云笺' })).toBeVisible();

  await page.getByLabel('用户名').fill('zhang.wei');
  await page.getByLabel('密码', { exact: true }).fill('demo');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL(/\/notes$/);

  await page.locator('.quick-action').filter({ has: page.getByText('新建笔记', { exact: true }) }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '创建并打开' }).click();
  await expect(page).toHaveURL(/\/notes\/local-/);

  const title = 'E2E 核心链路笔记';
  const body = '刷新后仍然存在的正文内容。';
  await page.locator('.cm-content').click();
  await page.keyboard.insertText(body);
  await page.locator('.editor-title').fill(title);
  await page.keyboard.press('Control+s');

  await expect(page.getByText('保存成功')).toBeVisible();
  await expect(page).toHaveURL(/\/notes\/n-[^/?]+/);

  await page.reload();
  await expect(page.locator('.editor-title')).toHaveValue(title);
  await expect(page.getByText(body)).toBeVisible();

  await page.goto('/notes');
  await expect(page.getByText(title)).toBeVisible();
});
