import { type Page } from '@playwright/test';
import { test, expect, setup, slot, shown, settle } from './helpers';

// 枠 k に表示中の画像の、拡大・移動を反映した位置と大きさ
const box = async (page: Page, k: number) => (await slot(page, k).locator('img.show').boundingBox())!;

const center = async (page: Page, k: number) => {
  const b = (await slot(page, k).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height, left: b.x, top: b.y };
};

// 枠 k の中央から (dx, dy) ずれた所でホイールを回す（deltaY が負なら拡大）
async function wheel(page: Page, k: number, deltaY: number, dx = 0, dy = 0) {
  const c = await center(page, k);
  await page.mouse.move(c.x + dx, c.y + dy);
  await page.mouse.wheel(0, deltaY);
}

const zoomed = (page: Page) =>
  page.locator('.slot').evaluateAll((els) => els.map((el) => el.classList.contains('zoomed')));

test('ホイールでカーソル下の1枚だけ拡大し、カーソルの下の位置は動かない', async ({ page }) => {
  await setup(page, { settings: { fit: 'cover' } });
  await settle(page);
  const [b0, b1] = [await box(page, 0), await box(page, 1)];
  const c = await center(page, 1);

  await wheel(page, 1, -400, 60, -40);
  await expect.poll(() => zoomed(page)).toEqual([false, true, false]);
  const z = await box(page, 1);
  const scale = z.width / b1.width;
  expect(scale).toBeCloseTo(Math.exp(0.8), 2);
  expect((c.x + 60 - z.x) / z.width).toBeCloseTo((c.x + 60 - b1.x) / b1.width, 2);
  expect((c.y - 40 - z.y) / z.height).toBeCloseTo((c.y - 40 - b1.y) / b1.height, 2);
  expect(await box(page, 0)).toEqual(b0);

  // 上限は8倍、縮小しきると等倍に戻る
  await wheel(page, 1, -5000);
  await expect.poll(async () => (await box(page, 1)).width / b1.width).toBeCloseTo(8, 2);
  await wheel(page, 1, 5000);
  await expect.poll(() => zoomed(page)).toEqual([false, false, false]);
  expect(await box(page, 1)).toEqual(b1);
});

for (const fit of ['contain', 'cover']) {
  test(`拡大中はドラッグで動かせて画像の端で止まり、離しても入れ替わらない（${fit}）`, async ({ page }) => {
    await setup(page, { settings: { fit } });
    const s0 = await settle(page);
    await wheel(page, 1, -600);
    await expect.poll(() => zoomed(page)).toEqual([false, true, false]);
    const before = await box(page, 1);
    const c = await center(page, 1);

    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 30, c.y + 20);
    const moved = await box(page, 1);
    expect(moved.x - before.x).toBeCloseTo(30, 0);
    expect(moved.y - before.y).toBeCloseTo(20, 0);

    // 隣の枠まで大きく動かすと、画像（400x600）の左上の角が枠の左上に来て止まる
    await page.mouse.move(c.x + 3000, c.y + 3000, { steps: 3 });
    const end = await box(page, 1);
    const k = (fit === 'cover' ? Math.max : Math.min)(c.w / 400, c.h / 600);
    const scale = end.width / c.w;
    expect(end.x + end.width / 2 - (400 * k * scale) / 2).toBeCloseTo(c.left, 0);
    expect(end.y + end.height / 2 - (600 * k * scale) / 2).toBeCloseTo(c.top, 0);
    await page.mouse.up();

    await slot(page, 1).click();
    expect(await settle(page)).toEqual(s0);
    expect(await zoomed(page)).toEqual([false, true, false]);
  });
}

test('ドラッグ中に等倍に戻しても、離したときに入れ替わらない', async ({ page }) => {
  await setup(page);
  const s0 = await settle(page);
  await wheel(page, 1, -400);
  await expect.poll(() => zoomed(page)).toEqual([false, true, false]);
  await page.mouse.down();
  await page.keyboard.press('0');
  await page.mouse.up();
  expect(await settle(page)).toEqual(s0);

  // 次のクリックからは普通に入れ替わる
  await slot(page, 1).click();
  await expect.poll(() => shown(page)).not.toEqual(s0);
});

test('0 と Esc で等倍に戻る。編集モードの Esc は、先に拡大だけを戻す', async ({ page }) => {
  await setup(page);
  const s0 = await settle(page);
  await wheel(page, 0, -400);
  await expect.poll(() => zoomed(page)).toEqual([true, false, false]);
  await page.keyboard.press('0');
  expect(await zoomed(page)).toEqual([false, false, false]);

  await page.keyboard.press('e');
  await wheel(page, 2, -400);
  await expect.poll(() => zoomed(page)).toEqual([false, false, true]);
  await page.keyboard.press('Escape');
  expect(await zoomed(page)).toEqual([false, false, false]);
  await expect(page.locator('body')).toHaveClass(/editing/);
  await expect(page.locator('#start')).toBeHidden();
  expect(await settle(page)).toEqual(s0);
});

test('画像を替えると拡大が解除され、新しい画像は等倍で出る', async ({ page }) => {
  await setup(page, { settings: { change: 'all' } });
  const s0 = await settle(page);
  const b0 = await box(page, 0);
  await wheel(page, 0, -400);
  await expect.poll(() => zoomed(page)).toEqual([true, false, false]);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => shown(page)).not.toEqual(s0);
  expect(await zoomed(page)).toEqual([false, false, false]);
  expect(await box(page, 0)).toEqual(b0);

  // 拡大したまま消えた画像の要素を使い回しても、等倍で出る
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => shown(page)).toEqual(s0);
  expect(await box(page, 0)).toEqual(b0);
});

test('拡大中は自動で進まず、等倍に戻すと再開する', async ({ page }) => {
  await setup(page, { settings: { interval: 2 } });
  await wheel(page, 1, -400);
  await expect.poll(() => zoomed(page)).toEqual([false, true, false]);
  const s0 = await settle(page);
  await page.waitForTimeout(2500);
  expect(await shown(page)).toEqual(s0);

  await page.keyboard.press('0');
  await expect.poll(() => shown(page)).not.toEqual(s0);
});

test('ウィンドウの大きさが変わっても、拡大中の画像は枠の端に合ったままになる', async ({ page }) => {
  await setup(page, { settings: { fit: 'cover' } });
  await settle(page);
  await wheel(page, 0, -400);
  await expect.poll(() => zoomed(page)).toEqual([true, false, false]);
  const c = await center(page, 0);
  await page.mouse.down();
  await page.mouse.move(c.x - 3000, c.y - 3000);
  await page.mouse.up();

  await page.setViewportSize({ width: 900, height: 900 });
  await expect
    .poll(async () => {
      const [c, b] = [await center(page, 0), await box(page, 0)];
      const h = 600 * Math.max(c.w / 400, c.h / 600) * (b.height / c.h);
      return Math.abs(b.y + b.height / 2 + h / 2 - (c.top + c.h));
    })
    .toBeLessThan(1);
});

test('拡大の見た目：埋める表示で切り抜かれていた部分も、動かすと見える', async ({ page }) => {
  await setup(page, { images: [{ path: 'wide.png', w: 1600, h: 400 }], settings: { mode: 1, fit: 'cover' } });
  await settle(page);
  await wheel(page, 0, -200);
  await expect.poll(() => zoomed(page)).toEqual([true]);
  const c = await center(page, 0);
  await page.mouse.down();
  await page.mouse.move(c.x + 5000, c.y);
  await page.mouse.up();
  // 画像の左端には白い枠線があるので、そこまで描画されていれば白くなる
  const shot = await page.screenshot({ clip: { x: 1, y: c.y, width: 2, height: 2 } });
  const px = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const g = new OffscreenCanvas(2, 2).getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, shot.toString('base64'));
  expect(Math.min(...px)).toBeGreaterThan(200);
});
