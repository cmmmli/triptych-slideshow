import { type Page } from '@playwright/test';
import { test, expect, setup } from './helpers';

const toast = (page: Page) => page.locator('#toast');
const names = (page: Page) => page.locator('#recentList .recent-name');

// IndexedDB に保存されている一覧のフォルダ名
function savedNames(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const open = indexedDB.open('triptych', 1);
      open.onsuccess = () => res(open.result);
      open.onerror = () => rej(open.error);
    });
    const list = await new Promise<{ dir: FileSystemDirectoryHandle }[] | undefined>((res, rej) => {
      const req = db.transaction('kv').objectStore('kv').get('recentDirs');
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    db.close();
    return (list ?? []).map((r) => r.dir.name);
  });
}

// photos 以外のテスト用フォルダ（OPFS）を作り、フォルダ選択ダイアログでそれを選んだことにして開く
async function openOther(page: Page, name: string, count = 3) {
  await page.evaluate(
    async ({ name, count }) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(name, { create: true });
      for (let i = 0; i < count; i++) {
        const canvas = new OffscreenCanvas(400, 600);
        const g = canvas.getContext('2d')!;
        g.fillStyle = `hsl(${i * 47} 60% 45%)`;
        g.fillRect(0, 0, 400, 600);
        const blob = await canvas.convertToBlob({ type: 'image/png' });
        const w = await (await dir.getFileHandle(`${i}.png`, { create: true })).createWritable();
        await w.write(blob);
        await w.close();
      }
      window.showDirectoryPicker = async () => dir;
    },
    { name, count },
  );
  await page.getByRole('button', { name: 'フォルダを選択' }).click();
  await expect(page.locator('#start')).toBeHidden();
  await expect(toast(page)).toHaveText(`${count} 枚の画像を読み込みました`);
  await page.keyboard.press('Escape');
  await expect(page.locator('#start')).toBeVisible();
}

test.describe('最近のフォルダ', () => {
  test('開いたフォルダが新しい順に並び、枚数と開いた時刻が出る', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('Escape');
    await openOther(page, 'second');

    await expect(names(page)).toHaveText(['second', 'photos']);
    await expect(page.locator('#recentList .recent-meta')).toHaveText(['3 枚 · たった今', '8 枚 · たった今']);
    // 一覧があるときは「フォルダを選択」は控えめな見た目にする
    await expect(page.getByRole('button', { name: 'フォルダを選択' })).toHaveClass(/secondary/);
  });

  test('一覧から開き直すと先頭に移り、同じフォルダは重複しない', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('Escape');
    await openOther(page, 'second');

    await page.locator('.recent-open', { hasText: 'photos' }).click();
    await expect(toast(page)).toHaveText('8 枚の画像を読み込みました');
    await page.keyboard.press('Escape');
    await expect(names(page)).toHaveText(['photos', 'second']);
  });

  test('5件までで、古いものから消える', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('Escape');
    for (const name of ['a', 'b', 'c', 'd', 'e']) await openOther(page, name);

    await expect(names(page)).toHaveText(['e', 'd', 'c', 'b', 'a']);
  });

  test('× で一覧から消せて、ページを開き直しても消えたまま', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('Escape');
    await openOther(page, 'second');

    await page.getByRole('button', { name: '「photos」を一覧から消す' }).click();
    await expect(names(page)).toHaveText(['second']);
    await expect.poll(() => savedNames(page)).toEqual(['second']); // 保存が終わる前にリロードしない

    await page.reload();
    await expect(names(page)).toHaveText(['second']);
    await page.getByRole('button', { name: '「second」を一覧から消す' }).click();
    await expect(page.locator('#recent')).toBeHidden();
    await expect(page.getByRole('button', { name: 'フォルダを選択' })).not.toHaveClass(/secondary/);
  });

  test('以前の版で保存した「前回のフォルダ」を引き継ぐ', async ({ page }) => {
    await setup(page);
    // 以前の版と同じく、ハンドルを lastDir にだけ保存した状態にする
    await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('photos');
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const open = indexedDB.open('triptych', 1);
        open.onsuccess = () => res(open.result);
        open.onerror = () => rej(open.error);
      });
      await new Promise((res, rej) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').delete('recentDirs');
        tx.objectStore('kv').put(dir, 'lastDir');
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
      db.close();
    });

    await page.reload();
    await expect(names(page)).toHaveText(['photos']);
    await expect(page.locator('#recentList .recent-meta')).toHaveText(['']);
    await page.locator('.recent-open', { hasText: 'photos' }).click();
    await expect(toast(page)).toHaveText('8 枚の画像を読み込みました');
  });
});
